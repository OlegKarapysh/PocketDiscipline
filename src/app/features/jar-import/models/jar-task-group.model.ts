import type { JarDeposit } from './jar-deposit.model';

export interface JarTaskGroup {
  title: string;
  rows: JarDeposit[];
}
