import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormField, FormRoot, form, maxLength, minLengthError, submit, validate } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { PASSPHRASE_MAX_LENGTH, PASSPHRASE_MIN_LENGTH } from '../../constants/backup-encryption.const';

const EMPTY = { passphrase: '', confirmation: '' };

/** Asks for a new backup's passphrase twice. Closes with it as typed, or with undefined when cancelled. */
@Component({
  imports: [FormField, FormRoot, MatButtonModule, MatDialogModule, MatFormFieldModule, MatIconModule, MatInputModule],
  selector: 'app-backup-passphrase-dialog',
  styleUrl: './backup-passphrase-dialog.scss',
  templateUrl: './backup-passphrase-dialog.html',
})
export class BackupPassphraseDialog {
  private readonly dialogRef = inject<MatDialogRef<BackupPassphraseDialog, string>>(MatDialogRef);
  readonly maxLength = PASSPHRASE_MAX_LENGTH;
  readonly visible = signal(false);
  readonly model = signal(EMPTY);

  readonly passphraseForm = form(
    this.model,
    (path) => {
      // Code points after NFC, as the key derivation sees them: an emoji is one character, "і" + U+0308 is one.
      validate(path.passphrase, ({ value }) =>
        Array.from(value().normalize('NFC')).length >= PASSPHRASE_MIN_LENGTH
          ? null
          : minLengthError(PASSPHRASE_MIN_LENGTH, { message: `Use at least ${PASSPHRASE_MIN_LENGTH} characters.` }),
      );
      validate(path.confirmation, (context) =>
        context.value() === context.valueOf(path.passphrase)
          ? null
          : { kind: 'mismatch', message: "The passphrases don't match." },
      );
      maxLength(path.passphrase, PASSPHRASE_MAX_LENGTH);
      maxLength(path.confirmation, PASSPHRASE_MAX_LENGTH);
    },
    {
      submission: {
        action: () => {
          this.dialogRef.close(this.model().passphrase);
          return Promise.resolve();
        },
      },
    },
  );

  constructor() {
    // Esc and the backdrop close the dialog without passing through this component, so clear it here.
    this.dialogRef
      .beforeClosed()
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.model.set(EMPTY);
      });
  }

  cancel(): void {
    this.dialogRef.close();
  }

  lock(): void {
    void submit(this.passphraseForm);
  }

  toggleVisible(): void {
    this.visible.update((visible) => !visible);
  }
}
