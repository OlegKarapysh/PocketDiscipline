import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firstValueFrom } from 'rxjs';
import { WithdrawalService } from './withdrawal.service';
import type { DbService } from '../../../database/db.service';
import { openEmptyDb } from '../../../shared/testing/empty-db';
import { LedgerSource } from '../../../core/models/ledger-source.enum';
import { CURRENT_USER_ID } from '../../../core/models/user.model';
import type { User } from '../../../core/models/user.model';
import type { WithdrawalRecord } from '../../../core/models/withdrawal.model';
import type { RewardItem } from '../../../core/models/reward.model';
import { NOTES_MAX_LENGTH } from '../../../shared/constants/text-length.const';
import {
  FALLBACK_CATEGORY_ID,
  INITIAL_REWARD_CATEGORIES,
} from '../../../core/constants/initial-reward-categories.const';

describe('WithdrawalService', () => {
  let service: WithdrawalService;
  let db: DbService;
  const now = new Date(2026, 8, 10, 12);

  const mockUser: User = {
    id: CURRENT_USER_ID,
    name: 'Current',
    balance: 500,
    createdAt: 1000,
    updatedAt: 1000,
  };

  const mockWithdrawal: WithdrawalRecord = {
    id: 'w-1',
    amount: 100,
    title: 'Protein Bar',
    categoryId: 'cat-food',
    notes: 'Tasty snack',
    date: '2026-09-05',
    timestamp: 1700000000000,
    rewardId: null,
  };

  const balance = async () => (await db.users.get(CURRENT_USER_ID))?.balance;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    db = await openEmptyDb();
    await db.users.add(mockUser);
    await db.rewardCategories.bulkAdd([...INITIAL_REWARD_CATEGORIES]);
    await db.withdrawals.add(mockWithdrawal);
    service = TestBed.inject(WithdrawalService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should successfully record withdrawal and deduct user balance', async () => {
    const record = await service.withdraw({
      amount: 120,
      title: 'Protein Bar',
      categoryId: 'cat-food',
      notes: 'Post workout',
    });

    expect(record).toEqual({
      id: record.id,
      amount: 120,
      title: 'Protein Bar',
      categoryId: 'cat-food',
      notes: 'Post workout',
      date: '2026-09-10',
      timestamp: now.getTime(),
      rewardId: null,
    });

    expect(await balance()).toBe(380);
    expect(await db.withdrawals.get(record.id)).toEqual(record);
  });

  it('should file a withdrawal under General when its category was deleted after it was picked', async () => {
    await db.rewardCategories.delete('cat-food');

    const record = await service.withdraw({ amount: 120, title: 'Protein Bar', categoryId: 'cat-food' });

    expect(record.categoryId).toBe(FALLBACK_CATEGORY_ID);
    expect(await db.withdrawals.get(record.id)).toEqual(record);
    expect(await balance()).toBe(380);
  });

  it('should accept notes up to the limit and reject longer ones', async () => {
    const withdrawal = { amount: 10, title: 'Protein Bar', categoryId: 'cat-food' };

    const record = await service.withdraw({ ...withdrawal, notes: 'n'.repeat(NOTES_MAX_LENGTH) });

    expect(record.notes).toHaveLength(NOTES_MAX_LENGTH);
    await expect(service.withdraw({ ...withdrawal, notes: 'n'.repeat(NOTES_MAX_LENGTH + 1) })).rejects.toThrow(
      `Notes must not exceed ${NOTES_MAX_LENGTH} characters`,
    );
    expect(await balance()).toBe(490);
  });

  it('should refresh the timestamp of the user row when a withdrawal is recorded', async () => {
    await service.withdraw({ amount: 120, title: 'Protein Bar', categoryId: 'cat-food' });

    expect((await db.users.get(CURRENT_USER_ID))?.updatedAt).toBe(now.getTime());
  });

  it('should keep the balance when the withdrawal cannot be stored', async () => {
    db.withdrawals.hook('creating', () => {
      throw new Error('storage failed');
    });

    await expect(service.withdraw({ amount: 120, title: 'Protein Bar', categoryId: 'cat-food' })).rejects.toThrow(
      'storage failed',
    );
    expect(await db.users.get(CURRENT_USER_ID)).toEqual(mockUser);
    expect(await db.withdrawals.toArray()).toEqual([mockWithdrawal]);
  });

  it('should trim title and trim optional notes or set to undefined when blank', async () => {
    const recordWithWhitespace = await service.withdraw({
      amount: 50,
      title: '  Coffee Drink  ',
      categoryId: 'cat-food',
      notes: '   ',
    });

    expect(recordWithWhitespace.title).toBe('Coffee Drink');
    expect(recordWithWhitespace.notes).toBeUndefined();
  });

  it('should reject non-positive amounts', async () => {
    await expect(
      service.withdraw({
        amount: 0,
        title: 'Coffee',
        categoryId: 'cat-food',
      }),
    ).rejects.toThrow('Amount must be greater than zero');

    await expect(
      service.withdraw({
        amount: -50,
        title: 'Coffee',
        categoryId: 'cat-food',
      }),
    ).rejects.toThrow('Amount must be greater than zero');
    expect(await balance()).toBe(500);
  });

  it('should reject non-finite amounts (NaN, Infinity)', async () => {
    await expect(
      service.withdraw({
        amount: Number.NaN,
        title: 'Coffee',
        categoryId: 'cat-food',
      }),
    ).rejects.toThrow('Amount must be greater than zero');

    await expect(
      service.withdraw({
        amount: Number.POSITIVE_INFINITY,
        title: 'Coffee',
        categoryId: 'cat-food',
      }),
    ).rejects.toThrow('Amount must be greater than zero');
  });

  it('should reject an amount that is not a whole number of hryvnias', async () => {
    await expect(
      service.withdraw({
        amount: 12.5,
        title: 'Coffee',
        categoryId: 'cat-food',
      }),
    ).rejects.toThrow('Amount must be a whole number of hryvnias');
  });

  it('should spend a 100 ₴ balance down to exactly zero: 99 ₴, then 1 ₴', async () => {
    await db.users.update(CURRENT_USER_ID, { balance: 100 });

    await service.withdraw({ amount: 99, title: 'Dinner', categoryId: 'cat-food' });
    await service.withdraw({ amount: 1, title: 'Gum', categoryId: 'cat-food' });

    expect(await balance()).toBe(0);
  });

  it('should reject empty title or whitespace-only title', async () => {
    await expect(
      service.withdraw({
        amount: 50,
        title: '   ',
        categoryId: 'cat-food',
      }),
    ).rejects.toThrow('Title cannot be empty');
  });

  it('should reject withdrawal when balance is insufficient', async () => {
    await db.users.update(CURRENT_USER_ID, { balance: 50 });

    await expect(
      service.withdraw({
        amount: 100,
        title: 'Tech Gadget',
        categoryId: 'cat-tech',
      }),
    ).rejects.toThrow('Insufficient balance');
    expect(await balance()).toBe(50);
    expect(await db.withdrawals.count()).toBe(1);
  });

  it('should reject withdrawal when user record is not found in database', async () => {
    await db.users.clear();

    await expect(
      service.withdraw({
        amount: 50,
        title: 'Snack',
        categoryId: 'cat-food',
      }),
    ).rejects.toThrow('Insufficient balance');
    expect(await db.users.count()).toBe(0);
    expect(await db.withdrawals.toArray()).toEqual([mockWithdrawal]);
  });

  it('should revert a withdrawal, refund balance, and delete record', async () => {
    await service.revertWithdrawal('w-1');

    expect(await balance()).toBe(600);
    expect(await db.withdrawals.get('w-1')).toBeUndefined();
  });

  it('should refresh the timestamp of the user row when a withdrawal is reverted', async () => {
    await service.revertWithdrawal('w-1');

    expect((await db.users.get(CURRENT_USER_ID))?.updatedAt).toBe(now.getTime());
  });

  it('should refund a reverted withdrawal to a new user row when there is none', async () => {
    await db.users.clear();

    await service.revertWithdrawal('w-1');

    expect(await balance()).toBe(100);
    expect(await db.withdrawals.get('w-1')).toBeUndefined();
  });

  it('should keep the withdrawal and its claimed reward when the refund fails', async () => {
    const claimedReward: RewardItem = {
      id: 'rew-1',
      title: 'Headphones',
      cost: 100,
      categoryId: 'cat-tech',
      type: 'one-time',
      status: 'claimed',
      claimedAt: 123456,
      claimCount: 0,
      createdAt: 1000,
    };
    await db.rewards.add(claimedReward);
    await db.withdrawals.update('w-1', { rewardId: 'rew-1' });
    db.users.hook('updating', () => {
      throw new Error('storage failed');
    });

    await expect(service.revertWithdrawal('w-1')).rejects.toThrow('storage failed');
    expect(await balance()).toBe(500);
    expect(await db.rewards.get('rew-1')).toEqual(claimedReward);
    expect(await db.withdrawals.get('w-1')).toEqual({ ...mockWithdrawal, rewardId: 'rew-1' });
  });

  it.each([Number.NaN, 12.5])('should keep a withdrawal whose stored amount is %s', async (amount) => {
    await db.withdrawals.update('w-1', { amount });

    await expect(service.revertWithdrawal('w-1')).rejects.toThrow('whole number of hryvnias');
    expect(await db.withdrawals.get('w-1')).toEqual({ ...mockWithdrawal, amount });
    expect(await balance()).toBe(500);
  });

  it('should not refund a withdrawal that cannot be deleted', async () => {
    db.withdrawals.hook('deleting', () => {
      throw new Error('storage failed');
    });

    await expect(service.revertWithdrawal('w-1')).rejects.toThrow('storage failed');
    expect(await db.users.get(CURRENT_USER_ID)).toEqual(mockUser);
    expect(await db.withdrawals.get('w-1')).toEqual(mockWithdrawal);
  });

  it('should throw error when reverting a non-existent withdrawal', async () => {
    await expect(service.revertWithdrawal('unknown')).rejects.toThrow('Withdrawal record not found');
    expect(await balance()).toBe(500);
  });

  it('should reset one-time reward status to active when reverting linked withdrawal', async () => {
    await db.withdrawals.update('w-1', { rewardId: 'rew-1' });
    await db.rewards.add({
      id: 'rew-1',
      title: 'Headphones',
      cost: 1500,
      categoryId: 'cat-tech',
      type: 'one-time',
      status: 'claimed',
      claimedAt: 123456,
      claimCount: 1,
      createdAt: 1000,
    });

    await service.revertWithdrawal('w-1');

    expect(await db.rewards.get('rew-1')).toEqual(
      expect.objectContaining({ status: 'active', claimedAt: null, updatedAt: now.getTime() }),
    );
  });

  it('should decrement repeatable reward claimCount when reverting linked withdrawal', async () => {
    await db.withdrawals.update('w-1', { rewardId: 'rew-2' });
    const repeatableReward: RewardItem = {
      id: 'rew-2',
      title: 'Coffee',
      cost: 80,
      categoryId: 'cat-food',
      type: 'repeatable',
      status: 'active',
      claimCount: 3,
      createdAt: 1000,
    };
    await db.rewards.add(repeatableReward);

    await service.revertWithdrawal('w-1');

    expect((await db.rewards.get('rew-2'))?.claimCount).toBe(2);
  });

  it('should not decrement repeatable claimCount below zero when reverting', async () => {
    await db.withdrawals.update('w-1', { rewardId: 'rew-zero' });
    await db.rewards.add({
      id: 'rew-zero',
      title: 'Coffee',
      cost: 80,
      categoryId: 'cat-food',
      type: 'repeatable',
      status: 'active',
      claimCount: 0,
      createdAt: 1000,
    });

    await service.revertWithdrawal('w-1');

    expect((await db.rewards.get('rew-zero'))?.claimCount).toBe(0);
  });

  it('should safely complete reversion when linked reward was deleted', async () => {
    await db.withdrawals.update('w-1', { rewardId: 'deleted-rew' });

    await service.revertWithdrawal('w-1');

    expect(await balance()).toBe(600);
    expect(await db.withdrawals.get('w-1')).toBeUndefined();
  });

  it('should query and filter withdrawals', async () => {
    await db.withdrawals.add({ ...mockWithdrawal, id: 'w-2', categoryId: 'cat-tech' });

    const records = await firstValueFrom(service.getWithdrawals({ categoryId: 'cat-food' }));
    expect(records.map((record) => record.id)).toEqual(['w-1']);
  });

  it('should list the latest withdrawal first', async () => {
    await db.withdrawals.add({ ...mockWithdrawal, id: 'w-earlier', timestamp: mockWithdrawal.timestamp - 1 });
    await db.withdrawals.add({ ...mockWithdrawal, id: 'w-later', timestamp: mockWithdrawal.timestamp + 1 });

    const records = await firstValueFrom(service.getWithdrawals());
    expect(records.map((record) => record.id)).toEqual(['w-later', 'w-1', 'w-earlier']);
  });

  it('should list the withdrawals of a date range, its first and last days included', async () => {
    await db.withdrawals.bulkAdd([
      { ...mockWithdrawal, id: 'w-day-before', date: '2026-08-31' },
      { ...mockWithdrawal, id: 'w-first-day', date: '2026-09-01', timestamp: 2 },
      { ...mockWithdrawal, id: 'w-last-day', date: '2026-09-30', timestamp: 3 },
      { ...mockWithdrawal, id: 'w-day-after', date: '2026-10-01' },
    ]);

    const list = await firstValueFrom(service.getWithdrawals({ startDate: '2026-09-01', endDate: '2026-09-30' }));

    expect(list.map((record) => record.id)).toEqual(['w-1', 'w-last-day', 'w-first-day']);
  });

  it.each([
    ['a title', 'PROTEIN', ['w-1']],
    ['notes', ' tasty ', ['w-1']],
    ['the title of a withdrawal without notes', 'cinema', ['w-other']],
    ['text in no title or notes', 'nonexistent', []],
  ])('should search the titles and notes of withdrawals: %s', async (_where, searchQuery, expected) => {
    await db.withdrawals.add({ ...mockWithdrawal, id: 'w-other', title: 'Cinema', notes: undefined });

    const list = await firstValueFrom(service.getWithdrawals({ searchQuery }));

    expect(list.map((record) => record.id)).toEqual(expected);
  });

  it('should give the category of the latest withdrawal', async () => {
    await db.withdrawals.add({ ...mockWithdrawal, id: 'w-older', categoryId: 'cat-books', timestamp: 1600000000000 });

    expect(await service.getLastCategoryId()).toBe('cat-food');
  });

  it('should go back to the previous category once the latest withdrawal is reverted', async () => {
    const latest = await service.withdraw({ amount: 10, title: 'Book', categoryId: 'cat-books' });
    expect(await service.getLastCategoryId()).toBe('cat-books');

    await service.revertWithdrawal(latest.id);

    expect(await service.getLastCategoryId()).toBe('cat-food');
  });

  it('should give no last category when nothing was withdrawn yet', async () => {
    await db.withdrawals.clear();

    expect(await service.getLastCategoryId()).toBeUndefined();
  });

  it('should trace a withdrawal and its refund, both on the day of the withdrawal', async () => {
    const { id } = await service.withdraw({ amount: 40, title: 'Tea', categoryId: 'cat-food' });
    const { date } = (await db.withdrawals.get(id)) ?? {};
    vi.setSystemTime(new Date(2027, 0, 1, 12));
    await service.revertWithdrawal(id);

    const traced = { source: LedgerSource.WITHDRAWAL, sourceId: id, title: 'Tea', date };
    expect(await db.ledger.toArray()).toEqual([
      expect.objectContaining({ ...traced, amount: -40 }),
      expect.objectContaining({ ...traced, amount: 40, timestamp: Date.now() }),
    ]);
  });
});
