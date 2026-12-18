import { expect, test } from '@playwright/test';

test('loads the production shell under the Pages path and reloads offline', async ({
  page,
  context,
}) => {
  await page.goto('./');
  const heading = page.getByRole('heading', { name: 'PulseLite' });
  await expect(heading).toBeVisible();
  await expect(heading).toHaveCSS('font-weight', '650');

  const manifestLink = page.locator('link[rel="manifest"]');
  const manifestPath = await manifestLink.getAttribute('href');
  if (!manifestPath) {
    throw new Error('The production shell is missing its manifest URL.');
  }
  const manifest = await page.request.get(
    new URL(manifestPath, page.url()).href,
  );
  expect(await manifest.json()).toMatchObject({
    id: '/PulseLite/',
    display: 'standalone',
    icons: expect.arrayContaining([
      expect.objectContaining({
        src: 'icon-192.png',
        sizes: '192x192',
        type: 'image/png',
      }),
      expect.objectContaining({
        src: 'icon-512.png',
        sizes: '512x512',
        type: 'image/png',
      }),
    ]),
    scope: '/PulseLite/',
    start_url: '/PulseLite/',
  });

  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
    )
    .toBe(true);
  expect(
    await page.evaluate(
      async () => (await navigator.serviceWorker.ready).scope,
    ),
  ).toBe(new URL('./', page.url()).href);
  expect(
    await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL),
  ).toBe(new URL('./sw.js', page.url()).href);
  await context.setOffline(true);
  await page.reload();
  await expect(heading).toBeVisible();
  await expect(heading).toHaveCSS('font-weight', '650');
});
