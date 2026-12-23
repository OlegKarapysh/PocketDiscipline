import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { fakeSnackBarRef } from '../../../../shared/testing/snack-bar-ref.fake';
import type { Observable } from 'rxjs';
import { Subject, firstValueFrom, of, throwError } from 'rxjs';
import { By } from '@angular/platform-browser';
import { QuickSpendDialog } from './quick-spend-dialog';
import { WithdrawalService } from '../../services/withdrawal.service';
import { CategoryService } from '../../services/category.service';
import { UserService } from '../../../../core/services/user.service';
import type { User } from '../../../../core/models/user.model';
import type { RewardCategory } from '../../../../core/models/reward-category.model';
import type { WithdrawalRecord } from '../../../../core/models/withdrawal.model';

describe('QuickSpendDialog', () => {
  let component: QuickSpendDialog;
  let fixture: ComponentFixture<QuickSpendDialog>;

  let mockDialogRef: { close: ReturnType<typeof vi.fn> };
  let mockWithdrawalService: { withdraw: ReturnType<typeof vi.fn>; getLastCategoryId: ReturnType<typeof vi.fn> };
  let mockCategoryService: { getCategories: ReturnType<typeof vi.fn> };
  let mockUserService: { user$: Observable<User | undefined> };
  let mockSnackBar: { open: ReturnType<typeof vi.fn> };

  let mockCategories: RewardCategory[];
  let mockRecord: WithdrawalRecord;

  beforeEach(async () => {
    mockCategories = [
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

    mockRecord = {
      id: 'w-1',
      amount: 100,
      title: 'Protein Bar',
      categoryId: 'cat-food',
      date: '2026-09-05',
      timestamp: 1000,
    };

    mockDialogRef = { close: vi.fn() };
    mockWithdrawalService = {
      withdraw: vi.fn().mockResolvedValue(mockRecord),
      getLastCategoryId: vi.fn().mockResolvedValue(undefined),
    };
    mockCategoryService = { getCategories: vi.fn().mockReturnValue(of(mockCategories)) };
    mockUserService = {
      user$: of({ id: 1, name: 'Current', balance: 500, createdAt: 0, updatedAt: 0 }),
    };
    mockSnackBar = { open: vi.fn(fakeSnackBarRef) };

    await TestBed.configureTestingModule({
      imports: [QuickSpendDialog],
      providers: [
        { provide: MatDialogRef, useValue: mockDialogRef },
        { provide: WithdrawalService, useValue: mockWithdrawalService },
        { provide: CategoryService, useValue: mockCategoryService },
        { provide: UserService, useValue: mockUserService },
        { provide: MatSnackBar, useValue: mockSnackBar },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(QuickSpendDialog);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  const reopen = () => {
    fixture = TestBed.createComponent(QuickSpendDialog);
    component = fixture.componentInstance;
    fixture.detectChanges();
  };

  const selectedCategory = () =>
    (fixture.nativeElement as HTMLElement).querySelector('.mat-mdc-select-value')?.textContent.trim();

  it('should create and initialize form with defaults, keeping submit button disabled', () => {
    expect(component).toBeTruthy();
    expect(component.model().categoryId).toBe('cat-general');
    expect(component.model().amount).toBeNull();
    expect(component.spendForm().invalid()).toBe(true);

    const submitBtn = fixture.debugElement.query(By.css('mat-dialog-actions button:last-child'))
      .nativeElement as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
  });

  it('should preselect the category of the last reward', async () => {
    mockWithdrawalService.getLastCategoryId.mockResolvedValue('cat-food');

    reopen();

    await vi.waitFor(() => {
      expect(selectedCategory()).toContain('Food & Treats');
    });
    expect(component.model().categoryId).toBe('cat-food');
  });

  it('should show no category until the last one is read', async () => {
    const lastCategory = new Subject<string>();
    mockWithdrawalService.getLastCategoryId.mockReturnValue(firstValueFrom(lastCategory));

    reopen();
    await fixture.whenStable();
    expect(selectedCategory()).toBe('');

    lastCategory.next('cat-food');
    await vi.waitFor(() => {
      expect(selectedCategory()).toContain('Food & Treats');
    });
  });

  it('should keep what was entered while the last category was being read', async () => {
    const lastCategory = new Subject<string>();
    mockWithdrawalService.getLastCategoryId.mockReturnValue(firstValueFrom(lastCategory));

    reopen();
    component.spendForm.title().value.set('Coffee');
    component.spendForm.categoryId().value.set('cat-general');
    lastCategory.next('cat-food');
    await fixture.whenStable();

    expect(component.model().title).toBe('Coffee');
    expect(component.model().categoryId).toBe('cat-general');
  });

  it('should report a failed last category read and fall back to General', async () => {
    mockWithdrawalService.getLastCategoryId.mockRejectedValue(new Error('Database connection lost'));

    reopen();
    await fixture.whenStable();

    expect(mockSnackBar.open).toHaveBeenCalledWith('Database connection lost', 'Close', expect.any(Object));
    expect(component.model().categoryId).toBe('cat-general');
  });

  it('should show the current balance in the header', () => {
    const header = fixture.debugElement.query(By.css('[mat-dialog-title]'));
    const amount = header.query(By.css('app-amount')).nativeElement as HTMLElement;
    expect((header.nativeElement as HTMLElement).textContent).toContain('Balance');
    expect(amount.textContent.replace(/\s+/g, '')).toBe('500₴');
  });

  it('should invalidate form when amount exceeds balance', () => {
    component.spendForm.amount().value.set(600);
    component.spendForm.title().value.set('Expensive Item');
    component.spendForm.categoryId().value.set('cat-general');

    expect(
      component.spendForm
        .amount()
        .errors()
        .some((e) => e.kind === 'max'),
    ).toBe(true);
    expect(component.spendForm().invalid()).toBe(true);

    fixture.detectChanges();
    const submitBtn = fixture.debugElement.query(By.css('mat-dialog-actions button:last-child'))
      .nativeElement as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
  });

  it('should invalidate form when amount is zero or negative', () => {
    component.spendForm.amount().value.set(0);
    expect(
      component.spendForm
        .amount()
        .errors()
        .some((e) => e.kind === 'min'),
    ).toBe(true);

    component.spendForm.amount().value.set(-10);
    expect(
      component.spendForm
        .amount()
        .errors()
        .some((e) => e.kind === 'min'),
    ).toBe(true);
  });

  it('should enable submit button and submit valid withdrawal when clicking Withdraw button in DOM', async () => {
    component.spendForm.amount().value.set(120);
    component.spendForm.title().value.set('Protein Bar');
    component.spendForm.categoryId().value.set('cat-food');
    component.spendForm.notes().value.set('After workout');

    fixture.detectChanges();
    expect(component.spendForm().valid()).toBe(true);

    const submitBtn = fixture.debugElement.query(By.css('mat-dialog-actions button:last-child'))
      .nativeElement as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(false);

    submitBtn.click();
    await fixture.whenStable();

    expect(mockWithdrawalService.withdraw).toHaveBeenCalledWith({
      amount: 120,
      title: 'Protein Bar',
      categoryId: 'cat-food',
      notes: 'After workout',
    });
    expect(mockSnackBar.open).toHaveBeenCalledWith('Withdrawn 100 ₴ for Protein Bar', 'Close', { duration: 3000 });
    expect(mockDialogRef.close).toHaveBeenCalledWith(mockRecord);
  });

  it('should not withdraw again when submit is tapped while the dialog is closing', async () => {
    component.spendForm.amount().value.set(50);
    component.spendForm.title().value.set('Coffee');
    component.spendForm.categoryId().value.set('cat-food');

    await component.submit();
    await component.submit();

    expect(mockWithdrawalService.withdraw).toHaveBeenCalledTimes(1);
  });

  it('should handle submission errors with a snackbar message and reset isSubmitting', async () => {
    mockWithdrawalService.withdraw.mockRejectedValueOnce(new Error('Network error'));

    component.spendForm.amount().value.set(50);
    component.spendForm.title().value.set('Coffee');
    component.spendForm.categoryId().value.set('cat-food');

    fixture.detectChanges();
    const submitBtn = fixture.debugElement.query(By.css('mat-dialog-actions button:last-child'))
      .nativeElement as HTMLButtonElement;
    submitBtn.click();
    await fixture.whenStable();

    expect(mockSnackBar.open).toHaveBeenCalledWith('Network error', 'Close', { duration: 3000 });
    expect(mockDialogRef.close).not.toHaveBeenCalled();
    expect(component.isSubmitting()).toBe(false);
  });

  it('should accept spending exactly the whole balance', () => {
    // 100 ₴ less 99 ₴ leaves exactly 1 ₴, and all of it can be spent.
    mockUserService.user$ = of({ id: 1, name: 'Current', balance: 100 - 99, createdAt: 0, updatedAt: 0 });
    fixture = TestBed.createComponent(QuickSpendDialog);
    component = fixture.componentInstance;
    fixture.detectChanges();

    component.spendForm.amount().value.set(1);

    expect(component.spendForm.amount().errors()).toEqual([]);
  });

  it('should refuse an amount one hryvnia over the balance', () => {
    component.spendForm.amount().value.set(501);

    expect(
      component.spendForm
        .amount()
        .errors()
        .some((e) => e.kind === 'max'),
    ).toBe(true);
  });

  it('should refuse a fraction of a hryvnia', () => {
    component.spendForm.amount().value.set(1.5);

    expect(
      component.spendForm
        .amount()
        .errors()
        .map((e) => e.message),
    ).toEqual(['Amount must be a whole number of hryvnias']);
  });

  it('should close dialog without submitting when cancel button is clicked in DOM', () => {
    const cancelBtn = fixture.debugElement.query(By.css('mat-dialog-actions button:first-child'))
      .nativeElement as HTMLButtonElement;
    cancelBtn.click();

    expect(mockDialogRef.close).toHaveBeenCalled();
    expect(mockWithdrawalService.withdraw).not.toHaveBeenCalled();
  });

  it('should report a failed category query instead of breaking the view', async () => {
    mockCategoryService.getCategories.mockReturnValue(throwError(() => new Error('Database connection lost')));
    fixture = TestBed.createComponent(QuickSpendDialog);
    component = fixture.componentInstance;

    fixture.detectChanges();
    await fixture.whenStable();

    expect((fixture.nativeElement as HTMLElement).querySelector('mat-select')).not.toBeNull();
    expect(mockSnackBar.open).toHaveBeenCalledWith('Database connection lost', 'Close', expect.any(Object));
  });
});
