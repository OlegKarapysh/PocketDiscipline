import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScoresStats } from './scores-stats';
import type { DailyScore } from '../../../../core/models/daily-score.model';

describe('ScoresStats', () => {
  let fixture: ComponentFixture<ScoresStats>;

  const average = () => shown('.stat-value:not(.streak)');
  const streak = () => shown('.stat-value.streak');
  const shown = (selector: string) =>
    (fixture.nativeElement as HTMLElement).querySelector(selector)?.textContent.trim();
  const score = (date: string, value: number, streakAtThisDay = 0): DailyScore => ({
    date,
    score: value,
    rewardEarned: 0,
    streakAtThisDay,
    createdAt: 1,
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 7, 1, 12));
    await TestBed.configureTestingModule({
      imports: [ScoresStats],
    }).compileComponents();

    fixture = TestBed.createComponent(ScoresStats);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should show a dash for the average, and a streak of 0, when there are no scores', () => {
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Average score (7 days)');
    expect(average()).toBe('-');
    expect(streak()).toBe('0');
  });

  it('should name the period the average covers', () => {
    fixture.componentRef.setInput('periodLabel', '10/01 – 10/15');
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Average score (10/01 – 10/15)');
  });

  it('should round the average to 1 decimal place', () => {
    fixture.componentRef.setInput('scores', [score('2026-07-01', 10), score('2026-07-02', 8), score('2026-07-03', 8)]);
    fixture.detectChanges();

    expect(average()).toBe('8.7');
  });

  it('should show the score itself as the average of a single score', () => {
    fixture.componentRef.setInput('scores', [score('2026-07-01', 6)]);
    fixture.detectChanges();

    expect(average()).toBe('6');
  });

  it.each([
    ['today', '2026-08-01', '5'],
    ['yesterday', '2026-07-31', '5'],
    ['two days ago', '2026-07-30', '0'],
  ])('should show the streak of a latest score from %s (%s) as %s', (_when, date, expected) => {
    fixture.componentRef.setInput('latestScore', score(date, 10, 5));
    fixture.detectChanges();

    expect(streak()).toBe(expected);
  });
});
