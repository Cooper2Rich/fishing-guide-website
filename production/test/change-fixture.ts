import type { AtomicDatabase } from '../src/storage/repositories.ts';
import { approvalInput,seedApproval,APPROVAL_NOW } from './approval-fixture.ts';
import { phoneFields } from './phone-fixture.ts';
import { savePhoneDraft,confirmPhone } from '../src/phone.ts';
import { issueCustomerLink,exchangeCustomerLink } from '../src/customer-access.ts';
import { CUSTOMER_SECRET } from './customer-fixture.ts';

export const CHANGE_NOW=APPROVAL_NOW;
export async function seedChange(db:AtomicDatabase,now=CHANGE_NOW,start=now+4*86400000) {
 await seedApproval(db,[],now);
 const id=await savePhoneDraft(db,'admin-fixture',phoneFields(),now);
 const input=approvalInput({deadline:0,start,end:start+3600000});
 await confirmPhone(db,id,'owner-fixture',input,now);
 const link=await issueCustomerLink(db,CUSTOMER_SECRET,id,'full-record',crypto.randomUUID(),now,'owner-fixture');
 const session=await exchangeCustomerLink(db,link.split('#')[1]!,id,'full-record',now);
 const approval=`phone-confirm:${input.operation}`;
 return {id,approval,start:input.start,session,link,fields:(patch:Record<string,string>={}):Record<string,string>=>({operation:crypto.randomUUID(),approval,version:'2',kind:'cancel',reason:'Synthetic customer reason',proposed:'',choice:'undecided',...patch})};
}
