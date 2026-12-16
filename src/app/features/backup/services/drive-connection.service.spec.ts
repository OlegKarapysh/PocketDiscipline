import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbService } from '../../../database/db.service';
import { openEmptyDb } from '../../../shared/testing/empty-db';
import { DRIVE_CONNECTION_STORAGE_KEY } from '../constants/google-drive.const';
import type { DriveConnection } from '../models/drive-connection.model';
import { DriveConnectionService } from './drive-connection.service';

describe('DriveConnectionService', () => {
  const connection: DriveConnection = { email: 'ada@example.com', displayName: 'Ada', connectedAt: 1700000000000 };
  let db: DbService;
  const stored = () => localStorage.getItem(DRIVE_CONNECTION_STORAGE_KEY);
  const tables = () => Promise.all(db.tables.map((table) => table.toArray()));

  beforeEach(async () => {
    db = await openEmptyDb();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('is not connected when nothing is stored', () => {
    expect(TestBed.inject(DriveConnectionService).connection()).toBeUndefined();
  });

  it('reads a stored connection on start-up', () => {
    localStorage.setItem(DRIVE_CONNECTION_STORAGE_KEY, JSON.stringify(connection));
    expect(TestBed.inject(DriveConnectionService).connection()).toEqual(connection);
  });

  it('saves and clears the connection in the signal and in storage, never in the database', async () => {
    const before = await tables();
    const service = TestBed.inject(DriveConnectionService);
    service.save(connection);
    expect(service.connection()).toEqual(connection);
    expect(JSON.parse(stored() ?? 'null')).toEqual(connection);
    service.clear();
    expect(service.connection()).toBeUndefined();
    expect(stored()).toBeNull();
    expect(await tables()).toEqual(before);
  });

  it.each([
    ['malformed JSON', '{"email":'],
    ['a missing email', JSON.stringify({ displayName: 'Ada', connectedAt: 1 })],
    ['an empty email', JSON.stringify({ ...connection, email: '' })],
    ['not an object', JSON.stringify('ada@example.com')],
  ])('treats %s as not connected and removes it', (_case, value) => {
    localStorage.setItem(DRIVE_CONNECTION_STORAGE_KEY, value);
    expect(TestBed.inject(DriveConnectionService).connection()).toBeUndefined();
    expect(stored()).toBeNull();
  });

  it('keeps a connection whose display name is missing, showing it as empty', () => {
    localStorage.setItem(DRIVE_CONNECTION_STORAGE_KEY, JSON.stringify({ email: 'ada@example.com', connectedAt: 5 }));
    expect(TestBed.inject(DriveConnectionService).connection()).toEqual({
      email: 'ada@example.com',
      displayName: '',
      connectedAt: 5,
    });
  });

  it('stays usable and clears in-memory state when browser storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    const service = TestBed.inject(DriveConnectionService);
    expect(service.connection()).toBeUndefined();
    service.save(connection);
    expect(service.connection()).toEqual(connection);
    service.clear();
    expect(service.connection()).toBeUndefined();
  });
});
