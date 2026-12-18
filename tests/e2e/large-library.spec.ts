import { expect, test } from '@playwright/test';
import { seedCatalog } from '../performance/measure';

test('keeps queue actions, favorites and search correct across page boundaries', async ({
  page,
}) => {
  await seedCatalog(page, 101);
  const nav = page.getByRole('navigation', { name: 'Application' });
  const select = page.getByLabel('Track page', { exact: true });
  const next = page.getByRole('button', { name: 'Next page', exact: true });
  const rows = page.locator('main .track-row');
  await nav.getByRole('link', { name: 'Music library' }).click();
  await expect(rows).toHaveCount(50);
  await next.click();
  await expect(rows.first()).toContainText('Song 50');
  await page
    .getByRole('button', { name: 'Favorite Song 50', exact: true })
    .click();
  await nav.getByRole('link', { name: 'Favorites' }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Song 50');
  await nav.getByRole('link', { name: 'Search' }).click();
  await select.selectOption('2');
  await expect(rows.first()).toContainText('Song 100');
  await page.getByRole('searchbox').fill('song 3');
  // Search matches tokens anywhere in a field, including the 3 in Song 93.
  await expect(rows).toHaveCount(19);
  await expect(rows.last()).toContainText('Song 93');
  await expect(select).toHaveCount(0);
  await page.getByRole('searchbox').clear();
  await expect(select).toHaveValue('0');
  await nav.getByRole('link', { name: 'Queue', exact: true }).click();
  await next.click();
  await expect(rows.first().locator('.queue-index')).toHaveText('51');
  await page.getByRole('button', { name: 'Move Song 50 up' }).click();
  await expect(rows.first()).toContainText('Song 49');
  await page.getByRole('button', { name: 'Previous page' }).click();
  await expect(rows.last()).toContainText('Song 50');
  await select.selectOption('2');
  await expect(
    page.getByRole('button', { name: 'Move Song 100 down' }),
  ).toBeDisabled();
  await page
    .getByRole('button', { name: 'Remove Song 100 from queue' })
    .click();
  await expect(select).toHaveValue('1');
  await expect(rows.last()).toContainText('Song 99');
});

test('rapid changes leave the last selected local track playing across navigation', async ({
  page,
}) => {
  await seedCatalog(page, 50);
  await page
    .getByRole('navigation', { name: 'Application' })
    .getByRole('link', { name: 'Queue', exact: true })
    .click();
  await expect(page.locator('main .track-row')).toHaveCount(50);
  await page.locator('main .track-button').first().click();
  await page.evaluate(async () => {
    for (let i = 1; i <= 40; i++) {
      document
        .querySelectorAll<HTMLButtonElement>('main .track-button')
        [i]!.click();
      if (i % 4 === 0) await new Promise(requestAnimationFrame);
    }
    location.hash = 'now-playing';
  });
  await expect(page.locator('.player-track h2')).toHaveText('Song 40');
  await expect(page.locator('.player [role=status]')).toHaveText('Playing');
  await expect(page.locator('main .now-playing h2')).toHaveText('Song 40');
  await expect
    .poll(async () =>
      Number(await page.getByLabel('Playback position').inputValue()),
    )
    .toBeGreaterThan(0);
  await expect(page.locator('.player-track h2')).toHaveText('Song 40');
});
