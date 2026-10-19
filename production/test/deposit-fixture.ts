import { STRIPE_VERSION } from '../src/stripe.ts';
import { receiveStripeEvent } from '../src/stripe-webhook.ts';
import type { AtomicDatabase } from '../src/storage/repositories.ts';
import type { setupCheckout } from './checkout-fixture.ts';

export function completion(session:Record<string,unknown>,id:string,occurred:number,patch:Record<string,unknown>={}):string {
 return JSON.stringify({id,object:'event',livemode:false,api_version:STRIPE_VERSION,type:'checkout.session.completed',created:Math.floor(occurred/1000),
  data:{object:{...session,status:'complete',payment_status:'paid',payment_intent:'pi_deposit_fixture',...patch}}});
}
export async function paid(db:AtomicDatabase,s:Awaited<ReturnType<typeof setupCheckout>>,id='evt_paid',occurred=s.clock(),received=occurred) {
 const first=[...s.provider.sessions.values()][0]!;
 const raw=completion(first,id,occurred);return {raw,state:await receiveStripeEvent(db,raw,received)};
}
