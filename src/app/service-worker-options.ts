import { isDevMode } from '@angular/core';
import { SwRegistrationOptions } from '@angular/service-worker';

// A class because `SwRegistrationOptions` is one: linting rejects an object literal in its place.
export class ServiceWorkerOptions extends SwRegistrationOptions {
  override enabled = !isDevMode();
  override registrationStrategy = 'registerWhenStable:30000';
}
