import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { Observable } from 'rxjs';
import { signal } from '@angular/core';
import { EMPTY, Subject, of, throwError } from 'rxjs';
import { MatSnackBar } from '@angular/material/snack-bar';
import { fakeSnackBarRef } from '../../../../shared/testing/snack-bar-ref.fake';
import { ClockService } from '../../../../core/services/clock.service';
import { DailyTaskList } from './daily-task-list';
import { DailyTasksService } from '../../services/daily-tasks.service';
import type { DailyTask } from '../../../../core/models/daily-task.model';
import type { DailyTaskDifficulty } from '../../../../core/models/daily-task-difficulty.model';
import { EmptyState } from '../../../../shared/components/empty-state/empty-state';
import { DailyTaskItem } from '../daily-task-item/daily-task-item';
import { DailyTaskReorderList } from '../daily-task-reorder-list/daily-task-reorder-list';
import type { DailyTaskCompletion } from '../../../../core/models/daily-task-completion.model';
import { ConfirmService } from '../../../../shared/services/confirm.service';

describe('DailyTaskList', () => {
  const easy: DailyTaskDifficulty = { id: 'easy', name: 'Easy', baseReward: 100 };
  let fixture: ComponentFixture<DailyTaskList>;
  let dailyTasksServiceMock: {
    tasks$: Observable<DailyTask[]>;
    completionsOn: ReturnType<typeof vi.fn>;
    reorder: ReturnType<typeof vi.fn>;
    createTask: ReturnType<typeof vi.fn>;
    completeTask: ReturnType<typeof vi.fn>;
    updateTask: ReturnType<typeof vi.fn>;
    deleteTask: ReturnType<typeof vi.fn>;
    resetBrokenStreaks: ReturnType<typeof vi.fn>;
    rewardsFor: ReturnType<typeof vi.fn>;
  };
  let snackBarMock: { open: ReturnType<typeof vi.fn> };
  let confirmMock: { ask: ReturnType<typeof vi.fn> };
  const today = signal('2026-09-30');

  const element = () => fixture.nativeElement as HTMLElement;
  const form = () => element().querySelector('app-daily-task-form');
  const formTitle = () => form()?.querySelector('input')?.value;
  const button = (label: string) =>
    Array.from(element().querySelectorAll<HTMLButtonElement>('button')).find((candidate) =>
      candidate.textContent.includes(label),
    );
  const click = async (label: string) => {
    button(label)!.click();
    await fixture.whenStable();
  };
  const summary = (title: string) =>
    Array.from(element().querySelectorAll<HTMLButtonElement>('button.summary')).find(
      (candidate) => candidate.querySelector('.title')?.textContent === title,
    )!;
  const show = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };

  const mockTasks: DailyTask[] = [
    {
      id: 'task-1',
      title: 'Stretch Daily',
      difficulties: [easy],
      createdAt: 0,
      sortOrder: 0,
      streak: 2,
      lastCompletedAt: null,
    },
  ];

  beforeEach(async () => {
    dailyTasksServiceMock = {
      tasks$: of(mockTasks),
      completionsOn: vi.fn().mockReturnValue(of([])),
      reorder: vi.fn().mockResolvedValue(undefined),
      createTask: vi.fn().mockResolvedValue(undefined),
      completeTask: vi.fn().mockResolvedValue(100),
      updateTask: vi.fn().mockResolvedValue(undefined),
      deleteTask: vi.fn().mockResolvedValue(undefined),
      resetBrokenStreaks: vi.fn().mockResolvedValue(undefined),
      rewardsFor: vi.fn().mockReturnValue([{ difficulty: easy, reward: 100 }]),
    };
    snackBarMock = { open: vi.fn(fakeSnackBarRef) };
    confirmMock = { ask: vi.fn().mockReturnValue(of(true)) };
    today.set('2026-09-30');

    await TestBed.configureTestingModule({
      imports: [DailyTaskList],
      providers: [
        { provide: DailyTasksService, useValue: dailyTasksServiceMock },
        { provide: ClockService, useValue: { today } },
        { provide: MatSnackBar, useValue: snackBarMock },
        { provide: ConfirmService, useValue: confirmMock },
        provideRouter([{ path: 'tasks', component: DailyTaskList }]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DailyTaskList);
  });

  it('should reset broken streaks on start and again when the day changes', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    expect(dailyTasksServiceMock.resetBrokenStreaks).toHaveBeenCalledTimes(1);

    today.set('2026-10-01');
    fixture.detectChanges();
    await fixture.whenStable();

    expect(dailyTasksServiceMock.resetBrokenStreaks).toHaveBeenCalledTimes(2);
  });

  it('should report a failed daily task query instead of breaking the view', async () => {
    dailyTasksServiceMock.tasks$ = throwError(() => new Error('Database connection lost'));
    fixture = TestBed.createComponent(DailyTaskList);

    fixture.detectChanges();
    await fixture.whenStable();

    expect(element().querySelector('app-daily-task-item, app-empty-state')).toBeNull();
    expect(snackBarMock.open).toHaveBeenCalledWith('Database connection lost', 'Close', expect.any(Object));
  });

  it('should render daily task items from service stream', async () => {
    fixture.detectChanges();
    await fixture.whenStable();

    const items = fixture.debugElement.queryAll(By.directive(DailyTaskItem));
    expect(items.length).toBe(1);
  });

  it('should not show the empty state before the first read of the tasks arrives', async () => {
    const tasks = new Subject<DailyTask[]>();
    dailyTasksServiceMock.tasks$ = tasks;
    fixture = TestBed.createComponent(DailyTaskList);

    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.debugElement.query(By.directive(EmptyState))).toBeNull();
    expect(fixture.debugElement.query(By.css('.all-done'))).toBeNull();

    tasks.next([]);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.debugElement.query(By.directive(EmptyState))).not.toBeNull();
  });

  it('should render empty state when task stream is empty', async () => {
    dailyTasksServiceMock.tasks$ = of([]);
    fixture = TestBed.createComponent(DailyTaskList);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.debugElement.queryAll(By.directive(DailyTaskItem)).length).toBe(0);
    const emptyState = fixture.debugElement.query(By.directive(EmptyState));
    expect((emptyState.nativeElement as HTMLElement).textContent).toContain('No daily tasks yet');
  });

  it('should open the form from Add daily task, and close it on Cancel', async () => {
    await show();
    expect(form()).toBeNull();

    await click('Add daily task');
    expect(form()).not.toBeNull();
    expect(button('Add daily task')).toBeUndefined();

    await click('Cancel');
    expect(form()).toBeNull();
    expect(dailyTasksServiceMock.createTask).not.toHaveBeenCalled();
  });

  it('should create the task, then close the form and confirm', async () => {
    await show();
    await click('Add daily task');

    await saveThroughForm('Read 30 minutes');

    expect(dailyTasksServiceMock.createTask).toHaveBeenCalledWith('Read 30 minutes', [
      { id: 'easy', name: 'Easy', baseReward: 100 },
      { id: 'medium', name: 'Medium', baseReward: 200 },
      { id: 'hard', name: 'Hard', baseReward: 300 },
    ]);
    expect(form()).toBeNull();
    expect(snackBarMock.open).toHaveBeenCalledWith('Daily task added', 'Close', expect.any(Object));
  });

  it('should take no second tap on Save while the task is being saved', async () => {
    dailyTasksServiceMock.createTask.mockReturnValue(new Promise(() => undefined));
    await show();
    await click('Add daily task');

    await saveThroughForm('Read 30 minutes');

    expect(button('Save task')?.disabled).toBe(true);
  });

  it('should keep the form open with the draft and show the error when creating fails', async () => {
    dailyTasksServiceMock.createTask.mockRejectedValueOnce(new Error('Disk is full'));
    await show();
    await click('Add daily task');

    await saveThroughForm('Read 30 minutes');

    expect(snackBarMock.open).toHaveBeenCalledWith('Disk is full', 'Close', expect.any(Object));
    expect(formTitle()).toBe('Read 30 minutes');
    expect(button('Save task')?.disabled).toBe(false);
  });

  it('should open the form when reached with ?new, then drop the param from the URL', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/tasks?new=1', DailyTaskList);
    await harness.fixture.whenStable();

    expect(harness.routeNativeElement?.querySelector('app-daily-task-form')).not.toBeNull();
    expect(TestBed.inject(Router).url).toBe('/tasks');
  });

  it('should reopen the form when ?new is requested again after closing it', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/tasks?new=1', DailyTaskList);
    await harness.fixture.whenStable();
    const page = harness.routeNativeElement!;
    Array.from(page.querySelectorAll('button'))
      .find((candidate) => candidate.textContent.trim() === 'Cancel')!
      .click();
    await harness.fixture.whenStable();
    expect(page.querySelector('app-daily-task-form')).toBeNull();

    await harness.navigateByUrl('/tasks?new=1');
    await harness.fixture.whenStable();

    expect(page.querySelector('app-daily-task-form')).not.toBeNull();
  });

  it('should keep the form closed when reached without ?new', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/tasks', DailyTaskList);
    await harness.fixture.whenStable();

    expect(harness.routeNativeElement?.querySelector('app-daily-task-form')).toBeNull();
  });

  describe('editing a task', () => {
    const startEditing = async (): Promise<void> => {
      fixture.detectChanges();
      await fixture.whenStable();
      await openEdit();
    };

    it('should open the form in place of the task, pre-filled with it', async () => {
      await startEditing();

      expect(fixture.debugElement.query(By.directive(DailyTaskItem))).toBeNull();
      expect(Array.from(form()!.querySelectorAll('input'), (input) => input.value)).toEqual([
        'Stretch Daily',
        'Easy',
        '100',
      ]);
    });

    it('should save the changes, then close the form and confirm', async () => {
      await startEditing();

      await saveThroughForm('Stretch Twice');

      expect(dailyTasksServiceMock.updateTask).toHaveBeenCalledWith('task-1', 'Stretch Twice', [easy]);
      expect(form()).toBeNull();
      expect(snackBarMock.open).toHaveBeenCalledWith('Daily task updated', 'Close', expect.any(Object));
    });

    it('should keep the form open with the changes and show the error when saving fails', async () => {
      dailyTasksServiceMock.updateTask.mockRejectedValueOnce(new Error('Disk is full'));
      await startEditing();

      await saveThroughForm('Stretch Twice');

      expect(snackBarMock.open).toHaveBeenCalledWith('Disk is full', 'Close', expect.any(Object));
      expect(formTitle()).toBe('Stretch Twice');
    });

    it('should show the task again when editing is cancelled', async () => {
      await startEditing();

      await click('Cancel');

      expect(dailyTasksServiceMock.updateTask).not.toHaveBeenCalled();
      expect(form()).toBeNull();
      expect(summary('Stretch Daily')).toBeDefined();
    });
  });

  describe('deleting a task', () => {
    const clickDelete = async (): Promise<void> => {
      fixture.detectChanges();
      await fixture.whenStable();
      await openEdit();
      (fixture.debugElement.query(By.css('app-daily-task-form .delete')).nativeElement as HTMLElement).click();
      fixture.detectChanges();
      await fixture.whenStable();
    };

    it('should offer Delete only from the edit form', async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('button.summary')?.click();
      fixture.detectChanges();

      expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Delete');
    });

    it('should ask first, naming the task, as a destructive action', async () => {
      confirmMock.ask.mockReturnValue(EMPTY);

      await clickDelete();

      expect(confirmMock.ask).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('"Stretch Daily"') as unknown,
          isDestructive: true,
        }),
      );
      expect(dailyTasksServiceMock.deleteTask).not.toHaveBeenCalled();
    });

    it('should delete the task once confirmed, close the form and confirm', async () => {
      await clickDelete();

      await vi.waitFor(() => {
        expect(form()).toBeNull();
      });
      expect(dailyTasksServiceMock.deleteTask).toHaveBeenCalledWith('task-1');
      expect(snackBarMock.open).toHaveBeenCalledWith('Daily task deleted', 'Close', expect.any(Object));
    });

    it('should keep the form open when the deletion is cancelled', async () => {
      confirmMock.ask.mockReturnValue(EMPTY);

      await clickDelete();

      expect(formTitle()).toBe('Stretch Daily');
    });

    it('should show the error when deleting fails', async () => {
      dailyTasksServiceMock.deleteTask.mockRejectedValueOnce(new Error('Disk is full'));

      await clickDelete();

      await vi.waitFor(() => {
        expect(snackBarMock.open).toHaveBeenCalledWith('Disk is full', 'Close', expect.any(Object));
      });
      expect(formTitle()).toBe('Stretch Daily');
    });
  });

  describe('grouping by what is done today', () => {
    const todayAt = new Date(2026, 8, 30, 8, 0).getTime();
    const yesterdayAt = new Date(2026, 8, 29, 8, 0).getTime();
    const listed = (overrides: Partial<DailyTask>): DailyTask => ({ ...mockTasks[0], ...overrides });
    const tasks = [
      listed({ id: 'run', title: 'Run', sortOrder: 0, lastCompletedAt: todayAt }),
      listed({ id: 'read', title: 'Read', sortOrder: 1, lastCompletedAt: yesterdayAt }),
      listed({ id: 'swim', title: 'Swim', sortOrder: 2, lastCompletedAt: null }),
    ];
    const completion: DailyTaskCompletion = {
      id: 'c1',
      taskId: 'run',
      date: '2026-09-30',
      difficultyId: 'easy',
      rewardEarned: 150,
      completedAt: todayAt,
    };

    const render = async (shown: DailyTask[]): Promise<void> => {
      dailyTasksServiceMock.tasks$ = of(shown);
      fixture = TestBed.createComponent(DailyTaskList);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const items = () =>
      fixture.debugElement.queryAll(By.directive(DailyTaskItem)).map((el) => el.componentInstance as DailyTaskItem);
    const doneToggle = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.done-toggle');

    beforeEach(async () => {
      dailyTasksServiceMock.completionsOn.mockReturnValue(of([completion]));
      await render(tasks);
    });

    it('should list the pending tasks and say how many are done', () => {
      expect(items().map((item) => item.task().title)).toEqual(['Read', 'Swim']);
      expect((fixture.nativeElement as HTMLElement).querySelector('.progress')?.textContent.trim()).toBe(
        '1 of 3 done today',
      );
      expect(doneToggle()?.textContent).toContain('Done today (1)');
      expect(doneToggle()?.getAttribute('aria-expanded')).toBe('false');
    });

    it('should show the tasks done today, with what they earned, once their group is opened', () => {
      doneToggle()?.click();
      fixture.detectChanges();

      const done = items().filter((item) => item.completed());
      expect(done.map((item) => [item.task().title, item.earned()])).toEqual([['Run', 150]]);
      expect(dailyTasksServiceMock.completionsOn).toHaveBeenCalledWith('2026-09-30');
    });

    it('should open one task at a time', () => {
      const toggle = (title: string) => {
        summary(title).click();
        fixture.detectChanges();
      };
      const opened = () => ['Read', 'Swim'].filter((title) => summary(title).getAttribute('aria-expanded') === 'true');

      toggle('Read');
      toggle('Swim');
      expect(opened()).toEqual(['Swim']);

      toggle('Swim');
      expect(opened()).toEqual([]);
    });

    it('should say when everything is done for today', async () => {
      await render([tasks[0]]);

      expect((fixture.nativeElement as HTMLElement).querySelector('.all-done')?.textContent).toContain(
        'Everything is done for today',
      );
    });

    it('should offer a task done yesterday again once the next day begins', () => {
      today.set('2026-10-01');
      fixture.detectChanges();

      expect(items().map((item) => item.task().title)).toEqual(['Run', 'Read', 'Swim']);
      expect(doneToggle()).toBeNull();
    });

    it('should offer each pending task what completing it pays now', async () => {
      dailyTasksServiceMock.rewardsFor.mockImplementation((task: DailyTask) => [
        { difficulty: easy, reward: task.id === 'read' ? 130 : 100 },
      ]);
      await render(tasks);

      expect(items().map((item) => [item.task().title, item.rewards()])).toEqual([
        ['Read', [{ difficulty: easy, reward: 130 }]],
        ['Swim', [{ difficulty: easy, reward: 100 }]],
      ]);
    });

    it('should price the tasks again when the day changes', async () => {
      dailyTasksServiceMock.rewardsFor.mockReturnValue([{ difficulty: easy, reward: 130 }]);
      await render(tasks);
      dailyTasksServiceMock.rewardsFor.mockReturnValue([{ difficulty: easy, reward: 100 }]);

      today.set('2026-10-01');
      fixture.detectChanges();

      expect(items().map((item) => item.rewards()[0].reward)).toEqual([100, 100, 100]);
    });
  });

  describe('completing a task', () => {
    const complete = async () => {
      await show();
      summary('Stretch Daily').click();
      await fixture.whenStable();
      element().querySelector<HTMLButtonElement>('.pd-difficulty')!.click();
      await fixture.whenStable();
    };

    it('should complete it at the chosen difficulty, close it and say what it earned', async () => {
      await complete();

      expect(dailyTasksServiceMock.completeTask).toHaveBeenCalledWith(mockTasks[0], easy);
      expect(summary('Stretch Daily').getAttribute('aria-expanded')).toBe('false');
      expect(snackBarMock.open).toHaveBeenCalledWith('Stretch Daily done · +100 ₴', 'Close', expect.any(Object));
    });

    it('should say nothing when the task had already been done today', async () => {
      dailyTasksServiceMock.completeTask.mockResolvedValueOnce(null);

      await complete();

      expect(summary('Stretch Daily').getAttribute('aria-expanded')).toBe('false');
      expect(snackBarMock.open).not.toHaveBeenCalled();
    });

    it('should show why it failed', async () => {
      dailyTasksServiceMock.completeTask.mockRejectedValueOnce(new Error('"Easy" has no valid reward. Edit the task.'));

      await complete();

      expect(snackBarMock.open).toHaveBeenCalledWith(
        '"Easy" has no valid reward. Edit the task.',
        'Close',
        expect.any(Object),
      );
    });
  });

  describe('reordering', () => {
    const twoTasks: DailyTask[] = [
      { ...mockTasks[0], id: 'a', title: 'First', sortOrder: 0 },
      { ...mockTasks[0], id: 'b', title: 'Second', sortOrder: 1 },
    ];
    const render = async (shown: DailyTask[]): Promise<void> => {
      dailyTasksServiceMock.tasks$ = of(shown);
      fixture = TestBed.createComponent(DailyTaskList);
      fixture.detectChanges();
      await fixture.whenStable();
    };

    const reorderList = () => fixture.debugElement.query(By.directive(DailyTaskReorderList));

    it('should not offer to reorder a single task', async () => {
      await render(mockTasks);

      expect(button('Reorder')).toBeUndefined();
    });

    it('should show every task in order to rearrange, and save the new order', async () => {
      await render(twoTasks);
      await click('Reorder');

      expect((reorderList().componentInstance as DailyTaskReorderList).tasks()).toEqual(twoTasks);
      expect(fixture.debugElement.queryAll(By.directive(DailyTaskItem))).toHaveLength(0);

      reorderList().triggerEventHandler('reorder', ['b', 'a']);
      await fixture.whenStable();

      expect(dailyTasksServiceMock.reorder).toHaveBeenCalledWith(['b', 'a']);
    });

    it('should leave reordering for the form when ?new arrives', async () => {
      dailyTasksServiceMock.tasks$ = of(twoTasks);
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl('/tasks', DailyTaskList);
      await harness.fixture.whenStable();
      const page = harness.routeNativeElement!;
      Array.from(page.querySelectorAll('button'))
        .find((candidate) => candidate.textContent.trim().endsWith('Reorder'))!
        .click();
      await harness.fixture.whenStable();
      expect(page.querySelector('app-daily-task-reorder-list')).not.toBeNull();

      await harness.navigateByUrl('/tasks?new=1');
      await harness.fixture.whenStable();

      expect(page.querySelector('app-daily-task-reorder-list')).toBeNull();
      expect(page.querySelector('app-daily-task-form')).not.toBeNull();
    });

    it('should show the error when the order cannot be saved', async () => {
      dailyTasksServiceMock.reorder.mockRejectedValueOnce(new Error('Disk is full'));

      await render(twoTasks);
      await click('Reorder');

      reorderList().triggerEventHandler('reorder', ['b', 'a']);
      await fixture.whenStable();

      expect(snackBarMock.open).toHaveBeenCalledWith('Disk is full', 'Close', expect.any(Object));
    });

    it('should close the open forms when reordering starts, and go back to the list when done', async () => {
      await render(twoTasks);
      await openEdit();
      await click('Add daily task');
      expect(element().querySelectorAll('app-daily-task-form')).toHaveLength(2);

      await click('Reorder');
      expect(form()).toBeNull();

      await click('Done');
      expect(form()).toBeNull();
      expect(reorderList()).toBeNull();
      expect(fixture.debugElement.queryAll(By.directive(DailyTaskItem))).toHaveLength(2);
    });
  });

  async function openEdit(): Promise<void> {
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('app-daily-task-item button.summary')?.click();
    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLElement>('app-daily-task-item button[aria-label="Edit daily task"]')
      ?.click();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function saveThroughForm(title: string): Promise<void> {
    const input = fixture.debugElement.query(By.css('app-daily-task-form input')).nativeElement as HTMLInputElement;
    input.value = title;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await fixture.whenStable();
    (fixture.debugElement.query(By.css('app-daily-task-form .save')).nativeElement as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }
});
