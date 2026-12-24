import { Service, inject } from '@angular/core';
import type { EngagementType } from '../../../core/models/engagement-type.enum';
import type { PomodoroRewardRates } from '../models/pomodoro-reward-rates.type';
import { DEFAULT_RATES, PomodoroRewardRateService } from './pomodoro-reward-rate.service';

// Each tier multiplies the rate of a 25-minute session. Checked top-down: the first tier whose minimum the session reaches sets the multiplier.
const REWARD_TIERS: readonly { minMinutes: number; multiplier: number }[] = [
  { minMinutes: 80, multiplier: 3 },
  { minMinutes: 50, multiplier: 2 },
  { minMinutes: 25, multiplier: 1 },
  { minMinutes: 15, multiplier: 0.5 },
];

@Service()
export class PomodoroRewardService {
  private readonly rewardRates = inject(PomodoroRewardRateService);

  /** What a session of this length and type pays at the given rates, in whole hryvnias. */
  rewardAt(rates: Partial<PomodoroRewardRates>, durationMinutes: number, type: EngagementType): number {
    const multiplier = REWARD_TIERS.find((tier) => durationMinutes >= tier.minMinutes)?.multiplier ?? 0;
    const base = rates[type] ?? DEFAULT_RATES[type];
    const reward = Math.trunc(base * multiplier);
    return Number.isFinite(reward) && reward >= 0 ? reward : 0;
  }

  /** The same at the rates stored now. Rejects when they cannot be read, rather than paying a default. */
  async currentReward(durationMinutes: number, type: EngagementType): Promise<number> {
    return this.rewardAt(await this.rewardRates.getRates(), durationMinutes, type);
  }
}
