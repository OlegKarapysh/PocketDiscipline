import type { BackupData } from './backup-data.type';
import type { BackupHeader } from './backup-header.model';

export type BackupEnvelope = BackupHeader & { encrypted: false; data: BackupData };
