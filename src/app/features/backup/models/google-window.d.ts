import type { GoogleOAuth2 } from './google-oauth2.model';

// Google's script defines window.google when it loads (contracts/google-access.md); nothing in the app does.
declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GoogleOAuth2 } };
  }
}
