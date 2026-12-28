#!/usr/bin/env node
// Contrast guard for the theme in src/styles.scss: checks the colour pairs listed here, in light and dark,
// against WCAG 2.1 AA. Runs in `npm run lint:ui`. See docs/design_system.md#contrast.
//
//   node scripts/check-contrast.mjs            fail on a pair below its minimum
//   node scripts/check-contrast.mjs --verbose  also print every ratio
import { readFileSync } from 'node:fs';

const TEXT = 4.5;
const GRAPHIC = 3;
const PAGE = 'surface';
const CARD = 'surface-container-lowest';
// Material tints a hovered or focused button or menu item with a share of its own text colour. The hover share
// is Material's; the focus share is the theme's, or Material's 0.12 when the theme sets none.
const HOVER_TINT = 0.08;
const MATERIAL_FOCUS_TINT = 0.12;

// [foreground, backgrounds it is drawn on, minimum]. The colours that fall short on purpose are left out:
// see "Contrast" in docs/design_system.md.
const PAIRS = [
  ['on-surface', [PAGE, CARD, 'surface-container', 'surface-container-high', 'surface-container-highest'], TEXT],
  ['on-surface-variant', [PAGE, CARD, 'surface-container-low', 'surface-container'], TEXT],
  ['primary', [PAGE, CARD], TEXT],
  ['primary', ['surface-container'], GRAPHIC],
  ['on-primary', ['primary'], TEXT],
  ['on-primary-container', ['primary-container'], TEXT],
  ['on-secondary-container', ['secondary-container'], TEXT],
  ['secondary', [CARD], GRAPHIC],
  ['tertiary', [PAGE, CARD], TEXT],
  ['on-tertiary-container', ['tertiary-container'], TEXT],
  ['error', [PAGE, CARD], TEXT],
  ['on-error', ['error'], TEXT],
  ['on-error-container', ['error-container'], TEXT],
  ['pd-success', [PAGE, CARD, 'surface-container-low', 'pd-success-container'], TEXT],
  ['inverse-on-surface', ['inverse-surface'], TEXT],
  ['pd-toast-action', ['inverse-surface'], TEXT],
  ['pd-on-category', ['outline'], GRAPHIC],
];

// Text colours of buttons and menu items, checked on each background with the stronger of the two tints on it.
const TINTED = [
  ['primary', [PAGE, CARD], TEXT],
  ['error', [PAGE, CARD], TEXT],
  ['on-primary', ['primary'], TEXT],
  ['on-error', ['error'], TEXT],
  ['on-secondary-container', ['secondary-container'], TEXT],
  ['pd-toast-action', ['inverse-surface'], TEXT],
];

const styles = readFileSync('src/styles.scss', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const colors = new Map();
// `name: light-dark(#light, #dark)`, or one hex for both schemes, in the theme overrides, and
// `--pd-sys-name: …` among the extensions.
for (const [, extension, name, light, dark, both] of styles.matchAll(
  /^\s*(--pd-sys-)?([a-z][a-z-]*):\s*(?:light-dark\((#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\)|(#(?:[0-9a-f]{3}){1,2})\b)/gim,
)) {
  colors.set(extension ? `pd-${name}` : name, { light: light ?? both, dark: dark ?? both });
}
const focusTint = Number(/^\s*focus-state-layer-opacity:\s*([\d.]+)/m.exec(styles)?.[1] ?? MATERIAL_FOCUS_TINT);

function channels(hex) {
  const digits = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, '$&$&') : hex;
  return [1, 3, 5].map((at) => parseInt(digits.slice(at, at + 2), 16) / 255);
}

function luminance(color) {
  const [r, g, b] = color.map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(foreground, background, tint) {
  const front = channels(foreground);
  const back = channels(background).map((channel, i) => channel * (1 - tint) + front[i] * tint);
  const [lighter, darker] = [luminance(front), luminance(back)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

const failures = [];
let checked = 0;
const tinted = Math.max(HOVER_TINT, focusTint);
const checks = [...PAIRS.map((pair) => [...pair, 0]), ...TINTED.map((pair) => [...pair, tinted])];
for (const [foreground, backgrounds, minimum, tint] of checks) {
  for (const background of backgrounds) {
    for (const scheme of ['light', 'dark']) {
      const pair = `${foreground} on ${tint ? 'hovered or focused ' : ''}${background}, ${scheme}`;
      const [front, back] = [colors.get(foreground)?.[scheme], colors.get(background)?.[scheme]];
      // A renamed or reformatted token must not drop out of the check unnoticed.
      if (!front || !back) {
        failures.push(`${pair}: no hex or light-dark(#rrggbb, #rrggbb) value for ${front ? background : foreground}`);
        continue;
      }
      checked++;
      const value = ratio(front, back, tint);
      const line = `${pair}: ${value.toFixed(2)}:1, needs ${minimum}:1 (${front} on ${back})`;
      if (value < minimum) failures.push(line);
      else if (process.argv.includes('--verbose')) console.log(line);
    }
  }
}

if (failures.length) {
  console.error('Contrast check failed (src/styles.scss):\n');
  for (const failure of failures) console.error(`  ${failure}`);
  console.error('\nChange the colour in src/styles.scss, not the minimum. Rules: docs/design_system.md#contrast');
  process.exit(1);
}
console.log(`Contrast check passed: ${checked} pairs.`);
