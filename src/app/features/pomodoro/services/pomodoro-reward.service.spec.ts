import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { EngagementType } from '../../../core/models/engagement-type.enum';
import { openEmptyDb } from '../../../shared/testing/empty-db';
import { PomodoroRewardRateService } from './pomodoro-reward-rate.service';
import { PomodoroRewardService } from './pomodoro-reward.service';

describe('PomodoroRewardService', () => {
  const rates = { [EngagementType.WORK]: 100, [EngagementType.STUDY]: 125 };
  let service: PomodoroRewardService;

  beforeEach(async () => {
    await openEmptyDb();
    service = TestBed.inject(PomodoroRewardService);
  });

  it.each([
    { minutes: 14, work: 0, study: 0 },
    { minutes: 15, work: 50, study: 62 },
    { minutes: 24, work: 50, study: 62 },
    { minutes: 25, work: 100, study: 125 },
    { minutes: 49, work: 100, study: 125 },
    { minutes: 50, work: 200, study: 250 },
    { minutes: 79, work: 200, study: 250 },
    { minutes: 80, work: 300, study: 375 },
    { minutes: 120, work: 300, study: 375 },
  ])('pays $work for $minutes minutes of work and $study for study', ({ minutes, work, study }) => {
    expect(service.rewardAt(rates, minutes, EngagementType.WORK)).toBe(work);
    expect(service.rewardAt(rates, minutes, EngagementType.STUDY)).toBe(study);
  });

  it('pays the rate that is stored now', async () => {
    await TestBed.inject(PomodoroRewardRateService).saveRates({ ...rates, [EngagementType.WORK]: 40 });

    expect(await service.currentReward(50, EngagementType.WORK)).toBe(80);
    expect(await service.currentReward(50, EngagementType.STUDY)).toBe(250);
  });
});
