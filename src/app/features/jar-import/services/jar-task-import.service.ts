import { Service, inject } from '@angular/core';
import { addDays, toDateKey } from '../../../core/dates/date-key';
import type { DailyTaskCompletion } from '../../../core/models/daily-task-completion.model';
import type { DailyTask } from '../../../core/models/daily-task.model';
import { DbService } from '../../../database/db.service';
import type { JarDeposit } from '../models/jar-deposit.model';
import type { JarDifficultySpec } from '../models/jar-difficulty-spec.model';
import type { JarStatementRow } from '../models/jar-statement-row.model';
import type { JarTaskGroup } from '../models/jar-task-group.model';
import { JarDifficultyService } from './jar-difficulty.service';
import { JarStatementParserService } from './jar-statement-parser.service';

@Service()
export class JarTaskImportService {
  private readonly db = inject(DbService);
  private readonly parser = inject(JarStatementParserService);
  private readonly difficulties = inject(JarDifficultyService);

  /**
   * Writes the new rows of each group as completions of the task with its title, which is created when
   * there is none. Runs inside the import's transaction.
   */
  async write(
    groups: JarTaskGroup[],
    isNew: (row: JarStatementRow) => boolean,
  ): Promise<{ completions: number; tasks: number }> {
    const existing = await this.db.dailyTasks.toArray();
    const byTitle = new Map(existing.map((task) => [this.parser.fold(task.title), task]));
    // The tasks the import creates go to the end of the list.
    let nextSortOrder = existing.reduce((max, task) => Math.max(max, task.sortOrder + 1), 0);
    const completions: DailyTaskCompletion[] = [];
    const touched: DailyTask[] = [];

    for (const group of groups) {
      const fresh = group.rows.filter(isNew);
      if (fresh.length === 0) continue;

      const specs = this.difficulties.difficultiesOf(group.rows);
      const task: DailyTask = byTitle.get(this.parser.fold(group.title)) ?? {
        id: crypto.randomUUID(),
        title: group.title,
        createdAt: Math.min(...fresh.map((row) => row.completedAt)),
        sortOrder: nextSortOrder++,
        difficulties: [],
        streak: 0,
        lastCompletedAt: null,
      };
      // The task keeps its difficulties; the ones the new rows need and it lacks are added, cheapest first.
      const difficulties = [...task.difficulties];
      const find = (spec: JarDifficultySpec) =>
        difficulties.find((d) => this.parser.fold(d.name) === this.parser.fold(spec.name)) ??
        (spec.tiered ? difficulties.find((d) => d.baseReward === spec.baseReward) : undefined);
      const needed = [...new Set(fresh.flatMap((row) => specs.get(row.id) ?? []))];
      for (const spec of needed.sort((a, b) => a.baseReward - b.baseReward)) {
        if (!find(spec)) difficulties.push({ id: crypto.randomUUID(), name: spec.name, baseReward: spec.baseReward });
      }
      const difficultyIdOf = (row: JarDeposit) => {
        const spec = specs.get(row.id);
        return (spec && find(spec)?.id) ?? difficulties[0].id;
      };

      for (const row of fresh) {
        completions.push({
          id: row.id,
          taskId: task.id,
          date: row.date,
          difficultyId: difficultyIdOf(row),
          rewardEarned: Math.round(row.amount),
          completedAt: row.completedAt,
        });
      }
      touched.push({ ...task, difficulties });
    }

    await this.db.dailyTasks.bulkPut(touched);
    await this.db.dailyTaskCompletions.bulkPut(completions);
    for (const task of touched) {
      await this.db.dailyTasks.update(task.id, await this.streakOf(task.id));
    }
    return { completions: completions.length, tasks: touched.length };
  }

  // From every completion the task has, imported or not: a gap the import fills joins two streaks.
  private async streakOf(taskId: string): Promise<Pick<DailyTask, 'streak' | 'lastCompletedAt'>> {
    const completions = await this.db.dailyTaskCompletions.where('taskId').equals(taskId).toArray();
    const days = new Set(completions.map((completion) => completion.date));
    const latest = completions.reduce((max, completion) => Math.max(max, completion.completedAt), 0);

    let streak = 0;
    for (let day = toDateKey(new Date(latest)); days.has(day); day = addDays(day, -1)) {
      streak++;
    }
    return { streak, lastCompletedAt: latest };
  }
}
