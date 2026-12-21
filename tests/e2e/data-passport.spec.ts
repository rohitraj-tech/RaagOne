import { expect, test, type Page } from '@playwright/test';
import { audioFixture, useUnmeteredConnection, wav } from './audio-fixture';

test.beforeEach(async ({ page }) => useUnmeteredConnection(page));

function nav(page: Page) {
  return page.getByRole('navigation', { name: 'Application' });
}
function player(page: Page) {
  return page.getByRole('region', { name: 'Playback controls' });
}
function warning(page: Page) {
  return page.getByRole('region', { name: 'Data Passport warning' });
}

async function settings(page: Page, budget: number, allowAdjust = false) {
  await nav(page).getByRole('link', { name: 'Settings' }).click();
  await page
    .getByRole('spinbutton', { name: 'Budget (MB)' })
    .fill(String(budget));
  await page
    .getByRole('spinbutton', { name: 'Desired listening duration (minutes)' })
    .fill('1');
  await page
    .getByRole('checkbox', {
      name: 'Allow Data Passport to lower the bitrate',
    })
    .setChecked(allowAdjust);
  await page.getByRole('button', { name: 'Save budget' }).click();
  await expect(page.getByText('Budget updated.')).toBeVisible();
}

async function addOnline(
  page: Page,
  origin: string,
  title: string,
  offline = false,
  moreQuality = false,
) {
  const titleInput = page.getByLabel('Online audio title');
  if (!(await titleInput.isVisible()))
    await page.getByText('Add online audio', { exact: true }).click();
  await titleInput.fill(title);
  if (moreQuality)
    await page.getByRole('button', { name: 'Add bitrate variant' }).click();
  for (const [index, filename, rate] of (moreQuality
    ? [
        [1, 'economy.wav', '64'],
        [2, 'high.wav', '256'],
      ]
    : [[1, 'economy.wav', '64']]) as [number, string, string][]) {
    const row = page.getByRole('group', { name: `Variant ${index}` });
    await row.getByLabel('Audio URL').fill(origin + '/' + filename);
    await row.getByLabel('Audio format').selectOption({ label: 'WAV' });
    await row.getByLabel('Bitrate (kbps)').fill(rate);
  }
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

test('plays local and saved playlist items at zero budget, then asks before streaming', async ({
  page,
}) => {
  test.setTimeout(65_000);
  const fixture = await audioFixture({
    latencyMs: 0,
    bytesPerSecond: 1024 * 1024,
  });
  try {
    await page.goto('./#library');
    await page.getByLabel('Add audio files').setInputFiles({
      name: 'Local tone.wav',
      mimeType: 'audio/wav',
      buffer: wav(8000, 8, 42),
    });
    await expect(
      page.getByRole('button', { name: 'Local tone.wav', exact: true }),
    ).toBeVisible();
    await addOnline(page, fixture.origin, 'Saved tone', true);
    await page
      .getByRole('button', { name: 'Download Saved tone', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Remove offline copy of Saved tone' }),
    ).toBeVisible();
    await addOnline(page, fixture.origin, 'Online-only tone');
    expect(fixture.requests.map(({ method }) => method)).toEqual([
      'HEAD',
      'GET',
    ]);
    await settings(page, 0);
    await nav(page).getByRole('link', { name: 'Playlists' }).click();
    await page
      .getByRole('textbox', { name: 'Playlist name', exact: true })
      .fill('Mixed queue');
    await page.getByRole('button', { name: 'Create playlist' }).click();
    for (const title of ['Local tone.wav', 'Saved tone', 'Online-only tone']) {
      await page.getByRole('checkbox', { name: title, exact: true }).check();
    }
    await page.getByRole('button', { name: 'Play playlist' }).click();
    await expect(
      player(page).getByRole('heading', { name: 'Local tone.wav' }),
    ).toBeVisible();
    await expect(player(page).getByRole('status')).toHaveText('Playing');
    await player(page).getByRole('button', { name: 'Next' }).click();
    await expect(
      player(page).getByRole('heading', { name: 'Saved tone' }),
    ).toBeVisible();
    await expect(player(page).getByRole('status')).toHaveText('Playing');
    expect(fixture.requests).toHaveLength(2);
    await player(page).getByRole('button', { name: 'Next' }).click();
    await expect(warning(page).getByRole('alert')).toContainText(
      'Online-only tone may exceed',
    );
    expect(fixture.requests).toHaveLength(2);
    await warning(page).getByRole('button', { name: 'Play anyway' }).click();
    await expect(player(page).getByRole('status')).toHaveText('Playing');
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            JSON.parse(
              sessionStorage.getItem('raagone-data-passport-v1') ?? '{}',
            ).estimatedBytes ?? 0,
        ),
      )
      .toBeGreaterThan(0);
    await nav(page).getByRole('link', { name: 'Settings' }).click();
    await expect(
      page.getByText('Network transfer total', { exact: true }).locator('..'),
    ).toContainText('Unknown');
    await expect(
      page
        .getByText('Measured download payload', { exact: true })
        .locator('..'),
    ).toContainText('0.336 MB');
    await page.reload();
    await expect(
      page.getByRole('spinbutton', { name: 'Budget (MB)' }),
    ).toHaveValue('0');
    await expect(
      page
        .getByText('Measured download payload', { exact: true })
        .locator('..'),
    ).toContainText('0.336 MB');
  } finally {
    await fixture.close();
  }
});

test('offers a lower affordable bitrate and auto-adjusts only after the user permits it', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const fixture = await audioFixture({
    latencyMs: 0,
    bytesPerSecond: 1024 * 1024,
  });
  try {
    await page.goto('./#settings');
    await settings(page, 1);
    await page.getByLabel('Online audio quality').selectOption('high');
    await nav(page).getByRole('link', { name: 'Music library' }).click();
    await addOnline(page, fixture.origin, 'Two variants', false, true);
    await player(page)
      .getByRole('button', { name: 'Play', exact: true })
      .click();
    await expect(warning(page).getByRole('alert')).toContainText(
      '1.92 MB estimated',
    );
    expect(fixture.requests).toHaveLength(0);
    await warning(page)
      .getByRole('button', { name: 'Play at 64 kbps' })
      .click();
    await expect(player(page).getByText('64 kbps')).toBeVisible();
    await expect(player(page).getByRole('status')).toHaveText('Playing');
    await player(page).getByRole('button', { name: 'Pause' }).click();
    await settings(page, 1, true);
    await page.reload();
    await expect(
      page.getByRole('checkbox', {
        name: 'Allow Data Passport to lower the bitrate',
      }),
    ).toBeChecked();
    await expect(
      page.getByText('Affordable quality for that duration').locator('..'),
    ).toContainText('64 kbps');
    await player(page)
      .getByRole('button', { name: 'Play', exact: true })
      .click();
    await expect(player(page).getByRole('status')).toHaveText('Playing');
    await expect(warning(page)).toHaveCount(0);
    expect(
      fixture.requests
        .filter(({ method }) => method === 'HEAD')
        .map(({ path }) => path),
    ).toEqual(['/economy.wav', '/economy.wav']);
  } finally {
    await fixture.close();
  }
});

// Keep the metadata response pending while a second tab makes a real change.
// Only the first HEAD is held. A changed bitrate must pass its own HEAD.
for (const change of ['zero', 'missed', 'saved', 'lower'] as const) {
  test(
    'RC6 checks playback after HEAD: ' + change,
    async ({ page, context }) => {
      const host = await audioFixture({
        latencyMs: 25,
        bytesPerSecond: 650000,
        durationSeconds: 12,
      });
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      try {
        await page.goto('./#settings');
        await page.getByLabel('Budget period').selectOption('daily');
        await settings(page, 50);
        if (change === 'lower')
          await page.getByLabel('Online audio quality').selectOption('high');
        await page.goto('./#library');
        await addOnline(
          page,
          host.origin,
          'Pending',
          change === 'saved',
          change === 'lower',
        );
        const other = await context.newPage();
        if (change === 'missed')
          await other.addInitScript(() =>
            Object.defineProperty(window, 'BroadcastChannel', {
              value: undefined,
            }),
          );
        await other.goto('./#library');
        await other.route(
          host.origin + '/**',
          async (route) => {
            const response = await route.fetch();
            await held;
            await route.fulfill({ response });
          },
          { times: 1 },
        );
        await other
          .getByRole('button', { name: 'Pending', exact: true })
          .click();
        await expect.poll(() => host.requests[0]?.method).toBe('HEAD');
        if (change === 'saved') {
          await page.getByRole('button', { name: 'Download Pending' }).click();
          await expect(
            page.getByText('Available offline', { exact: true }),
          ).toBeVisible();
        } else {
          await settings(page, change === 'lower' ? 1 : 0, change === 'lower');
        }
        release();
        if (change === 'zero' || change === 'missed') {
          await expect(warning(other)).toContainText('0 MB available');
          expect(host.requests.map((r) => r.method)).toEqual(['HEAD']);
          await warning(other)
            .getByRole('button', { name: 'Play anyway' })
            .click();
        }
        await expect(player(other).getByRole('status')).toHaveText('Playing');
        if (change === 'lower') {
          expect(host.requests.map((r) => [r.method, r.path])).toEqual([
            ['HEAD', '/high.wav'],
            ['HEAD', '/economy.wav'],
            ['GET', '/economy.wav'],
          ]);
        } else {
          expect(host.requests.map((r) => r.method)).toEqual(
            change === 'saved' ? ['HEAD', 'HEAD', 'GET'] : ['HEAD', 'GET'],
          );
        }
      } finally {
        release();
        await host.close();
      }
    },
  );
}

for (const mode of ['cellular', 'save-data', 'opt-out'] as const) {
  test(
    'RC6 rechecks metered policy after approval: ' + mode,
    async ({ page, context }) => {
      const host = await audioFixture({
        latencyMs: 25,
        bytesPerSecond: 650000,
        durationSeconds: 12,
      });
      const setMetered = async (allowed: boolean) => {
        await page.goto('./#settings');
        const checkbox = page.getByLabel(
          'Allow downloads over cellular or data-saving connections',
        );
        await checkbox.setChecked(allowed);
        await page.getByRole('button', { name: 'Save cache settings' }).click();
        await expect(
          page.getByText('Offline storage settings saved.'),
        ).toBeVisible();
        await page.reload();
        await expect(
          page.getByRole('button', { name: 'Save cache settings' }),
        ).toBeEnabled();
        await expect(checkbox).toBeChecked({ checked: allowed });
      };
      try {
        await page.goto('./#settings');
        await settings(page, 0);
        if (mode === 'opt-out') await setMetered(true);
        await page.goto('./#library');
        await addOnline(page, host.origin, 'Metered', true);
        const other = await context.newPage();
        await useUnmeteredConnection(other);
        await other.goto('./#library');
        const changeNetwork = () =>
          other.evaluate((saver) => {
            Object.defineProperty(navigator, 'connection', {
              configurable: true,
              value: {
                type: saver ? 'wifi' : 'cellular',
                effectiveType: '4g',
                saveData: saver,
              },
            });
          }, mode === 'save-data');
        if (mode === 'opt-out') await changeNetwork();
        await other.getByRole('button', { name: 'Download Metered' }).click();
        await expect(warning(other)).toBeVisible();
        if (mode === 'opt-out') await setMetered(false);
        else await changeNetwork();
        await warning(other)
          .getByRole('button', { name: 'Download anyway' })
          .click();
        await expect(other.getByRole('alert')).toContainText(
          'Downloads are paused',
        );
        expect(host.requests.map((r) => r.method)).toEqual(['HEAD']);
      } finally {
        await host.close();
      }
    },
  );
}

for (const mode of ['same tab', 'second tab', 'missed message'] as const) {
  test(
    'RC6 stops an unapproved active download after budget cut: ' + mode,
    async ({ page, context }) => {
      const host = await audioFixture({ latencyMs: 25, bytesPerSecond: 48000 });
      try {
        await page.goto('./#settings');
        await page.getByLabel('Budget period').selectOption('daily');
        await settings(page, 50);
        await page.goto('./#library');
        await addOnline(page, host.origin, 'Running', true);
        const downloader = mode === 'same tab' ? page : await context.newPage();
        if (downloader !== page) {
          await useUnmeteredConnection(downloader);
          if (mode === 'missed message')
            await downloader.addInitScript(() =>
              Object.defineProperty(window, 'BroadcastChannel', {
                value: undefined,
              }),
            );
          await downloader.goto('./#library');
        }
        await downloader
          .getByRole('button', { name: 'Download Running' })
          .click();
        await expect
          .poll(() => host.requests[1]?.bytesWritten ?? 0)
          .toBeGreaterThanOrEqual(16384);
        await settings(page, 0);
        await expect(downloader.getByRole('alert')).toContainText(
          'Download stopped',
        );
        await expect.poll(() => host.requests[1]?.closed).toBe(true);
        expect(host.requests[1]?.bytesWritten).toBeLessThan(336044);
        await downloader.goto('./#library');
        await downloader.reload();
        await expect(
          downloader.getByRole('button', { name: 'Download Running' }),
        ).toBeVisible();
        await expect(
          downloader.getByText('Available offline', { exact: true }),
        ).toHaveCount(0);
        await downloader.goto('./#settings');
        await expect(
          downloader
            .getByText('Measured download payload', { exact: true })
            .locator('..'),
        ).toContainText(/0\.\d*[1-9]\d* MB/);
      } finally {
        await host.close();
      }
    },
  );
}

for (const disconnect of [false, true]) {
  test(
    'RC5 prefers a copy saved during budget approval ' +
      (disconnect ? 'offline' : 'online'),
    async ({ page, context }) => {
      const server = await audioFixture({
        latencyMs: 15,
        bytesPerSecond: 650000,
      });
      try {
        await page.goto('./#settings');
        await page.getByLabel('Budget period').selectOption('daily');
        await settings(page, 0);
        await page.goto('./#library');
        await addOnline(page, server.origin, 'New copy', true);
        const other = await context.newPage();
        await other.goto('./#library');
        await other
          .getByRole('button', { name: 'New copy', exact: true })
          .click();
        await expect(warning(other)).toBeVisible();
        await page
          .getByRole('button', { name: 'Download New copy', exact: true })
          .click();
        await warning(page)
          .getByRole('button', { name: 'Download anyway' })
          .click();
        await expect(
          other.getByText('Available offline', { exact: true }),
        ).toBeVisible();
        if (disconnect) await context.setOffline(true);
        await warning(other)
          .getByRole('button', { name: 'Play anyway' })
          .click();
        await expect(player(other).getByRole('status')).toHaveText('Playing');
        expect(server.requests.map((r) => r.method)).toEqual(['HEAD', 'GET']);
      } finally {
        await server.close();
      }
    },
  );
}

for (const period of ['daily', 'monthly']) {
  test(
    'RC5 refreshes a missed ' + period + ' budget before a stream',
    async ({ page, context }) => {
      const server = await audioFixture({
        latencyMs: 15,
        bytesPerSecond: 650000,
      });
      try {
        await page.goto('./#settings');
        await page.getByLabel('Budget period').selectOption(period);
        await settings(page, 50);
        await page.goto('./#library');
        await addOnline(page, server.origin, 'Allowance');
        const other = await context.newPage();
        await other.addInitScript(() =>
          Object.defineProperty(window, 'BroadcastChannel', {
            value: undefined,
          }),
        );
        await other.goto('./#library');
        const item = other.getByRole('button', {
          name: 'Allowance',
          exact: true,
        });
        await expect(item).toBeVisible();
        await settings(page, 0);
        // The monthly case skips focus too. Spending checks must be self-contained.
        if (period === 'daily')
          await other.evaluate(() => window.dispatchEvent(new Event('focus')));
        await item.click();
        await expect(warning(other)).toContainText('0 MB available');
        expect(server.requests).toHaveLength(0);
        await warning(other)
          .getByRole('button', { name: 'Cancel data request' })
          .click();
        await other.goto('./#settings');
        await expect(other.getByLabel('Budget (MB)')).toHaveValue('0');
      } finally {
        await server.close();
      }
    },
  );
}

test('RC4 checks the catalog again after a stale stream warning is accepted', async ({
  page,
  context,
}) => {
  const server = await audioFixture({ latencyMs: 0, bytesPerSecond: 500000 });
  try {
    await page.goto('./#settings');
    await settings(page, 0);
    await page.goto('./#library');
    await addOnline(page, server.origin, 'Gone', true);
    const other = await context.newPage();
    await other.addInitScript(() =>
      Object.defineProperty(window, 'BroadcastChannel', { value: undefined }),
    );
    await other.goto('./#library');
    await other.getByRole('button', { name: 'Gone', exact: true }).click();
    await expect(warning(other)).toBeVisible();
    page.once('dialog', (dialog) => dialog.accept());
    const remove = page.getByRole('button', {
      name: 'Remove Gone from library',
    });
    await remove.click();
    await expect(remove).toHaveCount(0);
    await warning(other).getByRole('button', { name: 'Play anyway' }).click();
    await expect(player(other).getByRole('status')).toContainText(
      'no longer available',
    );
    expect(server.requests).toHaveLength(0);
  } finally {
    await server.close();
  }
});

test('RC4 asks before a second download would exceed a shared daily budget', async ({
  page,
  context,
}) => {
  const options = {
    latencyMs: 15,
    bytesPerSecond: 200000,
    durationSeconds: 75,
  };
  const first = await audioFixture(options),
    second = await audioFixture(options);
  try {
    await page.goto('./#settings');
    await page.getByLabel('Budget period').selectOption('daily');
    await settings(page, 1);
    await page.goto('./#library');
    await addOnline(page, first.origin, 'First', true);
    await addOnline(page, second.origin, 'Second', true);
    const other = await context.newPage();
    await useUnmeteredConnection(other);
    await other.goto('./#library');
    const download = other.getByRole('button', {
      name: 'Download Second',
      exact: true,
    });
    await expect(download).toBeEnabled();
    await page
      .getByRole('button', { name: 'Download First', exact: true })
      .click();
    await expect(
      page.getByRole('progressbar', { name: 'Downloading First' }),
    ).toBeVisible();
    await download.click();
    await expect(
      page.getByRole('button', { name: 'Remove offline copy of First' }),
    ).toBeVisible({ timeout: 12000 });
    await expect(warning(other)).toContainText('estimated budget');
    expect(second.requests.map((r) => r.method)).toEqual(['HEAD']);
    await warning(other)
      .getByRole('button', { name: 'Download anyway' })
      .click();
    await expect(
      other.getByRole('button', { name: 'Remove offline copy of Second' }),
    ).toBeVisible({ timeout: 12000 });
    expect(second.requests.map((r) => r.method)).toEqual(['HEAD', 'GET']);
    await other.goto('./#settings');
    await other.reload();
    await expect(
      other.getByText('Measured download payload').locator('..'),
    ).toContainText('1.2 MB');
  } finally {
    await Promise.all([first.close(), second.close()]);
  }
});

test('RC4 cancels a monthly budget wait and rechecks the threshold after owner exit', async ({
  page,
  context,
}) => {
  const fixture = await audioFixture({ latencyMs: 15, bytesPerSecond: 500000 });
  try {
    await page.goto('./#settings');
    await page.getByLabel('Budget period').selectOption('monthly');
    await page.getByLabel('Warn at').fill('30');
    await settings(page, 1);
    await page.goto('./#library');
    await addOnline(page, fixture.origin, 'Owner', true);
    await addOnline(page, fixture.origin, 'Waiting', true);
    const other = await context.newPage();
    await useUnmeteredConnection(other);
    await other.goto('./#library');
    await page
      .getByRole('button', { name: 'Download Owner', exact: true })
      .click();
    await expect(warning(page)).toContainText('warning threshold');
    const request = other.getByRole('button', {
      name: 'Download Waiting',
      exact: true,
    });
    const queued = other.getByText('Waiting for the shared download budget', {
      exact: false,
    });
    await request.click();
    await expect(queued).toBeVisible();
    await other.getByRole('button', { name: 'Cancel download' }).click();
    await expect(request).toBeEnabled();
    expect(fixture.requests.map((r) => r.method)).toEqual(['HEAD']);
    await request.click();
    await expect(queued).toBeVisible();
    await page.close();
    await expect(warning(other)).toContainText('warning threshold');
    await warning(other)
      .getByRole('button', { name: 'Cancel data request' })
      .click();
    await expect(request).toBeEnabled();
    expect(fixture.requests.map((r) => r.method)).toEqual(['HEAD', 'HEAD']);
  } finally {
    await fixture.close();
  }
});

test('RC4 dismisses the pending playback prompt when another tab deletes its track', async ({
  page,
  context,
}) => {
  const server = await audioFixture({ latencyMs: 10, bytesPerSecond: 500000 });
  try {
    await page.goto('./#settings');
    await settings(page, 0);
    await page.goto('./#library');
    await addOnline(page, server.origin, 'Pending', true);
    const other = await context.newPage();
    await other.goto('./#library');
    const item = other.getByRole('button', { name: 'Pending', exact: true });
    await item.click();
    await expect(warning(other)).toBeVisible();
    page.once('dialog', (dialog) => dialog.accept());
    await page
      .getByRole('button', { name: 'Remove Pending from library' })
      .click();
    await expect(item).toHaveCount(0);
    await expect(warning(other)).toHaveCount(0);
    expect(server.requests).toHaveLength(0);
  } finally {
    await server.close();
  }
});

test('an unknown HEAD size requires consent and a complete sized body', async ({
  page,
}) => {
  const server = await audioFixture({
    latencyMs: 0,
    bytesPerSecond: 1048576,
    unknownHead: true,
  });
  try {
    await page.goto('./#library');
    await addOnline(page, server.origin, 'Unknown', true);
    const button = page.getByRole('button', {
      name: 'Download Unknown',
      exact: true,
    });
    await button.click();
    await expect(warning(page)).toContainText('is unknown');
    await warning(page)
      .getByRole('button', { name: 'Cancel data request' })
      .click();
    await expect(button).toBeEnabled();
    expect(server.requests.map((r) => r.method)).toEqual(['HEAD']);
    await button.click();
    await warning(page)
      .getByRole('button', { name: 'Download anyway' })
      .click();
    await expect(
      page.getByRole('button', { name: 'Remove offline copy of Unknown' }),
    ).toBeVisible();
    expect(server.requests.map((r) => r.method)).toEqual([
      'HEAD',
      'HEAD',
      'GET',
    ]);
  } finally {
    await server.close();
  }
});

test('calendar usage adds concurrent tab downloads and survives reload', async ({
  page,
  context,
}) => {
  const server = await audioFixture({ latencyMs: 10, bytesPerSecond: 512000 });
  try {
    await page.goto('./#settings');
    const other = await context.newPage();
    await useUnmeteredConnection(other);
    await other.goto('./#settings');
    await expect(other.getByLabel('Budget period')).toHaveValue('session');
    await page.getByLabel('Budget period').selectOption('daily');
    await page.getByLabel('Warn at').fill('80');
    await settings(page, 10);
    await expect(other.getByLabel('Budget period')).toHaveValue('daily');
    await page.goto('./#library');
    await addOnline(page, server.origin, 'Alpha', true);
    await addOnline(page, server.origin, 'Beta', true);
    await other.goto('./#library');
    await other.reload();
    await Promise.all(
      [page, other].map(async (p, i) => {
        const title = i ? 'Beta' : 'Alpha';
        await p
          .getByRole('button', { name: 'Download ' + title, exact: true })
          .click();
        await expect(
          p.getByRole('button', { name: 'Remove offline copy of ' + title }),
        ).toBeVisible({ timeout: 12000 });
        await p.goto('./#settings');
        await expect(
          p.getByText('Measured download payload').locator('..'),
        ).toContainText('0.672 MB');
      }),
    );
    await page.reload();
    await expect(
      page.getByText('Measured download payload').locator('..'),
    ).toContainText('0.672 MB');
    await expect(page.getByLabel('Warn at')).toHaveValue('80');
  } finally {
    await server.close();
  }
});

test('revocation closes a pending budget override before any GET', async ({
  page,
  context,
}) => {
  const server = await audioFixture({ latencyMs: 0, bytesPerSecond: 1048576 });
  try {
    await page.goto('./#settings');
    await settings(page, 0);
    await page.goto('./#library');
    await addOnline(page, server.origin, 'Withdrawn', true);
    await page
      .getByRole('button', { name: 'Download Withdrawn', exact: true })
      .click();
    await expect(warning(page)).toBeVisible();
    const other = await context.newPage();
    await other.goto('./#library');
    const permission = other.getByRole('checkbox', {
      name: 'Permission to save Withdrawn offline',
    });
    await expect(permission).toBeChecked();
    await permission.click();
    await expect(permission).not.toBeChecked();
    await expect(
      other.getByRole('button', { name: 'Download Withdrawn' }),
    ).toHaveCount(0);
    await expect(warning(page)).toHaveCount(0);
    await expect(page.getByText(/permission.*revoked/i)).toBeVisible();
    expect(server.requests.map((r) => r.method)).toEqual(['HEAD']);
  } finally {
    await server.close();
  }
});

test('rechecks consent when a tab misses the revocation message', async ({
  page,
  context,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'BroadcastChannel', { value: undefined }),
  );
  const server = await audioFixture({ latencyMs: 0, bytesPerSecond: 1048576 });
  try {
    await page.goto('./#settings');
    await settings(page, 0);
    await page.goto('./#library');
    await addOnline(page, server.origin, 'Race', true);
    await page
      .getByRole('button', { name: 'Download Race', exact: true })
      .click();
    await expect(warning(page)).toBeVisible();
    const other = await context.newPage();
    await other.goto('./#library');
    const permission = other.getByRole('checkbox', {
      name: 'Permission to save Race offline',
    });
    await expect(permission).toBeChecked();
    await permission.click();
    await expect(permission).not.toBeChecked();
    await expect(
      other.getByRole('button', { name: 'Download Race' }),
    ).toHaveCount(0);
    await warning(page)
      .getByRole('button', { name: 'Download anyway' })
      .click();
    await expect(page.getByRole('alert')).toContainText('revoked');
    expect(server.requests.map((r) => r.method)).toEqual(['HEAD']);
  } finally {
    await server.close();
  }
});

test('checks the file size and asks before downloading over budget', async ({
  page,
}) => {
  const fixture = await audioFixture({
    latencyMs: 0,
    bytesPerSecond: 1024 * 1024,
  });
  try {
    await page.goto('./#settings');
    await settings(page, 0);
    await nav(page).getByRole('link', { name: 'Music library' }).click();
    await addOnline(page, fixture.origin, 'Download tone', true);
    await page
      .getByRole('button', { name: 'Download Download tone', exact: true })
      .click();
    await expect(warning(page).getByRole('alert')).toContainText(
      'reported file size',
    );
    expect(fixture.requests.map(({ method }) => method)).toEqual(['HEAD']);
    await warning(page)
      .getByRole('button', { name: 'Download anyway' })
      .click();
    await expect(
      page.getByRole('button', {
        name: 'Remove offline copy of Download tone',
      }),
    ).toBeVisible();
    expect(fixture.requests.map(({ method }) => method)).toEqual([
      'HEAD',
      'GET',
    ]);
  } finally {
    await fixture.close();
  }
});
