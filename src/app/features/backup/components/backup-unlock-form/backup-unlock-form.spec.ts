import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BackupUnlockForm } from './backup-unlock-form';

describe('BackupUnlockForm', () => {
  let fixture: ComponentFixture<BackupUnlockForm>;
  let emitted: string[];

  const element = () => fixture.nativeElement as HTMLElement;
  const field = () => element().querySelector('input')!;
  const button = (name: string) =>
    [...element().querySelectorAll('button')].find(
      (item) => item.textContent.trim() === name || item.getAttribute('aria-label') === name,
    )!;
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const type = async (value: string) => {
    field().value = value;
    field().dispatchEvent(new Event('input'));
    await settle();
  };
  const setInput = async (name: string, value: unknown) => {
    fixture.componentRef.setInput(name, value);
    await settle();
  };

  beforeEach(async () => {
    fixture = TestBed.createComponent(BackupUnlockForm);
    emitted = [];
    fixture.componentInstance.unlock.subscribe((value) => emitted.push(value));
    document.body.append(element());
    await settle();
  });
  afterEach(() => {
    element().remove();
  });

  it('offers one Passphrase field for password managers to fill, capped at 256 characters', () => {
    expect(element().querySelector('mat-label')?.textContent.trim()).toBe('Passphrase');
    expect(field().getAttribute('autocomplete')).toBe('current-password');
    expect(field().maxLength).toBe(256);
    expect(field().type).toBe('password');
  });

  it('shows and hides the passphrase', async () => {
    button('Show passphrase').click();
    await settle();
    expect(field().type).toBe('text');
    button('Hide passphrase').click();
    await settle();
    expect(field().type).toBe('password');
  });

  it('emits the passphrase as typed from Unlock', async () => {
    await type('  synthetic passphrase ');
    button('Unlock').click();
    await settle();
    expect(emitted).toEqual(['  synthetic passphrase ']);
  });

  it('emits the passphrase when the form is submitted with Enter', async () => {
    await type('synthetic passphrase');
    element()
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(emitted).toEqual(['synthetic passphrase']);
  });

  it('does not submit an empty passphrase', async () => {
    button('Unlock').click();
    await settle();
    expect(emitted).toEqual([]);
  });

  it('disables the field and the button while disabled', async () => {
    await setInput('disabled', true);
    expect(field().disabled).toBe(true);
    expect(button('Unlock').disabled).toBe(true);
    await setInput('disabled', false);
    expect(field().disabled).toBe(false);
    expect(button('Unlock').disabled).toBe(false);
  });

  it('shows an error under the field and gives the typed text back, selected and focused', async () => {
    const message = 'Wrong passphrase, or the file is damaged. Check the passphrase and try again.';
    await type('wrong guess');
    button('Unlock').click();
    await setInput('disabled', true);
    fixture.componentRef.setInput('disabled', false);
    await setInput('error', message);
    expect(element().querySelector('[role="alert"]')?.textContent.trim()).toBe(message);
    expect(field().value).toBe('wrong guess');
    expect(document.activeElement).toBe(field());
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 'wrong guess'.length]);
  });

  it('forgets the passphrase when it is destroyed', async () => {
    const form = fixture.componentInstance;
    await type('synthetic passphrase');
    fixture.destroy();
    expect(form.model()).toEqual({ passphrase: '' });
  });
});
