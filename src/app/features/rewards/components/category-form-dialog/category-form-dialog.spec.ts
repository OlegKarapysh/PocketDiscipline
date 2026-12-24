import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CategoryFormDialog } from './category-form-dialog';
import { CATEGORY_NAME_MAX_LENGTH } from '../../../../shared/constants/text-length.const';
import type { RewardCategory } from '../../../../core/models/reward-category.model';

describe('CategoryFormDialog', () => {
  let fixture: ComponentFixture<CategoryFormDialog>;

  let mockDialogRef: {
    close: ReturnType<typeof vi.fn>;
  };

  let existingCategory: RewardCategory;

  const setupComponent = async (categoryData?: RewardCategory) => {
    TestBed.resetTestingModule();
    mockDialogRef = { close: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [CategoryFormDialog],
      providers: [
        { provide: MatDialogRef, useValue: mockDialogRef },
        { provide: MAT_DIALOG_DATA, useValue: categoryData ? { category: categoryData } : null },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CategoryFormDialog);
    fixture.detectChanges();
  };

  const element = () => fixture.nativeElement as HTMLElement;
  const nameInput = () => element().querySelector('input')!;
  const button = (name: string) =>
    Array.from(element().querySelectorAll('button')).find(
      (candidate) => candidate.getAttribute('aria-label') === name || candidate.textContent.trim() === name,
    )!;
  const pressed = () =>
    Array.from(element().querySelectorAll('button[aria-pressed="true"]'), (chip) => chip.getAttribute('aria-label'));
  const enterName = async (name: string) => {
    nameInput().value = name;
    nameInput().dispatchEvent(new Event('input'));
    nameInput().dispatchEvent(new Event('blur'));
    await fixture.whenStable();
  };

  beforeEach(async () => {
    existingCategory = {
      id: 'cat-1',
      name: 'Hobbies',
      color: '#3f51b5',
      icon: 'palette',
      isDefault: false,
      isProtected: false,
      createdAt: 1000,
    };

    await setupComponent();
  });

  it('should start a new category without a name, on the first colour and icon', () => {
    expect(element().querySelector('h2')?.textContent).toContain('Add new category');
    expect(nameInput().value).toBe('');
    expect(pressed()).toEqual(['Select color #e91e63', 'Select icon category']);
    expect(button('Create category').disabled).toBe(true);
  });

  it('should close with the trimmed name and the chosen colour and icon', async () => {
    await enterName('  Gaming ');
    button('Select color #ff5722').click();
    button('Select icon sports_esports').click();
    await fixture.whenStable();
    expect(pressed()).toEqual(['Select color #ff5722', 'Select icon sports_esports']);

    button('Create category').click();

    expect(mockDialogRef.close).toHaveBeenCalledWith({ name: 'Gaming', color: '#ff5722', icon: 'sports_esports' });
  });

  it('should start from the category being edited', async () => {
    await setupComponent(existingCategory);

    expect(element().querySelector('h2')?.textContent).toContain('Edit category');
    expect(nameInput().value).toBe('Hobbies');
    expect(pressed()).toEqual(['Select color #3f51b5', 'Select icon palette']);

    button('Save changes').click();

    expect(mockDialogRef.close).toHaveBeenCalledWith({ name: 'Hobbies', color: '#3f51b5', icon: 'palette' });
  });

  it.each([
    ['an empty name', '', 'Category name is required'],
    ['a blank name', '   ', 'Category name is required'],
    ['a name over the limit', 'a'.repeat(CATEGORY_NAME_MAX_LENGTH + 1), 'Category name is too long'],
  ])('should not accept %s, and say why', async (_case, name, message) => {
    await enterName(name);

    expect(element().querySelector('mat-error')?.textContent.trim()).toBe(message);
    expect(button('Create category').disabled).toBe(true);
  });

  it('should accept a name at the limit', async () => {
    await enterName('a'.repeat(CATEGORY_NAME_MAX_LENGTH));

    expect(button('Create category').disabled).toBe(false);
  });

  it('should close without a category on cancel', () => {
    button('Cancel').click();

    expect(mockDialogRef.close).toHaveBeenCalledWith();
  });
});
