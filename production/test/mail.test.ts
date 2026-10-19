import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './sqlite-fixture.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { paid,completion } from './deposit-fixture.ts';
import { receiveStripeEvent } from '../src/stripe-webhook.ts';
import { APPROVAL_NOW as NOW,APPROVAL_SECRET,seedApproval } from './approval-fixture.ts';
import { MailDelivery } from '../src/mail-delivery.ts';
import { Outbox } from '../src/storage/outbox.ts';
import type { OutboxRow } from '../src/storage/records.ts';
import { mailRecipe,mailBody,ObsoleteMail } from '../src/mail-messages.ts';
import { Resend,resendConfig } from '../src/resend.ts';
import { receiveResendEvent,verifyResendSignature,resendWebhookRoute } from '../src/resend-webhook.ts';
import { scheduleReminder,releaseMailEnvelope } from '../src/mail-schedule.ts';
import { deliveryEvent,mailConfig,mailEnv,MAIL_ID,signedMail,syntheticResend } from './mail-fixture.ts';
import { confirmPhone,savePhoneDraft } from '../src/phone.ts';
import { phoneFields } from './phone-fixture.ts';
import { approvalInput } from './approval-fixture.ts';
import { Approvals } from '../src/approval.ts';
import { moneySetup } from './change-money-fixture.ts';
import { resolveChange,refundResultStatements } from '../src/change-money.ts';
import { resumeMail } from '../src/mail-status.ts';

const row=(f:ReturnType<typeof fixture>,template='customer-approved-deposit')=>f.db.prepare('SELECT * FROM outbox WHERE template=?').get(template) as OutboxRow;
test('safe disabled configuration and preview test recipient gates cannot send to a real guest even with credentials',async()=>{
 assert.equal(resendConfig({...mailEnv,RESEND_TEST_RECIPIENT:'guest@example.com'}),null);
 assert.equal(resendConfig({...mailEnv,APP_ENV:'live'}),null);assert.equal(resendConfig({...mailEnv,RESEND_SANDBOX_ENABLED:'false'}),null);
 let calls=0;const disabled=new Resend(null,async()=>{calls++;return Response.json({id:MAIL_ID});});await disabled.send('{}','x');assert.equal(calls,0);
 const r=new Resend(mailConfig,async()=>{calls++;return Response.json({id:MAIL_ID});});
 assert.equal((await r.send(JSON.stringify({from:mailConfig.from,to:['guest@example.com'],text:'x'}),`mail-${crypto.randomUUID()}`)).kind,'permanent');assert.equal(calls,0);
 assert.equal((await resendWebhookRoute(new Request('https://preview.invalid/api/webhooks/resend',{method:'POST',body:'{}'}),mailEnv))?.status,503);
});
test('Tyson alone gets intake/recommendation alerts; unapproved customers, arbitrary recipients and header payloads cannot authorize email',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port,['REQUEST-A']);const outbox=new Outbox(f.port);
 for(const [key,template]of [['tyson','staff-request-received'],['customer:REQUEST-A','customer-approved-deposit'],['cooper','staff-request-received']] as const){
  await outbox.enqueueStatement({id:key,inquiryId:'REQUEST-A',eventKey:key,recipientKey:key,template,payload:{to:'attacker@example.com',cc:'cooper@example.com'}},NOW).run();
  const m=(await outbox.byEvent(key,key))!;
  if(key==='tyson'){const recipe=await mailRecipe(f.port,m,mailConfig,NOW);const body=JSON.parse(await mailBody(f.port,recipe,crypto.randomUUID(),APPROVAL_SECRET,NOW));
   assert.deepEqual(body.to,['delivered@resend.dev']);assert.equal(recipe.recipientHash.length,64);assert.equal(body.cc,undefined);assert.doesNotMatch(JSON.stringify(body),/attacker|cooper/);
  }else await assert.rejects(()=>mailRecipe(f.port,m,mailConfig,NOW),ObsoleteMail);
 }
 f.db.prepare("INSERT INTO inquiries(id,reference,intent_key,kind,name,email,details_json,created_at,received_at,updated_at) VALUES('REC','REC','REC','recommendation','Fixture','rec@example.invalid','{}',?,?,?)").run(NOW,NOW,NOW);
 await outbox.enqueueStatement({id:'recommendation',inquiryId:'REC',eventKey:'recommendation',recipientKey:'tyson',template:'staff-recommendation-received',payload:{}},NOW).run();
 assert.match((await mailRecipe(f.port,(await outbox.byEvent('recommendation','tyson'))!,mailConfig,NOW)).subject,/recommendation/);
});
test('initial approval freezes request, reconstructs separate scoped links, consumes existing quota envelope and never stores bearers',async t=>{
 const f=fixture();t.after(f.close);await setupCheckout(f.port);const p=syntheticResend();const delivery=new MailDelivery(f.port,p.resend,APPROVAL_SECRET,()=>NOW);
 await delivery.run();assert.equal(p.calls.length,1);const body=JSON.parse(p.calls[0]!.body);
 assert.match(body.text,/Full trip record.*\/private\/full\/REQUEST-A#[a-f0-9]{64}/);assert.match(body.text,/Payment only.*\/private\/payment\/REQUEST-A#[a-f0-9]{64}/);
 assert.equal(row(f).state,'sent');assert.deepEqual(body.to,['delivered@resend.dev']);
 const recipe=f.db.prepare('SELECT * FROM mail_recipes').get()!;assert.doesNotMatch(String(recipe.recipe_json),/#[a-f0-9]{64}|\/private\//);
 assert.equal(f.db.prepare("SELECT consumed_units FROM budget_reservations WHERE budget_id='intake-mail-day'").get()!.consumed_units,1);
 assert.equal(f.db.prepare("SELECT reserved FROM usage_budgets WHERE id='intake-mail-day'").get()!.reserved,29);
 assert.equal(f.db.prepare("SELECT used FROM usage_budgets WHERE id='intake-mail-day'").get()!.used,1);
 await delivery.run();assert.equal(p.calls.length,1);
});
test('lost response retries identical body/key; recipient changes and revoked links stop another attempt; unknown TTL never gets a new key',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);const p=syntheticResend();p.mode('lost');const delivery=new MailDelivery(f.port,p.resend,APPROVAL_SECRET,s.clock);
 await delivery.run();assert.equal(row(f).state,'pending');await s.move(NOW+60000);await delivery.run();assert.equal(p.calls.length,2);assert.deepEqual(p.calls[0],p.calls[1]);
 f.db.prepare("UPDATE inquiries SET email='changed@example.invalid' WHERE id='REQUEST-A'").run();await s.move(NOW+6*60000);await delivery.run();
 assert.equal(p.calls.length,2);assert.equal(row(f).exception_code,'reconcile-required');
 const g=fixture();t.after(g.close);const second=await setupCheckout(g.port);const q=syntheticResend();q.mode('lost');const d=new MailDelivery(g.port,q.resend,APPROVAL_SECRET,second.clock);await d.run();
 await second.move(NOW+86400001);await d.run();assert.equal(q.calls.length,1);assert.equal(row(g).exception_code,'reconcile-required');
});
test('signed receipt can beat send response; bounce dominates stale delivery/sent, collisions and foreign identity do not mutate status',async t=>{
 const f=fixture();t.after(f.close);await setupCheckout(f.port);const p=syntheticResend();
 const accept=async(raw:string,id:string)=>{const headers=signedMail(raw,id,NOW);await verifyResendSignature(raw,headers,mailConfig.webhookSecret,NOW);await receiveResendEvent(f.port,raw,id,NOW);};
 p.before(async()=>accept(deliveryEvent(p.calls[0]!.body,'email.delivered',NOW),'msg_early'));
 await new MailDelivery(f.port,p.resend,APPROVAL_SECRET,()=>NOW).run();assert.equal(row(f).state,'delivered');assert.equal(row(f).provider_message_id,MAIL_ID);
 const bounce=deliveryEvent(p.calls[0]!.body,'email.bounced',NOW);await accept(bounce,'msg_bounce');await accept(bounce,'msg_bounce');
 await accept(deliveryEvent(p.calls[0]!.body,'email.sent',NOW-1),'msg_stale');assert.equal(row(f).state,'bounced');
 await assert.rejects(()=>accept(deliveryEvent(p.calls[0]!.body,'email.delivered',NOW),'msg_bounce'),/collision/);assert.equal(row(f).state,'bounced');
 await accept(deliveryEvent(p.calls[0]!.body,'email.delivered',NOW,{to:['foreign@example.com']}),'msg_foreign');
 assert.equal(f.db.prepare("SELECT state FROM mail_delivery_events WHERE id='msg_foreign'").get()!.state,'unmatched');assert.equal(row(f).state,'bounced');
 await assert.rejects(()=>verifyResendSignature(bounce,signedMail(bounce,'msg_x',NOW),mailConfig.webhookSecret,NOW+300001));
 await assert.rejects(()=>verifyResendSignature(bounce+' ',signedMail(bounce,'msg_x',NOW),mailConfig.webhookSecret,NOW));
});
test('obsolete deposit is suppressed after verified payment; mail failures do not undo payment or reservation and resolved envelopes release unused headroom',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);await paid(f.port,s);const p=syntheticResend();p.mode('fail');const delivery=new MailDelivery(f.port,p.resend,APPROVAL_SECRET,s.clock);
 await delivery.run();await delivery.run();assert.equal(row(f).state,'suppressed');assert.equal(p.calls.length,1);assert.equal(row(f,'customer-payment-confirmed').state,'failed');
 assert.equal(f.db.prepare('SELECT state FROM payments').get()!.state,'succeeded');assert.equal(f.db.prepare("SELECT state FROM calendar_allocations WHERE kind='reservation'").get()!.state,'active');
 await releaseMailEnvelope(f.port);assert.equal(f.db.prepare("SELECT reserved FROM usage_budgets WHERE id='intake-mail-day'").get()!.reserved,0);
});
test('fresh BOTH quotas are atomic; rate-limit Retry-After and circuit stop provider fanout without extending retry window',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);const p=syntheticResend();const delivery=new MailDelivery(f.port,p.resend,APPROVAL_SECRET,s.clock);
 f.db.prepare("UPDATE usage_budgets SET state='stale' WHERE id='intake-mail-month'").run();await delivery.run();assert.equal(p.calls.length,0);
 assert.equal(f.db.prepare("SELECT consumed_units FROM budget_reservations WHERE budget_id='intake-mail-day'").get()!.consumed_units,0);
 await s.move(NOW+60000);p.mode('rate');await delivery.run();assert.equal(p.calls.length,1);assert.equal(row(f).next_attempt_at,NOW+6*60000);
 await delivery.run();assert.equal(p.calls.length,1);await s.move(NOW+6*60000);p.mode('fail');await delivery.run();assert.equal(p.calls.length,2);assert.equal(row(f).state,'failed');
 assert.equal(f.db.prepare('SELECT paused FROM mail_circuit').get()!.paused,1);
});
test('reminder is once at 24 elapsed hours with one minute grace; late/exact-point confirmations and overdue cron do not send',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);await paid(f.port,s);
 const due=s.input.start-86400000;await s.move(due);await scheduleReminder(f.port,due);await scheduleReminder(f.port,due);
 assert.equal(f.db.prepare("SELECT COUNT(*) n FROM outbox WHERE template='customer-trip-reminder'").get()!.n,1);
 const reminder=row(f,'customer-trip-reminder');assert.match((await mailRecipe(f.port,reminder,mailConfig,due)).subject,/tomorrow/);
 await assert.rejects(()=>mailRecipe(f.port,reminder,mailConfig,due+60000),ObsoleteMail);
 const g=fixture();t.after(g.close);const q=await setupCheckout(g.port,{start:NOW+30*3600000,end:NOW+31*3600000,deadline:NOW+10*3600000});
 await paid(g.port,q,'evt_late',NOW+5*3600000,NOW+6*3600000);await scheduleReminder(g.port,NOW+6*3600000);
 assert.equal(g.db.prepare("SELECT COUNT(*) n FROM outbox WHERE template='customer-trip-reminder'").get()!.n,0);
 const h=fixture();t.after(h.close);const z=await setupCheckout(h.port);await paid(h.port,z);await scheduleReminder(h.port,z.input.start-86400000+60000);
 assert.equal(h.db.prepare("SELECT COUNT(*) n FROM outbox WHERE template='customer-trip-reminder'").get()!.n,0);
});
test('phone confirmation queues only after Tyson confirms, with zero online payment credit and a separate reminder witness',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port,[]);const id=await savePhoneDraft(f.port,'admin-fixture',phoneFields(),NOW);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM outbox').get()!.n,0);const input=approvalInput({deadline:0});await confirmPhone(f.port,id,'owner-fixture',input,NOW);
 const recipe=await mailRecipe(f.port,row(f,'customer-phone-confirmed'),mailConfig,NOW);assert.match(recipe.text,/No online deposit payment/);
 assert.equal(recipe.paymentIssuance,null);assert.equal(f.db.prepare('SELECT confirmed_at FROM notification_schedule').get()!.confirmed_at,NOW);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM payments').get()!.n,0);
});
test('replacement uses its own confirmation witness and truthful transferred credit; refund messages survive later request workflow and pending becomes obsolete',async t=>{
 const f=fixture();t.after(f.close);const s=await moneySetup(f.port);const req=await s.request('reschedule');const edit=await s.edit(req.id,'transfer');
 const changedAt=NOW+3600000;await s.move(changedAt);f.db.prepare('UPDATE sessions SET last_seen_at=?').run(changedAt);
 await resolveChange(f.port,'REQUEST-A',s.actor,edit,changedAt);
 const replacement=row(f,'customer-change-approved');const recipe=await mailRecipe(f.port,replacement,mailConfig,changedAt);
 assert.match(recipe.text,/\$75.00 of your original deposit/);assert.equal(recipe.fullIssuance,null);assert.equal(recipe.paymentIssuance,null);
 const witness=f.db.prepare('SELECT * FROM notification_schedule WHERE approval_id=?').get(JSON.parse(replacement.payload_json).approval)!;
 assert.equal(witness.confirmed_at,changedAt);assert.equal(witness.due_at,edit.start-86400000);
 await assert.rejects(()=>mailRecipe(f.port,row(f,'customer-payment-confirmed'),mailConfig,NOW),ObsoleteMail);
 const g=fixture();t.after(g.close);const r=await moneySetup(g.port);const cancel=await r.request();const refund=await resolveChange(g.port,'REQUEST-A',r.actor,await r.edit(cancel.id,'refund'),NOW);
 assert.match((await mailRecipe(g.port,row(g,'customer-refund-pending'),mailConfig,NOW)).text,/pending and has not been verified/);
 await g.port.batch(refundResultStatements(g.port,refund,{id:'re_mail',payment:'pi_deposit_fixture',status:'succeeded',created:NOW},NOW));
 await assert.rejects(()=>mailRecipe(g.port,row(g,'customer-refund-pending'),mailConfig,NOW),ObsoleteMail);
 g.db.prepare("UPDATE inquiries SET business_state='requested' WHERE id='REQUEST-A'").run();
 assert.match((await mailRecipe(g.port,row(g,'customer-refund-succeeded'),mailConfig,NOW)).text,/full \$75 refund was verified/);
});
test('historical schedule/outbox backlogs do not starve a current reminder; scheduler submits only one provider request',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);await paid(f.port,s);
 // Disposable history fixtures, with retained immutable original payment and
 // approval. This isolates queue selection from provider/financial workflows.
 for(let n=1;n<=151;n++){
  const id=`history-${n}`;const start=n===151?s.input.start:NOW+86400000;
  f.db.prepare(`INSERT INTO approvals(id,inquiry_id,quote_id,revision,approved_by,operation_key,start_at,end_at,booking_deadline_at,arrangements_json,mode,created_at)
   SELECT ?,inquiry_id,quote_id,?,approved_by,?,?,?,NULL,arrangements_json,'phone',created_at FROM approvals WHERE revision=1`).run(id,n+1,id,start,start+3600000);
  f.db.prepare('INSERT INTO notification_schedule(approval_id,inquiry_id,confirmed_at,due_at) VALUES(?,?,?,?)').run(id,'REQUEST-A',NOW,start-86400000);
 }
 f.db.prepare("UPDATE calendar_allocations SET state='released' WHERE state='active'").run();
 f.db.prepare(`INSERT INTO calendar_allocations(id,resource,inquiry_id,approval_id,kind,state,start_at,end_at,operation_key,created_by,created_at)
  VALUES('fresh-slot','tyson','REQUEST-A','history-151','reservation','active',?,?,'fresh-slot','owner-fixture',?)`).run(s.input.start,s.input.end,NOW);
 const due=s.input.start-86400000;await s.move(due);await scheduleReminder(f.port,due);
 assert.equal(f.db.prepare("SELECT COUNT(*) n FROM notification_schedule WHERE handled=0 AND due_at<?").get(due)!.n,50);
 const reminder=row(f,'customer-trip-reminder');assert.equal(JSON.parse(reminder.payload_json).approval,'history-151');
 const p=syntheticResend();await new MailDelivery(f.port,p.resend,APPROVAL_SECRET,s.clock).run();assert.equal(p.calls.length,1);assert.match(p.calls[0]!.body,/Your trip is tomorrow/);
});
test('Chicago fall DST reminder is 24 elapsed hours, rather than the same wall-clock hour the previous day',async t=>{
 const f=fixture();t.after(f.close);await seedApproval(f.port,[]);const id=await savePhoneDraft(f.port,'admin-fixture',phoneFields(),NOW);
 const start=Date.parse('2026-11-01T08:00:00-06:00');await confirmPhone(f.port,id,'owner-fixture',approvalInput({deadline:0,start,end:start+3600000}),NOW);
 const schedule=f.db.prepare('SELECT due_at FROM notification_schedule').get()!;assert.equal(schedule.due_at,Date.parse('2026-10-31T09:00:00-05:00'));
 assert.equal(start-Number(schedule.due_at),86400000);
});
test('expired online approval queues one expiry event; reapproval consumes only its own envelope and releases the superseded envelope',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);await s.move(s.input.deadline+1000);await s.flow.run('REQUEST-A');
 assert.match((await mailRecipe(f.port,row(f,'customer-expired'),mailConfig,s.clock())).subject,/expired/);
 f.db.prepare("UPDATE inquiries SET business_state='requested' WHERE id='REQUEST-A'").run();
 const input=approvalInput({operation:crypto.randomUUID(),version:Number(f.db.prepare("SELECT version FROM inquiries WHERE id='REQUEST-A'").get()!.version),
  start:NOW+8*86400000,end:NOW+8*86400000+3600000,deadline:s.clock()+3600000});
 await new Approvals(f.port,s.provider.stripe,APPROVAL_SECRET,s.clock).approve('REQUEST-A','owner-fixture',input);
 const p=syntheticResend();const delivery=new MailDelivery(f.port,p.resend,APPROVAL_SECRET,s.clock);
 for(let n=0;n<3;n++)await delivery.run();assert.equal(p.calls.length,1);
 assert.equal(f.db.prepare("SELECT consumed_units FROM budget_reservations WHERE operation_key=? AND budget_id='intake-mail-day'").get(input.operation)!.consumed_units,1);
 await releaseMailEnvelope(f.port);
 assert.equal(f.db.prepare("SELECT state FROM budget_reservations WHERE operation_key=? AND budget_id='intake-mail-day'").get(s.input.operation)!.state,'released');
 assert.equal(f.db.prepare("SELECT state FROM budget_reservations WHERE operation_key=? AND budget_id='intake-mail-day'").get(input.operation)!.state,'reserved');
 assert.equal(f.db.prepare("SELECT reserved FROM usage_budgets WHERE id='intake-mail-day'").get()!.reserved,29);
});
test('operator circuit reset is enabled-admin, quota, version and receipt fenced; replay cannot clear a later failure',async t=>{
 const f=fixture();t.after(f.close);const s=await moneySetup(f.port);const fields={action:'resume-mail',operation:crypto.randomUUID(),version:'1'};
 await resumeMail(f.port,s.actor,fields,NOW);assert.equal(f.db.prepare('SELECT version FROM mail_circuit').get()!.version,2);
 f.db.prepare('UPDATE mail_circuit SET paused=1,failures=5,version=version+1').run();
 await resumeMail(f.port,s.actor,fields,NOW);assert.equal(f.db.prepare('SELECT paused FROM mail_circuit').get()!.paused,1);
 await assert.rejects(()=>resumeMail(f.port,s.actor,{...fields,operation:crypto.randomUUID()},NOW));
 f.db.prepare("UPDATE administrators SET enabled=0 WHERE id='owner-fixture'").run();
 await assert.rejects(()=>resumeMail(f.port,s.actor,{...fields,operation:crypto.randomUUID(),version:'3'},NOW));
 assert.equal(f.db.prepare('SELECT paused FROM mail_circuit').get()!.paused,1);
});
test('an open 72-hour hold consumes carried reservations after a fresh UTC day rollover without a second quota reservation',async t=>{
 const f=fixture();t.after(f.close);const s=await setupCheckout(f.port);await s.move(NOW+25*3600000);
 const reservation=f.db.prepare("SELECT created_at FROM budget_reservations WHERE operation_key=? AND budget_id='intake-mail-day'").get(s.input.operation)!;
 const budget=f.db.prepare("SELECT window_start_at FROM usage_budgets WHERE id='intake-mail-day'").get()!;
 assert.ok(Number(reservation.created_at)<Number(budget.window_start_at));
 // Initial full-record issuance has expired, so use a current critical payment
 // confirmation after the hold crosses midnight, not an obsolete approval link.
 await s.flow.run('REQUEST-A');await receiveStripeEvent(f.port,completion([...s.provider.sessions.values()].at(-1)!,'evt_rollover',s.clock()),s.clock());
 const p=syntheticResend();const delivery=new MailDelivery(f.port,p.resend,APPROVAL_SECRET,s.clock);
 await delivery.run();await delivery.run();assert.equal(p.calls.length,1);
 assert.equal(f.db.prepare("SELECT consumed_units FROM budget_reservations WHERE operation_key=? AND budget_id='intake-mail-day'").get(s.input.operation)!.consumed_units,1);
 assert.equal(f.db.prepare("SELECT COUNT(*) n FROM budget_reservations WHERE budget_id='intake-mail-day'").get()!.n,1);
 assert.equal(f.db.prepare("SELECT reserved FROM usage_budgets WHERE id='intake-mail-day'").get()!.reserved,29);
});
