import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { By } from '@angular/platform-browser';
import { GoalList } from './goal-list';
import type { Goal } from '../../../../core/models/goal.model';
import { GOAL_STATUS } from '../../../../core/models/goal.model';
import { GoalItem } from '../goal-item/goal-item';

describe('GoalList', () => {
  let fixture: ComponentFixture<GoalList>;

  const activeGoal: Goal = {
    id: 'g-1',
    title: 'do 50 push-ups on fists',
    rewardValue: 2000,
    status: GOAL_STATUS.ACTIVE,
    completedAt: null,
    createdAt: 1000,
  };
  const completedOn = (title: string, ...day: [number, number, number]): Goal => ({
    ...activeGoal,
    id: title,
    title,
    status: GOAL_STATUS.COMPLETED,
    completedAt: new Date(...day).getTime(),
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const titles = (section: Element) =>
    Array.from(section.querySelectorAll('mat-card-title'), (title) => title.textContent.trim());
  const show = async (goals: { activeGoals?: Goal[]; completedGoals?: Goal[] }) => {
    for (const [name, value] of Object.entries(goals)) {
      fixture.componentRef.setInput(name, value);
    }
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GoalList],
    }).compileComponents();

    fixture = TestBed.createComponent(GoalList);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should show nothing before the goals are read', async () => {
    await show({});

    expect(element().querySelector('section, app-empty-state')).toBeNull();
  });

  it('should list the active goals, without a completed section while there is none', async () => {
    await show({ activeGoals: [activeGoal, { ...activeGoal, id: 'g-2', title: 'run 10 km' }], completedGoals: [] });

    expect(titles(element().querySelector('.active-section')!)).toEqual(['do 50 push-ups on fists', 'run 10 km']);
    expect(element().querySelector('.completed-section')).toBeNull();
  });

  it('should say when there are no active goals', async () => {
    await show({ activeGoals: [] });

    expect(element().querySelector('app-empty-state')?.textContent).toContain('No active goals right now');
  });

  it('should group the completed goals by month, keeping their order', async () => {
    await show({
      activeGoals: [],
      completedGoals: [
        completedOn('swim', 2026, 7, 25),
        completedOn('squats', 2026, 7, 1),
        completedOn('read', 2026, 6, 31),
        completedOn('run', 2025, 7, 25),
      ],
    });

    const months = Array.from(element().querySelectorAll('.month-group'), (month) => ({
      month: month.querySelector('h3')?.textContent,
      goals: titles(month),
    }));
    expect(months).toEqual([
      { month: 'August 2026', goals: ['swim', 'squats'] },
      { month: 'July 2026', goals: ['read'] },
      { month: 'August 2025', goals: ['run'] },
    ]);
  });

  it('should name the months in English whatever the language of the browser', async () => {
    // Node cannot change its own language, so this formats dates the way a Ukrainian browser does: in
    // Ukrainian, unless the caller asks for a locale the browser knows. 'default' is not one.
    const formatInUkrainianBrowser = function (
      this: Date,
      locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions,
    ): string {
      const known = Intl.DateTimeFormat.supportedLocalesOf(locales);
      return new Intl.DateTimeFormat(known.length > 0 ? known : 'uk-UA', options).format(this);
    };
    vi.spyOn(Date.prototype, 'toLocaleString').mockImplementation(formatInUkrainianBrowser);
    vi.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(formatInUkrainianBrowser);

    await show({ completedGoals: [completedOn('swim', 2026, 7, 25)] });

    expect(element().querySelector('.month-group h3')?.textContent).toBe('August 2026');
  });

  it.each([
    ['complete', 'g-1'],
    ['edit', activeGoal],
    ['delete', 'g-1'],
  ] as const)('should pass on %s from an active goal', async (output, payload) => {
    const emitted: unknown[] = [];
    fixture.componentInstance[output].subscribe((value: unknown) => emitted.push(value));
    await show({ activeGoals: [activeGoal] });

    fixture.debugElement.query(By.directive(GoalItem)).triggerEventHandler(output, payload);

    expect(emitted).toEqual([payload]);
  });

  it('should pass on undo from a completed goal', async () => {
    const undone: string[] = [];
    fixture.componentInstance.undo.subscribe((id) => undone.push(id));
    await show({ completedGoals: [completedOn('swim', 2026, 7, 25)] });

    fixture.debugElement.query(By.directive(GoalItem)).triggerEventHandler('undo', 'swim');

    expect(undone).toEqual(['swim']);
  });
});
