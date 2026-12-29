import { Service, inject } from '@angular/core';
import { liveQuery } from 'dexie';
import { EngagementType } from '../../../core/models/engagement-type.enum';
import type { PomodoroRewardRate } from '../../../core/models/pomodoro-reward-rate.model';
import { DbService } from '../../../database/db.service';
import { MAX_MONEY_AMOUNT } from '../../../shared/validators/money-amount';
import type { PomodoroRewardRates } from '../models/pomodoro-reward-rates.type';

export const DEFAULT_RATES: PomodoroRewardRates = {
  [EngagementType.WORK]: 100,
  [EngagementType.STUDY]: 125,
};

@Service()
export class PomodoroRewardRateService {
  private readonly db = inject(DbService);

  readonly rates$ = liveQuery(() => this.getRates());

  async getRates(): Promise<PomodoroRewardRates> {
    const stored = await this.db.pomodoroRewardRates.toArray();
    const valid = stored.filter(
      (row) => Object.hasOwn(DEFAULT_RATES, row.engagementType) && this.isValidRate(row.baseReward),
    );
    return { ...DEFAULT_RATES, ...Object.fromEntries(valid.map((row) => [row.engagementType, row.baseReward])) };
  }

  /** Leaves a rate that is not given as it is. */
  async saveRates(rates: Partial<PomodoroRewardRates>): Promise<void> {
    const rows = Object.values(EngagementType)
      .filter((type) => type in rates)
      .map((type) => ({ engagementType: type, baseReward: rates[type] }));
    if (!rows.every((row): row is PomodoroRewardRate => this.isValidRate(row.baseReward))) {
      throw new Error(`A pomodoro reward must be a whole number of hryvnias, from 1 to ${MAX_MONEY_AMOUNT}.`);
    }
    await this.db.pomodoroRewardRates.bulkPut(rows);
  }

  private isValidRate(rate: unknown): boolean {
    return typeof rate === 'number' && Number.isInteger(rate) && rate >= 1 && rate <= MAX_MONEY_AMOUNT;
  }
}
