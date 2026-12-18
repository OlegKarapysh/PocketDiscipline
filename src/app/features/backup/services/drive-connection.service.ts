import { DOCUMENT } from '@angular/common';
import { Service, inject, signal } from '@angular/core';
import { DRIVE_CONNECTION_STORAGE_KEY } from '../constants/google-drive.const';
import type { DriveConnection } from '../models/drive-connection.model';

@Service()
export class DriveConnectionService {
  private readonly document = inject(DOCUMENT);
  private readonly value = signal(this.read());

  /** The Google account this device backs up to, or undefined when Drive is not connected here. */
  readonly connection = this.value.asReadonly();

  /** Remembers the connection on this device, outside the database, so backups never carry it. */
  save(connection: DriveConnection): void {
    try {
      this.storage()?.setItem(DRIVE_CONNECTION_STORAGE_KEY, JSON.stringify(connection));
    } catch {
      // Restricted or full storage keeps the connection for the current session without failing DI or connect.
    }
    this.value.set(connection);
  }

  /** Forgets the connection on this device. */
  clear(): void {
    try {
      this.storage()?.removeItem(DRIVE_CONNECTION_STORAGE_KEY);
    } catch {
      // Always clear in-memory state even if storage removal is blocked (FR-016).
    }
    this.value.set(undefined);
  }

  private storage(): Storage | undefined {
    try {
      return (this.document.defaultView ?? window).localStorage;
    } catch {
      return undefined;
    }
  }

  // A value that does not parse or has no email is removed, so it cannot linger as a half connection.
  private read(): DriveConnection | undefined {
    const storage = this.storage();
    let raw: string | null;
    try {
      raw = storage?.getItem(DRIVE_CONNECTION_STORAGE_KEY) ?? null;
    } catch {
      return undefined;
    }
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
    try {
      storage?.removeItem(DRIVE_CONNECTION_STORAGE_KEY);
    } catch {
      // Ignore cleanup failures when storage is restricted.
    }
    return undefined;
  }
}
