import { signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { By } from '@angular/platform-browser';
import { Subject, throwError } from 'rxjs';
import { DailyScoresPage } from './daily-scores-page';
import { DailyScoresService } from '../services/daily-scores.service';
import { ScoresChart } from '../components/scores-chart/scores-chart';
import { ScoresStats } from '../components/scores-stats/scores-stats';
import { ClockService } from '../../../core/services/clock.service';
import { CURRENT_USER_ID } from '../../../core/models/user.model';
import type { DailyScore } from '../../../core/models/daily-score.model';
import type { DbService } from '../../../database/db.service';
import { SnackBarService } from '../../../shared/services/snack-bar.service';
import { PeriodFilter } from '../../../shared/components/period-filter/period-filter';
import { openEmptyDb } from '../../../shared/testing/empty-db';

const scored = (date: string, score: number, streakAtThisDay = 0): DailyScore => ({
  date,
  score,
  rewardEarned: 0,
  streakAtThisDay,
  createdAt: 0,
});

describe('DailyScoresPage', () => {
  let fixture: ComponentFixture<DailyScoresPage>;
  let db: DbService;
  let service: DailyScoresService;
  let snackBar: { show: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  const today = signal('');

  const element = () => fixture.nativeElement as HTMLElement;
  const scoreButton = (score: number) =>
    element().querySelector<HTMLButtonElement>(`button[aria-label="Score ${score}"]`)!;
  const message = () => element().querySelector('.success-message')?.textContent.trim();
  const readonlyScore = () => element().querySelector('.readonly-score-num')?.textContent;
  const chart = () => fixture.debugElement.query(By.directive(ScoresChart)).componentInstance as ScoresChart;
  const stats = () => fixture.debugElement.query(By.directive(ScoresStats)).componentInstance as ScoresStats;
  const chartedDates = () =>
    chart()
      .scores()
      .map((score) => score.date);

  const spinner = () => element().querySelector('.loading-container');
  const loaded = () =>
    vi.waitFor(async () => {
      await fixture.whenStable();
      expect(spinner()).toBeNull();
    });
  const open = async () => {
    fixture = TestBed.createComponent(DailyScoresPage);
    fixture.detectChanges();
    await loaded();
  };
  const save = async (score: number) => {
    scoreButton(score).click();
    await fixture.whenStable();
    element().querySelector<HTMLButtonElement>('.submit-button')!.click();
  };
  const setToday = (year: number, month: number, day: number) => {
    vi.setSystemTime(new Date(year, month - 1, day, 12));
    today.set([year, month, day].map((part) => String(part).padStart(2, '0')).join('-'));
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setToday(2026, 9, 30);
    snackBar = { show: vi.fn(), error: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [DailyScoresPage],
      providers: [
        { provide: ClockService, useValue: { today } },
        { provide: SnackBarService, useValue: snackBar },
      ],
    }).compileComponents();

    db = await openEmptyDb();
    await db.users.add({ id: CURRENT_USER_ID, name: 'User', balance: 1000, createdAt: 0, updatedAt: 0 });
    service = TestBed.inject(DailyScoresService);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('should show a score already set for today, and the last seven days', async () => {
    await db.dailyScores.bulkAdd([
      scored('2026-09-23', 3),
      scored('2026-09-24', 6),
      scored('2026-09-29', 9, 1),
      scored('2026-09-30', 10, 2),
    ]);

    await open();

    expect(readonlyScore()).toBe('10');
    expect(chartedDates()).toEqual(['2026-09-24', '2026-09-29', '2026-09-30']);
    expect([chart().startDate(), chart().endDate()]).toEqual(['2026-09-24', '2026-09-30']);
    expect(stats().periodLabel()).toBe('7 days');
    expect(stats().latestScore()?.date).toBe('2026-09-30');
  });

  it('should ask for a score when there is none for today', async () => {
    await open();

    expect(readonlyScore()).toBeUndefined();
    expect(scoreButton(10)).not.toBeNull();
    expect(stats().latestScore()).toBeNull();
  });

  it('should show another period, keeping a score picked but not saved yet', async () => {
    await db.dailyScores.bulkAdd([scored('2026-08-10', 8), scored('2026-09-29', 10, 1)]);
    await open();
    scoreButton(8).click();
    await fixture.whenStable();

    fixture.debugElement
      .query(By.directive(PeriodFilter))
      .triggerEventHandler('filterChange', { preset: 'custom', startDate: '2026-08-01', endDate: '2026-08-15' });
    // Rendered before the read ends, so a spinner in place of the page would show.
    fixture.detectChanges();
    expect(spinner()).toBeNull();

    await vi.waitFor(() => {
      expect(chartedDates()).toEqual(['2026-08-10']);
    });
    expect(stats().periodLabel()).toBe('08/01 – 08/15');
    expect(stats().latestScore()?.date).toBe('2026-09-29');
    expect(scoreButton(8).getAttribute('aria-pressed')).toBe('true');
  });

  it('should keep the period chosen last when an earlier one is read more slowly', async () => {
    await open();
    const [slow, fast] = [new Subject<DailyScore[]>(), new Subject<DailyScore[]>()];
    vi.spyOn(service, 'getScoresInRange').mockReturnValueOnce(slow).mockReturnValueOnce(fast);
    const filter = fixture.debugElement.query(By.directive(PeriodFilter));
    filter.triggerEventHandler('filterChange', { preset: 'custom', startDate: '2026-07-01', endDate: '2026-07-31' });
    filter.triggerEventHandler('filterChange', { preset: 'custom', startDate: '2026-08-01', endDate: '2026-08-31' });

    fast.next([scored('2026-08-10', 8)]);
    slow.next([scored('2026-07-10', 7)]);
    await fixture.whenStable();

    expect(chartedDates()).toEqual(['2026-08-10']);
  });

  it('should say nothing about a failed read once the user has left the page', async () => {
    const todayScore = new Subject<DailyScore | undefined>();
    vi.spyOn(service, 'getTodayScore').mockReturnValue(todayScore);
    fixture = TestBed.createComponent(DailyScoresPage);
    await fixture.whenStable();

    fixture.destroy();
    todayScore.error(new Error('Database error'));

    expect(snackBar.show).not.toHaveBeenCalled();
  });

  it('should show a spinner in place of the page until the scores arrive', async () => {
    const todayScore = new Subject<DailyScore | undefined>();
    vi.spyOn(service, 'getTodayScore').mockReturnValue(todayScore);
    fixture = TestBed.createComponent(DailyScoresPage);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(spinner()).not.toBeNull();
    expect(element().querySelector('.page-grid')).toBeNull();

    todayScore.next(undefined);
    todayScore.complete();
    await loaded();

    expect(element().querySelector('.page-grid')).not.toBeNull();
  });

  it('should save a high score, say what it earned and show it as set', async () => {
    await db.dailyScores.add(scored('2026-09-29', 9, 1));
    await open();

    await save(10);

    await vi.waitFor(() => {
      expect(readonlyScore()).toBe('10');
    });
    const stored = await db.dailyScores.get('2026-09-30');
    expect(stored).toMatchObject({ score: 10, streakAtThisDay: 2 });
    expect(message()).toBe(`Score saved. You earned ${stored?.rewardEarned} ₴. High-score streak: 2`);
    expect((await db.users.get(CURRENT_USER_ID))?.balance).toBe(1000 + stored!.rewardEarned);
  });

  it('should encourage the user when the score earns nothing', async () => {
    await open();

    await save(7);

    await vi.waitFor(() => {
      expect(message()).toBe('Score saved. Aim for a 9 or 10 tomorrow to earn rewards.');
    });
    expect((await db.users.get(CURRENT_USER_ID))?.balance).toBe(1000);
  });

  it('should show a spinner while the score is being saved', async () => {
    vi.spyOn(service, 'saveTodayScore').mockReturnValue(new Promise(() => undefined));
    await open();

    await save(10);
    await fixture.whenStable();

    expect(spinner()).not.toBeNull();
  });

  it('should tell the user when the score cannot be saved, and let them try again', async () => {
    const error = new Error('Database error');
    vi.spyOn(service, 'saveTodayScore').mockRejectedValue(error);
    await open();

    await save(10);

    await vi.waitFor(() => {
      expect(snackBar.error).toHaveBeenCalledWith(error, 'Could not save your score.');
    });
    await loaded();
    expect(scoreButton(10)).not.toBeNull();
    expect(message()).toBeUndefined();
  });

  it('should tell the user when the scores cannot be loaded', async () => {
    vi.spyOn(service, 'getTodayScore').mockReturnValue(throwError(() => new Error('Database error')));

    await open();

    expect(snackBar.show).toHaveBeenCalledWith('Could not load your scores.');
  });

  it('should tell the user when another period cannot be loaded, and keep the page working', async () => {
    await db.dailyScores.add(scored('2026-08-10', 8));
    await open();
    const filter = fixture.debugElement.query(By.directive(PeriodFilter));
    vi.spyOn(service, 'getScoresInRange').mockReturnValueOnce(throwError(() => new Error('Database error')));

    filter.triggerEventHandler('filterChange', { preset: 'custom', startDate: '2026-08-01', endDate: '2026-08-15' });
    expect(snackBar.show).toHaveBeenCalledWith('Could not load your scores.');

    filter.triggerEventHandler('filterChange', { preset: 'custom', startDate: '2026-08-02', endDate: '2026-08-15' });
    await vi.waitFor(() => {
      expect(chartedDates()).toEqual(['2026-08-10']);
    });
  });

  it('should drop the message of an earlier score when the next one cannot be saved', async () => {
    await open();
    await save(7);
    await vi.waitFor(() => {
      expect(message()).toContain('Score saved.');
    });
    setToday(2026, 10, 1);
    await vi.waitFor(() => {
      expect(readonlyScore()).toBeUndefined();
    });
    await loaded();
    vi.spyOn(service, 'saveTodayScore').mockRejectedValue(new Error('Database error'));

    await save(10);
    await vi.waitFor(() => {
      expect(snackBar.error).toHaveBeenCalled();
    });
    await loaded();

    expect(message()).toBeUndefined();
  });

  it('should show no latest score once a week has passed without one', async () => {
    await db.dailyScores.add(scored('2026-09-30', 10, 1));
    await open();
    expect(stats().latestScore()?.date).toBe('2026-09-30');

    setToday(2026, 10, 10);

    await vi.waitFor(() => {
      expect(stats().latestScore()).toBeNull();
    });
  });

  it('should ask for a new score, over a period that moved, when the day changes', async () => {
    await db.dailyScores.bulkAdd([scored('2026-09-24', 6), scored('2026-09-30', 10, 1)]);
    await open();
    expect(readonlyScore()).toBe('10');

    setToday(2026, 10, 1);

    await vi.waitFor(() => {
      expect(chart().endDate()).toBe('2026-10-01');
      expect(chartedDates()).toEqual(['2026-09-30']);
    });
    expect(readonlyScore()).toBeUndefined();
    expect(scoreButton(10).getAttribute('aria-pressed')).toBe('false');
  });
});
