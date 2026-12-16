import { DOCUMENT } from '@angular/common';
import { Service, inject } from '@angular/core';
import { DRIVE_FILE_SCOPE, GIS_SCRIPT_URL, GOOGLE_CLIENT_ID } from '../constants/google-drive.const';
import { DriveError } from '../models/drive-error.model';
import type { GoogleOAuth2 } from '../models/google-oauth2.model';
import type { GoogleTokenResponse } from '../models/google-token-response.model';

type TokenClient = ReturnType<GoogleOAuth2['initTokenClient']>;

// Renew a minute early, so a token never expires between the check and the request that uses it.
const EXPIRY_MARGIN_S = 60;
// Bound disconnect when GIS never answers a revoke call (blocked or dropped network).
const REVOKE_TIMEOUT_MS = 10_000;

@Service()
export class GoogleAuthService {
  private readonly document = inject(DOCUMENT);
  private loading?: Promise<void>;
  private client?: TokenClient;
  // Memory only (FR-006): never written to storage, a log or an error.
  private held?: { accessToken: string; expiresAt: number };
  private pending?: Promise<string>;
  private settle?: { resolve: (token: string) => void; reject: (error: DriveError) => void };

  /**
   * Adds Google's sign-in script, once. Call it only after the user opted in (FR-003): from the Connect
   * tap, or when a Drive control renders on a device that is already connected. Rejects as `offline` when
   * the script cannot load; the next call tries again.
   */
  load(): Promise<void> {
    this.loading ??= new Promise<void>((resolve, reject) => {
      const script = this.document.createElement('script');
      const fail = () => {
        script.remove();
        this.loading = undefined;
        reject(new DriveError('offline'));
      };
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.addEventListener('load', () => {
        if (this.oauth2()) resolve();
        else fail();
      });
      script.addEventListener('error', fail);
      this.document.head.appendChild(script);
    });
    return this.loading;
  }

  /**
   * Resolves with a valid access token, asking Google only when none is held. Call it first in a tap
   * handler, before any `await`: a browser opens Google's window only straight from a tap. With `hint`
   * (the connected email) Google normally answers without asking again. One request at a time; a second
   * call while one is open shares it. Rejects with a `DriveError`: `cancelled` when the user closed the
   * window, `blocked` when it could not open, `denied` when access was declined or the scope unticked.
   */
  token(hint?: string): Promise<string> {
    if (this.held && Date.now() < this.held.expiresAt) return Promise.resolve(this.held.accessToken);
    if (this.pending) return this.pending;
    this.pending = new Promise<string>((resolve, reject) => {
      this.settle = { resolve, reject };
    });
    const pending = this.pending;
    if (this.oauth2()) {
      this.startRequest(hint);
    } else {
      // On the first connect the script loads after the tap, so the browser may block the window: the
      // caller then gets `blocked` and asks for another tap.
      this.load()
        .then(() => {
          this.startRequest(hint);
        })
        .catch((error: unknown) => {
          this.finish(error instanceof DriveError ? error : new DriveError('offline'));
        });
    }
    return pending;
  }

  /** Forgets the token, after Drive refused it or on disconnect. */
  dropToken(): void {
    this.held = undefined;
  }

  /** Asks Google to withdraw every scope the user granted this app. Resolves whether Google confirmed it. */
  revoke(accessToken: string): Promise<boolean> {
    const oauth2 = this.oauth2();
    if (!oauth2) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (successful: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(successful);
      };
      const timer = setTimeout(() => {
        done(false);
      }, REVOKE_TIMEOUT_MS);
      try {
        oauth2.revoke(accessToken, (response) => {
          done(response?.successful === true);
        });
      } catch {
        done(false);
      }
    });
  }

  private oauth2(): GoogleOAuth2 | undefined {
    return this.document.defaultView?.google?.accounts?.oauth2;
  }

  private tokenClient(): TokenClient | undefined {
    this.client ??= this.oauth2()?.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: DRIVE_FILE_SCOPE,
      include_granted_scopes: false,
      callback: (response) => {
        this.receive(response);
      },
      error_callback: (error) => {
        const kind =
          error.type === 'popup_closed' ? 'cancelled' : error.type === 'popup_failed_to_open' ? 'blocked' : 'failed';
        this.finish(new DriveError(kind));
      },
    });
    return this.client;
  }

  private startRequest(hint?: string): void {
    try {
      const client = this.tokenClient();
      if (!client) {
        this.finish(new DriveError('failed'));
        return;
      }
      client.requestAccessToken(hint ? { prompt: '', login_hint: hint } : { prompt: 'select_account' });
    } catch {
      this.finish(new DriveError('failed'));
    }
  }

  private receive(response: GoogleTokenResponse): void {
    if (!this.settle) return;
    const accessToken = response.access_token;
    if (response.error || !accessToken || !this.oauth2()?.hasGrantedAllScopes(response, DRIVE_FILE_SCOPE)) {
      this.finish(new DriveError('denied'));
      return;
    }
    const expiresIn = Number(response.expires_in);
    if (Number.isFinite(expiresIn) && expiresIn > EXPIRY_MARGIN_S) {
      this.held = { accessToken, expiresAt: Date.now() + (expiresIn - EXPIRY_MARGIN_S) * 1000 };
    }
    this.finish(undefined, accessToken);
  }

  private finish(error: DriveError | undefined, accessToken?: string): void {
    const settle = this.settle;
    this.pending = undefined;
    this.settle = undefined;
    if (accessToken !== undefined) settle?.resolve(accessToken);
    else settle?.reject(error ?? new DriveError('failed'));
  }
}
