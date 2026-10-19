import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApprovalQuote } from '../src/domain/quotes.ts';
import type { RequestQuote } from '../src/domain/quotes.ts';
import { collectExport, csvCell, reviewedExport, selectedExport } from '../src/record-export.ts';
import { deleteReviewedRecord, deletionBlock, deletionJob, replayDeletion, reviewDeletion } from '../src/record-privacy.ts';
import type { DeletionMarker } from '../src/record-privacy.ts';
import { requireAdmin } from '../src/staff-auth.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { approvedAccess } from '../src/customer-access.ts';
import { Outbox } from '../src/storage/outbox.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.mjs';
import { STAFF_NOW as NOW, staffEnv, staffFixture, staffRequest } from './staff-fixture.ts';
import { fixture } from './sqlite-fixture.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { paid } from './deposit-fixture.ts';
import { receiveStripeEvent } from '../src/stripe-webhook.ts';
import { secureResponse } from '../src/http.ts';
import { seedWorkspace } from './workspace-fixture.ts';

async function setup(){const f=await staffFixture();await seedWorkspace(f.port,NOW);f.db.exec(localBudgetSql(NOW,0));const s=await f.login();const actor=await requireAdmin(staffRequest('/guide',s.cookie),staffEnv,'',f.deps);return {...f,s,actor};}
const edit=()=>({operation:crypto.randomUUID(),version:1});
async function finish(f:Awaited<ReturnType<typeof setup>>,id:string,e=edit()){
 await reviewDeletion(f.port,id,f.actor,e,NOW);let done=false;let passes=0;
 while(!done&&passes++<100)done=await deleteReviewedRecord(f.port,id,f.actor,e,NOW);
 assert.equal(done,true);return e;
}
test('selected CSV scope is bounded and explicit; frozen quotes/arrangements/status/references/times included; secrets excluded and cells formula safe',async t=>{
 const f=await setup();t.after(f.close);
 f.db.prepare("UPDATE inquiries SET name=?,notes=?,details_json=json_set(details_json,'$.token','DO_NOT_EXPORT_SECRET','$.card','DO_NOT_EXPORT_CARD') WHERE id=?").run('  =HYPERLINK("bad")','\t@SUM(1)','TRIP-SAMPLE');
 f.db.prepare('UPDATE inquiries SET notes=? WHERE id=?').run('UNSELECTED_PERSONAL_NOTE','PAGE-01');
 const ids=selectedExport({stage:'review',ids:'TRIP-SAMPLE REC-SAMPLE',count:'2'});assert.deepEqual(ids,['REC-SAMPLE','TRIP-SAMPLE']);
 for(const fields of [{stage:'review',ids:'TRIP-SAMPLE',count:'2'},{stage:'review',ids:'TRIP-SAMPLE TRIP-SAMPLE',count:'2'},{stage:'download',ids:'TRIP-SAMPLE',count:'1',extra:'x'}])assert.throws(()=>selectedExport(fields));
 for(const ids of [[],Array(11).fill('x'),['TRIP-SAMPLE','TRIP-SAMPLE'],['bad id']])await assert.rejects(()=>collectExport(f.port,ids));
 const original=JSON.parse(String(f.db.prepare("SELECT snapshot_json FROM quotes WHERE id='sample-quote'").get()?.snapshot_json)) as RequestQuote;
 const quote=createApprovalQuote(original,2,original.breakdown.selection,original.breakdown.priceVersion,{date:'2026-10-26'});await f.repositories.insertQuote('export-revision','TRIP-SAMPLE',quote,'sample-quote',NOW+2);
 await f.repositories.records('approvals').insert({id:'export-approval',inquiry_id:'TRIP-SAMPLE',quote_id:'export-revision',revision:2,approved_by:f.actor.id,operation_key:'export-approval',start_at:NOW+86400000,end_at:NOW+90000000,booking_deadline_at:null,arrangements_json:JSON.stringify({meeting:'Synthetic dock',gear:'provided',personalGear:true,token:'DO_NOT_EXPORT_SECRET'}),mode:'phone',created_at:NOW+2});
 const exported=await reviewedExport(f.port,f.actor,['TRIP-SAMPLE'],null,NOW);assert.equal(exported.records,1);assert.equal(exported.rows,7);
 const grid=exported.csv.slice(1).trimEnd().split('\r\n').map(line=>[...line.matchAll(/"((?:""|[^"])*)"(?:,|$)/g)].map(m=>m[1]!.replaceAll('""','"')));const headers=grid[0]!;const data=grid.slice(1).map(row=>Object.fromEntries(headers.map((h,i)=>[h,row[i]])));const frozen=data.find(r=>r.quote_id==='export-revision'&&r.type==='quote')!;
 assert.equal(frozen.rate_bass_half,'30000');assert.equal(frozen.rate_bass_full,'65000');assert.equal(frozen.rate_extra_two,'20000');assert.equal(frozen.party_size,'4');assert.equal(frozen.lake,'cedar-creek');assert.equal(frozen.approved_date,'2026-10-26');assert.equal(frozen.price_version_id,'initial-2026-10-18');assert.equal(frozen.base_rate_key,'bassHalf');assert.equal(frozen.additional_anglers,'2');const arrangement=data.find(r=>r.approval_id==='export-approval')!;assert.equal(arrangement.meeting,'Synthetic dock');assert.equal(arrangement.gear,'provided');assert.equal(arrangement.personal_gear,'1');
 assert.match(exported.csv,/rate_bass_half/);assert.match(exported.csv,/30000/);assert.match(exported.csv,/sample-approval-quote/);assert.match(exported.csv,/50000/);assert.match(exported.csv,/confirmed/);assert.match(exported.csv,/sample-payment/);
 assert.doesNotMatch(exported.csv,/UNSELECTED_PERSONAL_NOTE|DO_NOT_EXPORT_SECRET|DO_NOT_EXPORT_CARD|token_hash|csrf_hash|payload_json|intent_key/);
 for(const text of ['=1','+1','-1','@SUM(1)','\t=1','\u0000+1','\u00a0@1'])assert.ok(csvCell(text).startsWith("\"'"));assert.equal(csvCell(-1),'"-1"');assert.equal(csvCell('ordinary'),'"ordinary"');
 const download=await reviewedExport(f.port,f.actor,['TRIP-SAMPLE'],exported.fingerprint,NOW);assert.equal(download.csv,exported.csv);
 f.db.prepare('UPDATE inquiries SET follow_up=?,version=version+1 WHERE id=?').run('changed after review','TRIP-SAMPLE');
 await assert.rejects(()=>reviewedExport(f.port,f.actor,['TRIP-SAMPLE'],exported.fingerprint,NOW),/changed after review/);
 await assert.rejects(()=>collectExport(f.port,['missing']),/scope changed/);
});
test('deletion requires recent current authentication and separate exact version/actor review; stale and late admission failure preserve all rows',async t=>{
 const f=await setup();t.after(f.close);const e=edit();
 await assert.rejects(()=>deleteReviewedRecord(f.port,'PAGE-01',f.actor,e,NOW));assert.ok(f.db.prepare('SELECT id FROM inquiries WHERE id=?').get('PAGE-01'));
 await reviewDeletion(f.port,'PAGE-01',f.actor,e,NOW);
 f.db.prepare('UPDATE inquiries SET version=version+1 WHERE id=?').run('PAGE-01');await assert.rejects(()=>deleteReviewedRecord(f.port,'PAGE-01',f.actor,e,NOW));assert.equal(await deletionJob(f.port,'PAGE-01'),null);
 const e2=edit();await reviewDeletion(f.port,'PAGE-02',f.actor,e2,NOW);f.db.prepare('UPDATE sessions SET revoked_at=? WHERE token_hash=?').run(NOW,f.actor.tokenHash);
 await assert.rejects(()=>deleteReviewedRecord(f.port,'PAGE-02',f.actor,e2,NOW));assert.equal(await deletionJob(f.port,'PAGE-02'),null);
 const old=await setup();t.after(old.close);await assert.rejects(()=>reviewDeletion(old.port,'PAGE-03',old.actor,edit(),NOW+600001));
});
test('large deletion drains bounded chunks, quarantines reads/edits/mail, unlinks recommendations without changing other personal data, and is idempotent',async t=>{
 const f=await setup();t.after(f.close);const e=edit();
 const insert=f.db.prepare("INSERT INTO audit_entries(id,actor_id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at) VALUES(?,NULL,'system',?,'synthetic',?,'{}',?)");
 for(let n=0;n<1205;n++)insert.run('large-'+n,'REC-SAMPLE','large-'+n,NOW);
 const other=f.db.prepare('SELECT name,email,notes FROM inquiries WHERE id=?').get('TRIP-SAMPLE');
 await reviewDeletion(f.port,'REC-SAMPLE',f.actor,e,NOW);
 assert.equal(await deleteReviewedRecord(f.port,'REC-SAMPLE',f.actor,e,NOW),false);
 await assert.rejects(()=>collectExport(f.port,['REC-SAMPLE']),/scope changed/);
 assert.throws(()=>f.db.prepare('UPDATE inquiries SET notes=? WHERE id=?').run('overwrite','REC-SAMPLE'),/quarantined/);
 assert.throws(()=>f.db.prepare("INSERT INTO audit_entries(id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at) VALUES('late','system','REC-SAMPLE','late','late','{}',0)").run(),/quarantined/);
 const blocked=(await workspaceRoute(staffRequest('/guide/requests/REC-SAMPLE',f.s.cookie),staffEnv,f.deps))!;assert.equal(blocked.status,409);assert.doesNotMatch(await blocked.text(),/Recommendation Sample/);
 await assert.rejects(()=>deleteReviewedRecord(f.port,'REC-SAMPLE',f.actor,{...e,operation:crypto.randomUUID()},NOW));
 let passes=1;while(await deletionJob(f.port,'REC-SAMPLE')){assert.equal(passes++<40,true);const before=Number(f.db.prepare('SELECT count(*) n FROM audit_entries WHERE inquiry_id=?').get('REC-SAMPLE')?.n);await deleteReviewedRecord(f.port,'REC-SAMPLE',f.actor,e,NOW);const after=Number(f.db.prepare('SELECT count(*) n FROM audit_entries WHERE inquiry_id=?').get('REC-SAMPLE')?.n);assert.ok(before-after<=400);}
 assert.ok(passes>10);assert.equal(f.db.prepare('SELECT id FROM inquiries WHERE id=?').get('REC-SAMPLE'),undefined);
 assert.deepEqual(f.db.prepare('SELECT name,email,notes FROM inquiries WHERE id=?').get('TRIP-SAMPLE'),other);assert.equal(f.db.prepare('SELECT source_recommendation_id s FROM inquiries WHERE id=?').get('TRIP-SAMPLE')?.s,null);
 assert.equal(await deleteReviewedRecord(f.port,'REC-SAMPLE',f.actor,e,NOW),true);assert.equal(f.db.prepare('SELECT count(*) n FROM deletion_markers').get()?.n,1);
 assert.equal(f.db.prepare("SELECT count(*) n FROM audit_entries WHERE action='record.deleted'").get()?.n,1);
 assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[]);
});
test('active work and uncertain finance block; a completed consumed manual deposit is eligible and admission survives deleting money witnesses',async t=>{
 const f=await setup();t.after(f.close);assert.match((await deletionBlock(f.port,'TRIP-SAMPLE',NOW))!,/active trip/);
 f.db.prepare("UPDATE inquiries SET business_state='completed',updated_at=?,version=version+1 WHERE id='TRIP-SAMPLE'").run(NOW+90000001);
 const later=NOW+90000002;f.db.exec(localBudgetSql(later,0));const s=await f.login(); // login timestamp fixture is NOW, use a fresh fixture session for later below
 f.db.prepare('UPDATE sessions SET authenticated_at=?,last_seen_at=?,expires_at=?,created_at=? WHERE token_hash=?').run(later,later,later+3600000,later,f.actor.tokenHash);
 assert.equal(await deletionBlock(f.port,'TRIP-SAMPLE',later),null);
 await f.repositories.records('payments').insert({id:'uncertain',inquiry_id:'TRIP-SAMPLE',checkout_id:null,provider:'manual',environment:'preview',provider_payment_id:null,provider_event_id:null,operation_key:'uncertain',kind:'balance',amount_cents:100,currency:'USD',state:'unknown',occurred_at:NOW,received_at:NOW,version:1});assert.ok(await deletionBlock(f.port,'TRIP-SAMPLE',later));f.db.prepare("DELETE FROM payments WHERE id='uncertain'").run();
 const e={...edit(),version:2};await reviewDeletion(f.port,'TRIP-SAMPLE',f.actor,e,later);let complete=false;for(let n=0;n<20&&!complete;n++)complete=await deleteReviewedRecord(f.port,'TRIP-SAMPLE',f.actor,e,later);assert.equal(complete,true);assert.equal(await approvedAccess(f.port,'TRIP-SAMPLE'),null);assert.equal((await new Outbox(f.port).due(later)).length,0);assert.ok(s);
});
test('late final audit failure rolls back the entire cleanup pass; revoked continuation cannot progress',async t=>{
 const f=await setup();t.after(f.close);const e=edit();await reviewDeletion(f.port,'PAGE-04',f.actor,e,NOW);await deleteReviewedRecord(f.port,'PAGE-04',f.actor,e,NOW);
 const job=await deletionJob(f.port,'PAGE-04');assert.ok(job);f.db.prepare('UPDATE sessions SET revoked_at=? WHERE token_hash=?').run(NOW,f.actor.tokenHash);await assert.rejects(()=>deleteReviewedRecord(f.port,'PAGE-04',f.actor,e,NOW));assert.deepEqual(await deletionJob(f.port,'PAGE-04'),job);
 f.db.prepare('UPDATE sessions SET revoked_at=NULL WHERE token_hash=?').run(f.actor.tokenHash);
 f.db.exec("CREATE TRIGGER fail_delete_audit BEFORE INSERT ON audit_entries WHEN NEW.action='record.deleted' BEGIN SELECT RAISE(ABORT,'late audit failure'); END");
 while((await deletionJob(f.port,'PAGE-04'))!.stage<28)await deleteReviewedRecord(f.port,'PAGE-04',f.actor,e,NOW);
 const before=await deletionJob(f.port,'PAGE-04');await assert.rejects(()=>deleteReviewedRecord(f.port,'PAGE-04',f.actor,e,NOW),/late audit failure/);assert.deepEqual(await deletionJob(f.port,'PAGE-04'),before);assert.ok(f.db.prepare('SELECT id FROM inquiries WHERE id=?').get('PAGE-04'));
 f.db.exec('DROP TRIGGER fail_delete_audit');assert.equal(await deleteReviewedRecord(f.port,'PAGE-04',f.actor,e,NOW),true);
});
test('trusted isolated restore reconciles an old active version then replays a large deletion incrementally; false provenance rejected',async t=>{
 const live=await setup();t.after(live.close);await finish(live,'PAGE-05');const marker=live.db.prepare('SELECT * FROM deletion_markers').get() as DeletionMarker;
 const restore=await setup();t.after(restore.close);restore.db.prepare("UPDATE inquiries SET business_state='confirmed' WHERE id='PAGE-05'").run();
 const audit=restore.db.prepare("INSERT INTO audit_entries(id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at) VALUES(?,'system','PAGE-05','fixture',?,'{}',?)");for(let i=0;i<1201;i++)audit.run('restore-'+i,'restore-'+i,NOW);
 const recovery={isolatedAndPaused:true,verifyCommitted:async(m:DeletionMarker)=>JSON.stringify({...m})===JSON.stringify({...marker}),reconcile:async()=>{restore.db.prepare("UPDATE inquiries SET business_state='requested',version=9 WHERE id='PAGE-05'").run();}};
 await assert.rejects(()=>replayDeletion(restore.port,marker,{...recovery,isolatedAndPaused:false},NOW));await assert.rejects(()=>replayDeletion(restore.port,{...marker,fingerprint:'a'.repeat(64)},recovery,NOW));
 let done=false;let n=0;while(!done&&n++<40)done=await replayDeletion(restore.port,marker,recovery,NOW);assert.equal(done,true);assert.equal(await replayDeletion(restore.port,marker,recovery,NOW),true);assert.deepEqual(restore.db.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('continuations fence current actor, revoked-session race and competing CAS; query envelopes stay below Free D1 limit',async t=>{
 const f=await setup();t.after(f.close);const e=edit();await reviewDeletion(f.port,'PAGE-06',f.actor,e,NOW);await deleteReviewedRecord(f.port,'PAGE-06',f.actor,e,NOW);
 const other=await f.login(staffEnv.GOOGLE_COOPER_SUBJECT);const actor=await requireAdmin(staffRequest('/guide',other.cookie),staffEnv,'',f.deps);
 await assert.rejects(()=>deleteReviewedRecord(f.port,'PAGE-06',actor,e,NOW),/conflicts/);
 const before=await deletionJob(f.port,'PAGE-06');assert.ok(before);
 const racing={prepare:f.port.prepare,batch:async(queries:Parameters<typeof f.port.batch>[0])=>{f.db.prepare('UPDATE sessions SET revoked_at=? WHERE token_hash=?').run(NOW,f.actor.tokenHash);return f.port.batch(queries);}};
 await assert.rejects(()=>deleteReviewedRecord(racing,'PAGE-06',f.actor,e,NOW));assert.deepEqual(await deletionJob(f.port,'PAGE-06'),before);f.db.prepare('UPDATE sessions SET revoked_at=NULL WHERE token_hash=?').run(f.actor.tokenHash);
 let statements=0;let maxBatch=0;let arrivals=0;let release:()=>void=()=>{};const gate=new Promise<void>(resolve=>{release=resolve;});const counted={prepare:(sql:string)=>{statements++;return f.port.prepare(sql);},batch:async(queries:Parameters<typeof f.port.batch>[0])=>{maxBatch=Math.max(maxBatch,queries.length);if(++arrivals===2)release();await gate;return f.port.batch(queries);}};
 const outcome=await Promise.allSettled([deleteReviewedRecord(counted,'PAGE-06',f.actor,e,NOW),deleteReviewedRecord(counted,'PAGE-06',f.actor,e,NOW)]);assert.equal(outcome.filter(o=>o.status==='fulfilled').length,1);assert.equal((await deletionJob(f.port,'PAGE-06'))?.passes,before.passes+1);assert.ok(maxBatch<=50);assert.ok(statements<=80);
 const plans=['SELECT 1 FROM quotes child WHERE child.original_quote_id=?','SELECT 1 FROM change_requests child WHERE child.guide_request_id=?'].map(sql=>JSON.stringify(f.db.prepare('EXPLAIN QUERY PLAN '+sql).all('x')));assert.match(plans[0]!,/quotes_original/);assert.match(plans[1]!,/changes_guide_reference/);
});

test('export refuses oversized row and byte scopes rather than truncating any selected history',async t=>{
 const f=await setup();t.after(f.close);const audit=f.db.prepare("INSERT INTO audit_entries(id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at) VALUES(?,'system','PAGE-08','fixture',?,'{}',?)");for(let i=0;i<1001;i++)audit.run('envelope-'+i,'envelope-'+i,NOW);await assert.rejects(()=>collectExport(f.port,['PAGE-08']),/1,000/);
 const text='x'.repeat(1900);for(let i=0;i<10;i++){const id='PAGE-'+String(i+10).padStart(2,'0');f.db.prepare('UPDATE inquiries SET name=?,email=?,phone=?,notes=?,follow_up=?,details_json=? WHERE id=?').run('n'.repeat(100),'e'.repeat(254),'p'.repeat(40),text,text,JSON.stringify({equipmentNotes:text,appointmentNotes:text,otherWater:text.repeat(60)}),id);}await assert.rejects(()=>collectExport(f.port,Array.from({length:10},(_,i)=>'PAGE-'+String(i+10).padStart(2,'0'))),/1 MB/);
});

test('completed verified Stripe history stays admitted after confirmation is drained before payment',async t=>{
 const f=fixture();t.after(f.close);const trip=await setupCheckout(f.port);const event=await paid(f.port,trip,'evt_delete_witness',trip.clock()+1000,trip.clock()+1000);const end=Number(f.db.prepare('SELECT end_at FROM approvals').get()?.end_at);const now=end+1;f.db.exec(localBudgetSql(now,0));f.db.prepare("UPDATE inquiries SET business_state='completed',updated_at=?,version=version+1 WHERE id='REQUEST-A'").run(now);
 const actor={id:'owner-fixture',role:'tyson',authenticatedAt:now,csrf:'b'.repeat(64),tokenHash:'a'.repeat(64)} as const;f.db.prepare('INSERT INTO sessions(token_hash,csrf_hash,administrator_id,created_at,authenticated_at,last_seen_at,expires_at) VALUES(?,?,?,?,?,?,?)').run(actor.tokenHash,'c'.repeat(64),actor.id,now,now,now,now+3600000);const e={operation:crypto.randomUUID(),version:Number(f.db.prepare('SELECT version FROM inquiries').get()?.version)};
 assert.equal(await deletionBlock(f.port,'REQUEST-A',now),null);await reviewDeletion(f.port,'REQUEST-A',actor,e,now);while((await deletionJob(f.port,'REQUEST-A'))?.stage!==8)await deleteReviewedRecord(f.port,'REQUEST-A',actor,e,now);assert.equal(f.db.prepare('SELECT count(*) n FROM deposit_confirmations').get()?.n,0);assert.ok(await deletionBlock(f.port,'REQUEST-A',now));let done=false;for(let i=0;i<20&&!done;i++)done=await deleteReviewedRecord(f.port,'REQUEST-A',actor,e,now);assert.equal(done,true);assert.equal(f.db.prepare('SELECT count(*) n FROM payments').get()?.n,0);assert.equal(f.db.prepare('SELECT count(*) n FROM quotes').get()?.n,0);assert.equal(await receiveStripeEvent(f.port,event.raw,now),'ignored');assert.equal(f.db.prepare('SELECT count(*) n FROM stripe_event_details').get()?.n,0);assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[]);
});
test('HTTP exports and deletion enforce authentication, CSRF, private headers, reviewed count and stale confirmation',async t=>{
 const f=await setup();t.after(f.close);for(const path of ['/guide/exports','/guide/requests/PAGE-09/delete'])assert.equal((await workspaceRoute(staffRequest(path),staffEnv,f.deps))?.status,401);
 const post=(path:string,fields:Record<string,string>,cookie=f.s.cookie)=>new Request('https://preview.invalid'+path,{method:'POST',headers:{Cookie:cookie,Origin:'https://preview.invalid','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)});
 assert.equal((await workspaceRoute(post('/guide/exports',{csrf:'bad',stage:'review',ids:'PAGE-09',count:'1'}),staffEnv,f.deps))?.status,403);
 const review=(await workspaceRoute(post('/guide/exports',{csrf:f.s.csrf,stage:'review',ids:'PAGE-09',count:'1'}),staffEnv,f.deps))!;const html=await review.text();const fingerprint=/name="fingerprint" value="([a-f0-9]+)"/.exec(html)![1]!;const request=post('/guide/exports',{csrf:f.s.csrf,stage:'download',ids:'PAGE-09',count:'1',fingerprint});const download=secureResponse((await workspaceRoute(request,staffEnv,f.deps))!,request);assert.equal(download.status,200);assert.match(download.headers.get('Content-Type')!,/text\/csv/);assert.equal(download.headers.get('Cache-Control'),'private, no-store');assert.equal(download.headers.get('X-Content-Type-Options'),'nosniff');assert.match(download.headers.get('Content-Disposition')!,/attachment/);assert.match(await download.text(),/PAGE-09/);
 const e=edit();const form={csrf:f.s.csrf,operation:e.operation,version:'1',stage:'review'};assert.equal((await workspaceRoute(post('/guide/requests/PAGE-09/delete',form),staffEnv,f.deps))?.status,200);f.db.prepare("UPDATE inquiries SET version=2 WHERE id='PAGE-09'").run();const stale=(await workspaceRoute(post('/guide/requests/PAGE-09/delete',{...form,stage:'confirm',confirm:'delete'}),staffEnv,f.deps))!;assert.equal(stale.status,409);assert.match(await stale.text(),/Record version.*changed/);assert.equal(await deletionJob(f.port,'PAGE-09'),null);
});
