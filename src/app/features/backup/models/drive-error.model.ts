import type { DriveErrorKind } from './drive-error-kind.type';

// The message names only the kind and the HTTP status: never a token, a response body or backup content.
// Components turn the kind into the user-facing text.
export class DriveError extends Error {
  constructor(
    readonly kind: DriveErrorKind,
    readonly status?: number,
  ) {
    super(status === undefined ? `Google Drive: ${kind}` : `Google Drive: ${kind} (HTTP ${String(status)})`);
    this.name = 'DriveError';
  }
}
