// The OAuth Web client ID from Google Cloud (specs/017-google-drive-backup/quickstart.md §2). It is a
// public identifier, not a secret. The placeholder works only against the e2e fake: the feature is not
// merged or deployed until the real ID replaces it.
export const GOOGLE_CLIENT_ID = 'PLACEHOLDER-replace-with-the-oauth-web-client-id.apps.googleusercontent.com';

export const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export const DRIVE_FOLDER_NAME = 'PocketDiscipline Backups';

// Private Drive appProperties: only this app's Cloud project can read them, and they survive renames.
export const DRIVE_BACKUP_PROPERTY = 'pdBackup';
export const DRIVE_FOLDER_PROPERTY = 'pdBackupFolder';
export const DRIVE_EXPORTED_AT_PROPERTY = 'exportedAt';

// A device setting outside Dexie, so backups never carry it and restores never change it.
export const DRIVE_CONNECTION_STORAGE_KEY = 'pocket-discipline.drive-connection';
