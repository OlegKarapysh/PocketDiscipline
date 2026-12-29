import { BackupExportActions } from '../backup-export-actions/backup-export-actions';
import { DriveBackupActions } from '../drive-backup-actions/drive-backup-actions';
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { toSignal } from '@angular/core/rxjs-interop';
import { EMPTY, catchError, from } from 'rxjs';
import { ClockService } from '../../../../core/services/clock.service';
import { StoragePersistenceService } from '../../../../core/services/storage-persistence.service';
import { UserService } from '../../../../core/services/user.service';
import { toDateKey } from '../../../../core/dates/date-key';
import { ONE_DAY_MS } from '../../../../core/constants/one-day-ms.const';
import { ListRow } from '../../../../shared/components/list-row/list-row';
import { SectionCard } from '../../../../shared/components/section-card/section-card';
import { SnackBarService } from '../../../../shared/services/snack-bar.service';
import { BackupEncryptionSettingService } from '../../services/backup-encryption-setting.service';
import { DriveBackupService } from '../../services/drive-backup.service';

@Component({
  imports: [
    ListRow,
    SectionCard,
    BackupExportActions,
    DriveBackupActions,
    MatButtonModule,
    MatIconModule,
    MatSlideToggleModule,
  ],
  selector: 'app-backup-card',
  styleUrl: './backup-card.scss',
  templateUrl: './backup-card.html',
})
export class BackupCard {
  private readonly snackBar = inject(SnackBarService);
  private readonly clock = inject(ClockService);
  private readonly userService = inject(UserService);
  private readonly storagePersistence = inject(StoragePersistenceService);
  private readonly encryptionSetting = inject(BackupEncryptionSettingService);

  readonly persistence = this.storagePersistence.state;
  readonly encrypted = this.encryptionSetting.enabled;
  readonly driveConnection = inject(DriveBackupService).connection;
  readonly requesting = signal(false);
  // Kept separate per action group so one child resetting cannot unlock the other mid-backup (FR-010).
  readonly exportBusy = signal(false);
  readonly driveBusy = signal(false);
  readonly busy = computed(() => this.exportBusy() || this.driveBusy());

  private readonly user = toSignal(
    from(this.userService.user$).pipe(
      catchError((error: unknown) => {
        this.snackBar.error(error, 'Failed to load last backup.');
        return EMPTY;
      }),
    ),
  );

  readonly lastBackup = computed<{ days?: number; label: string } | undefined>(() => {
    const user = this.user();
    if (user === undefined) return undefined;
    if (user.lastExportedAt === undefined || !Number.isFinite(user.lastExportedAt)) return { label: 'Never' };
    const date = toDateKey(new Date(user.lastExportedAt));
    const days = Math.round((Date.parse(this.clock.today()) - Date.parse(date)) / ONE_DAY_MS);
    if (!Number.isFinite(days)) return { label: 'Never' };
    return days <= 0 ? { label: 'today' } : days === 1 ? { label: 'yesterday' } : { days, label: 'days ago' };
  });

  constructor() {
    void this.storagePersistence.refresh();
  }

  setEncrypted(on: boolean): void {
    this.encryptionSetting.setEnabled(on);
  }

  // Firefox shows a permission prompt here, which is why the request waits for this tap.
  async keepData(): Promise<void> {
    this.requesting.set(true);
    const state = await this.storagePersistence.request();
    this.requesting.set(false);
    if (state === 'not-persistent') this.snackBar.show("Your browser didn't agree. Export regularly to keep a copy.");
  }
}
