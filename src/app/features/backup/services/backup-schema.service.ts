import { Service, inject } from '@angular/core';
import { getInitialGoals } from '../../../core/constants/initial-goals.const';
import { INITIAL_REWARD_CATEGORIES } from '../../../core/constants/initial-reward-categories.const';
import { DailyTaskOrderMigrationService } from '../../../database/daily-task-order-migration.service';
import { MoneyRoundingMigrationService } from '../../../database/money-rounding-migration.service';
import { LedgerReconciliationService } from '../../../database/ledger-reconciliation.service';
import { RowRepairMigrationService } from '../../../database/row-repair-migration.service';
import { LEDGER_ADJUSTMENT_TITLE } from '../../../core/ledger/ledger-adjustment-title.const';
import type { BackupData } from '../models/backup-data.type';
import { BackupImportError } from '../models/backup-import-error.model';
import { isRow } from '../validation/is-row';

@Service()
export class BackupSchemaService {
  private readonly moneyRounding = inject(MoneyRoundingMigrationService);
  private readonly taskOrder = inject(DailyTaskOrderMigrationService);
  private readonly rowRepair = inject(RowRepairMigrationService);
  private readonly ledgerReconciliation = inject(LedgerReconciliationService);

  upgrade(source: BackupData, from: number, to: number): BackupData {
    const data = structuredClone(source);
    const transforms: Readonly<Partial<Record<number, () => void>>> = {
      1: () => {
        data['goals'] = getInitialGoals();
      },
      2: () => {
        data['dailyTasks'] = [];
      },
      3: () => {
        data['dailyScores'] = [];
      },
      4: () => {
        data['pomodoroSessions'] = [];
      },
      5: () => {
        data['dailyTaskCompletions'] = [];
      },
      6: () => undefined,
      7: () => {
        data['withdrawals'] = [];
        data['rewards'] = [];
        data['rewardCategories'] = structuredClone([...INITIAL_REWARD_CATEGORIES]);
      },
      8: () => {
        for (const [table, rows] of Object.entries(data))
          for (const row of rows) if (isRow(row)) this.moneyRounding.roundRow(table, row);
      },
      9: () => {
        // Source validation has already proved every daily task is a row.
        const tasks = data['dailyTasks'].filter(isRow);
        this.taskOrder.orderRows(tasks);
        data['dailyTasks'] = tasks;
      },
      10: () => {
        data['pomodoroRewardRates'] = [];
      },
      11: () => {
        this.rowRepair.repairTables(data);
      },
      12: () => {
        data['ledger'] = [];
        this.ledgerReconciliation.reconcileTables(data, LEDGER_ADJUSTMENT_TITLE.EARLIER_RECORDS);
      },
    };
    if (!Number.isInteger(from) || from < 1 || from > to)
      throw new BackupImportError('unsupported-version', 'This backup schema is not supported.');
    for (let schema = from; schema < to; schema++) {
      const transform = transforms[schema];
      if (!transform)
        throw new BackupImportError(
          'unsupported-version',
          'A required backup upgrade is unavailable. Update the app first.',
        );
      transform();
    }
    return data;
  }
}
