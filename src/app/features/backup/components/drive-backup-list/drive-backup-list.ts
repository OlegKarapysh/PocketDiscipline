import { Component, DestroyRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { EmptyState } from '../../../../shared/components/empty-state/empty-state';
import { SectionCard } from '../../../../shared/components/section-card/section-card';
import type { DriveBackupEntry } from '../../models/drive-backup-entry.model';
import { DriveError } from '../../models/drive-error.model';
import type { DriveErrorKind } from '../../models/drive-error-kind.type';
import { DriveBackupService } from '../../services/drive-backup.service';
import { OnlineStatusService } from '../../services/online-status.service';

// The restore side of the Settings messages: nothing here offers Download, and a failure is not a backup.
const MESSAGES: Record<Exclude<DriveErrorKind, 'cancelled'>, string> = {
  blocked: "Your browser blocked Google's window. Try again.",
  denied: 'PocketDiscipline needs permission to keep its backups in your Drive. Connect again and allow it.',
  offline: "Couldn't reach Google Drive. Check your connection and try again.",
  access: 'Google needs you to confirm access again. Try again and allow access.',
  full: "Couldn't get your backups from Google Drive. Try again.",
  busy: 'Google Drive is busy. Try again in a minute.',
  'too-large': 'Choose a backup of 50 MiB or less.',
  failed: "Couldn't get your backups from Google Drive. Try again.",
};

@Component({
  imports: [DatePipe, MatButtonModule, MatIconModule, MatProgressSpinnerModule, EmptyState, SectionCard],
  selector: 'app-drive-backup-list',
  styleUrl: './drive-backup-list.scss',
  templateUrl: './drive-backup-list.html',
})
export class DriveBackupList {
  readonly disabled = input(false);
  readonly picked = output<File>();
  readonly busy = output<boolean>();
  private readonly driveBackup = inject(DriveBackupService);
  private readonly destroyRef = inject(DestroyRef);
  readonly online = inject(OnlineStatusService).online;
  readonly connection = this.driveBackup.connection;
  readonly state = signal<'idle' | 'loading' | 'loaded' | 'fetching' | 'error'>('idle');
  // Undefined until Drive answers, so the empty state shows only for a real empty list.
  readonly entries = signal<DriveBackupEntry[] | undefined>(undefined);
  readonly fetchingId = signal<string | undefined>(undefined);
  readonly error = signal<string | undefined>(undefined);
  readonly working = computed(() => this.state() === 'loading' || this.state() === 'fetching');
  readonly canShow = computed(() => this.state() === 'idle' || this.state() === 'error');
  readonly rowsLocked = computed(() => this.disabled() || this.working() || !this.online());

  constructor() {
    effect(() => {
      if (this.connection() && this.online()) void this.driveBackup.load().catch(() => undefined);
    });
  }

  show(): void {
    if (this.working() || this.disabled() || !this.online()) return;
    this.error.set(undefined);
    void this.list();
  }

  async pick(entry: DriveBackupEntry): Promise<void> {
    if (this.rowsLocked()) return;
    const fetching = this.driveBackup.fetchBackup(entry);
    this.error.set(undefined);
    this.fetchingId.set(entry.id);
    this.state.set('fetching');
    this.busy.emit(true);
    try {
      const file = await fetching;
      if (this.destroyed()) return;
      this.fetchingId.set(undefined);
      this.state.set('loaded');
      this.busy.emit(false);
      this.picked.emit(file);
    } catch (error) {
      if (this.destroyed()) return;
      this.fetchingId.set(undefined);
      if (error instanceof DriveError && error.status === 404) {
        this.entries.update((list) => list?.filter((candidate) => candidate.id !== entry.id));
        this.error.set('That backup is no longer in Drive.');
        await this.list(false);
        if (!this.destroyed()) this.busy.emit(false);
      } else {
        this.state.set('loaded');
        this.report(error);
        this.busy.emit(false);
      }
    }
  }

  // The service call comes first, so a Google window it needs opens inside the user's tap.
  private async list(emitBusy = true): Promise<void> {
    const listing = this.driveBackup.listBackups();
    this.state.set('loading');
    if (emitBusy) this.busy.emit(true);
    try {
      const entries = await listing;
      if (this.destroyed()) return;
      this.entries.set(entries);
      this.state.set('loaded');
    } catch (error) {
      if (this.destroyed()) return;
      if (this.report(error)) {
        this.entries.set(undefined);
        this.state.set('error');
      } else {
        this.state.set(this.entries() === undefined ? 'idle' : 'loaded');
      }
    } finally {
      if (emitBusy && !this.destroyed()) this.busy.emit(false);
    }
  }

  // Shows the failure, and says whether there was one to show: closing Google's window is not.
  private report(error: unknown): boolean {
    const kind = error instanceof DriveError ? error.kind : 'failed';
    if (kind === 'cancelled') return false;
    this.error.set(MESSAGES[kind]);
    return true;
  }

  private destroyed(): boolean {
    return this.destroyRef.destroyed;
  }
}
