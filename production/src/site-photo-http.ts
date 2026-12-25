import type { RuntimeEnv } from './env.ts';
import type { AuthDependencies } from './staff-auth.ts';
import { CSRF_COOKIE, readStaffCookie, requireAdmin, staffSetup, StaffAuthError } from './staff-auth.ts';
import { atomicDatabaseForD1 } from './storage/repositories.ts';
import type { AssetRow } from './storage/records.ts';
import { inspectPhoto, photoForm } from './testimonial-images.ts';
import { recoverPhoto, reserveMediaRead, savePhotoContent, stagedAsset, stagePhoto, testimonial, testimonialId, uploadReceipt } from './testimonials.ts';
import { photoSlots, savedPhotos, sitePhotoId } from './site-photos.ts';
import { sitePhotoEditor, sitePhotoList } from './site-photo-view.ts';
import { escapeWorkspace as e, workspacePage } from './workspace-view.ts';
import { workspaceNavigation } from './workspace-store.ts';
import { cancelLateMedia, mediaDeadline } from './media-deadline.ts';

export async function sitePhotoRoute(request: Request, env: RuntimeEnv, deps: AuthDependencies = {}): Promise<Response | null> {
  const url = new URL(request.url); const path = url.pathname;
  if (path !== '/guide/photos' && !path.startsWith('/guide/photos/') && !path.startsWith('/media/site-photos/')) return null;
  const fail = (status: number, message = 'Image unavailable.') => new Response(message, { status });
  let renderError: ((body: string, status: number) => Promise<Response>) | undefined;
  try {
    const environment = env.APP_ENV;
    if (environment !== 'preview' && environment !== 'live') return fail(503);
    const privatePath = path.startsWith('/guide/');
    const actor = privatePath ? await requireAdmin(request, env, readStaffCookie(request, CSRF_COOKIE), deps) : null;
    const db = actor ? (await staffSetup(env, deps)).db : deps.db ?? (env.DB ? atomicDatabaseForD1(env.DB) : null);
    if (!db) return fail(503);
    const media = /^\/media\/site-photos\/([^/]+)\/([^/]+)$/.exec(path);
    const preview = /^\/guide\/photos\/([^/]+)\/photo\/([^/]+)$/.exec(path);
    if (media || preview) {
      if (!['GET','HEAD'].includes(request.method)) return fail(405);
      const match = (media ?? preview)!;
      const slot = preview ? photoSlots.find(s => s.key === match[1]) : null;
      if (preview && !slot) return fail(404);
      const id = slot ? await sitePhotoId(slot.key, environment) : testimonialId(match[1]!);
      const assetId = testimonialId(match[2]!);
      const readAsset = () => db.prepare(`SELECT a.* FROM assets a JOIN content c ON c.asset_id=a.id AND c.environment=a.environment WHERE c.id=? AND a.id=? AND c.kind='page' AND c.title LIKE 'site-photo:%' AND c.environment=? AND c.visibility='published' AND c.permission_to_publish=1`).bind(id,assetId,environment).first<AssetRow>();
      let asset = await readAsset();
      if (!asset && preview && actor) asset = await db.prepare("SELECT a.* FROM assets a JOIN testimonial_uploads u ON u.asset_id=a.id WHERE u.content_id=? AND a.id=? AND u.actor_id=? AND u.environment=? AND u.state IN ('stored','linked')").bind(id,assetId,actor.id,environment).first<AssetRow>();
      if (!asset || !env.MEDIA) return fail(404);
      const headers = { 'Content-Type': asset.mime_type, 'Content-Length': String(asset.bytes), 'X-Content-Type-Options': 'nosniff' };
      if (request.method === 'HEAD') return new Response(null, { headers });
      await reserveMediaRead(db, deps.now ?? Date.now());
      const object = await mediaDeadline(env.MEDIA.get(asset.object_key),10_000,cancelLateMedia);
      if (!object || object.size !== asset.bytes) { if(object) cancelLateMedia(object); return fail(404); }
      if (media && !await readAsset()) { cancelLateMedia(object); return fail(404); }
      return new Response(object.body, { headers });
    }
    if (!actor) return fail(404);
    const page = async (body: string, status = 200) => {
      const response = workspacePage('Website photos', body, actor, env, path, status, await workspaceNavigation(db, deps.now ?? Date.now()));
      // Styles and editor scripts are external to preserve the workspace CSP.
      return response.text().then(html => new Response(html.replace('</head>', '<link rel="stylesheet" href="/assets/site-photos.css"></head>'), { status, headers: response.headers }));
    };
    renderError = page;
    if (path === '/guide/photos') {
      if (!['GET','HEAD'].includes(request.method)) return page('<p>Use the visible photo editor forms.</p>',405);
      return page(sitePhotoList(await savedPhotos(db, environment)));
    }
    const match = /^\/guide\/photos\/([^/]+)(?:\/recover\/([^/]+))?$/.exec(path);
    const slot = photoSlots.find(s => s.key === match?.[1]);
    if (!slot) return page('<p>This image editor is unavailable. <a href="/guide/photos">All website images</a></p>',404);
    const id = await sitePhotoId(slot.key, environment);
    let current = await testimonial(db, id, environment, 'page');
    let fields: Record<string,string> = {}; let error = ''; let status = 200;
    if (request.method === 'POST') {
      try {
        const parsed = await photoForm(request); fields = parsed.fields;
        await requireAdmin(request, env, fields.csrf, deps);
        if (match?.[2]) {
          const receipt = await uploadReceipt(db, match[2]);
          if (!receipt || receipt.content_id !== id || receipt.actor_id !== actor.id || receipt.environment !== environment || parsed.file) throw new RangeError('Invalid upload recovery.');
          if (!env.MEDIA) throw new Error('Media unavailable.');
          const result = await recoverPhoto(db,env.MEDIA,actor.id,environment,match[2],fields.operation ?? '',deps.now ?? Date.now());
          const destination = `/guide/photos/${slot.key}${result === 'stored' ? `?upload=${e(match[2])}` : ''}`;
          return page(`<p role="status">${result === 'stored' ? 'Image recovered. Reopen the editor with the retained upload to save it.' : 'Upload outcome remains unknown. Its storage reservation is retained. Return to the editor to check it again.'}</p><a href="${destination}">Return to image editor</a>`);
        }
        if (Object.keys(fields).some(k => !['csrf','operation','version','staged','alt','credit','permission','action'].includes(k))) throw new RangeError('Use the visible image fields.');
        testimonialId(fields.operation ?? '');
        if (!/^\d{1,9}$/.test(fields.version ?? '') || !['save','restore'].includes(fields.action ?? '')) throw new RangeError('Reload the image editor.');
        if (Number(fields.version) !== (current?.version ?? 0)) throw new RangeError('Another administrator changed this image. Review the current image before saving again.');
        const restore = fields.action === 'restore';
        const alt = (fields.alt ?? '').trim(), credit = (fields.credit ?? '').trim();
        if (!restore && (!alt || alt.length > 160 || credit.length > 200 || fields.permission !== '1')) throw new RangeError('Add a description (up to 160 characters) and confirm permission. Credit may be up to 200 characters.');
        let asset = await stagedAsset(db,actor.id,id,environment,fields.operation!,fields.staged ?? '') ?? current?.asset_id ?? null;
        if (parsed.file) {
          if (restore || !env.MEDIA) throw new RangeError('Choose Save image live to upload a replacement.');
          asset = await stagePhoto(db,env.MEDIA,actor.id,id,environment,fields.operation!,await inspectPhoto(parsed.file),deps.now ?? Date.now(),10_000,'site-photos');
          fields.staged = asset;
        }
        if (!asset) throw new RangeError('Choose a replacement image first.');
        const result = await savePhotoContent(db,actor.id,id,environment,{ operation:fields.operation!,version:Number(fields.version),title:`site-photo:${slot.key}`,body:'',alt:restore ? slot.alt : alt,credit:restore ? '' : credit,visibility:restore ? 'unpublished' : 'published',permission:restore ? 0 : 1,demo:0 },asset,deps.now ?? Date.now(),'page');
        if (result !== 'saved') throw new RangeError('This image changed or the operation was already used. Reload and review before saving.');
        return new Response(null,{status:303,headers:{Location:`/guide/photos/${slot.key}?saved=1`}});
      } catch (failure) {
        if (failure instanceof StaffAuthError) throw failure;
        status = failure instanceof RangeError ? 400 : 503;
        error = failure instanceof RangeError ? failure.message : 'The save could not be verified. Review the current image and retained upload before trying again.';
        if (fields.operation) {
          const receipt = await uploadReceipt(db,fields.operation);
          if (receipt?.actor_id === actor.id && receipt.content_id === id && receipt.environment === environment && receipt.state !== 'reserved') fields.staged = receipt.asset_id;
        }
        current = await testimonial(db,id,environment,'page');
      }
    } else if (!['GET','HEAD'].includes(request.method) || match?.[2]) return fail(405);
    const upload = url.searchParams.get('upload');
    if (upload) {
      const receipt = await uploadReceipt(db,testimonialId(upload));
      if (!receipt || receipt.actor_id !== actor.id || receipt.content_id !== id || receipt.environment !== environment || receipt.state === 'reserved') throw new RangeError('Retained upload unavailable.');
      fields.operation = upload; fields.staged = receipt.asset_id;
    }
    const pending = (await db.prepare("SELECT operation,state FROM testimonial_uploads WHERE content_id=? AND actor_id=? AND environment=? AND state IN ('reserved','stored') ORDER BY created_at DESC LIMIT 10").bind(id,actor.id,environment).all<{operation:string;state:string}>()).results;
    const recovery = pending.map(u => u.state === 'stored' ? `<p><a href="/guide/photos/${slot.key}?upload=${u.operation}">Use retained replacement</a></p>` : `<form method="post" enctype="multipart/form-data" action="/guide/photos/${slot.key}/recover/${u.operation}"><p>Upload outcome unknown. Check the original upload before starting another.</p><input type="hidden" name="csrf" value="${e(actor.csrf)}"><input type="hidden" name="operation" value="${crypto.randomUUID()}"><button>Check retained upload</button></form>`).join('');
    return page((url.searchParams.has('saved') ? '<p role="status">Image saved. The website now uses this selection.</p>' : '') + sitePhotoEditor(slot,current,actor.csrf,fields,error) + recovery,status);
  } catch (failure) {
    const status = failure instanceof StaffAuthError ? failure.status : failure instanceof RangeError ? 400 : 503;
    return renderError && !(failure instanceof StaffAuthError)
      ? renderError('<p>The photo could not be loaded. <a href="/guide/photos">Return to Photos</a></p>',status) : fail(status);
  }
}
