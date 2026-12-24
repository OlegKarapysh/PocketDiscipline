import { Service, inject } from '@angular/core';
import { DbService } from '../../../database/db.service';
import type { DailyScore } from '../../../core/models/daily-score.model';
import type { Observable } from 'rxjs';
import { from, of } from 'rxjs';
import { CURRENT_USER_ID } from '../../../core/models/user.model';
import { addDays, toDateKey } from '../../../core/dates/date-key';
import { getPresetDateRange } from '../../../shared/components/period-filter/preset-date-range';
import { DailyScoreRewardService } from './daily-score-reward.service';

@Service()
export class DailyScoresService {
  private readonly db = inject(DbService);
  private readonly scoreReward = inject(DailyScoreRewardService);

  getScore(date: string): Observable<DailyScore | undefined> {
    return from(this.db.dailyScores.get(date));
  }

  getCurrentMonthScores(): Observable<DailyScore[]> {
    const today = new Date();
    const formattedMonth = String(today.getMonth() + 1).padStart(2, '0');
    const startStr = `${today.getFullYear()}-${formattedMonth}-01`;
    const endStr = `${today.getFullYear()}-${formattedMonth}-31`;

    return from(this.db.dailyScores.where('date').between(startStr, endStr, true, true).toArray());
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

    await this.db.transaction('rw', this.db.dailyScores, this.db.users, async () => {
      await this.db.dailyScores.add(newScore);

      if (rewardEarned > 0) {
        const user = await this.db.users.get(CURRENT_USER_ID);
        if (user) {
          await this.db.users.update(CURRENT_USER_ID, { balance: user.balance + rewardEarned });
        } else {
          throw new Error('User not found when attempting to add reward.');
        }
      }
    });

    return { reward: rewardEarned, newStreak };
  }
}
