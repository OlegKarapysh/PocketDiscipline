import {
  Component,
  DestroyRef,
  type ElementRef,
  afterRenderEffect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, FormRoot, disabled, form, maxLength, required } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { PASSPHRASE_MAX_LENGTH } from '../../constants/backup-encryption.const';

/** The restore prompt for a locked backup: one passphrase field and "Unlock". */
@Component({
  imports: [FormField, FormRoot, MatButtonModule, MatFormFieldModule, MatIconModule, MatInputModule],
  selector: 'app-backup-unlock-form',
  styleUrl: './backup-unlock-form.scss',
  templateUrl: './backup-unlock-form.html',
})
export class BackupUnlockForm {
  readonly disabled = input(false);
  /** Shown under the field; when it appears, the typed text is selected so it can be retyped at once. */
  readonly error = input<string>();
  readonly unlock = output<string>();

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  readonly visible = signal(false);
  readonly model = signal({ passphrase: '' });

  readonly unlockForm = form(
    this.model,
    (path) => {
      required(path.passphrase);
      maxLength(path.passphrase, PASSPHRASE_MAX_LENGTH);
      disabled(path.passphrase, { when: () => this.disabled() });
    },
    {
      submission: {
        action: () => {
          this.unlock.emit(this.model().passphrase);
          return Promise.resolve();
        },
      },
    },
  );

  constructor() {
    afterRenderEffect(() => {
      if (!this.error() || this.disabled()) return;
      const field = this.field().nativeElement;
      field.focus();
      field.select();
    });
    inject(DestroyRef).onDestroy(() => {
      this.model.set({ passphrase: '' });
    });
  }

  toggleVisible(): void {
    this.visible.update((visible) => !visible);
  }
}
