import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applySitePhotos, mapPhotoSlots, photoSlots, savedPhotos, sitePhotoId } from '../src/site-photos.ts';
import { publicPaths, renderPublicPage } from '../src/public-pages.ts';
import { sitePhotoRoute } from '../src/site-photo-http.ts';
import { staffEnv, staffFixture, staffRequest } from './staff-fixture.ts';
import { jpegPhoto, memoryMedia, photoBudgets, pngPhoto, STORY_ID, storyFields } from './testimonial-fixture.ts';
import { saveTestimonial, stagePhoto, testimonial, testimonialEdit } from '../src/testimonials.ts';
import { inspectPhoto } from '../src/testimonial-images.ts';
import { refreshFeature, saveFeature } from '../src/merchandise.ts';
import { merchFields, merchPolicy, MERCH_ID, squarePayload } from './merchandise-fixture.ts';
import worker from '../src/index.ts';
import type { MediaBucket } from '../src/testimonials.ts';
import { secureResponse } from '../src/http.ts';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { URL } from 'node:url';

function post(path: string, cookie: string, fields: Record<string,string>, photo?: Uint8Array, origin = 'https://preview.invalid') {
  const form = new FormData(); for (const [key,value] of Object.entries(fields)) form.set(key,value);
  if (photo) form.set('photo',new Blob([new Uint8Array(photo)],{type:'image/png'}),'photo.png');
  return new Request(`https://preview.invalid${path}`,{method:'POST',headers:{Cookie:cookie,Origin:origin},body:form});
}
test('every bundled image has an editor; page replacements are independent and branding is shared',()=>{
  assert.ok(photoSlots.length > 20); assert.equal(new Set(photoSlots.map(s=>s.key)).size,photoSlots.length);
  for (const path of publicPaths) {
    const html = renderPublicPage(path)!;
    let count = 0;
    mapPhotoSlots(html,path,(slot,tag)=>{assert.ok(photoSlots.some(s=>s.key===slot.key));count++;return tag;});
    assert.equal(count,(html.match(/<img\b/g) ?? []).length-(path==='/merch'?1:0),path);
  }
  assert.equal(photoSlots.filter(s=>s.key==='site-brand').length,1);
});
test('authenticated upload → live HTML/media → replacement → restore; stale writes cannot overwrite',async t=>{
  const f=await staffFixture();t.after(f.close);f.db.exec(photoBudgets());const media=memoryMedia();
  const env={...staffEnv,MEDIA:media.bucket as R2Bucket};const login=await f.login();
  const slot=photoSlots.find(s=>s.path==='/'&&s.key!=='site-brand')!;const path=`/guide/photos/${slot.key}`;
  assert.equal((await sitePhotoRoute(staffRequest('/guide/photos'),env,f.deps))?.status,401);
  assert.equal((await sitePhotoRoute(staffRequest('/guide/photos',login.cookie),env,f.deps))?.status,200);
  const fields={csrf:login.csrf,operation:crypto.randomUUID(),version:'0',action:'save',alt:'A <new> fishing photo',credit:'Tyson supplied',permission:'1'};
  assert.equal((await sitePhotoRoute(post(path,login.cookie,fields,pngPhoto(),'https://evil.invalid'),env,f.deps))?.status,403);
  assert.equal(media.puts(),0);
  assert.equal((await sitePhotoRoute(post(path,login.cookie,{...fields,permission:''},pngPhoto()),env,f.deps))?.status,400);
  assert.equal(media.puts(),0);
  assert.equal((await sitePhotoRoute(post(path,login.cookie,fields,pngPhoto()),env,f.deps))?.status,303);
  const id=await sitePhotoId(slot.key,'preview');const current=(await testimonial(f.port,id,'preview','page'))!;
  assert.equal(current.version,1);assert.equal(await testimonial(f.port,id,'preview'),null);
  const rows=await savedPhotos(f.port,'preview');assert.equal(rows.length,1);
  const html=applySitePhotos(renderPublicPage('/')!,'/',rows);
  assert.match(html,new RegExp(`/media/site-photos/${id}/${current.asset_id}`));assert.match(html,/A &lt;new&gt; fishing photo/);
  assert.equal(applySitePhotos(renderPublicPage('/lakes')!,'/lakes',rows),renderPublicPage('/lakes'));
  const url=`/media/site-photos/${id}/${current.asset_id}`;
  const served=await sitePhotoRoute(staffRequest(url),env,f.deps);assert.equal(served?.status,200);assert.equal(served?.headers.get('Content-Type'),'image/png');assert.ok((await served!.arrayBuffer()).byteLength);
  assert.equal((await sitePhotoRoute(staffRequest(url),{...env,APP_ENV:'live'},f.deps))?.status,404);
  assert.equal((await sitePhotoRoute(post(path,login.cookie,{...fields,operation:crypto.randomUUID()},pngPhoto()),env,f.deps))?.status,400);
  assert.equal(media.puts(),1);
  const next={...fields,operation:crypto.randomUUID(),version:'1',alt:'Second image'};
  assert.equal((await sitePhotoRoute(post(path,login.cookie,next,pngPhoto(3,3)),env,f.deps))?.status,303);
  assert.equal((await sitePhotoRoute(staffRequest(url),env,f.deps))?.status,404);
  const restore={csrf:login.csrf,operation:crypto.randomUUID(),version:'2',action:'restore'};
  assert.equal((await sitePhotoRoute(post(path,login.cookie,restore),env,f.deps))?.status,303);
  assert.equal(applySitePhotos(renderPublicPage('/')!,'/',await savedPhotos(f.port,'preview')),renderPublicPage('/'));
  assert.equal(f.db.prepare('SELECT count(*) n FROM testimonial_revisions WHERE content_id=?').get(id)?.n,3);
  assert.equal(media.puts(),2); assert.equal(media.objects.size,2);
});
test('branding replaces logo and favicon on all public pages; descriptions are escaped',async t=>{
  const f=await staffFixture();t.after(f.close);f.db.exec(photoBudgets());const m=memoryMedia();const login=await f.login();
  const env={...staffEnv,MEDIA:m.bucket as R2Bucket};
  const fields={csrf:login.csrf,operation:crypto.randomUUID(),version:'0',action:'save',alt:'New "logo"',credit:'Brand owner',permission:'1'};
  assert.equal((await sitePhotoRoute(post('/guide/photos/site-brand',login.cookie,fields,pngPhoto()),env,f.deps))?.status,303);
  const rows=await savedPhotos(f.port,'preview');
  for(const path of publicPaths){const html=applySitePhotos(renderPublicPage(path)!,path,rows);assert.doesNotMatch(html,/src="\/assets\/tyson-rich-outdoors-logo.png"/);assert.match(html,/<link rel="icon" href="\/media\/site-photos\//);assert.match(html,/New &quot;logo&quot;/);}
  const secured=secureResponse(new Response(''),staffRequest('/guide/photos/site-brand'));assert.match(secured.headers.get('Content-Security-Policy')!,/img-src 'self' blob:/);assert.doesNotMatch(secureResponse(new Response(''),staffRequest('/guide/requests')).headers.get('Content-Security-Policy')!,/blob:/);
});
test('failed save retains replacement and exposes recovery without sending another upload',async t=>{
  const f=await staffFixture();t.after(f.close);f.db.exec(photoBudgets());const m=memoryMedia();const login=await f.login();
  const env={...staffEnv,MEDIA:m.bucket as R2Bucket}; const slot=photoSlots.find(s=>s.path==='/'&&s.key!=='site-brand')!;const path=`/guide/photos/${slot.key}`;
  const fields={csrf:login.csrf,operation:crypto.randomUUID(),version:'0',action:'save',alt:'Fishing',credit:'Owner',permission:'1'};
  f.db.exec("CREATE TRIGGER reject_site_save BEFORE INSERT ON content WHEN NEW.kind='page' BEGIN SELECT RAISE(ABORT,'fixture'); END");
  const failed=await sitePhotoRoute(post(path,login.cookie,fields,pngPhoto()),env,f.deps);assert.equal(failed?.status,503);assert.match(await failed!.text(),/Use retained replacement/);
  assert.equal(m.puts(),1);f.db.exec('DROP TRIGGER reject_site_save');
  const row=f.db.prepare('SELECT asset_id FROM testimonial_uploads WHERE operation=?').get(fields.operation)!;
  assert.equal((await sitePhotoRoute(post(path,login.cookie,{...fields,staged:String(row.asset_id)}),env,f.deps))?.status,303);assert.equal(m.puts(),1);
  const editor=await sitePhotoRoute(staffRequest(`${path}?upload=${fields.operation}`,login.cookie),env,f.deps);assert.equal(editor?.status,200);
  assert.equal((await sitePhotoRoute(staffRequest(`${path}/photo/${row.asset_id}`),env,f.deps))?.status,401);
});

test('both staff roles publish independent locations through the production Worker, including booking and dynamic pages',async t=>{
  const now=Date.now();const f=await staffFixture(now);t.after(f.close);f.db.exec(photoBudgets(now));const m=memoryMedia();
  const env={...staffEnv,DB:f.port as unknown as D1Database,MEDIA:m.bucket as R2Bucket};
  // Fixture login verifies local RSA identities; the Worker then uses real cookies,
  // D1 adapter, route, persistence, rendering, security headers and media handler.
  for(const subject of [staffEnv.GOOGLE_TYSON_SUBJECT!,staffEnv.GOOGLE_COOPER_SUBJECT!]){
    const login=await f.login(subject);
    assert.equal((await worker.fetch(staffRequest('/guide/photos',login.cookie),env)).status,200);
    for(const path of ['/','/book-a-trip/half-day','/testimonials']){
      const slot=photoSlots.find(s=>s.path===path&&s.key!=='site-brand')!;
      assert.ok(slot,`${path} has a page image`);
      const id=await sitePhotoId(slot.key,'preview');const current=await testimonial(f.port,id,'preview','page');
      const fields={csrf:login.csrf,operation:crypto.randomUUID(),version:String(current?.version??0),action:'save',alt:`${subject} ${path}`,credit:'Local synthetic fixture',permission:'1'};
      const before=await Promise.all(publicPaths.map(async p=>[p,await (await worker.fetch(staffRequest(p),env)).text()] as const));
      assert.equal((await worker.fetch(post(`/guide/photos/${slot.key}`,login.cookie,fields,jpegPhoto()),env)).status,303);
      const row=(await testimonial(f.port,id,'preview','page'))!;
      const url=`/media/site-photos/${id}/${row.asset_id}`;
      const page=await worker.fetch(staffRequest(path),env);const html=await page.text();
      assert.match(html,new RegExp(url));assert.ok(html.includes(fields.alt));assert.match(html,/Local synthetic fixture/);
      assert.equal(page.headers.get('Cache-Control'),'private, no-store');
      const image=await worker.fetch(staffRequest(url),env);assert.equal(image.status,200);assert.equal(image.headers.get('Content-Type'),'image/jpeg');
      for(const [other,prior]of before)if(other!==path)assert.equal(await (await worker.fetch(staffRequest(other),env)).text(),prior,`changing ${path} preserves ${other}`);
      assert.equal((await worker.fetch(staffRequest(url),{...env,APP_ENV:'live'})).status,404);
      assert.equal((await worker.fetch(post(`/guide/photos/${slot.key}`,login.cookie,{csrf:login.csrf,operation:crypto.randomUUID(),version:String(row.version),action:'restore'}),env)).status,303);
      assert.equal((await worker.fetch(staffRequest(url),env)).status,404);
      const restored=await (await worker.fetch(staffRequest(path),env)).text();
      assert.ok(restored.includes(`src="${slot.src}"`));assert.ok(restored.includes(slot.alt.replaceAll('&','&amp;').replaceAll('"','&quot;')));
    }
  }
  assert.equal(m.objects.size,6,'restore retains every upload');
  assert.equal(f.db.prepare('SELECT count(*) n FROM testimonial_revisions').get()?.n,12);
});

test('page photo HTTP rejects unauthorized, forged, invalid and capacity-blocked uploads before any object write',async t=>{
  const f=await staffFixture();t.after(f.close);f.db.exec(photoBudgets());const m=memoryMedia();const login=await f.login();
  const env={...staffEnv,MEDIA:m.bucket as R2Bucket};const slot=photoSlots.find(s=>s.path==='/')!;const path=`/guide/photos/${slot.key}`;
  const fields={csrf:login.csrf,operation:crypto.randomUUID(),version:'0',action:'save',alt:'Synthetic image',permission:'1'};
  assert.equal((await sitePhotoRoute(post(path,'',fields,pngPhoto()),env,f.deps))?.status,401);
  assert.equal((await sitePhotoRoute(post(path,login.cookie,{...fields,csrf:'wrong'},pngPhoto()),env,f.deps))?.status,403);
  assert.equal((await sitePhotoRoute(post(path,login.cookie,fields,pngPhoto(),'null'),env,f.deps))?.status,403);
  for(const photo of [new Uint8Array(24),pngPhoto(5000,5000),new Uint8Array(8*1024*1024+1)]){
    assert.equal((await sitePhotoRoute(post(path,login.cookie,fields,photo),env,f.deps))?.status,400);
  }
  f.db.exec("UPDATE usage_budgets SET state='paused' WHERE id='media-r2-storage'");
  assert.equal((await sitePhotoRoute(post(path,login.cookie,fields,pngPhoto()),env,f.deps))?.status,503);
  assert.equal(m.puts(),0);assert.equal(f.db.prepare('SELECT count(*) n FROM testimonial_uploads').get()?.n,0);
});

test('production booking forms and populated testimonial/merchandise pages retain independent image editors',async t=>{
  const now=Date.now();const f=await staffFixture(now);t.after(f.close);f.db.exec(photoBudgets(now));const m=memoryMedia();const login=await f.login();
  const env={...staffEnv,DB:f.port as unknown as D1Database,MEDIA:m.bucket as R2Bucket,INTAKE_SECRET:'c'.repeat(64),SQUARE_STORE_ORIGIN:merchPolicy.origin,SQUARE_ONLINE_CHANNEL:merchPolicy.channel,SQUARE_CATALOG_ENABLED:'true',SQUARE_ACCESS_TOKEN:'synthetic-offline-fixture-only'};
  const story={...storyFields(),visibility:'published',permission:'1'};
  const storyAsset=await stagePhoto(f.port,m.bucket,'owner-fixture',STORY_ID,'preview',story.operation,await inspectPhoto(pngPhoto()),now);
  await saveTestimonial(f.port,'owner-fixture',STORY_ID,'preview',testimonialEdit(story,'preview'),storyAsset,now);
  await saveFeature(f.port,'owner-fixture',MERCH_ID,merchFields(),merchPolicy,now);
  assert.equal(await refreshFeature(f.port,'owner-fixture',MERCH_ID,1,crypto.randomUUID(),merchPolicy,{enabled:true,retrieve:async()=>squarePayload()},now),'refreshed');
  const imageTags=async(path:string)=>(await (await worker.fetch(staffRequest(path),env)).text()).match(/<img\b[^>]*>/g);
  const gallery=await imageTags('/testimonials'),merch=await imageTags('/merch');
  assert.ok(gallery?.some(tag=>tag.includes(`/media/testimonials/${STORY_ID}/photo/${storyAsset}`)));
  assert.ok(merch?.some(tag=>tag.includes('offline-actual-photo')));
  const path='/book-a-trip/half-day';const slot=photoSlots.find(s=>s.path===path)!;
  const editor=`/guide/photos/${slot.key}`;const fields={csrf:login.csrf,operation:crypto.randomUUID(),version:'0',action:'save',alt:'Booking form only',permission:'1'};
  assert.equal((await worker.fetch(post(editor,login.cookie,fields,pngPhoto()),env)).status,303);
  const html=await (await worker.fetch(staffRequest(path),env)).text();assert.match(html,/<form[^>]*method="post"/);assert.match(html,/alt="Booking form only"/);
  assert.deepEqual(await imageTags('/testimonials'),gallery);assert.deepEqual(await imageTags('/merch'),merch);
  assert.equal((await worker.fetch(staffRequest('/guide/testimonials',login.cookie),env)).status,200);
  assert.equal((await worker.fetch(staffRequest('/guide/featured',login.cookie),env)).status,200);
  assert.ok(!photoSlots.some(s=>s.path==='/merch'),'merchandise placeholders are not public page image locations');
});

test('concurrent administrators cannot overwrite a page image; losing upload remains recoverable',async t=>{
  const f=await staffFixture();t.after(f.close);f.db.exec(photoBudgets());const m=memoryMedia();
  const env={...staffEnv,MEDIA:m.bucket as R2Bucket};const a=await f.login();const b=await f.login(staffEnv.GOOGLE_COOPER_SUBJECT!);
  const slot=photoSlots.find(s=>s.path==='/')!;const path=`/guide/photos/${slot.key}`;
  const fields=(csrf:string)=>({csrf,operation:crypto.randomUUID(),version:'0',action:'save',alt:'Concurrent image',permission:'1'});
  const edits=[fields(a.csrf),fields(b.csrf)];
  const results=await Promise.all([sitePhotoRoute(post(path,a.cookie,edits[0]!,pngPhoto()),env,f.deps),sitePhotoRoute(post(path,b.cookie,edits[1]!,pngPhoto()),env,f.deps)]);
  assert.deepEqual(results.map(r=>r?.status).sort(),[303,400]);
  const id=await sitePhotoId(slot.key,'preview');assert.equal((await testimonial(f.port,id,'preview','page'))?.version,1);
  assert.equal(f.db.prepare('SELECT count(*) n FROM testimonial_revisions WHERE content_id=?').get(id)?.n,1);
  const loser=results.findIndex(r=>r?.status===400);const html=await results[loser]!.text();assert.match(html,/Use retained replacement/);
  assert.equal(f.db.prepare('SELECT count(*) n FROM testimonial_uploads WHERE state=\'stored\'').get()?.n,1);
});

test('unknown page upload retains reservation and supports checked same-key recovery with no duplicate PUT',async t=>{
  const f=await staffFixture();t.after(f.close);f.db.exec(photoBudgets());const login=await f.login();
  let puts=0,gets=0,available=false;let stored:Uint8Array|undefined;let options:R2PutOptions|undefined;
  const bucket={put:async(_key:string,bytes:Uint8Array,opts:R2PutOptions)=>{puts++;stored=bytes;options=opts;throw new Error('Acknowledgment lost');},
    get:async()=>{gets++;return available?{size:stored!.length,checksums:{sha256:Uint8Array.from(Buffer.from(String(options!.sha256),'hex')).buffer},httpMetadata:options!.httpMetadata,body:new ReadableStream({start(c){c.enqueue(stored);c.close();}})}:null;}} as unknown as MediaBucket;
  const env={...staffEnv,MEDIA:bucket as R2Bucket};const slot=photoSlots.find(s=>s.path==='/')!;const path=`/guide/photos/${slot.key}`;
  const fields={csrf:login.csrf,operation:crypto.randomUUID(),version:'0',action:'save',alt:'Recovered local photo',credit:'Synthetic fixture',permission:'1'};
  const failed=await sitePhotoRoute(post(path,login.cookie,fields,pngPhoto()),env,f.deps);assert.equal(failed?.status,503);assert.match(await failed!.text(),/Check retained upload/);
  assert.equal(f.db.prepare('SELECT state FROM testimonial_uploads WHERE operation=?').get(fields.operation)?.state,'reserved');
  const reserved=()=>f.db.prepare("SELECT reserved FROM usage_budgets WHERE id='media-r2-storage'").get()?.reserved;
  assert.equal(reserved(),pngPhoto().length);
  assert.equal((await sitePhotoRoute(post(path,login.cookie,fields,pngPhoto()),env,f.deps))?.status,400);assert.equal(puts,1);
  const recovery=`${path}/recover/${fields.operation}`;
  const unknown=await sitePhotoRoute(post(recovery,login.cookie,{csrf:login.csrf,operation:crypto.randomUUID()}),env,f.deps);
  assert.equal(unknown?.status,200);const unknownHtml=await unknown!.text();assert.match(unknownHtml,/remains unknown/);
  assert.ok(unknownHtml.includes(`href="${path}"`));assert.equal((await sitePhotoRoute(staffRequest(path,login.cookie),env,f.deps))?.status,200);assert.equal(reserved(),pngPhoto().length);
  available=true;const checked=await sitePhotoRoute(post(recovery,login.cookie,{csrf:login.csrf,operation:crypto.randomUUID()}),env,f.deps);
  assert.equal(checked?.status,200);assert.match(await checked!.text(),/Image recovered/);assert.equal(gets,2);assert.equal(puts,1);
  const row=f.db.prepare('SELECT asset_id,state FROM testimonial_uploads WHERE operation=?').get(fields.operation)!;assert.equal(row.state,'stored');assert.equal(reserved(),0);
  const editor=await sitePhotoRoute(staffRequest(`${path}?upload=${fields.operation}`,login.cookie),env,f.deps);assert.equal(editor?.status,200);assert.match(await editor!.text(),new RegExp(`name="staged" value="${row.asset_id}"`));
  assert.equal((await sitePhotoRoute(post(path,login.cookie,{...fields,staged:String(row.asset_id)}),env,f.deps))?.status,303);assert.equal(puts,1);
});

test('crop editor prepares the selected region as a PNG and submits through the native form',async()=>{
  type Event = { preventDefault(): void; submitter: object };
  class Control {
    value=''; hidden=false; textContent=''; files:File[]=[]; width=0; height=0;
    listeners:Record<string,(event:Event)=>unknown>={};
    addEventListener(name:string,listener:(event:Event)=>unknown){this.listeners[name]=listener;}
  }
  const selectors=['[type=file]','[data-crop-preview]','[data-crop-controls]','[data-photo-status]','[data-crop-shape]','[data-crop-zoom]','[data-crop-x]','[data-crop-y]'];
  const elements=Object.fromEntries(selectors.map(s=>[s,new Control()]));
  const element=(s:string)=>elements[s]!;
  let region:unknown[]=[];let requested=0;let mime='';
  const canvas=Object.assign(element('[data-crop-preview]'),{getContext:()=>({drawImage:(...args:unknown[])=>{region=args;}}),toBlob:(callback:(blob:Blob)=>void,type:string)=>{mime=type;callback(new Blob([pngPhoto()],{type}));}});
  const form=Object.assign(new Control(),{querySelector:(selector:string)=>element(selector),requestSubmit:(submitter:object)=>{requested++;return form.listeners.submit!({preventDefault(){},submitter});}});
  class Transfer { files:File[]=[];items={add:(file:File)=>this.files.push(file)}; }
  class PreviewImage { naturalWidth=400;naturalHeight=200;src='';decode(){return Promise.resolve();} }
  runInNewContext(readFileSync(new URL('../public/assets/site-photos.js',import.meta.url),'utf8'),{document:{querySelector:()=>form,createElement:()=>canvas},URL:{createObjectURL:()=> 'blob:fixture',revokeObjectURL(){}},Image:PreviewImage,DataTransfer:Transfer,File});
  const file=element('[type=file]');file.files=[new File([pngPhoto()],'source.png',{type:'image/png'})];
  let prevented=0;const event={preventDefault(){prevented++;},submitter:{}};
  await file.listeners.change!(event);
  await form.listeners.submit!(event);
  assert.equal(prevented,0,'an unchanged ready file uses the original native submit event');
  assert.equal(requested,0,'never reenter requestSubmit synchronously for an unchanged file');
  assert.equal(file.files[0]!.name,'source.png');
  element('[data-crop-shape]').value='1';element('[data-crop-zoom]').value='2';element('[data-crop-x]').value='1';
  element('[data-crop-y]').value='0.5';
  await form.listeners.submit!(event);
  assert.deepEqual(region.slice(1,5),[300,50,100,100]);assert.equal(canvas.width,100);assert.equal(canvas.height,100);
  assert.equal(mime,'image/png');assert.equal(file.files[0]!.name,'photo.png');assert.equal(requested,1);
});
