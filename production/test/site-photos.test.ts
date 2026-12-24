import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applySitePhotos, mapPhotoSlots, photoSlots, savedPhotos, sitePhotoId } from '../src/site-photos.ts';
import { publicPaths, renderPublicPage } from '../src/public-pages.ts';
import { sitePhotoRoute } from '../src/site-photo-http.ts';
import { staffEnv, staffFixture, staffRequest } from './staff-fixture.ts';
import { memoryMedia, photoBudgets, pngPhoto } from './testimonial-fixture.ts';
import { testimonial } from '../src/testimonials.ts';
import type { MediaBucket } from '../src/testimonials.ts';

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
