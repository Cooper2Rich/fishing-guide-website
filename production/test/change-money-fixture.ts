import type { AtomicDatabase } from '../src/storage/repositories.ts';
import type { StaffActor } from '../src/staff-auth.ts';
import type { Resolution } from '../src/change-money.ts';
import { setupCheckout } from './checkout-fixture.ts';
import { paid } from './deposit-fixture.ts';
import { APPROVAL_NOW as NOW } from './approval-fixture.ts';
import { submitChange } from '../src/changes.ts';
export async function moneySetup(db:AtomicDatabase) {
 const s=await setupCheckout(db);await paid(db,s);
 for(const [id,hash]of [['owner-fixture','a'.repeat(64)],['admin-fixture','b'.repeat(64)]])await db.prepare(`INSERT INTO sessions(token_hash,administrator_id,csrf_hash,created_at,authenticated_at,last_seen_at,expires_at) VALUES(?,?,?, ?,?,?,?)`).bind(hash!,id!,'c'.repeat(64),NOW,NOW,NOW,NOW+28800000).run();
 const actor:StaffActor={id:'owner-fixture',role:'tyson',authenticatedAt:NOW,csrf:'c'.repeat(64),tokenHash:'a'.repeat(64)};
 const cooper:StaffActor={...actor,id:'admin-fixture',role:'cooper',tokenHash:'b'.repeat(64)};
 const request=async(kind='cancel',choice='undecided',received='2026-10-19T07:00:00-05:00')=>{
  const a=(await db.prepare('SELECT id FROM approvals WHERE inquiry_id=? ORDER BY revision DESC LIMIT 1').bind('REQUEST-A').first<{id:string}>())!;
  const i=(await db.prepare('SELECT version FROM inquiries WHERE id=?').bind('REQUEST-A').first<{version:number}>())!;
  return submitChange(db,'REQUEST-A',{kind:'staff',id:actor.id},{operation:crypto.randomUUID(),approval:a.id,version:String(i.version),kind,choice,received,reason:'Synthetic change',proposed:''},NOW);
 };
 const edit=async(request:string,action:Resolution['action']):Promise<Resolution>=>{
  const a=(await db.prepare('SELECT id FROM approvals WHERE inquiry_id=? ORDER BY revision DESC LIMIT 1').bind('REQUEST-A').first<{id:string}>())!;
  const i=(await db.prepare('SELECT version FROM inquiries WHERE id=?').bind('REQUEST-A').first<{version:number}>())!;
  return {operation:crypto.randomUUID(),request,approval:a.id,version:i.version,action,start:NOW+8*86400000,end:NOW+8*86400000+3600000};
 };
 return {...s,actor,cooper,request,edit};
}
