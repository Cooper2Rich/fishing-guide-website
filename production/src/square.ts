import type { RuntimeEnv } from './env.ts';
import { boundedText } from './stripe.ts';

export const SQUARE_VERSION = '2026-09-16';
export const SQUARE_IMAGE_ORIGIN = 'https://items-images-production.s3.us-west-2.amazonaws.com';
export type SquarePolicy = { origin:string; channel:string; enabled:boolean; fulfillmentProof:boolean };
export function squarePolicy(env: RuntimeEnv): SquarePolicy {
  let origin='';try { const raw=env.SQUARE_STORE_ORIGIN??'';const parsed=new URL(raw);if(parsed.origin!==raw)throw new Error('Exact origin required.');const value=providerUrl(raw+'/',raw);if(new URL(value).pathname==='/')origin=new URL(value).origin; } catch { /* Unconfigured. */ }
  const channel=env.SQUARE_ONLINE_CHANNEL??'';
  return {origin,channel,enabled:env.APP_ENV==='preview'&&env.PROVIDER_MODE==='disabled'&&env.SQUARE_CATALOG_ENABLED==='true'&&Boolean(env.SQUARE_ACCESS_TOKEN)&&Boolean(origin)&&/^[A-Za-z0-9_-]{1,192}$/.test(channel),fulfillmentProof:env.SQUARE_FULFILLMENT_PROOF==='verified-us028'};
}
/** Exact owner-configured origin, not a suffix allowlist or URL inference.
 * No queries, fragments, redirects, escaped paths, authority tricks or controls. */
export function providerUrl(raw:string,origin:string):string {
  if(!raw||raw.length>1000||/[\s\\%?#]/.test(raw))throw new RangeError('Use an exact verified HTTPS provider URL without query or fragment.');
  const url=new URL(raw);const trusted=new URL(origin);
  if(url.protocol!=='https:'||url.username||url.password||url.port||trusted.protocol!=='https:'||trusted.username||trusted.password||trusted.port||trusted.pathname!=='/'||trusted.search||trusted.hash||url.origin!==trusted.origin||url.href!==raw||/(?:redirect|oauth|login|authorize|callback)/i.test(url.pathname))throw new RangeError('Provider URL is outside the approved origin.');
  if(!/^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname)||url.hostname==='localhost')throw new RangeError('Use the verified public provider origin.');
  if(!/^[A-Za-z0-9/_~.-]*$/.test(url.pathname)||url.pathname.includes('//'))throw new RangeError('Use the exact direct provider listing or image.');
  return url.href;
}
const obj=(value:unknown):Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
export type SquareApproval = {item_id:string;image_id:string;listing_url:string;image_url:string};
export type MerchDisplay = {name:string;variants:{name:string;cents:number|null}[];listing:string;image:string};
export function squareDisplay(raw:unknown,approval:SquareApproval,policy:SquarePolicy):MerchDisplay {
  const body=obj(raw);const item=obj(body.object);const data=obj(item.item_data);
  // Current API has channels, not a reliable public/private ecom_visibility.
  // Require independent explicit publication approval AND exact public URI.
  if(item.id!==approval.item_id||item.type!=='ITEM'||item.is_deleted===true||data.is_archived===true||data.visibility!==undefined&&data.visibility!=='PUBLIC'||data.ecom_visibility!==undefined&&data.ecom_visibility!=='VISIBLE'||!Array.isArray(data.channels)||!data.channels.includes(policy.channel)||!policy.channel)throw new RangeError('Published Square item could not be verified.');
  const listing=providerUrl(String(data.ecom_uri??''),policy.origin);
  if(listing!==approval.listing_url||!Array.isArray(data.image_ids)||data.image_ids.length>20||!data.image_ids.includes(approval.image_id))throw new RangeError('Published URL or approved image changed.');
  if(!Array.isArray(body.related_objects)||body.related_objects.length>100)throw new RangeError('Bounded related images required.');
  const image=body.related_objects.map(obj).find(o=>o.id===approval.image_id&&o.type==='IMAGE'&&o.is_deleted!==true);
  const imageUrl=providerUrl(String(obj(image?.image_data).url??''),SQUARE_IMAGE_ORIGIN);
  if(imageUrl!==approval.image_url)throw new RangeError('Approved image changed.');
  const name=data.buyer_facing_name??data.name;
  if(typeof name!=='string'||!name.trim()||Array.from(name).length>512)throw new RangeError('Item name unavailable.');
  if(!Array.isArray(data.variations)||!data.variations.length||data.variations.length>250)throw new RangeError('Bounded variants required.');
  const variants=data.variations.map(raw=>{const variant=obj(raw);const v=obj(variant.item_variation_data);const money=obj(v.price_money);
    if(variant.type!=='ITEM_VARIATION'||variant.is_deleted===true||v.item_id!==approval.item_id||typeof v.name!=='string'||v.name.length>512)throw new RangeError('Variant unavailable.');
    return {name:v.name,cents:v.pricing_type==='FIXED_PRICING'&&money.currency==='USD'&&Number.isSafeInteger(money.amount)&&Number(money.amount)>=0?Number(money.amount):null};
  });
  return {name:name.trim(),variants,listing,image:imageUrl};
}
export type SquareReader = {enabled:boolean;retrieve(id:string):Promise<unknown>};
/** One item, one bounded request; no catalog listing, writes, SDK retry loop or
 * request-controlled network URL. Disabled without private server bindings. */
export function squareReader(env:RuntimeEnv,fetcher:typeof fetch=fetch,timeout=5000):SquareReader {
  const policy=squarePolicy(env);
  return {enabled:policy.enabled,async retrieve(id){
    if(!policy.enabled||!/^[A-Za-z0-9_-]{1,192}$/.test(id))throw new Error('Square catalog unavailable.');
    const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
    try {return await Promise.race([(async()=>{const response=await fetcher(`https://connect.squareup.com/v2/catalog/object/${encodeURIComponent(id)}?include_related_objects=true`,{redirect:'manual',signal:controller.signal,headers:{Authorization:`Bearer ${env.SQUARE_ACCESS_TOKEN}`,'Square-Version':SQUARE_VERSION,Accept:'application/json'}});
      if(!response.ok||!response.headers.get('Content-Type')?.startsWith('application/json'))throw new Error('Square read unavailable.');
      if(Number(response.headers.get('Content-Length')??0)>262144)throw new Error('Square response too large.');
      return JSON.parse(await boundedText(response.body,262144,controller.signal)) as unknown;
    })(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error('Square read timed out.'));},timeout);})]);
    }finally{clearTimeout(timer);}
  }};
}
