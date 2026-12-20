export class BackupExportError extends Error {
  constructor(
    readonly code: 'too-large' | 'lock-failed',
    message: string,
  ) {
    super(message);
    this.name = 'BackupExportError';
  }
}
