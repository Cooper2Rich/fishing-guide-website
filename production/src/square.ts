import type { RuntimeEnv } from './env.ts';
export const SQUARE_IMAGE_ORIGIN = 'https://items-images-production.s3.us-west-2.amazonaws.com';
export type SquarePolicy = { origin:string; channel:string; fulfillmentProof:boolean };
export function squarePolicy(env: RuntimeEnv): SquarePolicy {
  let origin='';try { const raw=env.SQUARE_STORE_ORIGIN??'';const parsed=new URL(raw);if(parsed.origin!==raw)throw new Error('Exact origin required.');const value=providerUrl(raw+'/',raw);if(new URL(value).pathname==='/')origin=new URL(value).origin; } catch { /* Unconfigured. */ }
  const channel=env.SQUARE_ONLINE_CHANNEL??'';
  return {origin,channel,fulfillmentProof:env.SQUARE_FULFILLMENT_PROOF==='verified-us028'};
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
