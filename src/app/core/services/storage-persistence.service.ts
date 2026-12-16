import { Service, signal } from '@angular/core';
import type { StoragePersistenceState } from '../models/storage-persistence-state.type';

@Service()
export class StoragePersistenceService {
  private readonly stateValue = signal<StoragePersistenceState | undefined>(undefined);
  /** Whether the browser keeps this site's data when space runs low. Undefined until first read. */
  readonly state = this.stateValue.asReadonly();

  /** Reads the state at app start, and asks the browser to keep the data where asking shows no prompt. */
  async protect(): Promise<void> {
    if ((await this.refresh()) === 'not-persistent' && this.askingIsSilent()) await this.request();
  }

  /** Reads the state again without asking for anything; it can change while the app runs (installing it). */
  async refresh(): Promise<StoragePersistenceState> {
    let state: StoragePersistenceState = 'unsupported';
    try {
      const persisted = await this.storage()?.persisted?.();
      if (persisted !== undefined) state = persisted ? 'persistent' : 'not-persistent';
    } catch {
      // A browser that cannot answer is treated like one without the API.
    }
    this.stateValue.set(state);
    return state;
  }

  /** Asks the browser to keep the data. Firefox shows a permission prompt, so call it only from a tap. */
  async request(): Promise<StoragePersistenceState> {
    let granted = false;
    try {
      granted = (await this.storage()?.persist?.()) === true;
    } catch {
      // Refused; the state is read again below.
    }
    if (!granted) return this.refresh();
    this.stateValue.set('persistent');
    return 'persistent';
  }

  // The manager or its persist methods are missing in old Safari, in an insecure context and in jsdom.
  private storage(): Partial<StorageManager> | undefined {
    return navigator.storage;
  }

  // Chromium and WebKit grant or refuse persist() by their own heuristics without asking; Firefox asks
  // the user (MDN, StorageManager.persist() and "Storage quotas and eviction criteria"). Every Blink and
  // WebKit user agent names AppleWebKit and Gecko's never does, so an unknown engine counts as one that asks.
  private askingIsSilent(): boolean {
    return navigator.userAgent.includes('AppleWebKit');
  }
}
