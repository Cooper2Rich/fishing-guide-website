import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const script = readFileSync(new URL('../public/assets/staff-auth.js',import.meta.url),'utf8');
async function browserCallback(destination:string,ok=true) {
  const assigned:string[]=[]; const status={textContent:''};
  const target={dataset:{client:'fixture.apps.googleusercontent.com',nonce:'fixture-nonce',csrf:'fixture-csrf'}};
  const loader:{onload?:()=>void;onerror?:()=>void;src?:string;async?:boolean}={};
  let callback:undefined|((fields:{credential:string})=>Promise<void>);
  runInNewContext(script,{
    document:{getElementById:(id:string)=>id==='staff-sign-in'?target:status,createElement:()=>loader,head:{append:()=>loader.onload!()}},
    window:{location:{origin:'https://preview.invalid',assign:(path:string)=>assigned.push(path)},google:{accounts:{id:{initialize:(options:{callback:typeof callback})=>{callback=options.callback;},renderButton:()=>{}}}}},
    fetch:async()=>({ok,url:destination}),URL,URLSearchParams,
  });
  assert.ok(callback); await callback({credential:'synthetic-fixture-token'});
  return {assigned,status:status.textContent};
}
test('Google callback recognizes the real guide-to-Requests redirect instead of falsely reporting sign-in failure',async()=>{
  const result=await browserCallback('https://preview.invalid/guide/requests');
  assert.deepEqual(result.assigned,['/guide/requests']);
  assert.doesNotMatch(result.status,/could not be verified/);
});
test('Google callback refuses failed, sign-in-page and cross-origin destinations',async()=>{
  for(const [destination,ok] of [['https://preview.invalid/guide',false],['https://preview.invalid/guide',true],['https://preview.invalid/guide/login',true],['https://untrusted.invalid/guide',true]] as const) {
    const result=await browserCallback(destination,ok); assert.deepEqual(result.assigned,[]); assert.match(result.status,/could not be verified/);
  }
});
