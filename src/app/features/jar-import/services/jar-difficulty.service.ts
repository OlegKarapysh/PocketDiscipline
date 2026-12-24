import { Service } from '@angular/core';
import type { JarDeposit } from '../models/jar-deposit.model';
import type { JarDifficultySpec } from '../models/jar-difficulty-spec.model';
import { capitalize } from '../text/capitalize';

const STANDARD_DIFFICULTY = 'Standard';
// Boundaries between reward tiers prefer round numbers: reps by fifty or ten, times by the minute.
const ROUND_COUNTS = [100, 50, 10, 5, 1];
const ROUND_SECONDS = [600, 300, 60, 30, 10, 5, 1];

interface Tier {
  base: number;
  rows: JarDeposit[];
  median: number;
}

@Service()
export class JarDifficultyService {
  /**
   * The difficulty of each of a task's rows, by row id: its level for a graded habit, its reward tier
   * for a measured exercise. Rows of one difficulty share one object.
   */
  difficultiesOf(rows: JarDeposit[]): Map<string, JarDifficultySpec> {
    const measured = rows.filter((row) => row.reward.measure !== null);
    return measured.length * 2 > rows.length ? this.tieredDifficulties(rows) : this.levelDifficulties(rows);
  }

  private levelDifficulties(rows: JarDeposit[]): Map<string, JarDifficultySpec> {
    const byLevel = new Map<string, JarDeposit[]>();
    for (const row of rows) {
      const level = row.reward.level ?? '';
      byLevel.set(level, [...(byLevel.get(level) ?? []), row]);
    }

    const specs = new Map<string, JarDifficultySpec>();
    for (const [level, levelRows] of byLevel) {
      const spec = {
        name: level ? capitalize(level) : STANDARD_DIFFICULTY,
        baseReward: Math.max(1, this.mostFrequent(levelRows.map((row) => row.reward.baseReward))),
        tiered: false,
      };
      for (const row of levelRows) specs.set(row.id, spec);
    }
    return specs;
  }

  private tieredDifficulties(rows: JarDeposit[]): Map<string, JarDifficultySpec> {
    const timed = rows.filter((row) => row.reward.kind === 'timed').length * 2 > rows.length;
    const measure = (row: JarDeposit) => row.reward.measure ?? 0;
    const tiers = this.findTiers(rows.filter((row) => row.reward.measure !== null && !row.reward.completed));
    if (tiers.length === 0) return this.levelDifficulties(rows);
    const bounds = this.findBounds(tiers, timed);

    const format = (value: number) =>
      timed ? `${String(Math.floor(value / 60))}:${String(value % 60).padStart(2, '0')}` : String(value);
    const range = (from: number, to: number) => (from === to ? format(from) : `${format(from)}–${format(to)}`);
    const specs = tiers.map((tier, i): JarDifficultySpec => {
      const measures = tier.rows.map(measure);
      const from = i === 0 ? Math.min(...measures) : bounds[i - 1];
      let name: string;
      if (tiers.length === 1) name = range(from, Math.max(...measures));
      else if (i === tiers.length - 1) name = `${format(from)}+`;
      else name = from < bounds[i] ? range(from, bounds[i] - 1) : `Under ${format(bounds[i])}`;
      return { name, baseReward: Math.max(1, tier.base), tiered: true };
    });

    return new Map(
      rows.map((row) => {
        const i =
          row.reward.measure === null
            ? this.nearestTier(tiers, row.reward.baseReward)
            : bounds.filter((bound) => bound <= measure(row)).length;
        return [row.id, specs[i]];
      }),
    );
  }

  // Reward tiers, lowest first. Bases within 1 ₴ of each other are one tier (the bonus was rounded
  // when it was paid). A tier needs two rows, and a higher tier must be a longer or bigger effort:
  // that keeps one-off prices and mistyped bonuses from becoming difficulties of their own.
  private findTiers(rows: JarDeposit[]): Tier[] {
    const counts = new Map<number, number>();
    for (const row of rows) counts.set(row.reward.baseReward, (counts.get(row.reward.baseReward) ?? 0) + 1);

    const clusters: { base: number; bases: number[] }[] = [];
    for (const [base] of [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])) {
      const cluster = clusters.find((c) => Math.abs(c.base - base) <= 1);
      if (cluster) cluster.bases.push(base);
      else clusters.push({ base, bases: [base] });
    }

    const candidates = clusters
      .map(({ base, bases }) => {
        const tierRows = rows.filter((row) => bases.includes(row.reward.baseReward));
        return { base, rows: tierRows, median: this.median(tierRows.map((row) => row.reward.measure ?? 0)) };
      })
      .sort((a, b) => b.rows.length - a.rows.length || a.base - b.base);

    const accepted: Tier[] = [];
    for (const tier of candidates) {
      if (tier.rows.length < 2) continue;
      const monotone = accepted.every((a) => a.median !== tier.median && a.base < tier.base === a.median < tier.median);
      if (monotone) accepted.push(tier);
    }
    if (accepted.length === 0 && candidates.length > 0) accepted.push(candidates[0]);
    return accepted.sort((a, b) => a.base - b.base);
  }

  // Where each tier ends: the measurement that misfiles the fewest rows of two neighbouring tiers,
  // the roundest of those, rising from one boundary to the next.
  private findBounds(tiers: Tier[], timed: boolean): number[] {
    const roundness = timed ? ROUND_SECONDS : ROUND_COUNTS;
    const bounds: number[] = [];
    for (let i = 0; i + 1 < tiers.length; i++) {
      const lower = tiers[i].rows.map((row) => row.reward.measure ?? 0);
      const upper = tiers[i + 1].rows.map((row) => row.reward.measure ?? 0);
      const from = i === 0 ? Math.min(...lower) + 1 : bounds[i - 1] + 1;
      const to = Math.max(from, ...upper);

      let best = { bound: from, misfiled: Infinity, roundness: Infinity };
      for (let bound = from; bound <= to; bound++) {
        const misfiled = lower.filter((m) => m >= bound).length + upper.filter((m) => m < bound).length;
        const round = roundness.findIndex((unit) => bound % unit === 0);
        if (misfiled < best.misfiled || (misfiled === best.misfiled && round < best.roundness)) {
          best = { bound, misfiled, roundness: round };
        }
      }
      bounds.push(best.bound);
    }
    return bounds;
  }

  private nearestTier(tiers: Tier[], base: number): number {
    let nearest = 0;
    tiers.forEach((tier, i) => {
      if (Math.abs(tier.base - base) < Math.abs(tiers[nearest].base - base)) nearest = i;
    });
    return nearest;
  }

  private mostFrequent(values: number[]): number {
    const counts = new Map<number, number>();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  }

  private median(values: number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }
}
