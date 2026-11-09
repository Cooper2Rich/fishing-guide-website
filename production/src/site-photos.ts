import { publicPaths, renderPublicPage } from './public-pages.ts';
import { hashToken } from './staff-auth.ts';
import type { PreparedDatabase } from './storage/repositories.ts';
import type { ContentRow } from './storage/records.ts';

export const BRAND_SOURCE = '/assets/tyson-rich-outdoors-logo.png';
export type PhotoSlot = { key: string; path: string; label: string; src: string; alt: string };
const e = (s: string) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const decode = (s: string) => s.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');

/** Keys use page + original source + occurrence, so different pages can share
 * a bundled photo without sharing replacements. Branding is explicitly global. */
export function mapPhotoSlots(html: string, path: string, visit: (slot: PhotoSlot, tag: string) => string): string {
  const seen = new Map<string, number>();
  return html.replace(/<img\b[^>]*>/gi, tag => {
    const src = /\bsrc="([^"]*)"/i.exec(tag)?.[1];
    if (!src?.startsWith('/assets/')) return tag;
    const name = src.split('/').at(-1)!.replace(/\.[^.]+$/, '');
    const ordinal = (seen.get(name) ?? 0) + 1; seen.set(name, ordinal);
    const brand = src === BRAND_SOURCE;
    // The production merchandise route owns its product imagery and never serves
    // the static template's placeholder hero. Its dedicated editor stays canonical.
    if (path === '/merch' && !brand) return tag;
    const key = brand ? 'site-brand' : `${path === '/' ? 'home' : path.slice(1).replaceAll('/', '--')}--${name}--${ordinal}`;
    return visit({ key, path: brand ? 'Site-wide branding' : path, label: brand ? 'Logo and favicon' : `${name.replaceAll('-', ' ')} · image ${ordinal}`, src, alt: decode(/\balt="([^"]*)"/i.exec(tag)?.[1] ?? '') }, tag);
  });
}

export const photoSlots: PhotoSlot[] = [];
for (const path of publicPaths) {
  const html = renderPublicPage(path);
  if (html) mapPhotoSlots(html, path, (slot, tag) => { if (!photoSlots.some(s => s.key === slot.key)) photoSlots.push(slot); return tag; });
}
export async function sitePhotoId(key: string, environment: string): Promise<string> {
  const hex = await hashToken(`site-photo:${environment}:${key}`);
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20,32)}`;
}
export type SavedPhoto = ContentRow & { photo_alt: string };
export async function savedPhotos(db: PreparedDatabase, environment: string): Promise<SavedPhoto[]> {
  const rows = await db.prepare("SELECT * FROM content WHERE kind='page' AND environment=? AND title LIKE 'site-photo:%' LIMIT 200").bind(environment).all<ContentRow>();
  return rows.results.map(row => ({ ...row, photo_alt: (JSON.parse(row.settings_json) as { alt: string }).alt }));
}
export function applySitePhotos(html: string, path: string, rows: SavedPhoto[]): string {
  const published = new Map(rows.filter(r => r.visibility === 'published' && r.permission_to_publish === 1 && r.asset_id).map(r => [r.title.slice('site-photo:'.length), r]));
  const used = new Set<SavedPhoto>();
  let result = mapPhotoSlots(html, path, (slot, tag) => {
    const row = published.get(slot.key); if (!row) return tag;
    used.add(row);
    return tag.replace(/\bsrc="[^"]*"/i, `src="/media/site-photos/${row.id}/${row.asset_id}"`)
      .replace(/\balt="[^"]*"/i, () => `alt="${e(row.photo_alt)}"`).replace(/\s+(?:srcset|width|height)="[^"]*"/gi, '');
  });
  const brand = published.get('site-brand');
  if (brand) result = result.replace(/<link\b[^>]*rel="icon"[^>]*>/gi, `<link rel="icon" href="/media/site-photos/${brand.id}/${brand.asset_id}">`);
  // Original provenance remains available, but must not describe replacements.
  if (used.size) result = result.replace('Photo credits &amp; licenses</summary>', `Photo credits &amp; licenses</summary><p>Custom images on this page:</p><ul>${[...used].map(row => {
    const credit = (JSON.parse(row.settings_json) as {credit?:string}).credit;
    return `<li>${e(row.photo_alt)}${credit ? ` — ${e(credit)}` : ' — Business supplied; permission confirmed'}</li>`;
  }).join('')}</ul><p>The following credits and provenance describe the bundled original images:</p>`).replace('Full photograph provenance', 'Original photograph provenance');
  return result;
}
