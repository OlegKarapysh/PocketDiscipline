// Injected at build/serve time via Angular CLI `--define=__GOOGLE_CLIENT_ID__=...` (loaded from
// `process.env.GOOGLE_CLIENT_ID` or `.env.local` by `scripts/ng-with-env.mjs`). Falls back to ''
// when undefined so `tsc`, Vitest (`@angular/build:unit-test` has no `define`), and Playwright fakes
// work with zero local config.
declare const __GOOGLE_CLIENT_ID__: string | undefined;

export const GOOGLE_CLIENT_ID = typeof __GOOGLE_CLIENT_ID__ === 'string' ? __GOOGLE_CLIENT_ID__ : '';

export const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export const DRIVE_FOLDER_NAME = 'PocketDiscipline Backups';
export const DRIVE_FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';

// Private Drive appProperties: only this app's Cloud project can read them, and they survive renames.
export const DRIVE_BACKUP_PROPERTY = 'pdBackup';
export const DRIVE_FOLDER_PROPERTY = 'pdBackupFolder';
export const DRIVE_EXPORTED_AT_PROPERTY = 'exportedAt';

// A device setting outside Dexie, so backups never carry it and restores never change it.
export const DRIVE_CONNECTION_STORAGE_KEY = 'pocket-discipline.drive-connection';
