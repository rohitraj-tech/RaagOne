import { expect, test, type Page } from '@playwright/test';
import { wav } from './audio-fixture';

const api = 'https://www.googleapis.com/youtube/v3/search?**';
const embed = 'https://www.youtube-nocookie.com/embed/**';
const id = 'abcdefghijk';
const maliciousTitle = '<img onerror="alert(1)" src="https://example.test/">';

async function openSearch(page: Page) {
  await page.goto('./#search');
  await page
    .getByRole('button', { name: 'Search on YouTube', exact: true })
    .click();
  await page
    .getByRole('checkbox', { name: /I agree to the privacy notice/ })
    .check();
}

test('cancels a pending search and clears credentials when the panel closes', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(api, async (route) => {
    await gate;
    await route.abort();
  });
  try {
    await openSearch(page);
    await page.getByLabel('YouTube Data API key').fill('test-browser-key');
    await page
      .getByLabel('Song, artist or YouTube link')
      .fill('Pending search');
    const request = page.waitForRequest((req) =>
      req.url().startsWith('https://www.googleapis.com/youtube/v3/search?'),
    );
    await page.getByRole('button', { name: 'Find on YouTube' }).click();
    await request;
    await expect(page.getByText('Searching YouTube…')).toBeVisible();
    await page.getByRole('button', { name: 'Close YouTube search' }).click();
    await expect(page.getByText('Searching YouTube…')).toHaveCount(0);
    await page
      .getByRole('button', { name: 'Search on YouTube', exact: true })
      .click();
    await page
      .getByRole('checkbox', { name: /I agree to the privacy notice/ })
      .check();
    await expect(page.getByLabel('YouTube Data API key')).toHaveValue('');
    await expect(page.getByLabel('Song, artist or YouTube link')).toHaveValue(
      '',
    );
  } finally {
    release();
  }
});

test('searches YouTube on demand and opens a visible, isolated player', async ({
  page,
}) => {
  const searchRequests: string[] = [];
  let embedRequests = 0;
  await page.route(api, async (route) => {
    const req = route.request();
    searchRequests.push(new URL(req.url()).searchParams.get('q') ?? '');
    expect(req.headers()['x-goog-api-key']).toBe('test-browser-key');
    expect(req.url()).not.toContain('test-browser-key');
    await route.fulfill({
      json: {
        items: [
          {
            id: { videoId: id },
            snippet: {
              title: 'Synthetic test song',
              channelTitle: 'Synthetic artist',
            },
          },
          {
            id: { videoId: 'lmnopqrstuv' },
            snippet: { title: maliciousTitle },
          },
          {
            id: { videoId: 'invalid-id' },
            snippet: { title: 'Invalid result' },
          },
        ],
      },
    });
  });
  await page.route(embed, async (route) => {
    embedRequests++;
    await route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Mock YouTube player</title>',
    });
  });
  await openSearch(page);
  const field = page.getByLabel('Song, artist or YouTube link');
  await field.fill('Test artist');
  await expect(page.getByRole('list', { name: 'YouTube results' })).toHaveCount(
    0,
  );
  expect(searchRequests).toEqual([]);
  await page.getByRole('button', { name: 'Find on YouTube' }).click();
  await expect(page.getByRole('alert')).toContainText(
    'API key to search by name',
  );
  expect(searchRequests).toEqual([]);
  await page.getByLabel('YouTube Data API key').fill('test-browser-key');
  await field.press('Enter');
  const results = page.getByRole('list', { name: 'YouTube results' });
  await expect(results.getByRole('listitem')).toHaveCount(2);
  await expect(
    results.getByText(maliciousTitle, { exact: true }),
  ).toBeVisible();
  await expect(results.locator('img')).toHaveCount(0);
  expect(searchRequests).toEqual(['Test artist']);
  expect(embedRequests).toBe(0);
  await results
    .getByRole('button', { name: 'Play on YouTube: Synthetic test song' })
    .click();
  const iframe = page.locator(
    'iframe[title="YouTube player for Synthetic test song"]',
  );
  await expect(iframe).toBeVisible();
  await expect(iframe).toHaveAttribute(
    'referrerpolicy',
    'strict-origin-when-cross-origin',
  );
  const frameSize = await iframe.boundingBox();
  expect(frameSize?.width).toBeGreaterThanOrEqual(200);
  expect(frameSize?.height).toBeGreaterThanOrEqual(200);
  await expect.poll(() => embedRequests).toBe(1);
  await page
    .getByRole('navigation', { name: 'Application' })
    .getByRole('link', { name: 'Music library', exact: true })
    .click();
  await expect(iframe).toHaveCount(0);
  await page.goto('./#search');
  await page
    .getByRole('button', { name: 'Search on YouTube', exact: true })
    .click();
  await page
    .getByRole('checkbox', { name: /I agree to the privacy notice/ })
    .check();
  await expect(page.getByLabel('YouTube Data API key')).toHaveValue('');
});

test('plays a pasted link without a key and pauses the library player', async ({
  page,
}) => {
  await page.route(api, (route) => route.abort());
  await page.route(embed, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Mock YouTube player</title>',
    }),
  );
  await page.goto('./');
  await page.getByLabel('Add audio files').setInputFiles({
    name: 'Local tone.wav',
    mimeType: 'audio/wav',
    buffer: wav(8000, 8, 24),
  });
  const local = page.getByRole('region', { name: 'Playback controls' });
  await local.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(local.getByRole('status')).toHaveText('Playing');
  await openSearch(page);
  await expect(local.getByRole('status')).toHaveText('Playing');
  await page
    .getByLabel('Song, artist or YouTube link')
    .fill('https://youtu.be/' + id);
  await page.getByRole('button', { name: 'Find on YouTube' }).click();
  await page
    .getByRole('button', { name: 'Play on YouTube: Linked YouTube video' })
    .click();
  await expect(local.getByRole('status')).toHaveText('Paused');
  const iframe = page.getByTitle('YouTube player for Linked YouTube video');
  await expect(iframe).toBeVisible();
  await local.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(iframe).toHaveCount(0);
  await expect(local.getByRole('status')).toHaveText('Playing');
});

test('shows quota feedback and removes a player when the tab becomes hidden', async ({
  page,
}) => {
  await page.route(api, (route) =>
    route.fulfill({
      status: 403,
      json: { error: { message: 'Raw error should stay hidden' } },
    }),
  );
  await page.route(embed, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Mock YouTube player</title>',
    }),
  );
  await openSearch(page);
  const field = page.getByLabel('Song, artist or YouTube link');
  await page.getByLabel('YouTube Data API key').fill('test-browser-key');
  await field.fill('Test song');
  await field.press('Enter');
  await expect(page.getByRole('alert')).toContainText('available quota');
  await expect(page.getByText('Raw error should stay hidden')).toHaveCount(0);
  await field.fill('https://youtu.be/' + id);
  await field.press('Enter');
  await page
    .getByRole('button', { name: 'Play on YouTube: Linked YouTube video' })
    .click();
  const iframe = page.getByTitle('YouTube player for Linked YouTube video');
  await expect(iframe).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(iframe).toHaveCount(0);
});
