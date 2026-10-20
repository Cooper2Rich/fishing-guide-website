/** Private offline staging only. No runtime binding, provider client or activation path. */
import { createHash } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createPriceVersion } from '../src/domain/quotes.ts';
import { inspectPhoto } from '../src/testimonial-images.ts';

const VERSION = 1;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const SHA = /^[a-f0-9]{64}$/;
const PRICE_KEYS = ['package.half-day.price','package.full-day.price','package.half-day.white-bass-hybrids.price','package.electronics-setup.price','party.extra-one','party.extra-two'] as const;
const DEMO_IDS = ['b0a0c481-6914-4c2c-bd00-eaef47ec07b1','c2400641-0097-449b-b217-1b8071bccd2b'];
export const digest = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const json = (value: unknown) => JSON.stringify(value);
const utf8 = (value: Uint8Array) => new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(value);
const within = (base: string, target: string) => { const path=relative(resolve(base),resolve(target));return !path || path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path); };
function fail(): never { throw new Error('Private migration input/selection/target requires review. Originals were not changed.'); }
function regular(path: string, directory = false): void {
  const absolute = resolve(path);
  for (let ancestor = absolute; ; ancestor = dirname(ancestor)) {
    const info = lstatSync(ancestor);
    if (info.isSymbolicLink() || (ancestor === absolute ? directory ? !info.isDirectory() : !info.isFile() : !info.isDirectory())) fail();
    if (ancestor === dirname(ancestor)) break;
  }
}
function bytes(path: string, max = 20_000_000): Buffer { regular(path); if (lstatSync(path).size > max) fail(); return readFileSync(path); }
function privateNewDirectory(path: string): void { regular(dirname(resolve(path)), true); mkdirSync(path, { mode: 0o700 }); }
function privateWrite(path: string, data: string | Uint8Array): void { regular(dirname(resolve(path)), true); writeFileSync(path, data, { flag: 'wx', mode: 0o600 }); }
function exists(path: string): boolean { try { lstatSync(path); return true; } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; } }
export type FileEntry = { path: string; bytes: number; sha256: string };
export function inventory(source: string): FileEntry[] {
  regular(source, true); const files: FileEntry[] = []; let total = 0;
  function walk(folder: string) {
    for (const name of readdirSync(folder).sort()) {
      // Paths stay private; reject traversal, special files and links rather than following them.
      if (!/^[A-Za-z0-9_.-]+$/.test(name)) fail();
      const path = resolve(folder,name); const info = lstatSync(path);
      if (info.isSymbolicLink()) fail();
      if (info.isDirectory()) walk(path);
      else {
        const value = bytes(path); total += value.length;
        if (files.length >= 5000 || total > 200_000_000) fail();
        files.push({ path:relative(source,path).split(sep).join('/'),bytes:value.length,sha256:digest(value) });
      }
    }
  }
  walk(source); return files.sort((a,b) => a.path.localeCompare(b.path,'en'));
}
export type Manifest = { version: 1; files: FileEntry[]; catalog: { bytes: number; sha256: string }; sourceSha256: string };
/** Copy all files, including unreferenced uploads, and detect concurrent source changes. */
export function backup(source: string, catalog: string, destination: string): Manifest {
  if (within(source,destination) || within(destination,source)) fail();
  const before = inventory(source); const catalogBytes = bytes(catalog); privateNewDirectory(destination);
  privateNewDirectory(resolve(destination,'data'));
  for (const entry of before) {
    const target = resolve(destination,'data',entry.path);
    const parents: string[] = []; for (let p = dirname(target); p !== resolve(destination,'data'); p = dirname(p)) parents.unshift(p);
    for (const parent of parents) if (!exists(parent)) privateNewDirectory(parent);
    privateWrite(target,bytes(resolve(source,entry.path)));
  }
  privateWrite(resolve(destination,'catalog.properties'),catalogBytes);
  if (json(inventory(source)) !== json(before) || json(inventory(resolve(destination,'data'))) !== json(before) || digest(bytes(catalog)) !== digest(catalogBytes)) fail();
  const body = { version:VERSION as 1,files:before,catalog:{bytes:catalogBytes.length,sha256:digest(catalogBytes)} };
  const manifest = { ...body,sourceSha256:digest(json(body)) };
  privateWrite(resolve(destination,'manifest.json'),json(manifest)+'\n'); return manifest;
}
export function verifiedManifest(directory: string): Manifest {
  const raw: unknown = JSON.parse(utf8(bytes(resolve(directory,'manifest.json'))));
  if (!raw || typeof raw !== 'object') fail();
  const m = raw as Manifest;
  const catalog = bytes(resolve(directory,'catalog.properties'));
  const body = {version:VERSION as 1,files:inventory(resolve(directory,'data')),catalog:{bytes:catalog.length,sha256:digest(catalog)}};
  if (m.version !== VERSION || json(m.files) !== json(body.files) || json(m.catalog) !== json(body.catalog) || m.sourceSha256 !== digest(json(body))) fail();
  return { ...body,sourceSha256:m.sourceSha256 };
}
/** Java Properties.load(Reader): continuations, escaped delimiters, Unicode and last-key wins. */
export function properties(text: string): Record<string,string> {
  const result: Record<string,string> = Object.create(null) as Record<string,string>;
  const decode = (value: string) => {
    let decoded='';
    for(let i=0;i<value.length;i++) {
      const character=value[i]!;if(character!=='\\'){decoded+=character;continue;}
      const code=value[++i];if(code===undefined)fail();
      if(code==='u'){const hex=value.slice(i+1,i+5);if(!/^[0-9a-fA-F]{4}$/.test(hex))fail();decoded+=String.fromCharCode(parseInt(hex,16));i+=4;}
      else decoded+=({t:'\t',r:'\r',n:'\n',f:'\f'}[code]??code);
    }
    return decoded;
  };
  let pending = ''; let continuing = false;
  for (const physical of text.split(/\r\n|\n|\r/)) {
    const line = pending + physical.replace(/^[ \t\f]+/,'');
    if (!continuing && /^[#!]/.test(line)) continue;
    if ((line.match(/\\+$/)?.[0].length ?? 0) % 2) { pending = line.slice(0,-1); continuing = true; continue; }
    pending = ''; continuing = false; if (!line) continue;
    let split = line.length;
    for (let i=0;i<line.length;i++) { if (line[i] === '\\') { i++; continue; } if (/[=:\t\f ]/.test(line[i]!)) { split=i; break; } }
    let offset=split; while (/[ \t\f]/.test(line[offset] ?? '') && offset < line.length) offset++;
    if (line[offset] === '=' || line[offset] === ':') offset++;
    while (/[ \t\f]/.test(line[offset] ?? '') && offset < line.length) offset++;
    result[decode(line.slice(0,split))] = decode(line.slice(offset));
  }
  if (continuing) fail(); return result;
}
const ids = (value = '', max = 2000): string[] => { const list=value.split(/[,\r\n]/).map(v=>v.trim()).filter(Boolean); if (list.length>max || list.some(id=>!UUID.test(id)) || new Set(list).size !== list.length) fail(); return list; };
const integer = (value: string | undefined, min: number, max: number) => { if (!value || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value)<min || Number(value)>max) fail(); return Number(value); };
const textField = (value: string | undefined, max: number, required = true) => { if (value === undefined || value.length > max || required && !value.trim() || Array.from(value).some(c=>c.charCodeAt(0)<32&&!['\n','\r','\t'].includes(c))) fail(); return value; };
export type Selection = { prices: boolean; stories: { id: string; alt: string; credit: string; permission: true }[]; historicalOrders: string[] };
type RecordItem = { key: string; kind: 'prices' | 'testimonial' | 'historical-unpaid-order'; sourceRefs: string[]; data: unknown };
type PhotoItem = { path: string; sha256: string; bytes: number; mime: string; width: number; height: number };
type Exclusion = { sourceRef: string; reason: string };
export type Plan = { version: 1; sourceSha256: string; selection: Selection; records: RecordItem[]; photos: PhotoItem[]; exclusions: Exclusion[]; counts: { sourcePriceFields: number; selectedPriceFields: number; sourceStories: number; selectedStories: number; sourceOrders: number; selectedHistoricalOrders: number; sourceUploads: number; selectedPhotos: number }; volatileInquiries: 'unavailable-historical-custody-unknown'; planSha256: string };
export async function dryRun(directory: string, selection: Selection): Promise<Plan> {
  const manifest=verifiedManifest(directory);
  if (!selection || typeof selection.prices !== 'boolean' || !Array.isArray(selection.stories) || !Array.isArray(selection.historicalOrders) || Object.keys(selection).sort().join() !== 'historicalOrders,prices,stories') fail();
  const sitePath=resolve(directory,'data/site.properties');
  const site = exists(sitePath) ? properties(utf8(bytes(sitePath))) : {};
  const catalog = properties(utf8(bytes(resolve(directory,'catalog.properties'))));
  const ordersPath=resolve(directory,'data/orders.properties');
  const orders=exists(ordersPath) ? properties(utf8(bytes(ordersPath))) : {};
  const storyIds=Object.hasOwn(site,'testimonial.ids') ? ids(site['testimonial.ids'],100) : DEMO_IDS;
  const orderIds=ids(orders['order.ids']); const merchIds=ids(site['merch.ids'],100);
  const requestedStories=selection.stories.map(s=>s.id);
  if (new Set(requestedStories).size !== requestedStories.length || new Set(selection.historicalOrders).size !== selection.historicalOrders.length || requestedStories.some(id=>!storyIds.includes(id)) || selection.historicalOrders.some(id=>!orderIds.includes(id))) fail();
  const records: RecordItem[]=[]; const photos: PhotoItem[]=[]; const exclusions: Exclusion[]=[];
  const sourceRef=(path: string, key: string) => `${path}#${key}`;
  const priceRefs=PRICE_KEYS.map(key=>sourceRef(Object.hasOwn(site,key)?'data/site.properties':'catalog.properties',key));
  const values=PRICE_KEYS.map((key,i)=>integer(site[key] ?? catalog[key],i<4?1:0,100000)*100);
  if (selection.prices) {
    const [half,full,hybrids,electronics,extraOne,extraTwo]=values;
    const prices=createPriceVersion(`legacy-${manifest.sourceSha256.slice(0,32)}`,{base:{bassHalf:half!,bassFull:full!,crappieHalf:half!,crappieFull:full!,hybridsHalf:hybrids!,electronics:electronics!},extraOne:extraOne!,extraTwo:extraTwo!});
    records.push({key:'prices',kind:'prices',sourceRefs:priceRefs,data:prices});
  } else for (const ref of priceRefs) exclusions.push({sourceRef:ref,reason:'not-selected'});
  for (const id of storyIds) {
    const prefix=`testimonial.${id}.`; const ref=sourceRef('data/site.properties',prefix.slice(0,-1));
    const chosen=selection.stories.find(s=>s.id===id);
    const implicit=!Object.hasOwn(site,'testimonial.ids');
    const demo=implicit || DEMO_IDS.includes(id) || site[prefix+'placeholder']?.toLowerCase()==='true' || ['family-fishing.jpg','lake-athens.jpg'].includes(site[prefix+'image'] ?? '');
    if (demo) { if (chosen) fail(); exclusions.push({sourceRef:implicit?`java-default-testimonials#${id}`:ref,reason:'demo-placeholder-never-publish'}); continue; }
    if (!chosen) { exclusions.push({sourceRef:ref,reason:'unapproved-story-and-photo'}); continue; }
    if (chosen.permission!==true || Object.keys(chosen).sort().join()!=='alt,credit,id,permission') fail();
    const image=site[prefix+'image'] ?? ''; if (!/^[a-f0-9-]{36}\.(jpg|png)$/.test(image) || !UUID.test(image.slice(0,36))) fail();
    const path=`uploads/${image}`; const content=bytes(resolve(directory,'data',path)); const photo=await inspectPhoto(content);
    if (!photos.some(p=>p.path===path)) photos.push({path,sha256:photo.checksum,bytes:content.length,mime:photo.mime,width:photo.width,height:photo.height});
    records.push({key:`story:${id}`,kind:'testimonial',sourceRefs:[ref,`data/${path}`],data:{sourceId:id,title:textField(site[prefix+'title'],80),body:textField(site[prefix+'transcript'],500),alt:textField(chosen.alt,160),credit:textField(chosen.credit,200,false),photo:path,visibility:'draft',permissionToPublish:true,isDemo:false,sourcePublished:site[prefix+'published']?.toLowerCase()==='true'}});
  }
  for (const id of orderIds) {
    const prefix=`order.${id}.`; const ref=sourceRef('data/orders.properties',prefix.slice(0,-1));
    if (!selection.historicalOrders.includes(id)) { exclusions.push({sourceRef:ref,reason:'historical-order-not-selected'}); continue; }
    const checkout=orders[prefix+'checkout'] ?? ''; if (!UUID.test(checkout)) fail();
    const created=textField(orders[prefix+'created'],40); if (!Number.isFinite(Date.parse(created))) fail();
    const status=orders[prefix+'status']; if (!['New','Contacted','Completed','Cancelled'].includes(status ?? '')) fail();
    const count=integer(orders[prefix+'count'],1,20);
    const lines=Array.from({length:count},(_,i)=>{const f=`${prefix}line.${i}.`; const productId=orders[f+'id'] ?? '';if(!UUID.test(productId))fail();return {productId,name:textField(orders[f+'name'],80),cents:integer(orders[f+'cents'],1,10000000),quantity:integer(orders[f+'quantity'],1,20),color:textField(orders[f+'color']??'',40,false),size:textField(orders[f+'size']??'',40,false)};});
    const email=textField(orders[prefix+'email'],254);const phone=textField(orders[prefix+'phone'],40);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!/^[-+0-9(). xX]+$/.test(phone)||phone.replace(/\D/g,'').length<7)fail();
    records.push({key:`order:${id}`,kind:'historical-unpaid-order',sourceRefs:[ref],data:{sourceId:id,checkoutKey:checkout,created,sourceStatus:status,name:textField(orders[prefix+'name'],100),email,phone,notes:textField(orders[prefix+'notes']??'',1000,false),lines,totalCents:lines.reduce((sum,l)=>sum+l.cents*l.quantity,0),financialState:'unpaid-unconfirmed',fulfillment:'historical-only',messages:'suppressed'}});
  }
  for(const id of merchIds)exclusions.push({sourceRef:sourceRef('data/site.properties',`merch.${id}`),reason:'provider-catalog-options-stock-and-photo-verification-required'});
  for(const entry of manifest.files) {
    if(entry.path.startsWith('uploads/')&&!photos.some(p=>p.path===entry.path))exclusions.push({sourceRef:`data/${entry.path}`,reason:'unselected-or-unreferenced-upload-retained-in-backup'});
    else if(!['site.properties','orders.properties'].includes(entry.path)&&!entry.path.startsWith('uploads/'))exclusions.push({sourceRef:`data/${entry.path}`,reason:'unknown-file-retained-not-imported'});
  }
  const counts={sourcePriceFields:6,selectedPriceFields:selection.prices?6:0,sourceStories:storyIds.length,selectedStories:records.filter(r=>r.kind==='testimonial').length,sourceOrders:orderIds.length,selectedHistoricalOrders:records.filter(r=>r.kind==='historical-unpaid-order').length,sourceUploads:manifest.files.filter(f=>f.path.startsWith('uploads/')).length,selectedPhotos:photos.length};
  const body={version:VERSION as 1,sourceSha256:manifest.sourceSha256,selection,records,photos,exclusions,counts,volatileInquiries:'unavailable-historical-custody-unknown' as const};
  return {...body,planSha256:digest(json(body))};
}
export type Approval = { version:1; authority:'owner-standing-item26'; scope:'isolated-private-staging'; sourceSha256:string; planSha256:string; target:string };
/** Exact target/source/selection binding is evidence of a recorded decision, not an identity signature. */
export async function importSelected(directory:string, selection:Selection, approval:Approval, allowedTargetRoot:string) {
  const plan=await dryRun(directory,selection);
  if(!approval || approval.version!==1 || approval.authority!=='owner-standing-item26' || approval.scope!=='isolated-private-staging' || approval.sourceSha256!==plan.sourceSha256 || approval.planSha256!==plan.planSha256 || !SHA.test(approval.planSha256) || !isAbsolute(approval.target) || Object.keys(approval).sort().join()!=='authority,planSha256,scope,sourceSha256,target,version')fail();
  const target=resolve(approval.target); const rel=relative(resolve(allowedTargetRoot),target);
  if(!rel||rel==='..'||rel.startsWith(`..${sep}`)||isAbsolute(rel)||!target.endsWith('.sqlite'))fail();
  regular(dirname(target),true);
  const approvalSha256=digest(json(approval));
  if(exists(target)) {
    regular(target); const db=new DatabaseSync(target,{readOnly:true});
    try {
      const meta=db.prepare('SELECT plan_sha256,approval_sha256,source_sha256,state FROM migration_receipt').get();
      if(!meta||meta.plan_sha256!==plan.planSha256||meta.approval_sha256!==approvalSha256||meta.source_sha256!==plan.sourceSha256||meta.state!=='isolated')fail();
      const actual=db.prepare('SELECT record_key,kind,source_refs_json,body_json FROM migration_records ORDER BY record_key').all();
      const expected=plan.records.map(r=>({record_key:r.key,kind:r.kind,source_refs_json:json(r.sourceRefs),body_json:json(r.data)})).sort((a,b)=>a.record_key.localeCompare(b.record_key,'en'));
      if(json(actual)!==json(expected))fail();
      const photoRows=db.prepare('SELECT source_path,sha256,body FROM migration_photos ORDER BY source_path').all();
      if(photoRows.length!==plan.photos.length)fail();
      for(const row of photoRows){const photo=plan.photos.find(p=>p.path===row.source_path);if(!photo||row.sha256!==photo.sha256||!(row.body instanceof Uint8Array)||digest(row.body)!==photo.sha256)fail();}
      return {state:'isolated' as const,replay:true,records:actual.length,photos:photoRows.length,planSha256:plan.planSha256};
    } finally {db.close();}
  }
  closeSync(openSync(target,'wx',0o600)); const db=new DatabaseSync(target);
  try {
    db.exec(`PRAGMA journal_mode=DELETE; BEGIN IMMEDIATE;
      CREATE TABLE migration_receipt(plan_sha256 TEXT PRIMARY KEY,approval_sha256 TEXT NOT NULL,source_sha256 TEXT NOT NULL,state TEXT NOT NULL CHECK(state='isolated')) STRICT;
      CREATE TABLE migration_records(record_key TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('prices','testimonial','historical-unpaid-order')),source_refs_json TEXT NOT NULL CHECK(json_valid(source_refs_json)),body_json TEXT NOT NULL CHECK(json_valid(body_json))) STRICT;
      CREATE TABLE migration_photos(source_path TEXT PRIMARY KEY,sha256 TEXT NOT NULL,body BLOB NOT NULL) STRICT;`);
    for(const record of plan.records)db.prepare('INSERT INTO migration_records VALUES(?,?,?,?)').run(record.key,record.kind,json(record.sourceRefs),json(record.data));
    for(const photo of plan.photos){const body=bytes(resolve(directory,'data',photo.path));if(digest(body)!==photo.sha256)fail();db.prepare('INSERT INTO migration_photos VALUES(?,?,?)').run(photo.path,photo.sha256,body);}
    if(verifiedManifest(directory).sourceSha256!==plan.sourceSha256)fail();
    db.prepare("INSERT INTO migration_receipt VALUES(?,?,?,'isolated')").run(plan.planSha256,approvalSha256,plan.sourceSha256);
    db.exec('COMMIT');
    return {state:'isolated' as const,replay:false,records:plan.records.length,photos:plan.photos.length,planSha256:plan.planSha256};
  } catch(error){try{db.exec('ROLLBACK');}catch{/* failed transaction remains unusable */}throw error;}finally{db.close();}
}
function evidenceRoot():string {
  const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../.codex/ralph/logs/us026-authorized');
  // Existing ignored private parents are required; never create public or arbitrary output trees.
  regular(dirname(root),true); if(!exists(root))privateNewDirectory(root);regular(root,true);return root;
}
async function main(){
  const [command,name,input]=process.argv.slice(2);if(process.argv.length!==5||!['inventory','dry-run','import'].includes(command??'')||!name||!/^[a-z0-9][a-z0-9-]{0,60}$/.test(name))fail();
  const root=evidenceRoot();const run=resolve(root,name);
  if(command==='inventory'){
    const catalog=resolve(dirname(fileURLToPath(import.meta.url)),'../../src/main/resources/content.properties');
    const manifest=backup(resolve(input!),catalog,run);console.log(json({operation:'private-backup',files:manifest.files.length,bytes:manifest.files.reduce((n,f)=>n+f.bytes,0),sourceSha256:manifest.sourceSha256}));return;
  }
  if(command==='dry-run'){
    const plan=await dryRun(run,JSON.parse(utf8(bytes(resolve(input!)))) as Selection);privateWrite(resolve(run,'dry-run.json'),json(plan)+'\n');console.log(json({operation:'dry-run',sourceSha256:plan.sourceSha256,planSha256:plan.planSha256,counts:plan.counts,exclusions:plan.exclusions.length,volatileInquiries:plan.volatileInquiries}));return;
  }
  if(command==='import'){
    const approval=JSON.parse(utf8(bytes(resolve(input!)))) as Approval;
    const reviewed=JSON.parse(utf8(bytes(resolve(run,'dry-run.json')))) as Plan;
    const plan=await dryRun(run,reviewed.selection);if(plan.planSha256!==reviewed.planSha256)fail();
    console.log(json(await importSelected(run,plan.selection,approval,root)));return;
  }
  fail();
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(()=>{console.error('Private migration failed; review private inputs/selection/target. No provider or activation is available.');process.exitCode=1;});
