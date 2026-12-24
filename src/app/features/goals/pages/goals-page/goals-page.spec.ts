import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { EMPTY, Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoalsPage } from './goals-page';
import { GoalService } from '../../services/goal.service';
import { GoalFormDialog } from '../../components/goal-form-dialog/goal-form-dialog';
import type { GoalFormResult } from '../../models/goal-form-result.model';
import { CelebrationService } from '../../../../shared/services/celebration.service';
import { ConfirmService } from '../../../../shared/services/confirm.service';
import { SnackBarService } from '../../../../shared/services/snack-bar.service';
import type { DbService } from '../../../../database/db.service';
import { openEmptyDb } from '../../../../shared/testing/empty-db';
import type { Goal } from '../../../../core/models/goal.model';
import { GOAL_STATUS } from '../../../../core/models/goal.model';
import { CURRENT_USER_ID } from '../../../../core/models/user.model';

describe('GoalsPage', () => {
  let fixture: ComponentFixture<GoalsPage>;
  let db: DbService;
  let dialog: { open: ReturnType<typeof vi.fn> };
  let snackBar: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let celebration: { show: ReturnType<typeof vi.fn> };
  let confirm: { ask: ReturnType<typeof vi.fn> };

  const goal: Goal = {
    id: 'g-1',
    title: 'do 50 push-ups on fists',
    rewardValue: 2000,
    status: GOAL_STATUS.ACTIVE,
    completedAt: null,
    createdAt: 1000,
  };
  const completedGoal: Goal = { ...goal, status: GOAL_STATUS.COMPLETED, completedAt: 2000 };

  const element = () => fixture.nativeElement as HTMLElement;
  const button = (name: string) =>
    Array.from(element().querySelectorAll<HTMLButtonElement>('button')).find(
      (candidate) => candidate.getAttribute('aria-label') === name || candidate.textContent.includes(name),
    );
  const emptyState = () => element().querySelector('app-empty-state');
  const balance = async () => (await db.users.get(CURRENT_USER_ID))?.balance;

  // Opens the page on the stored goals and clicks the named button once it is there.
  const click = async (name: string) => {
    fixture = TestBed.createComponent(GoalsPage);
    await vi.waitFor(() => {
      expect(button(name)).toBeDefined();
    });
    button(name)!.click();
  };
  const toast = (message: string) =>
    vi.waitFor(() => {
      expect(snackBar.show).toHaveBeenCalledWith(message);
    });
  const reported = (error: Error) =>
    vi.waitFor(() => {
      expect(snackBar.error).toHaveBeenCalledWith(error);
    });
  const submitForm = (result: GoalFormResult | undefined) => {
    dialog.open.mockReturnValue({ afterClosed: () => of(result) });
  };

  beforeEach(async () => {
    dialog = { open: vi.fn().mockReturnValue({ afterClosed: () => of(undefined) }) };
    snackBar = { show: vi.fn(), error: vi.fn() };
    celebration = { show: vi.fn().mockReturnValue(of('dismissed')) };
    confirm = { ask: vi.fn().mockReturnValue(of(true)) };

    await TestBed.configureTestingModule({
      imports: [GoalsPage],
      providers: [
        { provide: SnackBarService, useValue: snackBar },
        { provide: CelebrationService, useValue: celebration },
        { provide: ConfirmService, useValue: confirm },
      ],
    })
      // The page imports MatDialogModule, which provides its own MatDialog.
      .overrideProvider(MatDialog, { useValue: dialog })
      .compileComponents();
    db = await openEmptyDb();
    await db.users.add({ id: CURRENT_USER_ID, name: 'Current', balance: 100, createdAt: 0, updatedAt: 0 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should have one page header, named Goals', () => {
    fixture = TestBed.createComponent(GoalsPage);
    fixture.detectChanges();

    const headers = element().querySelectorAll('app-page-header h1');
    expect(Array.from(headers, (header) => header.textContent.trim())).toEqual(['Goals']);
  });

  it('should show the empty state only once the goals are read', async () => {
    const activeGoals = new Subject<Goal[]>();
    vi.spyOn(TestBed.inject(GoalService), 'getActiveGoals').mockReturnValue(activeGoals);
    fixture = TestBed.createComponent(GoalsPage);
    await fixture.whenStable();
    expect(emptyState()).toBeNull();

    activeGoals.next([]);
    await fixture.whenStable();

    expect(emptyState()).not.toBeNull();
  });

  it.each([
    ['getActiveGoals', 'Failed to load goals'],
    ['getCompletedGoals', 'Failed to load completed goals'],
  ] as const)('should report a failure of %s instead of an empty list', async (query, fallback) => {
    const failure = new Error('Database connection lost');
    vi.spyOn(TestBed.inject(GoalService), 'getActiveGoals').mockReturnValue(EMPTY);
    vi.spyOn(TestBed.inject(GoalService), query).mockReturnValue(throwError(() => failure));

    fixture = TestBed.createComponent(GoalsPage);
    await fixture.whenStable();

    expect(snackBar.error).toHaveBeenCalledWith(failure, fallback);
    expect(emptyState()).toBeNull();
  });

  describe('completing a goal', () => {
    beforeEach(async () => {
      await db.goals.add(goal);
    });

    it('should pay the reward and celebrate the goal with it', async () => {
      await click('Complete');

      await vi.waitFor(() => {
        expect(celebration.show).toHaveBeenCalledWith(
          expect.objectContaining({ subtitle: goal.title, amount: 2000, canUndo: true }),
        );
      });
      expect(await db.goals.get('g-1')).toMatchObject({ status: GOAL_STATUS.COMPLETED });
      expect(await balance()).toBe(2100);
    });

    it('should take the completion back when the celebration is closed with undo', async () => {
      celebration.show.mockReturnValue(of('undo'));

      await click('Complete');

      await toast('Completion undone');
      expect(await db.goals.get('g-1')).toEqual(goal);
      expect(await balance()).toBe(100);
    });

    it('should not celebrate a goal that is no longer active', async () => {
      const completeGoal = vi.spyOn(TestBed.inject(GoalService), 'completeGoal').mockResolvedValue(false);

      await click('Complete');
      await completeGoal.mock.results[0].value;
      await fixture.whenStable();

      expect(completeGoal).toHaveBeenCalledWith('g-1');
      expect(celebration.show).not.toHaveBeenCalled();
    });

    it('should report a failure and not celebrate', async () => {
      const failure = new Error('Complete failed');
      vi.spyOn(TestBed.inject(GoalService), 'completeGoal').mockRejectedValue(failure);

      await click('Complete');

      await reported(failure);
      expect(celebration.show).not.toHaveBeenCalled();
    });
  });

  describe('undoing a completed goal', () => {
    beforeEach(async () => {
      await db.goals.add(completedGoal);
    });

    it('should make the goal active again and take its reward back', async () => {
      await db.users.update(CURRENT_USER_ID, { balance: 2100 });

      await click('Undo');

      await toast('Completion undone');
      expect(await db.goals.get('g-1')).toEqual(goal);
      expect(await balance()).toBe(100);
    });

    it('should report no undo when the goal is no longer completed', async () => {
      const undoCompleteGoal = vi.spyOn(TestBed.inject(GoalService), 'undoCompleteGoal').mockResolvedValue(false);

      await click('Undo');
      await undoCompleteGoal.mock.results[0].value;
      await fixture.whenStable();

      expect(undoCompleteGoal).toHaveBeenCalledWith('g-1');
      expect(snackBar.show).not.toHaveBeenCalled();
    });

    it('should say why when an active goal already has the title', async () => {
      await db.goals.add({ ...goal, id: 'g-2' });

      await click('Undo');

      await reported(new Error('Cannot undo: an active goal already has this title.'));
      expect(await db.goals.get('g-1')).toEqual(completedGoal);
    });
  });

  describe('deleting a goal', () => {
    beforeEach(async () => {
      await db.goals.add(goal);
    });

    it('should ask first, naming the goal, as a destructive action', async () => {
      confirm.ask.mockReturnValue(EMPTY);

      await click('Delete');

      expect(confirm.ask).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('"do 50 push-ups on fists"') as unknown,
          isDestructive: true,
        }),
      );
      expect(await db.goals.get('g-1')).toEqual(goal);
    });

    it('should delete the goal once confirmed', async () => {
      await click('Delete');

      await toast('Goal deleted');
      expect(await db.goals.count()).toBe(0);
    });

    it('should report a failure and not say the goal was deleted', async () => {
      const failure = new Error('Delete failed');
      vi.spyOn(TestBed.inject(GoalService), 'deleteGoal').mockRejectedValue(failure);

      await click('Delete');

      await reported(failure);
      expect(snackBar.show).not.toHaveBeenCalled();
    });
  });

  describe('adding a goal', () => {
    it('should save what the form was submitted with', async () => {
      submitForm({ title: 'Read 12 books', rewardValue: 3000 });

      await click('Add goal');

      await toast('Goal added');
      expect(dialog.open).toHaveBeenCalledWith(GoalFormDialog, expect.objectContaining({ data: {} }));
      expect(await db.goals.toArray()).toEqual([
        expect.objectContaining({ title: 'Read 12 books', rewardValue: 3000, status: GOAL_STATUS.ACTIVE }),
      ]);
    });

    it('should save nothing when the form is cancelled', async () => {
      const addGoal = vi.spyOn(TestBed.inject(GoalService), 'addGoal');
      submitForm(undefined);

      await click('Add goal');

      expect(dialog.open).toHaveBeenCalled();
      expect(addGoal).not.toHaveBeenCalled();
      expect(snackBar.show).not.toHaveBeenCalled();
      expect(snackBar.error).not.toHaveBeenCalled();
    });

    it('should say why when an active goal already has the title', async () => {
      await db.goals.add(goal);
      submitForm({ title: goal.title, rewardValue: 3000 });

      await click('Add goal');

      await reported(new Error('A goal with this title already exists.'));
      expect(await db.goals.toArray()).toEqual([goal]);
    });
  });

  describe('editing a goal', () => {
    beforeEach(async () => {
      await db.goals.add(goal);
    });

    it('should open the form on the goal and save what it was submitted with', async () => {
      submitForm({ title: 'do 60 push-ups', rewardValue: 3000 });

      await click('Edit');

      await toast('Goal updated');
      expect(dialog.open).toHaveBeenCalledWith(GoalFormDialog, expect.objectContaining({ data: { goal } }));
      expect(await db.goals.toArray()).toEqual([{ ...goal, title: 'do 60 push-ups', rewardValue: 3000 }]);
    });

    it('should change nothing when the form is cancelled', async () => {
      const updateGoal = vi.spyOn(TestBed.inject(GoalService), 'updateGoal');
      submitForm(undefined);

      await click('Edit');

      expect(dialog.open).toHaveBeenCalled();
      expect(updateGoal).not.toHaveBeenCalled();
      expect(snackBar.show).not.toHaveBeenCalled();
      expect(snackBar.error).not.toHaveBeenCalled();
    });

    it('should say why when another active goal already has the title', async () => {
      await db.goals.add({ ...goal, id: 'g-2', title: 'Read 12 books', createdAt: 500 });
      submitForm({ title: 'Read 12 books', rewardValue: 3000 });

      await click('Edit');

      await reported(new Error('A goal with this title already exists.'));
      expect(await db.goals.get('g-1')).toEqual(goal);
    });
  });
});
