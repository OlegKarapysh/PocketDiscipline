import type { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { MatSelectHarness } from '@angular/material/select/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { TITLE_MAX_LENGTH } from '../../../../shared/constants/text-length.const';
import type { JarReviewRow } from '../../models/jar-review-row.model';
import { JarReviewList } from './jar-review-list';

const ROWS: JarReviewRow[] = [
  {
    key: 'task:тренировка',
    label: 'Тренировка',
    rowIds: ['a', 'b'],
    paid: 150,
    actions: ['task', 'goal', 'skip'],
    action: 'task',
    taskTitle: 'Тренировка',
  },
  {
    key: 'top-up',
    label: 'Jar top-ups',
    rowIds: ['c'],
    paid: 300,
    actions: ['skip', 'goal'],
    action: 'skip',
    taskTitle: '',
  },
];

describe('JarReviewList', () => {
  let fixture: ComponentFixture<JarReviewList>;
  let loader: HarnessLoader;
  let emitted: JarReviewRow[] | undefined;

  const element = () => fixture.nativeElement as HTMLElement;
  const row = (index: number) => element().querySelectorAll<HTMLElement>('.review-row')[index];
  const titleField = (index: number) => row(index).querySelector('input');
  const importButton = () => element().querySelector<HTMLButtonElement>('.import-button')!;
  const totals = () => element().querySelector('.totals')?.textContent;

  const typeTitle = async (index: number, title: string) => {
    const field = titleField(index)!;
    field.value = title;
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };
  const importAs = async (index: number, option: string) => {
    const selects = await loader.getAllHarnesses(MatSelectHarness);
    await selects[index].clickOptions({ text: option });
  };

  beforeEach(async () => {
    fixture = TestBed.createComponent(JarReviewList);
    loader = TestbedHarnessEnvironment.loader(fixture);
    fixture.componentRef.setInput('rows', ROWS);
    fixture.componentRef.setInput('existingTaskTitles', ['тренировка']);
    emitted = undefined;
    fixture.componentInstance.confirmImport.subscribe((rows) => (emitted = rows));
    await fixture.whenStable();
  });

  it('shows how many statement rows each line stands for', () => {
    expect(row(0).querySelector('.row-label')?.textContent).toBe('Тренировка');
    expect(row(0).querySelector('.row-meta')?.textContent).toContain('2 rows');
    expect(row(1).querySelector('.row-label')?.textContent).toBe('Jar top-ups');
    expect(row(1).querySelector('.row-meta')?.textContent).toMatch(/1 row(?!s)/);
  });

  it('offers each line only the actions that suit it', async () => {
    const [, topUps] = await loader.getAllHarnesses(MatSelectHarness);

    await topUps.open();
    const options = await topUps.getOptions();

    expect(await Promise.all(options.map((option) => option.getText()))).toEqual(['Skip', 'Completed goals']);
  });

  it('emits the rows with the edits made to them', async () => {
    await typeTitle(0, '  Зал  ');
    await importAs(1, 'Completed goals');

    importButton().click();

    expect(emitted?.map(({ key, action, taskTitle }) => ({ key, action, taskTitle }))).toEqual([
      { key: 'task:тренировка', action: 'task', taskTitle: 'Зал' },
      { key: 'top-up', action: 'goal', taskTitle: '' },
    ]);
  });

  it('needs a task name only for a row that becomes a daily task', async () => {
    await typeTitle(0, ' ');
    expect(importButton().disabled).toBe(true);

    await importAs(0, 'Skip');

    expect(titleField(0)).toBeNull();
    expect(importButton().disabled).toBe(false);
  });

  it('limits the length of a task name', () => {
    expect(titleField(0)?.maxLength).toBe(TITLE_MAX_LENGTH);
  });

  it('says when a task name matches an existing task, as it is typed', async () => {
    expect(row(0).textContent).toContain('Adds to an existing task');

    await typeTitle(0, 'Новая');
    expect(row(0).textContent).not.toContain('Adds to an existing task');

    await typeTitle(0, ' ТРЕНИРОВКА ');
    expect(row(0).textContent).toContain('Adds to an existing task');
  });

  it('counts the statement rows to import and to skip, as the choices change', async () => {
    expect(totals()).toBe('2 rows to import · 1 skipped');

    await importAs(0, 'Skip');

    expect(totals()).toBe('0 rows to import · 3 skipped');
  });

  it('cannot import while an import is running', async () => {
    fixture.componentRef.setInput('importing', true);
    await fixture.whenStable();

    expect(importButton().disabled).toBe(true);
  });
});
