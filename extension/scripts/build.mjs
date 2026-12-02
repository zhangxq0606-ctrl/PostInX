import { build } from 'esbuild';
import { mkdir, cp, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

async function main() {
  await rm(distDir, { recursive: true, force: true });
  await mkdir(path.join(distDir, 'icons'), { recursive: true });

  await Promise.all([
    build({
      entryPoints: [path.join(rootDir, 'src/bridge.ts')],
      bundle: true,
      format: 'iife',
      target: ['chrome120'],
      outfile: path.join(distDir, 'bridge.js'),
    }),
    build({
      entryPoints: [path.join(rootDir, 'src/content.ts')],
      bundle: true,
      format: 'iife',
      target: ['chrome120'],
      outfile: path.join(distDir, 'content.js'),
    }),
    build({
      entryPoints: [path.join(rootDir, 'src/background.ts')],
      bundle: true,
      format: 'esm',
      target: ['chrome120'],
      outfile: path.join(distDir, 'background.js'),
    }),
    build({
      entryPoints: [path.join(rootDir, 'src/popup/popup.ts')],
      bundle: true,
      format: 'esm',
      target: ['chrome120'],
      outfile: path.join(distDir, 'popup.js'),
    }),
  ]);

  await Promise.all([
    cp(path.join(rootDir, 'manifest.json'), path.join(distDir, 'manifest.json')),
    cp(path.join(rootDir, 'src/content.css'), path.join(distDir, 'content.css')),
    cp(path.join(rootDir, 'src/popup/popup.html'), path.join(distDir, 'popup.html')),
    cp(path.join(rootDir, 'src/popup/popup.css'), path.join(distDir, 'popup.css')),
    cp(path.join(rootDir, 'assets/icons/icon16.png'), path.join(distDir, 'icons/icon16.png')),
    cp(path.join(rootDir, 'assets/icons/icon48.png'), path.join(distDir, 'icons/icon48.png')),
    cp(path.join(rootDir, 'assets/icons/icon128.png'), path.join(distDir, 'icons/icon128.png')),
  ]);

  console.log('Built PostInX extension to extension/dist');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
