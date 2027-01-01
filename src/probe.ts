import {checkAssets} from './assets.js';
import type {Target,Reading} from './model.js';

export async function probe(t:Target, request:typeof fetch=fetch, timeout=8000):Promise<Reading>{
  const start=performance.now();
  const signal=AbortSignal.timeout(timeout);
  let code=0;
  function result(issue:string|null):Reading{
    return {at:Date.now(),code,ms:Math.round(performance.now()-start),issue};
  }
  try {
    const response=await request(t.url,{signal,redirect:'manual',cache:'no-store',
      headers:{'user-agent':'Pulse/0.1 (personal site monitor)','accept':'text/html, application/json'}});
    code=response.status;
    if(!response.ok){
      await response.body?.cancel();
      return result('HTTP '+code);
    }
    const reader=response.body?.getReader();
    if(!reader)return result('Missing content');
    let remaining=256*1024, text='';
    const decoder=new TextDecoder();
    try {
      while(remaining>0){
        const part=await reader.read();
        if(part.done)break;
        const bytes=part.value.subarray(0,remaining);
        remaining-=bytes.byteLength;
        text+=decoder.decode(bytes,{stream:true});
        if(!t.assets && text.includes(t.contains))return result(null);
      }
    } finally { await reader.cancel().catch(()=>{}); }
    if(!text.includes(t.contains))return result('Missing content');
    return result(t.assets?await checkAssets(text,t.url,request,signal):null);
  } catch { return result(signal.aborted?'Timeout':'Network error'); }
}
