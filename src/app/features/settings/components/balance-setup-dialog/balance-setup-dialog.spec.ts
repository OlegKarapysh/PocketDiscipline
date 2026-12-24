import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { BalanceSetupDialog } from './balance-setup-dialog';

describe('BalanceSetupDialog', () => {
  let fixture: ComponentFixture<BalanceSetupDialog>;
  let close: ReturnType<typeof vi.fn>;

  const field = () => (fixture.nativeElement as HTMLElement).querySelector('input')!;
  const button = (label: string) =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).find(
      (candidate) => candidate.textContent.trim() === label,
    )!;
  const enter = async (amount: string) => {
    field().value = amount;
    field().dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };

  beforeEach(async () => {
    close = vi.fn();
    await TestBed.configureTestingModule({
      imports: [BalanceSetupDialog],
      providers: [
        { provide: MatDialogRef, useValue: { close } },
        { provide: MAT_DIALOG_DATA, useValue: 1200 },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(BalanceSetupDialog);
    await fixture.whenStable();
  });

  it('should start from the current balance', () => {
    button('Continue').click();

    expect(field().value).toBe('1200');
    expect(close).toHaveBeenCalledWith(1200);
  });

  it.each([0, 5000, 10_000_000])('should close with an entered balance of %i', async (amount) => {
    await enter(String(amount));

    button('Continue').click();

    expect(close).toHaveBeenCalledWith(amount);
  });

  it.each(['', '-1', '12.5', '10000001'])('should not accept a balance of "%s"', async (amount) => {
    await enter(amount);

    expect(button('Continue').disabled).toBe(true);
  });

  it('should close without a balance on cancel', async () => {
    await enter('5000');

    button('Cancel').click();

    expect(close).toHaveBeenCalledWith();
  });
});
