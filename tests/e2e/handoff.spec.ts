import { expect, test, type Page } from '@playwright/test';
import { audioFixture, useUnmeteredConnection, wav } from './audio-fixture';

const player = (page: Page) =>
  page.getByRole('region', { name: 'Playback controls' });
const nav = (page: Page) =>
  page.getByRole('navigation', { name: 'Application' });

async function addOnline(
  page: Page,
  origin: string,
  title: string,
  offline = false,
  quality: 'economy' | 'high' = 'economy',
) {
  if (!(await page.getByLabel('Online audio title').isVisible())) {
    await page.getByText('Add online audio', { exact: true }).click();
  }
  await page.getByLabel('Online audio title').fill(title);
  await page.getByLabel('Audio URL').fill(`${origin}/${quality}.wav`);
  await page.getByLabel('Audio format').selectOption({ label: 'WAV' });
  await page
    .getByLabel('Bitrate (kbps)')
    .fill(quality === 'high' ? '256' : '64');
  await page.getByRole('checkbox', { name: /permission to play/ }).check();
  if (offline)
    await page
      .getByRole('checkbox', { name: /permission to save offline copies/ })
      .check();
  await page.getByRole('button', { name: 'Save online audio' }).click();
  await expect(
    page.getByText('Online audio added to your library.'),
  ).toBeVisible();
}

const localFixture = (name: string, seconds: number) => ({
  name,
  mimeType: 'audio/wav',
  buffer: wav(8000, 8, seconds),
});

async function travel(page: Page) {
  await nav(page).getByRole('link', { name: 'Travel', exact: true }).click();
}

test('RC7 resumes the current saved copy after a real interruption in Handoff', async ({
  page,
  context,
}) => {
  test.setTimeout(60000);
  const host = await audioFixture({
    latencyMs: 10,
    bytesPerSecond: 2 * 1024 * 1024,
    durationSeconds: 42,
    stallRangeAfterBytes: 393216,
  });
  try {
    await useUnmeteredConnection(page);
    await page.addInitScript(() => {
      window.Audio = new Proxy(window.Audio, {
        construct(target, args) {
          const audio: HTMLAudioElement = Reflect.construct(target, args);
          Object.defineProperty(window, 'handoffAudio', {
            value: audio,
            configurable: true,
          });
          return audio;
        },
      });
    });
    await page.goto('./#library');
    await addOnline(page, host.origin, 'Current', true, 'high');
    await travel(page);
    await page.getByRole('button', { name: 'Enable handoff' }).click();
    await player(page)
      .getByRole('button', { name: 'Play', exact: true })
      .click();
    await expect(player(page).getByRole('status')).toHaveText('Playing');
    await page
      .getByRole('button', { name: 'Download Current', exact: true })
      .click();
    await page.goto('./#library');
    await expect(
      page.getByText('Available offline', { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    const playback = () =>
      page.evaluate(() => {
        if (
          !('handoffAudio' in window) ||
          !(window.handoffAudio instanceof HTMLAudioElement)
        )
          throw new Error('The playback element was not created');
        const audio = window.handoffAudio;
        return {
          local: audio.currentSrc.startsWith('blob:'),
          position: audio.currentTime,
        };
      });
    const before = await playback();
    expect(before.local).toBe(false);
    expect(before.position).toBeGreaterThan(0);
    await context.setOffline(true);
    host.interruptMedia();
    await expect
      .poll(
        async () =>
          (await playback()).local ||
          (await player(page).getByRole('status').innerText()).includes(
            'No offline',
          ),
        { timeout: 35000 },
      )
      .toBe(true);
    await expect(player(page).getByRole('status')).toHaveText('Playing');
    const after = await playback();
    expect(after.local).toBe(true);
    expect(after.position).toBeGreaterThanOrEqual(before.position);
    await expect(
      page.getByRole('region', { name: 'Handoff status' }),
    ).toHaveCount(0);
    expect(host.requests.map((r) => r.method)).toEqual([
      'HEAD',
      'GET',
      'HEAD',
      'GET',
    ]);
  } finally {
    await host.close();
  }
});

test('defers interrupted and unavailable streams, keeps a saved copy playing, and restores only on request', async ({
  page,
  context,
}) => {
  test.setTimeout(100_000);
  const stream = await audioFixture({
    latencyMs: 0,
    bytesPerSecond: 160 * 1024,
    durationSeconds: 300,
  });
  const cache = await audioFixture({
    latencyMs: 0,
    bytesPerSecond: 2 * 1024 * 1024,
  });
  try {
    await useUnmeteredConnection(page);
    await page.goto('./#library');
    await addOnline(page, stream.origin, 'Interrupted stream', false, 'high');
    await addOnline(page, stream.origin, 'Later stream', false, 'high');
    await addOnline(page, cache.origin, 'Saved alternate', true);
    await travel(page);
    await page
      .getByRole('spinbutton', { name: 'Target offline listening (minutes)' })
      .fill('1');
    await page.getByRole('button', { name: 'Save travel target' }).click();
    await expect(page.getByText('Travel target saved.')).toBeVisible();
    await page
      .getByRole('button', { name: 'Download Saved alternate', exact: true })
      .click();
    await expect(
      page.getByText('Offline readiness: 70%', { exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Enable handoff' }).click();
    await player(page)
      .getByRole('button', { name: 'Play', exact: true })
      .click();
    await expect(player(page).getByRole('status')).toHaveText('Playing', {
      timeout: 12_000,
    });
    expect(
      stream.requests.some(({ method, closed }) => method === 'GET' && !closed),
    ).toBe(true);
    await context.setOffline(true);
    stream.interruptMedia();
    await expect(
      player(page).getByRole('heading', { name: 'Saved alternate' }),
    ).toBeVisible({ timeout: 40_000 });
    await expect(player(page).getByRole('status')).toHaveText('Playing');
    const deferred = page
      .getByRole('heading', { name: 'Deferred online tracks' })
      .locator('..');
    await expect(deferred.getByRole('listitem')).toHaveText([
      'Interrupted stream',
      'Later stream',
    ]);
    const before = stream.requests.length;
    expect(cache.requests.map(({ method }) => method)).toEqual(['HEAD', 'GET']);
    await context.setOffline(false);
    const recover = page.getByRole('button', {
      name: 'Restore deferred tracks to queue',
    });
    await expect(recover).toBeVisible();
    expect(stream.requests).toHaveLength(before);
    await recover.click();
    await expect(
      player(page).getByRole('heading', { name: 'Saved alternate' }),
    ).toBeVisible();
    await expect(player(page).getByRole('status')).toHaveText('Playing');
    expect(stream.requests).toHaveLength(before);
    await player(page)
      .getByRole('button', { name: 'Next', exact: true })
      .click();
    await expect(
      player(page).getByRole('heading', { name: 'Interrupted stream' }),
    ).toBeVisible();
    await expect(player(page).getByRole('status')).toHaveText('Playing', {
      timeout: 12_000,
    });
    await expect(deferred.getByRole('listitem')).toHaveText(['Later stream']);
  } finally {
    await stream.close();
    await cache.close();
  }
});

test('handles an empty queue and a missing local file, then stops when no offline tracks remain', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto('./#travel');
  await expect(
    page.getByText('Your queue is empty.', { exact: false }),
  ).toBeVisible();
  await expect(
    player(page).getByRole('button', { name: 'Play', exact: true }),
  ).toBeDisabled();
  await page
    .getByLabel('Add audio files')
    .setInputFiles([
      localFixture('Missing.wav', 44),
      localFixture('Backup.wav', 45),
    ]);
  await expect(
    player(page).getByRole('heading', { name: 'Missing.wav' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Enable handoff' }).click();
  async function removeFile(title: string) {
    await page.evaluate(
      (fileTitle) =>
        new Promise<void>((resolve, reject) => {
          const request = indexedDB.open('raagone-playback');
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const db = request.result;
            const tx = db.transaction(['tracks', 'files'], 'readwrite');
            const search = tx.objectStore('tracks').getAll();
            search.onsuccess = () => {
              const match = (
                search.result as { id: string; title: string }[]
              ).find((track) => track.title === fileTitle);
              if (match) tx.objectStore('files').delete(match.id);
              else tx.abort();
            };
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onabort = () => {
              db.close();
              reject(tx.error);
            };
          };
        }),
      title,
    );
  }
  await removeFile('Missing.wav');
  await page.reload();
  await expect(player(page).getByRole('status')).toContainText(
    'Audio file missing',
  );
  await expect(
    page.getByRole('heading', { name: 'Unavailable offline' }).locator('..'),
  ).toContainText('Missing.wav');
  await player(page).getByRole('button', { name: 'Play', exact: true }).click();
  await expect(
    player(page).getByRole('heading', { name: 'Backup.wav' }),
  ).toBeVisible();
  await expect(player(page).getByRole('status')).toHaveText('Playing');
  await removeFile('Backup.wav');
  await page.reload();
  await expect(
    page.getByText('No offline music is ready in this queue.', {
      exact: false,
    }),
  ).toBeVisible();
  await player(page).getByRole('button', { name: 'Play', exact: true }).click();
  await expect(player(page).getByRole('status')).toHaveText(
    'No offline tracks remain in this queue.',
  );
});

test('reports readiness as unknown if storage inspection fails while existing local playback remains usable', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const getAll = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function (key, count) {
      if (this.name === 'offline-audio')
        throw new DOMException('Storage unavailable', 'UnknownError');
      return getAll.call(this, key, count);
    };
  });
  await page.goto('./#travel');
  await expect(page.getByText('Offline readiness: unknown')).toBeVisible();
  await expect(page.getByText('Offline storage is unavailable.')).toBeVisible();
  await page
    .getByLabel('Add audio files')
    .setInputFiles(localFixture('Still local.wav', 20));
  await player(page).getByRole('button', { name: 'Play', exact: true }).click();
  await expect(player(page).getByRole('status')).toHaveText('Playing');
});
