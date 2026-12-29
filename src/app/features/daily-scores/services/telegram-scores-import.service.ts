import { Service, inject } from '@angular/core';
import type { DailyScore } from '../../../core/models/daily-score.model';
import { addDays } from '../../../core/dates/date-key';
import { LEDGER_ADJUSTMENT_TITLE } from '../../../core/ledger/ledger-adjustment-title.const';
import { DbService } from '../../../database/db.service';
import { LedgerReconciliationService } from '../../../database/ledger-reconciliation.service';
import { SCORE_GOOD } from '../constants/daily-score-reward.const';
import type { TelegramExportParseResult } from '../models/telegram-export-parse-result.model';
import type { TelegramImportPreview } from '../models/telegram-import-preview.model';
import type { TelegramImportResult } from '../models/telegram-import-result.model';
import { DailyScoreRewardService } from './daily-score-reward.service';

@Service()
export class TelegramScoresImportService {
  private readonly db = inject(DbService);
  private readonly ledgerReconciliation = inject(LedgerReconciliationService);
  private readonly scoreReward = inject(DailyScoreRewardService);

  async preview(parsed: TelegramExportParseResult): Promise<TelegramImportPreview> {
    const existing = await this.db.dailyScores.toArray();
    const plan = this.planImport(parsed, existing);
    const totalScores = parsed.scores.length;
    const sum = parsed.scores.reduce((acc, row) => acc + row.score, 0);
    const highScores = parsed.scores.filter((row) => row.score >= SCORE_GOOD).length;

    let startDate = 0;
    let endDate = 0;
    if (totalScores > 0) {
      startDate = parsed.scores[0].createdAt;
      endDate = parsed.scores[0].createdAt;
      for (const row of parsed.scores) {
        if (row.createdAt < startDate) startDate = row.createdAt;
        if (row.createdAt > endDate) endDate = row.createdAt;
      }
    }

    return {
      totalScores,
      newScores: totalScores - plan.replaced,
      replacedScores: plan.replaced,
      highScores,
      averageScore: Math.round((sum / totalScores) * 10) / 10,
      resultingStreak: plan.resultingStreak,
      startDate,
      endDate,
      duplicateDates: parsed.duplicateDates,
      skippedMessages: parsed.skippedMessages,
    };
  }

  async import(parsed: TelegramExportParseResult): Promise<TelegramImportResult> {
    return this.db.transaction('rw', this.db.tables, async (tx) => {
      const existing = await this.db.dailyScores.toArray();
      const plan = this.planImport(parsed, existing);

      await this.db.dailyScores.bulkPut(plan.rowsToWrite);
      await this.ledgerReconciliation.reconcile(tx, LEDGER_ADJUSTMENT_TITLE.IMPORT);

      return {
        imported: parsed.scores.length,
        replaced: plan.replaced,
        skipped: parsed.skippedMessages.length + parsed.duplicateDates,
        resultingStreak: plan.resultingStreak,
      };
    });
  }

  private planImport(
    parsed: TelegramExportParseResult,
    existing: DailyScore[],
  ): { rowsToWrite: DailyScore[]; replaced: number; resultingStreak: number } {
    const merged = new Map(existing.map((score) => [score.date, score]));
    const importedDates = new Set<string>();
    let replaced = 0;

    for (const row of parsed.scores) {
      if (merged.has(row.date)) replaced++;
      importedDates.add(row.date);
      merged.set(row.date, {
        date: row.date,
        score: row.score,
        rewardEarned: 0,
        streakAtThisDay: 0,
        createdAt: row.createdAt,
      });
    }

    const rowsToWrite: DailyScore[] = [];
    for (const date of [...merged.keys()].sort()) {
      const day = merged.get(date);
      if (!day) continue;

      const previousStreak = merged.get(addDays(date, -1))?.streakAtThisDay ?? 0;
      const streakAtThisDay = this.scoreReward.nextStreak(day.score, previousStreak);

      if (importedDates.has(date)) {
        const rewardEarned = this.scoreReward.rewardFor(day.score, previousStreak);
        const updated: DailyScore = { ...day, rewardEarned, streakAtThisDay };
        merged.set(date, updated);
        rowsToWrite.push(updated);
      } else if (streakAtThisDay !== day.streakAtThisDay) {
        const updated: DailyScore = { ...day, streakAtThisDay };
        merged.set(date, updated);
        rowsToWrite.push(updated);
      }
    }

    return {
      rowsToWrite,
      replaced,
      resultingStreak: this.activeStreak(merged),
    };
  }

  private activeStreak(scores: Map<string, DailyScore>): number {
    const dates = [...scores.keys()].sort();
    const latestDate = dates[dates.length - 1];
    if (!latestDate) return 0;

    return scores.get(latestDate)?.streakAtThisDay ?? 0;
  }
}
