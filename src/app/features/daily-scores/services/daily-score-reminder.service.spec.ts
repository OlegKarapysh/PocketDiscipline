import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import { DailyScoreReminderSettingService } from './daily-score-reminder-setting.service';
import { DailyScoreReminderService } from './daily-score-reminder.service';
import { DailyScoresService } from './daily-scores.service';
import { BrowserNotificationService } from '../../../core/services/browser-notification.service';
import type { DailyScore } from '../../../core/models/daily-score.model';

describe('DailyScoreReminderService', () => {
  let service: DailyScoreReminderService;
  let notificationsMock: {
    requestPermission: ReturnType<typeof vi.fn>;
    show: ReturnType<typeof vi.fn>;
  };
  let dailyScoresMock: {
    getTodayScore: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    vi.useFakeTimers();

    notificationsMock = {
      requestPermission: vi.fn().mockResolvedValue(true),
      show: vi.fn(),
    };
    dailyScoresMock = {
      getTodayScore: vi.fn().mockReturnValue(of(undefined)),
    };

    TestBed.configureTestingModule({
      providers: [
        DailyScoreReminderService,
        { provide: BrowserNotificationService, useValue: notificationsMock },
        { provide: DailyScoresService, useValue: dailyScoresMock },
      ],
    });

    service = TestBed.inject(DailyScoreReminderService);
  });

  afterEach(() => {
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('should not ask for the notification permission', () => {
    service.scheduleDailyReminder();

    expect(notificationsMock.requestPermission).not.toHaveBeenCalled();
  });

  it('should schedule reminder and trigger notification at 21:30 when score is not set', async () => {
    vi.setSystemTime(new Date(2026, 7, 28, 10, 0, 0));
    dailyScoresMock.getTodayScore.mockReturnValue(of(undefined));

    service.scheduleDailyReminder();
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    await vi.advanceTimersByTimeAsync(11.5 * 60 * 60 * 1000);

    expect(notificationsMock.show).toHaveBeenCalledWith(
      'Pocket Discipline',
      expect.objectContaining({ body: 'Time to set your daily score!', page: 'daily-scores' }),
    );
  });

  it('should schedule reminder but not trigger notification when score is already recorded', async () => {
    vi.setSystemTime(new Date(2026, 7, 28, 10, 0, 0));

    const mockScore: DailyScore = {
      date: '2026-08-28',
      score: 10,
      rewardEarned: 500,
      streakAtThisDay: 1,
      createdAt: Date.now(),
    };
    dailyScoresMock.getTodayScore.mockReturnValue(of(mockScore));

    service.scheduleDailyReminder();

    await vi.advanceTimersByTimeAsync(11.5 * 60 * 60 * 1000);

    expect(notificationsMock.show).not.toHaveBeenCalled();
  });

  it('should stay silent while the reminder is turned off, and come back once it is on again', async () => {
    const setting = TestBed.inject(DailyScoreReminderSettingService);
    vi.setSystemTime(new Date(2026, 7, 28, 10, 0, 0));
    service.scheduleDailyReminder();

    setting.setEnabled(false);
    await vi.advanceTimersByTimeAsync(11.5 * 60 * 60 * 1000);
    expect(notificationsMock.show).not.toHaveBeenCalled();

    setting.setEnabled(true);
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    expect(notificationsMock.show).toHaveBeenCalledTimes(1);
  });

  it('should roll the reminder to the next day when scheduled after 21:30', async () => {
    vi.setSystemTime(new Date(2026, 7, 28, 22, 0, 0));

    service.scheduleDailyReminder();

    // 21:30 has passed today, so nothing should fire before tomorrow's 21:30 (23.5h away).
    await vi.advanceTimersByTimeAsync(23 * 60 * 60 * 1000);
    expect(notificationsMock.show).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(notificationsMock.show).toHaveBeenCalledTimes(1);
  });

  it('should re-arm itself after firing', async () => {
    vi.setSystemTime(new Date(2026, 7, 28, 10, 0, 0));

    service.scheduleDailyReminder();
    await vi.advanceTimersByTimeAsync(11.5 * 60 * 60 * 1000);
    expect(notificationsMock.show).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    expect(notificationsMock.show).toHaveBeenCalledTimes(2);
  });

  it('should log and keep the schedule alive when the score lookup fails', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.setSystemTime(new Date(2026, 7, 28, 10, 0, 0));
    dailyScoresMock.getTodayScore.mockImplementation(() => {
      throw new Error('db down');
    });

    service.scheduleDailyReminder();
    await vi.advanceTimersByTimeAsync(11.5 * 60 * 60 * 1000);

    expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to check today score for notification', expect.any(Error));
    expect(notificationsMock.show).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
  });
});
