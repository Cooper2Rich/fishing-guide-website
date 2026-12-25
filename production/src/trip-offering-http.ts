import type { TripCatalog, TripOffering, TripPhoto } from './domain/trip-offerings.ts';
import type { RuntimeEnv } from './env.ts';
import { boundedFields } from './intake-http.ts';
import { cancelLateMedia, mediaDeadline } from './media-deadline.ts';
import { savedPhotos } from './site-photos.ts';
import { CSRF_COOKIE, readStaffCookie, requireAdmin, staffSetup, StaffAuthError } from './staff-auth.ts';
import type { AuthDependencies } from './staff-auth.ts';
import { atomicDatabaseForD1 } from './storage/repositories.ts';
import type { AssetRow } from './storage/records.ts';
import { inspectPhoto, photoForm } from './testimonial-images.ts';
import { recoverPhoto, reserveMediaRead, stagedAsset, stagePhoto, uploadReceipt } from './testimonials.ts';
import { blankTrip, readTrip, readTripCatalog, saveThirdAngler, saveTrip, tripDetailsEdit, tripEditVersion, tripId, tripSeasonEdit, verifyPublishedTrip } from './trip-offerings.ts';
import { editTripPath, tripEditorBody, tripListBody, tripRemoveBody, tripsPath } from './trip-offering-view.ts';
import type { LibraryPhoto } from './trip-offering-view.ts';
import { workspaceNavigation } from './workspace-store.ts';
import { escapeWorkspace as e, workspacePage } from './workspace-view.ts';

const bundled: readonly LibraryPhoto[] = [
  { token: 'lake-athens.jpg', name: 'Lake Athens', alt: 'Sunrise over Lake Athens', credit: 'Nicolas Henderson · CC BY 2.0' },
  { token: 'purtis-creek.jpg', name: 'Purtis Creek State Park Lake', alt: 'Purtis Creek State Park Lake', credit: 'badkarmatx007 · CC BY 3.0' },
  { token: 'cedar-creek.jpg', name: 'Cedar Creek Reservoir', alt: 'Open water at Cedar Creek Reservoir', credit: 'Brent Eckley / Quickpics.net · CC BY 2.0' },
  { token: 'family-fishing.jpg', name: 'Family fishing', alt: 'A family fishing together from a boat', credit: 'Water Sports Foundation photo library' },
];
const unavailable = (status: number) => new Response('Trip or image unavailable.',{ status, headers:{ 'Cache-Control':'private, no-store' } });
const redirect = (location: string) => new Response(null,{ status:303, headers:{ Location:location } });

export async function tripOfferingRoute(request: Request, env: RuntimeEnv, deps: AuthDependencies = {}): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  const staff = path === tripsPath || path.startsWith(tripsPath + '/');
  if (!staff && !path.startsWith('/media/trips/')) return null;
  const environment = env.APP_ENV;
  if (environment !== 'preview' && environment !== 'live') return unavailable(503);
  let page: ((title: string, body: string, status?: number) => Promise<Response>) | undefined;
  try {
    const actor = staff ? await requireAdmin(request,env,readStaffCookie(request,CSRF_COOKIE),deps) : null;
    const db = actor ? (await staffSetup(env,deps)).db : deps.db ?? (env.DB ? atomicDatabaseForD1(env.DB) : null);
    if (!db) return unavailable(503);
    const now = deps.now ?? Date.now();
    const image = /^\/(?:guide\/trips\/([^/]+)\/photo|media\/trips\/([^/]+))\/(\d{1,9})\/([^/]+)$/.exec(path);
    if (image) {
      if (!['GET','HEAD'].includes(request.method)) return unavailable(405);
      const id = tripId(image[1] ?? image[2]!);
      const key = decodeURIComponent(image[4]!);
      const version = Number(image[3]);
      const read = async () => {
        const trip = await readTrip(db,id);
        if (trip?.photo && trip.version === version && trip.photo.key === key &&
            (actor ? trip.state !== 'removed' : trip.state === 'published' && trip.photo.permission)) return trip.photo;
        if (actor && version === 0) {
          const row = await db.prepare("SELECT asset_id FROM testimonial_uploads WHERE asset_id=? AND actor_id=? AND content_id=? AND environment=? AND state IN ('stored','linked')")
            .bind(key,actor.id,id,environment).first();
          if (row) return { kind:'asset', key } as const;
        }
        return null;
      };
      const photo = await read();
      if (!photo) return unavailable(404);
      if (photo.kind === 'bundled' && bundled.some(item => item.token === photo.key)) {
        const asset = await env.ASSETS.fetch(new Request(new URL('/assets/' + photo.key,url),{ method:request.method }));
        if (!actor && !await read().catch(() => null)) {
          if (asset.body) void asset.body.cancel().catch(() => {});
          return unavailable(404);
        }
        return asset;
      }
      const asset = await db.prepare('SELECT * FROM assets WHERE id=? AND environment=?').bind(key,environment).first<AssetRow>();
      if (!asset || !env.MEDIA) return unavailable(404);
      const headers = { 'Content-Type':asset.mime_type,'Content-Length':String(asset.bytes),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff' };
      if (request.method === 'HEAD') return new Response(null,{headers});
      await reserveMediaRead(db,now);
      const object = await mediaDeadline(env.MEDIA.get(asset.object_key),10_000,cancelLateMedia);
      if (!object || object.size !== asset.bytes || !actor && !await read().catch(() => null)) {
        if (object) cancelLateMedia(object);
        return unavailable(404);
      }
      return new Response(object.body,{headers});
    }
    if (!actor) return unavailable(404);
    page = async (title, body, status = 200) => workspacePage(title,body,actor,env,path,status,await workspaceNavigation(db,now));
    const catalog = await readTripCatalog(db);
    const uploads = await db.prepare(`SELECT operation,content_id,state FROM testimonial_uploads WHERE environment=? AND actor_id=?
      AND trip_draft_json IS NOT NULL AND state IN ('reserved','stored') ORDER BY content_id LIMIT 25`)
      .bind(environment,actor.id).all<{operation:string;content_id:string;state:string}>();
    const recoverUrl = (tripId:string, operation:string) => editTripPath(tripId) + '?upload=' + encodeURIComponent(operation);
    const recoverButton = () => `<p>Review the original upload before selecting another file.</p><input type="hidden" name="recoveryOperation" value="${crypto.randomUUID()}"><button class="button button-secondary" name="action" value="recover-photo" formnovalidate>Check original upload</button>`;
    const tab = url.searchParams.get('tab') === 'unpublished' ? 'unpublished' : 'published';
    if (path === tripsPath) {
      if (['GET','HEAD'].includes(request.method)) {
        const recovery = uploads.results.length ? `<h2>Trip photos needing review</h2><ul>${uploads.results.map(upload =>
          `<li><a href="${recoverUrl(upload.content_id,upload.operation)}">${e(catalog.offerings.find(trip => trip.id === upload.content_id)?.name || 'Unpublished draft')} · Continue original upload</a></li>`).join('')}</ul>` : '';
        return page('Trips offered',tripListBody(catalog,actor.csrf,tab)+recovery);
      }
      if (request.method !== 'POST') return page('Trips offered','<p>Use the trip catalog forms.</p>',405);
      let fields: Record<string,string> = {};
      try {
        fields = await boundedFields(request);
        await requireAdmin(request,env,fields.csrf,deps);
        if (fields.action !== 'third-angler' || Object.keys(fields).some(key => !['action','operation','version','catalogVersion','csrf','thirdAngler'].includes(key))) throw new RangeError('Use the shared third-angler price form.');
        if (await saveThirdAngler(db,actor,catalog,fields,now)) return redirect(tripsPath);
        return page('Trips offered',tripListBody(await readTripCatalog(db),actor.csrf,tab,fields,'The catalog changed. Review the current shared price before saving your draft.'),409);
      } catch (error) {
        if (error instanceof StaffAuthError) throw error;
        return page('Trips offered',tripListBody(catalog,actor.csrf,tab,fields,error instanceof RangeError ? error.message : 'The price save could not be verified. Review the catalog before retrying.'),error instanceof RangeError ? 400 : 503);
      }
    }
    const match = /^\/guide\/trips\/([^/]+)(\/remove)?$/.exec(path);
    if (!match) return page('Trip unavailable','<p><a href="/guide/trips">Trips offered</a></p>',404);
    const id = tripId(match[1]!);
    const stored = catalog.offerings.find(item => item.id === id) ?? await readTrip(db,id);
    const library = async () => [...bundled,...(await savedPhotos(db,environment))
      .filter(row => row.visibility === 'published' && row.permission_to_publish && row.asset_id)
      .map(row => ({ token:row.asset_id!, name:row.photo_alt, alt:row.photo_alt, credit:(JSON.parse(row.settings_json) as {credit?:string}).credit ?? 'Business supplied' }))];
    if (stored?.state === 'removed' && request.method !== 'POST') return page('Trip removed','<p><a href="/guide/trips">Trips offered</a></p>',404);
    if (['GET','HEAD'].includes(request.method)) {
      if (match[2]) return stored ? page('Remove trip',tripRemoveBody(stored,catalog,actor.csrf)) : unavailable(404);
      if (!stored && !/^[a-f0-9-]{36}$/.test(id)) return page('Trip unavailable','<p><a href="/guide/trips">Trips offered</a></p>',404);
      const upload = url.searchParams.get('upload');
      const receipt = upload ? await uploadReceipt(db,upload) : null;
      if (upload && (!receipt?.trip_draft_json || receipt.actor_id !== actor.id || receipt.content_id !== id ||
          receipt.environment !== environment || receipt.state === 'linked')) return page('Trip photo unavailable','<p>Return to Trips offered and select the original photo operation.</p>',404);
      const fields = receipt?.trip_draft_json ? JSON.parse(receipt.trip_draft_json) as Record<string,string> : {};
      if (receipt?.state === 'stored') fields.staged = receipt.asset_id;
      const item = stored ?? blankTrip(id,(fields.kind ?? url.searchParams.get('kind')) === 'electronics' ? 'electronics' : 'fishing');
      const outstanding = uploads.results.find(entry => entry.content_id === id);
      const editor = tripEditorBody(item,catalog,actor.csrf,actor.role==='tyson',await library(),fields,
        receipt ? 'Review the retained trip details and original photo before saving.' : '', receipt?.state === 'reserved' ? recoverButton() : '',
        Boolean(receipt && (fields.version !== String(item.version) || fields.catalogVersion !== String(catalog.version))));
      return page(item.name || 'New trip', !receipt && outstanding ? `<p><a href="${recoverUrl(id,outstanding.operation)}">Continue the original photo upload</a></p>`+editor : editor);
    }
    if (request.method !== 'POST' || match[2]) return page('Trip unavailable','<p>Use the visible trip editor forms.</p>',405);
    const managed = request.headers.get('Content-Type')?.startsWith('multipart/form-data') ?
      await photoForm(request,10_000,96) : { fields:await boundedFields(request),file:undefined };
    const fields = managed.fields;
    await requireAdmin(request,env,fields.csrf,deps);
    const trip = stored ?? blankTrip(id,fields.kind === 'electronics' ? 'electronics' : 'fishing');
    let error = '';
    let status = 400;
    const photos = await library();
    let recovery = '';
    try {
      const edit = tripEditVersion(fields);
      const action = fields.action ?? '';
      if (action !== 'recover-photo' && fields.reviewVersion &&
          (fields.reviewed !== fields.reviewVersion || fields.reviewVersion !== `${edit.version}:${edit.catalogVersion}`)) throw new RangeError('Review the saved version before applying this draft.');
      if (!stored && (!/^[a-f0-9-]{36}$/.test(id) || !['save','recover-photo'].includes(action))) throw new RangeError('First save the draft in its editor.');
      if (stored?.state === 'removed' && action !== 'remove') return page('Trip removed','<p><a href="/guide/trips">Trips offered</a></p>',404);
      if (action === 'remove' && fields.confirm !== 'remove') return page('Remove trip',tripRemoveBody(trip,catalog,actor.csrf,'Confirm removal before continuing.'),400);
      if (action === 'season-mode' || action === 'season-lake') {
        if (actor.role !== 'tyson') throw new StaffAuthError(403);
        if (managed.file || Object.keys(fields).some(key => !['csrf','action','version','catalogVersion','operation','seasonMode','lake','startsOn','endsOn','approach','equipment','open','reviewed','reviewVersion'].includes(key))) throw new RangeError('Use the season form.');
      } else if (action === 'save' || action === 'recover-photo') {
        if (Object.keys(fields).some(key => !['csrf','action','version','catalogVersion','operation','kind','name','description','halfDay','fullDay','appointment','meetingArea','newLake','library','permission','staged','alt','credit','reviewed','reviewVersion','recoveryOperation'].includes(key) && !/^lake-\d{1,2}$/.test(key))) throw new RangeError('Use the trip editor form.');
      } else if (!['publish','unpublish','remove'].includes(action) || managed.file ||
          Object.keys(fields).some(key => !['csrf','action','version','catalogVersion','operation','confirm'].includes(key))) throw new RangeError('Use the trip action form.');

      if (action === 'recover-photo') {
        const pending = await uploadReceipt(db,edit.operation);
        if (!pending || pending.actor_id !== actor.id || pending.content_id !== id || pending.environment !== environment || !env.MEDIA) throw new RangeError('The original upload could not be verified.');
        const result = await recoverPhoto(db,env.MEDIA,actor.id,environment,edit.operation,fields.recoveryOperation ?? '',now);
        fields.action = 'save';
        if (result === 'stored') fields.staged = pending.asset_id;
        throw new RangeError(result === 'stored' ? 'Photo recovered. Review the retained draft and save it.' : 'The upload outcome is still unknown. The original photo reservation is retained.');
      }

      let state = trip.state;
      let data = trip;
      if (action === 'save') {
        if (fields.seasonMode || fields.kind !== trip.kind) throw new RangeError('Use the separate season form and the correct trip type.');
        let photo: TripPhoto | null = trip.photo;
        const choose = fields.library ?? '';
        if (choose && (managed.file || fields.staged)) throw new RangeError('Choose either a website photo or an upload.');
        if (choose) {
          const selected = photos.find(item => item.token === choose);
          if (!selected) throw new RangeError('This website photo is no longer available to select.');
          photo = { kind:bundled.some(item => item.token === choose) ? 'bundled' : 'asset',
            key:choose, alt:selected.alt, credit:selected.credit, permission:true };
        } else if (managed.file || fields.staged) {
          if (!env.MEDIA) throw new RangeError('Photo storage is unavailable.');
          const alt = (fields.alt ?? '').trim();
          const credit = (fields.credit ?? '').trim();
          if (!alt || alt.length > 160 || credit.length > 200) throw new RangeError('Describe the photo in up to 160 characters and enter a credit of up to 200 characters.');
          const draft = JSON.stringify(Object.fromEntries(Object.entries(fields).filter(([key]) =>
            !['csrf','staged','reviewed','reviewVersion','recoveryOperation'].includes(key))));
          const outstanding = uploads.results.find(entry => entry.content_id === id && entry.operation !== edit.operation);
          if (managed.file && outstanding) return page(trip.name || 'New trip',
            `<p><a href="${recoverUrl(id,outstanding.operation)}">Continue the original photo upload before selecting another file.</a></p>`+
            tripEditorBody(trip,catalog,actor.csrf,actor.role==='tyson',photos,fields,'Another photo upload already needs review.'),409);
          const asset = managed.file ? await stagePhoto(db,env.MEDIA,actor.id,id,environment,edit.operation,await inspectPhoto(managed.file),now,10_000,'trip-photos',draft)
            : await stagedAsset(db,actor.id,id,environment,edit.operation,fields.staged ?? '');
          if (!asset) throw new RangeError('The original photo upload could not be verified.');
          fields.staged = asset;
          photo = { kind:'asset', key:asset, alt, credit, permission:fields.permission === '1' };
        } else if (photo && fields.alt !== undefined) {
          const alt = fields.alt.trim();
          if (alt.length > 160) throw new RangeError('Photo description must be at most 160 characters.');
          photo = { ...photo, alt, permission:photo.permission || fields.permission === '1' };
        }
        data = { ...trip,...await tripDetailsEdit(trip,fields,photo) };
      } else if (action === 'season-mode' || action === 'season-lake') {
        data = { ...trip,...tripSeasonEdit(trip,fields) };
      } else if (action === 'publish') state = 'published';
      else if (action === 'unpublish') state = 'unpublished';
      else if (action === 'remove') state = 'removed';
      if (state === 'published') verifyPublishedTrip(trip.kind,data,catalog.thirdAnglerCents);
      const result = await saveTrip(db,actor,trip,{ ...edit,action,data,state },now);
      if (result === 'saved') return redirect(action === 'save' || action.startsWith('season-') ? editTripPath(id) : tripsPath + '?tab=' + (state === 'published' ? 'published' : 'unpublished'));
      status = 409;
      error = result === 'stale' ? 'Another administrator changed this trip or its season. Review the latest version before applying your draft.' : 'This operation was already used for a different edit. Review the saved trip.';
    } catch (failure) {
      if (failure instanceof StaffAuthError) throw failure;
      status = failure instanceof RangeError ? 400 : 503;
      error = failure instanceof RangeError ? failure.message : 'The save could not be verified. Your draft is preserved. Check for an interrupted photo upload before retrying.';
    }
    if (fields.operation) {
      const receipt = await uploadReceipt(db,fields.operation).catch(() => null);
      if (receipt?.actor_id === actor.id && receipt.content_id === id && receipt.environment === environment) {
        if (receipt.state === 'reserved') {
          fields.action = 'save';
          recovery = recoverButton();
        } else fields.staged = receipt.asset_id;
      }
    }
    const refreshed: TripCatalog = await readTripCatalog(db).catch(() => catalog);
    const current: TripOffering = refreshed.offerings.find(item => item.id === id) ?? trip;
    return page(current.name || 'New trip',tripEditorBody(current,refreshed,actor.csrf,actor.role==='tyson',photos,fields,error,recovery,status===409),status);
  } catch (error) {
    const status = error instanceof StaffAuthError ? error.status : error instanceof RangeError ? 400 : 503;
    return page ? page('Trips offered',`<p>${e(status === 403 ? 'Only Tyson can change season settings.' : 'The trip could not be loaded. Return to Trips offered and try again.')}</p><p><a href="/guide/trips">Trips offered</a></p>`,status) : unavailable(status);
  }
}
