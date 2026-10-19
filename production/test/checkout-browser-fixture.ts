/** Disposable local UI harness. Production routes + exact SQL; synthetic Stripe
 * transport and RSA identities only. No Worker bypass flag or external request. */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { staffFixture, staffEnv } from './staff-fixture.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { APPROVAL_NOW as NOW, APPROVAL_SECRET } from './approval-fixture.ts';
import { customerRoute } from '../src/customer-http.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { staffRoute } from '../src/staff-http.ts';
import { secureResponse } from '../src/http.ts';
const f=await staffFixture(NOW);const s=await setupCheckout(f.port);let noScript=false;let handoff:unknown=null;
const controls=()=>`<h1>Offline checkout lifecycle fixture</h1><p>Synthetic provider only. No charges, mail or external navigation.</p>
 <p><a href="${s.link}">Stable private deposit link</a> · <a href="/guide/login">Synthetic staff sign-in</a></p>
 <p><a href="/__fixture/day2">Day two</a> · <a href="/__fixture/final">Prepare final</a> · <a href="/__fixture/last30">Last 29 minutes</a> · <a href="/__fixture/outage">Provider outage</a> · <a href="/__fixture/ready">Provider ready</a> · <a href="/__fixture/expire">Original deadline</a> · <a href="/__fixture/no-script">Block scripts</a></p>
 <pre>${JSON.stringify({clock:new Date(s.clock()).toISOString(),handoff,attempts:f.db.prepare('SELECT generation,state,native_expires_at FROM checkout_attempts ORDER BY generation').all(),lifecycle:f.db.prepare('SELECT exception_code,next_check_at FROM checkout_lifecycles').all(),hold:f.db.prepare("SELECT state,expires_at FROM calendar_allocations WHERE kind='hold'").all(),mail:f.db.prepare('SELECT count(*) n FROM outbox').get()},null,2)}</pre>`;
createServer(async(incoming,outgoing)=>{
 try {
 const url=new URL(incoming.url??'/','http://localhost:8788');const chunks:Buffer[]=[];let size=0;
 for await(const chunk of incoming){size+=chunk.length;if(size>65536)throw new Error('Bound');chunks.push(chunk);}
 const headers=new Headers();for(const [k,v]of Object.entries(incoming.headers))if(typeof v==='string')headers.set(k,v);
 const req=new Request(url,{method:incoming.method??'GET',headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})});let res:Response;
 if(url.pathname.startsWith('/__fixture/')){
   if(url.pathname==='/__fixture/day2')await s.move(NOW+25*3600000);
   if(url.pathname==='/__fixture/final'){await s.move(NOW+48*3600000+15*60000);await s.flow.recover();}
   if(url.pathname==='/__fixture/last30')await s.move(NOW+72*3600000-29*60000);
   if(url.pathname==='/__fixture/outage')s.provider.outage();
   if(url.pathname==='/__fixture/ready')s.provider.outage(false);
   if(url.pathname==='/__fixture/expire'){await s.move(NOW+72*3600000);await s.flow.recover();}
   if(url.pathname==='/__fixture/no-script')noScript=true;
   res=new Response(controls(),{headers:{'Content-Type':'text/html; charset=utf-8'}});
 }else if(/^\/assets\/[a-zA-Z0-9_.-]+$/.test(url.pathname)){
   res=new Response(readFileSync(new NodeURL('../public'+url.pathname,import.meta.url)),{headers:{'Content-Type':url.pathname.endsWith('.css')?'text/css':url.pathname.endsWith('.js')?'text/javascript':url.pathname.endsWith('.woff2')?'font/woff2':'image/jpeg'}});
 }else{
   const env={...staffEnv,CUSTOMER_ACCESS_SECRET:APPROVAL_SECRET};const deps={...f.deps,now:s.clock()};
   res=await customerRoute(req,env,f.port,s.clock(),s.provider.stripe,s.clock)??await workspaceRoute(req,env,deps,s.provider.stripe)??await staffRoute(req,env,deps)??new Response(controls(),{headers:{'Content-Type':'text/html; charset=utf-8'}});
   if(url.pathname==='/guide/login'&&res.status===200){
     let body=await res.text();const nonce=/data-nonce="([a-f0-9]+)"/.exec(body)![1]!;const csrf=/data-csrf="([a-f0-9]+)"/.exec(body)![1]!;
     const credential=await f.issue(nonce,{iat:Math.floor(s.clock()/1000),exp:Math.floor(s.clock()/1000)+3600});
     body=body.replace('<script src="/assets/staff-auth.js" defer></script>','').replace('Loading Google sign-in…','Offline synthetic RSA identity.')
       .replace('</section>',`<form method="post" action="/guide/auth/google"><input type="hidden" name="nonce" value="${nonce}"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="credential" value="${credential}"><button>Sign in as Tyson (offline RSA)</button></form></section>`);
     res=new Response(body,{status:res.status,headers:res.headers});
   }
   if(url.pathname.endsWith('/pay')){handoff={origin:headers.get('Origin'),site:headers.get('Sec-Fetch-Site'),status:res.status,location:res.headers.get('Location')};
     if(res.status===303)res=new Response('<h1>Offline Stripe handoff verified</h1><p>The application returned the verified Stripe-hosted session URL. This fixture prevented external navigation.</p><p><a href="/private/payment/REQUEST-A">Return to deposit summary</a></p>',{headers:{'Content-Type':'text/html; charset=utf-8'}});
   }
 }
 res=secureResponse(res,req);if(noScript)res.headers.set('Content-Security-Policy',res.headers.get('Content-Security-Policy')!.replace("script-src 'self'","script-src 'none'"));
 outgoing.writeHead(res.status,{...Object.fromEntries(res.headers),'set-cookie':res.headers.getSetCookie()});outgoing.end(Buffer.from(await res.arrayBuffer()));
 }catch{outgoing.writeHead(500);outgoing.end('Offline fixture unavailable.');}
}).listen(8788,'127.0.0.1',()=>console.log('Offline checkout fixture http://localhost:8788/__fixture/status'));
