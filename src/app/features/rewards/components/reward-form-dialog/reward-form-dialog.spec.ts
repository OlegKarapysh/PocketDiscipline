import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { fakeSnackBarRef } from '../../../../shared/testing/snack-bar-ref.fake';
import { Subject, firstValueFrom, of, throwError } from 'rxjs';
import { By } from '@angular/platform-browser';
import type { RewardFormDialogData } from './reward-form-dialog';
import { RewardFormDialog } from './reward-form-dialog';
import { ERROR_TYPE_LOCKED, RewardsService } from '../../services/rewards.service';
import { CategoryService } from '../../services/category.service';
import { WithdrawalService } from '../../services/withdrawal.service';
import type { RewardItem } from '../../../../core/models/reward.model';
import type { RewardCategory } from '../../../../core/models/reward-category.model';

describe('RewardFormDialog', () => {
  let component: RewardFormDialog;
  let fixture: ComponentFixture<RewardFormDialog>;

  let mockDialogRef: { close: ReturnType<typeof vi.fn> };
  let mockRewardsService: {
    createReward: ReturnType<typeof vi.fn>;
    updateReward: ReturnType<typeof vi.fn>;
    isTypeLocked: ReturnType<typeof vi.fn>;
  };
  let mockCategoryService: { getCategories: ReturnType<typeof vi.fn> };
  let mockWithdrawalService: { getLastCategoryId: ReturnType<typeof vi.fn> };
  let mockSnackBar: { open: ReturnType<typeof vi.fn> };

  let mockCategories: RewardCategory[];
  let existingReward: RewardItem;

  const setupComponent = async (
    data: RewardFormDialogData = {},
    typeLocked = false,
    lastCategoryId: Promise<string | undefined> = Promise.resolve(undefined),
  ) => {
    TestBed.resetTestingModule();
    mockDialogRef = { close: vi.fn() };
    mockRewardsService = {
      createReward: vi.fn().mockResolvedValue(existingReward),
      updateReward: vi.fn().mockResolvedValue(existingReward),
      isTypeLocked: vi.fn().mockReturnValue(typeLocked),
    };
    mockCategoryService = { getCategories: vi.fn().mockReturnValue(of(mockCategories)) };
    mockWithdrawalService = { getLastCategoryId: vi.fn().mockReturnValue(lastCategoryId) };
    mockSnackBar = { open: vi.fn(fakeSnackBarRef) };

    await TestBed.configureTestingModule({
      imports: [RewardFormDialog],
      providers: [
        { provide: MatDialogRef, useValue: mockDialogRef },
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: RewardsService, useValue: mockRewardsService },
        { provide: CategoryService, useValue: mockCategoryService },
        { provide: WithdrawalService, useValue: mockWithdrawalService },
        { provide: MatSnackBar, useValue: mockSnackBar },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(RewardFormDialog);
    component = fixture.componentInstance;
    fixture.detectChanges();
  };

  const selectedCategory = () =>
    (fixture.nativeElement as HTMLElement).querySelector('.mat-mdc-select-value')?.textContent.trim();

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
        id: 'cat-tech',
        name: 'Gear & Tech',
        color: '#3b82f6',
        icon: 'devices',
        isDefault: true,
        isProtected: false,
        createdAt: 0,
      },
    ];

    existingReward = {
      id: 'rew-1',
      title: 'Mechanical Keyboard',
      cost: 2500,
      categoryId: 'cat-tech',
      type: 'one-time',
      status: 'active',
      claimCount: 0,
      claimedAt: null,
      createdAt: 1000,
    };

    await setupComponent({});
  });

  it('should initialize with empty form, repeatable default, and disabled submit button for new reward', () => {
    expect(component.isEditing()).toBe(false);
    expect(component.model().title).toBe('');
    expect(component.model().cost).toBeNull();
    expect(component.model().type).toBe('repeatable');
    expect(component.rewardForm().invalid()).toBe(true);

    const submitBtn = fixture.debugElement.query(By.css('mat-dialog-actions button:last-child'))
      .nativeElement as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
    expect(submitBtn.textContent.trim()).toBe('Create reward');
  });

  it('should preselect the category of the last reward for a new one', async () => {
    const lastCategory = new Subject<string>();
    await setupComponent({}, false, firstValueFrom(lastCategory));
    await fixture.whenStable();
    expect(selectedCategory()).toBe('');

    lastCategory.next('cat-tech');

    await vi.waitFor(() => {
      expect(selectedCategory()).toContain('Gear & Tech');
    });
    expect(component.model().categoryId).toBe('cat-tech');
  });

  it('should preselect General for a new reward when nothing was spent yet', async () => {
    await fixture.whenStable();

    expect(component.model().categoryId).toBe('cat-general');
  });

  it('should keep a category picked while the last one was being read', async () => {
    const lastCategory = new Subject<string>();
    await setupComponent({}, false, firstValueFrom(lastCategory));
    component.rewardForm.categoryId().value.set('cat-general');

    lastCategory.next('cat-tech');
    await fixture.whenStable();

    expect(component.model().categoryId).toBe('cat-general');
  });

  it('should keep the own category of a reward being edited', async () => {
    await setupComponent({ reward: existingReward }, false, Promise.resolve('cat-general'));
    await fixture.whenStable();

    expect(component.model().categoryId).toBe('cat-tech');
  });

  it('should report a failed last category read and fall back to General', async () => {
    const lastCategory = new Subject<string>();
    await setupComponent({}, false, firstValueFrom(lastCategory));

    lastCategory.error(new Error('Database connection lost'));
    await fixture.whenStable();

    expect(mockSnackBar.open).toHaveBeenCalledWith('Database connection lost', 'Close', expect.any(Object));
    expect(component.model().categoryId).toBe('cat-general');
  });

  it('should prefill form fields when editing an existing reward and show "Save changes"', async () => {
    await setupComponent({ reward: existingReward });

    expect(component.isEditing()).toBe(true);
    expect(component.model().title).toBe('Mechanical Keyboard');
    expect(component.model().cost).toBe(2500);
    expect(component.model().categoryId).toBe('cat-tech');
    expect(component.model().type).toBe('one-time');
    expect(component.rewardForm().valid()).toBe(true);

    const submitBtn = fixture.debugElement.query(By.css('mat-dialog-actions button:last-child'))
      .nativeElement as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(false);
    expect(submitBtn.textContent.trim()).toBe('Save changes');
  });

  it('should lock the type of a claimed reward and say why', async () => {
    await setupComponent({ reward: existingReward }, true);

    expect(component.rewardForm.type().disabled()).toBe(true);
    const hint = fixture.debugElement.query(By.css('.locked-hint')).nativeElement as HTMLElement;
    expect(hint.textContent.trim()).toBe(ERROR_TYPE_LOCKED);
  });

  it('should keep the type editable for a reward that was never claimed', async () => {
    await setupComponent({ reward: existingReward });

    expect(component.rewardForm.type().disabled()).toBe(false);
    expect(fixture.debugElement.query(By.css('.locked-hint'))).toBeNull();
  });

  it('should reject a zero cost with a field error message', () => {
    component.rewardForm.title().value.set('Book');
    component.rewardForm.cost().value.set(0);

    expect(component.rewardForm().invalid()).toBe(true);
    expect(
      component.rewardForm
        .cost()
        .errors()
        .map((e) => e.message),
    ).toEqual(['Cost must be at least 1 ₴']);
  });

  it('should reject a cost with a fraction of a hryvnia', () => {
    component.rewardForm.title().value.set('Book');
    component.rewardForm.cost().value.set(12.5);

    expect(
      component.rewardForm
        .cost()
        .errors()
        .map((e) => e.message),
    ).toEqual(['Cost must be a whole number of hryvnias']);
  });

  it('should create new reward and close dialog when clicking submit in DOM', async () => {
    component.rewardForm.title().value.set('New Book');
    component.rewardForm.cost().value.set(450);
    component.rewardForm.categoryId().value.set('cat-general');
    component.rewardForm.type().value.set('repeatable');

    fixture.detectChanges();
    const submitBtn = fixture.debugElement.query(By.css('mat-dialog-actions button:last-child'))
      .nativeElement as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(false);

    submitBtn.click();
    await fixture.whenStable();

    expect(mockRewardsService.createReward).toHaveBeenCalledWith({
      title: 'New Book',
      cost: 450,
      categoryId: 'cat-general',
      type: 'repeatable',
    });
    expect(mockSnackBar.open).toHaveBeenCalledWith('Created reward "Mechanical Keyboard"', 'Close', { duration: 3000 });
    expect(mockDialogRef.close).toHaveBeenCalledWith(existingReward);
  });

  it('should not create the reward again when submit is tapped while the dialog is closing', async () => {
    component.rewardForm.title().value.set('New Book');
    component.rewardForm.cost().value.set(450);
    component.rewardForm.categoryId().value.set('cat-general');

    await component.submit();
    await component.submit();

    expect(mockRewardsService.createReward).toHaveBeenCalledTimes(1);
  });

  it('should update existing reward and close dialog when clicking submit in DOM', async () => {
    await setupComponent({ reward: existingReward });

    component.rewardForm.title().value.set('Ergonomic Keyboard');
    component.rewardForm.cost().value.set(2700);

    fixture.detectChanges();
    const submitBtn = fixture.debugElement.query(By.css('mat-dialog-actions button:last-child'))
      .nativeElement as HTMLButtonElement;
    submitBtn.click();
    await fixture.whenStable();

    expect(mockRewardsService.updateReward).toHaveBeenCalledWith('rew-1', {
      title: 'Ergonomic Keyboard',
      cost: 2700,
      categoryId: 'cat-tech',
      type: 'one-time',
    });
    expect(mockSnackBar.open).toHaveBeenCalledWith('Updated reward "Mechanical Keyboard"', 'Close', { duration: 3000 });
    expect(mockDialogRef.close).toHaveBeenCalledWith(existingReward);
  });

  it('should display error snackbar when reward creation fails and keep dialog open', async () => {
    mockRewardsService.createReward.mockRejectedValueOnce(new Error('Failed to save to database'));

    component.rewardForm.title().value.set('Book');
    component.rewardForm.cost().value.set(100);
    component.rewardForm.categoryId().value.set('cat-general');

    fixture.detectChanges();
    const submitBtn = fixture.debugElement.query(By.css('mat-dialog-actions button:last-child'))
      .nativeElement as HTMLButtonElement;
    submitBtn.click();
    await fixture.whenStable();

    expect(mockSnackBar.open).toHaveBeenCalledWith('Failed to save to database', 'Close', { duration: 3000 });
    expect(mockDialogRef.close).not.toHaveBeenCalled();
    expect(component.isSubmitting()).toBe(false);
  });

  it('should close dialog when cancel button is clicked in DOM', () => {
    const cancelBtn = fixture.debugElement.query(By.css('mat-dialog-actions button:first-child'))
      .nativeElement as HTMLButtonElement;
    cancelBtn.click();

    expect(mockDialogRef.close).toHaveBeenCalled();
  });

  it('should report a failed category query instead of breaking the view', async () => {
    mockCategoryService.getCategories.mockReturnValue(throwError(() => new Error('Database connection lost')));
    fixture = TestBed.createComponent(RewardFormDialog);
    component = fixture.componentInstance;

    fixture.detectChanges();
    await fixture.whenStable();

    expect((fixture.nativeElement as HTMLElement).querySelector('mat-select')).not.toBeNull();
    expect(mockSnackBar.open).toHaveBeenCalledWith('Database connection lost', 'Close', expect.any(Object));
  });
});
