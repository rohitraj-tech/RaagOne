import { expect, test, type Page } from '@playwright/test';
import {
  audioFixture,
  useUnmeteredConnection,
  wav,
} from '../e2e/audio-fixture';
import { heapSampler, summary } from './measure';

declare global {
  interface Window {
    probe: {
      audio: HTMLAudioElement;
      pointer: number;
      starts: number[];
      ended: number;
      errors: number;
      waits: number[];
      waitingSince: number;
      liveUrls: number;
    };
  }
}

async function instrument(page: Page) {
  await page.addInitScript(() => {
    window.Audio = new Proxy(window.Audio, {
      construct(target, args, newTarget) {
        if (window.probe) throw new Error('Unexpected second audio element');
        const audio: HTMLAudioElement = Reflect.construct(
          target,
          args,
          newTarget,
        );
        const probe: Window['probe'] = {
          audio,
          pointer: 0,
          starts: [],
          ended: 0,
          errors: 0,
          waits: [],
          waitingSince: 0,
          liveUrls: 0,
        };
        window.probe = probe;
        document.addEventListener(
          'pointerdown',
          () => {
            probe.pointer = performance.now();
          },
          true,
        );
        audio.addEventListener('playing', () => {
          const now = performance.now();
          if (probe.pointer) probe.starts.push(now - probe.pointer);
          probe.pointer = 0;
          if (probe.waitingSince) probe.waits.push(now - probe.waitingSince);
          probe.waitingSince = 0;
        });
        audio.addEventListener('waiting', () => {
          if (audio.currentTime > 0 && !probe.waitingSince)
            probe.waitingSince = performance.now();
        });
        audio.addEventListener('ended', () => probe.ended++);
        audio.addEventListener('error', () => probe.errors++);
        const create = URL.createObjectURL.bind(URL);
        const revoke = URL.revokeObjectURL.bind(URL);
        URL.createObjectURL = (value) => {
          const url = create(value);
          probe.liveUrls++;
          return url;
        };
        URL.revokeObjectURL = (url) => {
          revoke(url);
          probe.liveUrls--;
        };
        return audio;
      },
    });
  });
}

function local(name: string, seconds: number, rate = 8000) {
  return { name, mimeType: 'audio/wav', buffer: wav(rate, 8, seconds) };
}

test('warm local starts and offline shell', async ({ page, context }, info) => {
  await instrument(page);
  await page.goto('./#library');
  await page
    .getByLabel('Add audio files')
    .setInputFiles([local('One.wav', 625), local('Two.wav', 500, 10000)]);
  const titles = ['Two.wav', 'One.wav'];
  for (let i = 0; i < 30; i++) {
    const title = titles[i % 2]!;
    const button = page
      .locator('main .track-list')
      .first()
      .getByRole('button', { name: title, exact: true });
    if (info.project.use.hasTouch) await button.tap();
    else await button.click();
    await page.waitForFunction((n) => window.probe.starts.length === n, i + 1);
    await expect(page.locator('.player-track h2')).toHaveText(title);
  }
  const starts = await page.evaluate(() => window.probe.starts);
  await page.locator('.play-button').click();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  const ready = [];
  for (let i = 0; i < 30; i++) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    ready.push(
      await page.evaluate(async () => {
        while (!document.querySelector('main .track-button:enabled'))
          await new Promise(requestAnimationFrame);
        return performance.now();
      }),
    );
  }
  console.log(
    'LOCAL_MS',
    JSON.stringify({
      profile: info.project.name,
      starts: summary(starts),
      offline: summary(ready),
    }),
  );
});

test('offline audio cache hit rate across restarts', async ({ page }, info) => {
  await useUnmeteredConnection(page);
  const server = await audioFixture({
    latencyMs: 35,
    bytesPerSecond: 320 * 1024,
  });
  try {
    await instrument(page);
    await page.goto('./#library');
    await page.getByText('Add online audio', { exact: true }).click();
    await page.getByLabel('Online audio title').fill('Cache tone');
    await page.getByLabel('Audio URL').fill(server.origin + '/economy.wav');
    await page.getByLabel('Audio format').selectOption({ label: 'WAV' });
    await page.getByLabel('Bitrate (kbps)').fill('64');
    await page.getByRole('checkbox', { name: /permission to play/ }).check();
    await page
      .getByRole('checkbox', { name: /permission to save offline copies/ })
      .check();
    await page.getByRole('button', { name: 'Save online audio' }).click();
    const download = page.getByRole('button', {
      name: 'Download Cache tone',
      exact: true,
    });
    await expect(download).toBeVisible();
    expect(server.requests).toHaveLength(0);
    await download.click();
    await expect(
      page.getByText('Available offline', { exact: true }),
    ).toBeVisible();
    expect(server.requests.map((r) => r.method)).toEqual(['HEAD', 'GET']);
    const times = [];
    for (let i = 0; i < 10; i++) {
      await page.reload();
      await page.locator('.play-button').click();
      await page.waitForFunction(() => window.probe.starts.length > 0);
      expect(
        await page.evaluate(() =>
          window.probe.audio.currentSrc.startsWith('blob:'),
        ),
      ).toBe(true);
      times.push(await page.evaluate(() => window.probe.starts[0]!));
      await page.locator('.play-button').click();
    }
    console.log(
      'CACHE',
      JSON.stringify({
        profile: info.project.name,
        startsMs: summary(times),
        downloadBytes: server.requests[1]?.bytesWritten,
        additionalRequests: server.requests.length - 2,
      }),
    );
    expect(server.requests.map((r) => r.method)).toEqual(['HEAD', 'GET']);
  } finally {
    await server.close();
  }
});

test('continuous local playback with track changes and navigation', async ({
  page,
}, info) => {
  const seconds = Number(process.env.RAAGONE_SOAK_SECONDS ?? 600);
  if (!Number.isInteger(seconds) || seconds < 60 || seconds > 7200)
    throw new Error('Use 60–7200 seconds.');
  test.setTimeout((seconds + 120) * 1000);
  await instrument(page);
  const sample = await heapSampler(page);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.name));
  await page.goto('./');
  await page
    .getByLabel('Add audio files')
    .setInputFiles([local('First.wav', 19), local('Second.wav', 21)]);
  await page.locator('.repeat-button').click();
  await page.locator('.play-button').click();
  await page.waitForFunction(() => window.probe.starts.length === 1);
  const start = await page.evaluate(() => performance.now());
  const samples = [];
  // Schedule against the original clock so GC and navigation don't accumulate drift.
  const routes = ['queue', 'library', 'settings', 'home'];
  for (let step = 0; step <= Math.ceil(seconds / 30); step++) {
    const elapsed = Math.min(step * 30, seconds);
    await page.evaluate(
      async (target) => {
        await new Promise((resolve) =>
          setTimeout(resolve, Math.max(0, target - performance.now())),
        );
      },
      start + elapsed * 1000,
    );
    const stats = await page.evaluate((t) => {
      const { audio, ended, errors, waits, liveUrls, waitingSince } =
        window.probe;
      return {
        wall: +((performance.now() - t) / 1000).toFixed(2),
        ended,
        played: +(
          Math.floor(ended / 2) * 40 +
          (ended % 2) * 19 +
          audio.currentTime
        ).toFixed(2),
        errors,
        liveUrls,
        waits,
        pending: !!waitingSince,
      };
    }, start);
    samples.push({ ...stats, ...(await sample()) });
    console.log('SOAK', info.project.name, JSON.stringify(samples.at(-1)));
    expect(stats.errors).toBe(0);
    expect(stats.liveUrls).toBeLessThanOrEqual(1);
    if (elapsed === seconds) break;
    await page.evaluate(
      (id) => {
        location.hash = id;
      },
      routes[step % routes.length]!,
    );
  }
  expect(errors).toEqual([]);
  expect(samples.at(-1)!.played).toBeGreaterThan(seconds * 0.95);
  await expect(page.locator('.player [role=status]')).toHaveText('Playing');
});
