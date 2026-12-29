import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbService } from '../../database/db.service';
import { openEmptyDb } from '../../shared/testing/empty-db';
import type { LedgerOrigin } from '../models/ledger-origin.type';
import { LedgerSource } from '../models/ledger-source.enum';
import { LedgerService } from './ledger.service';

describe('LedgerService', () => {
  let service: LedgerService;
  let db: DbService;

  const now = new Date(2026, 8, 5, 12);
  const goal: LedgerOrigin = { source: LedgerSource.GOAL, sourceId: 'g-1', title: 'Learn Dexie', date: '2026-09-01' };
  const task: LedgerOrigin = { source: LedgerSource.ONE_OFF_TASK, sourceId: 'g-1', title: 'Bill', date: '2026-09-02' };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    db = await openEmptyDb();
    service = TestBed.inject(LedgerService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should append entries that keep a running total', async () => {
    await service.record(500, goal);
    await service.record(-200, task);

    const [first, second] = await db.ledger.toArray();
    expect(first).toEqual({ ...goal, id: first.id, amount: 500, timestamp: now.getTime(), balanceAfter: 500 });
    expect(second).toEqual({ ...task, id: second.id, amount: -200, timestamp: now.getTime(), balanceAfter: 300 });
    expect(second.id).toBeGreaterThan(first.id);
  });

  it('should keep the running total when entries are recorded at the same time', async () => {
    await Promise.all([service.record(1, goal), service.record(2, goal), service.record(3, goal)]);

    expect((await db.ledger.toArray()).map((entry) => entry.balanceAfter)).toEqual([1, 3, 6]);
  });

  it('should record nothing for 0 ₴', async () => {
    await service.record(0, goal);
    await service.recordReversal(0, goal);

    expect(await db.ledger.count()).toBe(0);
  });

  describe('recordReversal', () => {
    it('should count on the day of the entry it takes back', async () => {
      await service.record(500, goal);
      await service.record(50, task);

      await service.recordReversal(-500, { ...goal, date: '2026-08-31' });

      expect(await db.ledger.toCollection().last()).toMatchObject({
        source: LedgerSource.GOAL,
        amount: -500,
        date: '2026-09-01',
        timestamp: now.getTime(),
        balanceAfter: 50,
      });
    });

    it('should count on the day of the latest entry when the source was credited more than once', async () => {
      await service.record(500, goal);
      await service.recordReversal(-500, goal);
      await service.record(500, { ...goal, date: '2026-09-04' });

      await service.recordReversal(-500, goal);

      expect((await db.ledger.toArray()).map((entry) => entry.date)).toEqual([
        '2026-09-01',
        '2026-09-01',
        '2026-09-04',
        '2026-09-04',
      ]);
    });

    it('should count on the day of its origin when there is nothing recorded to take back', async () => {
      await service.recordReversal(-500, goal);

      expect((await db.ledger.toArray()).map((entry) => entry.date)).toEqual(['2026-09-01']);
    });
  });
});
