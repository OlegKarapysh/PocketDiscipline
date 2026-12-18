/** What Google Identity Services passes to a token client's callback. */
export interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  /** The scopes the user granted, space-separated. */
  scope?: string;
  error?: string;
}
