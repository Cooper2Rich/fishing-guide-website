/** Disposable local native-form/RSA harness. The production graph never imports
 * this fixture, synthetic key material, SQLite or injected dependency ports. */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { staffFixture,staffEnv } from './staff-fixture.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { APPROVAL_NOW as NOW } from './approval-fixture.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { staffRoute } from '../src/staff-http.ts';
import { secureResponse } from '../src/http.ts';
import { Outbox } from '../src/storage/outbox.ts';

const f=await staffFixture(NOW);await setupCheckout(f.port);
for(const state of ['pending','sending','sent','delivered','bounced','failed','suppressed']){
 await new Outbox(f.port).enqueueStatement({id:`fixture-${state}`,inquiryId:'REQUEST-A',eventKey:`fixture-${state}`,recipientKey:'tyson',template:`staff-request-received (${state})`,payload:{}},NOW).run();
 await f.port.prepare('UPDATE outbox SET state=?,exception_code=?,attempts=1 WHERE id=?').bind(state,state==='bounced'?'delivery-bounced':state==='failed'?'reconcile-required':null,`fixture-${state}`).run();
}
createServer(async(incoming,outgoing)=>{
 try{
  const url=new URL(incoming.url??'/','http://localhost:8788');const headers=new Headers();const chunks:Buffer[]=[];let length=0;
  for await(const chunk of incoming){length+=chunk.length;if(length>16384)throw new Error('Bound');chunks.push(chunk);}
  for(const[k,v]of Object.entries(incoming.headers))if(typeof v==='string')headers.set(k,v);
  const request=new Request(url,{method:incoming.method??'GET',headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})});let response:Response;
  if(/^\/assets\/[a-zA-Z0-9_.-]+$/.test(url.pathname))response=new Response(readFileSync(new NodeURL('../public'+url.pathname,import.meta.url)),{headers:{'Content-Type':url.pathname.endsWith('.css')?'text/css':url.pathname.endsWith('.js')?'text/javascript':'image/jpeg'}});
  else{
   response=await workspaceRoute(request,staffEnv,f.deps)??await staffRoute(request,staffEnv,f.deps)??new Response('<h1>Offline mail fixture</h1><p>Synthetic data only. No provider sends.</p><a href="/guide/login">Synthetic sign-in</a>');
   if(url.pathname==='/guide/login'&&response.status===200){let body=await response.text();const nonce=/data-nonce="([a-f0-9]+)"/.exec(body)![1]!;const csrf=/data-csrf="([a-f0-9]+)"/.exec(body)![1]!;
    const credential=await f.issue(nonce);body=body.replace('<script src="/assets/staff-auth.js" defer></script>','').replace('Loading Google sign-in…','Offline synthetic RSA identity.')
     .replace('</section>',`<form method="post" action="/guide/auth/google"><input type="hidden" name="nonce" value="${nonce}"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="credential" value="${credential}"><button>Sign in as Tyson (offline RSA)</button></form></section>`);
    response=new Response(body,{status:response.status,headers:response.headers});
   }
  }
  response=secureResponse(response,request);response.headers.set('Content-Security-Policy',response.headers.get('Content-Security-Policy')!.replace("script-src 'self'","script-src 'none'"));
  outgoing.writeHead(response.status,{...Object.fromEntries(response.headers),'set-cookie':response.headers.getSetCookie()});outgoing.end(Buffer.from(await response.arrayBuffer()));
 }catch{outgoing.writeHead(500);outgoing.end('Offline fixture unavailable.');}
}).listen(8788,'127.0.0.1',()=>console.log('Offline mail fixture http://localhost:8788/guide/login (scripts blocked; provider disabled)'));
