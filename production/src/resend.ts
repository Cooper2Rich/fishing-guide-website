import type { RuntimeEnv } from './env.ts';
import { boundedText, object } from './stripe.ts';

export type ResendConfig = Readonly<{ key: string; webhookSecret: string; from: string; tyson: string;
 testRecipient: string; origin: string }>;
export const mailbox = (value: unknown): value is string => typeof value === 'string' && value.length <= 254
 && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/.test(value);
const testRecipients = ['delivered@resend.dev','bounced@resend.dev','complained@resend.dev','suppressed@resend.dev'];
/** Live sending remains launch gated. Preview can ONLY address provider-owned
 * test inboxes, even when keys and a real guest address are present. */
export function resendConfig(env: RuntimeEnv): ResendConfig | null {
 if(env.APP_ENV!=='preview'||env.PROVIDER_MODE!=='disabled'||env.RESEND_SANDBOX_ENABLED!=='true'
  || !/^re_[A-Za-z0-9_]{16,200}$/.test(env.RESEND_API_KEY??'')
  || !/^whsec_[A-Za-z0-9+/]{16,200}={0,2}$/.test(env.RESEND_WEBHOOK_SECRET??'')
  || !mailbox(env.RESEND_FROM)||!mailbox(env.TYSON_ALERT_EMAIL)||!testRecipients.includes(env.RESEND_TEST_RECIPIENT??''))return null;
 try {const origin=new URL(env.MAIL_ORIGIN??'');
  if(origin.protocol!=='https:'||origin.origin!==env.MAIL_ORIGIN||origin.username||origin.password)return null;
  return {key:env.RESEND_API_KEY!,webhookSecret:env.RESEND_WEBHOOK_SECRET!,from:env.RESEND_FROM,tyson:env.TYSON_ALERT_EMAIL,
   testRecipient:env.RESEND_TEST_RECIPIENT!,origin:origin.origin};
 }catch{return null;}
}
export type SendResult = {kind:'sent';id:string}|{kind:'transient';retryAfter:number;code:string}|{kind:'permanent';code:string};
export const messageId=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
/** Current REST contract is unversioned POST /emails. No SDK retries, redirects,
 * caller supplied URL or raw provider payload escapes this adapter. */
export class Resend {
 readonly config:ResendConfig|null;private readonly transport:typeof fetch;
 constructor(config:ResendConfig|null,transport:typeof fetch=fetch.bind(globalThis)){this.config=config;this.transport=transport;}
 async send(body:string,key:string):Promise<SendResult>{
  if(!this.config)return {kind:'transient',retryAfter:60000,code:'provider-unavailable'};
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([(async():Promise<SendResult>=>{
   const parsed=object(JSON.parse(body));
   if(parsed.from!==this.config!.from||JSON.stringify(parsed.to)!==JSON.stringify([this.config!.testRecipient])
    || Object.keys(parsed).some(k=>!['from','to','subject','text','tags'].includes(k))||!/^mail-[a-f0-9-]{36}$/.test(key))return {kind:'permanent',code:'unsafe-mail-request'};
   const response=await this.transport('https://api.resend.com/emails',{method:'POST',body,headers:{Authorization:`Bearer ${this.config!.key}`,
    'Content-Type':'application/json','Idempotency-Key':key},redirect:'manual',signal:controller.signal});
   const raw=await boundedText(response.body,16384,controller.signal);let value:Record<string,unknown>={};
   try{value=object(JSON.parse(raw));}catch{if(response.ok)return {kind:'transient',retryAfter:60000,code:'provider-response-unknown'};}
   if(response.ok)return messageId(value.id)?{kind:'sent',id:value.id}:{kind:'transient',retryAfter:60000,code:'provider-response-unknown'};
   const header=response.headers.get('retry-after')??'';
   const retryAfter=/^\d{1,6}$/.test(header)?Math.max(1000,Math.min(Number(header)*1000,3600000)):60000;
   if(response.status===429)return {kind:'transient',retryAfter,code:'provider-rate-limit'};
   if(response.status>=500||response.status===408||response.status===409&&value.name==='concurrent_idempotent_requests')return {kind:'transient',retryAfter,code:'provider-transient'};
   return {kind:'permanent',code:response.status===409?'idempotency-mismatch':'provider-permanent'};
  })(),new Promise<SendResult>(resolve=>{timer=setTimeout(()=>{controller.abort();resolve({kind:'transient',retryAfter:60000,code:'provider-timeout'});},10000);})]);
  }catch{return {kind:'transient',retryAfter:60000,code:'provider-response-unknown'};}
  finally{clearTimeout(timer);}
 }
}
