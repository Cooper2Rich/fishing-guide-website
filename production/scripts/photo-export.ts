import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { photoPages, identifyPhotos } from '../src/photo-review.ts';
import { renderPublicPage } from '../src/public-pages.ts';

const photos = photoPages.flatMap(page => {
  const html = renderPublicPage(page.path, false, null, undefined, undefined, true);
  if (!html) throw new Error(`Missing page: ${page.path}`);
  const slots = identifyPhotos(html, page.number).photos;
  return slots.map((photo, index) => ({ ...photo, page: page.title, path: page.path, position: `${index + 1} of ${slots.length}` }));
});
const payload = {
  photos,
  emptyPages: photoPages.filter(page => !photos.some(photo => photo.path === page.path)).map(page => `${page.number}. ${page.title}`).join(' / '),
  credits: JSON.parse(readFileSync(new URL('../public/photo-sources.json', import.meta.url), 'utf8')),
};
const renderer = readFileSync(new URL('./photo-contact-sheet.ps1', import.meta.url), 'utf8');
const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', renderer], {
  cwd: fileURLToPath(new URL('.', import.meta.url)),
  input: JSON.stringify(payload), encoding: 'utf8', stdio: ['pipe', 'inherit', 'inherit'],
});
if (result.error) throw result.error;
if (result.status !== 0) throw new Error(`Photo export failed: ${result.status}`);
