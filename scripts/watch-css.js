// @ts-check
/**
 * @fileoverview Thin wrapper so `npm run watch:css` gives a friendly message
 * pointing at the real watch command. Kept as a separate script (rather than
 * inlining --watch into package.json's build:css) so the one-shot build
 * command stays simple and CI-friendly, while local dev gets a clear,
 * documented watch entrypoint.
 *
 * NOTE: this watches and recompiles Tailwind source into dist-css/ on every
 * save, but does NOT re-run copy-css.js automatically (that final hop is
 * cheap and intentionally manual here to keep this script simple). After
 * your CSS looks right, run `npm run build:css` once to sync the compiled
 * output to src/popup/_compiled.css and src/options/_compiled.css, then
 * reload the unpacked extension in Chrome.
 */
import { spawn } from 'child_process';

console.log('👀 Watching Tailwind sources for changes (Ctrl+C to stop)...\n');

const child = spawn(
  'npx',
  [
    'postcss',
    'src/popup/popup.tw.css',
    'src/options/options.tw.css',
    '--dir',
    'dist-css',
    '--base',
    'src',
    '--watch'
  ],
  { stdio: 'inherit', shell: true }
);

child.on('exit', (code) => process.exit(code ?? 0));
