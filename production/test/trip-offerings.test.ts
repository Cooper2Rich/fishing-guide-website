import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { applySqliteMigrations, sqliteDatabase } from '../scripts/sqlite.ts';
import { bookingRoute } from '../src/booking-http.ts';
import { snapshotData } from '../src/backups.ts';
import { selectedTrip, serviceErrors } from '../src/domain/services.ts';
import type { ServiceSelection } from '../src/domain/services.ts';
import { tripPhotoPath } from '../src/domain/trip-offerings.ts';
import { priceEdit, savePrices } from '../src/prices.ts';
import { INITIAL_PRICES } from '../src/domain/quotes.ts';
import { renderCatalogPage } from '../src/public-pages.ts';
import { currentReadiness, readinessEdit, saveReadiness } from '../src/readiness.ts';
import { collectExport } from '../src/record-export.ts';
import { restoreSnapshot } from '../src/recovery.ts';
import { searchDiscovery } from '../src/search-discovery.ts';
import { hashToken } from '../src/staff-auth.ts';
import { tripOfferingRoute } from '../src/trip-offering-http.ts';
import { inspectPhoto } from '../src/testimonial-images.ts';
import { eastTexasLakes, readTrip, readTripCatalog } from '../src/trip-offerings.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { emptyDatabase, schemaOf } from './backup-fixture.ts';
import { seasonalDraft } from './readiness-fixture.ts';
import { staffEnv, staffFixture, staffRequest, STAFF_NOW as now } from './staff-fixture.ts';
import { memoryMedia, photoBudgets, pngPhoto } from './testimonial-fixture.ts';
import { seedWorkspace } from './workspace-fixture.ts';

test('migration copies saved pricing and lake-specific readiness while preserving existing records and restoring the catalog', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('PRAGMA foreign_keys=ON');
  applySqliteMigrations(db,name=>name >= '0023');
  const port = sqliteDatabase(db);
  db.exec("INSERT INTO administrators(id,google_subject,role,enabled,created_at,version) VALUES('owner-fixture','owner-subject','tyson',1,0,1)");
  await seedWorkspace(port,now);
  const price = priceEdit({
    version:'initial-2026-10-18', operation:crypto.randomUUID(), bassHalf:'345.67', bassFull:'645.12',
    crappieHalf:'475',crappieFull:'575',hybridsHalf:'400',electronics:'225',extraOne:'85.10',extraTwo:'200',
  });
  assert.equal(await savePrices(port,'owner-fixture',price,now),'saved');
  const readiness = readinessEdit(seasonalDraft());
  assert.equal(await saveReadiness(port,'owner-fixture',readiness,now),'saved');
  const before = await collectExport(port,['TRIP-SAMPLE']);
  applySqliteMigrations(db,name=>name < '0023');
  const catalog = await readTripCatalog(port);
  assert.equal(catalog.thirdAnglerCents,8510);
  assert.equal(catalog.offerings.find(trip=>trip.id==='bass')?.halfDay,34567);
  assert.equal(catalog.offerings.find(trip=>trip.id==='white-bass-hybrids')?.fullDay,null);
  assert.deepEqual(catalog.offerings.find(trip=>trip.id==='crappie')?.seasons,(await currentReadiness(port)).entries.filter(entry=>entry.species==='crappie'));
  assert.deepEqual(await collectExport(port,['TRIP-SAMPLE']),before);
  const snapshot = await snapshotData(port,'catalog-proof',now);
  const isolated = emptyDatabase();
  t.after(isolated.close);
  await restoreSnapshot(isolated.port,snapshot.text,await hashToken(snapshot.text),schemaOf(db),now);
  assert.deepEqual(await readTripCatalog(isolated.port),catalog);
  assert.deepEqual(await collectExport(isolated.port,['TRIP-SAMPLE']),before);
  assert.equal((await isolated.port.prepare('SELECT total FROM workspace_follow_up WHERE singleton=1').first<{total:number}>())?.total,29);
});

const host = 'https://preview.invalid';
const multipart = (path:string,cookie:string,fields:Record<string,string>,file?:Uint8Array) => {
  const body = new FormData();
  for (const [key,value] of Object.entries(fields)) body.set(key,value);
  if (file) body.set('photo',new Blob([new Uint8Array(file)],{type:'image/png'}),'fixture.png');
  return new Request(host+path,{ method:'POST',headers:{ Cookie:cookie,Origin:host },body });
};
const formField = (body:string,key:string) => new RegExp(`name="${key}" value="([^"]*)"`).exec(body)?.[1] ?? '';

test('both roles manage a new trip and the public request keeps its original name, lake and price after withdrawal', async t => {
  const f = await staffFixture(); t.after(f.close); f.db.exec(photoBudgets(now));
  const cooper = await f.login(staffEnv.GOOGLE_COOPER_SUBJECT!);
  const tyson = await f.login();
  const env = {...staffEnv,INTAKE_SECRET:'c'.repeat(64),MEDIA:memoryMedia().bucket as R2Bucket};
  const id = crypto.randomUUID();
  const path = '/guide/trips/' + id;
  const lakeIndex = eastTexasLakes.findIndex(lake=>lake.id==='lake-fork');
  const draft = {
    action:'save', kind:'fishing', name:'Lure workshop', description:'Try techniques on Lake Fork.',
    halfDay:'330.25', fullDay:'', library:'lake-athens.jpg', [`lake-${lakeIndex}`]:'lake-fork',
    newLake:'  lake   fork  ', version:'0', catalogVersion:'1', operation:crypto.randomUUID(), csrf:cooper.csrf,
  };
  const send = (cookie:string,fields:Record<string,string>) => tripOfferingRoute(multipart(path,cookie,fields),env,f.deps);
  const invalid = (await send(cooper.cookie,{...draft,halfDay:'74.99'}))!;
  assert.equal(invalid.status,400);
  assert.match(await invalid.text(),/value="74.99"/);
  assert.equal((await send(cooper.cookie,draft))?.status,303);
  assert.equal((await send(cooper.cookie,draft))?.status,303);
  assert.equal((await readTrip(f.port,id))?.lakes.length,1);
  const season = {action:'season-mode',seasonMode:'seasonal',version:'1',catalogVersion:'2',operation:crypto.randomUUID()};
  assert.equal((await send(cooper.cookie,{...season,csrf:cooper.csrf}))?.status,403);
  assert.equal((await send(tyson.cookie,{...season,csrf:tyson.csrf}))?.status,303);
  const stale = (await send(cooper.cookie,{...draft,version:'1',catalogVersion:'2',name:'Retained name',operation:crypto.randomUUID()}))!;
  assert.equal(stale.status,409);
  assert.match(await stale.text(),/value="Retained name"/);
  const publish = {action:'publish',version:'2',catalogVersion:'3',operation:crypto.randomUUID(),csrf:cooper.csrf};
  assert.equal((await send(cooper.cookie,publish))?.status,303);
  let catalog = await readTripCatalog(f.port);
  const selection:ServiceSelection = {kind:'fishing',species:id,lake:'lake-fork',duration:'half-day',partySize:3};
  assert.ok(serviceErrors(selection,{catalog,date:'2026-10-25'}).species);
  assert.ok(serviceErrors({...selection,lake:'lake-athens'},{catalog,requestOnly:true}).lake);
  assert.ok(selectedTrip(selection,catalog));
  const route = '/book-a-trip/half-day?trip=' + id + '&lake=lake-fork';
  const get = (await bookingRoute(new Request(host+route),env,f.port,now))!;
  let body = await get.text();
  const cookie = get.headers.get('Set-Cookie')!.split(';')[0]!;
  assert.match(body,/Lure workshop/);
  assert.match(body,/value="lake-fork" selected/);
  assert.doesNotMatch(body,/value="lake-athens"/);
  const submit = (html:string,browserCookie = cookie) => bookingRoute(new Request(host+route,{method:'POST',
    headers:{Origin:host,Cookie:browserCookie,'Content-Type':'application/x-www-form-urlencoded','CF-Connecting-IP':'192.0.2.32'},
    body:new URLSearchParams({intent:formField(html,'intent'),estimate:formField(html,'estimate'),action:'submit',
      kind:'fishing',species:id,lake:'lake-fork',duration:'half-day',partySize:'3',date:'2026-10-25',
      equipment:'provided',name:'Catalog Angler',email:'angler@example.invalid',phone:'9035550123',notes:'Keep these notes'}),
  }),env,f.port,now);
  const estimate = (await submit(body))!;
  assert.equal(estimate.status,409);
  body = await estimate.text();
  assert.match(body,/\$405\.25/);
  const accepted = (await submit(body))!;
  assert.equal(accepted.status,303);
  const reference = new URL(host+accepted.headers.get('Location')).searchParams.get('reference')!;
  const original = await collectExport(f.port,[reference]);
  assert.match(original.csv,/Lure workshop/);
  assert.match(original.csv,/Lake Fork/);
  const review = (await workspaceRoute(staffRequest('/guide/requests/'+reference+'/approve',tyson.cookie),env,f.deps))!;
  assert.match(await review.text(),/Lake Fork.*Closed for approval/s);

  const window = {action:'season-lake',lake:'lake-fork',startsOn:'2026-10-25',endsOn:'2026-10-27',approach:'Fish cover',equipment:'Rods supplied',
    open:'1',version:'3',catalogVersion:'4',operation:crypto.randomUUID(),csrf:tyson.csrf};
  assert.equal((await send(tyson.cookie,window))?.status,303);
  catalog = await readTripCatalog(f.port);
  for (const date of [window.startsOn,window.endsOn]) assert.deepEqual(serviceErrors(selection,{catalog,date}),{});
  assert.ok(serviceErrors(selection,{catalog,date:'2026-10-28'}).species);
  const stillOpen = (await bookingRoute(new Request(host+route),env,f.port,now))!;
  const openHtml = await stillOpen.text();
  const otherCookie = stillOpen.headers.get('Set-Cookie')!.split(';')[0]!;
  const version = {version:'4',catalogVersion:'5',operation:crypto.randomUUID(),csrf:tyson.csrf};
  assert.equal((await send(tyson.cookie,{...version,action:'remove'}))?.status,400);
  assert.equal((await send(tyson.cookie,{...version,action:'unpublish'}))?.status,303);
  catalog = await readTripCatalog(f.port);
  assert.equal(renderCatalogPage('/book-a-trip/trips/'+id,catalog,now).status,404);
  assert.doesNotMatch(await searchDiscovery(new Request(host+'/sitemap.xml'),'live',catalog)!.text(),new RegExp(id));
  const gone = (await bookingRoute(new Request(host+route),env,f.port,now))!;
  assert.match(await gone.text(),/no longer offered/);
  const oldSubmission = (await submit(openHtml,otherCookie))!;
  assert.equal(oldSubmission.status,422);
  assert.match(await oldSubmission.text(),/no longer offered.*Keep these notes/s);
  const remove = {action:'remove',version:'5',catalogVersion:'6',confirm:'remove',operation:crypto.randomUUID(),csrf:tyson.csrf};
  assert.equal((await send(tyson.cookie,remove))?.status,303);
  assert.equal((await send(tyson.cookie,remove))?.status,303);
  assert.deepEqual(await collectExport(f.port,[reference]),original);
  const record = (await workspaceRoute(staffRequest('/guide/requests/'+reference,tyson.cookie),env,f.deps))!;
  assert.match(await record.text(),/Lure workshop/);
  const deletion = (await workspaceRoute(staffRequest('/guide/requests/'+reference+'/delete',tyson.cookie),env,f.deps))!;
  assert.equal(deletion.status,200);
  assert.match(await deletion.text(),/Review deletion eligibility/);
});

test('trip photos retain permission and recover the original upload without a duplicate write', async t => {
  const f = await staffFixture(); t.after(f.close); f.db.exec(photoBudgets(now));
  const login = await f.login();
  const media = memoryMedia();
  const photo = await inspectPhoto(pngPhoto());
  const mediaWithMetadata = {...media.bucket,get:async (key:string) => {
    const bytes = media.objects.get(key);
    return bytes ? { size:bytes.length,checksums:{sha256:Buffer.from(photo.checksum,'hex')},
      httpMetadata:{contentType:photo.mime},body:new Response(bytes).body! } : null;
  }};
  const env = {...staffEnv,MEDIA:mediaWithMetadata as unknown as R2Bucket};
  const path = '/guide/trips/bass';
  const draft:Record<string,string> = {
    action:'save',kind:'fishing',version:'1',catalogVersion:'1',operation:crypto.randomUUID(),csrf:login.csrf,
    name:'Bass photo draft',description:'A retained description',halfDay:'300',fullDay:'650',
    [`lake-${eastTexasLakes.findIndex(lake=>lake.id==='lake-athens')}`]:'lake-athens',alt:'Test photo',credit:'Synthetic',permission:'1',
  };
  const before = (await readTrip(f.port,'bass'))!;
  media.fail();
  const first = (await tripOfferingRoute(multipart(path,login.cookie,draft,pngPhoto()),env,f.deps))!;
  assert.equal(first.status,503);
  const draftHtml = await first.text();
  assert.match(draftHtml,/Bass photo draft/);
  assert.match(draftHtml,/Check original upload/);
  const list = (await tripOfferingRoute(staffRequest('/guide/trips',login.cookie),env,f.deps))!;
  assert.match(await list.text(),new RegExp(draft.operation!));
  const reOpened = (await tripOfferingRoute(staffRequest(path+'?upload='+draft.operation,login.cookie),env,f.deps))!;
  const reopenedHtml = await reOpened.text();
  assert.match(reopenedHtml,/A retained description/);
  assert.match(reopenedHtml,/Check original upload/);
  const recovered = (await tripOfferingRoute(multipart(path,login.cookie,{
    ...draft,action:'recover-photo',recoveryOperation:formField(reopenedHtml,'recoveryOperation'),
  }),env,f.deps))!;
  const recoveredHtml = await recovered.text();
  assert.match(recoveredHtml,/Photo recovered/);
  const staged = formField(recoveredHtml,'staged');
  assert.ok(staged);
  const unpermitted = (await tripOfferingRoute(multipart(path,login.cookie,{...draft,staged,permission:''}),env,f.deps))!;
  assert.equal(unpermitted.status,400);
  assert.match(await unpermitted.text(),/requires a photo, description and permission/);
  assert.equal((await tripOfferingRoute(multipart(path,login.cookie,{...draft,staged}),env,f.deps))?.status,303);
  assert.equal(media.puts(),1);
  const current = (await readTrip(f.port,'bass'))!;
  const served = (await tripOfferingRoute(new Request(host+tripPhotoPath(current)),env,f.deps))!;
  assert.equal(served.status,200);
  assert.equal(served.headers.get('Content-Type'),'image/png');
  assert.equal((await tripOfferingRoute(new Request(host+tripPhotoPath(before)),env,f.deps))?.status,404);
  assert.equal((await tripOfferingRoute(new Request(host+tripPhotoPath(current)),{...env,APP_ENV:'live'},f.deps))?.status,404);
});

test('removing and re-adding a lake preserves Tyson’s saved season and requires a fresh opening decision',async t=>{
  const f=await staffFixture();t.after(f.close);f.db.exec(photoBudgets(now));
  const owner=await f.login();const cooper=await f.login(staffEnv.GOOGLE_COOPER_SUBJECT!);
  const path='/guide/trips/crappie';
  const season={action:'season-lake',version:'1',catalogVersion:'1',operation:crypto.randomUUID(),lake:'lake-athens',
    open:'1',startsOn:'2026-10-23',endsOn:'2026-10-25',approach:'Tyson original approach',equipment:'Original rods',csrf:owner.csrf};
  assert.equal((await tripOfferingRoute(multipart(path,owner.cookie,season),staffEnv,f.deps))?.status,303);
  const cedar=String(eastTexasLakes.findIndex(lake=>lake.id==='cedar-creek'));
  const athens=String(eastTexasLakes.findIndex(lake=>lake.id==='lake-athens'));
  const detail={action:'save',kind:'fishing',name:'Crappie trips',description:'Family days on the water',halfDay:'300',fullDay:'650',
    [`lake-${cedar}`]:'cedar-creek',version:'2',catalogVersion:'2',operation:crypto.randomUUID(),csrf:cooper.csrf};
  assert.equal((await tripOfferingRoute(multipart(path,cooper.cookie,detail),staffEnv,f.deps))?.status,303);
  assert.equal((await tripOfferingRoute(multipart(path,cooper.cookie,{...detail,version:'3',catalogVersion:'3',
    operation:crypto.randomUUID(),[`lake-${athens}`]:'lake-athens'}),staffEnv,f.deps))?.status,303);
  const catalog=await readTripCatalog(f.port);
  const saved=catalog.offerings.find(trip=>trip.id==='crappie')!;
  assert.equal(saved.seasons.find(item=>item.lake==='lake-athens')?.approach,'Tyson original approach');
  assert.ok(serviceErrors({kind:'fishing',species:'crappie',lake:'lake-athens',partySize:2,duration:'half-day'},
    {catalog,date:'2026-10-24'}).species);
});

test('Tyson can confirm a previously saved phone draft at its quoted price after the trip is removed',async t=>{
  const f=await staffFixture();t.after(f.close);f.db.exec(photoBudgets(now));
  const tyson=await f.login();const cooper=await f.login(staffEnv.GOOGLE_COOPER_SUBJECT!);
  const post=(path:string,cookie:string,fields:Record<string,string>)=>new Request(host+path,{method:'POST',
    headers:{Cookie:cookie,Origin:host,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)});
  const draft=(await workspaceRoute(post('/guide/phone',cooper.cookie,{
    csrf:cooper.csrf,operation:crypto.randomUUID(),priceVersion:INITIAL_PRICES.id,readinessVersion:'unconfigured',catalogVersion:'1',
    kind:'fishing',species:'bass',lake:'lake-athens',duration:'half-day',partySize:'3',equipment:'provided',
    name:'Phone quote customer',email:'phone@example.invalid',phone:'9035550123',date:'2026-10-25',
  }),staffEnv,f.deps))!;
  assert.equal(draft.status,303);
  const path=draft.headers.get('Location')!+'/phone-confirm';
  const remove=post('/guide/trips/bass',tyson.cookie,{action:'remove',confirm:'remove',csrf:tyson.csrf,operation:crypto.randomUUID(),catalogVersion:'1',version:'1'});
  assert.equal((await tripOfferingRoute(remove,staffEnv,f.deps))?.status,303);
  const rate=post('/guide/trips',cooper.cookie,{action:'third-angler',csrf:cooper.csrf,operation:crypto.randomUUID(),catalogVersion:'2',version:'0',thirdAngler:'120'});
  assert.equal((await tripOfferingRoute(rate,staffEnv,f.deps))?.status,303);
  const editor=(await workspaceRoute(staffRequest(path,tyson.cookie),staffEnv,f.deps))!;
  const markup=await editor.text();
  assert.match(markup,/original arrangements and quoted price/);
  const fields=Object.fromEntries([...markup.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(match=>[match[1]!,match[2]!]));
  const reviewInput={...fields,action:'review',start:'2026-10-25T09:00',end:'2026-10-25T11:00',meeting:'Lake ramp',gear:'Guide provides rods',personalGear:'no'};
  const review=(await workspaceRoute(post(path,tyson.cookie,reviewInput),staffEnv,f.deps))!;
  const quote=await review.text();
  assert.equal(review.status,200);
  assert.match(quote,/\$375\.00 due directly/);
  const confirmed=(await workspaceRoute(post(path,tyson.cookie,{...reviewInput,action:'confirm',reviewHash:formField(quote,'reviewHash')}),staffEnv,f.deps))!;
  assert.equal(confirmed.status,200);
  assert.match(await confirmed.text(),/Phone reservation confirmed/);
});
