import { Service } from '@angular/core';
import type { Transaction } from 'dexie';
import { FALLBACK_CATEGORY_ID, INITIAL_REWARD_CATEGORIES } from '../core/constants/initial-reward-categories.const';

type LegacyRow = Record<string, unknown>;

const CATEGORIZED_TABLES = ['rewards', 'withdrawals'];
const REPAIRED_TABLES = [...CATEGORIZED_TABLES, 'dailyTasks', 'dailyTaskCompletions'];
const FALLBACK_CATEGORY = INITIAL_REWARD_CATEGORIES.filter(({ id }) => id === FALLBACK_CATEGORY_ID);

/**
 * Repairs the rows that older app versions could store and that a backup restore refuses.
 *
 * - A reward or withdrawal of a category that is gone moves to General, as deleting the category does.
 *   General itself comes back if a row needs it and it is missing.
 * - A daily-task reward that is negative or not a number becomes zero. The app pays neither: the level
 *   stays impossible to complete until the task is edited.
 */
@Service()
export class RowRepairMigrationService {
  /**
   * Repairs the stored rows: once as the version 12 upgrade, and again before a backup that would be
   * refused, because a tab still running an older version goes on writing after the upgrade. The
   * transaction needs rewardCategories and every repaired table in its scope.
   */
  async migrate(tx: Transaction): Promise<void> {
    const categories = tx.table('rewardCategories');
    const categoryIds = new Set<unknown>(await categories.toCollection().primaryKeys());
    await Promise.all(
      REPAIRED_TABLES.map((table) =>
        tx
          .table<LegacyRow>(table)
          .toCollection()
          // Dexie writes nothing back for a row whose callback returns false.
          .modify((row) => this.repairRow(table, row, categoryIds)),
      ),
    );
    if (categoryIds.has(FALLBACK_CATEGORY_ID)) return;
    const moved = await Promise.all(
      CATEGORIZED_TABLES.map((table) => tx.table(table).where('categoryId').equals(FALLBACK_CATEGORY_ID).count()),
    );
    if (moved.some((count) => count > 0)) await categories.bulkAdd(FALLBACK_CATEGORY);
  }

  /** Repairs the detached tables of an older backup in place, exactly as `migrate` repairs stored ones. */
  repairTables(tables: Readonly<Record<string, unknown[]>>): void {
    const rowsOf = (table: string) => tables[table].filter((row) => this.isRow(row));
    const categoryIds = new Set(rowsOf('rewardCategories').map((category) => category['id']));
    for (const table of REPAIRED_TABLES) {
      for (const row of rowsOf(table)) this.repairRow(table, row, categoryIds);
    }
    if (categoryIds.has(FALLBACK_CATEGORY_ID)) return;
    if (CATEGORIZED_TABLES.some((table) => rowsOf(table).some((row) => row['categoryId'] === FALLBACK_CATEGORY_ID))) {
      tables['rewardCategories'].push(...structuredClone(FALLBACK_CATEGORY));
    }
  }

  // Says whether the row changed.
  private repairRow(table: string, row: LegacyRow, categoryIds: ReadonlySet<unknown>): boolean {
    switch (table) {
      case 'rewards':
      case 'withdrawals':
        if (categoryIds.has(row['categoryId'])) return false;
        row['categoryId'] = FALLBACK_CATEGORY_ID;
        return true;
      case 'dailyTaskCompletions':
        return this.repairReward(row, 'rewardEarned');
      case 'dailyTasks': {
        const difficulties = row['difficulties'];
        if (!Array.isArray(difficulties)) return false;
        return difficulties
          .filter((difficulty: unknown) => this.isRow(difficulty))
          .map((difficulty) => this.repairReward(difficulty, 'baseReward'))
          .includes(true);
      }
      default:
        return false;
    }
  }

  private repairReward(row: LegacyRow, field: string): boolean {
    const value = row[field];
    if (typeof value === 'number' && value >= 0) return false;
    row[field] = 0;
    return true;
  }

  private isRow(value: unknown): value is LegacyRow {
    return typeof value === 'object' && value !== null;
  }
}
