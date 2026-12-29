import { Service, inject } from '@angular/core';
import { version } from '../../../../../package.json';
import { DbService } from '../../../database/db.service';
import { RowRepairMigrationService } from '../../../database/row-repair-migration.service';
import { CURRENT_USER_ID } from '../../../core/models/user.model';
import { toDateKey } from '../../../core/dates/date-key';
import { BACKUP_FORMAT, BACKUP_FORMAT_VERSION } from '../constants/backup-format.const';
import type { BackupData } from '../models/backup-data.type';
import type { BackupEnvelope } from '../models/backup-envelope.model';
import { BackupExportError } from '../models/backup-export-error.model';
import type { BackupFile } from '../models/backup-file.model';
import type { BackupHeader } from '../models/backup-header.model';
import { BackupImportError } from '../models/backup-import-error.model';
import type { BackupProtection } from '../models/backup-protection.type';
import type { EncryptedBackupEnvelope } from '../models/encrypted-backup-envelope.model';
import { BackupEncryptionService } from './backup-encryption.service';
import { BackupValidationService } from './backup-validation.service';

@Service()
export class BackupExportService {
  private readonly db = inject(DbService);
  private readonly encryption = inject(BackupEncryptionService);
  private readonly validation = inject(BackupValidationService);
  private readonly rowRepair = inject(RowRepairMigrationService);

  async recordExport(): Promise<void> {
    await this.db.users.update(CURRENT_USER_ID, { lastExportedAt: Date.now() });
  }

  /**
   * Builds the backup file of the whole database: plain, or locked with the passphrase (spec 016).
   * The only place a backup file is made, for share, download and Drive alike. Keeps no passphrase.
   * Rejects with BackupExportError `not-restorable`, and makes no file, when a restore would refuse the data.
   */
  async createBackup(protection: BackupProtection): Promise<BackupFile> {
    const now = new Date();
    const data = await this.restorableData();
    const header: BackupHeader = {
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_FORMAT_VERSION,
      schemaVersion: this.db.verno,
      appVersion: version,
      exportedAt: now.toISOString(),
    };
    const envelope: BackupEnvelope | EncryptedBackupEnvelope = protection.encrypted
      ? {
          ...header,
          encrypted: true,
          encryption: await this.encryption.encrypt(header, data, protection.passphrase),
        }
      : { ...header, encrypted: false, data };
    const pad = (part: number) => String(part).padStart(2, '0');
    const date = toDateKey(now);
    const time = `${pad(now.getHours())}${pad(now.getMinutes())}`;
    return new File([JSON.stringify(envelope, null, 2)], `pocket-discipline-${date}-${time}.txt`, {
      type: 'text/plain',
      // Carries the envelope's exportedAt, so a Drive upload can tag the file without parsing it again.
      lastModified: now.getTime(),
    });
  }

  /**
   * The rows of every table, checked as a restore will check them. When it would refuse them, the damage an
   * older version of the app can cause is repaired in the database first, and only what is left is refused.
   */
  private async restorableData(): Promise<BackupData> {
    const data = await this.db.transaction('r', this.db.tables, () => this.readTables());
    if (!this.refusal(data)) return data;
    const repaired = await this.db.transaction('rw', this.db.tables, async (tx) => {
      await this.rowRepair.migrate(tx);
      return this.readTables();
    });
    const refusal = this.refusal(repaired);
    if (!refusal) return repaired;
    throw new BackupExportError(
      'not-restorable',
      `No backup was made, because it could not be restored. ${refusal.message}`,
    );
  }

  private async readTables(): Promise<BackupData> {
    const tables = this.db.tables;
    const rows = await Promise.all(tables.map((table) => table.toArray()));
    return Object.fromEntries(tables.map((table, index) => [table.name, rows[index]]));
  }

  // Why a restore would refuse the data, if it would. Checks the rows as they will be read back, not as they
  // are stored: JSON drops an undefined field, which is fine, and turns NaN into null, which is not.
  private refusal(data: BackupData): BackupImportError | undefined {
    const written: unknown = JSON.parse(JSON.stringify(data));
    try {
      this.validation.validateData(written, this.db.verno);
      return undefined;
    } catch (error) {
      if (error instanceof BackupImportError) return error;
      throw error;
    }
  }
}
