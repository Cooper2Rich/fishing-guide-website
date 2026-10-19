import assert from 'node:assert/strict';
import { readFileSync,readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath,URL } from 'node:url';
import { getPlatformProxy,unstable_splitSqlQuery as splitSqlQuery } from 'wrangler';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { MailDelivery } from '../src/mail-delivery.ts';
import { verifyResendSignature,receiveResendEvent } from '../src/resend-webhook.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { APPROVAL_NOW as NOW,APPROVAL_SECRET } from './approval-fixture.ts';
import { syntheticResend,deliveryEvent,signedMail,mailConfig } from './mail-fixture.ts';

test('actual isolated D1 applies fresh/repeat migration ledger, serializes mail claims and signed early delivery with quota consumption',async t=>{
 process.env.WRANGLER_SEND_METRICS='false';process.env.CLOUDFLARE_CF_FETCH_ENABLED='false';
 const platform=await getPlatformProxy<{DB:D1Database}>({configPath:fileURLToPath(new URL('../wrangler.jsonc',import.meta.url)),environment:'preview',persist:false,remoteBindings:false,envFiles:[]});t.after(platform.dispose);
 const db=platform.env.DB;const port=atomicDatabaseForD1(db);const directory=new URL('../migrations/',import.meta.url);
 await db.prepare('CREATE TABLE fixture_migrations(name TEXT PRIMARY KEY NOT NULL)').run();let applied=0;
 const migrate=async()=>{for(const name of readdirSync(directory).filter(n=>n.endsWith('.sql')).sort()){
  if(await db.prepare('SELECT name FROM fixture_migrations WHERE name=?').bind(name).first())continue;
  await db.batch([...splitSqlQuery(readFileSync(new URL(name,directory),'utf8')).map(sql=>db.prepare(sql)),db.prepare('INSERT INTO fixture_migrations VALUES(?)').bind(name)]);applied++;
 }};
 const expected=readdirSync(directory).filter(n=>n.endsWith('.sql')).length;
 await migrate();assert.equal(applied,expected);await migrate();assert.equal(applied,expected);
 await setupCheckout(port);const p=syntheticResend();p.before(async()=>{
  const raw=deliveryEvent(p.calls[0]!.body,'email.delivered',NOW);const id='msg_d1_early';await verifyResendSignature(raw,signedMail(raw,id,NOW),mailConfig.webhookSecret,NOW);await receiveResendEvent(port,raw,id,NOW);
 });
 const delivery=new MailDelivery(port,p.resend,APPROVAL_SECRET,()=>NOW);await Promise.all([delivery.run(),delivery.run()]);
 assert.equal(p.calls.length,1);assert.equal((await db.prepare('SELECT state FROM outbox').first<{state:string}>())!.state,'delivered');
 assert.equal((await db.prepare("SELECT consumed_units FROM budget_reservations WHERE budget_id='intake-mail-day'").first<{consumed_units:number}>())!.consumed_units,1);
 assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});
