import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { describe, it, expect, vi } from 'vitest';
import { ConfirmDialog } from './confirm-dialog';
import type { ConfirmDialogData } from './confirm-dialog-data.model';

describe('ConfirmDialog', () => {
  let fixture: ComponentFixture<ConfirmDialog>;
  let close: ReturnType<typeof vi.fn>;

  const element = () => fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    Array.from(element().querySelectorAll('button')).find((candidate) => candidate.textContent.trim() === label);

  const open = async (data: Partial<ConfirmDialogData> = {}) => {
    close = vi.fn();
    await TestBed.configureTestingModule({
      imports: [ConfirmDialog],
      providers: [
        { provide: MatDialogRef, useValue: { close } },
        {
          provide: MAT_DIALOG_DATA,
          useValue: { title: 'Delete goal', message: 'Are you sure you want to delete it?', ...data },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ConfirmDialog);
    fixture.detectChanges();
  };

  it('should show the title and the message', async () => {
    await open();

    expect(element().querySelector('h2')?.textContent).toBe('Delete goal');
    expect(element().querySelector('mat-dialog-content')?.textContent.trim()).toBe(
      'Are you sure you want to delete it?',
    );
  });

  it('should close with true on the confirm button and with false on the cancel button', async () => {
    await open({ confirmText: 'Yes, delete', cancelText: 'No, keep' });

    button('Yes, delete')!.click();
    expect(close).toHaveBeenLastCalledWith(true);

    button('No, keep')!.click();
    expect(close).toHaveBeenLastCalledWith(false);
  });

  it('should call the buttons Confirm and Cancel unless told otherwise', async () => {
    await open();

    button('Confirm')!.click();
    expect(close).toHaveBeenLastCalledWith(true);

    button('Cancel')!.click();
    expect(close).toHaveBeenLastCalledWith(false);
  });

  it.each([
    [true, true],
    [false, false],
    [undefined, false],
  ])(
    'should mark only the confirm button of a destructive action (isDestructive: %s)',
    async (isDestructive, marked) => {
      await open({ isDestructive });

      expect(button('Confirm')!.classList.contains('destructive')).toBe(marked);
      expect(button('Cancel')!.classList.contains('destructive')).toBe(false);
    },
  );
});
