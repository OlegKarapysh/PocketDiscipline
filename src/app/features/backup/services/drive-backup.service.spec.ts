import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbService } from '../../../database/db.service';
import { openEmptyDb } from '../../../shared/testing/empty-db';
import { DRIVE_CONNECTION_STORAGE_KEY } from '../constants/google-drive.const';
import type { BackupEnvelope } from '../models/backup-envelope.model';
import type { DriveBackupEntry } from '../models/drive-backup-entry.model';
import type { DriveConnection } from '../models/drive-connection.model';
import { DriveError } from '../models/drive-error.model';
import type { DriveErrorKind } from '../models/drive-error-kind.type';
import { BackupExportService } from './backup-export.service';
import { BackupPassphraseService } from './backup-passphrase.service';
import { BackupExportError } from '../models/backup-export-error.model';
import type { EncryptedBackupEnvelope } from '../models/encrypted-backup-envelope.model';
import { DriveBackupService } from './drive-backup.service';
import { DriveConnectionService } from './drive-connection.service';
import { GoogleAuthService } from './google-auth.service';
import { GoogleDriveService } from './google-drive.service';

describe('DriveBackupService', () => {
  const connection: DriveConnection = { email: 'ada@example.com', displayName: 'Ada', connectedAt: 1 };
  const entry: DriveBackupEntry = { id: 'f1', name: 'renamed.txt', exportedAt: '2026-01-01T00:00:00.000Z', size: 10 };
  let db: DbService;
  let service: DriveBackupService;
  let auth: {
    load: ReturnType<typeof vi.fn<() => Promise<void>>>;
    token: ReturnType<typeof vi.fn<(hint?: string) => Promise<string>>>;
    dropToken: ReturnType<typeof vi.fn>;
    revoke: ReturnType<typeof vi.fn<(token: string) => Promise<boolean>>>;
  };
  let drive: {
    about: ReturnType<typeof vi.fn<(token: string) => Promise<{ email: string; displayName: string }>>>;
    findFolder: ReturnType<typeof vi.fn<(token: string) => Promise<string | undefined>>>;
    createFolder: ReturnType<typeof vi.fn<(token: string) => Promise<string>>>;
    upload: ReturnType<
      typeof vi.fn<(token: string, file: File, exportedAt: string, folderId: string) => Promise<string>>
    >;
    listBackups: ReturnType<typeof vi.fn<(token: string) => Promise<DriveBackupEntry[]>>>;
    download: ReturnType<typeof vi.fn<(token: string, picked: DriveBackupEntry) => Promise<File>>>;
  };

  const tables = () => Promise.all(db.tables.map((table) => table.toArray()));
  const lastExportedAt = async () => (await db.users.get(1))?.lastExportedAt;
  const deferred = <T>() => {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((done, fail) => {
      resolve = done;
      reject = fail;
    });
    return { promise, resolve, reject };
  };
  const connect = () => {
    TestBed.inject(DriveConnectionService).save(connection);
  };

  beforeEach(async () => {
    vi.setSystemTime(new Date(2026, 0, 4, 12));
    auth = {
      load: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
      token: vi.fn<(hint?: string) => Promise<string>>().mockResolvedValue('token-1'),
      dropToken: vi.fn(),
      revoke: vi.fn<(token: string) => Promise<boolean>>().mockResolvedValue(true),
    };
    drive = {
      about: vi.fn().mockResolvedValue({ email: connection.email, displayName: connection.displayName }),
      findFolder: vi.fn().mockResolvedValue('folder-1'),
      createFolder: vi.fn().mockResolvedValue('folder-new'),
      upload: vi.fn().mockResolvedValue('file-1'),
      listBackups: vi.fn().mockResolvedValue([entry]),
      download: vi.fn().mockResolvedValue(new File(['backup'], entry.name, { type: 'text/plain' })),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: GoogleAuthService, useValue: auth },
        { provide: GoogleDriveService, useValue: drive },
      ],
    });
    db = await openEmptyDb();
    await db.users.put({ id: 1, name: 'Current', balance: 100, createdAt: 1, updatedAt: 1 });
    service = TestBed.inject(DriveBackupService);
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  describe('connecting', () => {
    it('stores the connection only after Google granted access and Drive named the account', async () => {
      const granted = deferred<string>();
      auth.token.mockReturnValue(granted.promise);
      const connecting = service.connect();
      expect(auth.token).toHaveBeenCalled();
      expect(service.connection()).toBeUndefined();
      granted.resolve('token-1');
      await connecting;
      expect(drive.about).toHaveBeenCalledWith('token-1');
      expect(service.connection()).toEqual({ ...connection, connectedAt: Date.now() });
      expect(localStorage.getItem(DRIVE_CONNECTION_STORAGE_KEY)).toContain(connection.email);
    });

    it('stores nothing and drops the token when Drive cannot name the account', async () => {
      drive.about.mockRejectedValue(new DriveError('busy', 503));
      await expect(service.connect()).rejects.toMatchObject({ kind: 'busy' });
      expect(auth.dropToken).toHaveBeenCalled();
      expect(service.connection()).toBeUndefined();
      expect(localStorage.getItem(DRIVE_CONNECTION_STORAGE_KEY)).toBeNull();
    });

    it('stores nothing when the user closes Google’s window', async () => {
      auth.token.mockRejectedValue(new DriveError('cancelled'));
      await expect(service.connect()).rejects.toMatchObject({ kind: 'cancelled' });
      expect(drive.about).not.toHaveBeenCalled();
      expect(service.connection()).toBeUndefined();
    });

    it('is the active operation until it ends, refusing a second one meanwhile', async () => {
      const granted = deferred<string>();
      auth.token.mockReturnValue(granted.promise);
      const connecting = service.connect();
      expect(service.activeOperation()).toBe('connect');
      await expect(service.connect()).rejects.toMatchObject({ kind: 'busy' });
      granted.resolve('token-1');
      await connecting;
      expect(service.activeOperation()).toBeUndefined();
    });

    it('does not ask Drive again whose token it is when a backup follows with the same token', async () => {
      await service.connect();
      await service.backUp();
      expect(drive.about).toHaveBeenCalledTimes(1);
    });

    it('hints the account again once the user connected anew after picking another one', async () => {
      connect();
      drive.about.mockResolvedValueOnce({ email: 'other@example.com', displayName: 'Other' });
      await expect(service.listBackups()).rejects.toMatchObject({ kind: 'access' });
      await service.connect();
      await service.listBackups();
      expect(auth.token).toHaveBeenLastCalledWith(connection.email);
    });

    it('loads Google’s script on request', async () => {
      await service.load();
      expect(auth.load).toHaveBeenCalled();
    });
  });

  describe('backing up', () => {
    beforeEach(connect);

    it('asks for the token before it awaits anything, hinting the connected email', () => {
      void service.backUp();
      expect(auth.token).toHaveBeenCalledWith(connection.email);
    });

    describe('with Encrypt backups on', () => {
      const protection = { encrypted: true as const, passphrase: 'synthetic passphrase' };
      const forBackup = () => vi.spyOn(TestBed.inject(BackupPassphraseService), 'forBackup');

      it('asks Google for the token before it asks for the passphrase', async () => {
        const asked = forBackup().mockResolvedValue(protection);
        const backingUp = service.backUp();
        expect(auth.token).toHaveBeenCalled();
        expect(asked).not.toHaveBeenCalled();
        await backingUp;
        expect(auth.token.mock.invocationCallOrder[0]).toBeLessThan(asked.mock.invocationCallOrder[0]);
      });

      it('uploads the encrypted file, tagged with its export time', async () => {
        forBackup().mockResolvedValue(protection);
        const create = vi.spyOn(TestBed.inject(BackupExportService), 'createBackup');
        await service.backUp();
        expect(create).toHaveBeenCalledWith(protection);
        const file: File = await (create.mock.results[0].value as Promise<File>);
        const envelope = JSON.parse(await file.text()) as EncryptedBackupEnvelope;
        expect(envelope.encrypted).toBe(true);
        expect(drive.upload).toHaveBeenCalledWith('token-1', file, envelope.exportedAt, 'folder-1');
        expect(new Date(file.lastModified).toISOString()).toBe(envelope.exportedAt);
        expect(await lastExportedAt()).toBe(Date.now());
      });

      it('ends as cancelled, uploading nothing, when the passphrase dialog is cancelled', async () => {
        forBackup().mockResolvedValue(undefined);
        const create = vi.spyOn(TestBed.inject(BackupExportService), 'createBackup');
        await expect(service.backUp()).rejects.toEqual(new DriveError('cancelled'));
        expect(create).not.toHaveBeenCalled();
        expect(drive.upload).not.toHaveBeenCalled();
        expect(await lastExportedAt()).toBeUndefined();
        expect(service.activeOperation()).toBeUndefined();
      });

      it('says it waits for the passphrase only while the dialog is open', async () => {
        let answer!: (value: typeof protection | undefined) => void;
        forBackup().mockReturnValue(
          new Promise((resolve) => {
            answer = resolve;
          }),
        );
        expect(service.passphrasePending()).toBe(false);
        const backingUp = service.backUp().catch(() => undefined);
        await vi.waitFor(() => {
          expect(service.passphrasePending()).toBe(true);
        });
        answer(undefined);
        await backingUp;
        expect(service.passphrasePending()).toBe(false);
      });

      it('passes a backup too large to lock through as it is, uploading nothing', async () => {
        forBackup().mockResolvedValue(protection);
        const tooLarge = new BackupExportError('too-large', 'too large');
        vi.spyOn(TestBed.inject(BackupExportService), 'createBackup').mockRejectedValue(tooLarge);
        await expect(service.backUp()).rejects.toBe(tooLarge);
        expect(drive.findFolder).not.toHaveBeenCalled();
        expect(drive.upload).not.toHaveBeenCalled();
        expect(await lastExportedAt()).toBeUndefined();
      });
    });

    it('uploads exactly the file Export data would produce, tagged with its export time', async () => {
      const exporter = TestBed.inject(BackupExportService);
      const create = vi.spyOn(exporter, 'createBackup');
      await service.backUp();
      const file: File = await (create.mock.results[0].value as Promise<File>);
      const envelope = JSON.parse(await file.text()) as BackupEnvelope;
      expect(drive.upload).toHaveBeenCalledWith('token-1', file, envelope.exportedAt, 'folder-1');
      expect(drive.createFolder).not.toHaveBeenCalled();
    });

    it('creates the folder when none is found', async () => {
      drive.findFolder.mockResolvedValue(undefined);
      await service.backUp();
      expect(drive.createFolder).toHaveBeenCalledWith('token-1');
      expect(drive.upload).toHaveBeenCalledWith('token-1', expect.any(File), expect.any(String), 'folder-new');
    });

    it('records the backup only once Drive confirms the stored file', async () => {
      const stored = deferred<string>();
      drive.upload.mockReturnValue(stored.promise);
      const backingUp = service.backUp();
      await vi.waitFor(() => {
        expect(drive.upload).toHaveBeenCalled();
      });
      expect(await lastExportedAt()).toBeUndefined();
      stored.resolve('file-1');
      await backingUp;
      expect(await lastExportedAt()).toBe(Date.now());
    });

    it.each<DriveErrorKind>(['offline', 'full', 'busy', 'failed'])(
      'leaves Last backup unchanged when the upload fails as %s',
      async (kind) => {
        drive.upload.mockRejectedValue(new DriveError(kind));
        await expect(service.backUp()).rejects.toMatchObject({ kind });
        expect(await lastExportedAt()).toBeUndefined();
        expect(auth.dropToken).not.toHaveBeenCalled();
      },
    );

    it('drops the token when Drive refuses it', async () => {
      drive.findFolder.mockRejectedValue(new DriveError('access', 401));
      await expect(service.backUp()).rejects.toMatchObject({ kind: 'access' });
      expect(auth.dropToken).toHaveBeenCalled();
      expect(drive.upload).not.toHaveBeenCalled();
      expect(await lastExportedAt()).toBeUndefined();
    });

    it('builds no backup when Google gives no token', async () => {
      const create = vi.spyOn(TestBed.inject(BackupExportService), 'createBackup');
      auth.token.mockRejectedValue(new DriveError('blocked'));
      await expect(service.backUp()).rejects.toMatchObject({ kind: 'blocked' });
      expect(create).not.toHaveBeenCalled();
    });

    it('never puts the connection or the token into the backup file', async () => {
      auth.token.mockResolvedValue('secret-token-value');
      await service.backUp();
      const content = await drive.upload.mock.calls[0][1].text();
      expect(content).not.toContain('secret-token-value');
      expect(content).not.toContain(connection.email);
      expect(content).not.toContain(DRIVE_CONNECTION_STORAGE_KEY);
    });

    it('verifies a newly issued token belongs to the connected account and forces account choice on retry', async () => {
      drive.about.mockResolvedValueOnce({ email: 'other@example.com', displayName: 'Other' });
      await expect(service.backUp()).rejects.toMatchObject({ kind: 'access' });
      expect(auth.dropToken).toHaveBeenCalled();
      expect(drive.upload).not.toHaveBeenCalled();

      auth.token.mockResolvedValueOnce('token-2');
      drive.about.mockResolvedValueOnce({ email: connection.email, displayName: connection.displayName });
      await service.backUp();
      expect(auth.token).toHaveBeenLastCalledWith(undefined);
      expect(drive.upload).toHaveBeenCalledWith('token-2', expect.any(File), expect.any(String), 'folder-1');

      // Reusing an already-verified token makes no extra about() request.
      drive.about.mockClear();
      auth.token.mockResolvedValueOnce('token-2');
      await service.backUp();
      expect(drive.about).not.toHaveBeenCalled();
      expect(auth.token).toHaveBeenLastCalledWith(connection.email);
    });

    it('tracks the active operation and rejects concurrent backup or disconnect calls', async () => {
      const stored = deferred<string>();
      drive.upload.mockReturnValue(stored.promise);
      const backingUp = service.backUp();
      expect(service.activeOperation()).toBe('backup');
      await expect(service.backUp()).rejects.toMatchObject({ kind: 'busy' });
      await expect(service.disconnect()).rejects.toMatchObject({ kind: 'busy' });
      stored.resolve('file-1');
      await backingUp;
      expect(service.activeOperation()).toBeUndefined();
    });
  });

  describe('restoring', () => {
    beforeEach(connect);

    it('asks for the token before it awaits anything and lists what Drive returns', async () => {
      const listing = service.listBackups();
      expect(auth.token).toHaveBeenCalledWith(connection.email);
      await expect(listing).resolves.toEqual([entry]);
      expect(drive.listBackups).toHaveBeenCalledWith('token-1');
    });

    it('fetches the picked backup as a file with its Drive name, writing nothing', async () => {
      const before = await tables();
      const fetching = service.fetchBackup(entry);
      expect(auth.token).toHaveBeenCalledWith(connection.email);
      const file = await fetching;
      expect(drive.download).toHaveBeenCalledWith('token-1', entry);
      expect(file.name).toBe('renamed.txt');
      expect(await tables()).toEqual(before);
    });

    it('reports a backup deleted since the list was loaded', async () => {
      drive.download.mockRejectedValue(new DriveError('failed', 404));
      await expect(service.fetchBackup(entry)).rejects.toMatchObject({ kind: 'failed', status: 404 });
    });

    it('drops the token when Drive refuses it', async () => {
      drive.listBackups.mockRejectedValue(new DriveError('access', 401));
      await expect(service.listBackups()).rejects.toMatchObject({ kind: 'access' });
      expect(auth.dropToken).toHaveBeenCalled();
    });

    it('rejects listing or fetching when Google returns a token for another account', async () => {
      drive.about.mockResolvedValue({ email: 'other@example.com', displayName: 'Other' });
      await expect(service.listBackups()).rejects.toMatchObject({ kind: 'access' });
      await expect(service.fetchBackup(entry)).rejects.toMatchObject({ kind: 'access' });
      expect(drive.listBackups).not.toHaveBeenCalled();
      expect(drive.download).not.toHaveBeenCalled();
    });
  });

  describe('disconnecting', () => {
    beforeEach(connect);

    it('revokes with the token from the tap, then forgets the account and the token', async () => {
      const result = service.disconnect();
      expect(auth.token).toHaveBeenCalledWith(connection.email);
      await expect(result).resolves.toEqual({ revoked: true });
      expect(auth.revoke).toHaveBeenCalledWith('token-1');
      expect(auth.dropToken).toHaveBeenCalled();
      expect(service.connection()).toBeUndefined();
      expect(localStorage.getItem(DRIVE_CONNECTION_STORAGE_KEY)).toBeNull();
    });

    it.each<DriveErrorKind>(['cancelled', 'blocked', 'denied', 'offline'])(
      'still disconnects, unrevoked, when Google gives no token (%s)',
      async (kind) => {
        auth.token.mockRejectedValue(new DriveError(kind));
        await expect(service.disconnect()).resolves.toEqual({ revoked: false });
        expect(auth.revoke).not.toHaveBeenCalled();
        expect(auth.dropToken).toHaveBeenCalled();
        expect(service.connection()).toBeUndefined();
      },
    );

    it('is the active operation until it ends, refusing a backup meanwhile', async () => {
      const revoked = deferred<boolean>();
      auth.revoke.mockReturnValue(revoked.promise);
      const disconnecting = service.disconnect();
      expect(service.activeOperation()).toBe('disconnect');
      await expect(service.backUp()).rejects.toMatchObject({ kind: 'busy' });
      revoked.resolve(true);
      await disconnecting;
      expect(service.activeOperation()).toBeUndefined();
    });

    it('reports not revoked when Google does not confirm', async () => {
      auth.revoke.mockResolvedValue(false);
      await expect(service.disconnect()).resolves.toEqual({ revoked: false });
      expect(service.connection()).toBeUndefined();
    });

    it('never touches the files in Drive', async () => {
      await service.disconnect();
      expect(drive.findFolder).not.toHaveBeenCalled();
      expect(drive.createFolder).not.toHaveBeenCalled();
      expect(drive.upload).not.toHaveBeenCalled();
      expect(drive.listBackups).not.toHaveBeenCalled();
      expect(drive.download).not.toHaveBeenCalled();
    });

    it('still disconnects locally without revoking when the token throws synchronously or belongs to another account', async () => {
      auth.token.mockImplementationOnce(() => {
        throw new Error('GIS threw');
      });
      await expect(service.disconnect()).resolves.toEqual({ revoked: false });
      expect(auth.dropToken).toHaveBeenCalled();
      expect(service.connection()).toBeUndefined();

      connect();
      auth.revoke.mockClear();
      drive.about.mockResolvedValueOnce({ email: 'other@example.com', displayName: 'Other' });
      await expect(service.disconnect()).resolves.toEqual({ revoked: false });
      expect(auth.revoke).not.toHaveBeenCalled();
      expect(service.connection()).toBeUndefined();
    });
  });
});
