import type { BACKUP_FORMAT } from '../constants/backup-format.const';

/** The readable part of every backup file, plain or encrypted (spec 014). */
export interface BackupHeader {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  schemaVersion: number;
  appVersion: string;
  exportedAt: string;
}
