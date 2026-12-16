import { DOCUMENT } from '@angular/common';
import { Service, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { fromEvent, map, merge } from 'rxjs';

@Service()
export class OnlineStatusService {
  private readonly window = inject(DOCUMENT).defaultView ?? window;

  /** Whether the browser reports a network. It can say online on a captive network; requests then fail. */
  readonly online = toSignal(
    merge(
      fromEvent(this.window, 'online').pipe(map(() => true)),
      fromEvent(this.window, 'offline').pipe(map(() => false)),
    ),
    { initialValue: this.window.navigator.onLine },
  );
}
