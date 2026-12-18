import { expect, test } from '@playwright/test';
import { wav, withTags } from '../e2e/audio-fixture';

if (
  process.env.PULSELITE_SCREENSHOTS === '1' &&
  !process.env.PULSELITE_LIVE_URL
) {
  test('capture README from a fresh demo library', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1040 });
    await page.goto('./');
    const tracks = [
      ['Tidal Glass', 'Mira Vale', 'Blue Hour'],
      ['Soft Orbit', 'North Arcade', 'Night Lines'],
      ['After Rain', 'Mira Vale', 'Blue Hour'],
      ['Distant Lights', 'Hollow Pines', 'Coastline'],
    ] as const;
    await page.getByLabel('Add audio files').setInputFiles(
      tracks.map(([title, artist, album], i) => ({
        name: title + '.wav',
        mimeType: 'audio/wav',
        buffer: withTags(wav(8000, 8, 186 + i * 10), title, artist, album),
      })),
    );
    await page.getByRole('button', { name: 'Favorite Tidal Glass' }).click();
    await page.getByRole('button', { name: 'Favorite Distant Lights' }).click();
    await page.locator('.play-button').click();
    await expect(page.locator('.player [role=status]')).toHaveText('Playing');
    const seek = page.getByRole('slider', { name: 'Playback position' });
    await seek.press('Home');
    for (let i = 0; i < 4; i++) await seek.press('PageUp');
    await page.locator('.topbar h1').click();
    await page.mouse.move(0, 0);
    await expect(
      page.getByRole('button', { name: 'Tidal Glass', exact: true }),
    ).toBeVisible();
    await expect(page.locator('.player [role=status]')).toHaveText('Playing');
    await page.screenshot({
      path: 'docs/screenshots/home.png',
      animations: 'disabled',
    });
    await page.setViewportSize({ width: 412, height: 860 });
    await page
      .getByRole('navigation')
      .getByRole('link', { name: 'Now Playing' })
      .click();
    await expect(page.locator('main .now-art')).toBeVisible();
    await page.locator('nav a[href="#favorites"]').evaluate((link) =>
      link.scrollIntoView({
        inline: 'start',
        block: 'nearest',
        behavior: 'instant',
      }),
    );
    await page.mouse.move(0, 0);
    await page.screenshot({
      path: 'docs/screenshots/now-playing.png',
      animations: 'disabled',
    });
  });
}
