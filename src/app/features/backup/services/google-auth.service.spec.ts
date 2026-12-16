import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DRIVE_FILE_SCOPE, GIS_SCRIPT_URL, GOOGLE_CLIENT_ID } from '../constants/google-drive.const';
import { DriveError } from '../models/drive-error.model';
import type { GoogleOAuth2 } from '../models/google-oauth2.model';
import { GoogleAuthService } from './google-auth.service';

type TokenClientConfig = Parameters<GoogleOAuth2['initTokenClient']>[0];

describe('GoogleAuthService', () => {
  let service: GoogleAuthService;
  let config: TokenClientConfig | undefined;
  let requests: { prompt?: string; login_hint?: string }[];
  let oauth2: GoogleOAuth2 & { revoke: ReturnType<typeof vi.fn> };

  const scripts = () => Array.from(document.querySelectorAll<HTMLScriptElement>(`script[src="${GIS_SCRIPT_URL}"]`));
  // jsdom never fetches a script, so the test plays Google's part: define the library, then fire load.
  const finishLoading = () => {
    window.google = { accounts: { oauth2 } };
    scripts().at(-1)?.dispatchEvent(new Event('load'));
  };
  const loaded = async () => {
    const loading = service.load();
    finishLoading();
    await loading;
  };
  const grant = (token = 'token-1', expiresIn = 3600, scope = DRIVE_FILE_SCOPE) => {
    config?.callback({ access_token: token, expires_in: expiresIn, scope });
  };
  const failure = (promise: Promise<unknown>) =>
    promise.then(
      () => undefined,
      (error: unknown) => (error instanceof DriveError ? error.kind : error),
    );

  beforeEach(() => {
    config = undefined;
    requests = [];
    oauth2 = {
      initTokenClient: vi.fn((created: TokenClientConfig) => {
        config = created;
        return {
          requestAccessToken: (overrides?: { prompt?: string; login_hint?: string }) => {
            requests.push(overrides ?? {});
          },
        };
      }),
      hasGrantedAllScopes: (response, scope) => (response.scope ?? '').split(' ').includes(scope),
      revoke: vi.fn((_token: string, done: (response: { successful: boolean }) => void) => {
        done({ successful: true });
      }),
    };
    service = TestBed.inject(GoogleAuthService);
  });
  afterEach(() => {
    for (const script of scripts()) script.remove();
    delete window.google;
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  describe('loading the script', () => {
    it('adds one async script only when asked, however often it is asked', async () => {
      expect(scripts()).toHaveLength(0);
      const first = service.load();
      const second = service.load();
      expect(scripts()).toHaveLength(1);
      expect(scripts()[0].async).toBe(true);
      finishLoading();
      await expect(Promise.all([first, second])).resolves.toBeDefined();
      await service.load();
      expect(scripts()).toHaveLength(1);
    });

    it('rejects as offline when the script fails, and tries again on the next call', async () => {
      const first = service.load();
      scripts()[0].dispatchEvent(new Event('error'));
      expect(await failure(first)).toBe('offline');
      const second = service.load();
      expect(scripts()).toHaveLength(1);
      finishLoading();
      await expect(second).resolves.toBeUndefined();
    });

    it('rejects as offline when the script loads without defining the library', async () => {
      const loading = service.load();
      scripts()[0].dispatchEvent(new Event('load'));
      expect(await failure(loading)).toBe('offline');
    });

    it('creates the token client with the client ID, only the drive.file scope, and no extra granted scopes', async () => {
      await loaded();
      void service.token();
      expect(config).toMatchObject({
        client_id: GOOGLE_CLIENT_ID,
        scope: DRIVE_FILE_SCOPE,
        include_granted_scopes: false,
      });
    });
  });

  describe('requesting a token', () => {
    it('asks Google synchronously, choosing the account when there is no hint', async () => {
      await loaded();
      const token = service.token();
      expect(requests).toEqual([expect.objectContaining({ prompt: 'select_account' })]);
      grant();
      await expect(token).resolves.toBe('token-1');
    });

    it('passes no prompt and the connected email as a hint when renewing', async () => {
      await loaded();
      void service.token('ada@example.com');
      expect(requests).toEqual([{ prompt: '', login_hint: 'ada@example.com' }]);
    });

    it('loads the script first when it is not there yet', async () => {
      const token = service.token();
      expect(scripts()).toHaveLength(1);
      expect(requests).toHaveLength(0);
      finishLoading();
      await vi.waitFor(() => {
        expect(requests).toHaveLength(1);
      });
      grant();
      await expect(token).resolves.toBe('token-1');
    });

    it('reuses a valid token without asking Google again', async () => {
      await loaded();
      const first = service.token();
      grant();
      await first;
      await expect(service.token('ada@example.com')).resolves.toBe('token-1');
      expect(requests).toHaveLength(1);
    });

    it('treats a token as expired a minute before Google says it expires', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 0, 1, 12));
      await loaded();
      const first = service.token();
      grant('token-1', 3600);
      await first;
      vi.setSystemTime(new Date(2026, 0, 1, 12, 58, 59));
      await expect(service.token()).resolves.toBe('token-1');
      expect(requests).toHaveLength(1);
      vi.setSystemTime(new Date(2026, 0, 1, 12, 59, 1));
      const renewed = service.token('ada@example.com');
      expect(requests).toHaveLength(2);
      grant('token-2');
      await expect(renewed).resolves.toBe('token-2');
    });

    it('shares one request between callers while it is open', async () => {
      await loaded();
      const first = service.token();
      const second = service.token();
      expect(requests).toHaveLength(1);
      grant();
      await expect(Promise.all([first, second])).resolves.toEqual(['token-1', 'token-1']);
    });

    it.each([
      ['popup_closed', 'cancelled'],
      ['popup_failed_to_open', 'blocked'],
      ['unknown', 'failed'],
    ])('maps the window outcome %s to %s and asks again next time', async (type, kind) => {
      await loaded();
      const token = service.token();
      config?.error_callback({ type });
      expect(await failure(token)).toBe(kind);
      void service.token();
      expect(requests).toHaveLength(2);
    });

    it('treats a declined consent as denied', async () => {
      await loaded();
      const token = service.token();
      config?.callback({ error: 'access_denied' });
      expect(await failure(token)).toBe('denied');
    });

    it('treats a token without the drive.file scope as denied and keeps no token', async () => {
      await loaded();
      const token = service.token();
      grant('token-1', 3600, 'openid');
      expect(await failure(token)).toBe('denied');
      void service.token();
      expect(requests).toHaveLength(2);
    });

    it('forgets the token when it is dropped', async () => {
      await loaded();
      const first = service.token();
      grant();
      await first;
      service.dropToken();
      void service.token();
      expect(requests).toHaveLength(2);
    });

    it('keeps the token out of browser storage', async () => {
      await loaded();
      const token = service.token();
      grant('secret-token-value');
      await token;
      const values = [localStorage, sessionStorage].flatMap((storage) =>
        Array.from({ length: storage.length }, (_, index) => storage.getItem(storage.key(index) ?? '')),
      );
      expect(values.join(' ')).not.toContain('secret-token-value');
    });

    it('rejects as failed and recovers when initTokenClient throws after loading', async () => {
      vi.mocked(oauth2.initTokenClient).mockImplementationOnce(() => {
        throw new Error('Missing required parameter client_id');
      });
      const first = service.token();
      finishLoading();
      expect(await failure(first)).toBe('failed');
      const second = service.token();
      expect(requests).toHaveLength(1);
      grant('token-2');
      await expect(second).resolves.toBe('token-2');
    });

    it('rejects as failed and recovers when initTokenClient throws synchronously', async () => {
      await loaded();
      vi.mocked(oauth2.initTokenClient).mockImplementationOnce(() => {
        throw new Error('Invalid client');
      });
      expect(await failure(service.token())).toBe('failed');
      const retry = service.token();
      expect(requests).toHaveLength(1);
      grant('token-2');
      await expect(retry).resolves.toBe('token-2');
    });

    it('rejects as offline when loading the script fails during token()', async () => {
      const token = service.token();
      scripts()[0].dispatchEvent(new Event('error'));
      expect(await failure(token)).toBe('offline');
    });

    it('ignores unsolicited callbacks and does not cache non-finite expiry', async () => {
      await loaded();
      const first = service.token();
      grant('token-1', Number.POSITIVE_INFINITY);
      await expect(first).resolves.toBe('token-1');
      // Unsolicited callback while no request is pending must not populate cache.
      grant('unsolicited-token', 3600);
      const second = service.token();
      expect(requests).toHaveLength(2);
      grant('token-2', 3600);
      await expect(second).resolves.toBe('token-2');
    });
  });

  describe('revoking', () => {
    it.each([true, false])('reports whether Google confirmed: %s', async (successful) => {
      await loaded();
      oauth2.revoke.mockImplementation((_token: string, done: (response?: { successful?: boolean }) => void) => {
        done({ successful });
      });
      await expect(service.revoke('token-1')).resolves.toBe(successful);
      expect(oauth2.revoke).toHaveBeenCalledWith('token-1', expect.any(Function));
    });

    it('reports not revoked when the library is not loaded', async () => {
      await expect(service.revoke('token-1')).resolves.toBe(false);
    });

    it('reports not revoked when GIS throws or passes no response', async () => {
      await loaded();
      oauth2.revoke.mockImplementationOnce(() => {
        throw new Error('blocked');
      });
      await expect(service.revoke('token-1')).resolves.toBe(false);

      oauth2.revoke.mockImplementationOnce((_token: string, done: (response?: { successful?: boolean }) => void) => {
        done(undefined);
      });
      await expect(service.revoke('token-1')).resolves.toBe(false);
    });

    it('reports not revoked when GIS never invokes the revoke callback', async () => {
      vi.useFakeTimers();
      await loaded();
      oauth2.revoke.mockImplementation(() => undefined);
      const revoking = service.revoke('token-1');
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(revoking).resolves.toBe(false);
    });
  });
});
