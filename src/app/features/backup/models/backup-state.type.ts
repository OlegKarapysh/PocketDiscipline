// 'asking' while the passphrase dialog is open: busy, but nothing is being prepared yet.
export type BackupState = 'idle' | 'asking' | 'preparing' | 'ready';
