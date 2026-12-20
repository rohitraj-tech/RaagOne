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
