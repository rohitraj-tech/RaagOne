import { expect, test } from '@playwright/test';
import { wav } from './audio-fixture';
import { updateFixture } from './update-fixture';

test('keeps imported playlist text inert under the production script policy', async ({
  page,
}) => {
  await page.goto('./#playlists');
  const policy = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute('content');
  expect(policy).toContain("script-src 'self'");
  expect(policy).toContain("object-src 'none'");
  expect(policy).toContain("base-uri 'none'");
  expect(policy).not.toMatch(/unsafe-inline|unsafe-eval/);
  const name = '<b id="playlist-markup">My mix</b>';
  await page.getByLabel('Import playlist metadata').setInputFiles({
    name: 'mix.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        format: 'pulselite-playlist',
        version: 1,
        name,
        tracks: [],
      }),
    ),
  });
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.locator('#playlist-markup')).toHaveCount(0);
});

test('reset needs confirmation, retires other tabs and preserves unrelated storage', async ({
  page,
  context,
}) => {
  await page.goto('./#library');
  await page.getByLabel('Add audio files').setInputFiles([
    {
      name: 'Other.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.from('unrecognized container'),
    },
    { name: 'Private.wav', mimeType: 'audio/wav', buffer: wav(8000, 8, 10) },
  ]);
  await expect(page.getByText(/1 file skipped/)).toBeVisible();
  await page.getByRole('button', { name: 'Favorite Private.wav' }).click();
  const other = await context.newPage();
  await other.goto('./#library');
  await expect(
    other.getByRole('button', { name: 'Private.wav', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Application' })
    .getByRole('link', { name: 'Settings' })
    .click();
  const reset = page.getByRole('button', { name: 'Reset local data' });
  await page.evaluate(() => {
    sessionStorage.setItem(
      'pulselite-data-passport-v1',
      '{"measuredBytes":42}',
    );
    sessionStorage.setItem('unrelated', 'keep');
  });
  page.once('dialog', (dialog) => dialog.dismiss());
  await reset.click();
  await expect(reset).toBeVisible();
  await expect(
    other.getByRole('button', { name: 'Private.wav', exact: true }),
  ).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await Promise.all([page.waitForEvent('load'), reset.click()]);
  await expect(reset).toBeVisible();
  await expect(other.getByText(/being reset in another tab/)).toBeVisible();
  expect(
    await page.evaluate(async () => {
      const counts = await new Promise<number[]>((resolve, reject) => {
        const open = indexedDB.open('pulselite-playback');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const names = Array.from(db.objectStoreNames);
          const tx = db.transaction(names);
          const reads = names.map((name) => tx.objectStore(name).count());
          tx.oncomplete = () => {
            db.close();
            resolve(reads.map((read) => read.result));
          };
        };
      });
      return [
        counts,
        sessionStorage.getItem('pulselite-data-passport-v1'),
        sessionStorage.getItem('unrelated'),
      ];
    }),
  ).toEqual([[0, 0, 0, 0], null, 'keep']);
});

test('rejects a mismatched worker update and retains the last known offline shell', async ({
  page,
  context,
}) => {
  const fixture = await updateFixture();
  try {
    await page.goto(fixture.url);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    fixture.publishUpdate(true);
    const result = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      const state = new Promise<string>((resolve) => {
        registration.addEventListener(
          'updatefound',
          () => {
            const worker = registration.installing!;
            worker.addEventListener('statechange', () => {
              if (worker.state === 'redundant' || worker.state === 'installed')
                resolve(worker.state);
            });
          },
          { once: true },
        );
      });
      await registration.update();
      return state;
    });
    expect(result).toBe('redundant');
    await context.setOffline(true);
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'PulseLite' }),
    ).toBeVisible();
    await expect(page.locator('meta[name="fixture-build"]')).toHaveCount(0);
  } finally {
    await fixture.close();
  }
});
