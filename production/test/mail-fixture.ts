import { Resend, resendConfig } from '../src/resend.ts';
import { staffEnv } from './staff-fixture.ts';
import { createHmac } from 'node:crypto';
export const mailEnv={...staffEnv,RESEND_SANDBOX_ENABLED:'true',RESEND_API_KEY:'re_'+'synthetic'.repeat(4),
 RESEND_WEBHOOK_SECRET:'whsec_'+Buffer.from('synthetic-resend-webhook-secret-32').toString('base64'),
 RESEND_FROM:'trips@example.invalid',TYSON_ALERT_EMAIL:'tyson@example.invalid',RESEND_TEST_RECIPIENT:'delivered@resend.dev',MAIL_ORIGIN:'https://preview.invalid'};
export const mailConfig=resendConfig(mailEnv)!;
export const MAIL_ID='56761188-7520-42d8-8898-ff6fc54ce618';
export function syntheticResend(){
 const calls:{body:string;key:string}[]=[];let result:'sent'|'lost'|'rate'|'fail'='sent';let before:(()=>Promise<void>)|undefined;
 const resend=new Resend(mailConfig,async(url,init)=>{
  if(String(url)!=='https://api.resend.com/emails')throw new Error('Unexpected synthetic URL');
  calls.push({body:String(init?.body),key:new Headers(init?.headers).get('Idempotency-Key')!});await before?.();
  if(result==='lost')throw new Error('Synthetic response loss');
  if(result==='rate')return Response.json({name:'rate_limit_exceeded'},{status:429,headers:{'Retry-After':'300'}});
  if(result==='fail')return Response.json({name:'validation_error'},{status:422});
  return Response.json({id:MAIL_ID});
 });
 return {resend,calls,mode:(value:typeof result)=>{result=value;},before:(fn:()=>Promise<void>)=>{before=fn;}};
}
export function deliveryEvent(body:string,type:string,now:number,patch:Record<string,unknown>={}){
 const request=JSON.parse(body);return JSON.stringify({type,created_at:new Date(now).toISOString(),data:{email_id:MAIL_ID,from:request.from,
  to:request.to,subject:request.subject,tags:Object.fromEntries(request.tags.map((tag:{name:string;value:string})=>[tag.name,tag.value])),...patch}});
}
export function signedMail(raw:string,id:string,now:number){
 const timestamp=String(Math.floor(now/1000));const signature=createHmac('sha256',Buffer.from(mailConfig.webhookSecret.slice(6),'base64')).update(`${id}.${timestamp}.${raw}`).digest('base64');
 return new Headers({'svix-id':id,'svix-timestamp':timestamp,'svix-signature':`v1,${signature}`});
}
