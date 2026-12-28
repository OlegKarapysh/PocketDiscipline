import type { ColorRole } from '../models/color-role.model';

export const COLOR_ROLES: readonly ColorRole[] = [
  { name: 'Background', background: 'var(--mat-sys-surface)', ink: 'var(--mat-sys-on-surface)' },
  { name: 'Card', background: 'var(--mat-sys-surface-container-lowest)', ink: 'var(--mat-sys-on-surface)' },
  { name: 'Subtle fill', background: 'var(--mat-sys-surface-container)', ink: 'var(--mat-sys-on-surface-variant)' },
  { name: 'Primary', background: 'var(--mat-sys-primary)', ink: 'var(--mat-sys-on-primary)' },
  { name: 'Primary soft', background: 'var(--mat-sys-primary-container)', ink: 'var(--mat-sys-on-primary-container)' },
  { name: 'Reward text', background: 'var(--mat-sys-surface-container-lowest)', ink: 'var(--mat-sys-tertiary)' },
  { name: 'Reward soft', background: 'var(--mat-sys-tertiary-container)', ink: 'var(--mat-sys-on-tertiary-container)' },
  { name: 'Success', background: 'var(--mat-sys-surface-container-lowest)', ink: 'var(--pd-sys-success)' },
  { name: 'Success soft', background: 'var(--pd-sys-success-container)', ink: 'var(--pd-sys-success)' },
  { name: 'Danger', background: 'var(--mat-sys-error)', ink: 'var(--mat-sys-on-error)' },
  { name: 'Danger soft', background: 'var(--mat-sys-error-container)', ink: 'var(--mat-sys-on-error-container)' },
  { name: 'Toast', background: 'var(--mat-sys-inverse-surface)', ink: 'var(--mat-sys-inverse-on-surface)' },
];
