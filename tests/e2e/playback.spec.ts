import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// Generate a new, quiet sine-wave fixture in memory. No external recording is used.
function tone(name: string, frequency: number) {
  const sampleRate = 8_000;
  const samples = sampleRate * 24;
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index += 1) {
    buffer.writeInt16LE(
      Math.round(
        1_000 * Math.sin((2 * Math.PI * frequency * index) / sampleRate),
      ),
      44 + index * 2,
    );
  }
  return { name, mimeType: 'audio/wav', buffer };
}

function taggedTone() {
  const audio = tone('Tagged.wav', 510);
  const fields = [
    ['INAM', 'Night Shore'],
    ['IART', 'Nóva'],
    ['IPRD', 'Afterglow'],
  ];
  const info = fields.map(([id = '', value = '']) => {
    const text = Buffer.from(value + '\0');
    const chunk = Buffer.alloc(8 + text.length + (text.length % 2));
    chunk.write(id);
    chunk.writeUInt32LE(text.length, 4);
    text.copy(chunk, 8);
    return chunk;
  });
  const header = Buffer.from('LIST    INFO');
  header.writeUInt32LE(
    4 + info.reduce((size, chunk) => size + chunk.length, 0),
    4,
  );
  const buffer = Buffer.concat([audio.buffer, header, ...info]);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  return { ...audio, buffer };
}

test('keeps audio playing through navigation and restores a local queue and position after reload', async ({
  page,
}) => {
  await page.addInitScript(() => {
    let instances = 0;
    window.Audio = new Proxy(window.Audio, {
      construct(target, args, newTarget) {
        document.documentElement.dataset.audioInstances = String(++instances);
        return Reflect.construct(target, args, newTarget);
      },
    });
  });
  await page.goto('./');
  await page
    .getByLabel('Add audio files')
    .setInputFiles([tone('One.wav', 220), tone('Two.wav', 330)]);
  const player = page.getByRole('region', { name: 'Playback controls' });
  const position = player.getByRole('slider', { name: 'Playback position' });
  const readPosition = () =>
    position.evaluate((element: HTMLInputElement) => element.valueAsNumber);
  await expect(player.getByRole('heading', { name: 'One.wav' })).toBeVisible();
  await expect(position).toBeEnabled();

  await player.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(player.getByRole('status')).toHaveText('Playing');
  await expect
    .poll(() => page.evaluate(() => navigator.mediaSession?.metadata?.title))
    .toBe('One.wav');
  const before = await readPosition();
  await page.getByRole('link', { name: 'Queue', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Playback queue' }),
  ).toBeVisible();
  await expect.poll(readPosition).toBeGreaterThan(before);
  await expect(player.getByRole('status')).toHaveText('Playing');
  await expect(page.locator('html')).toHaveAttribute(
    'data-audio-instances',
    '1',
  );

  await player.getByRole('button', { name: 'Next' }).click();
  await expect(player.getByRole('heading', { name: 'Two.wav' })).toBeVisible();
  await expect(player.getByRole('status')).toHaveText('Playing');
  await player.getByRole('button', { name: 'Previous' }).click();
  await expect(player.getByRole('heading', { name: 'One.wav' })).toBeVisible();
  await expect(player.getByRole('status')).toHaveText('Playing');

  await player.getByRole('button', { name: 'Pause' }).click();
  await position.press('Home');
  await position.press('PageUp');
  await expect.poll(readPosition).toBeGreaterThan(1);
  const saved = await readPosition();

  // Wait for the browser to commit the asynchronous checkpoint before reloading.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve, reject) => {
            const request = indexedDB.open('pulselite-playback');
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
              const database = request.result;
              const transaction = database.transaction('session');
              const get = transaction.objectStore('session').get('current');
              transaction.oncomplete = () => {
                resolve(get.result?.position ?? 0);
                database.close();
              };
              transaction.onabort = () => {
                database.close();
                reject(transaction.error);
              };
            };
          }),
      ),
    )
    .toBeCloseTo(saved, 1);

  await page.reload();
  await expect(position).toBeEnabled();
  await expect.poll(readPosition).toBeCloseTo(saved, 1);
  await expect(player.getByRole('status')).toHaveText('Paused');
  await expect(
    page.getByRole('button', { name: 'Two.wav', exact: true }),
  ).toBeVisible();
});

test('shows an unsupported-format error and can switch to a valid local file', async ({
  page,
}) => {
  await page.goto('./');
  await page.getByLabel('Add audio files').setInputFiles([
    {
      name: 'Invalid.wav',
      mimeType: 'audio/wav',
      // A recognized container with a truncated body still reaches the decoder.
      buffer: tone('Invalid.wav', 440).buffer.subarray(0, 12),
    },
    tone('Valid.wav', 440),
  ]);
  const player = page.getByRole('region', { name: 'Playback controls' });
  await expect(player.getByRole('status')).toContainText(
    'could not be decoded',
  );
  await page.getByRole('link', { name: 'Queue', exact: true }).click();
  await page.getByRole('button', { name: 'Valid.wav', exact: true }).click();
  await expect(player.getByRole('status')).toHaveText('Playing');
});

test('supports keyboard navigation and fits narrow and wide screens', async ({
  page,
}) => {
  await page.goto('./');
  await expect(
    page.getByRole('link', { name: 'Skip to content' }),
  ).toBeAttached();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('link', { name: 'Skip to content' }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await page.getByRole('link', { name: 'Search', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('searchbox', { name: 'Search your music' }),
  ).toBeFocused();

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 840 });
    await page.getByRole('link', { name: 'PulseLite home' }).click();
    await expect(
      page.getByRole('heading', { name: 'Your music. Your space.' }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    const bounds = await page
      .getByRole('region', { name: 'Playback controls' })
      .boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(840);
  }
});

test('searches local tracks, saves favorites and budget, and plays a persisted playlist', async ({
  page,
}) => {
  const nav = page.getByRole('navigation', { name: 'Application' });
  await page.goto('./');
  await page
    .getByLabel('Add audio files')
    .setInputFiles([tone('Current.wav', 220), tone('Drift.wav', 330)]);
  await expect(page.getByText('/ 2 tracks saved')).toBeVisible();
  await expect(
    page.getByRole('progressbar', { name: 'Offline tracks saved' }),
  ).toHaveAttribute('value', '2');
  await nav.getByRole('link', { name: 'Search', exact: true }).click();
  await page.getByRole('searchbox').fill('drift');
  await expect(
    page.getByRole('button', { name: 'Current.wav', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Favorite Drift.wav' }).click();

  await nav.getByRole('link', { name: 'Favorites' }).click();
  await expect(
    page.getByRole('button', { name: 'Drift.wav', exact: true }),
  ).toBeVisible();
  await nav.getByRole('link', { name: 'Playlists' }).click();
  await page
    .getByRole('textbox', { name: 'Playlist name' })
    .fill('Night drive');
  await page.getByRole('button', { name: 'Create playlist' }).click();
  await page.getByRole('checkbox', { name: 'Drift.wav' }).check();
  await page.getByRole('button', { name: 'Play playlist' }).click();
  const player = page.getByRole('region', { name: 'Playback controls' });
  await expect(
    player.getByRole('heading', { name: 'Drift.wav' }),
  ).toBeVisible();
  await expect(player.getByRole('status')).toHaveText('Playing');
  await nav.getByRole('link', { name: 'Queue', exact: true }).click();
  await expect(
    page
      .getByRole('main')
      .getByRole('button', { name: 'Current.wav', exact: true }),
  ).toHaveCount(0);
  await expect(player.getByRole('status')).toHaveText('Playing');

  await nav.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('spinbutton', { name: 'Budget (MB)' }).fill('240');
  await page.getByRole('button', { name: 'Save budget' }).click();
  await expect(page.getByText('/ 240 MB budget')).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve, reject) => {
            const request = indexedDB.open('pulselite-playback');
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
              const database = request.result;
              const transaction = database.transaction('session');
              const record = transaction
                .objectStore('session')
                .get('preferences');
              transaction.oncomplete = () => {
                resolve(record.result?.budgetMb ?? 0);
                database.close();
              };
              transaction.onabort = () => {
                database.close();
                reject(transaction.error);
              };
            };
          }),
      ),
    )
    .toBe(240);

  await page.reload();
  await expect(
    page.getByRole('spinbutton', { name: 'Budget (MB)' }),
  ).toHaveValue('240');
  await nav.getByRole('link', { name: 'Playlists' }).click();
  await page.getByRole('button', { name: 'Night drive', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Drift.wav' })).toBeChecked();
  await nav.getByRole('link', { name: 'Favorites' }).click();
  await expect(
    page.getByRole('button', { name: 'Favorite Drift.wav' }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('imports tags, deduplicates bytes, edits and transfers playlists, and manages the queue', async ({
  page,
}) => {
  await page.goto('./');
  const nav = page.getByRole('navigation', { name: 'Application' });
  const tagged = taggedTone();
  const audio = page.getByLabel('Add audio files');
  await audio.setInputFiles([
    tagged,
    { ...tagged, name: 'Renamed.wav' },
    tone('Second.wav', 520),
  ]);
  await expect(page.getByText('1 duplicate file skipped.')).toBeVisible();
  await expect(
    page.getByRole('progressbar', { name: 'Offline tracks saved' }),
  ).toHaveAttribute('value', '2');
  await nav.getByRole('link', { name: 'Search', exact: true }).click();
  await page.getByRole('searchbox').fill('nova afterglow');
  await expect(
    page.getByRole('button', { name: 'Night Shore', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Second.wav', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Night Shore', exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Playback controls' }).getByRole('status'),
  ).toHaveText('Playing');

  await nav.getByRole('link', { name: 'Queue', exact: true }).click();
  await page.getByRole('button', { name: 'Move Second.wav up' }).click();
  await expect(
    page
      .getByRole('main')
      .locator('ol li')
      .first()
      .getByRole('button', { name: 'Second.wav', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Remove Second.wav from queue' })
    .click();
  await expect(
    page
      .getByRole('main')
      .getByRole('button', { name: 'Second.wav', exact: true }),
  ).toHaveCount(0);
  await nav.getByRole('link', { name: 'Music library' }).click();
  await expect(
    page
      .getByRole('region', { name: 'Recently played' })
      .getByRole('button', { name: 'Night Shore', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Add Second.wav to queue' }).click();
  await expect(
    page.getByRole('button', { name: 'Add Second.wav to queue' }),
  ).toBeDisabled();

  await nav.getByRole('link', { name: 'Playlists' }).click();
  await page
    .getByRole('textbox', { name: 'Playlist name', exact: true })
    .fill('Test mix');
  await page.getByRole('button', { name: 'Create playlist' }).click();
  await page.getByRole('checkbox', { name: 'Night Shore' }).check();
  await page.getByRole('checkbox', { name: 'Second.wav' }).check();
  await page.getByRole('checkbox', { name: 'Second.wav' }).uncheck();
  await page
    .getByRole('textbox', { name: 'New playlist name' })
    .fill('Renamed mix');
  await page.getByRole('button', { name: 'Rename playlist' }).click();
  await expect(
    page.getByRole('heading', { name: 'Renamed mix' }),
  ).toBeVisible();
  const fileDownloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export metadata' }).click();
  const download = await fileDownloaded;
  const metadata = await readFile(await download.path());
  expect(JSON.parse(metadata.toString())).toMatchObject({
    name: 'Renamed mix',
    tracks: [{ title: 'Night Shore', artist: 'Nóva' }],
  });
  await page
    .getByRole('button', { name: 'Delete playlist Renamed mix' })
    .click();
  await expect(
    page.getByRole('button', { name: 'Renamed mix', exact: true }),
  ).toHaveCount(0);
  const importInput = page.getByLabel('Import playlist metadata');
  await importInput.setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"broken"'),
  });
  await expect(page.getByRole('alert')).toContainText(
    'Could not import this file',
  );
  await importInput.setInputFiles({
    name: 'playlist.json',
    mimeType: 'application/json',
    buffer: metadata,
  });
  await expect(page.getByText('Imported 1 track.')).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: 'Night Shore' }),
  ).toBeChecked();
  await expect(
    page.getByRole('checkbox', { name: 'Second.wav' }),
  ).not.toBeChecked();

  await page.reload();
  await nav.getByRole('link', { name: 'Music library' }).click();
  await expect(
    page
      .getByRole('region', { name: 'Recently played' })
      .getByRole('button', { name: 'Night Shore', exact: true }),
  ).toBeVisible();
  await nav.getByRole('link', { name: 'Queue', exact: true }).click();
  await expect(
    page
      .getByRole('main')
      .getByRole('button', { name: 'Second.wav', exact: true }),
  ).toBeVisible();
});

test('migrates a version one library in place and handles a later missing file', async ({
  page,
}) => {
  await page.route('**/PulseLite/seed', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<title>Migration fixture</title>',
    }),
  );
  await page.goto('./seed');
  const wav = tone('Legacy.wav', 550).buffer.toString('base64');
  await page.evaluate(
    (base64) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('pulselite-playback', 1);
        open.onupgradeneeded = () => {
          const files = open.result.createObjectStore('files');
          const session = open.result.createObjectStore('session');
          const bytes = Uint8Array.from(atob(base64), (character) =>
            character.charCodeAt(0),
          );
          files.put(
            new File([bytes], 'Legacy.wav', { type: 'audio/wav' }),
            'old-id',
          );
          session.put(
            {
              queue: [{ id: 'old-id', title: 'Legacy.wav' }],
              order: ['old-id'],
              currentId: 'old-id',
              position: 4,
              volume: 0.8,
              shuffle: false,
              repeat: 'off',
            },
            'current',
          );
          session.put(
            { budgetMb: 222, favorites: ['old-id'], playlists: [] },
            'preferences',
          );
        };
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          open.result.close();
          resolve();
        };
      }),
    wav,
  );
  await page.goto('./');
  const player = page.getByRole('region', { name: 'Playback controls' });
  const position = player.getByRole('slider', { name: 'Playback position' });
  await expect(
    player.getByRole('heading', { name: 'Legacy.wav' }),
  ).toBeVisible();
  await expect
    .poll(() =>
      position.evaluate((element: HTMLInputElement) => element.valueAsNumber),
    )
    .toBeCloseTo(4);
  await page.getByRole('link', { name: 'Favorites', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Favorite Legacy.wav' }),
  ).toHaveAttribute('aria-pressed', 'true');

  await page
    .getByLabel('Add audio files')
    .setInputFiles(tone('Renamed legacy copy.wav', 550));
  await expect(
    page.getByRole('button', { name: 'Add music', exact: true }),
  ).toBeEnabled();
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('pulselite-playback');
        open.onsuccess = () => {
          const db = open.result;
          if (db.version !== 3) {
            db.close();
            reject(new Error('Wrong schema version'));
            return;
          }
          const transaction = db.transaction('files', 'readwrite');
          transaction.objectStore('files').delete('old-id');
          transaction.oncomplete = () => {
            db.close();
            resolve();
          };
          transaction.onabort = () => {
            db.close();
            reject(transaction.error);
          };
        };
        open.onerror = () => reject(open.error);
      }),
  );
  await page.reload();
  await expect(player.getByRole('status')).toContainText('Audio file missing');
  await page
    .getByLabel('Add audio files')
    .setInputFiles(tone('Legacy.wav', 550));
  await expect(player.getByRole('status')).toHaveText('Paused');
});

test('keeps a quota-failed file playable for this tab without a partial catalog record', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === 'files')
        throw new DOMException('Storage quota reached', 'QuotaExceededError');
      return key === undefined
        ? put.call(this, value)
        : put.call(this, value, key);
    };
  });
  await page.goto('./');
  await page
    .getByLabel('Add audio files')
    .setInputFiles(tone('Temporary.wav', 610));
  const player = page.getByRole('region', { name: 'Playback controls' });
  await expect(player.getByRole('alert')).toContainText(
    'Storage is unavailable or full',
  );
  await expect(
    page.getByRole('progressbar', { name: 'Offline tracks saved' }),
  ).toHaveAttribute('value', '0');
  await player.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(player.getByRole('status')).toHaveText('Playing');
  await page.reload();
  await expect(
    player.getByRole('heading', { name: 'No track selected' }),
  ).toBeVisible();
  await expect(page.getByText('/ 0 tracks saved')).toBeVisible();
});
