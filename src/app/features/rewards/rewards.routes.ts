import type { Routes } from '@angular/router';

export const REWARDS_ROUTES: Routes = [
  {
    path: '',
    title: 'Rewards',
    loadComponent: () => import('./pages/rewards-hub/rewards-hub').then((m) => m.RewardsHub),
  },
  {
    path: 'categories',
    title: 'Reward categories',
    loadComponent: () =>
      import('./components/category-management/category-management').then((m) => m.CategoryManagement),
  },
];
