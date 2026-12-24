import type { JarReward } from './jar-reward.model';
import type { JarStatementRow } from './jar-statement-row.model';

// A statement row that paid a reward, as every deposit does.
export interface JarDeposit extends JarStatementRow {
  reward: JarReward;
}
