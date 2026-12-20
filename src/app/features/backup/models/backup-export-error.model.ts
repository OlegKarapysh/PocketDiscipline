export class BackupExportError extends Error {
  constructor(
    readonly code: 'too-large',
    message: string,
  ) {
    super(message);
    this.name = 'BackupExportError';
  }
}
