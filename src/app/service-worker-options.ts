import { isDevMode } from '@angular/core';
import { SwRegistrationOptions } from '@angular/service-worker';

export class ServiceWorkerOptions extends SwRegistrationOptions {
  override enabled = !isDevMode();
  override registrationStrategy = 'registerWhenStable:30000';
}
