import { Service, inject } from '@angular/core';
import { DbService } from '../../../database/db.service';
import { BackupSchemaService } from './backup-schema.service';
import { BackupValidationService } from './backup-validation.service';
import { BackupEncryptionService } from './backup-encryption.service';
import type { BackupHeader } from '../models/backup-header.model';
import type { LockedBackup } from '../models/locked-backup.model';
import type { ValidatedBackup } from '../models/validated-backup.model';
import type { DeviceSnapshot } from '../models/device-snapshot.model';
import type { BackupData } from '../models/backup-data.type';
import { BackupImportError } from '../models/backup-import-error.model';
import { PomodoroTimerService } from '../../pomodoro/services/pomodoro-timer.service';
import { BACKUP_TABLES } from '../validation/backup-schema.const';
import { isRow } from '../validation/is-row';

@Service()
export class BackupImportService {
  private readonly db = inject(DbService);
  private readonly validation = inject(BackupValidationService);
  private readonly encryption = inject(BackupEncryptionService);
  private readonly schema = inject(BackupSchemaService);
  private readonly timer = inject(PomodoroTimerService);

  /**
   * Checks a backup without writing anything. A plain file comes back ready for review; an encrypted one
   * comes back locked, with only its readable header, until `unlock()` is given its passphrase.
   */
  async prepare(file: File): Promise<ValidatedBackup | LockedBackup> {
    const envelope = await this.validation.validate(file, this.db.verno);
    if (envelope.encrypted) {
      const { encrypted: _encrypted, encryption, ...header } = envelope;
      return { locked: true, header, encryption };
    }
    const { encrypted: _encrypted, data, ...header } = envelope;
    return this.review(header, data);
  }

  /**
   * Decrypts a locked backup and checks it exactly as `prepare()` checks a plain file. Rejects with
   * BackupImportError `wrong-passphrase` for a wrong passphrase or an altered file; the backup stays
   * locked and may be tried again. Writes nothing.
   */
  async unlock(locked: LockedBackup, passphrase: string): Promise<ValidatedBackup> {
    const data = await this.encryption.decrypt(locked.header, locked.encryption, passphrase);
    return this.review(locked.header, this.validation.validateData(data, locked.header.schemaVersion));
  }

  // The one path from data checked at its own schema to a reviewable backup, for plain and unlocked files alike.
  private review(header: BackupHeader, source: BackupData): ValidatedBackup {
    const transformed = header.schemaVersion !== this.db.verno;
    // A current-schema file was already validated against this schema; only upgraded data is checked again.
    const data = transformed
      ? this.validation.validateData(this.schema.upgrade(source, header.schemaVersion, this.db.verno), this.db.verno)
      : source;
    const profile = data['users'][0];
    if (
      typeof profile !== 'object' ||
      profile === null ||
      !('balance' in profile) ||
      typeof profile.balance !== 'number'
    )
      throw new Error('The backup profile is invalid.');
    return {
      envelope: { ...header, encrypted: false, data },
      transformed,
      counts: Object.fromEntries(Object.entries(data).map(([table, rows]) => [table, rows.length])),
      balance: profile.balance,
    };
  }

  async snapshot(): Promise<DeviceSnapshot> {
    await this.db.open();
    await this.timer.ready();
    return this.db.transaction('r', this.db.tables, () => this.readSnapshot());
  }

  async replace(prepared: ValidatedBackup, baseline: DeviceSnapshot): Promise<void> {
    const hold = await this.timer.holdForReplacement();
    try {
      await this.db.transaction('rw', this.db.tables, async () => {
        const current = await this.readSnapshot();
        if (current.canonical !== baseline.canonical)
          throw new BackupImportError(
            'device-changed',
            'Data on this device changed. Review the updated values and confirm again.',
          );
        for (const table of this.db.tables) await table.clear();
        const batchSize = 1000;
        for (const table of this.db.tables) {
          const rows = prepared.envelope.data[table.name];
          for (let index = 0; index < rows.length; index += batchSize)
            await table.bulkAdd(rows.slice(index, index + batchSize));
        }
        await this.db.users.update(1, { lastExportedAt: Date.parse(prepared.envelope.exportedAt) });
      });
    } catch (error) {
      hold.release();
      if (error instanceof BackupImportError) throw error;
      throw new BackupImportError(
        'storage-failed',
        'Could not restore the backup. Your data was preserved. Try again.',
      );
    }
    hold.commit();
  }

  private async readSnapshot(): Promise<DeviceSnapshot> {
    const data: BackupData = Object.fromEntries<unknown[]>(
      await Promise.all(
        this.db.tables.map(async (table) => {
          const rows: unknown[] = await table.toArray();
          return [table.name, rows] as const;
        }),
      ),
    );
    const profile = data['users'][0];
    if (!isRow(profile) || typeof profile['balance'] !== 'number')
      throw new Error('Could not load the current profile.');
    const canonical = JSON.stringify(
      Object.fromEntries(
        Object.entries(BACKUP_TABLES)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([table, descriptor]) => [
            table,
            [...data[table]]
              .sort((a, b) => {
                if (!isRow(a) || !isRow(b)) return 0;
                const x = a[descriptor.key];
                const y = b[descriptor.key];
                if (typeof x === 'number' && typeof y === 'number') return x - y;
                return String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
              })
              .map((row) => this.ordered(row)),
          ]),
      ),
    );
    return {
      canonical,
      counts: Object.fromEntries(Object.entries(data).map(([table, rows]) => [table, rows.length])),
      balance: profile['balance'],
    };
  }
  private ordered(value: unknown): unknown {
    if (value === undefined) return ['undefined'];
    if (value === null) return ['null'];
    if (typeof value === 'number') return ['number', Object.is(value, -0) ? '-0' : String(value)];
    if (value instanceof Date) return ['date', value.getTime()];
    if (Array.isArray(value)) return ['array', value.map((item) => this.ordered(item))];
    if (isRow(value))
      return [
        'object',
        Object.keys(value)
          .sort()
          .map((key) => [key, this.ordered(value[key])]),
      ];
    return [typeof value, value];
  }
}
