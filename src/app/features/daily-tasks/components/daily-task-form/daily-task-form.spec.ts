import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { By } from '@angular/platform-browser';
import { DailyTaskForm } from './daily-task-form';
import type { DailyTaskDraft } from '../../models/daily-task-draft.model';
import type { DailyTask } from '../../../../core/models/daily-task.model';
import { DIFFICULTY_NAME_MAX_LENGTH, TITLE_MAX_LENGTH } from '../../../../shared/constants/text-length.const';

describe('DailyTaskForm', () => {
  let fixture: ComponentFixture<DailyTaskForm>;
  let saved: DailyTaskDraft[];

  const element = () => fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    Array.from(element().querySelectorAll<HTMLButtonElement>('button')).find((candidate) =>
      candidate.textContent.includes(label),
    )!;
  const removeButtons = () =>
    Array.from(element().querySelectorAll<HTMLButtonElement>('button[aria-label="Remove difficulty"]'));
  const names = () =>
    Array.from(element().querySelectorAll<HTMLInputElement>('.diff-name input'), (input) => input.value);
  const errors = () => Array.from(element().querySelectorAll('mat-error'), (error) => error.textContent.trim());
  // Enter in the title submits too, and unlike the button it is not disabled while the form is invalid.
  const pressEnter = () => {
    inputs()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  };
  const open = async (task?: DailyTask) => {
    fixture = TestBed.createComponent(DailyTaskForm);
    saved = [];
    fixture.componentInstance.save.subscribe((draft) => saved.push(draft));
    if (task) fixture.componentRef.setInput('task', task);
    fixture.detectChanges();
    await fixture.whenStable();
  };

  const inputs = (): HTMLInputElement[] =>
    fixture.debugElement.queryAll(By.css('input')).map((el) => el.nativeElement as HTMLInputElement);

  const type = async (input: HTMLInputElement, value: string): Promise<void> => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DailyTaskForm],
    }).compileComponents();

    await open();
  });

  it('should start a new task with three difficulties', () => {
    expect(element().querySelector('mat-card-title')?.textContent.trim()).toBe('New daily task');
    expect(inputs().map((input) => input.value)).toEqual(['', 'Easy', '100', 'Medium', '200', 'Hard', '300']);
  });

  it('should add a difficulty', async () => {
    button('Add difficulty').click();
    await fixture.whenStable();

    expect(names()).toEqual(['Easy', 'Medium', 'Hard', 'New difficulty']);
  });

  it('should remove the chosen difficulty, but never the last one', async () => {
    removeButtons()[1].click();
    await fixture.whenStable();
    expect(names()).toEqual(['Easy', 'Hard']);

    removeButtons()[0].click();
    await fixture.whenStable();
    expect(names()).toEqual(['Hard']);
    expect(removeButtons()[0].disabled).toBe(true);
  });

  it('should save what was typed, trimmed, and keep the fields until the parent closes the form', async () => {
    const [title, firstName, firstReward] = inputs();
    await type(title, '  Read 30 mins  ');
    await type(firstName, ' Light ');
    await type(firstReward, '125');

    button('Save task').click();

    expect(saved).toEqual([
      {
        title: 'Read 30 mins',
        difficulties: [
          { id: 'easy', name: 'Light', baseReward: 125 },
          { id: 'medium', name: 'Medium', baseReward: 200 },
          { id: 'hard', name: 'Hard', baseReward: 300 },
        ],
      },
    ]);
    expect(title.value).toBe('  Read 30 mins  ');
  });

  it('should save on Enter in the title', async () => {
    await type(inputs()[0], 'Evening Reading');

    pressEnter();

    expect(saved.map((draft) => draft.title)).toEqual(['Evening Reading']);
  });

  it('should fall back to the default name for a blank difficulty name', async () => {
    const [title, firstName] = inputs();
    await type(title, 'Read');
    await type(firstName, '   ');

    button('Save task').click();

    expect(saved[0].difficulties[0].name).toBe('New difficulty');
  });

  it.each([
    ['', 'Reward is required'],
    ['0', 'Reward must be at least 1 ₴'],
    ['-50', 'Reward must be at least 1 ₴'],
    ['12.5', 'Reward must be a whole number'],
  ])('should not save a difficulty reward of "%s", and say why', async (reward, message) => {
    const [title, , firstReward] = inputs();
    await type(title, 'Read');
    await type(firstReward, reward);
    firstReward.dispatchEvent(new Event('blur'));
    await fixture.whenStable();

    pressEnter();

    expect(saved).toEqual([]);
    expect(button('Save task').disabled).toBe(true);
    expect(errors()).toEqual([expect.stringContaining(message)]);
  });

  it.each([
    ['a blank title', '   ', 'Easy'],
    ['a title over the limit', 'a'.repeat(TITLE_MAX_LENGTH + 1), 'Easy'],
    ['a difficulty name over the limit', 'Read', 'a'.repeat(DIFFICULTY_NAME_MAX_LENGTH + 1)],
  ])('should not save %s', async (_case, titleText, nameText) => {
    const [title, firstName] = inputs();
    await type(title, titleText);
    await type(firstName, nameText);

    pressEnter();

    expect(saved).toEqual([]);
    expect(button('Save task').disabled).toBe(true);
  });

  it('should cap the title and every difficulty name so a long paste is cut off', async () => {
    button('Add difficulty').click();
    await fixture.whenStable();

    const textInputs = inputs().filter((input) => input.type === 'text');
    const [title, ...difficultyNames] = textInputs;

    expect(title.maxLength).toBe(TITLE_MAX_LENGTH);
    expect(difficultyNames).toHaveLength(4);
    for (const name of difficultyNames) {
      expect(name.maxLength).toBe(DIFFICULTY_NAME_MAX_LENGTH);
    }
  });

  it('should accept a title and a difficulty name exactly at the limit', async () => {
    const [title, firstName] = inputs();
    await type(title, 'a'.repeat(TITLE_MAX_LENGTH));
    await type(firstName, 'b'.repeat(DIFFICULTY_NAME_MAX_LENGTH));

    button('Save task').click();

    expect(saved).toHaveLength(1);
    expect(saved[0].title).toHaveLength(TITLE_MAX_LENGTH);
    expect(saved[0].difficulties[0].name).toHaveLength(DIFFICULTY_NAME_MAX_LENGTH);
  });

  it('should tell the parent when the user cancels', () => {
    let cancelled = 0;
    fixture.componentInstance.cancelForm.subscribe(() => cancelled++);

    button('Cancel').click();

    expect(cancelled).toBe(1);
  });

  it('should not save again while the parent is saving', async () => {
    await type(inputs()[0], 'Read');
    fixture.componentRef.setInput('saving', true);
    await fixture.whenStable();

    pressEnter();

    expect(saved).toEqual([]);
    expect(button('Save task').disabled).toBe(true);
  });

  describe('editing a task', () => {
    const task: DailyTask = {
      id: 'task-1',
      title: 'Morning run',
      createdAt: 0,
      sortOrder: 0,
      difficulties: [
        { id: 'short', name: 'Short', baseReward: 125 },
        { id: 'long', name: 'Long', baseReward: 300 },
      ],
      streak: 4,
      lastCompletedAt: 0,
    };

    it('should pre-fill the title, the names and the rewards', async () => {
      await open(task);

      const [title, firstName, firstReward, secondName, secondReward] = inputs();
      expect(title.value).toBe('Morning run');
      expect([firstName.value, firstReward.value, secondName.value, secondReward.value]).toEqual([
        'Short',
        '125',
        'Long',
        '300',
      ]);
      const heading = fixture.debugElement.query(By.css('mat-card-title')).nativeElement as HTMLElement;
      expect(heading.textContent.trim()).toBe('Edit daily task');
    });

    it('should emit the edited task with its difficulty ids kept', async () => {
      await open(task);
      const [title, , firstReward] = inputs();
      await type(title, '  Evening run ');
      await type(firstReward, '15');
      button('Add difficulty').click();
      await fixture.whenStable();

      button('Save task').click();

      expect(saved).toEqual([
        {
          title: 'Evening run',
          difficulties: [
            { id: 'short', name: 'Short', baseReward: 15 },
            { id: 'long', name: 'Long', baseReward: 300 },
            { id: expect.any(String) as string, name: 'New difficulty', baseReward: 100 },
          ],
        },
      ]);
    });

    it('should keep what the user typed when the list re-emits the task', async () => {
      await open(task);
      await type(inputs()[0], 'Evening run');

      fixture.componentRef.setInput('task', { ...task, streak: 5 });
      fixture.detectChanges();

      expect(inputs()[0].value).toBe('Evening run');
    });

    it('should show a reward that was saved invalid and block saving until it is fixed', async () => {
      await open({
        ...task,
        difficulties: [
          { id: 'short', name: 'Short', baseReward: -500 },
          { id: 'long', name: 'Long', baseReward: NaN },
        ],
      });

      expect(errors()).toEqual(['Reward must be at least 1 ₴', 'Reward is required']);
      expect(button('Save task').disabled).toBe(true);

      const [, , firstReward, , secondReward] = inputs();
      await type(firstReward, '10');
      await type(secondReward, '20');
      expect(button('Save task').disabled).toBe(false);
    });

    it('should offer to delete the task, and leave the asking to the parent', async () => {
      await open(task);
      let deleted = 0;
      fixture.componentInstance.delete.subscribe(() => deleted++);

      button('Delete task').click();

      expect(deleted).toBe(1);
    });
  });

  it('should not offer to delete a task that is still being created', () => {
    expect(button('Delete task')).toBeUndefined();
  });
});
