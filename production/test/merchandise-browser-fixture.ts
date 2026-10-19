/** Offline browser-only port. Never imported by the Worker. Synthetic RSA and
 * provider responses. Licensed existing lake photo is visibly labeled layout
 * evidence, never an actual product/permission/fulfillment proof. */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { staffFixture,staffEnv } from './staff-fixture.ts';
import { staffRoute } from '../src/staff-http.ts';
import { merchandiseRoute } from '../src/merchandise-http.ts';
import { secureResponse } from '../src/http.ts';
import { saveFeature,refreshFeature,EXPIRE,FRESH } from '../src/merchandise.ts';
import { merchFields,merchPolicy,merchPhoto,merchBudgets,MERCH_NOW as NOW,MERCH_ID,squarePayload } from './merchandise-fixture.ts';
const f=await staffFixture(NOW);f.db.exec(merchBudgets());
await saveFeature(f.port,'owner-fixture',MERCH_ID,merchFields(),merchPolicy,NOW);
await refreshFeature(f.port,'owner-fixture',MERCH_ID,1,crypto.randomUUID(),merchPolicy,{enabled:true,retrieve:async()=>squarePayload()},NOW);
await saveFeature(f.port,'owner-fixture',MERCH_ID,{...merchFields(1),ready:'1'},merchPolicy,NOW+1);
await refreshFeature(f.port,'owner-fixture',MERCH_ID,2,crypto.randomUUID(),merchPolicy,{enabled:true,retrieve:async()=>squarePayload()},NOW+60000);
for(const i of [2,3]){
  const id=MERCH_ID.slice(0,-2)+String(22+i);const fields={...merchFields(),item:`ITEM_FIXTURE${i}`};const payload=squarePayload();payload.object.id=fields.item;payload.object.item_data.name+=` ${i}`;for(const v of payload.object.item_data.variations)v.item_variation_data.item_id=fields.item;
  await saveFeature(f.port,'owner-fixture',id,fields,merchPolicy,NOW);await refreshFeature(f.port,'owner-fixture',id,1,crypto.randomUUID(),merchPolicy,{enabled:true,retrieve:async()=>payload},NOW+60000);
}
createServer(async(incoming,outgoing)=>{
 try{
  const url=new URL(incoming.url??'/','http://localhost:8788');const chunks:Buffer[]=[];let length=0;for await(const chunk of incoming){length+=chunk.length;if(length>65536)throw new Error('Bounded fixture form');chunks.push(chunk);}
  const headers=new Headers();for(const[k,v]of Object.entries(incoming.headers))if(typeof v==='string')headers.set(k,v);
  const request=new Request(url,{method:incoming.method??'GET',headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})});let response:Response;
  const kind=url.searchParams.get('case')??'ready';const at=kind==='stale'?NOW+60000+FRESH:kind==='expired'?NOW+60000+EXPIRE:NOW+120000;
  f.db.exec(`UPDATE usage_budgets SET measured_at=${at},fresh_until_at=${at+300000}`);
  // Simulated transport failure uses the production stale boundary predicate.
  f.db.prepare('UPDATE merch_display_cache SET failed_at=?').run(kind==='stale'||kind==='expired'?at:null);
  const deps={...f.deps,now:at};const ports={policy:{...merchPolicy,fulfillmentProof:kind==='ready'},reader:{enabled:true,retrieve:async()=>squarePayload()}};
  if(/^\/assets\/[a-zA-Z0-9_.-]+$/.test(url.pathname))response=new Response(readFileSync(new NodeURL('../public'+url.pathname,import.meta.url)),{headers:{'Content-Type':url.pathname.endsWith('.css')?'text/css':url.pathname.endsWith('.js')?'text/javascript':url.pathname.endsWith('.woff2')?'font/woff2':url.pathname.endsWith('.png')?'image/png':'image/jpeg'}});
  else if(url.pathname==='/offline-photo.jpg')response=new Response(readFileSync(new NodeURL('../public/assets/lake-athens.jpg',import.meta.url)),{headers:{'Content-Type':'image/jpeg'}});
  else{
    const saved=f.db.prepare('SELECT id,featured FROM merch_features').all() as {id:string;featured:number}[];if(kind==='empty')f.db.exec('UPDATE merch_features SET featured=0');
    response=await merchandiseRoute(request,staffEnv,deps,ports)??await staffRoute(request,staffEnv,deps)??new Response('<a href="/merch">Offline merchandise fixture</a>');
    if(kind==='empty')for(const row of saved)f.db.prepare('UPDATE merch_features SET featured=? WHERE id=?').run(row.featured,row.id);
    if(url.pathname==='/guide/login'&&response.status===200){let body=await response.text();const nonce=/data-nonce="([a-f0-9]+)"/.exec(body)![1]!;const csrf=/data-csrf="([a-f0-9]+)"/.exec(body)![1]!;const credential=await f.issue(nonce);body=body.replace('<script src="/assets/staff-auth.js" defer></script>','').replace('Loading Google sign-in…','Offline synthetic RSA identity.').replace('</section>',`<form method="post" action="/guide/auth/google"><input type="hidden" name="nonce" value="${nonce}"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="credential" value="${credential}"><button>Sign in as Tyson (offline RSA)</button></form></section>`);response=new Response(body,{status:response.status,headers:response.headers});}
    if(response.headers.get('Content-Type')?.startsWith('text/html')){const body=(await response.text()).replaceAll(`src="${merchPhoto}"`,'src="/offline-photo.jpg"').replaceAll('Offline example shirt','Offline lake-photo layout fixture').replace('<main','<aside>OFFLINE FIXTURE ONLY. Licensed Lake Athens photograph demonstrates loaded images and layout; this is not merchandise, a real product approval, stock or fulfillment proof. Original site photo credits apply.</aside><main');response=new Response(body,{status:response.status,headers:response.headers});}
  }
  response=secureResponse(response,request);if(url.searchParams.has('noscript'))response.headers.set('Content-Security-Policy',response.headers.get('Content-Security-Policy')!.replace("script-src 'self'","script-src 'none'"));
  outgoing.writeHead(response.status,{...Object.fromEntries(response.headers),'set-cookie':response.headers.getSetCookie()});outgoing.end(Buffer.from(await response.arrayBuffer()));
 }catch{outgoing.writeHead(500);outgoing.end('Offline fixture unavailable.');}
}).listen(8788,'127.0.0.1',()=>console.log('Offline merch fixture http://localhost:8788/merch; production handlers, synthetic RSA/provider response; licensed lake layout photo only.'));
