import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { PomodoroRewardsDialog } from './pomodoro-rewards-dialog';
import { EngagementType } from '../../../../core/models/engagement-type.enum';
import { SnackBarService } from '../../../../shared/services/snack-bar.service';
import { PomodoroRewardRateService } from '../../services/pomodoro-reward-rate.service';

describe('PomodoroRewardsDialog', () => {
  let fixture: ComponentFixture<PomodoroRewardsDialog>;
  let saveRatesMock: ReturnType<typeof vi.fn>;
  let snackBarMock: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let closeMock: ReturnType<typeof vi.fn>;

  const inputs = () =>
    fixture.debugElement.queryAll(By.css('input')).map((input) => input.nativeElement as HTMLInputElement);
  const saveButton = () => fixture.debugElement.query(By.css('.save-button')).nativeElement as HTMLButtonElement;
  const type = (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
  };

  beforeEach(async () => {
    saveRatesMock = vi.fn().mockResolvedValue(undefined);
    snackBarMock = { show: vi.fn(), error: vi.fn() };
    closeMock = vi.fn();

    await TestBed.configureTestingModule({
      imports: [PomodoroRewardsDialog],
      providers: [
        { provide: PomodoroRewardRateService, useValue: { saveRates: saveRatesMock } },
        { provide: SnackBarService, useValue: snackBarMock },
        { provide: MatDialogRef, useValue: { close: closeMock } },
        { provide: MAT_DIALOG_DATA, useValue: { [EngagementType.WORK]: 100, [EngagementType.STUDY]: 125 } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PomodoroRewardsDialog);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('should show the current work and study rates', () => {
    expect(inputs().map((input) => input.value)).toEqual(['100', '125']);
  });

  it('should save the edited rates and close', async () => {
    const [work, study] = inputs();
    type(work, '90');
    type(study, '150');

    saveButton().click();
    await fixture.whenStable();

    expect(saveRatesMock).toHaveBeenCalledWith({ [EngagementType.WORK]: 90, [EngagementType.STUDY]: 150 });
    expect(snackBarMock.show).toHaveBeenCalledWith('Pomodoro rewards saved.');
    expect(closeMock).toHaveBeenCalled();
  });

  it('should save only the rate that was edited, as another tab may have saved the other one', async () => {
    type(inputs()[0], '90');

    saveButton().click();
    await fixture.whenStable();

    expect(saveRatesMock).toHaveBeenCalledWith({ [EngagementType.WORK]: 90 });
  });

  it.each([
    ['a work rate of zero', 0, '0', 'Work reward must be at least 1 ₴'],
    ['a work rate with a fraction', 0, '12.5', 'Work reward must be a whole number of hryvnias'],
    ['no work rate', 0, '', 'Work reward is required'],
    ['a study rate of zero', 1, '0', 'Study reward must be at least 1 ₴'],
    ['no study rate', 1, '', 'Study reward is required'],
  ])('should not save %s, and say why', async (_case, field, value, message) => {
    type(inputs()[field], value);
    await fixture.whenStable();

    const errors = fixture.debugElement.queryAll(By.css('mat-error'));
    expect(errors.map((error) => (error.nativeElement as HTMLElement).textContent.trim())).toEqual([message]);
    expect(saveButton().disabled).toBe(true);
    saveButton().click();
    await fixture.whenStable();
    expect(saveRatesMock).not.toHaveBeenCalled();
    expect(closeMock).not.toHaveBeenCalled();
  });

  it('should close without saving when the user cancels', () => {
    type(inputs()[0], '90');

    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'))
      .find((button) => button.textContent.includes('Cancel'))!
      .click();

    expect(closeMock).toHaveBeenCalled();
    expect(saveRatesMock).not.toHaveBeenCalled();
  });

  it('should not save again while a save is still running', async () => {
    let finish!: () => void;
    saveRatesMock.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );

    saveButton().click();
    fixture.detectChanges();
    expect(saveButton().disabled).toBe(true);
    saveButton().click();
    finish();

    await vi.waitFor(() => {
      expect(saveButton().disabled).toBe(false);
    });
    expect(saveRatesMock).toHaveBeenCalledTimes(1);
  });

  it('should report a failed save and stay open to try again', async () => {
    const failure = new Error('disk full');
    saveRatesMock.mockRejectedValue(failure);

    saveButton().click();
    await fixture.whenStable();

    expect(snackBarMock.error).toHaveBeenCalledWith(failure, 'Failed to save pomodoro rewards.');
    expect(closeMock).not.toHaveBeenCalled();
    fixture.detectChanges();
    expect(saveButton().disabled).toBe(false);
  });
});
