import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { GoalFormDialog } from './goal-form-dialog';
import type { GoalFormDialogData } from '../../models/goal-form-dialog-data.model';
import type { Goal } from '../../../../core/models/goal.model';
import { GOAL_STATUS } from '../../../../core/models/goal.model';
import { TITLE_MAX_LENGTH } from '../../../../shared/constants/text-length.const';
import { MAX_MONEY_AMOUNT } from '../../../../shared/validators/money-amount';

describe('GoalFormDialog', () => {
  let fixture: ComponentFixture<GoalFormDialog>;
  let dialogRefMock: { close: ReturnType<typeof vi.fn> };

  const setup = async (data: GoalFormDialogData = {}) => {
    dialogRefMock = { close: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [GoalFormDialog],
      providers: [
        { provide: MatDialogRef, useValue: dialogRefMock },
        { provide: MAT_DIALOG_DATA, useValue: data },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(GoalFormDialog);
    fixture.detectChanges();
  };

  const element = () => fixture.nativeElement as HTMLElement;
  const inputs = () => Array.from(element().querySelectorAll('input'));
  const button = (label: string) =>
    Array.from(element().querySelectorAll('button')).find((candidate) => candidate.textContent.trim() === label)!;
  const errors = () => Array.from(element().querySelectorAll('mat-error'), (error) => error.textContent.trim());
  const enter = async (title: string, reward: string) => {
    const values = [title, reward];
    inputs().forEach((input, index) => {
      input.value = values[index];
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('blur'));
    });
    await fixture.whenStable();
  };
  // On Enter in a field the browser clicks the submit button of the form, and without one does nothing.
  const pressEnter = () => {
    element().querySelector<HTMLButtonElement>('form button[type="submit"]')!.click();
  };

  it('should start a new goal empty and not ready to be saved', async () => {
    await setup();

    expect(element().querySelector('h2')?.textContent).toContain('New goal');
    expect(inputs().map((input) => input.value)).toEqual(['', '']);
    expect(button('Save').disabled).toBe(true);
  });

  it('should start from the goal being edited', async () => {
    const goal: Goal = {
      id: 'g-1',
      title: 'Run a Marathon',
      rewardValue: 5000,
      status: GOAL_STATUS.ACTIVE,
      completedAt: null,
      createdAt: 0,
    };

    await setup({ goal });

    expect(element().querySelector('h2')?.textContent).toContain('Edit goal');
    expect(inputs().map((input) => input.value)).toEqual(['Run a Marathon', '5000']);
    expect(button('Save').disabled).toBe(false);
  });

  it.each([
    [
      'Save',
      () => {
        button('Save').click();
      },
    ],
    ['Enter', pressEnter],
  ])('should close with the entered goal on %s', async (_action, submit) => {
    await setup();
    await enter('Run a Marathon', '5000');

    submit();

    expect(dialogRefMock.close).toHaveBeenCalledWith({ title: 'Run a Marathon', rewardValue: 5000 });
  });

  it.each([
    ['a title of 3 characters and a reward of 1 ₴', 'Run', 1],
    ['a title and a reward at their limits', 'a'.repeat(TITLE_MAX_LENGTH), MAX_MONEY_AMOUNT],
  ])('should accept %s', async (_case, title, rewardValue) => {
    await setup();
    await enter(title, String(rewardValue));

    button('Save').click();

    expect(dialogRefMock.close).toHaveBeenCalledWith({ title, rewardValue });
  });

  it('should ask for a title when it is blank', async () => {
    await setup();
    await enter('     ', '100');

    pressEnter();

    expect(errors()).toContain('Title is required');
    expect(dialogRefMock.close).not.toHaveBeenCalled();
  });

  it.each([
    ['a title of 2 characters', 'ab', '100', ['Title must be at least 3 characters']],
    ['spaces counted into a short title', '  ab  ', '100', ['Title must be at least 3 characters']],
    [
      'a title over the limit',
      'a'.repeat(TITLE_MAX_LENGTH + 1),
      '100',
      [`Title cannot exceed ${TITLE_MAX_LENGTH} characters`],
    ],
    ['no reward', 'Run a Marathon', '', ['Reward is required']],
    ['a reward of zero', 'Run a Marathon', '0', ['Reward must be at least 1 ₴']],
    ['a fraction of a hryvnia', 'Run a Marathon', '10.5', ['Reward must be a whole number of hryvnias']],
    ['a reward over the limit', 'Run a Marathon', String(MAX_MONEY_AMOUNT + 1), ['Reward is too large']],
  ])('should not accept %s, and say why', async (_case, title, reward, messages) => {
    await setup();
    await enter(title, reward);

    pressEnter();

    expect(errors()).toEqual(messages);
    expect(button('Save').disabled).toBe(true);
    expect(dialogRefMock.close).not.toHaveBeenCalled();
  });
});
