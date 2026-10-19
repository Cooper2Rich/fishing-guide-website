import assert from 'node:assert/strict';
import { Approvals } from '../src/approval.ts';
import { CheckoutLifecycle } from '../src/checkout-lifecycle.ts';
import { APPROVAL_NOW as NOW, APPROVAL_SECRET, approvalInput, seedApproval, syntheticApprovalStripe } from './approval-fixture.ts';
import { reconstructCustomerLink } from '../src/customer-access.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
import type { ApprovalInput } from '../src/approval.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.mjs';
export async function setupCheckout(db:AtomicDatabase,patch:Partial<ApprovalInput>={}) {
 let now=NOW; await seedApproval(db,['REQUEST-A']); const provider=syntheticApprovalStripe(()=>now);
 const input=approvalInput(patch); assert.equal(await new Approvals(db,provider.stripe,APPROVAL_SECRET,()=>now).approve('REQUEST-A','owner-fixture',input),'approved');
 const flow=new CheckoutLifecycle(db,provider.stripe,()=>now);
 const move=async (next:number)=>{now=next;for(const sql of localBudgetSql(now,0).split(';').filter(s=>s.trim())) await db.prepare(sql).run();};
 const original=await db.prepare('SELECT * FROM approvals').first();
 const issuance=(await db.prepare("SELECT l.id FROM customer_link_issuances l JOIN private_access p ON p.token_hash=l.token_hash WHERE p.scope='payment-only'").first<{id:string}>())!.id;
 const link=await reconstructCustomerLink(db,APPROVAL_SECRET,issuance,now);
 return {flow,provider,input,original,link,move,clock:()=>now};
}
