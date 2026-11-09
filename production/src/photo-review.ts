import { renderPublicPage } from './public-pages.ts';

export const photoPages = [
  { number: 1, path: '/', title: 'Home' },
  { number: 2, path: '/lakes', title: 'Lakes' },
  { number: 3, path: '/lakes/lake-athens', title: 'Lake Athens' },
  { number: 4, path: '/lakes/purtis-creek', title: 'Purtis Creek' },
  { number: 5, path: '/lakes/cedar-creek', title: 'Cedar Creek' },
  { number: 6, path: '/lakes/other-texas', title: 'Other Texas Waters' },
  { number: 7, path: '/about', title: 'About' },
  { number: 8, path: '/about/bass-fishing', title: 'Bass Fishing' },
  { number: 9, path: '/about/seasonal-trips', title: 'Seasonal Trips' },
  { number: 10, path: '/about/guide-origin', title: 'Guide Origin' },
  { number: 11, path: '/testimonials', title: 'Client Testimonials' },
  { number: 12, path: '/book-a-trip', title: 'Book a Trip' },
  { number: 13, path: '/book-a-trip/half-day', title: 'Half-day Trip' },
  { number: 14, path: '/book-a-trip/full-day', title: 'Full-day Trip' },
  { number: 15, path: '/book-a-trip/electronics-setup', title: 'Electronics Set-up' },
  { number: 16, path: '/merch', title: 'Merchandise' },
  { number: 17, path: '/faq', title: 'FAQ' },
  { number: 18, path: '/booking-terms', title: 'Booking Terms' },
  { number: 19, path: '/privacy', title: 'Privacy' },
] as const;
export const photoReplacements: Record<string, { src: string; alt: string }> = {};
export interface ReviewPhoto { id: string; src: string; alt: string }
const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

export function photoLetter(index: number): string {
  if (!Number.isSafeInteger(index) || index < 0) throw new Error('Invalid photo index.');
  let ordinal = index + 1;
  let label = '';
  while (ordinal > 0) {
    ordinal -= 1;
    label = String.fromCharCode(65 + ordinal % 26) + label;
    ordinal = Math.floor(ordinal / 26);
  }
  return label;
}

export function identifyPhotos(html: string, pageNumber: number, replacements = photoReplacements): { html: string; photos: ReviewPhoto[] } {
  const photos: ReviewPhoto[] = [];
  const marked = html.replace(/<img\b[^>]*>/gi, original => {
    const source = /\bsrc="([^"]*)"/i.exec(original)?.[1];
    if (!source || source === '/assets/tyson-rich-outdoors-logo.png') return original;
    const id = `${pageNumber}${photoLetter(photos.length)}`;
    const replacement = replacements[id];
    const src = replacement?.src ?? source;
    const alt = replacement?.alt ?? /\balt="([^"]*)"/i.exec(original)?.[1] ?? '';
    photos.push({ id, src, alt });
    let image = original;
    if (replacement) {
      image = image.replace(/\bsrc="[^"]*"/i, () => `src="${escape(src)}"`).replace(/\s+srcset="[^"]*"/gi, '');
      image = /\balt="[^"]*"/i.test(image) ? image.replace(/\balt="[^"]*"/i, () => `alt="${escape(alt)}"`) : image.replace('<img', `<img alt="${escape(alt)}"`);
    }
    return image.replace(/\s*\/?>$/, ` data-photo-id="${id}" id="photo-${id}">`);
  });
  return { html: marked, photos };
}

const styles = `<style>
.photo-review-bar{position:sticky;top:0;z-index:10000;background:#142b24;color:#fff;padding:12px 20px;font:15px/1.5 system-ui;box-shadow:0 2px 10px #0004}
.photo-review-bar a{color:#fff;text-decoration:underline}.photo-review-bar summary{cursor:pointer}.photo-review-pages{display:flex;gap:8px;flex-wrap:wrap;padding-top:12px}.photo-review-pages a{padding:5px 9px;border:1px solid #ffffff60;border-radius:5px}.photo-review-pages [aria-current]{background:#fff;color:#142b24}
.photo-review-label{position:absolute;z-index:9999;background:#fff000;color:#111;border:2px solid #111;border-radius:6px;padding:5px 10px;font:800 18px/1.2 system-ui;box-shadow:0 2px 10px #0006;pointer-events:none}
.photo-index-image{position:relative;display:block;line-height:0}.photo-index-image .photo-review-label{top:10px;left:10px;z-index:1}.photo-index-image:focus-visible{outline:3px solid #142b24;outline-offset:3px}
.photo-index{max-width:1180px;margin:30px auto;padding:0 20px;font:16px/1.5 system-ui}.photo-index section{margin:35px 0;scroll-margin-top:100px}.photo-index-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:20px}.photo-index figure{margin:0;border:1px solid #ccc;border-radius:8px;overflow:hidden}.photo-index img{width:100%;height:190px;object-fit:cover}.photo-index figcaption{padding:12px;overflow-wrap:anywhere}.photo-index code{font-size:13px}
</style>`;

function toolbar(page?: typeof photoPages[number]): string {
  return `<aside class="photo-review-bar" aria-label="Photo review"><strong>PHOTO REWORK · ${page ? `Page ${page.number}: ${page.title}` : 'Photo index'}</strong> · <a href="/photo-map">All photos &amp; page numbers</a> · <a href="/photo-sheet.png" download>Download PNG guide</a> · <a href="/photo-sheet.jpg" download>Download JPEG guide</a><details><summary>Jump to a numbered page</summary><nav class="photo-review-pages" aria-label="Numbered pages">${photoPages.map(entry => `<a href="${entry.path}"${entry === page ? ' aria-current="page"' : ''}>${entry.number}. ${entry.title}</a>`).join('')}</nav></details></aside>`;
}

const labels = `<script>
const photos = [...document.querySelectorAll('[data-photo-id]')];
const badges = photos.map(photo => {
  const badge = document.createElement('span');
  badge.className = 'photo-review-label';
  badge.textContent = photo.dataset.photoId;
  badge.setAttribute('aria-hidden', 'true');
  document.body.append(badge);
  return badge;
});
function positionLabels() {
  photos.forEach((photo, index) => {
    const bounds = photo.getBoundingClientRect();
    const badge = badges[index];
    badge.hidden = !bounds.width || !bounds.height;
    badge.style.left = (bounds.left + window.scrollX + 8) + 'px';
    badge.style.top = (bounds.top + window.scrollY + 8) + 'px';
  });
}
new ResizeObserver(positionLabels).observe(document.body);
window.addEventListener('resize', positionLabels);
window.addEventListener('load', positionLabels);
document.addEventListener('load', positionLabels, true);
document.querySelector('.photo-review-bar details').addEventListener('toggle', positionLabels);
positionLabels();
</script>`;

export function renderPhotoReview(path: string): string | undefined {
  if (path === '/photo-map') {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Photo Rework · Photo Index</title>${styles}</head><body>${toolbar()}<main class="photo-index"><h1>Choose photos by their ID.</h1><p>The number identifies the page. Letters identify photos in page order: A, B, C … Z, AA. Send replacements with IDs such as <strong>1A</strong>. Each placement has its own ID, even when it uses the same file. Brand logos are excluded.</p><p>This local-only review does not submit bookings, change live photos or connect to business records. Pages without photos are listed too.</p>${photoPages.map(page => {
      const rendered = renderPublicPage(page.path, false, null, undefined, undefined, true);
      if (!rendered) throw new Error(`Missing photo review page: ${page.path}`);
      const { photos } = identifyPhotos(rendered, page.number);
      return `<section id="page-${page.number}"><h2><a href="${page.path}">${page.number}. ${page.title}</a></h2>${photos.length ? `<div class="photo-index-grid">${photos.map(photo => `<figure><a class="photo-index-image" href="${page.path}#photo-${photo.id}" aria-label="View photo ${photo.id} on ${escape(page.title)}"><img src="${escape(photo.src)}" alt="${escape(photo.alt)}" loading="lazy"><span class="photo-review-label" aria-hidden="true">${photo.id}</span></a><figcaption><strong>${photo.id}</strong><br>${escape(photo.alt)}<br><code>${escape(photo.src)}</code></figcaption></figure>`).join('')}</div>` : '<p>No photos on this page.</p>'}</section>`;
    }).join('')}</main></body></html>`;
  }
  const page = photoPages.find(entry => entry.path === path);
  if (!page) return undefined;
  const rendered = renderPublicPage(path, false, null, undefined, undefined, true);
  if (!rendered) return undefined;
  const { html } = identifyPhotos(rendered, page.number);
  return html.replace('</head>', `${styles}</head>`).replace(/<body\b[^>]*>/, original => original + toolbar(page)).replace('</body>', `${labels}</body>`);
}
