import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import pkg from '../../package.json' with { type: 'json' };

const routes = {
  home: 'RaagOne',
  search: 'Search',
  library: 'Music library',
  playlists: 'Playlists',
  favorites: 'Favorites',
  'now-playing': 'Now Playing',
  queue: 'Queue',
  travel: 'Travel',
  settings: 'Settings',
};
const sha256 = (data: Buffer) =>
  createHash('sha256').update(data).digest('hex');

function expectedFiles(): Record<string, string> {
  if (process.env.RAAGONE_LIVE_URL)
    return JSON.parse(process.env.RAAGONE_ASSET_HASHES!);
  const files = readdirSync('dist', {
    recursive: true,
    withFileTypes: true,
  }).filter((file) => file.isFile());
  return Object.fromEntries(
    files.map((file) => {
      const path = file.parentPath.endsWith('assets')
        ? 'assets/' + file.name
        : file.name;
      return [path, sha256(readFileSync('dist/' + path))];
    }),
  );
}

test('release assets, all routes and offline reload under the Pages scope', async ({
  baseURL,
  page,
  context,
  request,
}) => {
  const base = new URL(baseURL!);
  const files = expectedFiles();
  expect(Object.keys(files)).toHaveLength(11);
  for (const [name, hash] of Object.entries(files)) {
    const asset = new URL(name, base);
    expect(asset.href.startsWith(base.href)).toBe(true);
    const response = await request.get(asset.href, { maxRedirects: 0 });
    expect(response.status(), name).toBe(200);
    expect(sha256(await response.body()), name).toBe(hash);
    if (name === 'manifest.webmanifest') {
      const manifest = await response.json();
      expect(manifest).toMatchObject({
        name: 'RaagOne',
        short_name: 'RaagOne',
        id: base.pathname,
        scope: base.pathname,
        start_url: base.pathname,
        display: 'standalone',
      });
      expect(manifest.icons.map((icon: { src: string }) => icon.src)).toEqual([
        'icon-192.png',
        'icon-512.png',
      ]);
    }
  }
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.name));
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(String(response.status()));
  });
  page.on('request', (req) => {
    if (!req.url().startsWith(base.href) || req.resourceType() === 'media')
      errors.push('Unexpected request outside the app shell');
  });
  await page.goto('./#library');
  await expect(
    page.getByRole('heading', { level: 1, name: routes.library, exact: true }),
  ).toBeVisible();
  await expect(page.locator('meta[name=application-version]')).toHaveAttribute(
    'content',
    pkg.version,
  );
  await expect(page.locator('link[rel=manifest]')).toHaveAttribute(
    'href',
    base.pathname + 'manifest.webmanifest',
  );
  const nav = page.getByRole('navigation', { name: 'Application' });
  await expect(nav.getByRole('link')).toHaveCount(Object.keys(routes).length);
  for (const [id, title] of Object.entries(routes)) {
    const link = nav.locator('a[href="#' + id + '"]');
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(
      page.getByRole('heading', { level: 1, name: title, exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(base.href + '#' + id);
    await expect(page).toHaveTitle(
      id === 'home' ? 'RaagOne' : title + ' · RaagOne',
    );
  }
  await expect
    .poll(
      () => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL),
      { timeout: 15000 },
    )
    .toBe(base.href + 'sw.js');
  expect(
    await page.evaluate(
      async () => (await navigator.serviceWorker.ready).scope,
    ),
  ).toBe(base.href);
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Settings' }),
  ).toBeVisible();
  await nav.locator('a[href="#home"]').click();
  await expect(page.locator('.hero')).toBeVisible();
  expect(errors).toEqual([]);
});
