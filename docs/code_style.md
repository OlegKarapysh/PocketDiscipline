# Code Style Guidelines

This file is the **single source of truth** for code conventions in this project. `AGENTS.md` links
here and must not restate or paraphrase these rules — if a rule changes, it changes here only.

The Angular claims below were first verified on 2026-09-20 at 22.1.3. The `OnPush`, zoneless and
signal-forms claims were checked again on 2026-12-24 against the installed packages (`@angular/core`,
`@angular/forms`, `@angular/material` all at 22.3.4) and the `angular-cli` MCP server's
`get_best_practices`. **Do not change a version-dependent rule from memory** — re-verify against
`node_modules/@angular/` or the MCP server first.

Each rule below carries a real anti-example from this repository. **All nine rules have been
swept**: 1–3 and 8 on 2026-09-20, 4–7 on 2026-09-29, 9 on 2026-12-24. Rule 8 is additionally
enforced as an error, and rule 6 by the `scripts/check-ui.mjs` ratchet. A swept rule carries a
"Status: swept" block, and its anti-example is kept as the record of what was wrong, so the shape is
recognisable if it recurs.

---

## Baseline rules

- **Avoid Obscure Magic Values**: Extract strings and numbers into constants or enums ONLY when they
  are shared across multiple files, or when their meaning is not immediately obvious (e.g.
  `86_400_000` -> `ONE_DAY_MS`). Do NOT extract literal values if they are used locally only once and
  are self-documenting in context, or if they are arbitrary mock values in unit tests. See
  [5. Constants](#5-constants) for what to extract and what to leave inline.
- **SOLID Principles**: Code must satisfy the Single Responsibility Principle (SRP) and Dependency
  Inversion Principle (DIP).
- **Angular Components**: All Angular components must have HTML templates and CSS styles in separate
  files. Do not use inline templates or styles. _(This deliberately overrides Angular's own "prefer
  inline templates for small components" guidance. The project rule wins — do not "fix" it.)_
- **Angular Services**: Always create Angular services using the Angular CLI (accessed via the
  `angular-cli` MCP server).
- **One Class/Enum/Interface per File**: All TypeScript files should contain no more than one
  `class` or `enum` or `interface`. Enforced by `max-classes-per-file`.
- **Readonly Fields**: A field that is never reassigned is `readonly`: every `inject()`, `input()`,
  `output()`, `signal()` and `computed()`. Enforced by the lint rules listed under
  [Lint config notes](#lint-config-notes).
- **Simplicity**: Code must be simple, readable, and understandable.
- **Self-Describing Code**: Code must be self-describing. Write a comment only for what the code cannot
  say; see [9. Comments](#9-comments).

### Angular v22 defaults — do not write these out

These are defaults in the installed version. Writing them explicitly is noise, and a reviewer or
agent that "restores" them is working from a pre-v22 memory:

| Do not write                                      | Why                                                                                                                                               |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `changeDetection: ChangeDetectionStrategy.OnPush` | `OnPush` is the default in v22. `@angular-eslint/prefer-on-push-component-change-detection` is obsolete here and is deliberately **not** enabled. |
| `standalone: true`                                | Default since v20.                                                                                                                                |
| `provideZonelessChangeDetection()`                | Zoneless is the default; `zone.js` is not installed.                                                                                              |
| `@Injectable({ providedIn: 'root' })`             | Use `@Service()` for singleton services (v22+). Every service does; there are no holdouts left.                                                   |
| `toSignal(x$, { initialValue: undefined })`       | `toSignal` without options already starts `undefined`. See [Not loaded is not empty](#not-loaded-is-not-empty).                                   |

Also standing Angular rules: `inject()` over constructor injection, `input()` / `output()` /
`model()` over decorators, native control flow (`@if` / `@for` / `@switch`), the `host` object over
`@HostBinding` / `@HostListener`, and `class` / `style` bindings over `ngClass` / `ngStyle`.

---

## 1. Naming

**Rule.** Follow the Angular v20+ file and class naming style.

- Components: file `goal-list.ts`, class `GoalList`. **No `Component` suffix, no `.component.ts`
  extension.** Sibling files are `goal-list.html` and `goal-list.scss`.
- Services keep both: file `goal.service.ts`, class `GoalService`.
- Models keep both: file `goal.model.ts`. Also `.enum.ts`, `.type.ts`, `.dto.ts`, `.const.ts` and
  `.routes.ts`, as already used.
- Never invent a suffix that names mechanics. Find the precedent in the repo first.

**Status: swept.** The tree is uniform; what follows is the record of what was wrong, so the shape
is recognisable if it recurs.

**What it looked like.** Ten component file-quadruples still used the old extension, and 25 of the
38 component classes still carried the suffix:

```
src/app/features/daily-tasks/components/daily-task-form/daily-task-form.component.ts
  -> export class DailyTaskFormComponent
```

The repo was split. `features/goals/`, `features/pomodoro/`, `features/settings/` and
`features/tasks/pages/` already followed the convention; `features/daily-scores/`,
`features/daily-tasks/`, `features/dashboard/`, `features/rewards/` and `shared/` did not. Some
directories were mixed: `features/dashboard/components/balance-widget/balance-widget.ts` had the new
filename but still declared `BalanceWidgetComponent`.

**How it was fixed.** 40 files renamed (`.component.ts` / `.html` / `.scss` / `.spec.ts` -> the bare
name) and all 25 classes stripped of the suffix, 264 references rewritten across 58 files.
Selectors were **not** touched — they stay `app-*`, which is what
`@angular-eslint/component-selector` enforces. Watch the `MatDialog` generics when renaming a dialog:
`dialog.open<ConfirmDialog, Data, Result>(...)` names the class in a type position at several call
sites, where a missed rename is a type error rather than a runtime one.

**Do this instead.** `src/app/features/goals/components/goal-list/goal-list.ts` is the exemplar for
the whole convention.

**Why.** The split was the actual cost. Neither name is wrong on its own, but you could not guess a
file's name from a class name or the reverse, so every import was a lookup.

**Not lint-enforced.** `@angular-eslint` has no rule for the file-name half of this, so it is a
review item. Keep it uniform.

---

## 2. Component state is signals only

**Rule.** All mutable component state is a `signal()`, `computed()`, `linkedSignal()`, `input()`,
`model()` or `toSignal()`. **No plain mutable field may be bound in a template.** Derived values are
`computed()`, never a field kept in sync by hand. Never mutate a signal's value in place — use
`set()` / `update()` with a new value.

A service keeps its writable signals private and exposes them with `asReadonly()`, so only the service
can change its state. `ClockService` and `PomodoroTimerService` are the exemplars.

**Status: swept.** No `[(ngModel)]` two-way binding to a plain field remains anywhere in the app.

**What it looked like.** `withdrawal-ledger.ts` held four plain fields next to three properly
declared signals, and bound all four with `[(ngModel)]`:

```ts
readonly withdrawals = signal<WithdrawalRecord[]>([]);   // correct
searchQuery = '';                                        // not signals
selectedCategoryId = '';
startDate = '';
endDate = '';
```

`daily-task-form.ts` was the worse case, because the array was mutated in place by
`addDifficulty()` (`.push`) and `removeDifficulty()` (`.splice`), and the template additionally
bound `[(ngModel)]="diff.name"` straight onto array _elements_:

```ts
title = '';
difficulties: DailyTaskDifficulty[] = DEFAULT_DIFFICULTIES.map((d) => ({ ...d }));
```

**How it was fixed.** Six fields became signals across the two components. Where a template needs to
write back, the binding is one-way plus an explicit set — `[ngModel]="title()"` with
`(ngModelChange)="title.set($event)"` — which is the pattern `reward-store.ts` and
`session-config.ts` already used. Element-level writes became index-addressed update methods
(`updateDifficultyName(i, name)`) so the array is replaced rather than mutated, and derived template
state (`canSubmit`, `canRemoveDifficulty`, `hasActiveFilters`) became `computed()`.

**Do this instead.**

```ts
readonly title = signal('');
readonly difficulties = signal<DailyTaskDifficulty[]>(DEFAULT_DIFFICULTIES.map((d) => ({ ...d })));

addDifficulty(): void {
  this.difficulties.update((list) => [...list, { id: crypto.randomUUID(), /* ... */ }]);
}
```

**Why.** This is the rule with the sharpest teeth, because the current code is only _accidentally_
correct. With `OnPush` and zoneless both defaults in v22, a component re-renders when something
marks it dirty — a signal read in the template changing, or a template event handler firing. Every
mutation of these fields today happens to originate in a template event handler (`(click)`,
`(ngModelChange)`), which marks the component dirty as a side effect, so the view updates. Move one
of those mutations into a subscription callback, a `setTimeout`, a promise continuation or a dialog
`afterClosed()` and the field changes with no re-render and no error. Signals remove the dependency
on where the write came from.

**Scope note.** `session-config.ts` and `reward-store.ts` were already binding one-way to signals
(`[ngModel]="duration()"` plus `(ngModelChange)="..."`), which is fine under this rule, and they set
the pattern the sweep then applied to the other two. Importing `FormsModule` is not itself a rule-2
violation — binding `[(ngModel)]` to a plain field is. Those four components were then
moved to signal forms under [rule 4](#4-forms).

---

## 3. One teardown rule

**Rule.** There are exactly two ways to consume an observable in a component or service:

- **Display streams** (a value the template reads) → `toSignal(stream$, { initialValue })`. Over a
  Dexie read pass no `initialValue`, so the signal starts `undefined`; see
  [Not loaded is not empty](#not-loaded-is-not-empty).
- **Side-effecting streams** (subscribed for their effect) → `.pipe(takeUntilDestroyed())`, passing
  a `DestroyRef` only when outside an injection context.

**Never store a `Subscription` in a field. Never write an `ngOnDestroy` whose only job is teardown.**
An `ngOnDestroy` is legitimate only when it releases something Angular does not own — an interval, a
`Notification` handle, an `AbortController`.

**Status: swept.** No `Subscription` is stored in a field anywhere, and there is not a single
`.unsubscribe()` call left in `src/`. No `ngOnDestroy` is left either: the
two services that own a timer and a `document` listener, `ClockService` and `PomodoroTimerService`,
release them in `inject(DestroyRef).onDestroy(...)`.

**What it looked like.** `withdrawal-ledger.ts` stacked all three styles in one file:

- `private withdrawalsSub?: Subscription;`
- `takeUntilDestroyed(this.destroyRef)` on the same and neighbouring streams
- manual `unsubscribe()` in `loadWithdrawals()`, and again in a teardown-only `ngOnDestroy()`

The `Subscription` field and the `ngOnDestroy` were both dead weight: `takeUntilDestroyed` already
tore the stream down on destroy. The only thing the manual `unsubscribe()` actually did was cancel
the _previous_ filter query when filters changed — which is `switchMap`, not teardown.

Three other files stored a `Subscription`: `daily-scores-page.ts`, `spending-analytics.ts` and
`quick-spend-event.service.ts`.

**How it was fixed.** Every stored `Subscription` turned out to be one of two things, and each has a
proper operator:

- _Cancel the previous query when an input changes_ — `withdrawal-ledger` (filters),
  `spending-analytics` (period) and `daily-scores-page` (reload) all became a source driving
  `switchMap`, which is what cancellation actually means. `spending-analytics` lost `ngOnInit`,
  `loadAnalytics` and `ngOnDestroy` outright and is now one `toSignal` over
  `toObservable(selectedPeriod)`.
- _Guard against double-subscribing_ — `quick-spend-event.service` used
  `subscription && !subscription.closed` as an idempotence flag. That is a boolean, not a
  subscription, so it is one now.

Watch for one trap when moving a repeated load onto a single long-lived `switchMap`: an error in the
inner stream kills the outer one permanently, where the old subscribe-per-call shape happened to
survive it. The `catchError` belongs _inside_ the `switchMap`, on the inner observable.

**Do this instead.** Drive the query from the filter signals and let one operator own cancellation:

```ts
private readonly filters = signal<WithdrawalFilter>({});

readonly withdrawals = toSignal(
  toObservable(this.filters).pipe(switchMap((f) => this.withdrawalService.getWithdrawals(f))),
);
```

**Why.** Three mechanisms for one concern means every reader has to prove to themselves that the
stream is torn down once — not zero times, not twice.

### Not loaded is not empty

**Rule.** A Dexie read arrives after the first render, and whatever the signal holds until then is
on screen. It must not be an answer the database could give.

- A display stream over a Dexie read starts `undefined`: pass `toSignal` no `initialValue`, which
  is its default (see the [v22 defaults](#angular-v22-defaults--do-not-write-these-out)). Never `[]`,
  `0`, `null` or a zero-filled object. Only a value that is known before the first emission, such as
  the router's current URL or a media query's current match, may be a real initial value.
- `undefined` travels as far as the template that decides what "empty" looks like, through
  `computed()` rows and component inputs (`input<Goal[]>()`), and that template gates on it. An
  empty array is truthy, so the inner branch still renders a real empty list:

  ```angular
  @if (rows(); as rows) {
    @if (rows.length === 0) {
      <app-empty-state heading="No withdrawals found" />
    } @else {
      ...
    }
  }
  ```

- Rows built from several reads stay `undefined` until every read has arrived. Otherwise a
  withdrawal says "Uncategorized" and a reward says "Need 500 ₴ more" until the categories and the
  balance land.
- Until then, show nothing in the data's place, but keep what does not depend on it: the page
  header, the filters, a section card and its heading. The content then fills in rather than
  pushing the page down.
- The component's spec holds the stream back with a `Subject` and asserts that no empty state, zero
  or "None" renders before the first emission.
- A failed read is not empty either. A service lets the error through: no `catchError` that turns
  it into `[]`, `0` or a zero-filled summary, and no `catch` that only logs and rethrows. The
  component that displays the data catches it once, inside its `switchMap`, tells the user through
  `SnackBarService` and yields `undefined`. A failed user action is reported the same way.
  `console.error` is left for background work with nobody to tell (a reminder, a migration, a
  notification).

**Status: swept 2026-10-30.** Every `toSignal` over a Dexie read starts `undefined`. The three
initial values in the app are not Dexie reads: `bottom-nav.ts` (the router's URL), `layout.ts` (a
breakpoint match) and `online-status.service.ts` (`navigator.onLine`). `daily-scores-page.ts` does not
use `toSignal`: it loads with `forkJoin` and gates on a `loading` signal, which keeps the same promise.

**What it looked like.** `goals-page.ts` fed `{ initialValue: [] }` into `goal-list.html`, two files
away, which showed `app-empty-state` for any empty list. Every visit opened on "No active goals
right now" until the goals replaced it. The Pomodoro page did the same with a zero-filled
`NO_POMODOROS` summary ("No pomodoros yet today"), and the reward store showed "No rewards found"
and "Active wishlist (0)". The empty value and the empty state lived in different files, so neither
looked wrong on its own.

---

## 4. Forms

**Rule.** **Signal forms (`@angular/forms/signals`) are the target for every form in this project.**

- New forms: signal forms, no exceptions.
- `ReactiveFormsModule` and `FormsModule` are not to be added to any component.

**Status: swept.** Every form uses `form()` and `[formField]`; no `FormsModule`,
`ReactiveFormsModule`, `FormBuilder` or `ngModel` remains in `src/app`. Field errors render from the
schema's messages (`@for (error of f.title().errors(); track error.kind)`).

`[(ngModel)]` on a plain field is banned outright by [rule 2](#2-component-state-is-signals-only),
independent of this rule.

**Why signal forms.** Decided on three verified facts:

1. `get_best_practices` for this workspace states: _"Prefer Signal Forms (`@angular/forms/signals`)
   for new forms. They are stable in Angular v22+ [...] When not using Signal Forms, prefer Reactive
   forms instead of Template-driven ones."_
2. `node_modules/@angular/forms/types/signals.d.ts` marks the entire surface `@publicApi` — `form`,
   `schema`, `submit`, `apply`, the `[formField]` directive and every validator. The single
   `@experimental` tag in that file is on `provideExperimentalWebMcpForms`, an unrelated WebMCP
   integration. _(The angular.dev signal-forms **tutorial** still carries a stale "Signal Forms is
   experimental" banner. The typings and the version-specific best-practices guide are
   authoritative; that banner is out of date.)_
3. Angular Material 22 supports signal forms first-class, so `mat-form-field` error state works
   without a compat layer: `_ErrorStateTracker` accepts `NgControl | FormField<unknown>`
   (`core.d.ts` in `node_modules/@angular/material/types/`) and `ErrorStateMatcher` gained
   `isSignalErrorState(field)` (`_error-options-chunk.d.ts`). `@angular/forms/signals/compat`
   exists for CVA-only controls, but this project should not need it.

**Do this instead.**

```ts
import { form, required, minLength, submit } from '@angular/forms/signals';

readonly model = signal({ title: '', cost: 0 });
readonly rewardForm = form(this.model, (path) => {
  required(path.title, { message: 'Title is required' });
  minLength(path.title, 3);
});
```

```html
<input matInput [formField]="rewardForm.title" />
```

**Why.** Before the sweep the split was 5 reactive (`earnings-filter.ts`, `goal-form-dialog.ts`,
`category-form-dialog.ts`, `quick-spend-dialog.ts`, `reward-form-dialog.ts`) against 4
template-driven (`daily-task-form.ts`, `session-config.ts`, `reward-store.ts`,
`withdrawal-ledger.ts`) — no form in the app was a model for any other. Picking reactive forms as the
target would have meant converting four components to an API the framework had already superseded, then
converting all nine again later. Signal forms also collapse two other rules at once: form state
becomes signals ([rule 2](#2-component-state-is-signals-only)), and field errors become signal reads
instead of `form.get('x')?.hasError(...)` calls in templates
([rule 7](#7-no-method-calls-in-template-bindings)).

---

## 5. Constants

**Rule.** A constant earns its name by being **shared across files** or by being **unreadable
inline**. A name that only restates the literal is worse than the literal, because it adds a lookup
without adding meaning.

Extract when: the value is used in more than one file; the value is opaque (`86_400_000`, a magic
index, a colour); or the value is a genuine domain rule (`MIN_WITHDRAWAL_AMOUNT`).

Do not extract when: the literal is self-evident at the call site (`0`, `2`, `''`, `'granted'`); it
is used once in one file; or it is mock data in a spec.

**Status: swept.** The sweep took 262 module-level `SCREAMING_CASE` constants outside specs down to 68,
every one shared, opaque or a domain rule. The count has grown with the app since; the rule has not
changed. Dexie's `'rw'` and `'granted'` are inlined, and snackbar durations
live only in `SnackBarService`. `DATE_LOCALE_CA` is gone: the local `YYYY-MM-DD` day key has one home,
`toDateKey()` in `core/dates/date-key.ts`. Use it rather than formatting a date by hand or through a
locale, and `parseDateKey()` and `addDays()` next to it rather than splitting a key or stepping a `Date`
by hand.

**Anti-examples.** All four of these were live before the sweep:

```ts
const ZERO_VALUE = 0; // earnings-chart.ts:19
const DIVISOR_TWO = 2; // earnings-chart.ts:24
```

`if (recs.length === ZERO_VALUE)` is strictly harder to read than `if (recs.length === 0)`, and
`(slotWidth - barWidth) / DIVISOR_TWO` hides the fact that it is centring.

```ts
const STATUS_FIELD = 'status'; // goal.service.ts:12
```

Names a Dexie index by restating it. `where('status')` was already the clearer form.

```ts
const PERMISSION_GRANTED = 'granted'; // notification.service.ts:11
const PERMISSION_GRANTED = 'granted'; // pomodoro-timer.service.ts:38
```

This one was the real failure. It _was_ shared, so it qualified for extraction — and was then
copy-pasted into two files instead of being shared. `TRANSACTION_READ_WRITE` appeared in 7 files,
`DATE_LOCALE_CA` in 5, `SNACKBAR_DURATION_MS` in 4, `ONE_DAY_MS` in 4.

The fix for `SNACKBAR_DURATION_MS`: `shared/services/snack-bar.service.ts` owns the canonical copy, and
`SnackBarService.show()` / `.error(e, fallback?)` replace the
`snackBar.open(msg, 'Close', { duration })` triple plus the
`e instanceof Error ? e.message : fallback` dance.

A fourth shape to watch for: `withdrawal-ledger.ts` declared `SNACKBAR_DURATION_MS = 3000` and then
wrote `{ duration: 3000 }` inline further down anyway.

**Scale before the sweep.** 262 module-level `SCREAMING_CASE` constants outside specs; about 150 were
referenced once or never inside their own file. A sweep deletes names, it does not add them.

---

## 6. SCSS

**Rule.**

- **No raw hex in component styles.** Colour comes from the Material system tokens that
  `mat.theme()` generates (`var(--mat-sys-primary)`, `var(--mat-sys-on-surface)`, and so on), or
  from the app's `--pd-sys-*` extensions for roles M3 has no slot for. Both are defined in
  `src/styles.scss`.
- **No fallback value inside `var()`.** Write `var(--mat-sys-primary)`, never
  `var(--mat-sys-primary, #673ab7)`.
- **Spacing, radius and breakpoints come from a shared layer**, consumed with `@use`. Component
  styles must not invent their own scale or their own breakpoint.

**Status: swept.** Every `scripts/ui-baseline.json` entry is cleared: no raw hex, `var()` fallback,
raw `@media`, raw spacing or radius is left in a component stylesheet; spacing, radius and breakpoints
all come from the token layer.

**Anti-example (before the sweep).** 97 hex literals across the 38 component stylesheets (35 distinct), 72 `var()` calls
carrying a fallback, and exactly one `@use` in the whole project — `src/styles.scss:1`, for Material
itself.

The fallbacks were actively wrong, not merely redundant:

```scss
/* category-form-dialog.scss:79 */
border-color: var(--mat-sys-primary, #673ab7);
```

`#673ab7` is Material Design 2 deep purple. This app's primary is periwinkle — `#5a5ec8` in light
mode, `#9da1f2` in dark (`src/styles.scss`). The fallback was copied from a
generic template, never matched this theme, and would paint a purple border the moment the token
failed to resolve. It also silently defeats any future re-theme.

Breakpoints were in the same state — three media queries, two values, and an overlap:

```
score-input.component.scss:238   @media (max-width: 560px)
dashboard.scss:9                 @media (max-width: 600px)
session-config.scss:20           @media (min-width: 600px)
```

Both 600px rules matched at exactly 600px. Spacing told the same story from the other direction: the
literals already clustered on a 4px scale (16px used 38 times, 8px 37, 12px 19, 6px 15, 4px 15) — the
scale existed, it was just not named. `border-radius` had not converged at all: 12px, 8px, 6px, 16px,
20px, 10px, 4px, 2px.

**Do this instead.** `@use` `src/styles/_tokens.scss`, which holds the spacing scale, the radius
scale and the breakpoint map. [design_system.md](./design_system.md) builds on this rule with the
colour roles, the type roles and the shared components; read it before touching UI.

**Scope.** Dark mode **is** in scope: the theme follows the OS (`color-scheme: light dark`), so a raw
colour is now a dark-mode bug as well. The responsive pass is in scope too. Of
accessibility, contrast, keyboard focus and reduced motion are in scope and live in the theme:
[design_system.md](./design_system.md#contrast).

**Lint-enforced as a ratchet.** `scripts/check-ui.mjs` runs as part of `npm run lint` and fails any
file that gains a violation against `scripts/ui-baseline.json`. The baseline may only shrink, and
`--update-baseline` refuses to write while anything has regressed. CI also fails a pull request whose
baseline grew. The rules it checks are listed under
[Enforcement in design_system.md](./design_system.md#enforcement).

---

## 7. No method calls in template bindings

**Rule.** A template binding reads a signal or a plain property. It does not call a component method.
Precompute with `computed()` — and for per-item values in an `@for`, precompute the shaped rows in a
`computed()` and iterate those. Event handlers (`(click)="save()"`) are of course unaffected.

**Anti-example (before the sweep).** `withdrawal-ledger.html` called `getCategory(withdrawal.categoryId)`
three times per row, for the colour, the icon and the name:

```html
<div class="category-indicator" [style.backgroundColor]="getCategory(withdrawal.categoryId)?.color || '#9e9e9e'">
  <mat-icon>{{ getCategory(withdrawal.categoryId)?.icon || 'category' }}</mat-icon>
  ...
  <span class="item-category">{{ getCategory(withdrawal.categoryId)?.name || 'Uncategorized' }}</span>
</div>
```

(That first line also carried a raw hex, against [rule 6](#6-scss).)

**Do this instead.** Shape the rows once:

```ts
readonly rows = computed(() =>
  this.withdrawals().map((w) => ({ ...w, category: this.categoryMap().get(w.categoryId) }))
);
```

**Status: swept.** No template binding calls a method with arguments. Before the sweep there were 28
across 6 templates: 24 `form.get('x')` / `hasError('x', 'required')` calls, which went away with the
[rule 4](#4-forms) migration, and 4 `getCategory` calls in `withdrawal-ledger.html` and
`reward-store.html`, now precomputed rows.

**Not lint-enforced.** No rule in the current config catches this; it is a review item.

---

## 8. Layering

**Rule.** `src/app/core/**` must not import from `src/app/features/**`. Core is the lowest layer.
Dependencies point `features → shared → core`, never back up.

If core needs a shape that today lives in a feature, the shape belongs in `core/models/`. If core
needs behaviour from a feature, the dependency is inverted — core defines the interface or emits the
event, and the feature subscribes. `EventBusService` already exists for exactly this.

**Status: swept.** `no-restricted-imports` is `error` and the tree is clean. What follows is the
record of what was wrong and how it was fixed, so the shape is recognisable if it recurs.

**What it looked like.** 11 violations, and they were not all the same severity.

Ten were type-only model imports — structural coupling, mechanical to fix by moving the model into
`core/models/`:

```ts
// core/services/db.service.ts:7-15  (models from 7 different features)
import type { Goal } from '../../features/goals/models/goal.model';
import type { DailyScore } from '../../features/daily-scores/models/daily-score.model';
// ...
// core/constants/initial-reward-categories.const.ts:1
import type { RewardCategory } from '../../features/rewards/models/reward-category.model';
```

One was a runtime dependency on a feature service, and it was the one that actually inverted the
architecture:

```ts
// core/services/notification.service.ts:2
import { DailyScoresService } from '../../features/daily-scores/services/daily-scores.service';
```

**How it was fixed.** Two separate moves:

1. **The models.** The 8 Dexie table row types moved into `core/models/` — the Dexie schema is core
   infrastructure, and `docs/schema.md` already documents it as one thing. Moving them dragged 6
   more files that the row shapes depend on (`goal-status.type`, `daily-task-difficulty.model`,
   `engagement-type.enum`, `pomodoro-session-status.enum`, `reward-type.type`,
   `reward-status.type`), because a model left behind in a feature would have re-created the
   violation from inside `core/models/`. 14 files moved, 116 import specifiers rewritten across 68
   files.
2. **`NotificationService`.** _Not_ via `EventBusService`, which was the obvious-looking answer and
   the wrong one: the bus is a plain `Subject` with no replay, and the 21:30 check needs to **pull**
   ("is there a score for today?"), which a fire-and-forget event stream cannot answer across an app
   restart. The first pass made core pull the row itself — core injected `DbService` and read
   `dailyScores` directly. That removed the _import_ violation but left the real problem in place:
   core still owned a daily-scores **policy**.

   The second pass split the service along the seam between mechanism and policy:

   - `core/services/browser-notification.service.ts` — `BrowserNotificationService`, the generic
     mechanism: permission handling plus `show(title, content)`, where `content.page` is the page a tap
     opens. Nothing about scores. Core is the
     right home because pomodoro needs the same mechanism.
   - `features/daily-scores/services/daily-score-reminder.service.ts` —
     `DailyScoreReminderService`, the policy: _remind me at 21:30 if today has no score_. It lives
     in the slice that owns the concept, injects `BrowserNotificationService` for the mechanism and
     `DailyScoresService` for the data, and is what `App.ngOnInit` now calls.

   Core no longer computes a `dailyScores` key at all, so the shared-`DATE_LOCALE_CA` coupling the
   first pass introduced is gone: the reminder calls `DailyScoresService.getTodayScore()` and the
   slice keeps its own date format to itself.

   Splitting it also surfaced a latent bug the old shape hid. The re-arm guard was
   `now > reminderTime`; when the timer fires exactly on its deadline those are equal, so instead of
   rolling to tomorrow it re-armed with a 0ms delay and fired a duplicate reminder. Real browsers
   fire timers late so it rarely bit, but fake timers hit it every run. It is `>=` now.

3. **`DbService`.** Moved out of core entirely, to `src/app/database/db.service.ts`, and documented
   there as the **persistence composition root** — the one file allowed to know every slice at once.
   The Dexie schema is version-ordered, so the `version(N).stores({...})` blocks cannot be split
   across feature folders without inviting migration bugs; the answer is to name the exception
   rather than pretend core owns it. The database name and every existing version block are
   load-bearing — changing either discards existing users' IndexedDB data, so the file moved and the
   schema did not.

   The row types stay in `core/models/` (move 1). That is not a cycle: `core/models/` imports only
   its own siblings, so the file-level graph is `core/models ← database ← core/services ← features`.

**Generalisation.** Before reaching for an event or a token to invert a core→feature dependency, ask
what core actually wants. If it wants _data_, it may already own the table — that is a misplaced
call, not a dependency to invert. If it wants a _decision_ ("should I remind the user?"), the
dependency is real, and the fix is to split mechanism from policy and let the slice own the policy.
And if a file genuinely must know every slice, move it out of core and say so in writing, rather
than leaving it in core with an exemption nobody can see.

**Lint-enforced as an error.** `no-restricted-imports` in `eslint.config.js` is `error` and reports
zero violations. Keep it that way: it is no longer a budget to spend.

---

## 9. Comments

**Rule.** Write a comment only when it says something the reader cannot get from the names, the types
and the lines it sits on. Before writing one, try a better name. If a comment is half useful, keep
only the useful half.

Worth a comment:

- **Why**: the reason for a choice that looks odd, or the simpler way that was tried and fails.
- **Workarounds**: what a browser, a library or jsdom does that forces the code to be this way.
- **Contracts the signature cannot show**: a unit or format, what `null` means when there is more than
  one reason for it, which error is thrown, a transaction the caller must open.
- **Specs**: the arithmetic behind an expected number, or why the setup looks the way it does.
- **An empty `catch`**: why ignoring the error is right.

Not worth a comment:

- A name, a type or the next line in other words, including a doc comment added only because the
  method is public.
- Steps in a spec ("Fill the form", "Verify it was added"). The locators and assertions say it.
- How code elsewhere works. Nobody updates the comment when that code changes.

**Anti-examples.** These were live before the sweep, in `google-auth.service.ts:80` and
`e2e/src/goals.spec.ts:21`:

```ts
/** Forgets the token, after Drive refused it or on disconnect. */
dropToken(): void {

// Click Add Goal
await openDialog(page.getByRole('button', { name: /Add Goal/i }), title);
```

`e2e/src/daily-tasks.spec.ts:4` still said "the unit specs mock Dexie" after they had moved to a real
in-memory database, and three other specs said the same.

**Do this instead.** Keep the half that the code cannot say:

```ts
// Before
/** Asks to show notifications. Call it only from a tap: browsers mute a prompt nobody asked for. */
// After
/** Call it only from a tap: browsers mute a prompt nobody asked for. */
async requestPermission(): Promise<boolean> {
```

A comment that earns its place, from `spending-trend.service.ts`:

```ts
// Not a shared formatter: one keeps the time zone it was created in, and names the wrong month for the
// first of a month once the device moves to another zone.
private monthName(date: Date): string {
```

**Status: swept.** The sweep removed or shortened about 200 comments in 108 files. About four in five
stayed, so the aim is not a file without comments.

**Not lint-enforced.** Whether a comment is redundant is a judgement; it is a review item.

---

## Tests

Not one of the nine swept rules: these are the testing conventions every agent follows.

**Where tests live.**

- Unit specs (Vitest via `@angular/build:unit-test`, jsdom) sit next to the file they cover as
  `<file>.spec.ts`. `npm test -- --watch=false` runs them, and `--include <path>` narrows it to
  one spec. CI runs them on every pull request to `main` and every push to it.
- End-to-end specs (Playwright) live in `e2e/src/<feature>.spec.ts`, one file per feature, plus
  regression files named for the bug they guard (`goal-concurrency`, `long-text`, …).
- Test-only helpers go in a `testing/` folder: `src/app/shared/testing/` when shared,
  `features/<slice>/testing/` when only one slice needs them (`jar-statement.fixture.ts`). Coverage
  excludes `testing/` folders and `*.fixture.ts`.

**Unit tests run on a real database — do not mock Dexie.** `src/test-setup.ts` gives every test its
own in-memory IndexedDB (`fake-indexeddb`), so the real `DbService` schema, indexes, transactions,
upgrades and live queries all run. Call `openEmptyDb()` from `src/app/shared/testing/empty-db.ts` for
empty tables, seed the rows the test needs through it, and assert on what is stored afterwards — not
on which table method was called. Prefer the real services over stubs of them (`UserService` balance
included); stub only what the test cannot run, such as a dialog or the clock. A schema upgrade is
tested by building the previous version's database and opening `DbService` on it
(`db.service.spec.ts`).

**Unit or e2e.** Logic, data rules and service behaviour are unit-tested. Use e2e for what needs a
real browser: a user flow end to end, routing, dialogs, layout, and anything across a reload or two
pages. Every new screen or dialog is registered in the layout audit (see "Verifying" in
`docs/design_system.md`); a screen routed only in dev mode gets `devOnly: true` there.

**E2E helpers.** Open a dialog with `openDialog` from `e2e/src/dialog.ts`, never by clicking and
filling straight away (the form binds and the focus trap settles after the dialog appears). Read and
seed IndexedDB with `e2e/src/indexed-db.ts` (`readStores`, `putRows`, `readBalance`).

**Smoke subset.** One happy path per feature spec, plus the whole layout audit, carries
`{ tag: '@smoke' }`. CI runs only those, against the production build
(`npm run e2e:smoke` locally); the full suite (`npm run e2e`) stays a local gate. When adding a
feature spec, tag its most representative happy path.

**Assert the spec, not the implementation.** Do not pin ordering, call counts, transaction shape or
exception types the specification does not require; they turn refactors into failures.

**A test must be able to fail.** When covering code that already works, break the behaviour on
purpose, confirm the test fails, and revert. An assertion that cannot fail is worse than none.

**Coverage is a map, not a target.** `npm run test:coverage` writes a report to
`coverage/pocket-discipline/` (`index.html`). Use it to find untested logic; there is no threshold,
and a test written only to raise the number is not wanted.

---

## Lint config notes

These entries in `eslint.config.js` exist to serve rules in this document, and should not be removed
without changing the rule here first.

- **`no-restricted-imports`** (see [rule 8](#8-layering)) — bans `features/**` from
  `src/app/core/**`, including `import type`, at `error`. Currently zero violations.
- **`@typescript-eslint/prefer-readonly`, `@angular-eslint/prefer-signals` and
  `@angular-eslint/prefer-output-readonly`** keep fields `readonly`: the first covers private fields, the
  other two the public signals and outputs it does not look at. `prefer-signals` runs with
  `useTypeChecking`, so it also catches a signal copied from a service
  (`isActive = this.timerService.isActive`).
- **`@typescript-eslint/unbound-method: ['error', { ignoreStatic: true }]`**, scoped to
  `src/app/**/*.ts`. It was added for the reactive forms the app used to have.
  `Validators.required` is a _static_ method, so the default rule fired when it was passed by
  reference — which is exactly how Angular's validator API is designed to be used. Without this, the
  only way to stay lint-clean was to wrap every validator in an arrow:

  ```ts
  // reward-form-dialog.ts — what the rule forced
  validators: [(control) => Validators.required(control), (control) => Validators.maxLength(100)(control)];
  ```

  That was 13 wrappers across three dialogs. Instance methods are still checked, which is what the rule
  is actually for.

  No reactive form is left. Signal forms ([rule 4](#4-forms)) use free functions and never trip
  `unbound-method`, and nothing in `src/app` needed the exception when checked on 2026-12-24.

`@angular-eslint/prefer-on-push-component-change-detection` is **deliberately not enabled** — see the
v22 defaults table above.
