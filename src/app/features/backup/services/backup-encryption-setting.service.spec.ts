import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbService } from '../../../database/db.service';
import { openEmptyDb } from '../../../shared/testing/empty-db';
import { BACKUP_ENCRYPTION_STORAGE_KEY } from '../constants/backup-encryption.const';
import { BackupEncryptionSettingService } from './backup-encryption-setting.service';

describe('BackupEncryptionSettingService', () => {
  let db: DbService;
  const stored = () => localStorage.getItem(BACKUP_ENCRYPTION_STORAGE_KEY);
  const tables = () => Promise.all(db.tables.map((table) => table.toArray()));

  beforeEach(async () => {
    db = await openEmptyDb();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('is off when nothing is stored', () => {
    expect(TestBed.inject(BackupEncryptionSettingService).enabled()).toBe(false);
  });

  it('reads "on" on start-up', () => {
    localStorage.setItem(BACKUP_ENCRYPTION_STORAGE_KEY, 'on');
    expect(TestBed.inject(BackupEncryptionSettingService).enabled()).toBe(true);
  });

  it('turns on and off in the signal and in storage, never in the database', async () => {
    const before = await tables();
    const service = TestBed.inject(BackupEncryptionSettingService);
    service.setEnabled(true);
    expect(service.enabled()).toBe(true);
    expect(stored()).toBe('on');
    service.setEnabled(false);
    expect(service.enabled()).toBe(false);
    expect(stored()).toBeNull();
    expect(await tables()).toEqual(before);
  });

  it.each(['true', 'ON', '1', ''])('treats a stored %j as off and removes it', (value) => {
    localStorage.setItem(BACKUP_ENCRYPTION_STORAGE_KEY, value);
    expect(TestBed.inject(BackupEncryptionSettingService).enabled()).toBe(false);
    expect(stored()).toBeNull();
  });

  it('keeps the setting in memory when browser storage throws', () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const)
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('Blocked', 'SecurityError');
      });
    const service = TestBed.inject(BackupEncryptionSettingService);
    expect(service.enabled()).toBe(false);
    service.setEnabled(true);
    expect(service.enabled()).toBe(true);
    service.setEnabled(false);
    expect(service.enabled()).toBe(false);
  });
});
