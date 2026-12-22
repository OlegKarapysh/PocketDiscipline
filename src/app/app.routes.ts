import { isDevMode } from '@angular/core';
import type { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', redirectTo: '/dashboard', pathMatch: 'full' },
  { path: 'dashboard', loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard) },
  {
    path: 'tasks',
    loadComponent: () => import('./features/tasks/pages/tasks-page/tasks-page').then((m) => m.TasksPage),
  },
  {
    path: 'goals',
    loadComponent: () => import('./features/goals/pages/goals-page/goals-page').then((m) => m.GoalsPage),
  },
  {
    path: 'pomodoro',
    loadChildren: () => import('./features/pomodoro/pomodoro.routes').then((m) => m.POMODORO_ROUTES),
  },
  {
    path: 'daily-scores',
    loadComponent: () => import('./features/daily-scores/pages/daily-scores-page').then((m) => m.DailyScoresPage),
  },
  { path: 'rewards', loadChildren: () => import('./features/rewards/rewards.routes').then((m) => m.REWARDS_ROUTES) },
  {
    path: 'settings',
    children: [
      { path: '', loadComponent: () => import('./features/settings/settings').then((m) => m.Settings) },
      {
        path: 'data-import',
        loadComponent: () =>
          import('./features/backup/pages/data-import-page/data-import-page').then((m) => m.DataImportPage),
      },
      {
        path: 'jar-import',
        loadComponent: () =>
          import('./features/jar-import/pages/jar-import-page/jar-import-page').then((m) => m.JarImportPage),
      },
      {
        path: 'telegram-import',
        loadComponent: () =>
          import('./features/daily-scores/pages/telegram-import-page/telegram-import-page').then(
            (m) => m.TelegramImportPage,
          ),
      },
    ],
  },
  ...(isDevMode()
    ? [
        {
          path: 'design-system',
          loadComponent: () => import('./features/design-system/design-system-page').then((m) => m.DesignSystemPage),
        },
      ]
    : []),
  // Last, so it only catches what nothing above matched.
  { path: '**', redirectTo: '/dashboard' },
];
