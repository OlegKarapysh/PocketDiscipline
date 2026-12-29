import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { EMPTY, of, throwError } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { fakeSnackBarRef } from '../../../../shared/testing/snack-bar-ref.fake';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CategoryManagement } from './category-management';
import { CategoryFormDialog } from '../category-form-dialog/category-form-dialog';
import { CategoryService } from '../../services/category.service';
import { ConfirmService } from '../../../../shared/services/confirm.service';
import type { RewardCategory } from '../../../../core/models/reward-category.model';
import { FALLBACK_CATEGORY_ID } from '../../../../core/constants/initial-reward-categories.const';

describe('CategoryManagement', () => {
  let fixture: ComponentFixture<CategoryManagement>;

  let mockCategories: RewardCategory[];

  let mockCategoryService: {
    getCategories: ReturnType<typeof vi.fn>;
    createCategory: ReturnType<typeof vi.fn>;
    updateCategory: ReturnType<typeof vi.fn>;
    deleteCategory: ReturnType<typeof vi.fn>;
  };

  let mockDialog: {
    open: ReturnType<typeof vi.fn>;
  };

  let mockSnackBar: {
    open: ReturnType<typeof vi.fn>;
  };

  let mockConfirm: {
    ask: ReturnType<typeof vi.fn>;
  };

  const element = () => fixture.nativeElement as HTMLElement;
  const row = (name: string) =>
    Array.from(element().querySelectorAll('.category-row')).find(
      (candidate) => candidate.querySelector('.category-name')?.textContent === name,
    )!;
  const addButton = () => element().querySelector<HTMLButtonElement>('app-page-header button')!;
  const editButton = (name: string) => row(name).querySelector<HTMLButtonElement>('[aria-label="Edit category"]')!;
  const deleteButton = (name: string) => row(name).querySelector<HTMLButtonElement>('.delete-button')!;
  const closeFormWith = (result: { name: string; color: string; icon: string } | undefined) => {
    mockDialog.open.mockReturnValue({ afterClosed: () => of(result) });
  };
  const toast = (message: string) =>
    vi.waitFor(() => {
      expect(mockSnackBar.open).toHaveBeenCalledWith(message, 'Close', expect.any(Object));
    });

  beforeEach(async () => {
    mockCategories = [
      {
        id: FALLBACK_CATEGORY_ID,
        name: 'General',
        color: '#6b7280',
        icon: 'category',
        isDefault: true,
        isProtected: true,
        createdAt: 1000,
      },
      {
        id: 'cat-food',
        name: 'Food & Treats',
        color: '#ff9800',
        icon: 'restaurant',
        isDefault: true,
        isProtected: false,
        createdAt: 1500,
      },
      {
        id: 'cat-custom',
        name: 'Hobbies',
        color: '#3f51b5',
        icon: 'palette',
        isDefault: false,
        isProtected: false,
        createdAt: 2000,
      },
    ];

    mockCategoryService = {
      getCategories: vi.fn().mockReturnValue(of(mockCategories)),
      createCategory: vi.fn().mockResolvedValue({ id: 'new-id', name: 'Gaming' }),
      updateCategory: vi.fn().mockResolvedValue({ id: 'cat-custom', name: 'Fine Arts' }),
      deleteCategory: vi.fn().mockResolvedValue(undefined),
    };

    mockDialog = {
      open: vi.fn(),
    };

    mockSnackBar = {
      open: vi.fn(fakeSnackBarRef),
    };

    mockConfirm = {
      ask: vi.fn().mockReturnValue(of(true)),
    };

    await TestBed.configureTestingModule({
      imports: [CategoryManagement],
      providers: [
        provideRouter([]),
        { provide: CategoryService, useValue: mockCategoryService },
        { provide: MatDialog, useValue: mockDialog },
        { provide: MatSnackBar, useValue: mockSnackBar },
        { provide: ConfirmService, useValue: mockConfirm },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CategoryManagement);
    fixture.detectChanges();
  });

  it('should list the categories, each in its colour and marked when it is built in', () => {
    expect(
      Array.from(element().querySelectorAll<HTMLElement>('.category-row'), (listed) => [
        listed.querySelector('.category-name')?.textContent,
        listed.querySelector<HTMLElement>('app-icon-tile')?.style.backgroundColor,
        listed.querySelector('app-badge')?.textContent.replace('lock', '').trim(),
      ]),
    ).toEqual([
      ['General', 'rgb(107, 114, 128)', 'Protected'],
      ['Food & Treats', 'rgb(255, 152, 0)', 'Default'],
      ['Hobbies', 'rgb(63, 81, 181)', undefined],
    ]);
  });

  it('should not offer to delete the protected category', () => {
    expect(deleteButton('General').disabled).toBe(true);
    expect(deleteButton('Hobbies').disabled).toBe(false);
  });

  describe('adding a category', () => {
    it('should create it from the form and confirm', async () => {
      closeFormWith({ name: 'Gaming', color: '#ff5722', icon: 'sports_esports' });

      addButton().click();

      await toast('Category "Gaming" created');
      expect(mockDialog.open).toHaveBeenCalledWith(CategoryFormDialog, { width: '420px' });
      expect(mockCategoryService.createCategory).toHaveBeenCalledWith({
        name: 'Gaming',
        color: '#ff5722',
        icon: 'sports_esports',
      });
    });

    it('should create nothing when the form is cancelled', () => {
      closeFormWith(undefined);

      addButton().click();

      expect(mockDialog.open).toHaveBeenCalled();
      expect(mockCategoryService.createCategory).not.toHaveBeenCalled();
    });

    it('should say when it fails', async () => {
      mockCategoryService.createCategory.mockRejectedValue(new Error('Failed'));
      closeFormWith({ name: 'Gaming', color: '#ff5722', icon: 'sports_esports' });

      addButton().click();

      await toast('Failed to create category');
    });
  });

  describe('editing a category', () => {
    it('should save the changes from the form and confirm', async () => {
      closeFormWith({ name: 'Fine Arts', color: '#ff5722', icon: 'palette' });

      editButton('Hobbies').click();

      await toast('Category "Fine Arts" updated');
      expect(mockDialog.open).toHaveBeenCalledWith(CategoryFormDialog, {
        width: '420px',
        data: { category: mockCategories[2] },
      });
      expect(mockCategoryService.updateCategory).toHaveBeenCalledWith('cat-custom', {
        name: 'Fine Arts',
        color: '#ff5722',
        icon: 'palette',
      });
    });

    it('should save nothing when the form is cancelled', () => {
      closeFormWith(undefined);

      editButton('Hobbies').click();

      expect(mockDialog.open).toHaveBeenCalled();
      expect(mockCategoryService.updateCategory).not.toHaveBeenCalled();
    });

    it('should say when it fails', async () => {
      mockCategoryService.updateCategory.mockRejectedValue(new Error('Failed'));
      closeFormWith({ name: 'Fine Arts', color: '#ff5722', icon: 'palette' });

      editButton('Hobbies').click();

      await toast('Failed to update category');
    });
  });

  describe('deleting a category', () => {
    it('should ask first, naming the category, and delete it once confirmed', async () => {
      deleteButton('Hobbies').click();

      await toast('Category "Hobbies" deleted and items reassigned');
      expect(mockConfirm.ask).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('"Hobbies"') as unknown,
          isDestructive: true,
        }),
      );
      expect(mockCategoryService.deleteCategory).toHaveBeenCalledWith('cat-custom');
    });

    it('should not delete it when the question is cancelled', () => {
      mockConfirm.ask.mockReturnValue(EMPTY);

      deleteButton('Hobbies').click();

      expect(mockConfirm.ask).toHaveBeenCalled();
      expect(mockCategoryService.deleteCategory).not.toHaveBeenCalled();
    });

    it('should say when it fails', async () => {
      mockCategoryService.deleteCategory.mockRejectedValue(new Error('Failed'));

      deleteButton('Hobbies').click();

      await toast('Failed to delete category');
    });
  });

  it('should report a failed category query instead of breaking the view', async () => {
    mockCategoryService.getCategories.mockReturnValue(throwError(() => new Error('Database connection lost')));
    fixture = TestBed.createComponent(CategoryManagement);

    fixture.detectChanges();
    await fixture.whenStable();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-page-header')).not.toBeNull();
    expect(compiled.querySelectorAll('.category-row')).toHaveLength(0);
    expect(mockSnackBar.open).toHaveBeenCalledWith('Database connection lost', 'Close', expect.any(Object));
  });
});
