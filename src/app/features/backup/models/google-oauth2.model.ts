import type { GoogleTokenResponse } from './google-token-response.model';

/** The part of Google Identity Services' token model (`google.accounts.oauth2`) this app uses. */
export interface GoogleOAuth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    include_granted_scopes?: boolean;
    callback: (response: GoogleTokenResponse) => void;
    error_callback: (error: { type: string }) => void;
  }): { requestAccessToken(overrides?: { prompt?: string; login_hint?: string }): void };
  hasGrantedAllScopes(response: GoogleTokenResponse, scope: string): boolean;
  revoke(accessToken: string, done: (response?: { successful?: boolean }) => void): void;
}
