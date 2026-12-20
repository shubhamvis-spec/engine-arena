import { mkdir, copyFile, access, writeFile, readdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const packageRoot = resolve('node_modules/stockfish');
const publicEngine = resolve('public/engine');
await mkdir(publicEngine, { recursive: true });

async function findPackageFile(fileName) {
  const entries = await readdir(packageRoot, { recursive: true });
  const relativePath = entries.find(entry => entry === fileName || entry.endsWith('/' + fileName));
  if (!relativePath) throw new Error('Stockfish package is missing ' + fileName);
  return join(packageRoot, relativePath);
}

for (const file of ['stockfish-19-single.js', 'stockfish-19-single.wasm']) {
  const source = await findPackageFile(file);
  await access(source);
  await copyFile(source, resolve(publicEngine, file));
}

const licenseCandidates = ['LICENSE', 'LICENSE.txt', 'COPYING.txt'];
let copiedLicense = false;
for (const file of licenseCandidates) {
  try {
    const source = await findPackageFile(file);
    await copyFile(source, resolve(publicEngine, 'LICENSE.txt'));
    copiedLicense = true;
    break;
  } catch {
    // Try the next standard license filename.
  }
}
if (!copiedLicense) {
  await writeFile(
    resolve(publicEngine, 'LICENSE-NOTICE.txt'),
    'Stockfish 19 WebAssembly engine. GPL-3.0-or-later. License: https://www.gnu.org/licenses/gpl-3.0.txt\nEngine project: https://github.com/nmrugg/stockfish.js\n'
  );
}

const ortDist = resolve('node_modules/onnxruntime-web/dist');
const ortPublic = resolve('public/engine/ort');
await mkdir(ortPublic, { recursive: true });
for (const file of await readdir(ortDist)) {
  if (file.endsWith('.wasm') || file.endsWith('.mjs')) {
    await copyFile(resolve(ortDist, file), resolve(ortPublic, file));
  }
}
