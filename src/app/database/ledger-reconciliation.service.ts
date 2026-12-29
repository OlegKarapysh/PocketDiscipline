import { Service } from '@angular/core';
import type { InsertType, Transaction } from 'dexie';
import {
  dailyScoreOrigin,
  dailyTaskOrigin,
  goalOrigin,
  oneOffTaskOrigin,
  pomodoroOrigin,
  withdrawalOrigin,
} from '../core/ledger/ledger-origin';
import { toDateKey } from '../core/dates/date-key';
import type { DailyScore } from '../core/models/daily-score.model';
import type { DailyTaskCompletion } from '../core/models/daily-task-completion.model';
import type { DailyTask } from '../core/models/daily-task.model';
import type { DisciplineItem } from '../core/models/discipline-item.model';
import type { Goal } from '../core/models/goal.model';
import { GOAL_STATUS } from '../core/models/goal.model';
import type { LedgerEntry } from '../core/models/ledger-entry.model';
import type { LedgerOrigin } from '../core/models/ledger-origin.type';
import { LedgerSource } from '../core/models/ledger-source.enum';
import { PomodoroSessionStatus } from '../core/models/pomodoro-session-status.enum';
import type { PomodoroSession } from '../core/models/pomodoro-session.model';
import { creditedAt } from '../core/models/pomodoro-session.model';
import type { User } from '../core/models/user.model';
import { DEFAULT_INITIAL_BALANCE } from '../core/models/user.model';
import type { WithdrawalRecord } from '../core/models/withdrawal.model';

type LedgerTables = Readonly<{
  users: User[];
  goals: Goal[];
  tasks: DisciplineItem[];
  dailyTasks: DailyTask[];
  dailyTaskCompletions: DailyTaskCompletion[];
  dailyScores: DailyScore[];
  pomodoroSessions: PomodoroSession[];
  withdrawals: WithdrawalRecord[];
  ledger: LedgerEntry[];
}>;

type NewEntry = Omit<LedgerEntry, 'id'>;

// What a stored row did to the balance, 0 when it did nothing.
interface RowChange {
  origin: LedgerOrigin;
  amount: number;
  timestamp: number;
}

const TABLES = [
  'users',
  'goals',
  'tasks',
  'dailyTasks',
  'dailyTaskCompletions',
  'dailyScores',
  'pomodoroSessions',
  'withdrawals',
  'ledger',
] as const satisfies readonly (keyof LedgerTables)[];

/**
 * Adds the ledger entries that the stored rows call for and the ledger lacks, then one adjustment if the
 * entries still do not add up to the balance. Run again, it adds nothing.
 *
 * A row that is gone is left alone: deleting a completed goal never took its reward back.
 */
@Service()
export class LedgerReconciliationService {
  /** `adjustmentTitle` says why the entries may not add up. The transaction must cover every table it reads. */
  async reconcile(tx: Transaction, adjustmentTitle: string): Promise<void> {
    const tables: Record<string, unknown[]> = Object.fromEntries(
      await Promise.all(TABLES.map(async (name) => [name, await tx.table<unknown>(name).toArray()] as const)),
    );
    const entries = this.missingEntries(this.typed(tables), adjustmentTitle);
    await tx.table<LedgerEntry, number, InsertType<LedgerEntry, 'id'>>('ledger').bulkAdd(entries);
  }

  /** Adds the entries to the detached tables of a backup, exactly as `reconcile` adds them to stored ones. */
  reconcileTables(tables: Readonly<Record<string, unknown[]>>, adjustmentTitle: string): void {
    const typed = this.typed(tables);
    let id = typed.ledger.at(-1)?.id ?? 0;
    for (const entry of this.missingEntries(typed, adjustmentTitle)) typed.ledger.push({ ...entry, id: ++id });
  }

  private missingEntries(tables: LedgerTables, adjustmentTitle: string): NewEntry[] {
    const now = Date.now();
    const recorded = new Map<string, { amount: number; date: string }>();
    for (const entry of tables.ledger) {
      const key = this.keyOf(entry);
      recorded.set(key, { amount: (recorded.get(key)?.amount ?? 0) + entry.amount, date: entry.date });
    }

    const entries: NewEntry[] = [];
    let balanceAfter = tables.ledger.at(-1)?.balanceAfter ?? 0;
    const add = (entry: Omit<NewEntry, 'balanceAfter'>) => {
      balanceAfter += entry.amount;
      entries.push({ ...entry, balanceAfter });
    };

    for (const { origin, amount, timestamp } of this.changesOf(tables)) {
      const earlier = recorded.get(this.keyOf(origin));
      const difference = amount - (earlier?.amount ?? 0);
      // Rows from before amounts were validated can hold one that is not a number.
      if (difference === 0 || !Number.isInteger(difference)) continue;
      add({
        ...origin,
        date: amount === 0 && earlier ? earlier.date : origin.date,
        amount: difference,
        timestamp: earlier ? now : timestamp,
      });
    }

    const rest = (tables.users.at(0)?.balance ?? DEFAULT_INITIAL_BALANCE) - balanceAfter;
    if (rest !== 0 && Number.isInteger(rest)) {
      add({
        source: LedgerSource.ADJUSTMENT,
        sourceId: null,
        title: adjustmentTitle,
        amount: rest,
        date: toDateKey(new Date(now)),
        timestamp: now,
      });
    }
    return entries;
  }

  // Oldest first, so that the ledger reads in the order things happened.
  private changesOf(tables: LedgerTables): RowChange[] {
    const taskById = new Map(tables.dailyTasks.map((task) => [task.id, task]));
    return [
      ...tables.goals.map((goal) => {
        const timestamp = goal.completedAt ?? 0;
        const isPaid = goal.status === GOAL_STATUS.COMPLETED && timestamp !== 0;
        return { origin: goalOrigin(goal, timestamp), amount: isPaid ? goal.rewardValue : 0, timestamp };
      }),
      ...tables.tasks.map((task) => {
        const timestamp = task.lastCompletedAt ?? 0;
        const isPaid = task.isCompleted && timestamp !== 0;
        return { origin: oneOffTaskOrigin(task, timestamp), amount: isPaid ? task.rewardValue : 0, timestamp };
      }),
      ...tables.dailyTaskCompletions.map((completion) => ({
        origin: dailyTaskOrigin(completion, taskById.get(completion.taskId)),
        amount: completion.rewardEarned,
        timestamp: completion.completedAt,
      })),
      ...tables.dailyScores.map((score) => ({
        origin: dailyScoreOrigin(score),
        amount: score.rewardEarned,
        timestamp: score.createdAt,
      })),
      ...tables.pomodoroSessions.map((session) => ({
        origin: pomodoroOrigin(session),
        amount: session.status === PomodoroSessionStatus.COMPLETED ? (session.rewardEarned ?? 0) : 0,
        timestamp: creditedAt(session),
      })),
      ...tables.withdrawals.map((withdrawal) => ({
        origin: withdrawalOrigin(withdrawal),
        amount: -withdrawal.amount,
        timestamp: withdrawal.timestamp,
      })),
    ].sort((a, b) => a.timestamp - b.timestamp);
  }

  private keyOf({ source, sourceId }: LedgerOrigin): string {
    return `${source}:${sourceId ?? ''}`;
  }

  private typed(tables: Readonly<Record<string, unknown[]>>): LedgerTables {
    if (!this.hasLedgerTables(tables)) throw new Error('The ledger needs every table that changes the balance.');
    return tables;
  }

  // The rows themselves come from the database or from a backup that has been validated.
  private hasLedgerTables(tables: Readonly<Record<string, unknown[]>>): tables is LedgerTables {
    return TABLES.every((name) => Array.isArray(tables[name]));
  }
}
