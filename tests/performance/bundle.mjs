import console from 'node:console';
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

// Inspect release output only. The PWA also precaches assets outside the
// initial document's module graph, so keep those totals separate.
const index = readFileSync('dist/index.html', 'utf8');
const assets = readdirSync('dist/assets').map((name) => 'assets/' + name);
const files = ['index.html', ...assets].map((name) => {
  const content = readFileSync('dist/' + name);
  return {
    name,
    linked: name === 'index.html' || index.includes('/' + name),
    bytes: content.length,
    gzipBytes: gzipSync(content, { level: 9 }).length,
  };
});
const initialJs = files.filter(
  (file) => file.linked && file.name.endsWith('.js'),
);
if (!initialJs.length) throw new Error('No entry script in release HTML.');
console.table(files);
console.log(
  'Initial JS gzip bytes',
  initialJs.reduce((total, file) => total + file.gzipBytes, 0),
);
