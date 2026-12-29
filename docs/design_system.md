# PocketDiscipline design system

Visual reference: `PocketDiscipline Design System.dc.html` and direction **1a · Cards** in `PocketDiscipline Screens.dc.html`. Neither file is in this repository; this document and the `/design-system` gallery (dev builds) are what you can check against here.

Everything is built on Angular Material 22 (M3). The theme lives in `src/styles.scss`; the shared scale lives in `src/styles/_tokens.scss`. This extends [code_style.md rule 6](./code_style.md#6-scss): component styles never contain hex, never use `var()` fallbacks, and `@use` the token layer for spacing, radius and breakpoints.

## Principles

- **Calm by default.** One accent (periwinkle) for structure and action. Amber appears only where ₴ is earned or a streak grows.
- **Numbers never jitter.** Balances, rewards, timers and chart axes use Geist Mono with tabular figures (`.pd-num` / `t.numeric`).
- **Soft, not bubbly.** 12px controls, 20px cards, 24px dialogs and hero cards. Pills only for badges and nav indicators.
- **44px minimum touch target** for anything tappable.
- **The mascot is a reward, not decoration.** Use the dumbbell icon in empty states and completion dialogs only.

## Colour roles

| Role         | Token                                                   | Use                                                                                                |
| ------------ | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Background   | `--mat-sys-surface`                                     | Page background                                                                                    |
| Card         | `--mat-sys-surface-container-lowest`                    | Cards, sidenav, bottom nav, dialogs, menus                                                         |
| Subtle fill  | `--mat-sys-surface-container`                           | Segmented track, progress track, neutral badges                                                    |
| Line         | `--mat-sys-outline-variant`                             | Card borders, dividers                                                                             |
| Ink / muted  | `--mat-sys-on-surface` / `--mat-sys-on-surface-variant` | Text                                                                                               |
| Primary      | `--mat-sys-primary` / `on-primary`                      | Main actions, active state, progress, hero card                                                    |
| Primary soft | `--mat-sys-primary-container` / `on-primary-container`  | Tonal buttons, nav indicator, focus halo                                                           |
| Reward text  | `--mat-sys-tertiary`                                    | "+200 ₴", streak labels                                                                            |
| Reward soft  | `--mat-sys-tertiary-container`                          | Reward badges, "up for grabs" panels                                                               |
| Reward fill  | `--pd-sys-reward`                                       | Flame icon, goal segment in charts (not for text)                                                  |
| Success      | `--pd-sys-success` / `--pd-sys-success-container`       | Done today, completed goals                                                                        |
| On category  | `--pd-sys-on-category`                                  | Icons and marks on a user-chosen category colour (fixed white; category colours are mid-tone data) |
| Danger       | `--mat-sys-error`                                       | Destructive actions and validation                                                                 |
| Toast action | `--pd-sys-toast-action`                                 | The action of a toast and its focus ring, on `--mat-sys-inverse-surface`                           |

`--pd-sys-*` tokens are app extensions for roles M3 has no slot for. Treat them exactly like `--mat-sys-*`.

### Contrast

Text needs 4.5:1 against what it sits on, and a meaningful graphic 3:1, in both schemes. `scripts/check-contrast.mjs` checks the pairs listed in it, and the text of buttons and menu items under the hover and focus tints too. The focus tint is set as faint as the hover one, because the focus ring is what marks the focus. The pressed tint is stronger and is not checked: it lasts only as long as the press. The check runs in `npm run lint`; `--verbose` prints every ratio. A new colour role, or an existing one on a new background, gets its pair in that file.

- **Never fade text with `opacity`.** It lowers the contrast where the check cannot see it. Use `on-surface-variant` for quieter text, on a completed item too.
- **Not in the check, because they fall short of 3:1.** Text or a label always says the same beside the first three:
  - the reward fill (`--pd-sys-reward`), 2.4:1 on a light card
  - `inverse-primary` as a chart series (Pomodoro in the earnings chart), 1.9:1 on a light card
  - the white icon on the lighter category colours, from 2.2:1
  - `outline-variant`, about 1.3:1 in both schemes, which draws dividers, card borders and field borders

## Dark mode

The theme uses `color-scheme: light dark`, so it follows the OS. To force a mode, set `document.documentElement.dataset['theme'] = 'light' | 'dark'`; remove the attribute to follow the system again. `color-scheme` on any element repaints just that element, which is how the gallery shows both schemes side by side.

## Type

Hanken Grotesk via `mat.theme` typography; use the M3 roles (`var(--mat-sys-title-medium)` etc.). Weights: 400 regular, 600 medium, 700 bold.

| Design role     | Material role                | Notes                                             |
| --------------- | ---------------------------- | ------------------------------------------------- |
| Page title (28) | `headline-small`             | weight 700, letter-spacing -0.02em                |
| Card title (17) | `title-medium`               | `@include t.card-title` (17px, weight 600)        |
| Body            | `body-large` / `body-medium` |                                                   |
| Label           | `label-large`                |                                                   |
| Numbers         | `.pd-num`                    | Geist Mono, tabular; size with `t.numeric-size()` |

Components never set a font size in px or rem. Text takes a role: the whole role with `font: var(--mat-sys-body-small)`, or only its size with `font-size: var(--mat-sys-body-small-size)` where the element is `.pd-num`, because the `font` shorthand resets the mono family. Big numbers take `t.numeric-size()` and icons `t.icon-size()`. `em` stays allowed for sizes relative to the parent, such as the ₴ unit in `app-amount`.

### Font files

All three families (Hanken Grotesk, Geist Mono, Material Symbols Rounded) are self-hosted so the app renders offline. The woff2 files and their licences live in `src/styles/fonts/`, the `@font-face` rules in `src/styles/_fonts.scss`, and `ngsw-config.json` precaches them in the `app` group. Never link a font CDN from `index.html`.

To refresh or add a font, request its css2 URL from Google Fonts with a current Chrome user agent (other agents get other formats), download every woff2 it lists except the `vietnamese` subsets (the app has no Vietnamese text), and copy each `@font-face` block into `_fonts.scss` with its `unicode-range` unchanged and `url()` pointing at the local file. Keep the icon font whole: category icons are read from IndexedDB, so a subset could turn a stored icon name into literal text.

## Tokens (`_tokens.scss`)

- `t.space(1…12)`: 4, 8, 12, 16, 20, 24, 32, 48px
- `t.radius(xs|sm|md|lg|xl|pill)`: 6, 10, 12, 20, 24, 999px
- `t.numeric-size(sm|md|lg|xl|xxl|display)`: 13, 22, 30, 38, 44, 80px, for tabular numbers (`app-amount` sizes, the timer, chart values)
- `@include t.icon-size(xs|sm|md|lg)`: 16, 18, 20, 24px; sets a `mat-icon`'s font-size, width and height together
- `@include t.card-title`: the card title role
- Breakpoints: `medium` 600, `expanded` 840, `large` 1200. Use `@include t.up(expanded)` / `t.down(expanded)`.
- Elevation: `var(--pd-sys-elevation-1)` (raised), `var(--pd-sys-elevation-2)` (toasts).
- `@include t.transition(fast|slow, property…)`: see [Motion](#motion)
- `@include t.focus-ring($inset: true)`, `@include t.svg-focus-ring('.shape')`: see [Focus](#focus)

## Motion

Motion confirms what the user did; it never decorates. There are two speeds and one easing (tabs take `slow` as `animationDuration="250ms"`):

| Speed  | Time  | Use                                                                    |
| ------ | ----- | ---------------------------------------------------------------------- |
| `fast` | 150ms | Feedback on a control: hover, selected, a chevron turning              |
| `slow` | 250ms | Something that crosses the screen, such as a row settling after a drag |

Name the properties, never `all`: `@include t.transition(fast, background-color, transform)`. In TypeScript use `var(--pd-sys-motion-fast)` and `var(--pd-sys-motion-easing)`. Both speeds become 0 when the user asks for reduced motion, so a component needs no media query. Material's own components do the same by themselves.

## Focus

Keyboard focus is a 2px primary ring, and `styles.scss` draws it everywhere: around the app's own controls through `:where(:focus-visible)`, and around Material's through `mat.strong-focus-indicators`. A component normally writes nothing. The exceptions:

- **The parent clips the ring** (a button that fills a card with `overflow: hidden`): `&:focus-visible { @include t.focus-ring($inset: true); }`.
- **An SVG group takes the focus** (a chart bar): `@include t.svg-focus-ring('.bar-frame')` strokes that shape, which stands a little outside the bar.
- **The background is primary or inverse** (the balance card, a toast), where a primary ring does not show: `@include mat.strong-focus-indicators((border-color: …))` on the container, with a colour that has a pair in the contrast check.

## Navigation

- **Below 840px:** `app-bottom-nav` shows Today, Tasks, Pomodoro, Scores and More (a menu with Goals, Rewards and Settings).
- **Toasts below 840px** sit above the bottom nav, never on it, so the tabs stay usable while one shows.
- The **Quick actions** menu in the Today header offers Start focus and New daily task at every width. It scrolls with the page so controls stay reachable.
- **840px and up:** a persistent `mat-sidenav` rail with every section.

## Component mapping

| Design             | Build with                                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Primary button     | `mat-flat-button`                                                                                                    |
| Tonal button       | `matButton="tonal"`                                                                                                  |
| Outline / text     | `mat-stroked-button` / `mat-button`                                                                                  |
| Destructive action | `class="pd-danger"` on a flat, outlined, text or icon button, or a `mat-menu-item`; `[danger]` on an `app-list-row`  |
| Card               | `mat-card appearance="outlined"` (default elevated is also restyled flat-white)                                      |
| Hero balance card  | `mat-card` + local `mat.card-overrides` (see `balance-widget.scss`)                                                  |
| Difficulty buttons | `mat-stroked-button.pd-difficulty` with an `app-amount size="sm" tone="reward" [showSign]="true"` as the second line |
| Period filter      | `app-period-filter`; for other 2–4 option views `app-segmented-control`, which hides the checkmark itself            |
| Badges             | `app-badge`                                                                                                          |
| Icon tile          | `app-icon-tile`                                                                                                      |
| Progress bar       | `mat-progress-bar`                                                                                                   |
| Progress ring      | `app-progress-ring` (wraps `mat-progress-spinner` and adds a track)                                                  |
| Fields             | `mat-form-field appearance="outline"`                                                                                |
| Dialog / confirm   | `MatDialog`                                                                                                          |
| Toast              | `MatSnackBar` via `SnackBarService`; elevation 2, swipe to dismiss; `offer` adds an action, `explain` stays longer   |
| Switch             | `mat-slide-toggle`                                                                                                   |
| Icons              | `mat-icon` with Material Symbols Rounded (registered in `app.config.ts`); add `.pd-icon-filled` for active/filled    |
| Charts             | `app-bar-chart`; `primary`, `secondary`, `inverse-primary`, `success` and `reward` tones, axes `.pd-num`             |

An SVG chart draws at its container's measured width, one user unit per pixel, via `(appObserveWidth)` (`shared/directives/observe-width.ts`). A fixed `viewBox` shrinks axis text to about 5px on a phone.

## Local overrides

To restyle one instance, include the component's overrides mixin inside the component selector:

```scss
@use '@angular/material' as mat;

.hero {
  @include mat.card-overrides(
    (
      elevated-container-color: var(--mat-sys-primary),
    )
  );
}
```

If Sass reports an unknown token name, check the component's Styling tab on material.angular.dev for your installed version.

## Core components (`src/app/shared/components`)

Use these before reaching for raw Material in a feature. A live gallery is at `/design-system`, registered in dev builds only (`app.routes.ts`). It also shows the main colour roles in both schemes side by side, and the type, spacing, radius, icon, elevation and motion scales.

| Component         | Selector                            | Inputs / outputs                                                                      | Use                                                                        |
| ----------------- | ----------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| PageHeader        | `app-page-header`                   | `title`, `eyebrow?`, `eyebrowLink?`; project `[pageActions]`                          | Top of every page. With `eyebrowLink` the eyebrow is the way back          |
| SectionCard       | `app-section-card`                  | `heading?`, `actionLabel?`, `(action)`; project `[sectionTools]` + body               | Any titled card block (Earnings, Up next…)                                 |
| ListRow           | `app-list-row`                      | `icon`, `label`, `link?`, `danger`, `(action)`; project the hint                      | A page or a dialog to open, in a list. Not for the main action of a card   |
| StatCard          | `app-stat-card`                     | `label`, `hint?`, `hintTone`; project the value                                       | Small KPI tiles                                                            |
| Amount            | `app-amount`                        | `value`, `size` sm/md/lg/xl, `tone`, `showSign`, `unit` = ₴                           | Every money value. Formats with uk-UA grouping                             |
| Badge             | `app-badge`                         | `tone` neutral/primary/reward/success/danger, `icon?`, `filledIcon`                   | Status and reward pills                                                    |
| IconTile          | `app-icon-tile`                     | `icon`, `tone` neutral/success, `size` sm/md, `fill?` (a category's colour), `label?` | The icon square on a card or list row, 40px; `sm` (28px) in a chart legend |
| StreakBadge       | `app-streak-badge`                  | `days`, `compact`                                                                     | Streaks; shows "Start a streak today" at 0                                 |
| SegmentedControl  | `app-segmented-control`             | `options`, `[(value)]`, `ariaLabel`, `fullWidth`                                      | Period and view filters (2–4 options)                                      |
| PeriodFilter      | `app-period-filter`                 | `filter`, `ariaLabel?`, `(filterChange)`                                              | 7/14/30-day presets with custom date range picker                          |
| BarChart          | `app-bar-chart`                     | `bars`, `scale`, `ariaLabel`, `legend?`                                               | Bar charts; the consumer aggregates and frames it                          |
| ProgressRing      | `app-progress-ring`                 | `value` 0–100, `diameter`; project the text, which is all a screen reader gets        | The time left in a focus session; a count such as 3/5                      |
| EmptyState        | `app-empty-state`                   | `heading`, `message?`, `actionLabel?`, `actionIcon`, `(action)`                       | Empty lists, with the mascot                                               |
| CelebrationDialog | via `CelebrationService.show(data)` | `title`, `subtitle?`, `amount?`, `canUndo?` → `'dismissed' \| 'undo'`                 | Goal completed, streak milestones                                          |
| ConfirmDialog     | via `ConfirmService.ask(data)`      | unchanged API; `isDestructive` now paints the error colour                            | Destructive confirmation                                                   |
| BottomNav         | used by `Layout`                    | see Navigation                                                                        | App shell only                                                             |

Rules:

- Money is always `app-amount`. Never interpolate `{{ x }} ₴` by hand. Where a component cannot render (SVG `<text>`, attribute bindings, aria labels) use the `money` pipe (`MoneyPipe`, `shared/pipes/money.pipe.ts`); in TypeScript strings such as snackbar messages use `MONEY_FORMAT` from `shared/constants/money-format.const.ts`. All three show the stored whole hryvnias with no decimals (see Money in [schema.md](./schema.md#money)).
- Use `CelebrationService` for earning moments, and `SnackBarService` for everything else ("Morning run done · +200 ₴").
- A completed task or goal looks the same everywhere: an `app-icon-tile` with `check_circle` and the `success` tone, and its title in `on-surface-variant`. A claimed reward has the same quiet title, but keeps its category tile and says "Claimed" in a badge. Nothing is faded.
- A page reached only from another page links back to it with `eyebrowLink`. An installed app has no browser back button.
- Put the rows of a list in one plain element of their own: `app-list-row` places its dividers and trims its padding by position.
- One `app-page-header` per routed page. The route's `title` has the same text; `AppTitleStrategy` adds the app name for the browser tab.
- An empty state, a zero or a "None" appears only once the data has been read. Until then the frame (header, filters, card headings) stays and the data's place is blank. How to wire it: [code_style.md, Not loaded is not empty](./code_style.md#not-loaded-is-not-empty).

## Responsive layout

One codebase serves a phone held in one hand and a wide desktop window, and both are first-class. A UI change is not done until it fits both. The reference widths are 360px (the floor), 390px (a typical phone), 600px, 840px, 1024px, 1280px and 1920px.

### The contract

- **Nothing overflows.** At every width from 360px up, no text leaves its box, nothing is cut off without an ellipsis, and nothing scrolls sideways: not the page, not a tab, not a dialog.
- **A component fits the container it is given.** It does not know how wide the screen is and must not assume a width. The same card sits in a 320px phone column and a 900px desktop column.
- **Design for the worst content, not the demo content.** The longest text the form allows, typed as one unbroken word; a seven-digit amount; a 365-day streak; an empty list and a long one. "Morning run, +100 ₴" fits everywhere and proves nothing.
- **Phone first, then use the space.** Start from one column at 360px. On a wide screen add columns rather than stretching the phone layout. The shell caps the content at 1200px.

### The viewport is not the container

`t.up()` and `t.down()` test the **viewport**. From 840px the side rail takes 240px, so at 840px the content column is about 536px wide, narrower than on a 600px screen. A component that goes two-column "because the screen is wide" breaks exactly there. The dashboard's stat tiles and the ten daily-score buttons did, until they were made to respond to their own width.

- Inside a page, use layouts that respond to their own width: `grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr))`, or `flex-wrap: wrap` with a `flex-basis`. No breakpoint is involved, so they are right in any container.
- Take the minimum from the worst content, not from a round number: a stat tile is 228px because that is "9 999 999 ₴/day" plus the tile's padding, and a little slack for Linux, which rounds each glyph to a whole pixel.
- Where a full-row item sits in the same container, use `flex-wrap`. `auto-fit` only drops a column that nothing crosses, so an item spanning `1 / -1` leaves an empty third column on a wide screen (`dashboard.scss`).
- Where the count must step (five or ten buttons, two or four tiles) rather than be whatever fits, group the items and let the groups wrap. Plain `auto-fit` leaves a ragged last row: nine buttons and one (`score-input.scss`, `spending-analytics.scss`).
- Keep `t.up()` and `t.down()` for what really depends on the screen: the shell, page padding, type size, and a phone's full-width action button.

### What breaks, and the fix

Each row has happened in this repo.

| Symptom                                           | Cause                                                                                  | Fix                                                                         |
| ------------------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| The page scrolls sideways under a plain grid      | A bare `display: grid` has one `auto` column, which grows to its widest child          | `grid-template-columns: minmax(0, 1fr)`                                     |
| One long word widens a card                       | Flex and grid items default to `min-width: auto`, and a word does not break by default | `min-width: 0` on the item, `overflow-wrap: anywhere` on the text           |
| A row of controls runs off the edge               | The row cannot wrap, or its buttons cannot shrink                                      | `flex-wrap: wrap`; let buttons shrink and their labels wrap                 |
| A dialog or panel is wider than a phone           | A fixed `width` or `min-width` in px                                                   | `min(320px, 100%)`, or `max-width`                                          |
| A money value spills out of a half-width tile     | `app-amount` never wraps                                                               | Size the tile's column from the amount: `minmax(min(100%, 176px), 1fr)`     |
| A money value spills out of a wrapping button     | Material's `min-width: 64px` replaces the content minimum a flex item has by default   | `min-width: min-content` on the button (`.pd-difficulty`)                   |
| Chart text shrinks to 5px, or the chart scrolls   | A fixed `viewBox`, or a minimum width                                                  | Draw at the measured width with `(appObserveWidth)`                         |
| A long name runs across a chart                   | SVG `<text>` can neither wrap nor truncate                                             | HTML laid over the chart                                                    |
| Text is clipped at the bottom                     | A fixed `height`, such as `mat-list-item`'s line heights                               | `min-height`; plain markup instead of `mat-list`                            |
| A layout is cramped at 840px although it fits 600 | A viewport breakpoint used for a component's own layout                                | See [The viewport is not the container](#the-viewport-is-not-the-container) |

### User-entered text

Titles, names and notes are data. A layout has to survive the longest value a form allows, typed as one unbroken word (a pasted URL).

- An element that shows user-entered text sets `overflow-wrap: anywhere`, and the flex or grid item that holds it sets `min-width: 0`. Without both, one long word widens the card and the page scrolls sideways. That includes text quoted elsewhere: a confirm message, a snackbar, a dialog subtitle. `t.card-title` already sets the wrap.
- Wrap by default. Truncate with an ellipsis only where the full text is on the same screen anyway, such as the donut centre above its legend.
- SVG `<text>` can neither wrap nor truncate, so user text is HTML, laid over the chart if need be.
- Length limits live in `shared/constants/text-length.const.ts`, one each for titles, category names, difficulty names and notes. Apply one with `maxLength()` in the form schema; `[formField]` copies it to the input's `maxlength`, so the browser cuts a longer paste. Every new text field gets a limit.
- `e2e/src/long-text.spec.ts` pastes oversized text at 360px and fails if the page scrolls sideways.

### Touch and pointer

- **Touch targets are 44px at every width.** A tablet shows the desktop layout and is still touched with a finger.
- **Nothing depends on hover.** Whatever a hover reveals (a chart value, a tooltip) is also reachable by tap and by keyboard focus, and the copy does not say "hover".
- **Text sets the height.** Anything that holds text takes `min-height`, never `height`: a label can wrap to two lines on a phone, and the user can raise the font size.
- **Fixed elements belong to the shell.** The bottom nav sits outside the scrolling area and accounts for `env(safe-area-inset-*)`. A page never adds its own fixed or sticky bar.

### Verifying

`e2e/src/layout-audit.spec.ts` runs with `npm run e2e`. At each reference width it opens every list empty, then seeds the worst content the forms allow and opens every screen (route, tab, dialog), and fails on any text outside its box, any text cut off without an ellipsis, and anything that scrolls sideways.

- **A new route, tab, dialog or other state with its own layout gets an entry in the audit's `SCREENS`.** A route without one fails the audit; a dialog without one is simply not checked, so add it.
- **A new list gets its empty state in the audit's `EMPTY_SCREENS`.**
- **A new field that shows user data gets its worst case in the audit's seed.**
- **`KNOWN_GAPS` may only shrink.** It lists the screens that do not fit yet. Never add an entry to make new work pass; an entry whose screen fits again fails the audit until it is deleted.
- **To look at the result**, run `LAYOUT_AUDIT_SCREENSHOTS=1 npx playwright test layout-audit` and open `test-results/layout-audit/<width>/<screen>.png`. Add `-g "at 360px"` for one width.
- **The audit measures; it cannot judge.** Touch-target size, hover-only behaviour, vertical clipping, and whether a wide screen is used well are still yours to check in the screenshots at 360px and 1280px.

## Enforcement

`scripts/check-ui.mjs` runs in `npm run lint`, after the skills check and before Prettier and ESLint. It records legacy violations per file and rule in `scripts/ui-baseline.json`, and fails any file that gains one. The baseline may only shrink.

| Rule                                    | Fails on                                                                                                 | Use instead                                               |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `raw-hex`, `raw-rgb`, `raw-named-color` | Literal colours in styles or templates                                                                   | `var(--mat-sys-*)`, `var(--pd-sys-*)`                     |
| `var-fallback`                          | `var(--token, fallback)`                                                                                 | The token alone                                           |
| `raw-media`                             | `@media`                                                                                                 | `t.up()`, `t.down()`                                      |
| `raw-radius`                            | `border-radius` in px                                                                                    | `t.radius()`                                              |
| `raw-spacing`                           | px, rem or em in `padding`, `margin`, `gap`                                                              | `t.space()`                                               |
| `raw-shadow`                            | A `box-shadow` other than an elevation token or `none`                                                   | `var(--pd-sys-elevation-1)`, `var(--pd-sys-elevation-2)`  |
| `raw-motion`                            | `transition` or `animation` in a component                                                               | `t.transition()`                                          |
| `raw-outline`                           | `outline` in a component, `none` included; not a Material `outline-color` token                          | Nothing: `styles.scss` draws it. `t.focus-ring()`         |
| `raw-danger`                            | A Material button, icon or menu token set to the error colour. A plain `color` on a button is not caught | `class="pd-danger"`                                       |
| `raw-font-family`                       | `font-family` in a component                                                                             | Type roles, `t.numeric`                                   |
| `raw-font-size`                         | A px or rem size in `font-size` or `font`                                                                | Type roles, `t.numeric-size()`, `t.icon-size()`           |
| `local-token`                           | A `$variable` or `--custom-property` defined in a component                                              | Ask, then add it to `styles.scss` or `_tokens.scss`       |
| `ng-deep`                               | `::ng-deep`                                                                                              | `mat.<component>-overrides`                               |
| `hand-formatted-money`                  | `{{ x }} ₴`, `₴ {{ x }}`, `\| currency`                                                                  | `app-amount`                                              |
| `m2-color-attr`, `m2-button`            | `color="primary"` and friends, `mat-raised-button`                                                       | Theme defaults, `mat-flat-button`, `matButton="tonal"`    |
| `inline-style`                          | `style="..."`                                                                                            | The component `.scss`                                     |
| `emoji`                                 | Emoji in a template                                                                                      | `mat-icon`                                                |
| `feature-toolbar`                       | `mat-toolbar`                                                                                            | `app-page-header`                                         |
| `raw-toggle-group`                      | `mat-button-toggle-group` outside `app-segmented-control`                                                | `app-segmented-control`                                   |
| `mascot`                                | The mascot image outside `app-empty-state` and the celebration dialog                                    | Nothing: it is a reward                                   |
| `inline-template`                       | `template:` or `styles:` in a component, which the check cannot see                                      | `templateUrl`, `styleUrl`                                 |
| `raw-snackbar`, `raw-dialog`            | `inject(MatSnackBar)`; opening `ConfirmDialog` or `CelebrationDialog` directly                           | `SnackBarService`, `ConfirmService`, `CelebrationService` |
| `page-header`                           | A routed page without exactly one `app-page-header`                                                      | One `app-page-header`                                     |

- **Locally:** `node scripts/check-ui.mjs [file...]` checks everything, or reports only the given files. After _removing_ violations, `--update-baseline` locks the improvement in; it refuses while anything has regressed. Never edit the baseline by hand.
- **Adding a rule:** add it to `check-ui.mjs` and to this table, confirm that only the new rule regresses, then run `--update-baseline --accept-new-rule=<id>` to record its legacy hits.
- **CI:** `--baseline-against=<base commit>` fails a pull request whose baseline grew for any rule that already existed on the base branch.
- **Claude Code:** `.claude/settings.json` runs the check after every edit under `src/app` and again before Claude ends a turn, denies edits to the baseline, and asks before `check-ui.mjs` changes. `.claude/rules/design-system.md` points Claude at the UI skill when it reads a UI file.
- **Contrast:** `scripts/check-contrast.mjs` runs beside it in `npm run lint:ui` and has no baseline: every pair passes. See [Contrast](#contrast).
- **Layout** is checked separately, by the layout audit in `npm run e2e`: see [Verifying](#verifying).
- **Not checked:** how a screen looks in dark mode, copy, touch targets, hover-only behaviour, and colour roles such as amber meaning "earned". Those stay with the skill's checklist and review.
