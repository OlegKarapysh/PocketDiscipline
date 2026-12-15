import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoragePersistenceService } from './storage-persistence.service';

const CHROME =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36';
const SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0';

// A browser that keeps the data once persist() is granted, as real ones do.
function stubStorage(options: { persisted?: boolean; grants?: boolean } = {}) {
  let persisted = options.persisted ?? false;
  const storage = {
    persisted: vi.fn(() => Promise.resolve(persisted)),
    persist: vi.fn(() => {
      if (options.grants) persisted = true;
      return Promise.resolve(persisted);
    }),
  };
  Object.defineProperty(navigator, 'storage', { configurable: true, value: storage });
  return storage;
}

function stubUserAgent(userAgent: string): void {
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: userAgent });
}

describe('StoragePersistenceService', () => {
  let service: StoragePersistenceService;

  beforeEach(() => {
    service = TestBed.inject(StoragePersistenceService);
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'storage');
    Reflect.deleteProperty(navigator, 'userAgent');
  });

  it('has no state until it has been read', () => {
    stubStorage({ persisted: true });
    expect(service.state()).toBeUndefined();
  });

  describe('protect', () => {
    it.each([
      ['Chromium', CHROME],
      ['Safari', SAFARI],
    ])('asks %s, which decides without a prompt, and reports the grant', async (_engine, userAgent) => {
      stubUserAgent(userAgent);
      const storage = stubStorage({ grants: true });

      await service.protect();

      expect(storage.persist).toHaveBeenCalled();
      expect(service.state()).toBe('persistent');
    });

    it('reports the data as not kept when the browser refuses', async () => {
      stubUserAgent(CHROME);
      stubStorage({ grants: false });

      await service.protect();

      expect(service.state()).toBe('not-persistent');
    });

    it('never asks Firefox, which would show a permission prompt without a tap', async () => {
      stubUserAgent(FIREFOX);
      const storage = stubStorage({ grants: true });

      await service.protect();

      expect(storage.persist).not.toHaveBeenCalled();
      expect(service.state()).toBe('not-persistent');
    });

    it('does not ask again once the data is already kept', async () => {
      stubUserAgent(FIREFOX);
      const storage = stubStorage({ persisted: true });

      await service.protect();

      expect(storage.persist).not.toHaveBeenCalled();
      expect(service.state()).toBe('persistent');
    });

    it('reports unsupported where navigator.storage is missing', async () => {
      stubUserAgent(CHROME);

      await expect(service.protect()).resolves.toBeUndefined();
      expect(service.state()).toBe('unsupported');
    });

    it('reports unsupported where the storage manager has no persist()', async () => {
      stubUserAgent(SAFARI);
      Object.defineProperty(navigator, 'storage', { configurable: true, value: { estimate: vi.fn() } });

      await service.protect();

      expect(service.state()).toBe('unsupported');
    });

    it('reports unsupported when the browser cannot answer', async () => {
      stubUserAgent(CHROME);
      stubStorage().persisted.mockRejectedValue(new DOMException('Denied', 'SecurityError'));

      await expect(service.protect()).resolves.toBeUndefined();
      expect(service.state()).toBe('unsupported');
    });
  });

  describe('request', () => {
    it('reports the data as kept once the user allows it', async () => {
      stubUserAgent(FIREFOX);
      stubStorage({ grants: true });
      await service.protect();

      await expect(service.request()).resolves.toBe('persistent');
      expect(service.state()).toBe('persistent');
    });

    it('keeps reporting the data as not kept when the user declines', async () => {
      stubUserAgent(FIREFOX);
      stubStorage({ grants: false });

      await expect(service.request()).resolves.toBe('not-persistent');
      expect(service.state()).toBe('not-persistent');
    });

    it('re-reads the state when the request fails', async () => {
      stubUserAgent(FIREFOX);
      stubStorage().persist.mockRejectedValue(new Error('boom'));

      await expect(service.request()).resolves.toBe('not-persistent');
      expect(service.state()).toBe('not-persistent');
    });

    it('reports unsupported without throwing where the API is missing', async () => {
      await expect(service.request()).resolves.toBe('unsupported');
      expect(service.state()).toBe('unsupported');
    });
  });
});
