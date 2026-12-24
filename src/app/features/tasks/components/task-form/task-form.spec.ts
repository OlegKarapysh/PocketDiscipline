import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { TaskForm } from './task-form';
import type { DisciplineItem } from '../../../../core/models/discipline-item.model';
import { DisciplineItemType } from '../../../../core/models/discipline-item-type.enum';
import type { TaskDraft } from '../../models/task-draft.model';
import { TITLE_MAX_LENGTH } from '../../../../shared/constants/text-length.const';
import { MAX_MONEY_AMOUNT } from '../../../../shared/validators/money-amount';

describe('TaskForm', () => {
  let fixture: ComponentFixture<TaskForm>;
  let saved: TaskDraft[];

  const element = () => fixture.nativeElement as HTMLElement;
  const inputs = () => Array.from(element().querySelectorAll('input'));
  const button = (label: string) =>
    Array.from(element().querySelectorAll<HTMLButtonElement>('button')).find((candidate) =>
      candidate.textContent.includes(label),
    )!;
  const errors = () => Array.from(element().querySelectorAll('mat-error'), (error) => error.textContent.trim());

  const type = async (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
  };
  // Enter submits too, and unlike the button it is not disabled while the form is invalid.
  const pressEnter = (input: HTMLInputElement) => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  };
  const open = async (task?: DisciplineItem) => {
    fixture = TestBed.createComponent(TaskForm);
    saved = [];
    fixture.componentInstance.save.subscribe((draft) => saved.push(draft));
    if (task) fixture.componentRef.setInput('task', task);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TaskForm],
    }).compileComponents();

    await open();
  });

  it('should start a new task without a title and with a reward of 100', () => {
    expect(element().querySelector('mat-card-title')?.textContent.trim()).toBe('New one-off task');
    expect(inputs().map((input) => input.value)).toEqual(['', '100']);
    expect(button('Save task').disabled).toBe(true);
    expect(button('Delete task')).toBeUndefined();
  });

  it('should save what was typed, with the title trimmed', async () => {
    const [title, reward] = inputs();
    await type(title, '  Pay internet bill  ');
    await type(reward, '150');

    button('Save task').click();

    expect(saved).toEqual([{ title: 'Pay internet bill', rewardValue: 150 }]);
  });

  it.each([
    ['title', 0],
    ['reward', 1],
  ])('should save on Enter in the %s', async (_field, index) => {
    await type(inputs()[0], 'Pay internet bill');

    pressEnter(inputs()[index]);

    expect(saved).toEqual([{ title: 'Pay internet bill', rewardValue: 100 }]);
  });

  it('should not save a blank title, and say why', async () => {
    const [title] = inputs();
    await type(title, '   ');

    pressEnter(title);

    expect(saved).toEqual([]);
    expect(button('Save task').disabled).toBe(true);
    expect(errors()).toEqual(['Title is required']);
  });

  it('should accept a title at the limit, and none over it', async () => {
    const [title] = inputs();
    expect(title.maxLength).toBe(TITLE_MAX_LENGTH);

    await type(title, 'a'.repeat(TITLE_MAX_LENGTH + 1));
    pressEnter(title);
    expect(saved).toEqual([]);

    await type(title, 'a'.repeat(TITLE_MAX_LENGTH));
    pressEnter(title);
    expect(saved).toEqual([{ title: 'a'.repeat(TITLE_MAX_LENGTH), rewardValue: 100 }]);
  });

  it.each([
    ['', 'Reward is required'],
    ['0', 'Reward must be at least 1 ₴'],
    ['-10', 'Reward must be at least 1 ₴'],
    ['12.5', 'Reward must be a whole number of hryvnias'],
    [String(MAX_MONEY_AMOUNT + 1), 'Reward is too large'],
  ])('should not save a reward of "%s", and say why', async (value, message) => {
    const [title, reward] = inputs();
    await type(title, 'Pay internet bill');
    await type(reward, value);

    pressEnter(reward);

    expect(saved).toEqual([]);
    expect(button('Save task').disabled).toBe(true);
    expect(errors()).toEqual([message]);
  });

  it('should tell the parent when the user cancels', () => {
    let cancelled = 0;
    fixture.componentInstance.cancelForm.subscribe(() => cancelled++);

    button('Cancel').click();

    expect(cancelled).toBe(1);
  });

  it('should not save again while the parent is saving', async () => {
    const [title] = inputs();
    await type(title, 'Pay internet bill');
    fixture.componentRef.setInput('saving', true);
    await fixture.whenStable();

    pressEnter(title);

    expect(saved).toEqual([]);
    expect(button('Save task').disabled).toBe(true);
  });

  describe('editing a task', () => {
    const existingTask: DisciplineItem = {
      id: 'task-1',
      title: 'Pay internet bill',
      type: DisciplineItemType.ONEOFF,
      rewardValue: 150,
      isCompleted: false,
      lastCompletedAt: null,
      createdAt: 1000,
    };

    it('should start from the task', async () => {
      await open(existingTask);

      expect(element().querySelector('mat-card-title')?.textContent.trim()).toBe('Edit one-off task');
      expect(inputs().map((input) => input.value)).toEqual(['Pay internet bill', '150']);
    });

    it('should keep what the user typed when the list re-emits the task', async () => {
      await open(existingTask);
      const [title, reward] = inputs();
      await type(title, '  File quarterly taxes  ');
      await type(reward, '200');

      fixture.componentRef.setInput('task', { ...existingTask, rewardValue: 999 });
      await fixture.whenStable();
      button('Save task').click();

      expect(saved).toEqual([{ title: 'File quarterly taxes', rewardValue: 200 }]);
    });

    it('should show at once that a stored reward is invalid, and block saving', async () => {
      await open({ ...existingTask, rewardValue: -50 });

      expect(errors()).toEqual(['Reward must be at least 1 ₴']);
      expect(button('Save task').disabled).toBe(true);
    });

    it('should offer to delete the task, and leave the asking to the parent', async () => {
      await open(existingTask);
      let deleted = 0;
      fixture.componentInstance.delete.subscribe(() => deleted++);

      button('Delete task').click();

      expect(deleted).toBe(1);
    });
  });
});
