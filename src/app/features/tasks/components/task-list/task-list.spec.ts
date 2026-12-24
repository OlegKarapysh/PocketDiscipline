import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Observable } from 'rxjs';
import { EMPTY, Subject, of, throwError } from 'rxjs';
import { MatSnackBar } from '@angular/material/snack-bar';
import { fakeSnackBarRef } from '../../../../shared/testing/snack-bar-ref.fake';
import { TaskList } from './task-list';
import { TaskService } from '../../services/task.service';
import type { DisciplineItem } from '../../../../core/models/discipline-item.model';
import { DisciplineItemType } from '../../../../core/models/discipline-item-type.enum';
import { ConfirmService } from '../../../../shared/services/confirm.service';

describe('TaskList', () => {
  let fixture: ComponentFixture<TaskList>;
  let taskServiceMock: {
    tasks$: Observable<DisciplineItem[]>;
    addTask: ReturnType<typeof vi.fn>;
    updateTask: ReturnType<typeof vi.fn>;
    deleteTask: ReturnType<typeof vi.fn>;
    completeTask: ReturnType<typeof vi.fn>;
    undoCompleteTask: ReturnType<typeof vi.fn>;
  };
  let confirmServiceMock: { ask: ReturnType<typeof vi.fn> };
  let snackBarMock: { open: ReturnType<typeof vi.fn> };

  const pendingTask: DisciplineItem = {
    id: 't-1',
    title: 'Pay internet bill',
    type: DisciplineItemType.ONEOFF,
    rewardValue: 150,
    isCompleted: false,
    lastCompletedAt: null,
    createdAt: 2000,
  };

  const completedTask: DisciplineItem = {
    id: 't-2',
    title: 'Book dentist appointment',
    type: DisciplineItemType.ONEOFF,
    rewardValue: 80,
    isCompleted: true,
    lastCompletedAt: 3000,
    createdAt: 1000,
  };

  const element = () => fixture.nativeElement as HTMLElement;
  const form = () => element().querySelector('app-task-form');
  const button = (name: string) =>
    Array.from(element().querySelectorAll<HTMLButtonElement>('button')).find(
      (candidate) => candidate.getAttribute('aria-label') === name || candidate.textContent.includes(name),
    );
  const click = async (name: string) => {
    button(name)!.click();
    await fixture.whenStable();
  };
  const show = async (tasks$: Observable<DisciplineItem[]> = of([pendingTask, completedTask])) => {
    taskServiceMock.tasks$ = tasks$;
    fixture = TestBed.createComponent(TaskList);
    await fixture.whenStable();
  };
  const fillIn = async (title: string, reward: string) => {
    const values = [title, reward];
    form()!
      .querySelectorAll('input')
      .forEach((input, index) => {
        input.value = values[index];
        input.dispatchEvent(new Event('input'));
      });
    await fixture.whenStable();
  };
  const toast = (message: string) =>
    vi.waitFor(() => {
      expect(snackBarMock.open).toHaveBeenCalledWith(message, 'Close', expect.any(Object));
    });

  beforeEach(async () => {
    taskServiceMock = {
      tasks$: of([pendingTask, completedTask]),
      addTask: vi.fn().mockResolvedValue(undefined),
      updateTask: vi.fn().mockResolvedValue(undefined),
      deleteTask: vi.fn().mockResolvedValue(undefined),
      completeTask: vi.fn().mockResolvedValue(150),
      undoCompleteTask: vi.fn().mockResolvedValue(true),
    };
    confirmServiceMock = {
      ask: vi.fn().mockReturnValue(of(undefined)),
    };
    snackBarMock = { open: vi.fn(fakeSnackBarRef) };

    await TestBed.configureTestingModule({
      imports: [TaskList],
      providers: [
        { provide: TaskService, useValue: taskServiceMock },
        { provide: ConfirmService, useValue: confirmServiceMock },
        { provide: MatSnackBar, useValue: snackBarMock },
      ],
    }).compileComponents();
  });

  it('should not show the empty state before the first read of the tasks arrives', async () => {
    const tasks = new Subject<DisciplineItem[]>();
    await show(tasks);
    expect(element().querySelector('app-empty-state')).toBeNull();
    expect(element().querySelector('.all-done')).toBeNull();

    tasks.next([]);
    await fixture.whenStable();
    expect(element().querySelector('app-empty-state')?.textContent).toContain('No one-off tasks yet');
  });

  it('should report a failed task query instead of breaking the view', async () => {
    await show(throwError(() => new Error('Database connection lost')));

    expect(snackBarMock.open).toHaveBeenCalledWith('Database connection lost', 'Close', expect.any(Object));
    expect(element().querySelector('app-task-item, app-empty-state')).toBeNull();
    expect(button('Add one-off task')).toBeDefined();
  });

  it('should list the pending tasks and keep the completed ones folded away', async () => {
    await show();

    expect(element().querySelector('.progress')?.textContent).toBe('1 pending · 1 completed');
    expect(Array.from(element().querySelectorAll('app-task-item .title'), (title) => title.textContent)).toEqual([
      'Pay internet bill',
    ]);
    expect(button('Completed (1)')?.getAttribute('aria-expanded')).toBe('false');
  });

  it('should say when everything is done', async () => {
    await show(of([completedTask]));

    expect(element().querySelector('.all-done')?.textContent).toContain('Everything is done.');
  });

  describe('adding a task', () => {
    beforeEach(async () => {
      await show();
      expect(form()).toBeNull();
      await click('Add one-off task');
    });

    it('should save it, then close the form and confirm', async () => {
      await fillIn('Renew passport', '300');
      await click('Save task');

      await toast('One-off task added');
      expect(taskServiceMock.addTask).toHaveBeenCalledWith('Renew passport', 300);
      expect(form()).toBeNull();
    });

    it('should take no second tap on Save while it is being saved', async () => {
      taskServiceMock.addTask.mockReturnValue(new Promise(() => undefined));

      await fillIn('Renew passport', '300');
      await click('Save task');

      expect(button('Save task')?.disabled).toBe(true);
    });

    it('should keep the form open with the draft and show the error when saving fails', async () => {
      taskServiceMock.addTask.mockRejectedValueOnce(new Error('Add failed'));

      await fillIn('Renew passport', '300');
      await click('Save task');

      await toast('Add failed');
      expect(form()?.querySelector('input')?.value).toBe('Renew passport');
      expect(button('Save task')?.disabled).toBe(false);
    });

    it('should close the form without saving when cancelled', async () => {
      await click('Cancel');

      expect(form()).toBeNull();
      expect(taskServiceMock.addTask).not.toHaveBeenCalled();
    });
  });

  describe('completing a task', () => {
    it('should complete it and say what it earned', async () => {
      await show();

      await click('Complete');

      await toast('Pay internet bill done · +150 ₴');
      expect(taskServiceMock.completeTask).toHaveBeenCalledWith('t-1');
    });

    it('should show why it failed', async () => {
      taskServiceMock.completeTask.mockRejectedValueOnce(new Error('Disk is full'));
      await show();

      await click('Complete');

      await toast('Disk is full');
    });

    it('should undo a completed task from its folded group', async () => {
      await show();
      await click('Completed (1)');

      await click('Undo');

      await toast('Completion undone');
      expect(taskServiceMock.undoCompleteTask).toHaveBeenCalledWith('t-2');
    });

    it('should show why an undo failed', async () => {
      taskServiceMock.undoCompleteTask.mockRejectedValueOnce(new Error('Disk is full'));
      await show();
      await click('Completed (1)');

      await click('Undo');

      await toast('Disk is full');
    });
  });

  describe('editing a task', () => {
    beforeEach(async () => {
      await show();
      await click('Edit one-off task');
    });

    it('should save the changes from a form in place of the task, then close it and confirm', async () => {
      expect(element().querySelector('app-task-item')).toBeNull();
      expect(form()?.querySelector('input')?.value).toBe('Pay internet bill');

      await fillIn('File quarterly taxes', '200');
      await click('Save task');

      await toast('One-off task updated');
      expect(taskServiceMock.updateTask).toHaveBeenCalledWith('t-1', 'File quarterly taxes', 200);
      expect(form()).toBeNull();
    });

    it('should show the task again when cancelled', async () => {
      await click('Cancel');

      expect(form()).toBeNull();
      expect(element().querySelector('app-task-item')).not.toBeNull();
      expect(taskServiceMock.updateTask).not.toHaveBeenCalled();
    });

    it('should close the form once the task is deleted from it', async () => {
      await click('Delete task');

      await toast('One-off task deleted');
      await fixture.whenStable();
      expect(taskServiceMock.deleteTask).toHaveBeenCalledWith('t-1');
      expect(form()).toBeNull();
    });
  });

  describe('deleting a task', () => {
    it('should ask first, naming the task, and delete it once confirmed', async () => {
      await show();

      await click('Delete one-off task');

      await toast('One-off task deleted');
      expect(confirmServiceMock.ask).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Are you sure you want to delete "Pay internet bill"?',
          isDestructive: true,
        }),
      );
      expect(taskServiceMock.deleteTask).toHaveBeenCalledWith('t-1');
    });

    it('should not delete it when the question is cancelled', async () => {
      confirmServiceMock.ask.mockReturnValueOnce(EMPTY);
      await show();

      await click('Delete one-off task');

      expect(confirmServiceMock.ask).toHaveBeenCalled();
      expect(taskServiceMock.deleteTask).not.toHaveBeenCalled();
    });

    it('should show why it failed', async () => {
      taskServiceMock.deleteTask.mockRejectedValueOnce(new Error('Disk is full'));
      await show();

      await click('Delete one-off task');

      await toast('Disk is full');
    });
  });
});
