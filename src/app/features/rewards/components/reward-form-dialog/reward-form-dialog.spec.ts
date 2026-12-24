import type { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatRadioGroupHarness } from '@angular/material/radio/testing';
import { MatSelectHarness } from '@angular/material/select/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subject, firstValueFrom, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RewardFormDialogData } from './reward-form-dialog';
import { RewardFormDialog } from './reward-form-dialog';
import { ERROR_TYPE_LOCKED, RewardsService } from '../../services/rewards.service';
import { CategoryService } from '../../services/category.service';
import { WithdrawalService } from '../../services/withdrawal.service';
import type { RewardItem } from '../../../../core/models/reward.model';
import type { RewardCategory } from '../../../../core/models/reward-category.model';
import { TITLE_MAX_LENGTH } from '../../../../shared/constants/text-length.const';
import { fakeSnackBarRef } from '../../../../shared/testing/snack-bar-ref.fake';

describe('RewardFormDialog', () => {
  let fixture: ComponentFixture<RewardFormDialog>;
  let loader: HarnessLoader;
  let dialogRef: { close: ReturnType<typeof vi.fn> };
  let rewardsService: {
    createReward: ReturnType<typeof vi.fn>;
    updateReward: ReturnType<typeof vi.fn>;
    isTypeLocked: ReturnType<typeof vi.fn>;
  };
  let categoryService: { getCategories: ReturnType<typeof vi.fn> };
  let withdrawalService: { getLastCategoryId: ReturnType<typeof vi.fn> };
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
      id: 'cat-tech',
      name: 'Gear & Tech',
      color: '#3b82f6',
      icon: 'devices',
      isDefault: true,
      isProtected: false,
      createdAt: 0,
    },
  ];
  const existingReward: RewardItem = {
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

  const element = () => fixture.nativeElement as HTMLElement;
  const field = (type: 'text' | 'number') => element().querySelector<HTMLInputElement>(`input[type="${type}"]`)!;
  const button = (label: string) =>
    Array.from(element().querySelectorAll<HTMLButtonElement>('mat-dialog-actions button')).find(
      (candidate) => candidate.textContent.trim() === label,
    )!;
  const errors = () => Array.from(element().querySelectorAll('mat-error'), (error) => error.textContent.trim());
  const category = async () => {
    const select = await loader.getHarness(MatSelectHarness);
    // An option's text starts with its icon's name.
    return (await select.getValueText()).replace(/^(category|devices)\s*/, '');
  };
  const rewardType = async () => (await loader.getHarness(MatRadioGroupHarness)).getCheckedValue();

  const enter = async (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
  };
  const chooseCategory = async (name: RegExp) => {
    await (await loader.getHarness(MatSelectHarness)).clickOptions({ text: name });
  };
  const open = async (data: RewardFormDialogData = {}) => {
    TestBed.overrideProvider(MAT_DIALOG_DATA, { useValue: data });
    fixture = TestBed.createComponent(RewardFormDialog);
    loader = TestbedHarnessEnvironment.loader(fixture);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    dialogRef = { close: vi.fn() };
    rewardsService = {
      createReward: vi
        .fn()
        .mockImplementation((input: Partial<RewardItem>) => Promise.resolve({ ...existingReward, ...input })),
      updateReward: vi
        .fn()
        .mockImplementation((_id: string, input: Partial<RewardItem>) =>
          Promise.resolve({ ...existingReward, ...input }),
        ),
      isTypeLocked: vi.fn().mockReturnValue(false),
    };
    categoryService = { getCategories: vi.fn().mockReturnValue(of(categories)) };
    withdrawalService = { getLastCategoryId: vi.fn().mockResolvedValue(undefined) };
    snackBar = { open: vi.fn(fakeSnackBarRef) };

    await TestBed.configureTestingModule({
      imports: [RewardFormDialog],
      providers: [
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: MAT_DIALOG_DATA, useValue: {} },
        { provide: RewardsService, useValue: rewardsService },
        { provide: CategoryService, useValue: categoryService },
        { provide: WithdrawalService, useValue: withdrawalService },
        { provide: MatSnackBar, useValue: snackBar },
      ],
    }).compileComponents();
  });

  describe('a new reward', () => {
    it('should start empty, repeatable and not ready to be created', async () => {
      await open();

      expect(element().querySelector('h2')?.textContent).toContain('Add new reward');
      expect([field('text').value, field('number').value]).toEqual(['', '']);
      expect(await rewardType()).toBe('repeatable');
      expect(button('Create reward').disabled).toBe(true);
    });

    it('should create it from what was entered, then confirm and close', async () => {
      await open();
      await enter(field('text'), 'New Book');
      await enter(field('number'), '450');
      await chooseCategory(/Gear & Tech/);
      await (await loader.getHarness(MatRadioGroupHarness)).checkRadioButton({ label: /One-time milestone/ });

      button('Create reward').click();
      await fixture.whenStable();

      const input = { title: 'New Book', cost: 450, categoryId: 'cat-tech', type: 'one-time' };
      expect(rewardsService.createReward).toHaveBeenCalledWith(input);
      expect(snackBar.open).toHaveBeenCalledWith('Created reward "New Book"', 'Close', expect.any(Object));
      expect(dialogRef.close).toHaveBeenCalledWith({ ...existingReward, ...input });
    });

    it('should create it once, however often the button is tapped', async () => {
      await open();
      await enter(field('text'), 'New Book');
      await enter(field('number'), '450');

      button('Create reward').click();
      button('Create reward').click();
      await fixture.whenStable();

      expect(rewardsService.createReward).toHaveBeenCalledTimes(1);
      expect(button('Create reward').disabled).toBe(true);
    });

    it('should show why creating failed, and stay open for another try', async () => {
      rewardsService.createReward.mockRejectedValueOnce(new Error('Failed to save to database'));
      await open();
      await enter(field('text'), 'Book');
      await enter(field('number'), '100');

      button('Create reward').click();
      await fixture.whenStable();

      expect(snackBar.open).toHaveBeenCalledWith('Failed to save to database', 'Close', expect.any(Object));
      expect(dialogRef.close).not.toHaveBeenCalled();
      expect(field('text').value).toBe('Book');
      expect(button('Create reward').disabled).toBe(false);
    });

    it.each([
      ['a blank title', '   ', '450', 'Title is required'],
      ['a title over the limit', 'a'.repeat(TITLE_MAX_LENGTH + 1), '450', 'Title is too long'],
      ['no cost', 'Book', '', 'Cost is required'],
      ['a cost of zero', 'Book', '0', 'Cost must be at least 1 ₴'],
      ['a fraction of a hryvnia', 'Book', '12.5', 'Cost must be a whole number of hryvnias'],
    ])('should not accept %s, and say why', async (_case, title, cost, message) => {
      await open();

      await enter(field('text'), title);
      await enter(field('number'), cost);

      expect(errors()).toEqual([message]);
      expect(button('Create reward').disabled).toBe(true);
    });
  });

  describe('the category of a new reward', () => {
    it('should be General when nothing was spent yet', async () => {
      await open();

      expect(await category()).toBe('General');
    });

    it('should be the last one used, and stay empty until it is read', async () => {
      const lastCategory = new Subject<string>();
      withdrawalService.getLastCategoryId.mockReturnValue(firstValueFrom(lastCategory));
      await open();
      await enter(field('text'), 'Book');
      await enter(field('number'), '450');
      expect(await category()).toBe('');
      expect(button('Create reward').disabled).toBe(true);

      lastCategory.next('cat-tech');

      await vi.waitFor(async () => {
        expect(await category()).toBe('Gear & Tech');
      });
      expect(button('Create reward').disabled).toBe(false);
    });

    it('should stay as picked while the last one was being read', async () => {
      const lastCategory = new Subject<string>();
      const lastCategoryId = firstValueFrom(lastCategory);
      withdrawalService.getLastCategoryId.mockReturnValue(lastCategoryId);
      await open();
      await chooseCategory(/General/);

      lastCategory.next('cat-tech');
      await lastCategoryId;
      await fixture.whenStable();

      expect(await category()).toBe('General');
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

  describe('editing a reward', () => {
    it('should start from the reward, with its own category', async () => {
      withdrawalService.getLastCategoryId.mockResolvedValue('cat-general');

      await open({ reward: existingReward });

      expect(element().querySelector('h2')?.textContent).toContain('Edit reward');
      expect([field('text').value, field('number').value]).toEqual(['Mechanical Keyboard', '2500']);
      expect(await category()).toBe('Gear & Tech');
      expect(await rewardType()).toBe('one-time');
      expect(button('Save changes').disabled).toBe(false);
    });

    it('should save the changes, then confirm and close', async () => {
      await open({ reward: existingReward });
      await enter(field('text'), 'Ergonomic Keyboard');
      await enter(field('number'), '2700');

      button('Save changes').click();
      await fixture.whenStable();

      const input = { title: 'Ergonomic Keyboard', cost: 2700, categoryId: 'cat-tech', type: 'one-time' };
      expect(rewardsService.updateReward).toHaveBeenCalledWith('rew-1', input);
      expect(snackBar.open).toHaveBeenCalledWith('Updated reward "Ergonomic Keyboard"', 'Close', expect.any(Object));
      expect(dialogRef.close).toHaveBeenCalledWith({ ...existingReward, ...input });
    });

    it.each([
      ['lock the type of a claimed reward and say why', true, ERROR_TYPE_LOCKED],
      ['keep the type of an unclaimed reward editable', false, undefined],
    ])('should %s', async (_case, locked, hint) => {
      rewardsService.isTypeLocked.mockReturnValue(locked);
      await open({ reward: existingReward });

      const radios = await (await loader.getHarness(MatRadioGroupHarness)).getRadioButtons();
      expect(await Promise.all(radios.map((radio) => radio.isDisabled()))).toEqual([locked, locked]);
      expect(element().querySelector('.locked-hint')?.textContent.trim()).toBe(hint);
    });
  });

  it('should close without saving on cancel', async () => {
    await open({ reward: existingReward });

    button('Cancel').click();

    expect(dialogRef.close).toHaveBeenCalledWith();
    expect(rewardsService.updateReward).not.toHaveBeenCalled();
  });

  it('should report a failed category query instead of breaking the view', async () => {
    categoryService.getCategories.mockReturnValue(throwError(() => new Error('Database connection lost')));

    await open();

    expect(snackBar.open).toHaveBeenCalledWith('Database connection lost', 'Close', expect.any(Object));
    expect(field('text')).not.toBeNull();
  });
});
