/** Disposable offline UI proof. Production routes/SQL, synthetic RSA identity
 * and normalized events only. Never imported into the production Worker. */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { staffFixture,staffEnv } from './staff-fixture.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { APPROVAL_NOW as NOW,APPROVAL_SECRET } from './approval-fixture.ts';
import { customerRoute } from '../src/customer-http.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { staffRoute } from '../src/staff-http.ts';
import { secureResponse } from '../src/http.ts';
import { completion } from './deposit-fixture.ts';
import { receiveStripeEvent } from '../src/stripe-webhook.ts';
import { reconstructCustomerLink } from '../src/customer-access.ts';
const f=await staffFixture(NOW);const s=await setupCheckout(f.port,{selection:{kind:'fishing',species:'bass',lake:'cedar-creek',duration:'half-day',partySize:2}});
const issuance=f.db.prepare("SELECT l.id FROM customer_link_issuances l JOIN private_access p ON p.token_hash=l.token_hash WHERE p.scope='full-record'").get()!.id as string;
const link=await reconstructCustomerLink(f.port,APPROVAL_SECRET,issuance,NOW);let subject=staffEnv.GOOGLE_TYSON_SUBJECT!;let noScript=false;
const controls=()=>`<h1>Offline deposit and balance fixture</h1><p>Synthetic data only. No provider requests, charges, messages or external navigation.</p>
 <p><a href="${link}">Private full trip record</a> · <a href="/guide/login">Synthetic staff sign-in</a> · <a href="/guide/requests/REQUEST-A">Staff trip record</a></p>
 <p><a href="/__fixture/pending">Inject pending event</a> · <a href="/__fixture/paid">Inject verified paid event</a> · <a href="/__fixture/no-script">Block scripts</a> · <a href="/__fixture/cooper">Use Cooper identity</a> · <a href="/__fixture/tyson">Use Tyson identity</a></p>`;
createServer(async(incoming,outgoing)=>{
 try {
  const url=new URL(incoming.url??'/','http://localhost:8788');const chunks:Buffer[]=[];let size=0;
  for await(const chunk of incoming){size+=chunk.length;if(size>65536)throw new Error('Bound');chunks.push(chunk);}
  const headers=new Headers();for(const[k,v]of Object.entries(incoming.headers))if(typeof v==='string')headers.set(k,v);
  const req=new Request(url,{method:incoming.method??'GET',headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})});let res:Response;
  if(url.pathname.startsWith('/__fixture/')) {
   if(url.pathname==='/__fixture/pending')await receiveStripeEvent(f.port,completion([...s.provider.sessions.values()][0]!,'evt_browser_pending',NOW,{payment_status:'unpaid'}),NOW);
   if(url.pathname==='/__fixture/paid')await receiveStripeEvent(f.port,completion([...s.provider.sessions.values()][0]!,'evt_browser_paid',NOW),NOW);
   if(url.pathname==='/__fixture/no-script')noScript=true;
   if(url.pathname==='/__fixture/cooper')subject=staffEnv.GOOGLE_COOPER_SUBJECT!;
   if(url.pathname==='/__fixture/tyson')subject=staffEnv.GOOGLE_TYSON_SUBJECT!;
   res=new Response(controls(),{headers:{'Content-Type':'text/html; charset=utf-8'}});
  }else if(/^\/assets\/[a-zA-Z0-9_.-]+$/.test(url.pathname)) {
   res=new Response(readFileSync(new NodeURL('../public'+url.pathname,import.meta.url)),{headers:{'Content-Type':url.pathname.endsWith('.css')?'text/css':url.pathname.endsWith('.js')?'text/javascript':url.pathname.endsWith('.woff2')?'font/woff2':'image/jpeg'}});
  }else {
   const env={...staffEnv,CUSTOMER_ACCESS_SECRET:APPROVAL_SECRET};
   res=await customerRoute(req,env,f.port,NOW,s.provider.stripe,s.clock)??await workspaceRoute(req,env,{...f.deps,now:NOW},s.provider.stripe)??await staffRoute(req,env,{...f.deps,now:NOW})??new Response(controls(),{headers:{'Content-Type':'text/html; charset=utf-8'}});
   if(url.pathname==='/guide/login'&&res.status===200) {
    let body=await res.text();const nonce=/data-nonce="([a-f0-9]+)"/.exec(body)![1]!;const csrf=/data-csrf="([a-f0-9]+)"/.exec(body)![1]!;
    const credential=await f.issue(nonce,{sub:subject});
    body=body.replace('<script src="/assets/staff-auth.js" defer></script>','').replace('Loading Google sign-in…','Offline synthetic RSA identity.')
     .replace('</section>',`<form method="post" action="/guide/auth/google"><input type="hidden" name="nonce" value="${nonce}"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="credential" value="${credential}"><button>Sign in as ${subject===staffEnv.GOOGLE_TYSON_SUBJECT?'Tyson':'Cooper'} (offline RSA)</button></form></section>`);
    res=new Response(body,{status:res.status,headers:res.headers});
   }
  }
  res=secureResponse(res,req);if(noScript)res.headers.set('Content-Security-Policy',res.headers.get('Content-Security-Policy')!.replace("script-src 'self'","script-src 'none'"));
  outgoing.writeHead(res.status,{...Object.fromEntries(res.headers),'set-cookie':res.headers.getSetCookie()});outgoing.end(Buffer.from(await res.arrayBuffer()));
 }catch{outgoing.writeHead(500);outgoing.end('Offline fixture unavailable.');}
}).listen(8788,'127.0.0.1',()=>console.log('Offline deposit fixture http://localhost:8788/__fixture/status'));
