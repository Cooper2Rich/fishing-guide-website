/** Binding calls have no AbortSignal. A timed-out PUT remains an unknown outcome
 * in its durable journal. Never finalize it from a late promise continuation. */
export async function mediaDeadline<T>(pending: Promise<T>, milliseconds = 10_000, late?: (value:T)=>void): Promise<T> {
  let timer:ReturnType<typeof setTimeout>|undefined;let expired=false;
  const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(new Error('Media operation timed out.'));},milliseconds);});
  const observed=pending.then(value=>{if(expired)late?.(value);return value;});
  try{return await Promise.race([observed,deadline]);}finally{clearTimeout(timer);}
}
export function cancelLateMedia(object:R2ObjectBody|null) { if(object?.body)void object.body.cancel().catch(()=>{}); }
