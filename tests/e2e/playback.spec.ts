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
  await page.getByRole('link', { name: 'Queue' }).click();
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
  await expect(page.getByRole('button', { name: 'Two.wav' })).toBeVisible();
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
  await page.getByRole('link', { name: 'Queue' }).click();
  await page.getByRole('button', { name: 'Valid.wav', exact: true }).click();
  await expect(player.getByRole('status')).toHaveText('Playing');
});
