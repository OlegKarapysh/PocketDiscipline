import { Service, inject } from '@angular/core';
import type { DriveBackupEntry } from '../models/drive-backup-entry.model';
import { DriveError } from '../models/drive-error.model';
import { BackupExportService } from './backup-export.service';
import { DriveConnectionService } from './drive-connection.service';
import { GoogleAuthService } from './google-auth.service';
import { GoogleDriveService } from './google-drive.service';

// Every method that may need Google's window asks for the token as its first statement, before any await,
// so the request still runs inside the user's tap (contracts/google-access.md, "The tap rule").
@Service()
export class DriveBackupService {
  private readonly auth = inject(GoogleAuthService);
  private readonly drive = inject(GoogleDriveService);
  private readonly connections = inject(DriveConnectionService);
  private readonly exporter = inject(BackupExportService);

  /** The Google account this device backs up to, or undefined when Drive is not connected here. */
  readonly connection = this.connections.connection;

  /** Loads Google's script ahead of a tap. Call it only on a device that is already connected. */
  load(): Promise<void> {
    return this.auth.load();
  }

  /** Asks Google for access, then remembers the account on this device. Stores nothing on failure. */
  async connect(): Promise<void> {
    const granted = this.auth.token();
    const token = await granted;
    const account = await this.guard(this.drive.about(token)).catch((error: unknown) => {
      this.auth.dropToken();
      throw error;
    });
    this.connections.save({ ...account, connectedAt: Date.now() });
  }

  /**
   * Stores the backup that Export data would produce as a new file in the Drive folder, creating the
   * folder when it is missing. Last backup is recorded only once Drive confirms the file (FR-011).
   */
  async backUp(): Promise<void> {
    const granted = this.auth.token(this.connection()?.email);
    const token = await granted;
    const file = await this.exporter.createBackup();
    // createBackup() stamps the file with the envelope's exportedAt.
    const exportedAt = new Date(file.lastModified).toISOString();
    await this.guard(
      (async () => {
        const folderId = (await this.drive.findFolder(token)) ?? (await this.drive.createFolder(token));
        await this.drive.upload(token, file, exportedAt, folderId);
      })(),
    );
    // The file is in Drive; failing to record the time must not report the backup as failed.
    await this.exporter.recordExport().catch(() => undefined);
  }

  /** The backups this app stored in the connected account, newest first. */
  async listBackups(): Promise<DriveBackupEntry[]> {
    const granted = this.auth.token(this.connection()?.email);
    return this.guard(this.drive.listBackups(await granted));
  }

  /** Downloads one backup for spec 015's review. Writes nothing on the device. */
  async fetchBackup(entry: DriveBackupEntry): Promise<File> {
    const granted = this.auth.token(this.connection()?.email);
    return this.guard(this.drive.download(await granted, entry));
  }

  /**
   * Forgets the account on this device whatever happens, after asking Google to withdraw the app's
   * access. `revoked` is false when Google did not confirm it. Never touches the files in Drive.
   */
  async disconnect(): Promise<{ revoked: boolean }> {
    const granted = this.auth.token(this.connection()?.email);
    let revoked: boolean;
    try {
      revoked = await this.auth.revoke(await granted);
    } catch {
      revoked = false;
    } finally {
      this.auth.dropToken();
      this.connections.clear();
    }
    return { revoked };
  }

  // Drive refused the token: forget it, so the next tap asks Google again (FR-017).
  private guard<T>(request: Promise<T>): Promise<T> {
    return request.catch((error: unknown) => {
      if (error instanceof DriveError && error.kind === 'access') this.auth.dropToken();
      throw error;
    });
  }
}
