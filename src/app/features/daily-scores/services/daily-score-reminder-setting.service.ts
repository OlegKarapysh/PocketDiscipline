import { DOCUMENT } from '@angular/common';
import { Service, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { fromEvent } from 'rxjs';

const STORAGE_KEY = 'pocket-discipline.daily-score-reminder';
const OFF = 'off';

/** Whether this device wants the reminder. It comes only if the browser also allows notifications. */
@Service()
export class DailyScoreReminderSettingService {
  private readonly window = inject(DOCUMENT).defaultView ?? window;
  private readonly value = signal(this.read());

  readonly enabled = this.value.asReadonly();

  constructor() {
    // Every open tab runs its own reminder timer, so turning it off in one has to reach the others.
    fromEvent(this.window, 'storage')
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.value.set(this.read());
      });
  }

  setEnabled(on: boolean): void {
    try {
      if (on) this.window.localStorage.removeItem(STORAGE_KEY);
      else this.window.localStorage.setItem(STORAGE_KEY, OFF);
    } catch {
      // Restricted or full storage keeps the setting for the current session.
    }
    this.value.set(on);
  }

  private read(): boolean {
    try {
      return this.window.localStorage.getItem(STORAGE_KEY) !== OFF;
    } catch {
      return true;
    }
  }
}
