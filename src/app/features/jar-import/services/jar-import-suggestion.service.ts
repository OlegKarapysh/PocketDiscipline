import { Service, inject } from '@angular/core';
import { EngagementType } from '../../../core/models/engagement-type.enum';
import { DbService } from '../../../database/db.service';
import { TITLE_MAX_LENGTH } from '../../../shared/constants/text-length.const';
import { JAR_NON_DAILY_LABELS } from '../constants/jar-label-aliases.const';
import type { JarImportSuggestion } from '../models/jar-import-suggestion.model';
import type { JarReviewRow } from '../models/jar-review-row.model';
import type { JarStatementRow } from '../models/jar-statement-row.model';
import { capitalize } from '../text/capitalize';
import { JarStatementParserService } from './jar-statement-parser.service';

// The review lists the habits first, then everything else in this order.
const GROUP_ORDER = ['task', 'milestone', 'one-off', 'score', 'pomodoro', 'top-up', 'withdrawal'];

@Service()
export class JarImportSuggestionService {
  private readonly db = inject(DbService);
  private readonly parser = inject(JarStatementParserService);

  /**
   * Groups a read statement into review rows, one per label, each with a suggested action and, for
   * a habit, a suggested task title: an existing task's when one already has that title.
   */
  async suggest(rows: JarStatementRow[]): Promise<JarImportSuggestion> {
    const tasks = await this.db.dailyTasks.toArray();
    const titles = new Map(tasks.map((task) => [this.parser.fold(task.title), task.title]));
    const groups = new Map<string, JarReviewRow>();

    // Oldest first, so a one-off is labelled the way it was first written.
    for (const row of [...rows].sort((a, b) => a.completedAt - b.completedAt)) {
      const draft = this.reviewDraft(row, titles);
      const group = groups.get(draft.key) ?? { ...draft, rowIds: [], paid: 0 };
      groups.set(draft.key, { ...group, rowIds: [...group.rowIds, row.id], paid: group.paid + row.amount });
    }

    const rank = (row: JarReviewRow) => GROUP_ORDER.indexOf(row.key.split(':')[0]);
    const reviewRows = [...groups.values()]
      .map((group) => ({ ...group, paid: Math.round(group.paid) }))
      .sort((a, b) => rank(a) - rank(b) || b.rowIds.length - a.rowIds.length || a.label.localeCompare(b.label));
    return { rows: reviewRows, existingTaskTitles: [...titles.keys()] };
  }

  private reviewDraft(row: JarStatementRow, titles: Map<string, string>): Omit<JarReviewRow, 'rowIds' | 'paid'> {
    const reward = row.reward;
    if (!reward) {
      return {
        key: 'withdrawal',
        label: 'Withdrawals',
        actions: ['withdrawal', 'skip'],
        action: 'withdrawal',
        taskTitle: '',
      };
    }

    const title = (label: string) => titles.get(label) ?? capitalize(label);
    switch (reward.kind) {
      case 'score':
        return { key: 'score', label: 'Daily scores', actions: ['score', 'skip'], action: 'score', taskTitle: '' };
      case 'pomodoro':
        return {
          key: `pomodoro:${String(reward.engagement)}`,
          label: reward.engagement === EngagementType.STUDY ? 'Pomodoro, study' : 'Pomodoro, work',
          actions: ['pomodoro', 'skip'],
          action: 'pomodoro',
          taskTitle: '',
        };
      case 'top-up':
        return { key: 'top-up', label: 'Jar top-ups', actions: ['skip', 'goal'], action: 'skip', taskTitle: '' };
      case 'free':
        return {
          key: `one-off:${reward.label}`,
          label: reward.text,
          actions: ['goal', 'task', 'skip'],
          action: 'goal',
          taskTitle: title(reward.label).slice(0, TITLE_MAX_LENGTH),
        };
      default:
        if (reward.completed) {
          return {
            key: `milestone:${reward.label}`,
            label: `${capitalize(reward.label)}, completed`,
            actions: ['goal', 'task', 'skip'],
            action: 'goal',
            taskTitle: title(reward.label),
          };
        }
        return {
          key: `task:${reward.label}`,
          label: capitalize(reward.label),
          actions: ['task', 'goal', 'skip'],
          action: JAR_NON_DAILY_LABELS.has(reward.label) ? 'skip' : 'task',
          taskTitle: title(reward.label),
        };
    }
  }
}
