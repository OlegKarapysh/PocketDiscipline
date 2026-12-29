import type { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', redirectTo: '/dashboard', pathMatch: 'full' },
  {
    path: 'dashboard',
    title: 'Today',
    loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard),
  },
  {
    path: 'tasks',
    title: 'Tasks',
    loadComponent: () => import('./features/tasks/pages/tasks-page/tasks-page').then((m) => m.TasksPage),
  },
  {
    path: 'goals',
    title: 'Goals',
    loadComponent: () => import('./features/goals/pages/goals-page/goals-page').then((m) => m.GoalsPage),
  },
  {
    path: 'pomodoro',
    loadChildren: () => import('./features/pomodoro/pomodoro.routes').then((m) => m.POMODORO_ROUTES),
  },
  {
    path: 'daily-scores',
    title: 'Daily scores',
    loadComponent: () => import('./features/daily-scores/pages/daily-scores-page').then((m) => m.DailyScoresPage),
  },
  { path: 'rewards', loadChildren: () => import('./features/rewards/rewards.routes').then((m) => m.REWARDS_ROUTES) },
  {
    path: 'settings',
    children: [
      {
        path: '',
        title: 'Settings',
        loadComponent: () => import('./features/settings/settings').then((m) => m.Settings),
      },
      {
        path: 'data-import',
        title: 'Restore a backup',
        loadComponent: () =>
          import('./features/backup/pages/data-import-page/data-import-page').then((m) => m.DataImportPage),
      },
      {
        path: 'jar-import',
        title: 'Import jar statement',
        loadComponent: () =>
          import('./features/jar-import/pages/jar-import-page/jar-import-page').then((m) => m.JarImportPage),
      },
      {
        path: 'telegram-import',
        title: 'Import Telegram scores',
        loadComponent: () =>
          import('./features/daily-scores/pages/telegram-import-page/telegram-import-page').then(
            (m) => m.TelegramImportPage,
          ),
      },
    ],
  },
  // A build-time constant, unlike isDevMode(): it keeps the gallery's code out of a production build. In other
  // builds it exists only once @angular/core has loaded, so reading it unguarded could throw.
  ...(typeof ngDevMode === 'undefined' || ngDevMode
    ? [
        {
          path: 'design-system',
          title: 'Design system',
          loadComponent: () => import('./features/design-system/design-system-page').then((m) => m.DesignSystemPage),
        },
      ]
    : []),
  { path: '**', redirectTo: '/dashboard' },
];
