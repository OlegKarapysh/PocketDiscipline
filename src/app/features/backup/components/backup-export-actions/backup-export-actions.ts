import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { from } from 'rxjs';
import { UserService } from '../../../../core/services/user.service';
import { SnackBarService } from '../../../../shared/services/snack-bar.service';
import { BackupExportService } from '../../services/backup-export.service';
import { BackupPassphraseService } from '../../services/backup-passphrase.service';
import { BackupEncryptionSettingService } from '../../services/backup-encryption-setting.service';
import { BackupExportError } from '../../models/backup-export-error.model';
import { FileSharingService } from '../../services/file-sharing.service';
import type { BackupFile } from '../../models/backup-file.model';
import type { BackupState } from '../../models/backup-state.type';
import type { ShareOutcome } from '../../models/share-outcome.type';
@Component({
  selector: 'app-backup-export-actions',
  imports: [MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './backup-export-actions.html',
  styleUrl: './backup-export-actions.scss',
})
export class BackupExportActions {
  readonly primaryLabel = input('Export data');
  readonly disabled = input(false);
  readonly busy = output<boolean>();
  private readonly backup = inject(BackupExportService);
  private readonly passphrase = inject(BackupPassphraseService);
  private readonly sharing = inject(FileSharingService);
  private readonly snackBar = inject(SnackBarService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly state = signal<BackupState>('idle');
  private readonly prepared = signal<BackupFile | undefined>(undefined);
  readonly preparing = computed(() => this.state() === 'preparing');
  readonly working = computed(() => this.state() === 'asking' || this.preparing());
  readonly ready = computed(() => this.state() === 'ready');
  readonly label = computed(() => (this.ready() ? 'Share' : this.primaryLabel()));
  constructor() {
    from(inject(UserService).user$)
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: () => {
          if (this.ready()) this.reset();
        },
        error: () => {
          this.reset();
        },
      });
    // A file held for a second tap was made under the old setting: changing it must not share that file
    // (FR-004). The card is idle while a file is held, so the toggle can change under it.
    const encrypted = inject(BackupEncryptionSettingService).enabled;
    effect(() => {
      encrypted();
      untracked(() => {
        if (this.ready()) this.reset();
      });
    });
  }
  async export(): Promise<void> {
    if (this.working() || this.disabled()) return;
    const prepared = this.prepared();
    if (this.ready() && prepared) {
      this.state.set('preparing');
      this.busy.emit(true);
      await this.share(prepared, false);
      return;
    }
    this.state.set('asking');
    this.busy.emit(true);
    const canShare = this.sharing.canShare();
    const file = await this.prepare();
    if (!file) return;
    if (canShare) {
      await this.share(file, true);
    } else {
      await this.save(file);
    }
  }

  async download(): Promise<void> {
    if (this.working() || this.disabled()) return;
    const held = this.prepared();
    this.state.set(held ? 'preparing' : 'asking');
    this.busy.emit(true);
    const file = held ?? (await this.prepare());
    if (!file) return;
    await this.save(file);
  }

  // Undefined when the card was destroyed meanwhile, the passphrase dialog was cancelled or the backup
  // failed; the failure is already reported.
  private async prepare(): Promise<BackupFile | undefined> {
    try {
      const protection = await this.passphrase.forBackup();
      if (this.destroyed()) return undefined;
      if (!protection) {
        this.reset();
        return undefined;
      }
      this.state.set('preparing');
      const file = await this.backup.createBackup(protection);
      return this.destroyed() ? undefined : file;
    } catch (error) {
      if (this.destroyed()) return undefined;
      // Too large to lock, or Web Crypto refused: both messages suggest turning encryption off.
      if (error instanceof BackupExportError) this.snackBar.show(error.message);
      else this.snackBar.error(error, "Couldn't prepare the backup.");
      this.reset();
      return undefined;
    }
  }

  private async share(file: BackupFile, allowRetry: boolean): Promise<void> {
    let outcome: ShareOutcome;
    try {
      outcome = await this.sharing.share(file);
    } catch {
      if (this.destroyed()) return;
      this.snackBar.show("Couldn't share the backup. Use Download instead.");
      this.reset();
      return;
    }
    if (this.destroyed()) return;
    if (outcome === 'needs-tap') {
      if (allowRetry) {
        this.prepared.set(file);
        this.state.set('ready');
        this.busy.emit(false);
        return;
      }
      this.snackBar.show("Couldn't share the backup. Use Download instead.");
    } else if (outcome === 'shared') {
      await this.backup.recordExport().catch(() => undefined);
      if (this.destroyed()) return;
      this.snackBar.show('Backup shared.');
    }
    this.reset();
  }

  private async save(file: BackupFile): Promise<void> {
    try {
      this.sharing.download(file);
    } catch (error) {
      this.snackBar.error(error, "Couldn't download the backup.");
      this.reset();
      return;
    }
    await this.backup.recordExport().catch(() => undefined);
    if (this.destroyed()) return;
    this.snackBar.show('Backup saved.');
    this.reset();
  }

  // A method, not a property read: TypeScript would keep a property narrowed across an await.
  private destroyed(): boolean {
    return this.destroyRef.destroyed;
  }

  private reset(): void {
    this.prepared.set(undefined);
    this.state.set('idle');
    this.busy.emit(false);
  }
}
