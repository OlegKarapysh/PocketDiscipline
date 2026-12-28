import { Component, inject } from '@angular/core';

import { MatTabsModule } from '@angular/material/tabs';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatDialog } from '@angular/material/dialog';
import { RewardStore } from '../../components/reward-store/reward-store';
import { WithdrawalLedger } from '../../components/withdrawal-ledger/withdrawal-ledger';
import { SpendingAnalytics } from '../../components/spending-analytics/spending-analytics';
import { QuickSpendDialog } from '../../components/quick-spend-dialog/quick-spend-dialog';
import { PageHeader } from '../../../../shared/components/page-header/page-header';

@Component({
  selector: 'app-rewards-hub',
  templateUrl: './rewards-hub.html',
  styleUrl: './rewards-hub.scss',
  imports: [
    MatTabsModule,
    MatButtonModule,
    MatIconModule,
    PageHeader,
    RewardStore,
    WithdrawalLedger,
    SpendingAnalytics,
  ],
})
export class RewardsHub {
  private readonly dialog = inject(MatDialog);

  openQuickSpend(): void {
    this.dialog.open(QuickSpendDialog, { width: '400px' });
  }
}
