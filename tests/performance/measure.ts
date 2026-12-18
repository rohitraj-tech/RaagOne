import { expect, type Page } from '@playwright/test';
import { wav } from '../e2e/audio-fixture';

export function summary(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  const percentile = (p: number) =>
    Number(sorted[Math.ceil(p * sorted.length) - 1]!.toFixed(2));
  return {
    n: samples.length,
    median: percentile(0.5),
    p95: percentile(0.95),
    max: percentile(1),
  };
}

export async function heapSampler(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    return {
      heapMiB: +(usedSize / 1048576).toFixed(2),
      elements: await page.evaluate(
        () => document.getElementsByTagName('*').length,
      ),
    };
  };
}

// Populate the real schema directly so import hashing isn't included in UI timing.
export async function seedCatalog(page: Page, count: number) {
  await page.goto('./');
  await expect(page.locator('.player')).toBeVisible();
  await page.evaluate(
    async ({ count, tone }) => {
      const bytes = Uint8Array.from(atob(tone), (char) => char.charCodeAt(0));
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('pulselite-playback');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction(['tracks', 'files'], 'readwrite');
          tx.onabort = () => reject(tx.error);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          for (let i = 0; i < count; i++) {
            const id = 'local-' + i;
            new DataView(bytes.buffer).setUint16(44, i, true);
            tx.objectStore('files').put(
              new Blob([bytes], { type: 'audio/wav' }),
              id,
            );
            tx.objectStore('tracks').put({
              id,
              title: 'Song ' + i,
              artist: 'Nóva band' + (i % 20),
              album: 'Set ' + (i % 10),
              addedAt: i,
              fileName: 'tone-' + i + '.wav',
            });
          }
        };
      });
    },
    { count, tone: wav(8000, 8, 2).toString('base64') },
  );
  await page.reload();
  await expect(page.locator('.player-track h2')).toHaveText('Song 0');
}
