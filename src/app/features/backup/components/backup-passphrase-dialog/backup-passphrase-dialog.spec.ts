import { ESCAPE } from '@angular/cdk/keycodes';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { OverlayContainer } from '@angular/cdk/overlay';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import type { MatDialogRef } from '@angular/material/dialog';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BackupPassphraseDialog } from './backup-passphrase-dialog';

describe('BackupPassphraseDialog', () => {
  let overlay: HTMLElement;
  let ref: MatDialogRef<BackupPassphraseDialog, string>;
  let result: Promise<string | undefined>;

  const settle = async () => {
    TestBed.tick();
    await TestBed.inject(ApplicationRef).whenStable();
  };
  const fields = () => [...overlay.querySelectorAll<HTMLInputElement>('input')];
  const button = (name: string) =>
    [...overlay.querySelectorAll<HTMLButtonElement>('button')].find(
      (item) => item.textContent.trim() === name || item.getAttribute('aria-label') === name,
    )!;
  const errors = () => [...overlay.querySelectorAll('mat-error')].map((error) => error.textContent.trim());
  const type = async (passphrase: string, confirmation = passphrase) => {
    const [first, second] = fields();
    first.value = passphrase;
    first.dispatchEvent(new Event('input'));
    second.value = confirmation;
    second.dispatchEvent(new Event('input'));
    await settle();
  };
  const lock = async () => {
    button('Lock and continue').click();
    await settle();
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } }],
    });
    overlay = TestBed.inject(OverlayContainer).getContainerElement();
    ref = TestBed.inject(MatDialog).open<BackupPassphraseDialog, undefined, string>(BackupPassphraseDialog);
    result = firstValueFrom(ref.afterClosed());
    await settle();
  });
  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
  });

  it('shows the title, the text and both labelled fields', () => {
    expect(overlay.querySelector('[mat-dialog-title]')?.textContent.trim()).toBe('Lock this backup');
    expect(overlay.textContent).toContain(
      "Type a passphrase for this backup. You'll need it to restore. If you forget it, the backup can't be opened.",
    );
    expect([...overlay.querySelectorAll('mat-label')].map((label) => label.textContent.trim())).toEqual([
      'Passphrase',
      'Type it again',
    ]);
  });

  it('limits both fields to 256 characters and offers them to password managers as new', () => {
    for (const field of fields()) {
      expect(field.maxLength).toBe(256);
      expect(field.getAttribute('autocomplete')).toBe('new-password');
      expect(field.type).toBe('password');
    }
  });

  it('refuses fewer than 8 characters and keeps the dialog open', async () => {
    await type('short12');
    await lock();
    expect(errors()).toContain('Use at least 8 characters.');
    expect(ref.getState()).toBe(0);
  });

  it('counts characters, not UTF-16 units: seven letters and an emoji are 8', async () => {
    await type('abcdefg😀');
    await lock();
    expect(errors()).toEqual([]);
    expect(await result).toBe('abcdefg😀');
  });

  it('counts after NFC: a letter typed as two code points is one character', async () => {
    await type('abcdefі\u0308');
    await lock();
    expect(errors()).toContain('Use at least 8 characters.');
  });

  it('refuses different entries', async () => {
    await type('synthetic passphrase', 'synthetic passphrasE');
    await lock();
    expect(errors()).toContain("The passphrases don't match.");
    expect(ref.getState()).toBe(0);
  });

  it('closes with the passphrase exactly as typed, spaces included', async () => {
    await type('  spaced passphrase  ');
    await lock();
    expect(await result).toBe('  spaced passphrase  ');
  });

  it('closes with nothing on Cancel', async () => {
    button('Cancel').click();
    expect(await result).toBeUndefined();
  });

  it('closes with nothing on Escape', async () => {
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    // The CDK dialog still recognises the key by its code.
    Object.defineProperty(escape, 'keyCode', { value: ESCAPE });
    overlay.querySelector('mat-dialog-container')!.dispatchEvent(escape);
    expect(await result).toBeUndefined();
  });

  it('closes with nothing on a backdrop click', async () => {
    overlay.querySelector<HTMLElement>('.cdk-overlay-backdrop')!.click();
    expect(await result).toBeUndefined();
  });

  it('shows and hides both fields with one button', async () => {
    button('Show passphrase').click();
    await settle();
    expect(fields().map((field) => field.type)).toEqual(['text', 'text']);
    button('Hide passphrase').click();
    await settle();
    expect(fields().map((field) => field.type)).toEqual(['password', 'password']);
  });

  it.each([
    [
      'Cancel',
      () => {
        button('Cancel').click();
      },
    ],
    [
      'Lock and continue',
      () => {
        button('Lock and continue').click();
      },
    ],
  ])('shows no error while it closes with %s', async (_action, close) => {
    await type('synthetic passphrase');
    fields()[0].dispatchEvent(new Event('blur'));
    await settle();
    close();
    TestBed.tick();
    expect(errors()).toEqual([]);
    await result;
  });

  it.each([
    [
      'Cancel',
      () => {
        button('Cancel').click();
      },
    ],
    [
      'Lock and continue',
      () => {
        button('Lock and continue').click();
      },
    ],
  ])('keeps no passphrase after closing with %s', async (_action, close) => {
    const dialog = ref.componentInstance;
    await type('synthetic passphrase');
    close();
    await result;
    expect(dialog.model()).toEqual({ passphrase: '', confirmation: '' });
  });
});
