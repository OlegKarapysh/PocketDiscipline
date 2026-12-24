import { Service, inject } from '@angular/core';
import { addDays } from '../../../core/dates/date-key';
import type { DailyScore } from '../../../core/models/daily-score.model';
import { DbService } from '../../../database/db.service';
import { DailyScoreRewardService } from '../../daily-scores/services/daily-score-reward.service';
import type { JarStatementRow } from '../models/jar-statement-row.model';

@Service()
export class JarScoreImportService {
  private readonly db = inject(DbService);
  private readonly scoreReward = inject(DailyScoreRewardService);

  /**
   * Writes the new rows as daily scores that earned what was paid. A day the app already has a score
   * for keeps it. Runs inside the import's transaction.
   */
  async write(
    rows: JarStatementRow[],
    isNew: (row: JarStatementRow) => boolean,
  ): Promise<{ written: number; alreadyImported: number; skipped: number }> {
    const fresh = rows.filter(isNew);
    const scored = fresh.filter((row) => typeof row.reward?.score === 'number');
    const known = new Map((await this.db.dailyScores.toArray()).map((score) => [score.date, score]));
    const written = new Set<string>();
    let alreadyImported = 0;

    for (const row of scored.sort((a, b) => a.completedAt - b.completedAt)) {
      const score = row.reward?.score ?? 0;
      const kept = known.get(row.date);
      if (kept) {
        // An imported score was written with its row's time; any other score that day is the app's own.
        if (kept.createdAt === row.completedAt && kept.score === score) alreadyImported++;
        continue;
      }

      known.set(row.date, {
        date: row.date,
        score,
        rewardEarned: Math.round(row.amount),
        streakAtThisDay: 0,
        createdAt: row.completedAt,
      });
      written.add(row.date);
    }

    // Oldest first, each day from the one before it. An app score is recounted only while it follows
    // a day this import wrote or changed, so the run ends where the good days break; what it earned stays.
    const settled = new Set<string>();
    const changed: DailyScore[] = [];
    for (const date of [...known.keys()].sort()) {
      const day = known.get(date);
      const before = addDays(date, -1);
      if (!day || (!written.has(date) && !settled.has(before))) continue;

      const streakAtThisDay = this.scoreReward.nextStreak(day.score, known.get(before)?.streakAtThisDay ?? 0);
      if (written.has(date) || streakAtThisDay !== day.streakAtThisDay) {
        const recounted = { ...day, streakAtThisDay };
        known.set(date, recounted);
        changed.push(recounted);
        settled.add(date);
      }
    }

    await this.db.dailyScores.bulkPut(changed);
    return { written: written.size, alreadyImported, skipped: fresh.length - written.size - alreadyImported };
  }
}
