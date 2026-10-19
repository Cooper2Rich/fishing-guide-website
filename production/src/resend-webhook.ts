import type { RuntimeEnv } from './env.ts';
import type { AtomicDatabase } from './storage/repositories.ts';
import { atomicDatabaseForD1 } from './storage/repositories.ts';
import { boundedText, digest, object } from './stripe.ts';
import { messageId, resendConfig } from './resend.ts';
import { json } from './http.ts';

/** Svix signs the exact UTF-8 payload, including delivery ID and timestamp.
 * WebCrypto HMAC verify supplies constant-time signature comparison. */
export async function verifyResendSignature(raw:string,headers:Headers,secret:string,now:number):Promise<string>{
 const id=headers.get('svix-id')??'';const timestamp=headers.get('svix-timestamp')??'';const signatures=headers.get('svix-signature')??'';
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(id)||!/^\d{1,12}$/.test(timestamp)||Math.abs(now-Number(timestamp)*1000)>300000||signatures.length>1024)throw new Error('Invalid signature');
 const parts=signatures.split(' ');if(parts.length>8)throw new Error('Invalid signature');
 const bytes=Uint8Array.from(atob(secret.replace(/^whsec_/,'')),c=>c.charCodeAt(0));
 const key=await crypto.subtle.importKey('raw',bytes,{name:'HMAC',hash:'SHA-256'},false,['verify']);
 let valid=false;
 for(const part of parts){if(!/^v1,[A-Za-z0-9+/]{43}=$/.test(part))continue;
  valid=await crypto.subtle.verify('HMAC',key,Uint8Array.from(atob(part.slice(3)),c=>c.charCodeAt(0)),new TextEncoder().encode(`${id}.${timestamp}.${raw}`))||valid;
 }
 if(!valid)throw new Error('Invalid signature');return id;
}
/** Called ONLY after raw signature verification. Transactional identity matching
 * handles a signed event beating the POST response. Unmatched events retain no
 * body, addresses or private links, and cannot claim delivery. */
export async function receiveResendEvent(db:AtomicDatabase,raw:string,id:string,now:number):Promise<void>{
 const event=object(JSON.parse(raw));const data=object(event.data);const tags=data.tags===undefined?{}:object(data.tags);
 const types:Record<string,string>={'email.sent':'sent','email.delivered':'delivered','email.bounced':'bounced','email.failed':'failed',
  'email.complained':'bounced','email.suppressed':'failed'};
 const state=types[String(event.type)];if(!state)return;
 const occurred=typeof event.created_at==='string'?Date.parse(event.created_at):NaN;
 if(!messageId(data.email_id)||!Number.isSafeInteger(occurred)||occurred<0||occurred>now+300000)throw new Error('Invalid event');
 const correlation=typeof tags.intent==='string'&&/^[a-f0-9-]{36}$/.test(tags.intent)?tags.intent:null;
 const hash=await digest(raw);
 await db.batch([
  db.prepare(`INSERT INTO mail_delivery_events(id,payload_hash,message_id,correlation,outbox_id,state,occurred_at,received_at)
   SELECT ?,?,?,?,o.id,CASE WHEN o.id IS NULL THEN 'unmatched' ELSE ? END,?,?
   FROM (SELECT 1) LEFT JOIN mail_recipes r ON r.correlation=? AND r.first_dispatch_at IS NOT NULL AND r.first_dispatch_at<=?+1000
    AND json_extract(r.recipe_json,'$.from')=? AND json_extract(r.recipe_json,'$.subject')=?
    AND json_array(json_extract(r.recipe_json,'$.to'))=? AND ?='preview'
   LEFT JOIN outbox o ON o.id=r.outbox_id AND (o.provider_message_id IS NULL OR o.provider_message_id=?)
    AND NOT EXISTS(SELECT 1 FROM outbox other WHERE other.id<>o.id AND other.provider_message_id=?)
   ON CONFLICT(id) DO NOTHING`).bind(id,hash,data.email_id,correlation,state,occurred,now,correlation,occurred,
    typeof data.from==='string'?data.from:'',typeof data.subject==='string'?data.subject:'',JSON.stringify(data.to??null),String(tags.environment??''),data.email_id,data.email_id),
  db.prepare(`UPDATE outbox SET provider_message_id=COALESCE(provider_message_id,?),
   state=CASE WHEN state='bounced' OR ?='bounced' THEN 'bounced'
    WHEN state='delivered' OR ?='delivered' THEN 'delivered'
    WHEN state='failed' AND provider_message_id IS NOT NULL OR ?='failed' THEN 'failed' ELSE 'sent' END,
   exception_code=CASE WHEN state='bounced' OR ?='bounced' THEN 'delivery-bounced'
    WHEN state='delivered' OR ?='delivered' THEN NULL WHEN ?='failed' THEN 'delivery-failed'
    WHEN state='failed' AND provider_message_id IS NOT NULL THEN exception_code ELSE NULL END,
   lease_until_at=NULL,updated_at=?,version=version+1
   WHERE id IN(SELECT outbox_id FROM mail_delivery_events WHERE id=? AND payload_hash=? AND state<>'unmatched')
    AND (provider_message_id IS NULL OR provider_message_id=?)`).bind(data.email_id,state,state,state,state,state,state,now,id,hash,data.email_id),
 ]);
}
export async function resendWebhookRoute(request:Request,env:RuntimeEnv):Promise<Response|null>{
 if(new URL(request.url).pathname!=='/api/webhooks/resend')return null;
 if(request.method!=='POST')return json({error:'method_not_allowed'},405,{Allow:'POST'});
 const config=resendConfig(env);if(!config||!env.DB)return json({error:'unavailable'},503);
 const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
 try{const raw=await Promise.race([boundedText(request.body,16384,controller.signal),new Promise<never>((_,reject)=>{
  timer=setTimeout(()=>{controller.abort();reject(new Error('Timeout'));},5000);
 })]);
  const id=await verifyResendSignature(raw,request.headers,config.webhookSecret,Date.now());
  try{await receiveResendEvent(atomicDatabaseForD1(env.DB),raw,id,Date.now());}catch{return json({error:'event_storage_unavailable'},503);}
  return json({received:true});
 }catch{return json({error:'invalid_or_unavailable_event'},400);}finally{clearTimeout(timer);}
}
