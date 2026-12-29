import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router, TitleStrategy, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppTitleStrategy } from './app-title-strategy';
import { routes } from './app.routes';
import { DataImportPage } from './features/backup/pages/data-import-page/data-import-page';
import { DailyScoresPage } from './features/daily-scores/pages/daily-scores-page';
import { TelegramImportPage } from './features/daily-scores/pages/telegram-import-page/telegram-import-page';
import { Dashboard } from './features/dashboard/dashboard';
import { GoalsPage } from './features/goals/pages/goals-page/goals-page';
import { JarImportPage } from './features/jar-import/pages/jar-import-page/jar-import-page';
import { PomodoroContainer } from './features/pomodoro/pomodoro-container/pomodoro-container';
import { CategoryManagement } from './features/rewards/components/category-management/category-management';
import { RewardsHub } from './features/rewards/pages/rewards-hub/rewards-hub';
import { Settings } from './features/settings/settings';
import { TasksPage } from './features/tasks/pages/tasks-page/tasks-page';

const PAGES: [url: string, page: Type<unknown>, title: string][] = [
  ['/dashboard', Dashboard, 'Today'],
  ['/tasks', TasksPage, 'Tasks'],
  ['/goals', GoalsPage, 'Goals'],
  ['/pomodoro', PomodoroContainer, 'Pomodoro'],
  ['/daily-scores', DailyScoresPage, 'Daily scores'],
  ['/rewards', RewardsHub, 'Rewards'],
  ['/rewards/categories', CategoryManagement, 'Reward categories'],
  ['/settings', Settings, 'Settings'],
  ['/settings/data-import', DataImportPage, 'Restore a backup'],
  ['/settings/jar-import', JarImportPage, 'Import jar statement'],
  ['/settings/telegram-import', TelegramImportPage, 'Import Telegram scores'],
];

describe('App routes', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), { provide: TitleStrategy, useExisting: AppTitleStrategy }],
    });
  });

  it('should open the dashboard from the root URL', async () => {
    const harness = await RouterTestingHarness.create('/');

    expect(TestBed.inject(Router).url).toBe('/dashboard');
    expect(harness.routeDebugElement?.componentInstance).toBeInstanceOf(Dashboard);
  });

  it.each(PAGES)('should show the page at %s with its heading as the browser title', async (url, page, title) => {
    const harness = await RouterTestingHarness.create(url);

    expect(TestBed.inject(Router).url).toBe(url);
    expect(harness.routeDebugElement?.componentInstance).toBeInstanceOf(page);
    expect(TestBed.inject(Title).getTitle()).toBe(`${title} · PocketDiscipline`);
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent.trim()).toBe(title);
  });

  it.each(['/nope', '/goals/nope', '/settings/nope', '/rewards/nope', '/pomodoro/nope'])(
    'should open the dashboard from the unknown URL %s',
    async (url) => {
      const harness = await RouterTestingHarness.create(url);

      expect(TestBed.inject(Router).url).toBe('/dashboard');
      expect(harness.routeDebugElement?.componentInstance).toBeInstanceOf(Dashboard);
    },
  );
});
