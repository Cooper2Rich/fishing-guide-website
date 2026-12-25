import { escapeWorkspace as e } from './workspace-view.ts';
import { photoSlots } from './site-photos.ts';
import type { SavedPhoto, PhotoSlot } from './site-photos.ts';
import type { Testimonial } from './testimonials.ts';

export function sitePhotoList(rows: SavedPhoto[]): string {
  const groups = [...new Set(photoSlots.map(s => s.path))];
  return `<p>Replace each page’s photos independently. The logo and favicon are shared across the site. Testimonials and merchandise keep their existing editors.</p><p><a href="/guide/testimonials">Edit testimonials</a> · <a href="/guide/featured">Edit merchandise</a></p>${groups.map(path => `<section><h2>${e(path === '/' ? 'Home' : path)}</h2><div class="site-photo-grid">${photoSlots.filter(s => s.path === path).map(slot => {
    const saved = rows.find(r => r.title === `site-photo:${slot.key}` && r.visibility === 'published');
    return `<article><img src="${saved ? `/media/site-photos/${saved.id}/${saved.asset_id}` : e(slot.src)}" alt="${e(saved?.photo_alt ?? slot.alt)}" loading="lazy"><h3>${e(slot.label)}</h3><p>${saved ? 'Custom image' : 'Original image'}</p><a href="/guide/photos/${slot.key}">Change image</a></article>`;
  }).join('')}</div></section>`).join('')}`;
}
export const photoCropControls = `<fieldset data-crop-controls hidden><legend>Preview and crop</legend><label>Shape <select data-crop-shape><option value="original">Original proportions</option><option value="1.7777777778">Wide (16:9)</option><option value="1.3333333333">Photo (4:3)</option><option value="1">Square</option></select></label><label>Zoom <input data-crop-zoom type="range" min="1" max="3" step="0.01" value="1"></label><label>Horizontal position <input data-crop-x type="range" min="0" max="1" step="0.01" value="0.5"></label><label>Vertical position <input data-crop-y type="range" min="0" max="1" step="0.01" value="0.5"></label><canvas data-crop-preview aria-label="Cropped image preview"></canvas><p>The saved crop appears in the preview. Website layouts may crop further to fit their image area.</p></fieldset>
  <p role="status" data-photo-status></p>`;

export function sitePhotoEditor(slot: PhotoSlot, current: Testimonial | null, csrf: string, fields: Record<string,string> = {}, error = ''): string {
  const custom = current?.visibility === 'published';
  const staged = fields.staged ?? '';
  const src = staged ? `/guide/photos/${slot.key}/photo/${staged}` : custom ? `/media/site-photos/${current.id}/${current.asset_id}` : slot.src;
  return `<p><a href="/guide/photos">← All website images</a></p><h2>${e(slot.path)} · ${e(slot.label)}</h2>${error ? `<p role="alert">${e(error)} Select any new file again before saving.</p>` : ''}
  <form method="post" enctype="multipart/form-data" data-site-photo-editor>
  <input type="hidden" name="csrf" value="${e(csrf)}"><input type="hidden" name="version" value="${current?.version ?? 0}">
  <input type="hidden" name="operation" value="${e(fields.operation ?? crypto.randomUUID())}"><input type="hidden" name="staged" value="${e(staged)}">
  <img class="site-photo-current" src="${e(src)}" alt="${e(current?.photo_alt ?? slot.alt)}"><p>${custom ? 'Current custom image' : 'Original image'}. Saving changes makes them live on this site.</p>
  <label for="site-photo-file">Replacement image (JPEG or PNG, up to 8 MB and 20 megapixels)</label><input id="site-photo-file" name="photo" type="file" accept="image/jpeg,image/png">
  ${photoCropControls}<label for="site-photo-alt">Image description</label><input id="site-photo-alt" name="alt" maxlength="160" required value="${e(fields.alt ?? current?.photo_alt ?? slot.alt)}">
  <label for="site-photo-credit">Photo credit / permission source</label><input id="site-photo-credit" name="credit" maxlength="200" value="${e(fields.credit ?? current?.credit ?? '')}"><p>Use your own images or images you have permission to publish.</p>
  <label><input type="checkbox" name="permission" value="1" required> I have permission to publish this image.</label>
  <p><button class="button button-primary" name="action" value="save">Save image live</button></p></form>
  ${current ? `<form method="post" enctype="multipart/form-data"><input type="hidden" name="csrf" value="${e(csrf)}"><input type="hidden" name="version" value="${current.version}"><input type="hidden" name="operation" value="${crypto.randomUUID()}"><button class="button button-secondary" name="action" value="restore">Restore original image</button></form>` : ''}
  <script src="/assets/site-photos.js" defer></script>`;
}
