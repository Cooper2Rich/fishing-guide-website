import { localBudgetSql } from '../scripts/local-intake-budget.mjs';
import { SQUARE_IMAGE_ORIGIN } from '../src/square.ts';
import type { SquarePolicy } from '../src/square.ts';
export const MERCH_NOW=Date.UTC(2026,9,19,12);
export const MERCH_ID='00000000-0000-4000-8000-000000000022';
export const merchPolicy:SquarePolicy={origin:'https://offline-square.example',channel:'offline-channel',enabled:true,fulfillmentProof:false};
export const merchPhoto=`${SQUARE_IMAGE_ORIGIN}/files/offline-actual-photo/original.jpeg`;
export const merchFields=(version=0)=>({action:'feature',operation:crypto.randomUUID(),version:String(version),item:'ITEM_FIXTURE',image:'IMAGE_FIXTURE',listing:`${merchPolicy.origin}/product/offline-shirt/22`,photo:merchPhoto,alt:'Offline example photograph; not an approved Tyson product',proof:'Offline synthetic approval only; never provider feasibility evidence',publication:'1',permission:'1',ready:''});
export function squarePayload(){const fields=merchFields();return {object:{type:'ITEM',id:fields.item,is_deleted:false,item_data:{name:'Offline example shirt',channels:[merchPolicy.channel],ecom_uri:fields.listing,image_ids:[fields.image],variations:[{type:'ITEM_VARIATION',item_variation_data:{item_id:fields.item,name:'Small / green',pricing_type:'FIXED_PRICING',price_money:{amount:2500,currency:'USD'}}},{type:'ITEM_VARIATION',item_variation_data:{item_id:fields.item,name:'Large / green',pricing_type:'FIXED_PRICING',price_money:{amount:3000,currency:'USD'}}}]}},related_objects:[{type:'IMAGE',id:fields.image,image_data:{url:fields.photo}}]};}
export const merchBudgets=(now=MERCH_NOW)=>localBudgetSql(now,0);
