import { Service, inject } from '@angular/core';
import { liveQuery } from 'dexie';
import type { Observable } from 'rxjs';
import { from } from 'rxjs';
import { DbService } from '../../../database/db.service';
import { UserService } from '../../../core/services/user.service';
import { withdrawalOrigin } from '../../../core/ledger/ledger-origin';
import { CategoryService } from './category.service';
import type { WithdrawalRecord } from '../../../core/models/withdrawal.model';
import type { CreateWithdrawalDto } from '../models/create-withdrawal.dto';
import type { WithdrawalFilter } from '../models/withdrawal-filter.model';
import { NOTES_MAX_LENGTH } from '../../../shared/constants/text-length.const';
import { toDateKey } from '../../../core/dates/date-key';

@Service()
export class WithdrawalService {
  private readonly db = inject(DbService);
  private readonly userService = inject(UserService);
  private readonly categories = inject(CategoryService);

  async withdraw(dto: CreateWithdrawalDto): Promise<WithdrawalRecord> {
    if (dto.amount <= 0 || !Number.isFinite(dto.amount)) {
      throw new Error('Amount must be greater than zero');
    }
    if (!Number.isSafeInteger(dto.amount)) {
      throw new Error('Amount must be a whole number of hryvnias');
    }

    const trimmedTitle = dto.title.trim();
    if (!trimmedTitle) {
      throw new Error('Title cannot be empty');
    }

    if (dto.notes && dto.notes.length > NOTES_MAX_LENGTH) {
      throw new Error(`Notes must not exceed ${NOTES_MAX_LENGTH} characters`);
    }

    const tables = [this.db.users, this.db.ledger, this.db.withdrawals, this.db.rewardCategories];
    return await this.db.transaction('rw', tables, async () => {
      const createdRecord: WithdrawalRecord = {
        id: crypto.randomUUID(),
        amount: dto.amount,
        title: trimmedTitle,
        categoryId: await this.categories.storableCategoryId(dto.categoryId),
        notes: dto.notes?.trim() ? dto.notes.trim() : undefined,
        date: toDateKey(new Date()),
        timestamp: Date.now(),
        rewardId: dto.rewardId ?? null,
      };

      await this.userService.spend(dto.amount, withdrawalOrigin(createdRecord));
      await this.db.withdrawals.add(createdRecord);
      return createdRecord;
    });
  }

  async revertWithdrawal(id: string): Promise<void> {
    const tables = [this.db.users, this.db.ledger, this.db.withdrawals, this.db.rewards];
    await this.db.transaction('rw', tables, async () => {
      const withdrawal = await this.db.withdrawals.get(id);
      if (!withdrawal) {
        throw new Error('Withdrawal record not found');
      }

      await this.userService.addBalance(withdrawal.amount, withdrawalOrigin(withdrawal));

      if (withdrawal.rewardId) {
        const reward = await this.db.rewards.get(withdrawal.rewardId);
        if (reward) {
          if (reward.type === 'one-time') {
            await this.db.rewards.update(reward.id, {
              status: 'active',
              claimedAt: null,
              updatedAt: Date.now(),
            });
          } else {
            await this.db.rewards.update(reward.id, {
              claimCount: Math.max(0, (reward.claimCount || 1) - 1),
              updatedAt: Date.now(),
            });
          }
        }
      }

      await this.db.withdrawals.delete(id);
    });
  }

  getWithdrawals(filter?: WithdrawalFilter): Observable<WithdrawalRecord[]> {
    return from(
      liveQuery(async () => {
        let records = await this.db.withdrawals.orderBy('timestamp').reverse().toArray();

        if (filter?.categoryId) {
          records = records.filter((r) => r.categoryId === filter.categoryId);
        }
        if (filter?.startDate) {
          const start = filter.startDate;
          records = records.filter((r) => r.date >= start);
        }
        if (filter?.endDate) {
          const end = filter.endDate;
          records = records.filter((r) => r.date <= end);
        }
        if (filter?.searchQuery) {
          const query = filter.searchQuery.toLowerCase().trim();
          records = records.filter(
            (r) => r.title.toLowerCase().includes(query) || r.notes?.toLowerCase().includes(query),
          );
        }

        return records;
      }),
    );
  }

  async getLastCategoryId(): Promise<string | undefined> {
    const last = await this.db.withdrawals.orderBy('timestamp').last();
    return last?.categoryId;
  }
}
