import { Service } from '@angular/core';
import type { Transaction } from 'dexie';
import { FALLBACK_CATEGORY_ID } from '../core/constants/initial-reward-categories.const';

type LegacyRow = Record<string, unknown>;

const REPAIRED_TABLES = ['rewards', 'withdrawals', 'dailyTasks', 'dailyTaskCompletions'];

@Service()
export class RowRepairMigrationService {
  /**
   * The version 12 upgrade: repairs the rows that older app versions could store and that a backup
   * restore refuses, so that every backup made from the database can be restored.
   */
  async migrate(tx: Transaction): Promise<void> {
    const categoryIds = new Set<unknown>(await tx.table('rewardCategories').toCollection().primaryKeys());
    await Promise.all(
      REPAIRED_TABLES.map((table) =>
        tx
          .table<LegacyRow>(table)
          .toCollection()
          // Dexie writes nothing back for a row whose callback returns false.
          .modify((row) => this.repairRow(table, row, categoryIds)),
      ),
    );
  }

  /**
   * Repairs one version 11 row of the given table in place, and says whether it changed. Backup restore
   * applies it to the detached rows of an older backup.
   *
   * - A reward or withdrawal of a category that is gone moves to General, as deleting the category does.
   * - A daily-task reward that is negative or not a number becomes zero. The app pays neither: the level
   *   stays impossible to complete until the task is edited.
   */
  repairRow(table: string, row: LegacyRow, categoryIds: ReadonlySet<unknown>): boolean {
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
