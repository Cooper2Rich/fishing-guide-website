import assert from 'node:assert/strict';
import { test } from 'node:test';
import { identifyPhotos, photoLetter, photoPages, renderPhotoReview } from '../src/photo-review.ts';
import { publicPaths, renderPublicPage } from '../src/public-pages.ts';

test('numbered registry covers every public page with unique numbers', () => {
  assert.deepEqual(photoPages.map(page => page.path), publicPaths);
  assert.equal(new Set(photoPages.map(page => page.number)).size, photoPages.length);
  for (const page of photoPages) {
    const html = renderPhotoReview(page.path)!;
    assert.ok(html.includes(`Page ${page.number}: ${page.title}`));
    const original = renderPublicPage(page.path, false, null, undefined, undefined, true)!;
    for (const photo of identifyPhotos(original, page.number).photos) assert.ok(html.includes(`id="photo-${photo.id}"`));
  }
});

test('photo letters continue past Z and reject invalid indices', () => {
  assert.deepEqual([0, 4, 25, 26, 27, 51, 52].map(photoLetter), ['A', 'E', 'Z', 'AA', 'AB', 'AZ', 'BA']);
  for (const index of [-1, 0.5, Infinity]) assert.throws(() => photoLetter(index));
});

test('repeated files receive independent IDs and logos are excluded', () => {
  const html = '<img src="/assets/tyson-rich-outdoors-logo.png"><img src="/assets/lake-athens.jpg" alt="Lake"><img src="/assets/lake-athens.jpg" alt="Lake again">';
  const result = identifyPhotos(html, 5, { '5B': { src: '/assets/new.jpg', alt: 'New "catch"' } });
  assert.deepEqual(result.photos.map(photo => photo.id), ['5A', '5B']);
  assert.equal(result.photos[0]?.src, '/assets/lake-athens.jpg');
  assert.equal(result.photos[1]?.src, '/assets/new.jpg');
  assert.ok(result.html.includes('alt="New &quot;catch&quot;"'));
  assert.ok(result.html.includes('src="/assets/tyson-rich-outdoors-logo.png">'));
});

test('index includes thumbnails, empty pages and links; live pages stay unchanged', () => {
  const html = renderPhotoReview('/photo-map')!;
  assert.ok(html.includes('1A'));
  assert.ok(html.includes('No photos on this page.'));
  assert.ok(html.includes('href="/photo-sheet.png" download'));
  assert.ok(html.includes('href="/photo-sheet.jpg" download'));
  assert.ok(html.includes('href="/#photo-1A"'));
  assert.equal(renderPhotoReview('/guide'), undefined);
  assert.equal(renderPhotoReview('/not-a-page'), undefined);
  assert.ok(!renderPublicPage('/')!.includes('photo-review-bar'));
});

test('every photo index card displays its ID over the current image', () => {
  const html = renderPhotoReview('/photo-map')!;
  const photos = photoPages.flatMap(page => identifyPhotos(renderPublicPage(page.path)!, page.number).photos.map(photo => ({ ...photo, path: page.path })));
  for (const photo of photos) {
    assert.ok(html.includes(`<span class="photo-review-label" aria-hidden="true">${photo.id}</span></a>`), photo.id);
    assert.ok(html.includes(`class="photo-index-image" href="${photo.path}#photo-${photo.id}"`), photo.id);
  }
  assert.equal((html.match(/class="photo-index-image"/g) ?? []).length, photos.length);
});
