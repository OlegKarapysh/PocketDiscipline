import { Component, inject, signal } from '@angular/core';
import { FormField, form, max, maxLength, required, validate, requiredError } from '@angular/forms/signals';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import type { Observable } from 'rxjs';
import { EMPTY, catchError, from, of } from 'rxjs';
import { WithdrawalService } from '../../services/withdrawal.service';
import { CategoryService } from '../../services/category.service';
import { UserService } from '../../../../core/services/user.service';
import type { User } from '../../../../core/models/user.model';
import { FALLBACK_CATEGORY_ID } from '../../../../core/constants/initial-reward-categories.const';
import { SnackBarService } from '../../../../shared/services/snack-bar.service';
import { MONEY_FORMAT } from '../../../../shared/constants/money-format.const';
import { moneyAmount } from '../../../../shared/validators/money-amount';
import { NOTES_MAX_LENGTH, TITLE_MAX_LENGTH } from '../../../../shared/constants/text-length.const';
import { Amount } from '../../../../shared/components/amount/amount';
import { Badge } from '../../../../shared/components/badge/badge';

interface QuickSpendModel {
  amount: number | null;
  title: string;
  categoryId: string;
  notes: string;
}

@Component({
  selector: 'app-quick-spend-dialog',
  imports: [
    FormField,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    Amount,
    Badge,
  ],
  templateUrl: './quick-spend-dialog.html',
  styleUrl: './quick-spend-dialog.scss',
})
export class QuickSpendDialog {
  private readonly dialogRef = inject(MatDialogRef<QuickSpendDialog>);
  private readonly withdrawalService = inject(WithdrawalService);
  private readonly categoryService = inject(CategoryService);
  private readonly userService = inject(UserService);
  private readonly snackBar = inject(SnackBarService);

  readonly isSubmitting = signal(false);

  readonly user = toSignal(
    (from(this.userService.user$) as Observable<User | undefined>).pipe(
      catchError((err: unknown) => {
        this.snackBar.error(err, 'Failed to load balance');
        return EMPTY;
      }),
    ),
  );
  readonly categories = toSignal(
    this.categoryService.getCategories().pipe(
      catchError((err: unknown) => {
        this.snackBar.error(err, 'Failed to load categories');
        return EMPTY;
      }),
    ),
  );

  // The category stays empty until the last one is read, so the form never shows a default it then swaps.
  readonly model = signal<QuickSpendModel>({ amount: null, title: '', categoryId: '', notes: '' });

  readonly spendForm = form(this.model, (path) => {
    moneyAmount(path.amount, 'Amount');
    max(path.amount, () => this.user()?.balance ?? 0, { message: 'Amount exceeds your available balance' });
    validate(path.title, ({ value }) => (value().trim() ? null : requiredError({ message: 'Title is required' })));
    maxLength(path.title, TITLE_MAX_LENGTH, { message: 'Title is too long' });
    required(path.categoryId, { message: 'Category is required' });
    maxLength(path.notes, NOTES_MAX_LENGTH, { message: 'Notes are too long' });
  });

  constructor() {
    from(this.withdrawalService.getLastCategoryId())
      .pipe(
        catchError((err: unknown) => {
          this.snackBar.error(err, 'Failed to load the last category');
          return of(undefined);
        }),
        takeUntilDestroyed(),
      )
      .subscribe((lastCategoryId) => {
        // A category picked while the read was running wins over the default.
        this.model.update((model) =>
          model.categoryId ? model : { ...model, categoryId: lastCategoryId ?? FALLBACK_CATEGORY_ID },
        );
      });
  }

  async submit(): Promise<void> {
    const { amount, title, categoryId, notes } = this.model();
    if (this.spendForm().invalid() || this.isSubmitting() || amount === null) {
      return;
    }

    this.isSubmitting.set(true);

    try {
      const record = await this.withdrawalService.withdraw({
        amount,
        title,
        categoryId,
        notes: notes.trim() ? notes.trim() : undefined,
      });

      this.snackBar.show(`Withdrawn ${MONEY_FORMAT.format(record.amount)} ₴ for ${record.title}`);
      this.dialogRef.close(record);
    } catch (error) {
      this.snackBar.error(error, 'Withdrawal failed');
      this.isSubmitting.set(false);
    }
  }

  cancel(): void {
    this.dialogRef.close();
  }
}
