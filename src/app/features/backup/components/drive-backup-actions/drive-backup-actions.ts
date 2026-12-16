import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { SnackBarService } from '../../../../shared/services/snack-bar.service';
import type { DriveActionState } from '../../models/drive-action-state.type';
import { DriveError } from '../../models/drive-error.model';
import type { DriveErrorKind } from '../../models/drive-error-kind.type';
import { DriveBackupService } from '../../services/drive-backup.service';
import { OnlineStatusService } from '../../services/online-status.service';

const MESSAGES: Record<Exclude<DriveErrorKind, 'cancelled' | 'blocked'>, string> = {
  denied: 'PocketDiscipline needs permission to keep its backups in your Drive. Connect again and allow it.',
  offline: "Couldn't reach Google Drive. Check your connection, or use Download instead.",
  access: 'Google needs you to confirm access again. Try again and allow access.',
  full: 'Your Google Drive is full. Free up space, or use Download instead.',
  busy: 'Google Drive is busy. Try again in a minute, or use Download instead.',
  failed: "Couldn't back up to Google Drive. Try again, or use Download instead.",
};

@Component({
  imports: [RouterLink, MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  selector: 'app-drive-backup-actions',
  styleUrl: './drive-backup-actions.scss',
  templateUrl: './drive-backup-actions.html',
})
export class DriveBackupActions {
  readonly disabled = input(false);
  readonly busy = output<boolean>();
  private readonly driveBackup = inject(DriveBackupService);
  private readonly snackBar = inject(SnackBarService);
  private readonly destroyRef = inject(DestroyRef);
  readonly online = inject(OnlineStatusService).online;
  readonly connection = this.driveBackup.connection;
  readonly state = signal<DriveActionState>('idle');
  // What the state is about; kept in needs-tap so "Continue with Google" replays it.
  private readonly activity = signal<'connect' | 'backup' | 'disconnect' | undefined>(undefined);
  readonly error = signal<string | undefined>(undefined);
  readonly inProgress = computed(() => this.state() === 'connecting' || this.state() === 'working');
  readonly locked = computed(() => this.inProgress() || this.disabled() || !this.online());
  readonly status = computed(() => {
    if (this.state() === 'connecting') return 'Waiting for Google…';
    if (this.state() !== 'working') return undefined;
    return this.activity() === 'disconnect' ? 'Disconnecting…' : 'Backing up to Google Drive…';
  });

  constructor() {
    // A connected device loads Google's script now, so a later tap can open Google's window at once.
    if (this.connection()) void this.driveBackup.load().catch(() => undefined);
  }

  connect(): void {
    void this.run('connect');
  }

  backUp(): void {
    void this.run('backup');
  }

  continueWithGoogle(): void {
    const activity = this.activity();
    if (this.state() === 'needs-tap' && activity !== undefined && activity !== 'disconnect') void this.run(activity);
  }

  // Never waits for another tap: without Google's answer the device is disconnected anyway (FR-016).
  async disconnect(): Promise<void> {
    if (this.locked()) return;
    this.start('disconnect', 'working');
    let revoked: boolean;
    try {
      ({ revoked } = await this.driveBackup.disconnect());
    } catch {
      revoked = false;
    }
    if (this.destroyed()) return;
    this.snackBar.show(
      revoked
        ? 'Google Drive disconnected.'
        : "Disconnected on this device. To remove the app's access fully, use your Google Account's third-party connections.",
    );
    this.reset();
  }

  // The service call is the first thing after the guard, so Google's window opens inside the tap.
  private async run(activity: 'connect' | 'backup'): Promise<void> {
    if (this.locked()) return;
    this.start(activity, activity === 'connect' ? 'connecting' : 'working');
    try {
      await (activity === 'connect' ? this.driveBackup.connect() : this.driveBackup.backUp());
    } catch (error) {
      if (this.destroyed()) return;
      const kind = error instanceof DriveError ? error.kind : 'failed';
      if (kind === 'blocked') {
        this.state.set('needs-tap');
        this.busy.emit(false);
        return;
      }
      if (kind !== 'cancelled') this.error.set(MESSAGES[kind]);
      this.reset();
      return;
    }
    if (this.destroyed()) return;
    this.snackBar.show(activity === 'connect' ? 'Google Drive connected.' : 'Backed up to Google Drive.');
    this.reset();
  }

  private start(activity: 'connect' | 'backup' | 'disconnect', state: DriveActionState): void {
    this.error.set(undefined);
    this.activity.set(activity);
    this.state.set(state);
    this.busy.emit(true);
  }

  private reset(): void {
    this.activity.set(undefined);
    this.state.set('idle');
    this.busy.emit(false);
  }

  // A method, not a property read: TypeScript would keep a property narrowed across an await.
  private destroyed(): boolean {
    return this.destroyRef.destroyed;
  }
}
