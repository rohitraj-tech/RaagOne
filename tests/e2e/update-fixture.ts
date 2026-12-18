import { createServer } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const base = '/PulseLite/';
const dist = resolve('dist');
const types: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export async function updateFixture() {
  let updated = false;
  const server = createServer(async (request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    const name = path.slice(base.length) || 'index.html';
    const target = resolve(dist, name);
    if (!path.startsWith(base) || !target.startsWith(dist + sep)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const data = await readFile(target);
      let body: string | Buffer = data;
      if (updated && name === 'index.html') {
        body = data
          .toString()
          .replace(
            '</head>',
            '<meta name="fixture-build" content="updated"></head>',
          );
      }
      if (updated && name === 'sw.js') {
        // Revise the precache entry so Workbox installs a new HTML shell.
        body = data
          .toString()
          .replace(
            /(url:"index\.html",revision:")[a-f0-9]+/,
            '$1fixture-build-2',
          );
        if (body === data.toString())
          throw new Error('Worker did not include a versioned shell.');
      }
      response
        .writeHead(200, {
          'Content-Type': types[extname(name)] ?? 'application/octet-stream',
          'Cache-Control': 'no-store',
        })
        .end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}${base}`,
    publishUpdate: () => {
      updated = true;
    },
    async close() {
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
}
