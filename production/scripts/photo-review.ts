import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { renderPhotoReview } from '../src/photo-review.ts';

const assetRoot = new URL('../public/', import.meta.url);
const mimeTypes: Record<string, string> = { css: 'text/css', js: 'text/javascript', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml', woff2: 'font/woff2', json: 'application/json', txt: 'text/plain' };
const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (!['GET', 'HEAD'].includes(request.method ?? '')) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end('Local photo review is read-only.');
    return;
  }
  try {
    const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    if (['/photo-sheet.png', '/photo-sheet.jpg'].includes(path)) {
      const extension = path.endsWith('.png') ? 'png' : 'jpg';
      const bytes = await readFile(new URL(`../dist/photo-review/tyson-photo-guide.${extension}`, import.meta.url));
      response.writeHead(200, { 'Content-Type': mimeTypes[extension]!, 'Content-Disposition': `attachment; filename="tyson-photo-guide.${extension}"` }).end(request.method === 'HEAD' ? undefined : bytes);
      return;
    }
    const html = renderPhotoReview(path);
    if (html) {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(request.method === 'HEAD' ? undefined : html);
      return;
    }
    if (!/^\/assets\/[a-zA-Z0-9_.-]+$/.test(path) && !['/photo-sources.json', '/robots.txt'].includes(path)) {
      response.writeHead(404).end('Not found.');
      return;
    }
    const bytes = await readFile(fileURLToPath(new URL(path.slice(1), assetRoot)));
    response.writeHead(200, { 'Content-Type': mimeTypes[path.split('.').at(-1) ?? ''] ?? 'application/octet-stream' }).end(request.method === 'HEAD' ? undefined : bytes);
  } catch {
    response.writeHead(404).end('Not found.');
  }
});
server.listen(8790, '127.0.0.1', () => {
  console.log('Photo rework: http://127.0.0.1:8790');
  console.log('Photo index: http://127.0.0.1:8790/photo-map');
});
