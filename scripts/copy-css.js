// @ts-check
/**
 * @fileoverview postcss-cli (per package.json's `build:css` script) compiles
 * src/popup/popup.tw.css and src/options/options.tw.css into
 * dist-css/popup/popup.tw.css and dist-css/options/options.tw.css
 * (mirroring the --base src structure).
 *
 * This script copies those compiled files back next to their source HTML
 * as `_compiled.css` (the filename the HTML files actually link to) and
 * removes the now-redundant dist-css/ intermediate folder.
 */
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_CSS = path.join(ROOT, 'dist-css');

const TARGETS = [
  { compiled: 'popup/popup.tw.css', finalName: 'popup.css', dir: 'src/popup' },
  { compiled: 'options/options.tw.css', finalName: 'options.css', dir: 'src/options' }
];

async function run() {
  for (const target of TARGETS) {
    const compiledPath = path.join(DIST_CSS, target.compiled);
    const finalPath = path.join(ROOT, target.dir, '_compiled.css');

    const exists = await fs
      .access(compiledPath)
      .then(() => true)
      .catch(() => false);

    if (!exists) {
      console.warn(`⚠️  Expected compiled CSS not found at ${compiledPath}. Did postcss-cli run successfully?`);
      continue;
    }

    await fs.copyFile(compiledPath, finalPath);
    console.log(`✅ Compiled CSS ready: ${target.dir}/_compiled.css`);
  }

  await fs.rm(DIST_CSS, { recursive: true, force: true });
}

run().catch((err) => {
  console.error('❌ copy-css failed:', err);
  process.exit(1);
});
