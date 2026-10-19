/** Disposable local browser harness: production handlers, synthetic RSA sessions,
 * SQLite and in-memory R2. Never imported by the Worker; no provider traffic. */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { staffFixture,staffEnv } from './staff-fixture.ts';
import { testimonialRoute } from '../src/testimonial-http.ts';
import { staffRoute } from '../src/staff-http.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { secureResponse } from '../src/http.ts';
import { inspectPhoto } from '../src/testimonial-images.ts';
import { saveTestimonial,stagePhoto,testimonialEdit,testimonials } from '../src/testimonials.ts';
import { testimonialGallery } from '../src/testimonial-view.ts';
import { renderPublicPage } from '../src/public-pages.ts';
import { jpegPhoto,memoryMedia,photoBudgets,PHOTO_NOW as NOW,pngPhoto,STORY_ID,storyFields } from './testimonial-fixture.ts';

const f=await staffFixture(NOW);f.db.exec(photoBudgets());const m=memoryMedia();const env={...staffEnv,MEDIA:m.bucket as R2Bucket};
const deps={...f.deps,now:NOW+100};
for(let i=1;i<=4;i++){
  const id=STORY_ID.slice(0,-1)+i;const fields={...storyFields(),title:i===3?'Private draft preview':'Offline fixture story '+i,body:'Synthetic story for local testing only. This is not a client review. Paired photo and transcript remain readable without JavaScript.',credit:i===1?'Representative Lake Athens photo; existing site credit and license apply.':'Synthetic test image created locally',alt:i===1?'Representative Lake Athens shoreline at sunrise':'Synthetic green and blue colored squares',visibility:i===3?'draft':'published',permission:'1',...(i===4?{demo:'1'}:{})};
  const asset=await stagePhoto(f.port,m.bucket,'owner-fixture',id,'preview',fields.operation,await inspectPhoto(i===1?jpegPhoto():pngPhoto()),NOW+i);
  await saveTestimonial(f.port,'owner-fixture',id,'preview',testimonialEdit(fields,'preview'),asset,NOW+i);
}
createServer(async(incoming,outgoing)=>{
 try{
  const url=new URL(incoming.url??'/','http://localhost:8788');const headers=new Headers();const chunks:Buffer[]=[];let length=0;
  for await(const chunk of incoming){length+=chunk.length;if(length>8500000)throw new Error('Bound');chunks.push(chunk);}
  for(const[k,v]of Object.entries(incoming.headers))if(typeof v==='string')headers.set(k,v);
  const request=new Request(url,{method:incoming.method??'GET',headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})});let response:Response;
  if(/^\/assets\/[a-zA-Z0-9_.-]+$/.test(url.pathname))response=new Response(readFileSync(new NodeURL('../public'+url.pathname,import.meta.url)),{headers:{'Content-Type':url.pathname.endsWith('.css')?'text/css':url.pathname.endsWith('.js')?'text/javascript':url.pathname.endsWith('.woff2')?'font/woff2':'image/jpeg'}});
  else if(url.pathname==='/testimonials'){
    const rows=await testimonials(f.port,'preview',true);const shown=url.searchParams.get('case')==='zero'?[]:url.searchParams.get('case')==='one'?rows.slice(0,1):rows;
    response=new Response(shown.length?testimonialGallery(shown):renderPublicPage('/testimonials'),{headers:{'Content-Type':'text/html; charset=utf-8'}});
  }else{
    response=await testimonialRoute(request,env,deps)??await workspaceRoute(request,env,deps)??await staffRoute(request,env,deps)??new Response('<h1>Offline testimonial fixture</h1><p>Synthetic stories only; no provider traffic.</p><a href="/guide/login">Synthetic sign-in</a>');
    if(url.pathname==='/guide/login'&&response.status===200){let body=await response.text();const nonce=/data-nonce="([a-f0-9]+)"/.exec(body)![1]!;const csrf=/data-csrf="([a-f0-9]+)"/.exec(body)![1]!;const credential=await f.issue(nonce);
      body=body.replace('<script src="/assets/staff-auth.js" defer></script>','').replace('Loading Google sign-in…','Offline synthetic RSA identity.').replace('</section>',`<form method="post" action="/guide/auth/google"><input type="hidden" name="nonce" value="${nonce}"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="credential" value="${credential}"><button>Sign in as Tyson (offline RSA)</button></form></section>`);response=new Response(body,{status:response.status,headers:response.headers});
    }
  }
  response=secureResponse(response,request);if(url.searchParams.has('noscript'))response.headers.set('Content-Security-Policy',response.headers.get('Content-Security-Policy')!.replace("script-src 'self'","script-src 'none'"));
  outgoing.writeHead(response.status,{...Object.fromEntries(response.headers),'set-cookie':response.headers.getSetCookie()});outgoing.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){console.error(error instanceof Error?error.message:'Fixture failure');outgoing.writeHead(500);outgoing.end('Offline fixture unavailable.');}
}).listen(8788,'127.0.0.1',()=>console.log('Offline testimonial fixture http://localhost:8788/guide/login; synthetic RSA, local storage, no providers'));
