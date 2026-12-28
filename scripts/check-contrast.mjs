#!/usr/bin/env node
// Contrast guard for the theme in src/styles.scss: checks each colour pair the app draws, in light and
// dark, against WCAG 2.1 AA. Runs in `npm run lint:ui`. See docs/design_system.md#contrast.
//
//   node scripts/check-contrast.mjs            fail on a pair below its minimum
//   node scripts/check-contrast.mjs --verbose  also print every ratio
import { readFileSync } from 'node:fs';

const TEXT = 4.5;
const GRAPHIC = 3;
const PAGE = 'surface';
const CARD = 'surface-container-lowest';

// [foreground, backgrounds it is drawn on, minimum]. --pd-sys-reward and the outlines are left out on
// purpose: see "Contrast" in docs/design_system.md.
const PAIRS = [
  ['on-surface', [PAGE, CARD, 'surface-container', 'surface-container-high', 'surface-container-highest'], TEXT],
  ['on-surface-variant', [PAGE, CARD, 'surface-container-low', 'surface-container'], TEXT],
  ['primary', [PAGE, CARD], TEXT],
  ['primary', ['surface-container'], GRAPHIC],
  ['on-primary', ['primary'], TEXT],
  ['on-primary-container', ['primary-container'], TEXT],
  ['on-secondary-container', ['secondary-container'], TEXT],
  ['tertiary', [PAGE, CARD], TEXT],
  ['on-tertiary-container', ['tertiary-container'], TEXT],
  ['error', [PAGE, CARD], TEXT],
  ['on-error', ['error'], TEXT],
  ['on-error-container', ['error-container'], TEXT],
  ['pd-success', [PAGE, CARD, 'surface-container-low', 'pd-success-container'], TEXT],
  ['inverse-on-surface', ['inverse-surface'], TEXT],
  ['inverse-primary', ['inverse-surface'], TEXT],
];

const styles = readFileSync('src/styles.scss', 'utf8');
const colors = {};
// `name: light-dark(#light, #dark)` in the theme overrides, `--pd-sys-name: …` among the extensions.
for (const [, extension, name, light, dark] of styles.matchAll(
  /^\s*(--pd-sys-)?([a-z][a-z-]*):\s*light-dark\((#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\)/gim,
)) {
  colors[extension ? `pd-${name}` : name] = { light, dark };
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a, b) {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

const failures = [];
let checked = 0;
for (const [foreground, backgrounds, minimum] of PAIRS) {
  for (const background of backgrounds) {
    for (const scheme of ['light', 'dark']) {
      const pair = `${foreground} on ${background}, ${scheme}`;
      const [front, back] = [colors[foreground]?.[scheme], colors[background]?.[scheme]];
      // A renamed or reformatted token must not drop out of the check unnoticed.
      if (!front || !back) {
        failures.push(`${pair}: no light-dark(#rrggbb, #rrggbb) value for ${front ? background : foreground}`);
        continue;
      }
      checked++;
      const value = ratio(front, back);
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
