import { expect, test } from '@playwright/test';
import { heapSampler, seedCatalog, summary } from './measure';

test('large library rendering, search and queue operations', async ({
  page,
  browser,
}, info) => {
  const sample = await heapSampler(page);
  await seedCatalog(page, 1000);
  const home = await sample();
  const views = [];
  for (const view of ['library', 'search', 'queue']) {
    const routeMs = await page.evaluate(async (id) => {
      const start = performance.now();
      location.hash = id;
      while (
        !document.querySelector('main .track-row') ||
        (id === 'library' && !document.querySelector('main .online-form')) ||
        (id === 'search' &&
          !document.querySelector('main input[type=search]')) ||
        (id === 'queue' && !document.querySelector('main ol .queue-actions'))
      ) {
        await new Promise(requestAnimationFrame);
      }
      await new Promise(requestAnimationFrame);
      return Math.round(performance.now() - start);
    }, view);
    views.push({
      view,
      routeMs,
      ...(await sample()),
      rows: await page.locator('main .track-row').count(),
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (view === 'search') {
      const timings = await page.evaluate(async () => {
        const input = document.querySelector<HTMLInputElement>(
          'main input[type=search]',
        )!;
        const setValue = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          'value',
        )!.set!;
        const times = [];
        for (let i = 0; i < 30; i++) {
          const [query, count] = (
            [
              ['song 999', 1],
              ['nova band12', 50],
              ['song', 1000],
            ] as const
          )[i % 3]!;
          const start = performance.now();
          setValue.call(input, query);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          await new Promise(requestAnimationFrame);
          await new Promise(requestAnimationFrame);
          if (
            document.querySelector('main .content-panel [role=status]')
              ?.textContent !==
            count + (count === 1 ? ' track' : ' tracks')
          )
            throw new Error('Wrong search result count');
          times.push(performance.now() - start);
        }
        return times;
      });
      console.log(
        'SEARCH_MS',
        JSON.stringify({
          profile: info.project.name,
          ...summary(timings),
          timings: timings.map(Math.round),
        }),
      );
    }
  }
  const moves = await page.evaluate(async () => {
    const times = [];
    for (let i = 0; i < 30; i++) {
      const down = document.querySelector<HTMLButtonElement>(
        'main ol li:first-child .queue-actions button:nth-child(2)',
      )!;
      const start = performance.now();
      down.click();
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      if (
        document
          .querySelector('main ol li .track-button')
          ?.getAttribute('aria-label') !==
        'Song ' + (1 - (i % 2))
      )
        throw new Error('Wrong queue order');
      times.push(performance.now() - start);
    }
    return times;
  });
  console.log(
    'CATALOG',
    JSON.stringify({
      profile: info.project.name,
      browser: browser.version(),
      home,
      views,
      moves: summary(moves),
    }),
  );
});
