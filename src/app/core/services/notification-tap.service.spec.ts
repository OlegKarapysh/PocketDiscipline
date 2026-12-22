import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { SwPush } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationTapService } from './notification-tap.service';

describe('NotificationTapService', () => {
  let notificationClicks: Subject<{ action: string; notification: NotificationOptions & { title: string } }>;
  let router: Router;

  const tap = (data?: unknown) => {
    notificationClicks.next({ action: '', notification: { title: 'Pocket Discipline', data } });
  };

  beforeEach(async () => {
    notificationClicks = new Subject();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'tasks', children: [] },
          { path: 'daily-scores', children: [] },
        ]),
        { provide: SwPush, useValue: { notificationClicks } },
      ],
    });
    router = TestBed.inject(Router);
    await router.navigateByUrl('/tasks');
    TestBed.inject(NotificationTapService).watch();
  });

  it('should open the page the tapped notification is about', async () => {
    tap({ page: 'daily-scores' });

    await vi.waitFor(() => {
      expect(router.url).toBe('/daily-scores');
    });
  });

  it.each([undefined, null, {}, { page: 42 }])('should stay on the page when the data is %j', (data) => {
    const navigate = vi.spyOn(router, 'navigateByUrl');

    tap(data);

    expect(navigate).not.toHaveBeenCalled();
    expect(router.url).toBe('/tasks');
  });
});
