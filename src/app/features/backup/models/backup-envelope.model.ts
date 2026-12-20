import type { BackupData } from './backup-data.type';
import type { BackupHeader } from './backup-header.model';

/** A plain backup file: the header with `encrypted: false` and the table data, as spec 014 writes it. */
export type BackupEnvelope = BackupHeader & { encrypted: false; data: BackupData };
