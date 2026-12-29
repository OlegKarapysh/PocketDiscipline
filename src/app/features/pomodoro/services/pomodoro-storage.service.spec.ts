import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PomodoroStorageService } from './pomodoro-storage.service';
import type { DbService } from '../../../database/db.service';
import { openEmptyDb } from '../../../shared/testing/empty-db';
import { toDateKey } from '../../../core/dates/date-key';
import { LedgerSource } from '../../../core/models/ledger-source.enum';
import type { PomodoroSession } from '../../../core/models/pomodoro-session.model';
import { EngagementType } from '../../../core/models/engagement-type.enum';
import { PomodoroSessionStatus } from '../../../core/models/pomodoro-session-status.enum';
import { CURRENT_USER_ID, CURRENT_USER_NAME } from '../../../core/models/user.model';
import Dexie from 'dexie';

const INITIAL_BALANCE = 10;

const session = (overrides: Partial<PomodoroSession> = {}): PomodoroSession => ({
  id: 'session-123',
  durationMinutes: 25,
  engagementType: EngagementType.WORK,
  startTime: 1000000,
  status: PomodoroSessionStatus.ACTIVE,
  ...overrides,
});

describe('PomodoroStorageService', () => {
  let service: PomodoroStorageService;
  let db: DbService;

  const storedSession = () => db.pomodoroSessions.get('session-123');
  const balance = async () => (await db.users.get(CURRENT_USER_ID))?.balance;

  // A failing database: every operation on a closed Dexie database rejects.
  const breakDatabase = () => {
    db.close();
  };

  beforeEach(async () => {
    db = await openEmptyDb();
    await db.users.add({
      id: CURRENT_USER_ID,
      name: CURRENT_USER_NAME,
      balance: INITIAL_BALANCE,
      createdAt: 0,
      updatedAt: 0,
    });
    service = TestBed.inject(PomodoroStorageService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects stale guarded writes without changing session or balance', async () => {
    await db.pomodoroSessions.put(session());
    expect(await service.startSession(session({ id: 'stale' }), () => false)).toBe(false);
    await service.cancelSession('session-123', () => false);
    expect(await service.completeSession('session-123', 100, () => false)).toBe(false);
    expect(await db.pomodoroSessions.toArray()).toEqual([session()]);
    expect(await balance()).toBe(INITIAL_BALANCE);
  });

  it('rechecks queued writes after a transaction lock is acquired', async () => {
    await db.pomodoroSessions.put(session());
    let unlock!: () => void;
    let locked!: () => void;
    const acquired = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const release = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    const blocking = db.transaction('rw', db.pomodoroSessions, async () => {
      locked();
      await Dexie.waitFor(release);
    });
    await acquired;
    let allowed = true;
    const starting = Dexie.ignoreTransaction(() => service.startSession(session({ id: 'queued' }), () => allowed));
    const cancelling = Dexie.ignoreTransaction(() => service.cancelSession('session-123', () => allowed));
    const completing = Dexie.ignoreTransaction(() => service.completeSession('session-123', 100, () => allowed));
    allowed = false;
    unlock();
    await Promise.all([blocking, starting, cancelling, completing]);
    expect(await Dexie.ignoreTransaction(() => db.pomodoroSessions.toArray())).toEqual([session()]);
    expect(await Dexie.ignoreTransaction(() => balance())).toBe(INITIAL_BALANCE);
  });

  it('should save a started session', async () => {
    expect(await service.startSession(session())).toBe(true);

    await expect(storedSession()).resolves.toEqual(session());
  });

  it('should start only one of two sessions started at the same time', async () => {
    const results = await Promise.all([
      service.startSession(session()),
      service.startSession(session({ id: 'session-456' })),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await db.pomodoroSessions.count()).toBe(1);
  });

  it('should start a session next to ones that have ended', async () => {
    await db.pomodoroSessions.bulkAdd([
      session({ id: 'completed', status: PomodoroSessionStatus.COMPLETED }),
      session({ id: 'cancelled', status: PomodoroSessionStatus.CANCELLED }),
    ]);

    expect(await service.startSession(session())).toBe(true);
  });

  describe('completeSession', () => {
    it('should mark an active session completed and credit its reward', async () => {
      await db.pomodoroSessions.add(session());

      const completed = await service.completeSession('session-123', 25);

      expect(completed).toBe(true);
      expect(await storedSession()).toEqual(
        expect.objectContaining({ status: PomodoroSessionStatus.COMPLETED, rewardEarned: 25 }),
      );
      expect(await balance()).toBe(INITIAL_BALANCE + 25);
    });

    it('should trace the reward to the session', async () => {
      await db.pomodoroSessions.add(session());

      await service.completeSession('session-123', 25);

      const endTime = (await storedSession())?.endTime ?? 0;
      expect(await db.ledger.toArray()).toEqual([
        expect.objectContaining({
          source: LedgerSource.POMODORO,
          sourceId: 'session-123',
          title: 'Work session, 25 min',
          amount: 25,
          date: toDateKey(new Date(endTime)),
        }),
      ]);
    });

    it('should credit the reward once when the session is completed twice at the same time', async () => {
      await db.pomodoroSessions.add(session());

      const results = await Promise.all([
        service.completeSession('session-123', 25),
        service.completeSession('session-123', 25),
      ]);

      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await balance()).toBe(INITIAL_BALANCE + 25);
    });

    it('should neither complete nor credit a session that was cancelled', async () => {
      await db.pomodoroSessions.add(session({ status: PomodoroSessionStatus.CANCELLED }));

      const completed = await service.completeSession('session-123', 25);

      expect(completed).toBe(false);
      expect((await storedSession())?.status).toBe(PomodoroSessionStatus.CANCELLED);
      expect(await balance()).toBe(INITIAL_BALANCE);
    });
  });

  describe('cancelSession', () => {
    it('should mark an active session cancelled', async () => {
      await db.pomodoroSessions.add(session());

      await service.cancelSession('session-123');

      expect((await storedSession())?.status).toBe(PomodoroSessionStatus.CANCELLED);
    });

    it('should leave a session that already completed as completed', async () => {
      await db.pomodoroSessions.add(session());

      await Promise.all([service.completeSession('session-123', 25), service.cancelSession('session-123')]);

      expect((await storedSession())?.status).toBe(PomodoroSessionStatus.COMPLETED);
      expect(await balance()).toBe(INITIAL_BALANCE + 25);
    });
  });

  it('should retrieve the active sessions, latest first', async () => {
    await db.pomodoroSessions.bulkAdd([
      session({ id: 'middle', startTime: 2000000 }),
      session({ id: 'latest', startTime: 3000000 }),
      session({ id: 'earliest', startTime: 1000000 }),
      session({ id: 'ended', startTime: 4000000, status: PomodoroSessionStatus.COMPLETED }),
    ]);

    const result = await service.getActiveSessions();

    expect(result.map((s) => s.id)).toEqual(['latest', 'middle', 'earliest']);
  });

  it.each([
    ['startSession', () => service.startSession(session())],
    ['getActiveSessions', () => service.getActiveSessions()],
    ['completeSession', () => service.completeSession('session-123', 25)],
    ['cancelSession', () => service.cancelSession('session-123')],
  ])('should reject when %s cannot reach the database', async (_name, operation) => {
    await db.pomodoroSessions.add(session());
    breakDatabase();

    await expect(operation()).rejects.toBeDefined();
  });
});
