import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { GoalItem } from './goal-item';
import type { Goal } from '../../../../core/models/goal.model';
import { GOAL_STATUS } from '../../../../core/models/goal.model';

describe('GoalItem', () => {
  let fixture: ComponentFixture<GoalItem>;

  const activeGoal: Goal = {
    id: 'g-1',
    title: 'do 50 push-ups on fists',
    rewardValue: 2000,
    status: GOAL_STATUS.ACTIVE,
    completedAt: null,
    createdAt: 1000,
  };
  const completedGoal: Goal = { ...activeGoal, status: GOAL_STATUS.COMPLETED, completedAt: 2000 };

  const element = () => fixture.nativeElement as HTMLElement;
  const buttons = () => Array.from(element().querySelectorAll('button'));
  const button = (name: string) =>
    buttons().find(
      (candidate) => candidate.getAttribute('aria-label') === name || candidate.textContent.includes(name),
    )!;
  const show = async (goal: Goal) => {
    fixture.componentRef.setInput('goal', goal);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GoalItem],
    }).compileComponents();

    fixture = TestBed.createComponent(GoalItem);
  });

  it('should show the title and the reward of a goal', async () => {
    await show(activeGoal);

    expect(element().querySelector('mat-card-title')?.textContent.trim()).toBe('do 50 push-ups on fists');
    expect(element().querySelector('mat-card-subtitle')?.textContent).toMatch(/Reward\s*\+2\s000\s*₴/);
  });

  it.each([
    ['Edit', 'edit', activeGoal],
    ['Delete', 'delete', 'g-1'],
    ['Complete', 'complete', 'g-1'],
  ] as const)('should offer %s for an active goal', async (name, output, payload) => {
    const emitted: unknown[] = [];
    fixture.componentInstance[output].subscribe((value: unknown) => emitted.push(value));
    await show(activeGoal);

    button(name).click();

    expect(emitted).toEqual([payload]);
  });

  it('should offer only to undo a completed goal, and mark it as completed', async () => {
    const undone: string[] = [];
    fixture.componentInstance.undo.subscribe((id) => undone.push(id));
    await show(completedGoal);

    expect(buttons()).toHaveLength(1);
    expect(element().querySelector('mat-card')?.classList.contains('completed')).toBe(true);
    expect(element().querySelector('[aria-label="Completed"]')).not.toBeNull();
    button('Undo').click();

    expect(undone).toEqual(['g-1']);
  });

  it('should not mark an active goal as completed', async () => {
    await show(activeGoal);

    expect(element().querySelector('mat-card')?.classList.contains('completed')).toBe(false);
    expect(element().querySelector('[aria-label="Completed"]')).toBeNull();
  });
});
