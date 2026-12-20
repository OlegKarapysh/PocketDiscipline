import { Service, inject } from '@angular/core';
import { version } from '../../../../../package.json';
import { DbService } from '../../../database/db.service';
import { CURRENT_USER_ID } from '../../../core/models/user.model';
import { toDateKey } from '../../../core/dates/date-key';
import { BACKUP_FORMAT, BACKUP_FORMAT_VERSION } from '../constants/backup-format.const';
import type { BackupEnvelope } from '../models/backup-envelope.model';
import type { BackupFile } from '../models/backup-file.model';
import type { BackupHeader } from '../models/backup-header.model';
import type { BackupProtection } from '../models/backup-protection.type';
import type { EncryptedBackupEnvelope } from '../models/encrypted-backup-envelope.model';
import { BackupEncryptionService } from './backup-encryption.service';

@Service()
export class BackupExportService {
  private readonly db = inject(DbService);
  private readonly encryption = inject(BackupEncryptionService);

  async recordExport(): Promise<void> {
    await this.db.users.update(CURRENT_USER_ID, { lastExportedAt: Date.now() });
  }

  /**
   * Builds the backup file of the whole database: plain, or locked with the passphrase (spec 016).
   * The only place a backup file is made, for share, download and Drive alike. Keeps no passphrase.
   */
  async createBackup(protection: BackupProtection): Promise<BackupFile> {
    const now = new Date();
    const tables = this.db.tables;
    const rows = await this.db.transaction('r', tables, () => Promise.all(tables.map((table) => table.toArray())));
    const header: BackupHeader = {
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_FORMAT_VERSION,
      schemaVersion: this.db.verno,
      appVersion: version,
      exportedAt: now.toISOString(),
    };
    const data = Object.fromEntries(tables.map((table, index) => [table.name, rows[index]]));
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
}
