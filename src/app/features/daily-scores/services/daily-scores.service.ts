import { Service, inject } from '@angular/core';
import { DbService } from '../../../database/db.service';
import type { DailyScore } from '../../../core/models/daily-score.model';
import type { Observable } from 'rxjs';
import { from, of } from 'rxjs';
import { UserService } from '../../../core/services/user.service';
import { dailyScoreOrigin } from '../../../core/ledger/ledger-origin';
import { addDays, toDateKey } from '../../../core/dates/date-key';
import { getPresetDateRange } from '../../../shared/components/period-filter/preset-date-range';
import { DailyScoreRewardService } from './daily-score-reward.service';

@Service()
export class DailyScoresService {
  private readonly db = inject(DbService);
  private readonly userService = inject(UserService);
  private readonly scoreReward = inject(DailyScoreRewardService);

  getScore(date: string): Observable<DailyScore | undefined> {
    return from(this.db.dailyScores.get(date));
  }

  getScoresInRange(startDate: string, endDate: string): Observable<DailyScore[]> {
    if (!startDate || !endDate || startDate > endDate) {
      return of([]);
    }

    return from(this.db.dailyScores.where('date').between(startDate, endDate, true, true).toArray());
  }

  getLast7DaysScores(): Observable<DailyScore[]> {
    const { startDate, endDate } = getPresetDateRange('last7');
    return this.getScoresInRange(startDate, endDate);
  }

  getTodayScore(): Observable<DailyScore | undefined> {
    const today = toDateKey(new Date());
    return this.getScore(today);
  }

  async saveTodayScore(score: number): Promise<{ reward: number; newStreak: number }> {
    const today = toDateKey(new Date());
    const yesterdayScore = await this.db.dailyScores.get(addDays(today, -1));
    const previousStreak = yesterdayScore?.streakAtThisDay ?? 0;
    const newStreak = this.scoreReward.nextStreak(score, previousStreak);
    const rewardEarned = this.scoreReward.rewardFor(score, previousStreak);

    const newScore: DailyScore = {
      date: today,
      score,
      rewardEarned,
      streakAtThisDay: newStreak,
      createdAt: Date.now(),
    };

    await this.db.transaction('rw', this.db.dailyScores, this.db.users, this.db.ledger, async () => {
      await this.db.dailyScores.add(newScore);

      if (rewardEarned > 0) {
        await this.userService.addBalance(rewardEarned, dailyScoreOrigin(newScore));
      }
    });

    return { reward: rewardEarned, newStreak };
  }
}
