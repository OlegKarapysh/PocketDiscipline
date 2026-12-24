import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { DailyScoreRewardService } from './daily-score-reward.service';

describe('DailyScoreRewardService', () => {
  let service: DailyScoreRewardService;

  beforeEach(() => {
    service = TestBed.inject(DailyScoreRewardService);
  });

  it.each([
    { score: 10, previousStreak: 0, reward: 500, streak: 1 },
    { score: 9, previousStreak: 0, reward: 100, streak: 1 },
    { score: 9, previousStreak: 1, reward: 110, streak: 2 },
    { score: 10, previousStreak: 5, reward: 750, streak: 6 },
  ])(
    'pays $reward for a $score after a streak of $previousStreak, and makes the streak $streak',
    ({ score, previousStreak, reward, streak }) => {
      expect(service.rewardFor(score, previousStreak)).toBe(reward);
      expect(service.nextStreak(score, previousStreak)).toBe(streak);
    },
  );

  it.each([1, 8])('pays nothing for a %i and ends the streak', (score) => {
    expect(service.rewardFor(score, 5)).toBe(0);
    expect(service.nextStreak(score, 5)).toBe(0);
  });

  it('caps the bonus at double the base reward from ten days on, while the streak keeps growing', () => {
    expect(service.rewardFor(10, 10)).toBe(1000);
    expect(service.rewardFor(10, 25)).toBe(1000);
    expect(service.nextStreak(10, 25)).toBe(26);
  });
});
