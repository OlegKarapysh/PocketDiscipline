export interface DriveBackupEntry {
  id: string;
  name: string;
  /** ISO 8601 export time: the envelope's, or Drive's creation time when that is missing. */
  exportedAt: string;
  size: number;
}
