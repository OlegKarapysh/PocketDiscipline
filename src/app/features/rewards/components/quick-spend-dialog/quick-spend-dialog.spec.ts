import type { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { MatSelectHarness } from '@angular/material/select/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import type { Observable } from 'rxjs';
import { Subject, firstValueFrom, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QuickSpendDialog } from './quick-spend-dialog';
import { WithdrawalService } from '../../services/withdrawal.service';
import { CategoryService } from '../../services/category.service';
import { UserService } from '../../../../core/services/user.service';
import type { User } from '../../../../core/models/user.model';
import type { RewardCategory } from '../../../../core/models/reward-category.model';
import type { WithdrawalRecord } from '../../../../core/models/withdrawal.model';
import { NOTES_MAX_LENGTH, TITLE_MAX_LENGTH } from '../../../../shared/constants/text-length.const';
import { fakeSnackBarRef } from '../../../../shared/testing/snack-bar-ref.fake';

describe('QuickSpendDialog', () => {
  let fixture: ComponentFixture<QuickSpendDialog>;
  let loader: HarnessLoader;
  let dialogRef: { close: ReturnType<typeof vi.fn> };
  let withdrawalService: { withdraw: ReturnType<typeof vi.fn>; getLastCategoryId: ReturnType<typeof vi.fn> };
  let categoryService: { getCategories: ReturnType<typeof vi.fn> };
  let userService: { user$: Observable<User | undefined> };
  let snackBar: { open: ReturnType<typeof vi.fn> };

  const categories: RewardCategory[] = [
    {
      id: 'cat-general',
      name: 'General',
      color: '#6b7280',
      icon: 'category',
      isDefault: true,
      isProtected: true,
      createdAt: 0,
    },
    {
      id: 'cat-food',
      name: 'Food & Treats',
      color: '#f59e0b',
      icon: 'restaurant',
      isDefault: true,
      isProtected: false,
      createdAt: 0,
    },
  ];
  const record: WithdrawalRecord = {
    id: 'w-1',
    amount: 100,
    title: 'Protein Bar',
    categoryId: 'cat-food',
    date: '2026-09-05',
    timestamp: 1000,
  };

  const element = () => fixture.nativeElement as HTMLElement;
  const amount = () => element().querySelector<HTMLInputElement>('input[type="number"]')!;
  const title = () => element().querySelector<HTMLInputElement>('input[type="text"]')!;
  const notes = () => element().querySelector('textarea')!;
  const button = (label: string) =>
    Array.from(element().querySelectorAll<HTMLButtonElement>('mat-dialog-actions button')).find(
      (candidate) => candidate.textContent.trim() === label,
    )!;
  const errors = () => Array.from(element().querySelectorAll('mat-error'), (error) => error.textContent.trim());
  const category = async () => {
    const select = await loader.getHarness(MatSelectHarness);
    // An option's text starts with its icon's name.
    return (await select.getValueText()).replace(/^(category|restaurant)\s*/, '');
  };

  const enter = async (field: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    field.value = value;
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
  };
  const chooseCategory = async (name: RegExp) => {
    await (await loader.getHarness(MatSelectHarness)).clickOptions({ text: name });
  };
  const open = async () => {
    fixture = TestBed.createComponent(QuickSpendDialog);
    loader = TestbedHarnessEnvironment.loader(fixture);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    dialogRef = { close: vi.fn() };
    withdrawalService = {
      withdraw: vi.fn().mockResolvedValue(record),
      getLastCategoryId: vi.fn().mockResolvedValue(undefined),
    };
    categoryService = { getCategories: vi.fn().mockReturnValue(of(categories)) };
    userService = { user$: of({ id: 1, name: 'Current', balance: 500, createdAt: 0, updatedAt: 0 }) };
    snackBar = { open: vi.fn(fakeSnackBarRef) };

    await TestBed.configureTestingModule({
      imports: [QuickSpendDialog],
      providers: [
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: WithdrawalService, useValue: withdrawalService },
        { provide: CategoryService, useValue: categoryService },
        { provide: UserService, useValue: userService },
        { provide: MatSnackBar, useValue: snackBar },
      ],
    }).compileComponents();
  });

  it('should start empty, show the balance and not be ready to withdraw', async () => {
    await open();

    expect([amount().value, title().value, notes().value]).toEqual(['', '', '']);
    expect(element().querySelector('h2 app-amount')?.textContent.replace(/\s+/g, '')).toBe('500₴');
    expect(button('Withdraw').disabled).toBe(true);
  });

  it('should withdraw what was entered, then confirm and close', async () => {
    await open();
    await enter(amount(), '100');
    await enter(title(), 'Protein Bar');
    await chooseCategory(/Food & Treats/);
    await enter(notes(), '  After workout ');

    button('Withdraw').click();
    await fixture.whenStable();

    expect(withdrawalService.withdraw).toHaveBeenCalledWith({
      amount: 100,
      title: 'Protein Bar',
      categoryId: 'cat-food',
      notes: 'After workout',
    });
    expect(snackBar.open).toHaveBeenCalledWith('Withdrawn 100 ₴ for Protein Bar', 'Close', expect.any(Object));
    expect(dialogRef.close).toHaveBeenCalledWith(record);
  });

  it('should leave blank notes out', async () => {
    await open();
    await enter(amount(), '100');
    await enter(title(), 'Protein Bar');
    await enter(notes(), '   ');

    button('Withdraw').click();

    expect(withdrawalService.withdraw).toHaveBeenCalledWith(expect.objectContaining({ notes: undefined }));
  });

  it('should withdraw once, however often the button is tapped', async () => {
    await open();
    await enter(amount(), '50');
    await enter(title(), 'Coffee');

    button('Withdraw').click();
    button('Withdraw').click();
    await fixture.whenStable();

    expect(withdrawalService.withdraw).toHaveBeenCalledTimes(1);
    expect(button('Withdraw').disabled).toBe(true);
  });

  it('should show why a withdrawal failed, and stay open for another try', async () => {
    withdrawalService.withdraw.mockRejectedValueOnce(new Error('Network error'));
    await open();
    await enter(amount(), '50');
    await enter(title(), 'Coffee');

    button('Withdraw').click();
    await fixture.whenStable();

    expect(snackBar.open).toHaveBeenCalledWith('Network error', 'Close', expect.any(Object));
    expect(dialogRef.close).not.toHaveBeenCalled();
    expect(button('Withdraw').disabled).toBe(false);
  });

  it('should allow spending the whole balance', async () => {
    await open();

    await enter(amount(), '500');
    await enter(title(), 'Coffee');

    expect(errors()).toEqual([]);
    expect(button('Withdraw').disabled).toBe(false);
  });

  it.each([
    ['one hryvnia over the balance', '501', 'Amount exceeds your available balance'],
    ['zero', '0', 'Amount must be at least 1 ₴'],
    ['a negative amount', '-10', 'Amount must be at least 1 ₴'],
    ['a fraction of a hryvnia', '1.5', 'Amount must be a whole number of hryvnias'],
    ['no amount', '', 'Amount is required'],
  ])('should not withdraw %s, and say why', async (_case, value, message) => {
    await open();

    await enter(title(), 'Coffee');
    await enter(amount(), value);

    expect(errors()).toEqual([message]);
    expect(button('Withdraw').disabled).toBe(true);
  });

  it.each([
    ['a blank title', ' ', '', 'Title is required'],
    ['a title over the limit', 'a'.repeat(TITLE_MAX_LENGTH + 1), '', 'Title is too long'],
    ['notes over the limit', 'Coffee', 'a'.repeat(NOTES_MAX_LENGTH + 1), 'Notes are too long'],
  ])('should not accept %s, and say why', async (_case, titleText, notesText, message) => {
    await open();

    await enter(amount(), '50');
    await enter(title(), titleText);
    await enter(notes(), notesText);

    expect(errors()).toEqual([message]);
    expect(button('Withdraw').disabled).toBe(true);
  });

  describe('the category', () => {
    it('should be General when nothing was spent yet', async () => {
      await open();

      expect(await category()).toBe('General');
    });

    it('should be the last one used, and stay empty until it is read', async () => {
      const lastCategory = new Subject<string>();
      withdrawalService.getLastCategoryId.mockReturnValue(firstValueFrom(lastCategory));
      await open();
      await enter(amount(), '50');
      await enter(title(), 'Coffee');
      expect(await category()).toBe('');
      expect(button('Withdraw').disabled).toBe(true);

      lastCategory.next('cat-food');

      await vi.waitFor(async () => {
        expect(await category()).toBe('Food & Treats');
      });
      expect(button('Withdraw').disabled).toBe(false);
    });

    it('should stay as picked while the last one was being read, like the rest of the form', async () => {
      const lastCategory = new Subject<string>();
      const lastCategoryId = firstValueFrom(lastCategory);
      withdrawalService.getLastCategoryId.mockReturnValue(lastCategoryId);
      await open();
      await enter(title(), 'Coffee');
      await chooseCategory(/General/);

      lastCategory.next('cat-food');
      await lastCategoryId;
      await fixture.whenStable();

      expect(await category()).toBe('General');
      expect(title().value).toBe('Coffee');
    });

    it('should fall back to General, with a message, when the last one cannot be read', async () => {
      withdrawalService.getLastCategoryId.mockRejectedValue(new Error('Database connection lost'));

      await open();

      await vi.waitFor(async () => {
        expect(await category()).toBe('General');
      });
      expect(snackBar.open).toHaveBeenCalledWith('Database connection lost', 'Close', expect.any(Object));
    });
  });

  it('should close without withdrawing on cancel', async () => {
    await open();

    button('Cancel').click();

    expect(dialogRef.close).toHaveBeenCalledWith();
    expect(withdrawalService.withdraw).not.toHaveBeenCalled();
  });

  it('should report a failed category query instead of breaking the view', async () => {
    categoryService.getCategories.mockReturnValue(throwError(() => new Error('Database connection lost')));

    await open();

    expect(snackBar.open).toHaveBeenCalledWith('Database connection lost', 'Close', expect.any(Object));
    expect(amount()).not.toBeNull();
  });

  it('should report a failed balance query, and let nothing be spent', async () => {
    userService.user$ = throwError(() => new Error('Database connection lost'));
    await open();

    await enter(title(), 'Coffee');
    await enter(amount(), '1');

    expect(snackBar.open).toHaveBeenCalledWith('Database connection lost', 'Close', expect.any(Object));
    expect(button('Withdraw').disabled).toBe(true);
  });
});
