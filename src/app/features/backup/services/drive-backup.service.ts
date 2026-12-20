import { Service, inject, signal } from '@angular/core';
import type { DriveBackupEntry } from '../models/drive-backup-entry.model';
import { DriveError } from '../models/drive-error.model';
import type { DriveOperation } from '../models/drive-operation.type';
import { BackupExportService } from './backup-export.service';
import { BackupPassphraseService } from './backup-passphrase.service';
import { DriveConnectionService } from './drive-connection.service';
import { GoogleAuthService } from './google-auth.service';
import { GoogleDriveService } from './google-drive.service';

// Every method that may need Google's window asks for the token as its first statement, before any await,
// so the request still runs inside the user's tap (contracts/google-access.md, "The tap rule"). A backup
// asks for its passphrase only after that, so the passphrase dialog never uses up the tap (spec 016).
@Service()
export class DriveBackupService {
  private readonly auth = inject(GoogleAuthService);
  private readonly drive = inject(GoogleDriveService);
  private readonly connections = inject(DriveConnectionService);
  private readonly exporter = inject(BackupExportService);
  private readonly passphrase = inject(BackupPassphraseService);
  private readonly operation = signal<DriveOperation | undefined>(undefined);
  private readonly askingPassphrase = signal(false);
  private verifiedToken?: { token: string; email: string };
  private reselectAccount = false;

  /** The Google account this device backs up to, or undefined when Drive is not connected here. */
  readonly connection = this.connections.connection;

  /** The active Settings Drive operation, shared across remounts so only one runs at a time (FR-010). */
  readonly activeOperation = this.operation.asReadonly();

  /** True while a backup waits for its passphrase dialog; the backup itself has not started yet. */
  readonly passphrasePending = this.askingPassphrase.asReadonly();

  /** Loads Google's script ahead of a tap. Call it only on a device that is already connected. */
  load(): Promise<void> {
    return this.auth.load();
  }

  /** Asks Google for access, then remembers the account on this device. Stores nothing on failure. */
  async connect(): Promise<void> {
    if (this.operation()) throw new DriveError('busy');
    this.operation.set('connect');
    try {
      const granted = this.auth.token();
      const token = await granted;
      const account = await this.guard(this.drive.about(token)).catch((error: unknown) => {
        this.clearToken();
        throw error;
      });
      this.verifiedToken = { token, email: account.email.toLowerCase() };
      this.reselectAccount = false;
      this.connections.save({ ...account, connectedAt: Date.now() });
    } finally {
      this.operation.set(undefined);
    }
  }

  /**
   * Stores the backup that Export data would produce as a new file in the Drive folder, creating the
   * folder when it is missing. Last backup is recorded only once Drive confirms the file (FR-011).
   * Rejects with DriveError `cancelled` when the passphrase dialog is cancelled, and with
   * BackupExportError `too-large` or `lock-failed` when the backup is too large to lock or cannot be locked.
   */
  async backUp(): Promise<void> {
    if (this.operation()) throw new DriveError('busy');
    this.operation.set('backup');
    try {
      const expected = this.connection()?.email;
      const granted = this.requestToken(expected);
      const token = await this.verifyToken(granted, expected);
      this.askingPassphrase.set(true);
      const protection = await this.passphrase.forBackup().finally(() => {
        this.askingPassphrase.set(false);
      });
      if (!protection) throw new DriveError('cancelled');
      const file = await this.exporter.createBackup(protection);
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
    } finally {
      this.operation.set(undefined);
    }
  }

  /** The backups this app stored in the connected account, newest first. */
  async listBackups(): Promise<DriveBackupEntry[]> {
    const expected = this.connection()?.email;
    const granted = this.requestToken(expected);
    const token = await this.verifyToken(granted, expected);
    return this.guard(this.drive.listBackups(token));
  }

  /** Downloads one backup for spec 015's review. Writes nothing on the device. */
  async fetchBackup(entry: DriveBackupEntry): Promise<File> {
    const expected = this.connection()?.email;
    const granted = this.requestToken(expected);
    const token = await this.verifyToken(granted, expected);
    return this.guard(this.drive.download(token, entry));
  }

  /**
   * Forgets the account on this device whatever happens, after asking Google to withdraw the app's
   * access. `revoked` is false when Google did not confirm it. Never touches the files in Drive.
   */
  async disconnect(): Promise<{ revoked: boolean }> {
    if (this.operation()) throw new DriveError('busy');
    this.operation.set('disconnect');
    let revoked: boolean;
    try {
      const expected = this.connection()?.email;
      const granted = this.requestToken(expected);
      const token = await this.verifyToken(granted, expected);
      this.clearToken();
      revoked = await this.auth.revoke(token);
    } catch {
      revoked = false;
    } finally {
      this.clearToken();
      this.reselectAccount = false;
      this.connections.clear();
      this.operation.set(undefined);
    }
    return { revoked };
  }

  private requestToken(expected: string | undefined): Promise<string> {
    return this.auth.token(this.reselectAccount ? undefined : expected);
  }

  // login_hint is advisory in GIS: verify each newly issued token belongs to the connected account.
  private async verifyToken(granted: Promise<string>, expected: string | undefined): Promise<string> {
    const token = await granted;
    if (!expected) return token;
    const expectedEmail = expected.toLowerCase();
    if (this.verifiedToken?.token === token && this.verifiedToken.email === expectedEmail) return token;
    const account = await this.guard(this.drive.about(token));
    if (account.email.toLowerCase() !== expectedEmail) {
      this.reselectAccount = true;
      this.clearToken();
      throw new DriveError('access');
    }
    this.reselectAccount = false;
    this.verifiedToken = { token, email: expectedEmail };
    return token;
  }

  private clearToken(): void {
    this.verifiedToken = undefined;
    this.auth.dropToken();
  }

  // Drive refused the token: forget it, so the next tap asks Google again (FR-017).
  private guard<T>(request: Promise<T>): Promise<T> {
    return request.catch((error: unknown) => {
      if (error instanceof DriveError && error.kind === 'access') this.clearToken();
      throw error;
    });
  }
}
