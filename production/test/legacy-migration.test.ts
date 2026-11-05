import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, symlinkSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { backup, digest, dryRun, importSelected, inventory, properties, verifiedManifest } from '../scripts/legacy-migration.ts';
import type { Approval, Selection } from '../scripts/legacy-migration.ts';
import { calculateQuote } from '../src/domain/quotes.ts';
import { canSymlink, posixModes } from './platform.ts';
import type { PriceVersion } from '../src/domain/quotes.ts';

const story='11111111-1111-4111-8111-111111111111';
const demo='22222222-2222-4222-8222-222222222222';
const order='33333333-3333-4333-8333-333333333333';
const image='44444444-4444-4444-8444-444444444444.png';
const catalog='package.half-day.price=300\npackage.full-day.price=650\npackage.half-day.white-bass-hybrids.price=300\npackage.electronics-setup.price=200\nparty.extra-one=75\nparty.extra-two=200\n';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=','base64');
const selection: Selection={prices:true,stories:[{id:story,alt:'Synthetic image',credit:'Synthetic fixture',permission:true}],historicalOrders:[order]};
function fixture(t: { after: (fn:()=>void)=>void }) {
  const root=mkdtempSync(resolve(tmpdir(),'legacy-migration-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const source=resolve(root,'source');mkdirSync(source);mkdirSync(resolve(source,'uploads'));
  writeFileSync(resolve(source,'uploads',image),png);writeFileSync(resolve(source,'uploads','retained.bin'),'unreferenced original');
  writeFileSync(resolve(source,'site.properties'),`package.half-day.price=325\nmerch.ids=\ntestimonial.ids=${story},${demo}\ntestimonial.${story}.title=Fixture title\ntestimonial.${story}.transcript=A synthetic story.\ntestimonial.${story}.image=${image}\ntestimonial.${story}.published=true\ntestimonial.${demo}.placeholder=true\n`);
  writeFileSync(resolve(source,'orders.properties'),`order.ids=${order}\norder.${order}.checkout=55555555-5555-4555-8555-555555555555\norder.${order}.created=2026-10-01T12\\:00\\:00Z\norder.${order}.name=Synthetic Customer\norder.${order}.email=synthetic@example.invalid\norder.${order}.phone=9035550123\norder.${order}.notes=Fixture only\norder.${order}.status=Completed\norder.${order}.count=1\norder.${order}.line.0.id=66666666-6666-4666-8666-666666666666\norder.${order}.line.0.name=Archived fixture item\norder.${order}.line.0.cents=1234\norder.${order}.line.0.quantity=2\n`);
  const catalogPath=resolve(root,'catalog.properties');writeFileSync(catalogPath,catalog);
  const destination=resolve(root,'backup');const manifest=backup(source,catalogPath,destination);
  return {root,source,destination,manifest};
}
function approval(plan: Awaited<ReturnType<typeof dryRun>>,target: string): Approval{return {version:1,authority:'owner-standing-item26',scope:'isolated-private-staging',sourceSha256:plan.sourceSha256,planSha256:plan.planSha256,target};}

test('Java properties handle escaped keys/values, UTF8, Unicode, multiline continuations and duplicate override semantics',()=>{
  assert.deepEqual({...properties('#comment\na\\:b : hello\\nworld\nutf=é\\u0021\ncontinued=one\\\n  two\ndup=1\ndup=2\nspace\\ key=value\\=x\n')},{'a:b':'hello\nworld',utf:'é!',continued:'onetwo',dup:'2','space key':'value=x'});
  assert.throws(()=>properties('bad=\\u12x4'));
  assert.equal(properties('literal=\\\\u12x4')['literal'],'\\u12x4');
  assert.equal(properties('\\\n#continued=literal')['#continued'],'literal');
  assert.throws(()=>properties('continued=x\\'));
});

test('private backup preserves every byte and source, rejects links/missing data and detects later tampering',t=>{
  const f=fixture(t);assert.deepEqual(inventory(f.source),f.manifest.files);assert.equal(f.manifest.files.length,4);
  assert.deepEqual(verifiedManifest(f.destination),f.manifest);
  if(posixModes){assert.equal(statSync(f.destination).mode&0o777,0o700);assert.equal(statSync(resolve(f.destination,'manifest.json')).mode&0o777,0o600);}
  assert.throws(()=>backup(f.source,resolve(f.root,'catalog.properties'),f.destination));
  const before=inventory(f.source);assert.throws(()=>backup(f.source,resolve(f.root,'catalog.properties'),resolve(f.source,'nested-backup')));assert.deepEqual(inventory(f.source),before);
  assert.throws(()=>inventory(resolve(f.root,'absent')));
  writeFileSync(resolve(f.destination,'data/site.properties'),'changed');assert.throws(()=>verifiedManifest(f.destination));
  if(canSymlink){symlinkSync(resolve(f.root,'catalog.properties'),resolve(f.source,'linked'));assert.throws(()=>inventory(f.source));}
});

test('dry-run maps source overrides/defaults to production cents, reconciles stories/photos/orders and never promotes completed unpaid orders',async t=>{
  const f=fixture(t);const before=inventory(f.source);const plan=await dryRun(f.destination,selection);
  assert.deepEqual(plan.counts,{sourcePriceFields:6,selectedPriceFields:6,sourceStories:2,selectedStories:1,sourceOrders:1,selectedHistoricalOrders:1,sourceUploads:2,selectedPhotos:1});
  const prices=plan.records.find(r=>r.kind==='prices')!;
  const quote=calculateQuote({kind:'fishing',species:'bass',lake:'lake-athens',duration:'half-day',partySize:3},prices.data as PriceVersion);
  assert.equal(quote.totalCents,40000);assert.equal(quote.balanceCents,32500);
  assert.equal(prices.sourceRefs.filter(ref=>ref.startsWith('data/site.properties')).length,1);
  const legacy=plan.records.find(r=>r.kind==='historical-unpaid-order')!.data as {sourceStatus:string;financialState:string;fulfillment:string;messages:string;totalCents:number};
  assert.deepEqual([legacy.sourceStatus,legacy.financialState,legacy.fulfillment,legacy.messages,legacy.totalCents],['Completed','unpaid-unconfirmed','historical-only','suppressed',2468]);
  assert.equal((plan.records.find(r=>r.kind==='testimonial')!.data as {visibility:string}).visibility,'draft');
  assert.equal(plan.photos[0]!.sha256,digest(png));
  assert.equal(plan.exclusions.filter(e=>e.reason==='demo-placeholder-never-publish').length,1);
  assert.equal(plan.exclusions.filter(e=>e.reason==='unselected-or-unreferenced-upload-retained-in-backup').length,1);
  assert.equal(plan.volatileInquiries,'unavailable-historical-custody-unknown');
  assert.deepEqual(inventory(f.source),before);
  const unselected=await dryRun(f.destination,{prices:false,stories:[],historicalOrders:[]});assert.equal(unselected.records.length,0);assert.equal(unselected.exclusions.length,11);
});

test('implicit Java demo stories are explicitly excluded and absent order file is only zero available persisted rows',async t=>{
  const root=mkdtempSync(resolve(tmpdir(),'legacy-empty-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const source=resolve(root,'source');mkdirSync(source);writeFileSync(resolve(source,'site.properties'),'merch.ids=\n');
  const catalogPath=resolve(root,'catalog');writeFileSync(catalogPath,catalog);const directory=resolve(root,'backup');backup(source,catalogPath,directory);
  const plan=await dryRun(directory,{prices:true,stories:[],historicalOrders:[]});
  assert.equal(plan.records.length,1);assert.equal(plan.counts.sourceStories,2);assert.equal(plan.counts.sourceOrders,0);
  assert.deepEqual(plan.exclusions.map(e=>e.reason),['demo-placeholder-never-publish','demo-placeholder-never-publish']);
  assert.equal(plan.volatileInquiries,'unavailable-historical-custody-unknown');
  await assert.rejects(()=>dryRun(directory,{prices:true,stories:[{id:'b0a0c481-6914-4c2c-bd00-eaef47ec07b1',alt:'x',credit:'',permission:true}],historicalOrders:[]}));
});

test('an existing uploads-only source uses Java default settings without inventing records',async t=>{
  const root=mkdtempSync(resolve(tmpdir(),'legacy-no-settings-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const source=resolve(root,'source');mkdirSync(source);mkdirSync(resolve(source,'uploads'));writeFileSync(resolve(source,'uploads','retained.bin'),'original orphan');
  const catalogPath=resolve(root,'catalog');writeFileSync(catalogPath,catalog);const directory=resolve(root,'backup');backup(source,catalogPath,directory);
  const plan=await dryRun(directory,{prices:true,stories:[],historicalOrders:[]});assert.equal(plan.records.length,1);assert.equal(plan.counts.sourceStories,2);assert.equal(plan.counts.sourceOrders,0);assert.equal(plan.counts.sourceUploads,1);assert.equal(plan.exclusions.length,3);assert.ok(plan.records[0]!.sourceRefs.every(ref=>ref.startsWith('catalog.properties#')));assert.equal(inventory(source).length,1);
});

test('selected import is transactional/private, exact-replay idempotent and cannot alter source or target business records',async t=>{
  const f=fixture(t);const plan=await dryRun(f.destination,selection);const target=resolve(f.root,'isolated.sqlite');const review=approval(plan,target);
  const before=inventory(f.source);const first=await importSelected(f.destination,selection,review,f.root);assert.deepEqual(first,{state:'isolated',replay:false,records:3,photos:1,planSha256:plan.planSha256});
  const targetBytes=readFileSync(target);if(posixModes)assert.equal(statSync(target).mode&0o777,0o600);
  const replay=await importSelected(f.destination,selection,review,f.root);assert.equal(replay.replay,true);assert.deepEqual(readFileSync(target),targetBytes);
  const db=new DatabaseSync(target);const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(r=>r.name);
  assert.deepEqual(tables,['migration_photos','migration_receipt','migration_records']);
  assert.deepEqual(Buffer.from(db.prepare('SELECT body FROM migration_photos').get()!.body as Uint8Array),png);
  assert.equal(db.prepare('SELECT count(*) AS n FROM migration_records').get()!.n,3);
  db.prepare("UPDATE migration_records SET body_json='{}' WHERE kind='prices'").run();db.close();
  await assert.rejects(()=>importSelected(f.destination,selection,review,f.root));assert.deepEqual(inventory(f.source),before);
});

test('import rejects missing/stale approval, altered selection, unsafe target, nonempty targets and tampered photo before admission',async t=>{
  const f=fixture(t);const plan=await dryRun(f.destination,selection);const target=resolve(f.root,'isolated.sqlite');const review=approval(plan,target);
  for(const bad of [{...review,authority:'config-approved'},{...review,sourceSha256:'a'.repeat(64)},{...review,planSha256:'b'.repeat(64)},{...review,scope:'live'},{...review,target:resolve(f.root,'../outside.sqlite')},{...review,target:resolve(f.root,'source')},{...review,ownerApproved:true}])await assert.rejects(()=>importSelected(f.destination,selection,bad as Approval,f.root));
  await assert.rejects(()=>importSelected(f.destination,{...selection,historicalOrders:[]},review,f.root));
  const existing=new DatabaseSync(target);existing.exec('CREATE TABLE customers(name TEXT); INSERT INTO customers VALUES(\'keep\')');existing.close();const preserved=readFileSync(target);
  await assert.rejects(()=>importSelected(f.destination,selection,review,f.root));assert.deepEqual(readFileSync(target),preserved);
  if(canSymlink){const linked=resolve(f.root,'link.sqlite');symlinkSync(target,linked);await assert.rejects(()=>importSelected(f.destination,selection,{...review,target:linked},f.root));}
  writeFileSync(resolve(f.destination,'data/uploads',image),'tampered');await assert.rejects(()=>importSelected(f.destination,selection,review,f.root));
});

test('ambiguous selections, missing/invalid photos, out-of-range prices and invalid orders cannot form a selected import',async t=>{
  const f=fixture(t);
  await assert.rejects(()=>dryRun(f.destination,{...selection,historicalOrders:[order,order]}));
  await assert.rejects(()=>dryRun(f.destination,{...selection,stories:[{id:demo,alt:'demo',credit:'',permission:true}]}));
  await assert.rejects(()=>dryRun(f.destination,{...selection,stories:[{id:'77777777-7777-4777-8777-777777777777',alt:'absent',credit:'',permission:true}]}));
  writeFileSync(resolve(f.source,'uploads',image),'invalid image');backup(f.source,resolve(f.root,'catalog.properties'),resolve(f.root,'bad-photo'));await assert.rejects(()=>dryRun(resolve(f.root,'bad-photo'),selection));
  writeFileSync(resolve(f.source,'site.properties'),'package.half-day.price=1\nmerch.ids=\ntestimonial.ids=\n');backup(f.source,resolve(f.root,'catalog.properties'),resolve(f.root,'bad-price'));await assert.rejects(()=>dryRun(resolve(f.root,'bad-price'),{prices:true,stories:[],historicalOrders:[]}));
  writeFileSync(resolve(f.source,'site.properties'),'merch.ids=\ntestimonial.ids=\n');writeFileSync(resolve(f.source,'orders.properties'),`order.ids=${order}\norder.${order}.checkout=bad\n`);backup(f.source,resolve(f.root,'catalog.properties'),resolve(f.root,'bad-order'));await assert.rejects(()=>dryRun(resolve(f.root,'bad-order'),{prices:true,stories:[],historicalOrders:[order]}));
});

test('strict UTF8 refuses invalid source text while preserving original bytes',async t=>{
  const f=fixture(t);writeFileSync(resolve(f.source,'site.properties'),Buffer.from([0x61,0x3d,0xc3,0x28]));const before=inventory(f.source);const dest=resolve(f.root,'invalid-utf8');backup(f.source,resolve(f.root,'catalog.properties'),dest);await assert.rejects(()=>dryRun(dest,selection));assert.deepEqual(inventory(f.source),before);
});

test('CLI rejects arbitrary actions/outputs without printing private source values',()=>{
  for(const args of [[],['deploy','run','PRIVATE_SENTINEL'],['inventory','../public','PRIVATE_SENTINEL']]){
    try{execFileSync(process.execPath,['production/scripts/legacy-migration.ts',...args],{cwd:resolve(import.meta.dirname,'../..'),stdio:'pipe'});assert.fail('must fail');}
    catch(error){const e=error as {stdout?:Buffer;stderr?:Buffer};assert.doesNotMatch(String(e.stdout)+String(e.stderr),/PRIVATE_SENTINEL/);}
  }
});
