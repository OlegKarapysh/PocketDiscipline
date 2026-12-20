import { Component, DestroyRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { SnackBarService } from '../../../../shared/services/snack-bar.service';
import type { DriveActionState } from '../../models/drive-action-state.type';
import { DriveError } from '../../models/drive-error.model';
import type { DriveErrorKind } from '../../models/drive-error-kind.type';
import type { DriveOperation } from '../../models/drive-operation.type';
import { DriveBackupService } from '../../services/drive-backup.service';
import { OnlineStatusService } from '../../services/online-status.service';
import { BackupEncryptionSettingService } from '../../services/backup-encryption-setting.service';
import { BackupExportError } from '../../models/backup-export-error.model';

const MESSAGES: Record<Exclude<DriveErrorKind, 'cancelled' | 'blocked'>, string> = {
  denied: 'PocketDiscipline needs permission to keep its backups in your Drive. Connect again and allow it.',
  offline: "Couldn't reach Google Drive. Check your connection, or use Download instead.",
  access: 'Google needs you to confirm access again. Try again and allow access.',
  full: 'Your Google Drive is full. Free up space, or use Download instead.',
  busy: 'Google Drive is busy. Try again in a minute, or use Download instead.',
  'too-large': 'This backup is too large to upload. Use Download instead.',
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
  private readonly activeOperation = this.driveBackup.activeOperation;
  private emittedBusy = false;
  readonly online = inject(OnlineStatusService).online;
  readonly connection = this.driveBackup.connection;
  readonly encrypted = inject(BackupEncryptionSettingService).enabled;
  readonly state = signal<DriveActionState>('idle');
  // What the state is about; kept in needs-tap so "Continue with Google" replays it.
  private readonly activity = signal<DriveOperation | undefined>(undefined);
  readonly error = signal<string | undefined>(undefined);
  readonly inProgress = computed(
    () => this.state() === 'connecting' || this.state() === 'working' || this.activeOperation() !== undefined,
  );
  readonly locked = computed(() => this.inProgress() || this.disabled() || !this.online());
  readonly status = computed(() => {
    // The passphrase dialog is open over the card: nothing is backing up yet.
    if (this.driveBackup.passphrasePending()) return undefined;
    const active = this.activeOperation();
    if (active === 'connect' || this.state() === 'connecting') return 'Waiting for Google…';
    if (active === 'disconnect' || (this.state() === 'working' && this.activity() === 'disconnect'))
      return 'Disconnecting…';
    if (active === 'backup' || this.state() === 'working') return 'Backing up to Google Drive…';
    return undefined;
  });

  constructor() {
    // A connected, online device loads Google's script ahead of a tap, and retries when connectivity returns.
    effect(() => {
      if (this.connection() && this.online()) void this.driveBackup.load().catch(() => undefined);
    });
    // Keeps the card's busy state aligned if Settings remounts while a Drive operation is still running.
    effect(() => {
      this.syncBusy(this.inProgress());
    });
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
      if (error instanceof BackupExportError) {
        this.error.set(error.message);
        this.reset();
        return;
      }
      const kind = error instanceof DriveError ? error.kind : 'failed';
      if (kind === 'blocked') {
        this.state.set('needs-tap');
        this.syncBusy(this.inProgress());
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

  private start(activity: DriveOperation, state: DriveActionState): void {
    this.error.set(undefined);
    this.activity.set(activity);
    this.state.set(state);
    this.syncBusy(true);
  }

  private reset(): void {
    this.activity.set(undefined);
    this.state.set('idle');
    this.syncBusy(this.inProgress());
  }

  private syncBusy(busy: boolean): void {
    if (busy === this.emittedBusy) return;
    this.emittedBusy = busy;
    this.busy.emit(busy);
  }

  // A method, not a property read: TypeScript would keep a property narrowed across an await.
  private destroyed(): boolean {
    return this.destroyRef.destroyed;
  }
}
