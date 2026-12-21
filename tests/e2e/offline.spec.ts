import { expect, test, type Page } from '@playwright/test';
import { audioFixture, useUnmeteredConnection, wav } from './audio-fixture';
import { updateFixture } from './update-fixture';

function nav(page: Page) {
  return page.getByRole('navigation', { name: 'Application' });
}

async function source(
  page: Page,
  origin: string,
  title: string,
  offlineAllowed = true,
) {
  if (!(await page.getByLabel('Online audio title').isVisible())) {
    await page.getByText('Add online audio', { exact: true }).click();
  }
  await page.getByLabel('Online audio title').fill(title);
  await page.getByLabel('Audio URL').fill(`${origin}/economy.wav`);
  await page.getByLabel('Audio format').selectOption({ label: 'WAV' });
  await page.getByLabel('Bitrate (kbps)').fill('64');
  await page.getByRole('checkbox', { name: /permission to play/ }).check();
  if (offlineAllowed)
    await page
      .getByRole('checkbox', { name: /permission to save offline copies/ })
      .check();
  await page.getByRole('button', { name: 'Save online audio' }).click();
  await expect(
    page.getByText('Online audio added to your library.'),
  ).toBeVisible();
}

async function start(page: Page, title: string) {
  await page
    .getByRole('button', { name: `Download ${title}`, exact: true })
    .click();
}

async function deleteOnline(page: Page, title: string) {
  const remove = page.getByRole('button', {
    name: 'Remove ' + title + ' from library',
    exact: true,
  });
  page.once('dialog', (dialog) => dialog.accept());
  await remove.click();
  await expect(remove).toHaveCount(0);
}

for (const mode of ['ordinary', 'handoff', 'missing', 'revoked'] as const) {
  test(
    'RC7 saved playback during failed HEAD: ' + mode,
    async ({ page, context }) => {
      const host = await audioFixture({
        latencyMs: 10,
        bytesPerSecond: 650000,
        durationSeconds: 12,
      });
      try {
        await useUnmeteredConnection(page);
        await page.goto('./#library');
        await source(page, host.origin, 'Pending');
        const other = await context.newPage();
        await useUnmeteredConnection(other);
        await other.goto('./#library');
        if (mode !== 'ordinary') {
          await other.goto('./#travel');
          await other.getByRole('button', { name: 'Enable handoff' }).click();
          await other.goto('./#library');
        }
        const gate = await holdFirstHead(
          other,
          host.origin,
          mode === 'missing' || mode === 'revoked' ? 404 : 503,
        );
        try {
          await other
            .getByRole('button', { name: 'Pending', exact: true })
            .click();
          await expect.poll(() => host.requests[0]?.method).toBe('HEAD');
          await start(page, 'Pending');
          const indicator = other.getByText('Available offline', {
            exact: true,
          });
          await expect(indicator).toBeVisible();
          if (mode === 'revoked') {
            await page.getByLabel('Permission to save Pending offline').click();
            await expect(indicator).toHaveCount(0);
          }
        } finally {
          gate();
        }
        const status = other.locator('.player [role=status]');
        if (mode === 'revoked') {
          await expect(status).toHaveText(
            'No offline tracks remain in this queue.',
          );
          expect(host.requests.filter((r) => r.method === 'GET')).toHaveLength(
            1,
          );
        } else {
          await expect(status).toHaveText('Playing');
          expect(host.requests.map((r) => r.method)).toEqual([
            'HEAD',
            'HEAD',
            'GET',
          ]);
        }
      } finally {
        await host.close();
      }
    },
  );
}

for (const change of ['deleted', 'revoked', 'metered', 'allowed'] as const) {
  test(
    'RC7 checks download policy before HEAD retry: ' + change,
    async ({ page, context }) => {
      const host = await audioFixture({
        latencyMs: 10,
        bytesPerSecond: 650000,
        durationSeconds: 12,
      });
      try {
        await useUnmeteredConnection(page);
        await page.goto('./#library');
        await source(page, host.origin, 'Retry');
        const other = await context.newPage();
        await useUnmeteredConnection(other);
        await other.addInitScript(() =>
          Object.defineProperty(window, 'BroadcastChannel', {
            value: undefined,
          }),
        );
        await other.goto('./#library');
        const release = await holdFirstHead(other, host.origin, 503);
        try {
          await start(other, 'Retry');
          await expect.poll(() => host.requests[0]?.method).toBe('HEAD');
          if (change === 'deleted') await deleteOnline(page, 'Retry');
          if (change === 'revoked') {
            const consent = page.getByLabel('Permission to save Retry offline');
            await consent.click();
            await expect(consent).not.toBeChecked();
          }
          if (change === 'metered')
            await other.evaluate(() => {
              Object.defineProperty(navigator, 'connection', {
                configurable: true,
                value: { type: 'cellular', effectiveType: '4g' },
              });
            });
        } finally {
          release();
        }
        if (change === 'allowed') {
          await expect(
            other.getByText('Available offline', { exact: true }),
          ).toBeVisible();
          expect(host.requests.map((r) => r.method)).toEqual([
            'HEAD',
            'HEAD',
            'GET',
          ]);
        } else {
          await expect(other.getByRole('alert')).toContainText(
            change === 'metered' ? 'Downloads are paused' : 'permission',
          );
          expect(host.requests.map((r) => r.method)).toEqual(['HEAD']);
        }
      } finally {
        await host.close();
      }
    },
  );
}

// Hold only the first metadata response. Further requests hit the real fixture
// and are visible in its log, including a retry that should have been blocked.
async function holdFirstHead(page: Page, origin: string, status: number) {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    origin + '/**',
    async (route) => {
      const response = await route.fetch();
      await pending;
      await route.fulfill({ response, status });
    },
    { times: 1 },
  );
  return release;
}

for (const slow of [false, true]) {
  test(
    'RC5 revalidates a removed track before a ' +
      (slow ? 'startup timeout' : 'media error') +
      ' retry',
    async ({ page, context }) => {
      test.setTimeout(50000);
      const fixture = await audioFixture({
        latencyMs: 15,
        bytesPerSecond: slow ? 1000 : 550000,
        durationSeconds: 180,
      });
      try {
        await page.goto('./#library');
        await source(page, fixture.origin, 'In flight', false);
        const other = await context.newPage();
        await other.addInitScript(() => {
          Object.defineProperty(window, 'BroadcastChannel', {
            value: undefined,
          });
          window.Audio = new Proxy(window.Audio, {
            construct(target, args) {
              const audio: HTMLAudioElement = Reflect.construct(target, args);
              window.addEventListener(
                'test-network-error',
                () => {
                  Object.defineProperty(audio, 'error', {
                    value: { code: 2 },
                    configurable: true,
                  });
                  audio.dispatchEvent(new Event('error'));
                  Reflect.deleteProperty(audio, 'error');
                },
                { once: true },
              );
              return audio;
            },
          });
        });
        await other.goto('./#library');
        await other
          .getByRole('button', { name: 'In flight', exact: true })
          .click();
        const status = other.locator('.player [role=status]');
        await expect
          .poll(() => fixture.requests.filter((r) => r.method === 'GET').length)
          .toBe(1);
        await expect(status).toHaveText(slow ? 'Buffering' : 'Playing');
        await deleteOnline(page, 'In flight');
        if (!slow)
          await other.evaluate(() =>
            window.dispatchEvent(new Event('test-network-error')),
          );
        await expect(status).toContainText('no longer available', {
          timeout: slow ? 42000 : 5000,
        });
        expect(fixture.requests.map((r) => r.method)).toEqual(['HEAD', 'GET']);
      } finally {
        await fixture.close();
      }
    },
  );
}

test('RC4 removes a deleted queue entry before automatic advance and keeps the current track playing', async ({
  page,
  context,
}) => {
  const fixture = await audioFixture({ latencyMs: 0, bytesPerSecond: 500000 });
  try {
    await page.goto('./#library');
    await page.getByLabel('Add audio files').setInputFiles({
      name: 'Start.wav',
      mimeType: 'audio/wav',
      buffer: wav(8000, 8, 6),
    });
    await expect(
      page.getByRole('button', { name: 'Start.wav', exact: true }),
    ).toBeVisible();
    await source(page, fixture.origin, 'Removed next');
    const other = await context.newPage();
    await other.goto('./#library');
    const next = other.getByRole('button', {
      name: 'Removed next',
      exact: true,
    });
    await expect(next).toBeVisible();
    await other.getByRole('button', { name: 'Start.wav', exact: true }).click();
    const status = other.locator('.player [role=status]');
    await expect(status).toHaveText('Playing');
    await deleteOnline(page, 'Removed next');
    await expect(next).toHaveCount(0);
    await expect(status).toHaveText('Playing');
    await expect(status).toHaveText('Queue finished', { timeout: 10000 });
    expect(fixture.requests).toHaveLength(0);
  } finally {
    await fixture.close();
  }
});

test('RC4 blocks manual playback when a tab missed deletion', async ({
  page,
  context,
}) => {
  const fixture = await audioFixture({ latencyMs: 0, bytesPerSecond: 500000 });
  try {
    await page.goto('./#library');
    await source(page, fixture.origin, 'Deleted');
    const other = await context.newPage();
    await other.addInitScript(() =>
      Object.defineProperty(window, 'BroadcastChannel', { value: undefined }),
    );
    await other.goto('./#library');
    const item = other.getByRole('button', { name: 'Deleted', exact: true });
    await expect(item).toBeVisible();
    await deleteOnline(page, 'Deleted');
    await item.click();
    await expect(other.locator('.player [role=status]')).toContainText(
      'no longer available',
    );
    expect(fixture.requests).toHaveLength(0);
  } finally {
    await fixture.close();
  }
});

for (const disconnected of [false, true]) {
  test(
    'RC4 prefers a copy authorized and saved in another tab ' +
      (disconnected ? 'during offline handoff' : 'while online'),
    async ({ page, context }) => {
      const fixture = await audioFixture({
        latencyMs: 0,
        bytesPerSecond: 500000,
      });
      try {
        await useUnmeteredConnection(page);
        await page.goto('./#library');
        await source(page, fixture.origin, 'Shared copy', false);
        const other = await context.newPage();
        if (!disconnected)
          await other.addInitScript(() =>
            Object.defineProperty(window, 'BroadcastChannel', {
              value: undefined,
            }),
          );
        await other.goto('./#library');
        const permission = (p: Page) =>
          p.getByLabel('Permission to save Shared copy offline');
        await expect(permission(other)).toBeVisible();
        await expect(permission(other)).not.toBeChecked();
        await permission(page).click();
        await start(page, 'Shared copy');
        await expect(
          page.getByRole('button', {
            name: 'Remove offline copy of Shared copy',
          }),
        ).toBeVisible();
        if (disconnected) {
          await other.evaluate(() => window.dispatchEvent(new Event('focus')));
          await expect(
            other.getByText('Available offline', { exact: true }),
          ).toBeVisible();
          await expect(permission(other)).toBeChecked();
          await nav(other)
            .getByRole('link', { name: 'Travel', exact: true })
            .click();
          await other.getByRole('button', { name: 'Enable handoff' }).click();
          await context.setOffline(true);
        }
        await other.locator('.play-button').click();
        await expect(other.locator('.player [role=status]')).toHaveText(
          'Playing',
        );
        if (disconnected) {
          await permission(page).click();
          await expect(permission(page)).not.toBeChecked();
          await expect(other.locator('.player [role=status]')).toHaveText(
            'Paused',
          );
          await nav(other)
            .getByRole('link', { name: 'Music library', exact: true })
            .click();
          await expect(permission(other)).not.toBeChecked();
          await expect(
            other.getByText('Available offline', { exact: true }),
          ).toHaveCount(0);
        }
        expect(fixture.requests.map((r) => r.method)).toEqual(['HEAD', 'GET']);
      } finally {
        await fixture.close();
      }
    },
  );
}

test('a second tab reuses a completed copy without repeating the body', async ({
  page,
  context,
}) => {
  // Force both tabs to miss the new cache notification. The second click
  // must still find the completed copy under the per-track lock.
  await context.addInitScript(() =>
    Object.defineProperty(window, 'BroadcastChannel', { value: undefined }),
  );
  const fixture = await audioFixture({ latencyMs: 60, bytesPerSecond: 200000 });
  try {
    await useUnmeteredConnection(page);
    await page.goto('./#library');
    await source(page, fixture.origin, 'Once');
    const other = await context.newPage();
    await useUnmeteredConnection(other);
    await other.goto('./#library');
    await expect(
      other.getByRole('button', { name: 'Download Once', exact: true }),
    ).toBeEnabled();
    await Promise.all([start(page, 'Once'), start(other, 'Once')]);
    const saved = (p: Page) =>
      p.getByRole('button', { name: 'Remove offline copy of Once' });
    await expect
      .poll(
        async () => (await saved(page).count()) + (await saved(other).count()),
        { timeout: 12000 },
      )
      .toBe(1);
    const stale = (await saved(page).count()) ? other : page;
    await expect(stale.getByText(/already downloading/i)).toBeVisible();
    await start(stale, 'Once');
    await expect(saved(stale)).toBeVisible();
    expect(fixture.requests.map((r) => r.method)).toEqual(['HEAD', 'GET']);
  } finally {
    await fixture.close();
  }
});

test('one transfer across tabs and retry after the owner closes', async ({
  page,
  context,
}) => {
  const fixture = await audioFixture({ latencyMs: 50, bytesPerSecond: 125000 });
  try {
    await useUnmeteredConnection(page);
    await page.goto('./#library');
    await source(page, fixture.origin, 'Shared');
    const other = await context.newPage();
    await useUnmeteredConnection(other);
    await other.goto('./#library');
    await start(page, 'Shared');
    const bodies = () => fixture.requests.filter((r) => r.method === 'GET');
    await expect.poll(() => bodies().length).toBe(1);
    await start(other, 'Shared');
    await expect(other.getByText(/already downloading/i)).toBeVisible();
    expect(bodies()).toHaveLength(1);
    await page.close();
    await expect.poll(() => bodies()[0]?.closed).toBe(true);
    await start(other, 'Shared');
    await expect(
      other.getByRole('button', { name: 'Remove offline copy of Shared' }),
    ).toBeVisible({ timeout: 12000 });
    expect(bodies()).toHaveLength(2);
  } finally {
    await fixture.close();
  }
});

test('a stale tab cannot start a download after another tab revokes permission', async ({
  page,
  context,
}) => {
  await useUnmeteredConnection(page);
  await page.addInitScript(() =>
    Object.defineProperty(window, 'BroadcastChannel', { value: undefined }),
  );
  const fixture = await audioFixture({ latencyMs: 0, bytesPerSecond: 65536 });
  try {
    await page.goto('./#library');
    await source(page, fixture.origin, 'Consent tone');
    const other = await context.newPage();
    await other.goto('./#library');
    await other
      .getByRole('checkbox', {
        name: 'Permission to save Consent tone offline',
      })
      .click();
    await expect(
      other.getByRole('button', {
        name: 'Download Consent tone',
        exact: true,
      }),
    ).toHaveCount(0);
    await start(page, 'Consent tone');
    await expect(page.getByRole('alert')).toContainText(
      'Permission to save this track is no longer available.',
    );
    expect(fixture.requests).toHaveLength(0);
  } finally {
    await fixture.close();
  }
});

test('requires offline consent and plays a completed copy after an offline reload', async ({
  page,
  context,
}) => {
  await useUnmeteredConnection(page);
  const fixture = await audioFixture({
    latencyMs: 0,
    bytesPerSecond: 2 * 1024 * 1024,
  });
  try {
    await page.goto('./#library');
    await source(page, fixture.origin, 'Offline tone', false);
    await expect(
      page.getByRole('button', { name: 'Download Offline tone' }),
    ).toHaveCount(0);
    expect(fixture.requests).toHaveLength(0);
    await page
      .getByRole('checkbox', {
        name: 'Permission to save Offline tone offline',
      })
      .click();
    await start(page, 'Offline tone');
    await expect(
      page.getByText('Available offline', { exact: true }),
    ).toBeVisible();
    expect(
      fixture.requests.map(({ method, range }) => ({ method, range })),
    ).toEqual([
      { method: 'HEAD', range: undefined },
      { method: 'GET', range: undefined },
    ]);
    await expect
      .poll(() =>
        page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
      )
      .toBe(true);
    await context.setOffline(true);
    await page.reload();
    await expect(
      page.getByText('Available offline', { exact: true }),
    ).toBeVisible();
    const player = page.getByRole('region', { name: 'Playback controls' });
    await player.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(player.getByRole('status')).toHaveText('Playing');
    expect(fixture.requests).toHaveLength(2);
    await page
      .getByRole('checkbox', {
        name: 'Permission to save Offline tone offline',
      })
      .click();
    await expect(
      page.getByText('Available offline', { exact: true }),
    ).toHaveCount(0);
  } finally {
    await fixture.close();
  }
});

test('cancels a partial download and rejects a broken connection without publishing either copy', async ({
  page,
}) => {
  await useUnmeteredConnection(page);
  const slow = await audioFixture({ latencyMs: 0, bytesPerSecond: 12 * 1024 });
  const interrupted = await audioFixture({
    latencyMs: 0,
    bytesPerSecond: 64 * 1024,
    interruptAfterBytes: 8192,
  });
  try {
    await page.goto('./#library');
    await source(page, slow.origin, 'Cancel tone');
    await start(page, 'Cancel tone');
    const progress = page.getByRole('progressbar', {
      name: 'Downloading Cancel tone',
    });
    await expect
      .poll(async () => Number(await progress.getAttribute('value')))
      .toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Cancel download' }).click();
    await expect(page.getByText('Download cancelled.')).toBeVisible();
    await expect
      .poll(() => slow.requests.find((r) => r.method === 'GET')?.closed)
      .toBe(true);
    await source(page, interrupted.origin, 'Broken tone');
    await start(page, 'Broken tone');
    await expect(page.getByRole('alert')).toContainText(
      'The download could not finish.',
    );
    await page.reload();
    await expect(
      page.getByText('Available offline', { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Download Broken tone', exact: true }),
    ).toBeEnabled();
  } finally {
    await slow.close();
    await interrupted.close();
  }
});

test('reports quota failure and blocks metered downloads unless enabled', async ({
  page,
}) => {
  const fixture = await audioFixture({
    latencyMs: 0,
    bytesPerSecond: 2 * 1024 * 1024,
  });
  try {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'connection', {
        configurable: true,
        value: { saveData: true },
      });
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        if (this.name === 'offline-audio')
          throw new DOMException('Quota reached', 'QuotaExceededError');
        return key === undefined
          ? put.call(this, value)
          : put.call(this, value, key);
      };
    });
    await page.goto('./#library');
    await source(page, fixture.origin, 'Quota tone');
    await start(page, 'Quota tone');
    await expect(page.getByRole('alert')).toContainText('Downloads are paused');
    expect(fixture.requests).toHaveLength(0);
    await nav(page).getByRole('link', { name: 'Settings' }).click();
    await page
      .getByRole('checkbox', {
        name: 'Allow downloads over cellular or data-saving connections',
      })
      .check();
    await page.getByRole('button', { name: 'Save cache settings' }).click();
    await expect(
      page.getByText('Offline storage settings saved.'),
    ).toBeVisible();
    await nav(page).getByRole('link', { name: 'Music library' }).click();
    await start(page, 'Quota tone');
    await expect(page.getByRole('alert')).toContainText(
      'Device storage is full.',
    );
    await page.reload();
    await expect(
      page.getByText('Available offline', { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Download Quota tone', exact: true }),
    ).toBeEnabled();
  } finally {
    await fixture.close();
  }
});

test('enforces the cache limit with least-recently-used eviction and preserves imported audio', async ({
  page,
}) => {
  await useUnmeteredConnection(page);
  const fixture = await audioFixture({
    durationSeconds: 70,
    latencyMs: 0,
    bytesPerSecond: 2 * 1024 * 1024,
  });
  try {
    await page.goto('./#settings');
    await page
      .getByRole('spinbutton', { name: 'Cache size limit (MiB)' })
      .fill('1');
    await page.getByRole('button', { name: 'Save cache settings' }).click();
    await expect(
      page.getByText('Offline storage settings saved.'),
    ).toBeVisible();
    await nav(page).getByRole('link', { name: 'Music library' }).click();
    await page.getByLabel('Add audio files').setInputFiles({
      name: 'My local tone.wav',
      mimeType: 'audio/wav',
      buffer: wav(8000, 8, 70),
    });
    await expect(
      page.getByRole('button', { name: 'My local tone.wav', exact: true }),
    ).toBeVisible();
    await source(page, fixture.origin, 'Old download');
    await start(page, 'Old download');
    await expect(
      page.getByRole('button', { name: 'Remove offline copy of Old download' }),
    ).toBeVisible();
    await source(page, fixture.origin, 'New download');
    await start(page, 'New download');
    await expect(
      page.getByRole('button', { name: 'Remove offline copy of New download' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Download Old download', exact: true }),
    ).toBeVisible();
    await nav(page).getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Clear downloaded audio' }).click();
    await expect(page.getByText('Offline downloads cleared.')).toBeVisible();
    await nav(page).getByRole('link', { name: 'Music library' }).click();
    await expect(
      page.getByRole('button', { name: 'My local tone.wav', exact: true }),
    ).toContainText('Available offline');
    await expect(
      page.getByText('Available offline', { exact: true }),
    ).toHaveCount(1);
  } finally {
    await fixture.close();
  }
});

test('applies an actual service worker update without losing a playlist or downloaded audio', async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await useUnmeteredConnection(page);
  const web = await updateFixture();
  const fixture = await audioFixture({
    latencyMs: 0,
    bytesPerSecond: 2 * 1024 * 1024,
  });
  try {
    await page.goto(web.url + '#library');
    await source(page, fixture.origin, 'Saved tone');
    await start(page, 'Saved tone');
    await expect(
      page.getByText('Available offline', { exact: true }),
    ).toBeVisible();
    await nav(page).getByRole('link', { name: 'Playlists' }).click();
    await page
      .getByRole('textbox', { name: 'Playlist name', exact: true })
      .fill('Keep this mix');
    await page.getByRole('button', { name: 'Create playlist' }).click();
    await page
      .getByRole('checkbox', { name: 'Saved tone', exact: true })
      .check();
    await expect
      .poll(() =>
        page.evaluate(async () => (await navigator.serviceWorker.ready).scope),
      )
      .toBe(web.url);
    await nav(page).getByRole('link', { name: 'Settings' }).click();
    web.publishUpdate();
    await page.getByRole('button', { name: 'Check for app updates' }).click();
    await page.getByRole('button', { name: 'Update app', exact: true }).click();
    await expect(page.locator('meta[name="fixture-build"]')).toHaveAttribute(
      'content',
      'updated',
    );
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('meta[name="fixture-build"]')).toHaveAttribute(
      'content',
      'updated',
    );
    await nav(page).getByRole('link', { name: 'Playlists' }).click();
    await page
      .getByRole('button', { name: 'Keep this mix', exact: true })
      .click();
    await expect(
      page.getByRole('checkbox', { name: 'Saved tone', exact: true }),
    ).toBeChecked();
    await nav(page).getByRole('link', { name: 'Music library' }).click();
    await expect(
      page.getByText('Available offline', { exact: true }),
    ).toBeVisible();
  } finally {
    await web.close();
    await fixture.close();
  }
});
