import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { JarDeposit } from '../models/jar-deposit.model';
import type { JarReward } from '../models/jar-reward.model';
import { JarDifficultyService } from './jar-difficulty.service';

// The rules are in specs/010-jar-import: FR-009 and the edge cases of spec.md, and "From rows to tasks and
// difficulties" in research.md.
describe('JarDifficultyService', () => {
  let service: JarDifficultyService;

  const deposit = (id: string, reward: Partial<JarReward>): JarDeposit => ({
    id,
    line: 1,
    category: 'deposit',
    completedAt: 0,
    date: '2026-09-01',
    amount: reward.baseReward ?? 0,
    reward: {
      kind: 'graded',
      text: '',
      label: 'habit',
      level: null,
      measure: null,
      score: null,
      engagement: null,
      sessions: null,
      bonus: 0,
      baseReward: 100,
      shifted: false,
      completed: false,
      ...reward,
    },
  });
  // One row per [measure, base reward].
  const measured = (kind: 'counted' | 'timed', rows: [measure: number, baseReward: number][]) =>
    rows.map(([measure, baseReward], index) => deposit(`${kind}-${index}`, { kind, measure, baseReward }));
  const difficulties = (rows: JarDeposit[]) => {
    const specs = service.difficultiesOf(rows);
    return rows.map((row) => {
      const spec = specs.get(row.id);
      return `${spec?.name}: ${spec?.baseReward}`;
    });
  };

  beforeEach(() => {
    service = TestBed.inject(JarDifficultyService);
  });

  describe('a graded habit', () => {
    it('should have one difficulty per level, "Standard" for rows without one', () => {
      const rows = [
        deposit('a', { level: 'light', baseReward: 50 }),
        deposit('b', { baseReward: 100 }),
        deposit('c', { level: 'light', baseReward: 50 }),
      ];

      expect(difficulties(rows)).toEqual(['Light: 50', 'Standard: 100', 'Light: 50']);
    });

    it('should pay what a level was paid most often', () => {
      const light = [60, 55, 60].map((baseReward, index) => deposit(`l${index}`, { level: 'light', baseReward }));
      const hard = [200, 150, 150].map((baseReward, index) => deposit(`h${index}`, { level: 'hard', baseReward }));

      expect(difficulties([...light, ...hard])).toEqual([
        'Light: 60',
        'Light: 60',
        'Light: 60',
        'Hard: 150',
        'Hard: 150',
        'Hard: 150',
      ]);
    });

    it('should pay at least 1 ₴', () => {
      expect(difficulties([deposit('a', { baseReward: 0 })])).toEqual(['Standard: 1']);
    });

    it('should stay graded when only half of its rows have a measurement', () => {
      const rows = [deposit('a', { kind: 'counted', measure: 1, baseReward: 100 }), deposit('b', { baseReward: 100 })];

      expect(difficulties(rows)).toEqual(['Standard: 100', 'Standard: 100']);
    });
  });

  describe('a measured exercise', () => {
    it('should have one difficulty per reward tier, named by its range', () => {
      const rows = measured('counted', [
        [11, 50],
        [19, 50],
        [20, 100],
        [29, 100],
        [30, 150],
        [40, 150],
      ]);

      expect(difficulties(rows)).toEqual([
        '11–19: 50',
        '11–19: 50',
        '20–29: 100',
        '20–29: 100',
        '30+: 150',
        '30+: 150',
      ]);
    });

    it('should put the boundary at the roundest measurement between two tiers', () => {
      const rows = measured('counted', [
        [11, 50],
        [15, 50],
        [22, 100],
        [29, 100],
      ]);

      expect(difficulties(rows)).toEqual(['11–19: 50', '11–19: 50', '20+: 100', '20+: 100']);
    });

    it('should name times as minutes and seconds, with boundaries at round times', () => {
      const rows = measured('timed', [
        [100, 50],
        [140, 50],
        [155, 100],
        [175, 100],
        [185, 150],
        [200, 150],
      ]);

      expect(difficulties(rows)).toEqual([
        '1:40–2:29: 50',
        '1:40–2:29: 50',
        '2:30–2:59: 100',
        '2:30–2:59: 100',
        '3:00+: 150',
        '3:00+: 150',
      ]);
    });

    it('should round a boundary between times to minutes, not to hundreds of seconds', () => {
      const rows = measured('timed', [
        [85, 50],
        [88, 50],
        [125, 100],
        [130, 100],
      ]);

      expect(difficulties(rows)).toEqual(['1:25–1:59: 50', '1:25–1:59: 50', '2:00+: 100', '2:00+: 100']);
    });

    it('should order the tiers by reward, whichever was done more often', () => {
      const rows = measured('counted', [
        [22, 100],
        [25, 100],
        [29, 100],
        [11, 50],
        [15, 50],
      ]);

      expect(difficulties(rows)).toEqual(['20+: 100', '20+: 100', '20+: 100', '11–19: 50', '11–19: 50']);
    });

    it('should name a single tier by what was measured in it', () => {
      const range = measured('counted', [
        [10, 50],
        [14, 50],
      ]);
      const same = measured('counted', [
        [12, 50],
        [12, 50],
      ]);

      expect(difficulties(range)).toEqual(['10–14: 50', '10–14: 50']);
      expect(difficulties(same)).toEqual(['12: 50', '12: 50']);
    });

    it('should count rewards within 1 ₴ of each other as one tier, paid as the most frequent of them', () => {
      const rows = measured('counted', [
        [10, 51],
        [12, 50],
        [14, 50],
        [20, 100],
        [25, 100],
      ]);

      expect(difficulties(rows)).toEqual(['10–19: 50', '10–19: 50', '10–19: 50', '20+: 100', '20+: 100']);
    });

    it('should file a row paid unlike any tier by its measurement', () => {
      const rows = measured('counted', [
        [11, 50],
        [15, 50],
        [22, 100],
        [29, 100],
        [27, 200],
      ]);

      expect(difficulties(rows).at(-1)).toBe('20+: 100');
    });

    it('should not make a tier of a higher effort that was paid less', () => {
      const rows = measured('counted', [
        [10, 50],
        [12, 50],
        [14, 50],
        [20, 100],
        [22, 100],
        [24, 100],
        [30, 75],
        [32, 75],
      ]);

      expect(new Set(difficulties(rows))).toEqual(new Set(['10–19: 50', '20+: 100']));
    });

    it('should not make a tier of milestones', () => {
      const milestones = [
        deposit('m1', { kind: 'counted', measure: 50, baseReward: 3000, completed: true }),
        deposit('m2', { kind: 'counted', measure: 60, baseReward: 3000, completed: true }),
      ];
      const rows = measured('counted', [
        [11, 50],
        [15, 50],
        [22, 100],
        [29, 100],
      ]);

      expect(difficulties([...rows, ...milestones]).at(-1)).toBe('20+: 100');
    });

    it('should file a row without a measurement under the nearest reward, the lower of two as near', () => {
      const rows = [
        ...measured('counted', [
          [11, 50],
          [15, 50],
          [22, 100],
          [29, 100],
        ]),
        deposit('near-100', { kind: 'counted', baseReward: 90 }),
        deposit('between', { kind: 'counted', baseReward: 75 }),
      ];

      expect(difficulties(rows).slice(-2)).toEqual(['20+: 100', '11–19: 50']);
    });
  });
});
