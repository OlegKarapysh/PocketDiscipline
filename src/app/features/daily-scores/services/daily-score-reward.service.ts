import { Service } from '@angular/core';
import {
  MAX_STREAK_BONUS,
  REWARD_GOOD,
  REWARD_PERFECT,
  SCORE_GOOD,
  SCORE_PERFECT,
  STREAK_BONUS_STEP,
} from '../constants/daily-score-reward.const';

/**
 * What a daily score is worth and how it carries the streak of good days. The one place for this rule:
 * scoring today and importing old scores must agree on it. `previousStreak` is always the streak on the
 * day before, 0 when that day has no score.
 */
@Service()
export class DailyScoreRewardService {
  nextStreak(score: number, previousStreak: number): number {
    return score >= SCORE_GOOD ? previousStreak + 1 : 0;
  }

  rewardFor(score: number, previousStreak: number): number {
    if (score < SCORE_GOOD) return 0;
    const baseReward = score === SCORE_PERFECT ? REWARD_PERFECT : REWARD_GOOD;
    const streakBonus = Math.min(previousStreak * STREAK_BONUS_STEP, MAX_STREAK_BONUS);
    return Math.round(baseReward * (1 + streakBonus));
  }
}
