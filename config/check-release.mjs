import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { env } from 'node:process';
import { resolvePagesPath } from './base-path.ts';
import { loadEnv } from 'vite';

const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const { version } = json('package.json');
const lock = json('package-lock.json');
assert.equal(lock.version, version);
assert.equal(lock.packages[''].version, version);
assert.match(version, /^\d+\.\d+\.\d+(?:-rc\.[1-9]\d*)?$/);
if (env.GITHUB_REF_TYPE === 'tag')
  assert.equal(env.GITHUB_REF_NAME, 'v' + version);

const tracked = execFileSync('git', ['ls-files', '-z'], {
  encoding: 'utf8',
}).split('\0');
const privateFiles =
  /(^|\/)(?:private\/|playwright\/\.auth\/|\.env(?:\.|$)|(?:raagone|pulselite)-playlist.*\.json$)|\.(?:(?:raagone|pulselite)\.json|mp[234]|m4[ab]|wav|wave|flac|ogg|oga|opus|aac|web[am]|aiff?|p12|pfx|pem|key|sqlite\d*)$/i;
assert(
  !tracked.some((path) => path !== '.env.example' && privateFiles.test(path)),
  'Review tracked private files, credentials or media before publishing.',
);

const base = resolvePagesPath(
  loadEnv('production', '.', 'RAAGONE_').RAAGONE_BASE_PATH,
  env.GITHUB_REPOSITORY,
);
const manifest = json('dist/manifest.webmanifest');
for (const field of ['id', 'start_url', 'scope'])
  assert.equal(manifest[field], base);
const html = readFileSync('dist/index.html', 'utf8');
assert(
  html.includes('Content-Security-Policy') &&
    !html.includes('http://127.0.0.1:'),
  'Expected the release CSP. Do not publish a test build.',
);

// Keep the artifact limited to the built player and notices. No source maps,
// test output, recordings, unexpected public files or links into the workspace.
const files = [
  /^index\.html$/,
  /^manifest\.webmanifest$/,
  /^sw\.js$/,
  /^workbox-[a-f0-9]+\.js$/,
  /^icon-192\.png$/,
  /^icon-512\.png$/,
  /^LICENSE\.txt$/,
  /^THIRD_PARTY_NOTICES\.txt$/,
  /^assets\/index-[\w-]+\.js$/,
  /^assets\/index-[\w-]+\.css$/,
  /^assets\/tidal-grooves-[\w-]+\.webp$/,
];
const hashes = {};
function inspect(directory) {
  const root = 'dist/' + directory;
  assert(lstatSync(root).isDirectory());
  for (const name of readdirSync(root)) {
    const path = directory + name;
    const stat = lstatSync(root + name);
    if (path === 'assets' && stat.isDirectory()) {
      inspect('assets/');
      continue;
    }
    const index = files.findIndex((rule) => rule.test(path));
    assert(
      index >= 0 && stat.isFile() && stat.nlink === 1 && stat.size > 0,
      'Unexpected, empty or linked file in dist. Review the build before publishing.',
    );
    files.splice(index, 1);
    hashes[path] = createHash('sha256')
      .update(readFileSync(root + name))
      .digest('hex');
  }
}
inspect('');
assert.equal(files.length, 0, 'Missing required Pages asset');
if (env.GITHUB_OUTPUT)
  appendFileSync(env.GITHUB_OUTPUT, 'hashes=' + JSON.stringify(hashes) + '\n');
