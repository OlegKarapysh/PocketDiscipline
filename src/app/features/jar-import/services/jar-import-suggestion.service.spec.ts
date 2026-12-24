import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DbService } from '../../../database/db.service';
import { openEmptyDb } from '../../../shared/testing/empty-db';
import { JAR_STATEMENT_FIXTURE } from '../testing/jar-statement.fixture';
import { JarImportSuggestionService } from './jar-import-suggestion.service';
import { JarStatementParserService } from './jar-statement-parser.service';

describe('JarImportSuggestionService', () => {
  let service: JarImportSuggestionService;
  let parser: JarStatementParserService;
  let db: DbService;

  beforeEach(async () => {
    db = await openEmptyDb();
    service = TestBed.inject(JarImportSuggestionService);
    parser = TestBed.inject(JarStatementParserService);
  });

  it('suggests an action for every group of the statement', async () => {
    const { rows } = await service.suggest(parser.parse(JAR_STATEMENT_FIXTURE));
    const actions = Object.fromEntries(rows.map((row) => [row.key, row.action]));

    expect(actions).toEqual({
      'task:тренировка': 'task',
      'task:холодный душ': 'task',
      'task:подтягивания': 'task',
      'task:sally up': 'task',
      'task:ревью дня': 'task',
      'task:заметки': 'task',
      'task:подсчет итогов месяца': 'skip',
      'milestone:sally up': 'goal',
      'one-off:челлендж: 15 подтягиваний (выполнено 28 мая)': 'goal',
      'one-off:заказал витамины': 'goal',
      score: 'score',
      'pomodoro:work': 'pomodoro',
      'pomodoro:study': 'pomodoro',
      'top-up': 'skip',
      withdrawal: 'withdrawal',
    });
    expect(rows.reduce((sum, row) => sum + row.rowIds.length, 0)).toBe(56);
    expect(rows.find((row) => row.key === 'task:тренировка')).toMatchObject({ taskTitle: 'Тренировка', paid: 683 });
  });

  it('suggests the title of an existing task with the same folded title', async () => {
    await db.dailyTasks.bulkPut([
      {
        id: 'mine',
        title: 'ХОЛОДНЫЙ  Душ',
        createdAt: 0,
        sortOrder: 0,
        difficulties: [],
        streak: 0,
        lastCompletedAt: null,
      },
    ]);

    const suggestion = await service.suggest(parser.parse(JAR_STATEMENT_FIXTURE));

    expect(suggestion.rows.find((row) => row.key === 'task:холодный душ')?.taskTitle).toBe('ХОЛОДНЫЙ  Душ');
    expect(suggestion.existingTaskTitles).toEqual(['холодный душ']);
  });
});
