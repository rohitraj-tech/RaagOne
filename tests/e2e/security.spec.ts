import { expect, test } from '@playwright/test';
import { wav } from './audio-fixture';
import { updateFixture } from './update-fixture';

import { legacyDatabaseName } from '../../src/shared/legacy-identifiers';

test('rollback cannot mask a current library or resurrect audio after reset', async ({
  page,
  context,
}) => {
  await page.goto('./#library');
  await page.getByLabel('Add audio files').setInputFiles({
    name: 'Keep.wav',
    mimeType: 'audio/wav',
    buffer: wav(8000, 8, 4),
  });
  const track = page.getByRole('button', { name: 'Keep.wav', exact: true });
  await expect(track).toBeVisible();
  await page.evaluate(async (legacy) => {
    for (const name of [legacy, 'unrelated-audit']) {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open(name, 3);
        req.onupgradeneeded = () => {
          for (const store of ['files', 'session', 'tracks', 'offline-audio'])
            req.result.createObjectStore(store);
        };
        req.onsuccess = () => {
          req.result.close();
          resolve();
        };
        req.onerror = () => reject(req.error);
      });
    }
  }, legacyDatabaseName);
  await page.reload();
  await expect(track).toBeVisible();
  await page.getByRole('button', { name: 'Open earlier library' }).click();
  await expect(
    page.getByRole('button', { name: 'Open current library' }),
  ).toBeVisible();
  await expect(track).toHaveCount(0);
  await page.getByRole('button', { name: 'Open current library' }).click();
  await expect(track).toBeVisible();
  await page.goto('./#settings');
  page.once('dialog', (d) => d.accept());
  await Promise.all([
    page.waitForEvent('load'),
    page.getByRole('button', { name: 'Reset local data' }).click(),
  ]);
  await page.goto('./#library');
  await expect(page.getByText('0 tracks', { exact: true })).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('0 tracks', { exact: true })).toBeVisible();
  expect(
    await page.evaluate(async () =>
      (await indexedDB.databases()).map((db) => db.name).sort(),
    ),
  ).toEqual(['raagone-playback', 'unrelated-audit']);
});

test('reset waits for blocked connections and reports a partial failure', async ({
  page,
  context,
}) => {
  await page.goto('./#settings');
  const reset = page.getByRole('button', { name: 'Reset local data' });
  await expect(reset).toBeVisible();
  const blocker = await context.newPage();
  await blocker.goto('./manifest.webmanifest');
  await blocker.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('raagone-playback');
        open.onsuccess = () => {
          Object.assign(window, { held: open.result });
          resolve();
        };
        open.onerror = () => reject(open.error);
      }),
  );
  page.once('dialog', (dialog) => dialog.accept());
  await reset.click();
  await expect(
    page.getByText('Close other RaagOne tabs to finish the reset.'),
  ).toBeVisible();
  await blocker.close();
  await expect(reset).toBeVisible();
  await page.evaluate((legacy) => {
    const remove = IDBFactory.prototype.deleteDatabase;
    IDBFactory.prototype.deleteDatabase = function (name) {
      if (name === legacy) throw new DOMException('Blocked', 'UnknownError');
      return remove.call(this, name);
    };
  }, legacyDatabaseName);
  page.once('dialog', (dialog) => dialog.accept());
  await reset.click();
  await expect(page.getByRole('alert')).toContainText('Reset could not finish');
});

test('deleting one imported track removes its file, favorites and playlist membership', async ({
  page,
}) => {
  await page.goto('./#library');
  await page.getByLabel('Add audio files').setInputFiles(
    [4, 5].map((n) => ({
      name: n + '.wav',
      mimeType: 'audio/wav',
      buffer: wav(8000, 8, n),
    })),
  );
  await page.getByRole('button', { name: 'Favorite 4.wav' }).click();
  await page.goto('./#playlists');
  await page
    .getByRole('textbox', { name: 'Playlist name', exact: true })
    .fill('Saved');
  await page.getByRole('button', { name: 'Create playlist' }).click();
  await page.getByRole('checkbox', { name: '4.wav', exact: true }).check();
  await page.goto('./#library');
  const remove = page.getByRole('button', {
    name: 'Remove 4.wav from library',
  });
  page.once('dialog', (d) => d.dismiss());
  await remove.click();
  await expect(remove).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await remove.click();
  await expect(remove).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole('button', { name: '5.wav', exact: true }),
  ).toBeVisible();
  await expect(remove).toHaveCount(0);
  const result = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open('raagone-playback');
      r.onsuccess = () => resolve(r.result);
    });
    const tx = db.transaction(['files', 'session']);
    const count = tx.objectStore('files').count(),
      prefs = tx.objectStore('session').get('preferences');
    await new Promise<void>((resolve) => (tx.oncomplete = () => resolve()));
    db.close();
    return [
      count.result,
      prefs.result.favorites,
      prefs.result.playlists[0].trackIds,
    ];
  });
  expect(result).toEqual([1, [], []]);
});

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
        format: 'raagone-playlist',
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
    sessionStorage.setItem('raagone-data-passport-v1', '{"measuredBytes":42}');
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
        const open = indexedDB.open('raagone-playback');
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
        sessionStorage.getItem('raagone-data-passport-v1'),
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
    await expect(page.getByRole('heading', { name: 'RaagOne' })).toBeVisible();
    await expect(page.locator('meta[name="fixture-build"]')).toHaveCount(0);
  } finally {
    await fixture.close();
  }
});
