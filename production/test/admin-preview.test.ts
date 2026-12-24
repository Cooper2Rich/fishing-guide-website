import assert from 'node:assert/strict';
import { test } from 'node:test';
import preview from '../src/admin-preview.ts';

test('administrator preview does not expose public booking, customer payment, or webhook routes',async()=>{
  const env={APP_ENV:'preview',PROVIDER_MODE:'disabled',ASSETS:{fetch:async()=>new Response('',{status:404})}};
  for(const path of ['/','/book-a-trip/half-day','/api/stripe/webhook','/deposit','/api/webhooks/resend']) {
    const response=await preview.fetch(new Request('https://tysonrichoutdoors.com'+path,{method:'POST'}),env);
    assert.equal(response.status,200); assert.match(await response.text(),/website is being prepared/);
    assert.equal(response.headers.get('X-Robots-Tag'),'noindex, nofollow');
  }
});
