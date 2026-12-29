import { toDateKey } from '../dates/date-key';
import type { DailyScore } from '../models/daily-score.model';
import type { DailyTaskCompletion } from '../models/daily-task-completion.model';
import type { DailyTask } from '../models/daily-task.model';
import type { DisciplineItem } from '../models/discipline-item.model';
import { EngagementType } from '../models/engagement-type.enum';
import type { Goal } from '../models/goal.model';
import type { LedgerOrigin } from '../models/ledger-origin.type';
import { LedgerSource } from '../models/ledger-source.enum';
import type { PomodoroSession } from '../models/pomodoro-session.model';
import { creditedAt } from '../models/pomodoro-session.model';
import type { WithdrawalRecord } from '../models/withdrawal.model';

export function goalOrigin(goal: Goal, completedAt: number): LedgerOrigin {
  return { source: LedgerSource.GOAL, sourceId: goal.id, title: goal.title, date: toDateKey(new Date(completedAt)) };
}

export function oneOffTaskOrigin(task: DisciplineItem, completedAt: number): LedgerOrigin {
  return {
    source: LedgerSource.ONE_OFF_TASK,
    sourceId: task.id,
    title: task.title,
    date: toDateKey(new Date(completedAt)),
  };
}

/** `task` is undefined when it was deleted: its completions stay. */
export function dailyTaskOrigin(completion: DailyTaskCompletion, task: DailyTask | undefined): LedgerOrigin {
  const difficulty = task?.difficulties.find(({ id }) => id === completion.difficultyId);
  const title = task?.title ?? 'Deleted daily task';
  return {
    source: LedgerSource.DAILY_TASK,
    sourceId: completion.id,
    title: difficulty ? `${title} (${difficulty.name})` : title,
    date: completion.date,
  };
}

export function pomodoroOrigin(session: PomodoroSession): LedgerOrigin {
  const kind = session.engagementType === EngagementType.STUDY ? 'Study' : 'Work';
  return {
    source: LedgerSource.POMODORO,
    sourceId: session.id,
    title: `${kind} session, ${session.durationMinutes} min`,
    date: toDateKey(new Date(creditedAt(session))),
  };
}

export function dailyScoreOrigin(score: DailyScore): LedgerOrigin {
  return { source: LedgerSource.DAILY_SCORE, sourceId: score.date, title: `Score ${score.score}/10`, date: score.date };
}

export function withdrawalOrigin(withdrawal: WithdrawalRecord): LedgerOrigin {
  return {
    source: LedgerSource.WITHDRAWAL,
    sourceId: withdrawal.id,
    title: withdrawal.title,
    date: withdrawal.date,
  };
}
