import { Outbox } from '../src/storage/outbox.ts';
import { MailDelivery } from '../src/mail-delivery.ts';
import { Resend } from '../src/resend.ts';
/** Disposable offline browser fixture. No imports from the production Worker.
 * Uses production handlers and synthetic RSA identities; never calls providers. */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { staffFixture, staffEnv, STAFF_NOW as NOW } from './staff-fixture.ts';
import { seedWorkspace } from './workspace-fixture.ts';
import { staffRoute } from '../src/staff-http.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { secureResponse } from '../src/http.ts';
import { photoBudgets } from './testimonial-fixture.ts';
import { dailyBackup } from '../src/backups.ts';
import { backupBucket } from './backup-fixture.ts';
const f=await staffFixture();await seedWorkspace(f.port,NOW);f.db.exec(photoBudgets());await dailyBackup(f.port,backupBucket().bucket,NOW);
f.db.prepare('UPDATE inquiries SET name=?,notes=? WHERE id=?').run('=Synthetic CSV formula','@Synthetic note','PAGE-07');
createServer(async(incoming,outgoing)=>{
 try{
  const url=new URL(incoming.url??'/','http://localhost:8788');const chunks:Buffer[]=[];let length=0;for await(const chunk of incoming){length+=chunk.length;if(length>65536)throw new Error('Bounded fixture');chunks.push(chunk);}
  const headers=new Headers();for(const[k,v]of Object.entries(incoming.headers))if(typeof v==='string')headers.set(k,v);
  const request=new Request(url,{method:incoming.method??'GET',headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})});let response:Response;
  if(/^\/assets\/[a-zA-Z0-9_.-]+$/.test(url.pathname))response=new Response(readFileSync(new NodeURL('../public'+url.pathname,import.meta.url)),{headers:{'Content-Type':url.pathname.endsWith('.css')?'text/css':'text/javascript'}});
  else if(url.pathname==='/fixture/outage'){await new Outbox(f.port).enqueueStatement({id:'synthetic-outage',inquiryId:null,eventKey:'synthetic-outage',recipientKey:'tyson',template:'staff-alert',payload:{}},NOW).run();await new MailDelivery(f.port,new Resend(null),'synthetic',()=>NOW).run();response=new Response('Synthetic unavailable provider; no provider call');}
  else if(url.pathname==='/fixture/unknown'){f.db.exec("UPDATE usage_budgets SET state='unknown' WHERE id='intake-mail-day'");response=new Response('Synthetic unknown mail usage');}
  else if(url.pathname==='/fixture/lower'){f.db.exec("UPDATE usage_budgets SET limit_units=10,used=8 WHERE id='intake-requests'");response=new Response('Synthetic lower preview request budget');}
  else if(url.pathname==='/fixture/recover'){f.db.exec("UPDATE usage_budgets SET limit_units=100000,used=0,state='fresh',version=version+1 WHERE id='intake-requests'");response=new Response('Synthetic trusted account-wide recovery measurement, preserves reservations');}
  else if(url.pathname==='/fixture/failed'){f.db.prepare("UPDATE backup_manifests SET state='failed',exception_code='synthetic-unknown'").run();response=new Response('Synthetic failed backup');}
  else if(url.pathname==='/fixture/retention-failed'){f.db.prepare("INSERT INTO backup_alerts(singleton,state,updated_at) VALUES(1,'failed',?) ON CONFLICT(singleton) DO UPDATE SET state='failed'").run(NOW);response=new Response('Synthetic failed retention');}
  else if(url.pathname==='/fixture/isolated'){f.db.prepare("UPDATE recovery_control SET state='isolated'").run();response=new Response('Synthetic isolated recovery');}
  else if(url.pathname==='/fixture/stale'){f.db.prepare("UPDATE inquiries SET version=version+1,follow_up='Synthetic competing edit' WHERE id='PAGE-07'").run();response=new Response('Synthetic PAGE-07 version advanced. Return to the prior review to test stale confirmation.');}
  else if(url.pathname==='/fixture/old-signin'){f.db.prepare('UPDATE sessions SET authenticated_at=?').run(NOW-600001);response=new Response('Synthetic sessions now require recent sign-in.');}
  else{
   response=await workspaceRoute(request,staffEnv,f.deps)??await staffRoute(request,staffEnv,f.deps)??new Response('<a href="/guide/login">Offline privacy fixture login</a>');
   if(url.pathname==='/guide/login'&&response.status===200){let body=await response.text();const nonce=/data-nonce="([a-f0-9]+)"/.exec(body)![1]!;const csrf=/data-csrf="([a-f0-9]+)"/.exec(body)![1]!;const credential=await f.issue(nonce);body=body.replace('<script src="/assets/staff-auth.js" defer></script>','').replace('Loading Google sign-in…','Offline synthetic RSA identity.').replace('</section>',`<form method="post" action="/guide/auth/google"><input type="hidden" name="nonce" value="${nonce}"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="credential" value="${credential}"><button>Sign in as Tyson (offline RSA)</button></form></section>`);response=new Response(body,{status:response.status,headers:response.headers});}
  }
  if(response.headers.get('Content-Type')?.startsWith('text/html'))response=new Response((await response.text()).replace('<main','<aside>DISPOSABLE OFFLINE SYNTHETIC FIXTURE. No provider, customer or financial action.</aside><main'),{status:response.status,headers:response.headers});
  response=secureResponse(response,request);response.headers.set('Content-Security-Policy',response.headers.get('Content-Security-Policy')!.replace("script-src 'self'","script-src 'none'"));
  outgoing.writeHead(response.status,{...Object.fromEntries(response.headers),'set-cookie':response.headers.getSetCookie()});outgoing.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){console.error(error instanceof Error?error.message:'Fixture failed');outgoing.writeHead(500);outgoing.end('Offline fixture unavailable.');}
}).listen(8788,'127.0.0.1',()=>console.log('Disposable US025 offline fixture http://localhost:8788/guide/login; no script/provider calls.'));
