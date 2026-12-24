import { localBudgetSql } from '../scripts/local-intake-budget.ts';
import { SQUARE_IMAGE_ORIGIN } from '../src/square.ts';
import type { SquarePolicy } from '../src/square.ts';
export const MERCH_NOW=Date.UTC(2026,9,19,12);
export const MERCH_ID='00000000-0000-4000-8000-000000000022';
export const merchPolicy:SquarePolicy={origin:'https://offline-square.example',channel:'offline-channel',fulfillmentProof:false};
export const merchPhoto=`${SQUARE_IMAGE_ORIGIN}/files/offline-actual-photo/original.jpeg`;
export const merchFields=(version=0)=>({action:'feature',operation:crypto.randomUUID(),version:String(version),item:'ITEM_FIXTURE',image:'IMAGE_FIXTURE',listing:`${merchPolicy.origin}/product/offline-shirt/22`,photo:merchPhoto,alt:'Offline example photograph; not an approved Tyson product',proof:'Offline synthetic approval only; never provider feasibility evidence',publication:'1',permission:'1',ready:''});
export const merchBudgets=(now=MERCH_NOW)=>localBudgetSql(now,0);
