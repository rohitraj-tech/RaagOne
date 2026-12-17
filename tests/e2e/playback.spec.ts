import { expect, test } from '@playwright/test';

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
      buffer: Buffer.from('Invalid audio fixture'),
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
