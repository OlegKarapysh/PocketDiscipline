import { DOCUMENT } from '@angular/common';
import { Service, inject, signal } from '@angular/core';
import { DRIVE_CONNECTION_STORAGE_KEY } from '../constants/google-drive.const';
import type { DriveConnection } from '../models/drive-connection.model';

@Service()
export class DriveConnectionService {
  private readonly storage = (inject(DOCUMENT).defaultView ?? window).localStorage;
  private readonly value = signal(this.read());

  /** The Google account this device backs up to, or undefined when Drive is not connected here. */
  readonly connection = this.value.asReadonly();

  /** Remembers the connection on this device, outside the database, so backups never carry it. */
  save(connection: DriveConnection): void {
    this.storage.setItem(DRIVE_CONNECTION_STORAGE_KEY, JSON.stringify(connection));
    this.value.set(connection);
  }

  /** Forgets the connection on this device. */
  clear(): void {
    this.storage.removeItem(DRIVE_CONNECTION_STORAGE_KEY);
    this.value.set(undefined);
  }

  // A value that does not parse or has no email is removed, so it cannot linger as a half connection.
  private read(): DriveConnection | undefined {
    const raw = this.storage.getItem(DRIVE_CONNECTION_STORAGE_KEY);
    if (raw === null) return undefined;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = undefined;
    }
    if (typeof parsed === 'object' && parsed !== null) {
      const { email, displayName, connectedAt } = parsed as Partial<Record<keyof DriveConnection, unknown>>;
      if (typeof email === 'string' && email !== '') {
        return {
          email,
          displayName: typeof displayName === 'string' ? displayName : '',
          connectedAt: typeof connectedAt === 'number' ? connectedAt : 0,
        };
      }
    }
    this.storage.removeItem(DRIVE_CONNECTION_STORAGE_KEY);
    return undefined;
  }
}
