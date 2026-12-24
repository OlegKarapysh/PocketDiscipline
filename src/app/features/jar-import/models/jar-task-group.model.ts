import type { JarDeposit } from './jar-deposit.model';

// The deposits that become completions of one daily task.
export interface JarTaskGroup {
  title: string;
  rows: JarDeposit[];
}
