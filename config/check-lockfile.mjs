import { readFileSync } from 'node:fs';

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
if (lock.lockfileVersion !== 3) throw new Error('Review lockfile format.');

// Bundled dependencies are covered by the enclosing package's digest.
for (const [path, entry] of Object.entries(lock.packages)) {
  if (!path || (entry.inBundle && !entry.resolved)) continue;
  if (
    !/^https:\/\/registry\.npmjs\.org\//.test(entry.resolved) ||
    !/^sha512-[A-Za-z0-9+/]{86}==$/.test(entry.integrity)
  ) {
    throw new Error(
      `Review package registry and SHA-512 integrity for ${path}`,
    );
  }
}
