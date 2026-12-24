import type { JarReward } from './jar-reward.model';
import type { JarStatementRow } from './jar-statement-row.model';

export interface JarDeposit extends JarStatementRow {
  reward: JarReward;
}
