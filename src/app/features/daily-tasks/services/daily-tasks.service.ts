import { Service, inject } from '@angular/core';
import { DbService } from '../../../database/db.service';
import { UserService } from '../../../core/services/user.service';
import { dailyTaskOrigin } from '../../../core/ledger/ledger-origin';
import type { DailyTask } from '../../../core/models/daily-task.model';
import type { DailyTaskDifficulty } from '../../../core/models/daily-task-difficulty.model';
import type { DailyTaskCompletion } from '../../../core/models/daily-task-completion.model';
import type { DifficultyReward } from '../models/difficulty-reward.model';
import { liveQuery } from 'dexie';
import type { Observable } from 'rxjs';
import { from } from 'rxjs';
import { toDateKey } from '../../../core/dates/date-key';
import { ONE_DAY_MS } from '../../../core/constants/one-day-ms.const';

const MAX_STREAK_BONUS_DAYS = 10;
const STREAK_BONUS_RATE = 0.1;
const ERROR_TASK_NOT_FOUND = 'This daily task no longer exists.';

@Service()
export class DailyTasksService {
  private readonly db = inject(DbService);
  private readonly userService = inject(UserService);

  private getDiffDays(ts1: number, ts2: number): number {
    const d1 = new Date(ts1);
    d1.setHours(0, 0, 0, 0);
    const d2 = new Date(ts2);
    d2.setHours(0, 0, 0, 0);
    const diffTime = Math.abs(d2.getTime() - d1.getTime());
    return Math.round(diffTime / ONE_DAY_MS);
  }

  private readonly _tasks$: Observable<DailyTask[]> = from(
    liveQuery(async () => {
      const tasks = await this.db.dailyTasks.toArray();
      const now = Date.now();
      tasks.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt);

      return tasks.map((task) => {
        let currentStreak = task.streak;
        if (task.lastCompletedAt) {
          const diffDays = this.getDiffDays(now, task.lastCompletedAt);
          if (diffDays > 1 && currentStreak > 0) {
            currentStreak = 0;
          }
        }
        return {
          ...task,
          streak: currentStreak,
        };
      });
    }),
  );

  get tasks$(): Observable<DailyTask[]> {
    return this._tasks$;
  }

  completionsOn(date: string): Observable<DailyTaskCompletion[]> {
    return from(liveQuery(() => this.db.dailyTaskCompletions.where('date').equals(date).toArray()));
  }

  async resetBrokenStreaks(): Promise<void> {
    const tasks = await this.db.dailyTasks.toArray();
    const now = Date.now();
    const staleTasks = tasks.filter(
      (task) => task.lastCompletedAt && this.getDiffDays(now, task.lastCompletedAt) > 1 && task.streak > 0,
    );

    if (staleTasks.length > 0) {
      await this.db.transaction('rw', this.db.dailyTasks, async () => {
        for (const task of staleTasks) {
          await this.db.dailyTasks.update(task.id, { streak: 0 });
        }
      });
    }
  }

  async createTask(title: string, difficulties: DailyTaskDifficulty[]): Promise<void> {
    this.assertValidRewards(difficulties);
    await this.db.transaction('rw', this.db.dailyTasks, async () => {
      const tasks = await this.db.dailyTasks.toArray();
      await this.db.dailyTasks.add({
        id: crypto.randomUUID(),
        title,
        difficulties,
        createdAt: Date.now(),
        sortOrder: tasks.reduce((max, task) => Math.max(max, task.sortOrder + 1), 0),
        streak: 0,
        lastCompletedAt: null,
      });
    });
  }

  async reorder(ids: string[]): Promise<void> {
    await this.db.transaction('rw', this.db.dailyTasks, async () => {
      for (const [sortOrder, id] of ids.entries()) {
        await this.db.dailyTasks.update(id, { sortOrder });
      }
    });
  }

  // Keeps the streak and lastCompletedAt. Past completions keep the reward they earned: a changed
  // reward applies from the next completion on.
  async updateTask(id: string, title: string, difficulties: DailyTaskDifficulty[]): Promise<void> {
    this.assertValidRewards(difficulties);
    await this.db.transaction('rw', this.db.dailyTasks, async () => {
      if (!(await this.db.dailyTasks.get(id))) {
        throw new Error(ERROR_TASK_NOT_FOUND);
      }
      await this.db.dailyTasks.update(id, { title, difficulties });
    });
  }

  // Keeps the task's completions, so its earnings history and the balance stay as they are.
  async deleteTask(id: string): Promise<void> {
    await this.db.dailyTasks.delete(id);
  }

  private assertValidRewards(difficulties: DailyTaskDifficulty[]): void {
    const invalid = difficulties.find((d) => !Number.isSafeInteger(d.baseReward) || d.baseReward < 1);
    if (invalid) {
      throw new Error(`The reward for "${invalid.name}" must be a whole number of hryvnias, at least 1.`);
    }
  }

  rewardsFor(task: DailyTask): DifficultyReward[] {
    const streak = this.nextStreak(task, Date.now());
    if (streak === null) return [];
    return task.difficulties.map((difficulty) => ({
      difficulty,
      reward: this.isPayable(difficulty.baseReward) ? this.withStreakBonus(difficulty.baseReward, streak) : null,
    }));
  }

  // Rows saved before rewards were validated can hold a reward of zero or less, or one that is not a number at
  // all. Completing refuses those until the task is edited.
  private isPayable(baseReward: number): boolean {
    return Number.isFinite(baseReward) && baseReward > 0;
  }

  // The streak a completion at `now` makes, or null when the task was already completed that day.
  private nextStreak(task: DailyTask, now: number): number | null {
    const diffDays = task.lastCompletedAt === null ? null : this.getDiffDays(now, task.lastCompletedAt);
    if (diffDays === 0) return null;
    return diffDays === 1 ? task.streak + 1 : 1;
  }

  private withStreakBonus(baseReward: number, streak: number): number {
    const streakCountForBonus = Math.max(streak - 1, 0);
    const cappedStreakBonus = Math.min(streakCountForBonus, MAX_STREAK_BONUS_DAYS);
    const bonusMultiplier = 1 + cappedStreakBonus * STREAK_BONUS_RATE;
    return Math.round(baseReward * bonusMultiplier);
  }

  // Resolves to the reward earned, streak bonus included, or null when the task was already done today.
  async completeTask(task: DailyTask, difficulty: DailyTaskDifficulty): Promise<number | null> {
    const now = Date.now();
    const todayStr = toDateKey(new Date(now));

    const tables = [this.db.dailyTasks, this.db.dailyTaskCompletions, this.db.users, this.db.ledger];
    return this.db.transaction('rw', tables, async () => {
      // The stored row, not the rendered one: another tab may have edited or deleted the task since.
      const freshTask = await this.db.dailyTasks.get(task.id);
      if (!freshTask) {
        throw new Error(ERROR_TASK_NOT_FOUND);
      }
      const freshDifficulty = freshTask.difficulties.find((d) => d.id === difficulty.id);
      if (!freshDifficulty) {
        throw new Error(`"${difficulty.name}" is no longer a difficulty of this task.`);
      }
      if (!this.isPayable(freshDifficulty.baseReward)) {
        throw new Error(`"${freshDifficulty.name}" has no valid reward. Edit the task to set one above zero.`);
      }

      const newStreak = this.nextStreak(freshTask, now);
      if (newStreak === null) return null;

      const finalReward = this.withStreakBonus(freshDifficulty.baseReward, newStreak);

      await this.db.dailyTasks.update(freshTask.id, {
        lastCompletedAt: now,
        streak: newStreak,
      });

      const completion: DailyTaskCompletion = {
        id: crypto.randomUUID(),
        taskId: freshTask.id,
        date: todayStr,
        difficultyId: difficulty.id,
        rewardEarned: finalReward,
        completedAt: now,
      };
      await this.db.dailyTaskCompletions.add(completion);

      await this.userService.addBalance(finalReward, dailyTaskOrigin(completion, freshTask));
      return finalReward;
    });
  }
}
