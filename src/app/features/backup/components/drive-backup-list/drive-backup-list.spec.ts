import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DriveBackupEntry } from '../../models/drive-backup-entry.model';
import type { DriveConnection } from '../../models/drive-connection.model';
import { DriveError } from '../../models/drive-error.model';
import { DriveBackupService } from '../../services/drive-backup.service';
import { OnlineStatusService } from '../../services/online-status.service';
import { DriveBackupList } from './drive-backup-list';

describe('DriveBackupList', () => {
  const account: DriveConnection = { email: 'ada@example.com', displayName: 'Ada', connectedAt: 1 };
  const newest: DriveBackupEntry = {
    id: 'b',
    name: 'pocket-discipline-2026-04-01-1200.txt',
    exportedAt: '2026-04-01T12:00:00.000Z',
    size: 20,
  };
  const older: DriveBackupEntry = { id: 'a', name: 'renamed.txt', exportedAt: '2026-01-01T12:00:00.000Z', size: 10 };
  let fixture: ComponentFixture<DriveBackupList>;
  let connection: ReturnType<typeof signal<DriveConnection | undefined>>;
  let online: ReturnType<typeof signal<boolean>>;
  let driveBackup: {
    connection: typeof connection;
    load: ReturnType<typeof vi.fn<() => Promise<void>>>;
    listBackups: ReturnType<typeof vi.fn<() => Promise<DriveBackupEntry[]>>>;
    fetchBackup: ReturnType<typeof vi.fn<(entry: DriveBackupEntry) => Promise<File>>>;
  };
  let picked: File[];
  let busy: boolean[];

  const element = () => fixture.nativeElement as HTMLElement;
  const text = () => element().textContent.replace(/\s+/g, ' ');
  const showButton = () =>
    Array.from(element().querySelectorAll<HTMLButtonElement>('button')).find((button) =>
      button.textContent.includes('Show Drive backups'),
    );
  const rows = () => Array.from(element().querySelectorAll<HTMLButtonElement>('button.row'));
  const alert = () => element().querySelector('[role="alert"]')?.textContent.trim();
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const deferred = <T>() => {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((done, fail) => {
      resolve = done;
      reject = fail;
    });
    return { promise, resolve, reject };
  };
  const create = () => {
    fixture = TestBed.createComponent(DriveBackupList);
    picked = [];
    busy = [];
    fixture.componentInstance.picked.subscribe((file) => picked.push(file));
    fixture.componentInstance.busy.subscribe((value) => busy.push(value));
    fixture.detectChanges();
  };
  const listed = async () => {
    showButton()?.click();
    await settle();
  };

  beforeEach(() => {
    connection = signal<DriveConnection | undefined>(account);
    online = signal(true);
    driveBackup = {
      connection,
      load: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
      listBackups: vi.fn<() => Promise<DriveBackupEntry[]>>().mockResolvedValue([newest, older]),
      fetchBackup: vi
        .fn<(entry: DriveBackupEntry) => Promise<File>>()
        .mockImplementation((entry) => Promise.resolve(new File(['{}'], entry.name, { type: 'text/plain' }))),
    };
    TestBed.configureTestingModule({
      imports: [DriveBackupList],
      providers: [
        { provide: DriveBackupService, useValue: driveBackup },
        { provide: OnlineStatusService, useValue: { online } },
      ],
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows nothing and loads nothing without a connection', () => {
    connection.set(undefined);
    create();
    expect(text().trim()).toBe('');
    expect(driveBackup.load).not.toHaveBeenCalled();
  });

  it('names the account and offers to show its backups, loading Google’s script ahead of the tap', () => {
    create();
    expect(text()).toContain('From Google Drive');
    expect(text()).toContain("Backups saved by this app in ada@example.com's Drive.");
    expect(showButton()?.disabled).toBe(false);
    expect(driveBackup.load).toHaveBeenCalled();
    expect(driveBackup.listBackups).not.toHaveBeenCalled();
  });

  it('shows no list and no empty state until Drive answers', async () => {
    create();
    const listing = deferred<DriveBackupEntry[]>();
    driveBackup.listBackups.mockReturnValue(listing.promise);
    showButton()?.click();
    expect(driveBackup.listBackups).toHaveBeenCalled();
    fixture.detectChanges();
    expect(text()).toContain('Loading backups from Drive…');
    expect(element().querySelector('app-empty-state')).toBeNull();
    expect(rows()).toHaveLength(0);
    listing.resolve([]);
    await settle();
    expect(element().querySelector('app-empty-state')?.textContent).toContain('No backups in Google Drive');
    expect(text()).toContain('A backup file you put in Drive yourself can be opened with Choose backup.');
  });

  it('lists the backups in the order Drive gives, with the export time as the name and the file below', async () => {
    create();
    await listed();
    expect(rows()).toHaveLength(2);
    expect(rows()[0].getAttribute('aria-label')).toContain('2026');
    expect(rows()[0].textContent).toContain('pocket-discipline-2026-04-01-1200.txt');
    expect(rows()[1].textContent).toContain('renamed.txt');
    const description = rows()[1].getAttribute('aria-describedby') ?? '';
    expect(element().querySelector(`[id="${description}"]`)?.textContent).toContain('renamed.txt');
  });

  it('hands the picked backup on as a file and reports busy while it downloads', async () => {
    create();
    await listed();
    busy = [];
    const download = deferred<File>();
    driveBackup.fetchBackup.mockReturnValue(download.promise);
    rows()[1].click();
    expect(driveBackup.fetchBackup).toHaveBeenCalledWith(older);
    fixture.detectChanges();
    expect(rows()[1].textContent).toContain('Downloading…');
    expect(rows().every((row) => row.disabled)).toBe(true);
    expect(busy).toEqual([true]);
    rows()[0].click();
    expect(driveBackup.fetchBackup).toHaveBeenCalledTimes(1);
    const file = new File(['{}'], 'renamed.txt');
    download.resolve(file);
    await settle();
    expect(picked).toEqual([file]);
    expect(busy).toEqual([true, false]);
    expect(rows().every((row) => row.disabled)).toBe(false);
    expect(text()).not.toContain('Downloading…');
  });

  it('disables the rows while the page is busy', async () => {
    create();
    await listed();
    fixture.componentRef.setInput('disabled', true);
    fixture.detectChanges();
    expect(rows().every((row) => row.disabled)).toBe(true);
  });

  it('disables the button offline, skips preloading until online, and says why', () => {
    online.set(false);
    create();
    expect(showButton()?.disabled).toBe(true);
    expect(driveBackup.load).not.toHaveBeenCalled();
    expect(text()).toContain('Connect to the internet to use Google Drive.');
    online.set(true);
    fixture.detectChanges();
    expect(driveBackup.load).toHaveBeenCalledTimes(1);
  });

  it('disables loaded backup rows when the device goes offline', async () => {
    create();
    await listed();
    online.set(false);
    fixture.detectChanges();
    expect(rows().every((row) => row.disabled)).toBe(true);
    expect(text()).toContain('Connect to the internet to use Google Drive.');
  });

  it('says a backup deleted since the list loaded is gone, keeps busy across reload, and lists again', async () => {
    create();
    await listed();
    busy = [];
    const reload = deferred<DriveBackupEntry[]>();
    driveBackup.fetchBackup.mockRejectedValue(new DriveError('failed', 404));
    driveBackup.listBackups.mockReturnValue(reload.promise);
    rows()[1].click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(driveBackup.listBackups).toHaveBeenCalledTimes(2);
    });
    expect(busy).toEqual([true]);
    expect(rows().map((row) => row.textContent)).toEqual([expect.stringContaining(newest.name)]);
    reload.resolve([newest]);
    await settle();
    expect(alert()).toBe('That backup is no longer in Drive.');
    expect(rows()).toHaveLength(1);
    expect(picked).toEqual([]);
    expect(busy).toEqual([true, false]);
  });

  it('clears stale rows when a reload after 404 fails', async () => {
    create();
    await listed();
    driveBackup.fetchBackup.mockRejectedValue(new DriveError('failed', 404));
    driveBackup.listBackups.mockRejectedValue(new DriveError('offline'));
    rows()[1].click();
    await settle();
    await settle();
    expect(alert()).toBe("Couldn't reach Google Drive. Check your connection and try again.");
    expect(showButton()?.disabled).toBe(false);
    expect(rows()).toHaveLength(0);
  });

  it('keeps the other backups when the user closes Google’s window during the reload after 404', async () => {
    create();
    await listed();
    driveBackup.fetchBackup.mockRejectedValue(new DriveError('failed', 404));
    driveBackup.listBackups.mockRejectedValue(new DriveError('cancelled'));
    rows()[1].click();
    await settle();
    await settle();
    expect(alert()).toBe('That backup is no longer in Drive.');
    expect(rows()).toHaveLength(1);
    expect(rows()[0].disabled).toBe(false);
  });

  it('keeps loaded rows and reports non-404 download failures (including oversized files)', async () => {
    create();
    await listed();
    busy = [];
    driveBackup.fetchBackup.mockRejectedValueOnce(new DriveError('too-large'));
    rows()[0].click();
    await settle();
    expect(alert()).toBe('Choose a backup of 50 MiB or less.');
    expect(rows()).toHaveLength(2);
    expect(picked).toEqual([]);
    expect(busy).toEqual([true, false]);
    expect(text()).not.toContain('Downloading…');

    driveBackup.fetchBackup.mockRejectedValueOnce(new DriveError('cancelled'));
    rows()[0].click();
    await settle();
    expect(alert()).toBeUndefined();
    expect(rows()).toHaveLength(2);
  });

  it('reports busy while listing backups', async () => {
    create();
    const listing = deferred<DriveBackupEntry[]>();
    driveBackup.listBackups.mockReturnValue(listing.promise);
    showButton()?.click();
    fixture.detectChanges();
    expect(busy).toEqual([true]);
    listing.resolve([newest]);
    await settle();
    expect(busy).toEqual([true, false]);
  });

  it('names a failed listing and offers to try again', async () => {
    create();
    driveBackup.listBackups.mockRejectedValueOnce(new DriveError('access', 401));
    await listed();
    expect(alert()).toBe('Google needs you to confirm access again. Try again and allow access.');
    expect(showButton()?.disabled).toBe(false);
    await listed();
    expect(alert()).toBeUndefined();
    expect(rows()).toHaveLength(2);
  });

  it('stays quiet when the user closes Google’s window', async () => {
    create();
    driveBackup.listBackups.mockRejectedValue(new DriveError('cancelled'));
    await listed();
    expect(alert()).toBeUndefined();
    expect(showButton()?.disabled).toBe(false);
  });
});
