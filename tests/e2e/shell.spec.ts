import { expect, test } from '@playwright/test';

test('loads the production shell under the Pages path and reloads offline', async ({
  page,
  context,
}) => {
  await page.goto('./');
  const heading = page.getByRole('heading', { name: 'PulseLite' });
  await expect(heading).toBeVisible();
  await expect(heading).toHaveCSS('font-weight', '600');

  const manifestLink = page.locator('link[rel="manifest"]');
  const manifestPath = await manifestLink.getAttribute('href');
  if (!manifestPath) {
    throw new Error('The production shell is missing its manifest URL.');
  }
  const manifest = await page.request.get(
    new URL(manifestPath, page.url()).href,
  );
  expect(await manifest.json()).toMatchObject({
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
  await context.setOffline(true);
  await page.reload();
  await expect(heading).toBeVisible();
  await expect(heading).toHaveCSS('font-weight', '600');
});
