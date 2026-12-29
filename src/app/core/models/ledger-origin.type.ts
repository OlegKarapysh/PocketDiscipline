import type { LedgerEntry } from './ledger-entry.model';

export type LedgerOrigin = Pick<LedgerEntry, 'source' | 'sourceId' | 'title' | 'date'>;
