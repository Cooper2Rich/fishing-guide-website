import assert from 'node:assert/strict';
import { test } from 'node:test';
import { performance } from 'node:perf_hooks';
import { inspectPhoto, MAX_PHOTO_BYTES, photoForm } from '../src/testimonial-images.ts';
import { mediaAsset, recoverPhoto, saveTestimonial, stagePhoto, testimonial, testimonialEdit, testimonials } from '../src/testimonials.ts';
import { testimonialRoute } from '../src/testimonial-http.ts';
import { testimonialGallery } from '../src/testimonial-view.ts';
import { staffEnv, staffFixture, staffRequest } from './staff-fixture.ts';
import { cmykPhoto, jpegPhoto, memoryMedia, paddedJpeg, photoBudgets, PHOTO_NOW as NOW, pngPhoto, STORY_ID as ID, storyFields } from './testimonial-fixture.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
import { mediaDeadline } from '../src/media-deadline.ts';

test('actual PNG/JPEG signatures, metadata, framing, dimensions and 8MB bounds; compressed pixels never expanded',async()=>{
  for(const bytes of [pngPhoto(),pngPhoto(2,2,100),jpegPhoto(),cmykPhoto()]){const photo=await inspectPhoto(bytes);assert.ok(photo.width>0);assert.ok(photo.checksum.length===64);}
  const broken=pngPhoto();broken[20]=255;
  for(const bytes of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),Buffer.from('<html>'+('x'.repeat(100))),broken,pngPhoto(5001,4000),Buffer.concat([pngPhoto(),Buffer.from('<html>')]),jpegPhoto().subarray(0,50),Buffer.concat([jpegPhoto(),Buffer.from('extra')]),Buffer.alloc(MAX_PHOTO_BYTES+1)])await assert.rejects(inspectPhoto(bytes),RangeError);
  const base=pngPhoto();const bigPng=pngPhoto(2,2,MAX_PHOTO_BYTES-base.length-20);const bigJpeg=paddedJpeg(MAX_PHOTO_BYTES);
  for(const [format,bytes]of [['png',bigPng],['jpeg',bigJpeg]] as const){const samples:number[]=[];for(let i=0;i<6;i++){const start=performance.now();await inspectPhoto(bytes);samples.push(performance.now()-start);}console.log(JSON.stringify({profile:'US021 structural validation and SHA256',format,bytes:bytes.length,wallMs:samples,warning:'Node wall time only; deployed Worker CPU/free fit remains US025 gate'}));assert.ok(bytes.length<=MAX_PHOTO_BYTES);}
});
function multipart(fields:Record<string,string>,files:Uint8Array[]=[],cookie='',path=`/guide/testimonials/${ID}`){const form=new FormData();for(const[k,v]of Object.entries(fields))form.append(k,v);for(const file of files)form.append('photo',new Blob([new Uint8Array(file)],{type:'text/html'}),'../../fake.svg');return new Request('https://preview.invalid'+path,{method:'POST',headers:{Cookie:cookie,Origin:'https://preview.invalid'},body:form});}
test('testimonial list publication and reviewed removal use the saved version and retain the photo',async t=>{
  const f=await staffFixture();t.after(f.close);f.db.exec(photoBudgets());
  const media=memoryMedia();const env={...staffEnv,MEDIA:media.bucket as R2Bucket};
  const owner=await f.login();const cooper=await f.login(staffEnv.GOOGLE_COOPER_SUBJECT!);
  const action=(name:string,csrf:string,version:number,extra:Record<string,string>={})=>multipart({csrf,version:String(version),operation:crypto.randomUUID(),...extra},[],csrf===owner.csrf?owner.cookie:cooper.cookie,`/guide/testimonials/${ID}/${name}`);
  const route=(req:Request)=>testimonialRoute(req,env,f.deps);
  const draft={...storyFields(),csrf:owner.csrf,permission:'',title:'Saved story for list'};
  assert.equal((await route(multipart(draft,[pngPhoto()],owner.cookie)))?.status,303);
  const needsPermission=(await route(action('publish',cooper.csrf,1)))!;
  assert.equal(needsPermission.status,400);
  assert.match(await needsPermission.text(),/Publishing requires/);
  assert.equal((await route(multipart({...draft,operation:crypto.randomUUID(),version:'1',permission:'1'},[],owner.cookie)))?.status,303);
  assert.equal((await route(action('publish',cooper.csrf,2)))?.status,303);
  const story=(await testimonial(f.port,ID,'preview'))!;
  const image=`/media/testimonials/${ID}/photo/${story.asset_id}`;
  assert.equal((await route(staffRequest(image,'','HEAD')))?.status,200);
  assert.equal((await route(action('unpublish',owner.csrf,2)))?.status,409);
  const removal=action('remove',owner.csrf,3,{confirm:'remove'});
  const replay=removal.clone();
  assert.equal((await route(removal))?.status,303);
  assert.equal((await route(replay))?.status,303);
  assert.equal((await route(staffRequest(image,'','HEAD')))?.status,404);
  for(const tab of ['published','unpublished']){
    assert.doesNotMatch(await (await route(staffRequest('/guide/testimonials?tab='+tab,owner.cookie)))!.text(),/Saved story for list/);
  }
  assert.equal(media.objects.size,1);
  assert.equal((await testimonials(f.port,'live',true)).length,0);
});
test('bounded multipart rejects duplicate photos/fields, unsafe type, oversized and stalled streams',async()=>{
  assert.ok((await photoForm(multipart({},[pngPhoto()]))).file);
  await assert.rejects(photoForm(multipart({},[pngPhoto(),pngPhoto()])),RangeError);
  await assert.rejects(photoForm(new Request('https://preview.invalid',{method:'POST',headers:{'Content-Type':'text/plain'},body:'x'})),RangeError);
  await assert.rejects(photoForm(new Request('https://preview.invalid',{method:'POST',headers:{'Content-Type':'multipart/form-data; boundary=x','Content-Length':String(MAX_PHOTO_BYTES+20000)},body:'x'})),RangeError);
  const stream=new ReadableStream({start(){}});await assert.rejects(photoForm(new Request('https://preview.invalid',{method:'POST',headers:{'Content-Type':'multipart/form-data; boundary=x'},body:stream,duplex:'half'} as RequestInit),10),RangeError);
  const form=new FormData();form.append('title','one');form.append('title','two');await assert.rejects(photoForm(new Request('https://preview.invalid',{method:'POST',body:form})),RangeError);
});
test('durable CAS edits, attribution escaping, both roles, permission and replacement retention; replay cannot republish',async t=>{
  const f=await staffFixture();t.after(f.close);f.db.exec(photoBudgets());const m=memoryMedia();const photo=await inspectPhoto(pngPhoto());const fields=storyFields();
  const asset=await stagePhoto(f.port,m.bucket,'owner-fixture',ID,'preview',fields.operation,photo,NOW);
  const edit=testimonialEdit(fields,'preview');assert.equal(await saveTestimonial(f.port,'owner-fixture',ID,'preview',edit,asset,NOW),'saved');
  assert.equal(await mediaAsset(f.port,ID,asset,'preview',false),null);assert.ok(await mediaAsset(f.port,ID,asset,'preview',true));
  assert.throws(()=>testimonialEdit({...fields,visibility:'published'},'preview'),/permission/);
  assert.throws(()=>testimonialEdit({...fields,title:'x'.repeat(81)},'preview'));assert.throws(()=>testimonialEdit({...fields,body:'x'.repeat(501)},'preview'));
  const published=testimonialEdit({...storyFields(crypto.randomUUID(),1),visibility:'published',permission:'1',title:'<script>synthetic</script>'},'preview');
  assert.equal(await saveTestimonial(f.port,'admin-fixture',ID,'preview',published,asset,NOW+1),'saved');
  const rows=await testimonials(f.port,'preview',true);assert.equal(rows.length,1);assert.match(testimonialGallery(rows),/&lt;script&gt;/);assert.doesNotMatch(testimonialGallery(rows),/<script>synthetic/);
  assert.equal(await saveTestimonial(f.port,'owner-fixture',ID,'preview',{...edit,operation:crypto.randomUUID()},asset,NOW+2),'stale');
  const hidden={...published,operation:crypto.randomUUID(),version:2,visibility:'unpublished' as const};assert.equal(await saveTestimonial(f.port,'admin-fixture',ID,'preview',hidden,asset,NOW+3),'saved');
  assert.equal(await saveTestimonial(f.port,'admin-fixture',ID,'preview',published,asset,NOW+4),'saved');assert.equal(await mediaAsset(f.port,ID,asset,'preview',false),null);
  assert.equal((await testimonial(f.port,ID,'preview'))?.version,3);assert.equal(f.db.prepare('SELECT count(*) n FROM testimonial_revisions').get()?.n,3);
  f.db.prepare("UPDATE administrators SET enabled=0 WHERE id='admin-fixture'").run();await assert.rejects(saveTestimonial(f.port,'admin-fixture',ID,'preview',{...hidden,version:3,operation:crypto.randomUUID()},asset,NOW+5));assert.equal((await testimonial(f.port,ID,'preview'))?.version,3);
});
test('upload unknown outcome retains journal/storage, caps fresh/paused/total/media/A costs before PUT and safe same-key recovery',async t=>{
  const f=await staffFixture();t.after(f.close);f.db.exec(photoBudgets());const m=memoryMedia();const photo=await inspectPhoto(pngPhoto());
  for(const sql of ["UPDATE usage_budgets SET state='paused' WHERE id='intake-requests'","UPDATE usage_budgets SET fresh_until_at=0 WHERE id='media-r2-storage'","UPDATE usage_budgets SET used=100 WHERE id='media-r2-writes'","UPDATE usage_budgets SET used=3000000000 WHERE id='media-r2-storage'","UPDATE media_usage SET stored_bytes=2000000000 WHERE singleton=1"]){f.db.exec('SAVEPOINT bound');f.db.exec(sql);await assert.rejects(stagePhoto(f.port,m.bucket,'owner-fixture',ID,'preview',crypto.randomUUID(),photo,NOW));assert.equal(m.puts(),0);f.db.exec('ROLLBACK TO bound');f.db.exec('RELEASE bound');}
  const operation=crypto.randomUUID();m.fail();await assert.rejects(stagePhoto(f.port,m.bucket,'owner-fixture',ID,'preview',operation,photo,NOW));assert.equal(m.puts(),1);assert.equal(f.db.prepare('SELECT state FROM testimonial_uploads').get()?.state,'reserved');assert.equal(f.db.prepare('SELECT reserved_bytes FROM media_usage').get()?.reserved_bytes,photo.bytes.length);
  await assert.rejects(stagePhoto(f.port,m.bucket,'owner-fixture',ID,'preview',operation,photo,NOW+1),/recovery/);assert.equal(m.puts(),1);
  const recovery=crypto.randomUUID();assert.equal(await recoverPhoto(f.port,{...m.bucket,get:async key=>({size:photo.bytes.length,checksums:{sha256:Buffer.from(photo.checksum,'hex')},httpMetadata:{contentType:photo.mime},body:new ReadableStream({start(c){c.close();}}),key}) as R2ObjectBody},'owner-fixture','preview',operation,recovery,NOW+2),'stored');
  assert.equal(await recoverPhoto(f.port,m.bucket,'owner-fixture','preview',operation,recovery,NOW+3),'stored');assert.equal(m.puts(),1);assert.equal(f.db.prepare('SELECT reserved_bytes FROM media_usage').get()?.reserved_bytes,0);assert.equal(f.db.prepare('SELECT stored_bytes FROM media_usage').get()?.stored_bytes,photo.bytes.length);
});
test('recovery claim dispatches one GET per intent; enabled actor and late audit failure roll back asset/journal/storage settlement together',async t=>{
  const f=await staffFixture();t.after(f.close);f.db.exec(photoBudgets());const m=memoryMedia();const photo=await inspectPhoto(pngPhoto());m.fail();
  const upload=crypto.randomUUID();await assert.rejects(stagePhoto(f.port,m.bucket,'owner-fixture',ID,'preview',upload,photo,NOW));
  let reads=0;const bucket={...m.bucket,get:async()=>{reads++;return {size:photo.bytes.length,checksums:{sha256:Buffer.from(photo.checksum,'hex')},httpMetadata:{contentType:photo.mime},body:new ReadableStream({start(c){c.close();}})} as R2ObjectBody;}};
  f.db.exec("CREATE TRIGGER fixture_recovery_audit_failure BEFORE INSERT ON audit_entries WHEN NEW.action='testimonial.upload-recovery' BEGIN SELECT RAISE(ABORT,'late audit failure'); END");
  await assert.rejects(recoverPhoto(f.port,bucket,'owner-fixture','preview',upload,crypto.randomUUID(),NOW+1));
  assert.equal(f.db.prepare('SELECT count(*) n FROM assets').get()?.n,0);assert.equal(f.db.prepare('SELECT state FROM testimonial_uploads').get()?.state,'reserved');assert.equal(f.db.prepare('SELECT reserved_bytes FROM media_usage').get()?.reserved_bytes,photo.bytes.length);
  f.db.exec('DROP TRIGGER fixture_recovery_audit_failure');const operation=crypto.randomUUID();const before=reads;
  const results=await Promise.all([recoverPhoto(f.port,bucket,'owner-fixture','preview',upload,operation,NOW+2),recoverPhoto(f.port,bucket,'owner-fixture','preview',upload,operation,NOW+2)]);assert.ok(results.includes('stored'));assert.equal(reads-before,1);
  assert.equal(await recoverPhoto(f.port,bucket,'owner-fixture','preview',upload,operation,NOW+3),'stored');assert.equal(reads-before,1);
  await assert.rejects(recoverPhoto(f.port,bucket,'admin-fixture','preview',upload,operation,NOW+3),/different review/);
  f.db.exec("UPDATE administrators SET enabled=0 WHERE id='owner-fixture'");await assert.rejects(recoverPhoto(f.port,bucket,'owner-fixture','preview',upload,crypto.randomUUID(),NOW+4),/Administrator/);
  assert.equal(m.puts(),1);
});
test('finite binding deadlines retain unknown puts, never finalize late completion, and meter one recovery read per intent',async t=>{
  const f=await staffFixture();t.after(f.close);f.db.exec(photoBudgets());const photo=await inspectPhoto(pngPhoto());let puts=0,gets=0;let complete:((object:R2Object)=>void)|undefined;
  const bucket={put:()=>{puts++;return new Promise<R2Object>(resolve=>{complete=resolve;});},get:()=>{gets++;return new Promise<R2ObjectBody|null>(()=>{});}} as unknown as R2Bucket;
  const operation=crypto.randomUUID();await assert.rejects(stagePhoto(f.port,bucket,'owner-fixture',ID,'preview',operation,photo,NOW,5),/timed out/);
  complete!({key:'late'} as R2Object);await Promise.resolve();assert.equal(f.db.prepare('SELECT count(*) n FROM assets').get()?.n,0);assert.equal(f.db.prepare('SELECT state FROM testimonial_uploads').get()?.state,'reserved');
  const check=crypto.randomUUID();assert.equal(await recoverPhoto(f.port,bucket,'owner-fixture','preview',operation,check,NOW+1,5),'unknown');assert.equal(await recoverPhoto(f.port,bucket,'owner-fixture','preview',operation,check,NOW+2,5),'unknown');assert.equal(puts,1);assert.equal(gets,1);
  await assert.rejects(mediaDeadline(new Promise(()=>{}),5),/timed out/);
});
test('equal-timestamp gallery and workspace pagination retain every story; environments, demos and permission remain separate',async t=>{
  const f=await staffFixture();t.after(f.close);f.db.exec(photoBudgets());const m=memoryMedia();const fields=storyFields();const asset=await stagePhoto(f.port,m.bucket,'owner-fixture',ID,'preview',fields.operation,await inspectPhoto(pngPhoto()),NOW);
  await saveTestimonial(f.port,'owner-fixture',ID,'preview',testimonialEdit({...fields,visibility:'published',permission:'1'},'preview'),asset,NOW);
  for(let i=100;i<159;i++)f.db.prepare(`INSERT INTO content(id,kind,environment,title,body,settings_json,asset_id,visibility,permission_to_publish,is_demo,updated_by,created_at,updated_at) SELECT ?,'testimonial',environment,title,body,settings_json,asset_id,visibility,permission_to_publish,is_demo,updated_by,created_at,updated_at FROM content WHERE id=?`).run('00000000-0000-4000-8000-'+String(i).padStart(12,'0'),ID);
  for(const published of [true,false]){const first=await testimonials(f.port,'preview',published);const last=first.at(-1)!;const second=await testimonials(f.port,'preview',published,last.created_at,last.id);assert.equal(first.length,50);assert.equal(second.length,10);assert.equal(new Set([...first,...second].map(r=>r.id)).size,60);}
  assert.equal((await testimonials(f.port,'live',true)).length,0);
  f.db.prepare('UPDATE content SET is_demo=1 WHERE id=?').run(ID);assert.equal((await testimonials(f.port,'preview',true,NOW+1,ID)).some(r=>r.id===ID),false);
  assert.throws(()=>testimonialEdit({...fields,demo:'1',visibility:'published',permission:'1'},'live'),/Demo/);
});
test('production HTTP auth/CSRF, private draft preview, one read GET/no read HEAD, replace/unpublish revoke old URLs and preserve stale drafts',async t=>{
  const f=await staffFixture();t.after(f.close);f.db.exec(photoBudgets());const m=memoryMedia();const env={...staffEnv,MEDIA:m.bucket as R2Bucket};const owner=await f.login();const cooper=await f.login(staffEnv.GOOGLE_COOPER_SUBJECT!);const route=(req:Request)=>testimonialRoute(req,env,f.deps);
  assert.equal((await route(staffRequest(`/guide/testimonials/${ID}`)))?.status,401);
  assert.equal((await route(multipart({...storyFields(),csrf:'wrong'},[pngPhoto()],owner.cookie)))?.status,403);assert.equal(m.puts(),0);
  const fields={...storyFields(),csrf:owner.csrf};assert.equal((await route(multipart(fields,[pngPhoto()],owner.cookie)))?.status,303);
  let current=(await testimonial(f.port,ID,'preview'))!;const first=current.asset_id!;const publicUrl=`/media/testimonials/${ID}/photo/${first}`;const privateUrl=`/guide/testimonials/${ID}/photo/${first}`;
  assert.equal((await route(staffRequest(publicUrl)))?.status,404);assert.equal((await route(staffRequest(privateUrl,owner.cookie)))?.status,200);assert.equal(m.gets(),1);
  const publish={...storyFields(crypto.randomUUID(),1),csrf:cooper.csrf,permission:'1',visibility:'published'};assert.equal((await route(multipart(publish,[],cooper.cookie)))?.status,303);
  assert.equal((await route(staffRequest(publicUrl)))?.status,200);assert.equal(m.gets(),2);assert.equal((await route(staffRequest(publicUrl,'','HEAD')))?.status,200);assert.equal(m.gets(),2);
  const replacement={...storyFields(crypto.randomUUID(),2),csrf:cooper.csrf,permission:'1',visibility:'published'};assert.equal((await route(multipart(replacement,[pngPhoto(2,2,50)],cooper.cookie)))?.status,303);assert.equal((await route(staffRequest(publicUrl)))?.status,404);
  const stale={...storyFields(crypto.randomUUID(),2),csrf:owner.csrf,title:'Preserved stale draft',visibility:'published',permission:'1'};const failed=await route(multipart(stale,[],owner.cookie));assert.equal(failed?.status,409);assert.match(await failed!.text(),/Preserved stale draft/);
  assert.equal((await route(multipart({...stale,review:'3'},[],owner.cookie)))?.status,303);current=(await testimonial(f.port,ID,'preview'))!;assert.notEqual(current.asset_id,first);const latest=current.asset_id!;
  const unpublish={...storyFields(crypto.randomUUID(),4),csrf:owner.csrf,visibility:'unpublished'};assert.equal((await route(multipart(unpublish,[],owner.cookie)))?.status,303);assert.equal((await route(staffRequest(`/media/testimonials/${ID}/photo/${latest}`)))?.status,404);
  assert.equal((await route(multipart(publish,[],cooper.cookie)))?.status,303);assert.equal((await testimonial(f.port,ID,'preview'))?.visibility,'unpublished');
  const editPage=await route(staffRequest(`/guide/testimonials/${ID}`,owner.cookie));assert.match(await editPage!.text(),/Current saved photo/);
  // Inject storage failures only after authentication and initial successful read.
  let reads=0;const failing:AtomicDatabase={batch:async()=>{throw new Error('write outage');},prepare:sql=>{const q=f.port.prepare(sql);if(sql.includes("SELECT * FROM content WHERE")){reads++;if(reads>1)throw new Error('read outage');}if(sql.includes('SELECT * FROM testimonial_uploads'))throw new Error('recovery read outage');return q;}};
  const failedFields={...storyFields(crypto.randomUUID(),5),csrf:owner.csrf,title:'Escaped <draft> survives outage'};
  const outage=await testimonialRoute(multipart(failedFields,[],owner.cookie),env,{...f.deps,db:failing});assert.equal(outage?.status,503);const html=await outage!.text();assert.match(html,/Escaped &lt;draft&gt; survives outage/);assert.match(html,new RegExp(failedFields.operation));
  const replaceStale={...storyFields(crypto.randomUUID(),4),csrf:owner.csrf,title:'Intentional replacement retained'};
  const replaceResponse=await route(multipart(replaceStale,[pngPhoto(2,2,99)],owner.cookie));assert.equal(replaceResponse?.status,409);const replaceHtml=await replaceResponse!.text();const staged=/name="staged" value="([a-f0-9-]+)"/.exec(replaceHtml)![1]!;assert.match(replaceHtml,/Verified replacement/);
  assert.equal((await route(multipart({...replaceStale,staged,review:'5'},[],owner.cookie)))?.status,303);assert.equal((await testimonial(f.port,ID,'preview'))?.asset_id,staged);
});
