import { Service, inject } from '@angular/core';
import { FALLBACK_CATEGORY_ID } from '../../../core/constants/initial-reward-categories.const';
import { EngagementType } from '../../../core/models/engagement-type.enum';
import type { Goal } from '../../../core/models/goal.model';
import { GOAL_STATUS } from '../../../core/models/goal.model';
import { PomodoroSessionStatus } from '../../../core/models/pomodoro-session-status.enum';
import type { PomodoroSession } from '../../../core/models/pomodoro-session.model';
import type { WithdrawalRecord } from '../../../core/models/withdrawal.model';
import { DbService } from '../../../database/db.service';
import { TITLE_MAX_LENGTH } from '../../../shared/constants/text-length.const';
import type { JarDeposit } from '../models/jar-deposit.model';
import type { JarImportAction } from '../models/jar-import-action.type';
import type { JarImportResult } from '../models/jar-import-result.model';
import type { JarReviewRow } from '../models/jar-review-row.model';
import type { JarStatementRow } from '../models/jar-statement-row.model';
import type { JarTaskGroup } from '../models/jar-task-group.model';
import { JarScoreImportService } from './jar-score-import.service';
import { JarStatementParserService } from './jar-statement-parser.service';
import { JarTaskImportService } from './jar-task-import.service';

const WITHDRAWAL_TITLE = 'Jar withdrawal';
const ONE_OFF_FALLBACK_TITLE = 'Jar reward';
const POMODORO_MINUTES = 25;
// What the jar paid per session, which is history: it stays as it is when the app's default rates change.
const POMODORO_RATE: Readonly<Record<EngagementType, number>> = {
  [EngagementType.WORK]: 100,
  [EngagementType.STUDY]: 125,
};

interface ImportPlan {
  taskGroups: JarTaskGroup[];
  // The rows of every action but 'task' and 'skip'.
  rowsByAction: ReadonlyMap<JarImportAction, JarStatementRow[]>;
  skippedRows: JarStatementRow[];
}

@Service()
export class JarImportService {
  private readonly db = inject(DbService);
  private readonly parser = inject(JarStatementParserService);
  private readonly taskImport = inject(JarTaskImportService);
  private readonly scoreImport = inject(JarScoreImportService);

  /**
   * Writes the statement as the review decided, in one transaction: a failure writes nothing. Rows
   * already present, from an earlier import of this or an overlapping statement, are left alone.
   * The balance is never changed.
   */
  async import(rows: JarStatementRow[], review: JarReviewRow[]): Promise<JarImportResult> {
    const { taskGroups, rowsByAction, skippedRows } = this.planOf(rows, review);
    // Skipped rows are looked up too: one an earlier import wrote is already imported, not skipped.
    const candidates = [
      ...taskGroups.flatMap((group) => group.rows),
      ...[...rowsByAction.values()].flat(),
      ...skippedRows,
    ];

    const db = this.db;
    const tables = [
      db.dailyTasks,
      db.dailyTaskCompletions,
      db.dailyScores,
      db.pomodoroSessions,
      db.goals,
      db.withdrawals,
    ];
    return db.transaction('rw', tables, async () => {
      const present = await this.findImported(candidates.map((row) => row.id));
      const isNew = (row: JarStatementRow) => !present.has(row.id);

      const tasks = await this.taskImport.write(taskGroups, isNew);
      const scores = await this.scoreImport.write(rowsByAction.get('score') ?? [], isNew);
      const sessions = await this.writeSessions(rowsByAction.get('pomodoro') ?? [], isNew);
      const goals = await this.writeGoals(rowsByAction.get('goal') ?? [], isNew);
      const withdrawals = await this.writeWithdrawals(rowsByAction.get('withdrawal') ?? [], isNew);

      return {
        completions: tasks.completions,
        tasks: tasks.tasks,
        scores: scores.written,
        sessions: sessions.written,
        goals: goals.written,
        withdrawals: withdrawals.written,
        alreadyImported: present.size + scores.alreadyImported,
        skipped:
          skippedRows.filter(isNew).length + scores.skipped + sessions.skipped + goals.skipped + withdrawals.skipped,
      };
    });
  }

  // What to do with each row. Groups given the same task title become one task.
  private planOf(rows: JarStatementRow[], review: JarReviewRow[]): ImportPlan {
    const rowById = new Map(rows.map((row) => [row.id, row]));
    const taskGroups = new Map<string, JarTaskGroup>();
    const rowsByAction = new Map<JarImportAction, JarStatementRow[]>();
    const skippedRows: JarStatementRow[] = [];

    for (const group of review) {
      const groupRows = group.rowIds.flatMap((id) => rowById.get(id) ?? []);
      if (group.action === 'task') {
        const key = this.parser.fold(group.taskTitle);
        const deposits = groupRows.filter((row): row is JarDeposit => row.reward !== null);
        skippedRows.push(...groupRows.filter((row) => row.reward === null));
        const taskGroup = taskGroups.get(key) ?? { title: group.taskTitle.trim(), rows: [] };
        taskGroups.set(key, { ...taskGroup, rows: [...taskGroup.rows, ...deposits] });
      } else if (group.action === 'skip') {
        skippedRows.push(...groupRows);
      } else {
        rowsByAction.set(group.action, [...(rowsByAction.get(group.action) ?? []), ...groupRows]);
      }
    }
    return { taskGroups: [...taskGroups.values()], rowsByAction, skippedRows };
  }

  // The ids of the rows already written by an earlier import, in any of the tables a row can land in.
  private async findImported(ids: string[]): Promise<Set<string>> {
    const db = this.db;
    const found = await Promise.all(
      [db.dailyTaskCompletions, db.pomodoroSessions, db.goals, db.withdrawals].map((table) => table.bulkGet(ids)),
    );
    return new Set(found.flatMap((rows) => rows.flatMap((row) => (row ? [row.id] : []))));
  }

  private async writeSessions(
    rows: JarStatementRow[],
    isNew: (row: JarStatementRow) => boolean,
  ): Promise<{ written: number; skipped: number }> {
    const fresh = rows.filter(isNew);
    const pomodoros = fresh.filter((row) => row.reward?.kind === 'pomodoro');
    const sessions: PomodoroSession[] = [];

    for (const row of pomodoros) {
      const engagement = row.reward?.engagement ?? EngagementType.WORK;
      const paid = Math.round(row.amount);
      const count = row.reward?.sessions ?? Math.max(1, Math.round(paid / POMODORO_RATE[engagement]));
      const each = Math.floor(paid / count);
      const length = POMODORO_MINUTES * 60_000;

      // Back to back, the last one ending when the row was completed, unless that would start the
      // first before midnight: the dashboard credits a session on the day it ends, and every one of
      // them belongs to the row's day. The last takes the remainder.
      const dayStart = new Date(row.completedAt).setHours(0, 0, 0, 0);
      const firstEnd = Math.max(row.completedAt - (count - 1) * length, dayStart + length);
      for (let i = 0; i < count; i++) {
        const endTime = firstEnd + i * length;
        sessions.push({
          id: i === 0 ? row.id : `${row.id}-${String(i + 1)}`,
          durationMinutes: POMODORO_MINUTES,
          engagementType: engagement,
          startTime: endTime - length,
          endTime,
          status: PomodoroSessionStatus.COMPLETED,
          rewardEarned: i === count - 1 ? paid - each * (count - 1) : each,
        });
      }
    }

    await this.db.pomodoroSessions.bulkPut(sessions);
    return { written: sessions.length, skipped: fresh.length - pomodoros.length };
  }

  private async writeGoals(
    rows: JarStatementRow[],
    isNew: (row: JarStatementRow) => boolean,
  ): Promise<{ written: number; skipped: number }> {
    const fresh = rows.filter(isNew);
    const goals: Goal[] = fresh.flatMap((row) =>
      row.reward
        ? [
            {
              id: row.id,
              title: (row.reward.text || ONE_OFF_FALLBACK_TITLE).slice(0, TITLE_MAX_LENGTH),
              rewardValue: Math.round(row.amount),
              status: GOAL_STATUS.COMPLETED,
              completedAt: row.completedAt,
              createdAt: row.completedAt,
            },
          ]
        : [],
    );

    await this.db.goals.bulkPut(goals);
    return { written: goals.length, skipped: fresh.length - goals.length };
  }

  private async writeWithdrawals(
    rows: JarStatementRow[],
    isNew: (row: JarStatementRow) => boolean,
  ): Promise<{ written: number; skipped: number }> {
    const fresh = rows.filter(isNew);
    const withdrawals: WithdrawalRecord[] = fresh
      .filter((row) => row.category === 'withdrawal')
      .map((row) => ({
        id: row.id,
        // The app holds whole hryvnias: 21.40 is 21.
        amount: Math.round(row.amount),
        title: WITHDRAWAL_TITLE,
        categoryId: FALLBACK_CATEGORY_ID,
        date: row.date,
        timestamp: row.completedAt,
        rewardId: null,
      }));

    await this.db.withdrawals.bulkPut(withdrawals);
    return { written: withdrawals.length, skipped: fresh.length - withdrawals.length };
  }
}
