import { expect, test, type Page } from '@playwright/test';
import { audioFixture } from './audio-fixture';

async function addSource(
  page: Page,
  origin: string,
  title = 'Synthesized fixture',
) {
  await page
    .getByRole('navigation', { name: 'Application' })
    .getByRole('link', { name: 'Music library' })
    .click();
  await page.getByText('Add online audio', { exact: true }).click();
  await page.getByLabel('Online audio title').fill(title);
  await page.getByRole('button', { name: 'Add bitrate variant' }).click();
  for (const [index, path, bitrate] of [
    [1, 'economy.wav', '64'],
    [2, 'high.wav', '256'],
  ] as const) {
    const variant = page.getByRole('group', { name: `Variant ${index}` });
    await variant.getByLabel('Audio URL').fill(`${origin}/${path}`);
    await variant.getByLabel('Audio format').selectOption({ label: 'WAV' });
    await variant.getByLabel('Bitrate (kbps)').fill(bitrate);
  }
  await page.getByRole('checkbox', { name: /permission to play/ }).check();
  await page.getByRole('button', { name: 'Save online audio' }).click();
  await expect(
    page.getByText('Online audio added to your library.'),
  ).toBeVisible();
}

test('does not prefetch and streams only the chosen audio variant with browser range seeking', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const fixture = await audioFixture({
    latencyMs: 70,
    bytesPerSecond: 48 * 1024,
    durationSeconds: 180,
  });
  try {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, 'connection', {
        configurable: true,
        value: { saveData: true, effectiveType: '3g' },
      }),
    );
    await page.goto('./');
    await addSource(page, fixture.origin);
    await page.reload();
    const player = page.getByRole('region', { name: 'Playback controls' });
    await expect(player.getByRole('status')).toHaveText('Paused');
    expect(fixture.requests).toHaveLength(0);

    await player.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(player.getByRole('status')).toHaveText('Playing', {
      timeout: 12_000,
    });
    await expect(player.getByText('64 kbps')).toBeVisible();
    expect(fixture.requests.every(({ path }) => path === '/economy.wav')).toBe(
      true,
    );
    expect(
      fixture.requests.filter(({ method }) => method === 'HEAD'),
    ).toHaveLength(1);
    const position = player.getByRole('slider', { name: 'Playback position' });
    await expect(position).toBeEnabled();
    for (let step = 0; step < 7; step++) await position.press('PageUp');
    await expect
      .poll(() =>
        fixture.requests.some(
          ({ range, status }) =>
            status === 206 && /bytes=[1-9]/.test(range ?? ''),
        ),
      )
      .toBe(true);
    await player.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect
      .poll(() =>
        fixture.requests
          .filter(({ method }) => method === 'GET')
          .every(({ closed }) => closed),
      )
      .toBe(true);
  } finally {
    await fixture.close();
  }
});

test('cancels an obsolete online source check before it can start a media transfer', async ({
  page,
}) => {
  const fixture = await audioFixture({
    latencyMs: 1600,
    bytesPerSecond: 24 * 1024,
  });
  try {
    await page.goto('./');
    await addSource(page, fixture.origin);
    const player = page.getByRole('region', { name: 'Playback controls' });
    await player.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => fixture.requests.length).toBe(1);
    await player.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(player.getByRole('status')).toHaveText('Paused');
    await expect.poll(() => fixture.requests[0]?.closed).toBe(true);
    expect(fixture.requests.map(({ method }) => method)).toEqual(['HEAD']);
  } finally {
    await fixture.close();
  }
});

interface DeliveryMetrics {
  click: number;
  first: number;
  rebufferCount: number;
  waitingAt: number;
  waitingMs: number;
  loads: number[];
  progress: number[];
}

declare global {
  interface Window {
    deliveryMetrics: DeliveryMetrics;
  }
}

test('measures controlled delivery', async ({ browser }, testInfo) => {
  test.skip(
    !process.env.PULSELITE_DELIVERY_BENCH ||
      testInfo.project.name !== 'desktop',
    'Run the opt-in delivery benchmark with one desktop worker.',
  );
  test.setTimeout(360_000);
  const baseURL = testInfo.project.use.baseURL;
  if (!baseURL)
    throw new Error('The delivery benchmark requires a preview URL.');

  const profiles = [
    {
      name: 'constrained-auto',
      latencyMs: 150,
      bytesPerSecond: 20 * 1024,
      downlink: 0.16,
      preset: 'auto',
      bitrate: 64,
    },
    {
      name: 'constrained-high',
      latencyMs: 150,
      bytesPerSecond: 20 * 1024,
      downlink: 0.16,
      preset: 'high',
      bitrate: 256,
    },
    {
      name: 'fast-auto',
      latencyMs: 35,
      bytesPerSecond: 320 * 1024,
      downlink: 2.6,
      preset: 'auto',
      bitrate: 256,
    },
  ] as const;
  const samples = [];
  for (const profile of profiles) {
    for (let iteration = 0; iteration < 3; iteration++) {
      const fixture = await audioFixture(profile);
      const context = await browser.newContext({
        baseURL,
        serviceWorkers: 'block',
      });
      try {
        const page = await context.newPage();
        await page.addInitScript(({ downlink }) => {
          Object.defineProperty(navigator, 'connection', {
            configurable: true,
            value: { downlink },
          });
          const metrics: DeliveryMetrics = {
            click: 0,
            first: 0,
            rebufferCount: 0,
            waitingAt: 0,
            waitingMs: 0,
            loads: [],
            progress: [],
          };
          window.deliveryMetrics = metrics;
          window.Audio = new Proxy(window.Audio, {
            construct(target, args, newTarget) {
              const audio: HTMLAudioElement = Reflect.construct(
                target,
                args,
                newTarget,
              );
              audio.addEventListener('playing', () => {
                if (!metrics.first) metrics.first = performance.now();
                if (metrics.waitingAt)
                  metrics.waitingMs += performance.now() - metrics.waitingAt;
                metrics.waitingAt = 0;
              });
              audio.addEventListener('loadstart', () =>
                metrics.loads.push(performance.now()),
              );
              audio.addEventListener('progress', () =>
                metrics.progress.push(performance.now()),
              );
              audio.addEventListener('waiting', () => {
                if (metrics.first && !metrics.waitingAt) {
                  metrics.rebufferCount += 1;
                  metrics.waitingAt = performance.now();
                }
              });
              return audio;
            },
          });
        }, profile);
        await page.goto('./');
        if (profile.preset === 'high') {
          await page
            .getByRole('link', { name: 'Settings', exact: true })
            .click();
          await page.getByLabel('Online audio quality').selectOption('high');
        }
        await addSource(page, fixture.origin);
        const player = page.getByRole('region', { name: 'Playback controls' });
        const play = player.getByRole('button', { name: 'Play', exact: true });
        expect(fixture.requests).toHaveLength(0);
        await play.evaluate((button) =>
          button.addEventListener(
            'click',
            () => {
              window.deliveryMetrics.click = performance.now();
            },
            { once: true },
          ),
        );
        await play.click();
        await expect
          .poll(() => page.evaluate(() => window.deliveryMetrics.first), {
            timeout: 32_000,
          })
          .toBeGreaterThan(0);
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              setTimeout(
                resolve,
                Math.max(
                  0,
                  window.deliveryMetrics.first + 2000 - performance.now(),
                ),
              ),
            ),
        );
        await player
          .getByRole('button', { name: 'Pause', exact: true })
          .click();
        await expect(player.getByText(`${profile.bitrate} kbps`)).toBeVisible();
        await expect
          .poll(() =>
            fixture.requests
              .filter(({ method }) => method === 'GET')
              .every(({ closed }) => closed),
          )
          .toBe(true);
        const metrics = await page.evaluate(() => {
          const sample = window.deliveryMetrics;
          if (sample.waitingAt)
            sample.waitingMs += performance.now() - sample.waitingAt;
          return sample;
        });
        const sample = {
          profile: profile.name,
          browser: browser.version(),
          sample: iteration + 1,
          bitrateKbps: profile.bitrate,
          firstPlayingMs: Math.round(metrics.first - metrics.click),
          rebufferEvents: metrics.rebufferCount,
          rebufferMs: Math.round(metrics.waitingMs),
          loadStartsMs: metrics.loads.map((time) =>
            Math.round(time - metrics.click),
          ),
          progressBeforeRetry: metrics.progress.filter(
            (time) => time < (metrics.loads[1] ?? metrics.first),
          ).length,
          responses: fixture.requests
            .filter((r) => r.method === 'GET')
            .map((r) => [r.range, r.bytesWritten]),
          payloadBytesWritten: fixture.requests.reduce(
            (sum, request) => sum + request.bytesWritten,
            0,
          ),
          headRequests: fixture.requests.filter(
            ({ method }) => method === 'HEAD',
          ).length,
          mediaRequests: fixture.requests.filter(
            ({ method }) => method === 'GET',
          ).length,
        };
        samples.push(sample);
        console.log('DELIVERY_SAMPLE ' + JSON.stringify(sample));
      } finally {
        await context.close();
        await fixture.close();
      }
    }
  }
  console.log('DELIVERY_BENCHMARK ' + JSON.stringify(samples));
  await testInfo.attach('delivery-results', {
    body: JSON.stringify(samples, null, 2),
    contentType: 'application/json',
  });
});
