import { DOCUMENT } from '@angular/common';
import { Service, computed, signal, inject, DestroyRef } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, from, of } from 'rxjs';
import { PomodoroAnnouncementService } from './pomodoro-announcement.service';
import { PomodoroStorageService } from './pomodoro-storage.service';
import { PomodoroRewardRateService } from './pomodoro-reward-rate.service';
import { PomodoroRewardService } from './pomodoro-reward.service';
import type { PomodoroSession } from '../../../core/models/pomodoro-session.model';
import { EngagementType } from '../../../core/models/engagement-type.enum';
import { PomodoroSessionStatus } from '../../../core/models/pomodoro-session-status.enum';
import { BrowserNotificationService } from '../../../core/services/browser-notification.service';
import { SnackBarService } from '../../../shared/services/snack-bar.service';
import type { TimerConfig } from '../models/timer-config.model';

const DEFAULT_DURATION_MINUTES = 25;

@Service()
export class PomodoroTimerService {
  private readonly storage = inject(PomodoroStorageService);
  private readonly rewardRates = inject(PomodoroRewardRateService);
  private readonly rewards = inject(PomodoroRewardService);
  private readonly announcement = inject(PomodoroAnnouncementService);
  private readonly notifications = inject(BrowserNotificationService);
  private readonly snackBar = inject(SnackBarService);
  private readonly document = inject(DOCUMENT);

  private readonly durationMinutesState = signal(DEFAULT_DURATION_MINUTES);
  private readonly engagementTypeState = signal(EngagementType.WORK);
  private readonly isActiveState = signal(false);
  private readonly isRestoringState = signal(true);
  private readonly timeRemainingState = signal(DEFAULT_DURATION_MINUTES * 60);
  private readonly currentSessionIdState = signal<string | null>(null);

  readonly durationMinutes = this.durationMinutesState.asReadonly();
  readonly engagementType = this.engagementTypeState.asReadonly();
  readonly isActive = this.isActiveState.asReadonly();
  // True until the session left running before a reload has been restored; Start waits for it.
  readonly isRestoring = this.isRestoringState.asReadonly();
  // In seconds.
  readonly timeRemaining = this.timeRemainingState.asReadonly();
  readonly currentSessionId = this.currentSessionIdState.asReadonly();

  private timerInterval: ReturnType<typeof setInterval> | null = null;
  private expectedEndTime = 0;
  private wasHidden = false;
  private isDestroyed = false;
  private replacementHeld = false;
  private generation = 0;
  private completingGeneration: number | undefined;
  private readonly pending = new Set<Promise<void>>();

  // A failed read shows no reward rather than a default the user may have changed.
  private readonly rates = toSignal(
    from(this.rewardRates.rates$).pipe(
      catchError(() => {
        this.snackBar.show('Could not load your pomodoro rewards.');
        return of(undefined);
      }),
    ),
  );

  // What the configured (or running) session pays at the current rates; undefined until the rates load.
  readonly reward = computed(() => {
    const rates = this.rates();
    return rates === undefined
      ? undefined
      : this.rewards.rewardAt(rates, this.durationMinutes(), this.engagementType());
  });

  constructor() {
    void this.track(() => this.restoreActiveSession());

    this.document.addEventListener('visibilitychange', this.handleVisibilityChange);

    inject(DestroyRef).onDestroy(() => {
      this.isDestroyed = true;
      this.generation++;
      this.clearInterval();
      this.document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    });
  }

  private readonly handleVisibilityChange = (): void => {
    if (this.isDestroyed || this.replacementHeld) {
      return;
    }

    if (this.document.visibilityState === 'visible') {
      void this.announcement.closeNotification();
      if (this.wasHidden && this.isActive()) {
        this.updateCountdown();
        this.wasHidden = false;
      }
    } else if (this.isActive()) {
      this.wasHidden = true;
    }
  };

  setConfig(config: TimerConfig): void {
    if (this.isActive() || this.replacementHeld) return;
    this.durationMinutesState.set(config.durationMinutes);
    this.engagementTypeState.set(config.engagementType);
    this.timeRemainingState.set(config.durationMinutes * 60);
  }

  startTimer(): Promise<void> {
    if (this.replacementHeld || this.isDestroyed) return Promise.resolve();
    return this.track(() => this.startSession());
  }

  private async startSession(): Promise<void> {
    if (this.isActive() || this.isRestoring()) return;
    void this.notifications.requestPermission();
    this.generation++;
    const valid = this.operationGuard();

    const id = crypto.randomUUID();
    this.currentSessionIdState.set(id);
    this.isActiveState.set(true);

    this.expectedEndTime = Date.now() + this.timeRemaining() * 1000;

    const session: PomodoroSession = {
      id,
      durationMinutes: this.durationMinutes(),
      engagementType: this.engagementType(),
      startTime: Date.now(),
      status: PomodoroSessionStatus.ACTIVE,
    };

    try {
      const started = await this.storage.startSession(session, valid);
      if (!valid()) return;
      if (started) {
        this.startInterval();
        return;
      }
    } catch (error) {
      if (valid()) this.resetTimer();
      throw error;
    }

    // Another tab is running one: show that session here too.
    this.resetTimer();
    await this.restoreActiveSession();
    if (this.isActive()) this.snackBar.show('A session is already running.');
  }

  stopTimer(): Promise<void> {
    if (this.replacementHeld || this.isDestroyed) return Promise.resolve();
    return this.track(() => this.stopSession());
  }

  private async stopSession(): Promise<void> {
    if (!this.isActive()) return;
    const valid = this.operationGuard();
    this.clearInterval();

    const id = this.currentSessionId();
    try {
      if (id) {
        await this.storage.cancelSession(id, valid);
      }
    } finally {
      if (valid()) this.resetTimer();
    }
  }

  private startInterval(): void {
    this.clearInterval();
    if (this.isDestroyed || this.replacementHeld) {
      return;
    }
    this.timerInterval = setInterval(() => {
      this.updateCountdown();
    }, 1000);
  }

  private updateCountdown(): void {
    const remaining = this.secondsLeft();
    if (remaining <= 0) {
      this.timeRemainingState.set(0);
      this.triggerCompleteSession();
    } else {
      this.timeRemainingState.set(remaining);
    }
  }

  // Zero or less once the time has run out.
  private secondsLeft(): number {
    return Math.round((this.expectedEndTime - Date.now()) / 1000);
  }

  private triggerCompleteSession(): void {
    if (!this.replacementHeld && !this.isDestroyed) void this.track(() => this.completeSession());
  }

  private clearInterval(): void {
    if (this.timerInterval !== null) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  private async completeSession(): Promise<void> {
    const generation = this.generation;
    if (this.completingGeneration === generation) return;
    const valid = this.operationGuard();
    this.clearInterval();
    const id = this.currentSessionId();
    if (!id) return;
    this.completingGeneration = generation;

    const engagementType = this.engagementType();
    const durationMinutes = this.durationMinutes();
    try {
      const reward = await this.rewards.currentReward(durationMinutes, engagementType);
      if (!valid() || !(await this.storage.completeSession(id, reward, valid)) || !valid()) return;

      await this.announcement.notify(reward, engagementType);
      if (!valid()) return;
      this.announcement.celebrate(reward, engagementType);
    } catch (err: unknown) {
      this.snackBar.error(err, 'Failed to save completed session reward.');
    } finally {
      if (valid()) this.resetTimer();
      if (this.completingGeneration === generation) this.completingGeneration = undefined;
    }
  }

  private resetTimer(): void {
    this.clearInterval();
    this.isActiveState.set(false);
    this.currentSessionIdState.set(null);
    this.timeRemainingState.set(this.durationMinutes() * 60);
  }

  private async restoreActiveSession(): Promise<void> {
    const valid = this.operationGuard();
    try {
      const sessions = await this.storage.getActiveSessions();
      if (!valid()) {
        return;
      }
      const active = sessions.at(0);
      const orphaned = sessions.slice(1);

      if (active) {
        this.expectedEndTime = active.startTime + active.durationMinutes * 60 * 1000;
        this.durationMinutesState.set(active.durationMinutes);
        this.engagementTypeState.set(active.engagementType);
        this.currentSessionIdState.set(active.id);

        const remaining = this.secondsLeft();
        if (remaining <= 0) {
          await this.completeSession();
        } else {
          this.isActiveState.set(true);
          this.timeRemainingState.set(remaining);
          this.startInterval();
        }
      }

      // Only one session runs at a time. An older active row is left from before that was checked when a
      // session starts, so it is cancelled rather than paid out later.
      for (const session of orphaned) {
        if (valid()) await this.storage.cancelSession(session.id, valid);
      }
    } catch (e) {
      console.error('Failed to restore active session:', e);
    } finally {
      if (valid()) this.isRestoringState.set(false);
    }
  }

  async ready(): Promise<void> {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
  }

  async holdForReplacement(): Promise<{ commit: () => void; release: () => void }> {
    if (this.replacementHeld) throw new Error('A data replacement is already in progress.');
    this.replacementHeld = true;
    // Visibility events are ignored while held; release catches up on a change the hold swallowed.
    const visibilityAtHold = this.document.visibilityState;
    this.clearInterval();
    await this.ready();
    let finished = false;
    return {
      commit: () => {
        if (finished) return;
        finished = true;
        this.generation++;
        this.resetTimer();
        this.wasHidden = false;
        this.isRestoringState.set(false);
        this.replacementHeld = false;
        void this.announcement.closeNotification();
      },
      release: () => {
        if (finished) return;
        finished = true;
        this.replacementHeld = false;
        if (this.isActive()) {
          this.timeRemainingState.set(Math.max(0, this.secondsLeft()));
          this.startInterval();
        }
        if (this.document.visibilityState !== visibilityAtHold) {
          this.handleVisibilityChange();
        }
      },
    };
  }

  private operationGuard(): () => boolean {
    const generation = this.generation;
    return () => generation === this.generation && !this.isDestroyed;
  }

  private track(work: () => Promise<void>): Promise<void> {
    const operation = work();
    this.pending.add(operation);
    void operation.then(
      () => this.pending.delete(operation),
      () => this.pending.delete(operation),
    );
    return operation;
  }
}
