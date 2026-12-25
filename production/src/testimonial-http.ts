import type { RuntimeEnv } from './env.ts';
import type { AuthDependencies } from './staff-auth.ts';
import { CSRF_COOKIE, readStaffCookie, requireAdmin, staffSetup, StaffAuthError } from './staff-auth.ts';
import { atomicDatabaseForD1 } from './storage/repositories.ts';
import { inspectPhoto, photoForm } from './testimonial-images.ts';
import { mediaAsset, recoverPhoto, reserveMediaRead, saveTestimonial, stagedAsset, stagePhoto, testimonial, testimonialEdit, testimonialId, testimonials, uploadReceipt } from './testimonials.ts';
import type { AssetRow } from './storage/records.ts';
import type { Testimonial } from './testimonials.ts';
import { testimonialEditor, testimonialList, testimonialRemoveReview } from './testimonial-view.ts';
import { workspacePage } from './workspace-view.ts';
import { workspaceNavigation } from './workspace-store.ts';
import { cancelLateMedia,mediaDeadline } from './media-deadline.ts';

export async function testimonialRoute(request: Request, env: RuntimeEnv, deps: AuthDependencies = {}): Promise<Response | null> {
  const url = new URL(request.url); const path = url.pathname;
  if (path !== '/guide/testimonials' && !path.startsWith('/guide/testimonials/') && !path.startsWith('/media/testimonials/')) return null;
  const unavailable = (status: number, message = 'Photo or story unavailable.') => new Response(`<h1>${message}</h1><p><a href="/guide/login">Sign in</a> · <a href="tel:+19032863878">Call Tyson at (903) 286-3878</a></p>`,{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store'}});
  let renderError: ((body: string, status: number) => Promise<Response>) | undefined;
  try {
    const environment = env.APP_ENV; if (environment !== 'preview' && environment !== 'live') return unavailable(503);
    const privatePath = path.startsWith('/guide/');
    if (!privatePath && env.TESTIMONIALS_ENABLED === 'false') return unavailable(404);
    // Authenticate the cookie and Origin before reading a potentially large body.
    // The form's independent CSRF field is checked after bounded parsing.
    const actor = privatePath ? await requireAdmin(request,env,readStaffCookie(request,CSRF_COOKIE),deps) : null;
    const db = privatePath ? (await staffSetup(env,deps)).db : deps.db ?? (env.DB ? atomicDatabaseForD1(env.DB) : null);
    if (!db) return unavailable(503);
    const media = /^\/(guide|media)\/testimonials\/([^/]+)\/photo\/([^/]+)$/.exec(path);
    if (media) {
      if (!['GET','HEAD'].includes(request.method)) return unavailable(405);
      const id = testimonialId(media[2]!); const assetId = testimonialId(media[3]!);
      let asset = await mediaAsset(db,id,assetId,environment,Boolean(actor));
      if (!asset && actor) asset = await db.prepare(`SELECT a.* FROM assets a JOIN testimonial_revisions r ON r.asset_id=a.id JOIN content c ON c.id=r.content_id WHERE c.id=? AND a.id=? AND c.environment=? AND a.environment=c.environment LIMIT 1`).bind(id,assetId,environment).first<AssetRow>();
      if (!asset && actor) asset = await db.prepare(`SELECT a.* FROM assets a JOIN testimonial_uploads u ON u.asset_id=a.id WHERE u.content_id=? AND u.asset_id=? AND u.actor_id=? AND u.environment=? AND u.state IN ('stored','linked')`).bind(id,assetId,actor.id,environment).first<AssetRow>();
      if (!asset || !env.MEDIA) return unavailable(404);
      const headers = { 'Content-Type':asset.mime_type,'Content-Length':String(asset.bytes),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Disposition':`inline; filename="photo.${asset.mime_type === 'image/png' ? 'png' : 'jpg'}"`,'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'Accept-Ranges':'none' };
      // HEAD uses stored metadata; Range is deliberately ignored, full 200 only.
      if (request.method === 'HEAD') return new Response(null,{headers});
      await reserveMediaRead(db,deps.now ?? Date.now());
      const object = await mediaDeadline(env.MEDIA.get(asset.object_key),10_000,cancelLateMedia);
      if (!object || object.size !== asset.bytes) return unavailable(404);
      // Re-check after the external await: an in-flight read cannot resurrect a
      // URL replaced/unpublished while R2 was responding. Still one R2 GET.
      if(!actor&&!await mediaAsset(db,id,assetId,environment,false)){cancelLateMedia(object);return unavailable(404);}
      return new Response(object.body,{headers});
    }
    if (!actor) return unavailable(404);
    const page = async (body: string,status = 200) => workspacePage('Testimonials',body,actor,env,path,status,await workspaceNavigation(db,deps.now ?? Date.now()));
    renderError = page;
    const recoveryAction = /^\/guide\/testimonials\/recover\/([^/]+)$/.exec(path);
    if (recoveryAction) {
      if(request.method!=='POST'||!env.MEDIA)return unavailable(405);
      const {fields,file}=await photoForm(request);await requireAdmin(request,env,fields.csrf,deps);
      if(file||Object.keys(fields).some(k=>!['csrf','operation'].includes(k)))throw new RangeError('Use the upload recovery form.');
      const result=await recoverPhoto(db,env.MEDIA,actor.id,environment,recoveryAction[1]!,fields.operation ?? '',deps.now ?? Date.now());
      return page(`<p role="status">${result==='stored'?'Original photo verified and retained. No new object was uploaded. Reopen the original story edit with its preserved upload operation to use this replacement.':'Original photo could not be verified. Storage and operation reservations are retained. Review again later; no new object was uploaded.'}</p><p><a href="/guide/testimonials">Return to Testimonials and upload recovery</a></p>`);
    }
    if (path === '/guide/testimonials') {
      if (!['GET','HEAD'].includes(request.method)) return unavailable(405);
      const before = url.searchParams.get('before'); if (before && !/^\d{1,16}$/.test(before)) throw new RangeError('Invalid page.');
      const cursorId = url.searchParams.get('id'); if (cursorId) testimonialId(cursorId);
      const tab = url.searchParams.get('tab') === 'unpublished' ? 'unpublished' : 'published';
      const rows = await testimonials(db,environment,false,before ? Number(before) : undefined,cursorId ?? undefined,tab);
      const recovery = (await db.prepare("SELECT operation,state,bytes,content_id,actor_id FROM testimonial_uploads WHERE state IN ('reserved','stored') AND environment=? AND object_key LIKE 'testimonials/%' ORDER BY created_at,operation LIMIT 25").bind(environment).all<{operation:string;state:string;bytes:number;content_id:string;actor_id:string}>()).results;
      return page(testimonialList(rows,recovery,actor.csrf,actor.id,tab));
    }
    const action = /^\/guide\/testimonials\/([^/]+)\/(publish|unpublish|remove)$/.exec(path);
    if (action) {
      const id = testimonialId(action[1]!);
      const row = await testimonial(db,id,environment);
      const intent = action[2];
      if (!row) return page('<p>This story could not be found.</p>',404);
      if (request.method === 'GET' || request.method === 'HEAD') {
        if (row.removed) return page('<p>This story was removed.</p>',404);
        return intent === 'remove' ? page(testimonialRemoveReview(row,actor.csrf)) : page('<p>Use the publication buttons in the list or editor.</p>',405);
      }
      if (request.method !== 'POST') return page('<p>Use the story action form.</p>',405);
      const { fields, file } = await photoForm(request);
      await requireAdmin(request,env,fields.csrf,deps);
      if (file || Object.keys(fields).some(key => !['operation','version','csrf','confirm'].includes(key)) ||
          !/^\d{1,9}$/.test(fields.version ?? '')) return page('<p>Reload and use the story action form.</p>',400);
      if (intent === 'remove' && fields.confirm !== 'remove') return page(testimonialRemoveReview(row,actor.csrf),400);
      testimonialId(fields.operation ?? '');
      const edit: Parameters<typeof saveTestimonial>[4] = {
        operation: fields.operation!, version: Number(fields.version), title: row.title, body: row.body,
        alt: row.photo_alt, credit: row.credit, permission: row.permission_to_publish, demo: row.is_demo,
        visibility: intent === 'publish' ? 'published' : 'unpublished',
        ...(intent === 'remove' ? { removed: true as const } : {}),
      };
      if (row.removed && intent !== 'remove') return page('<p>This story was removed.</p>',404);
      if (intent === 'publish' && (!row.asset_id || !edit.title.trim() || !edit.body.trim() || !edit.alt.trim() || !edit.credit.trim() || !edit.permission)) {
        return page(testimonialEditor(id,row,actor.csrf,{},'Publishing requires a title, story, photo, photo description, credit and confirmed permission.',environment),400);
      }
      if (!row.asset_id) return page('<p>This story has no saved photo. Reopen the editor to review it.</p>',409);
      const result = await saveTestimonial(db,actor.id,id,environment,edit,row.asset_id,deps.now ?? Date.now());
      if (result === 'saved') return new Response(null,{status:303,headers:{Location:`/guide/testimonials?tab=${intent === 'publish' ? 'published' : 'unpublished'}`}});
      return page(testimonialEditor(id,await testimonial(db,id,environment),actor.csrf,{},'The story changed. Review the saved version before trying again.',environment),409);
    }
    const match = /^\/guide\/testimonials\/([^/]+)$/.exec(path); if (!match) return page('<p>This story editor is unavailable. <a href="/guide/testimonials">All testimonials</a></p>',404);
    const id = testimonialId(match[1]!); let current: Testimonial | null = null; let initialReadFailed = false;
    try { current = await testimonial(db,id,environment); } catch { initialReadFailed = true; }
    if (['GET','HEAD'].includes(request.method)) {
      if (current?.removed) return page('<p>This story was removed.</p>',404);
      if(initialReadFailed)return page(testimonialEditor(id,null,actor.csrf,{},'Current saved story could not be read. Reload before editing.',environment),503);
      const upload = url.searchParams.get('upload'); const fields:Record<string,string> = {};
      if(upload){testimonialId(upload);const receipt=await uploadReceipt(db,upload);if(!receipt||receipt.actor_id!==actor.id||receipt.content_id!==id||receipt.environment!==environment||receipt.state==='reserved')throw new RangeError('Retained replacement unavailable.');fields.operation=upload;fields.staged=receipt.asset_id;}
      return page(testimonialEditor(id,current,actor.csrf,fields,'',environment));
    }
    if (request.method !== 'POST') return unavailable(405);
    let fields: Record<string,string> = {}; let error = ''; let status = 400;
    try {
      const parsed = await photoForm(request); fields = parsed.fields;
      await requireAdmin(request,env,fields.csrf,deps);
      if(initialReadFailed)throw new Error('Current story read unavailable.');
      if(current?.removed)return page('<p>This story was removed.</p>',404);
      const edit = testimonialEdit(fields,environment);
      let asset = await stagedAsset(db,actor.id,id,environment,edit.operation,fields.staged ?? '') ?? current?.asset_id ?? null;
      const accepted = await db.prepare("SELECT detail_json FROM audit_entries WHERE operation_key=? AND actor_id=? AND action='testimonial.save'").bind(`testimonial:${edit.operation}`,actor.id).first<{detail_json:string}>();
      if (accepted && !parsed.file && !fields.staged) asset = (JSON.parse(accepted.detail_json) as {assetId:string}).assetId;
      if (parsed.file) {
        if (!env.MEDIA) throw new Error('Media storage unavailable.');
        asset = await stagePhoto(db,env.MEDIA,actor.id,id,environment,edit.operation,await inspectPhoto(parsed.file),deps.now ?? Date.now());
        fields.staged = asset;
      }
      if (!asset) throw new RangeError('Select exactly one photograph for this story.');
      const result = await saveTestimonial(db,actor.id,id,environment,edit,asset,deps.now ?? Date.now());
      if (result === 'saved') return new Response(null,{status:303,headers:{Location:`/guide/testimonials/${id}`}});
      status = 409; error = result === 'stale' ? 'Another administrator changed this story. Review the current version below before applying your preserved draft.' : 'This operation was accepted for different story details. Reload and review before a new edit.';
    } catch (failure) {
      if (failure instanceof StaffAuthError) return unavailable(failure.status);
      status = failure instanceof RangeError ? 400 : 503;
      error = failure instanceof RangeError ? failure.message : 'The save could not be verified. Capacity may be unavailable or an upload outcome needs recovery. Review current values and upload recovery before retrying.';
      if (fields.operation) {
        try {
          const receipt = await uploadReceipt(db,fields.operation);
          if (receipt && receipt.actor_id === actor.id && receipt.content_id === id && receipt.environment === environment && receipt.state !== 'reserved') fields.staged = receipt.asset_id;
        } catch { error += ' Upload recovery could not be read; keep this operation for review.'; }
      }
    }
    try { current = await testimonial(db,id,environment); }
    catch { status = 503; error += ' Current saved values could not be refreshed; the last successful read is shown. Copy your preserved draft before reloading.'; }
    return page(testimonialEditor(id,current,actor.csrf,fields,error,environment),status);
  } catch (error) {
    const status = error instanceof StaffAuthError ? error.status : error instanceof RangeError ? 400 : 503;
    return renderError && !(error instanceof StaffAuthError)
      ? renderError('<p>The story could not be loaded. <a href="/guide/testimonials">Return to Testimonials</a></p>',status) : unavailable(status);
  }
}
