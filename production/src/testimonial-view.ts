import type { Testimonial } from './testimonials.ts';
import { escapeWorkspace as e, workspaceTabs } from './workspace-view.ts';
import { lakePhoto, layout } from './public-pages.ts';

export function photoUrl(id: string, asset: string, preview = false) { return `${preview ? '/guide/testimonials' : '/media/testimonials'}/${encodeURIComponent(id)}/photo/${encodeURIComponent(asset)}`; }
const editUrl = (id: string) => '/guide/testimonials/' + encodeURIComponent(id);
export function testimonialAction(row: Testimonial, csrf: string, action: 'publish' | 'unpublish' | 'remove'): string {
  const name = action === 'publish' ? 'Publish' : action === 'unpublish' ? 'Unpublish' : 'Remove story';
  return `<form method="post" enctype="multipart/form-data" action="${editUrl(row.id)}/${action}"><input type="hidden" name="csrf" value="${e(csrf)}"><input type="hidden" name="version" value="${row.version}"><input type="hidden" name="operation" value="${crypto.randomUUID()}">
    ${action === 'remove' ? '<label><input type="checkbox" name="confirm" value="remove" required> I want to remove this story from the workspace and website.</label>' : ''}
    <button class="button button-secondary">${name}</button></form>`;
}
export function testimonialRemoveReview(row: Testimonial, csrf: string): string {
  return `<h2>Remove ${e(row.title)}</h2><p>Unpublish the story to keep it in your list for later. Removing it takes it out of the list and gallery. Its photo and revision history are retained.</p>
    ${row.visibility === 'published' ? testimonialAction(row, csrf, 'unpublish') : ''}${testimonialAction(row, csrf, 'remove')}<p><a href="/guide/testimonials">Cancel and return to testimonials</a></p>`;
}
export function testimonialEditor(id: string, current: Testimonial | null, csrf: string, fields: Record<string,string> = {}, error = '', environment = 'preview') {
  const value = (key: string, fallback: string) => e(fields[key] ?? fallback);
  const staged = fields.staged || ''; const asset = staged || current?.asset_id;
  const visibility = fields.visibility ?? current?.visibility ?? 'draft';
  return `<p><a href="/guide/testimonials">All testimonials</a> · <a href="/testimonials">Public gallery</a></p>
    <p>One business-supplied photograph with its story. Save a private draft to preview the photo. JPEG or PNG only, up to 8 MB / 20 megapixels. Animated PNGs are not supported.</p>
    ${error ? `<section class="workspace-error" role="alert"><h2>Save needs review</h2><p>${e(error)}</p><p>Your entered text and saved photo are retained. Browsers cannot refill a file picker. A verified replacement below is retained for retry; otherwise select the photo again.</p></section>` : ''}
    ${current ? `<details${error ? ' open' : ''}><summary>Current saved story · version ${current.version}</summary><h2>${e(current.title)}</h2><p>${e(current.body)}</p><p>Status: ${e(current.visibility)}. Permission: ${current.permission_to_publish ? 'confirmed' : 'not confirmed'}. Photo description: ${e(current.photo_alt)}. Credit: ${e(current.credit)}.</p></details>` : '<p>This story has not been saved yet.</p>'}
    ${asset ? `<figure class="testimonial-preview"><img src="${photoUrl(id,asset,true)}" alt="${value('alt',current?.photo_alt ?? 'Private replacement photograph preview')}"><figcaption>${staged ? 'Verified replacement · retained for this edit' : 'Current saved photo'}</figcaption></figure>` : ''}
    <form method="post" enctype="multipart/form-data" action="/guide/testimonials/${e(id)}" novalidate>
    <input type="hidden" name="csrf" value="${e(csrf)}"><input type="hidden" name="operation" value="${value('operation',crypto.randomUUID())}"><input type="hidden" name="version" value="${value('version',String(current?.version ?? 0))}"><input type="hidden" name="staged" value="${e(staged)}">
    ${error && current ? `<div class="field"><label><input type="checkbox" name="review" value="${current.version}"> I reviewed current version ${current.version} above; apply my preserved draft to it.</label></div>` : ''}
    <div class="field"><label for="story-title">Title (required, up to 80 characters)</label><input id="story-title" name="title" maxlength="80" required value="${value('title',current?.title ?? '')}"></div>
    <div class="field"><label for="story-body">Story transcript (required, up to 500 characters)</label><textarea id="story-body" name="body" maxlength="500" rows="6" required>${value('body',current?.body ?? '')}</textarea></div>
    <div class="field"><label for="story-photo">${asset ? 'Replace photo (optional; leave empty to retain photo shown above)' : 'One photo (required)'}</label><input id="story-photo" type="file" name="photo" accept="image/jpeg,image/png"${asset ? '' : ' required'}></div>
    <div class="field"><label for="story-alt">Photo description (required, up to 160 characters; describe the image)</label><input id="story-alt" name="alt" maxlength="160" required value="${value('alt',current?.photo_alt ?? '')}"></div>
    <div class="field"><label for="story-credit">Photographer / credit and permission source (required, up to 200 characters)</label><input id="story-credit" name="credit" maxlength="200" required value="${value('credit',current?.credit ?? '')}"></div>
    <div class="field"><label for="story-state">Story visibility</label><select id="story-state" name="visibility">${['draft','published','unpublished'].map(v => `<option value="${v}"${visibility === v ? ' selected' : ''}>${v === 'draft' ? 'Private draft' : v === 'published' ? 'Published' : 'Unpublished (private)'}</option>`).join('')}</select></div>
    <div class="field"><label><input name="permission" type="checkbox" value="1"${(fields.permission ?? (Object.keys(fields).length ? '' : current?.permission_to_publish ? '1' : '')) === '1' ? ' checked' : ''}> The business has permission to publish both this photo and this story (required to publish).</label></div>
    ${environment === 'preview' ? `<div class="field"><label><input name="demo" type="checkbox" value="1"${(fields.demo ?? (Object.keys(fields).length ? '' : current?.is_demo ? '1' : '')) === '1' ? ' checked' : ''}> Demo placeholder (preview only; excluded from the public collection)</label></div>` : ''}
    <button class="button button-primary">Save story</button></form>
    ${current && !current.removed ? `<div class="workspace-actions">${testimonialAction(current,csrf,current.visibility === 'published' ? 'unpublish' : 'publish')} <a href="${editUrl(id)}/remove">Remove</a></div>` : ''}`;
}
export function testimonialList(rows: Testimonial[], recovery: { operation:string; state:string; bytes:number; content_id:string; actor_id:string }[], csrf: string, actorId: string, tab: 'published' | 'unpublished') {
  return `<div class="workspace-actions"><a class="button button-primary" href="/guide/testimonials/${crypto.randomUUID()}">Add story</a></div>
    ${workspaceTabs('Testimonial lists', [{ href: '/guide/testimonials?tab=published', name: 'Published', current: tab === 'published' }, { href: '/guide/testimonials?tab=unpublished', name: 'Not published', current: tab === 'unpublished' }])}
    ${rows.length ? `<ul class="workspace-testimonials">${rows.map(row => `<li>${row.asset_id ? `<img src="${photoUrl(row.id,row.asset_id,true)}" alt="${e(row.photo_alt)}" width="96" height="72" loading="lazy">` : ''}
      <div><strong>${e(row.title)}</strong><p>${e(row.visibility)}${row.is_demo ? ' · Preview placeholder' : ''}</p>
      <a href="${editUrl(row.id)}">Edit</a> · <a href="${editUrl(row.id)}/remove">Remove</a>${testimonialAction(row,csrf,tab === 'published' ? 'unpublish' : 'publish')}</div></li>`).join('')}</ul>` : '<p>No stories in this list.</p>'}
    ${rows.length === 50 ? `<p><a href="?tab=${tab}&amp;before=${rows.at(-1)!.created_at}&amp;id=${e(rows.at(-1)!.id)}">Earlier stories</a></p>` : ''}
    ${recovery.length ? `<section>    <h2>Upload recovery</h2><p>Unknown upload outcomes keep their photo key, storage and operation capacity reserved. Stored replacements are retained, including unused and historical photos. No automatic deletion or retry sends another object write. Tyson must review the journal and reconcile local/provider storage before releasing capacity or starting another upload.</p>
    <ul>${recovery.map(r => `<li>Operation ${e(r.operation)} · ${e(r.state)} · ${r.bytes} bytes retained / reserved${r.state === 'reserved' ? `<form method="post" enctype="multipart/form-data" action="/guide/testimonials/recover/${e(r.operation)}"><input type="hidden" name="csrf" value="${e(csrf)}"><input type="hidden" name="operation" value="${crypto.randomUUID()}"><button class="button button-secondary">Check original upload</button></form>` : r.actor_id===actorId ? ` · <a href="/guide/testimonials/${e(r.content_id)}?upload=${e(r.operation)}">Continue with retained photo</a>` : ' · Original editor can continue with this retained photo.'}</li>`).join('')}</ul><p>Showing up to 25 oldest unlinked uploads.</p></section>` : ''}`;
}
export function testimonialGallery(rows: Testimonial[]) {
  const controls = rows.length > 1 ? `<div class="sample-controls" hidden><p class="sample-count" aria-live="off">1 / ${rows.length}</p><button class="button button-secondary" type="button" data-prev aria-label="Previous story">Previous</button><button class="button button-secondary" type="button" data-next aria-label="Next story">Next</button><button class="button button-secondary" type="button" data-pause aria-pressed="false">Pause</button><span class="gallery-announcement sr-only" role="status" aria-live="polite"></span></div>` : '';
  const body = `<section class="page-heading page-split container"><div class="hero-copy"><p class="eyebrow">STORIES FROM THE WATER</p><h1>Client Testimonials</h1><p class="page-description">Good company. A few good casts.</p></div>${lakePhoto('lake-athens')}</section><section class="container public-bottom"><div class="sample-gallery" aria-label="Client stories and photographs"><div class="sample-track" tabindex="0" aria-label="Stories; scroll horizontally or use arrow keys">${rows.map(r => `<figure><img src="${photoUrl(r.id,r.asset_id!)}" alt="${e(r.photo_alt)}" width="800" height="600" loading="lazy"><figcaption>${r.is_demo ? '<span class="pill">DEMO PLACEHOLDER · NOT A CLIENT REVIEW</span>' : ''}<h2>${e(r.title)}</h2><p>${e(r.body)}</p><p class="photo-credit">${e(r.credit)}</p></figcaption></figure>`).join('')}</div>${controls}</div>${rows.length === 50 ? `<p><a href="?before=${rows.at(-1)!.created_at}&amp;id=${e(rows.at(-1)!.id)}">Earlier stories</a></p>` : ''}</section>`;
  return layout('/testimonials','Client Testimonials',body).replace('</head>','<script src="/assets/gallery.js" defer></script></head>');
}
