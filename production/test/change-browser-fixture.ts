/** Disposable offline UI proof. Exact production routes/SQL and synthetic RSA identity only. Never imported into the production Worker. */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { staffFixture,staffEnv } from './staff-fixture.ts';
import { seedChange } from './change-fixture.ts';
import { APPROVAL_NOW as NOW,APPROVAL_SECRET } from './approval-fixture.ts';
import { customerRoute } from '../src/customer-http.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { staffRoute } from '../src/staff-http.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.mjs';
import { secureResponse } from '../src/http.ts';

const f=await staffFixture(NOW);const sample=await seedChange(f.port,NOW,NOW+3600000);
let subject=staffEnv.GOOGLE_COOPER_SUBJECT!;const noScript=true;let currentNow=process.env.CHANGE_FIXTURE_AFTER_START==='1'?NOW+7200000:NOW;f.db.exec(localBudgetSql(currentNow,0));
const controls=()=>`<h1>Offline change-intake fixture</h1><p>Synthetic data only. No provider requests, charges or messages.</p><p><a href="/guide/login">Synthetic staff sign-in</a> - <a href="/guide/requests/${sample.id}/changes">Staff change intake</a> - <a href="/private/full/${sample.id}">Customer full record</a><p>Synthetic private link for no-script paste: <code>${sample.link}</code></p> - <a href="/__fixture/cooper">Use Cooper identity</a> - <a href="/__fixture/tyson">Use Tyson identity</a> - <a href="/__fixture/after-start">Advance synthetic clock after start</a></p>`;
createServer(async(incoming,outgoing)=>{
 try {
  const url=new URL(incoming.url??'/','http://localhost:8788');const chunks:Buffer[]=[];let size=0;
  for await(const chunk of incoming){size+=chunk.length;if(size>65536)throw new Error('Bound');chunks.push(chunk);}
  const headers=new Headers();for(const[k,v]of Object.entries(incoming.headers))if(typeof v==='string')headers.set(k,v);
  const req=new Request(url,{method:incoming.method??'GET',headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})});let res:Response;
  if(url.pathname.startsWith('/__fixture/')) {
   if(url.pathname==='/__fixture/after-start'){currentNow=NOW+7200000;f.db.exec(localBudgetSql(currentNow,0));}
   if(url.pathname==='/__fixture/cooper')subject=staffEnv.GOOGLE_COOPER_SUBJECT!;
   if(url.pathname==='/__fixture/tyson')subject=staffEnv.GOOGLE_TYSON_SUBJECT!;
   res=new Response(controls(),{headers:{'Content-Type':'text/html; charset=utf-8'}});
  }else if(/^\/assets\/[a-zA-Z0-9_.-]+$/.test(url.pathname)) {
   res=new Response(readFileSync(new NodeURL('../public'+url.pathname,import.meta.url)),{headers:{'Content-Type':url.pathname.endsWith('.css')?'text/css':url.pathname.endsWith('.js')?'text/javascript':url.pathname.endsWith('.woff2')?'font/woff2':'image/jpeg'}});
  }else {
   const env={...staffEnv,CUSTOMER_ACCESS_SECRET:APPROVAL_SECRET};
   res=await customerRoute(req,env,f.port,currentNow)??await workspaceRoute(req,env,{...f.deps,now:currentNow})??await staffRoute(req,env,{...f.deps,now:currentNow})??new Response(controls(),{headers:{'Content-Type':'text/html; charset=utf-8'}});
   if(url.pathname==='/guide/login'&&res.status===200) {
    let body=await res.text();const nonce=/data-nonce="([a-f0-9]+)"/.exec(body)![1]!;const csrf=/data-csrf="([a-f0-9]+)"/.exec(body)![1]!;
    const credential=await f.issue(nonce,{sub:subject,iat:Math.floor(currentNow/1000),exp:Math.floor(currentNow/1000)+3600});
    body=body.replace('<script src="/assets/staff-auth.js" defer></script>','').replace('Loading Google sign-in…','Offline synthetic RSA identity.')
     .replace('</section>',`<form method="post" action="/guide/auth/google"><input type="hidden" name="nonce" value="${nonce}"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="credential" value="${credential}"><button>Sign in as ${subject===staffEnv.GOOGLE_TYSON_SUBJECT?'Tyson':'Cooper'} (offline RSA)</button></form></section>`);
    res=new Response(body,{status:res.status,headers:res.headers});
   }
  }
  res=secureResponse(res,req);if(noScript)res.headers.set('Content-Security-Policy',res.headers.get('Content-Security-Policy')!.replace("script-src 'self'","script-src 'none'"));
  outgoing.writeHead(res.status,{...Object.fromEntries(res.headers),'set-cookie':res.headers.getSetCookie()});outgoing.end(Buffer.from(await res.arrayBuffer()));
 }catch{outgoing.writeHead(500);outgoing.end('Offline fixture unavailable.');}
}).listen(8788,'127.0.0.1',()=>console.log('Offline change fixture http://localhost:8788/__fixture/status'));
