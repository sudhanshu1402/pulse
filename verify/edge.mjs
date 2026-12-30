import {Miniflare} from 'miniflare';
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const base='../';
const list=JSON.parse(readFileSync(base+'targets.json','utf8'));
let calls=0;
const result=await build({entryPoints:[base+'src/edge.ts'],bundle:true,platform:'browser',format:'esm',write:false,target:'es2022'});
const mf=new Miniflare({modules:true,script:result.outputFiles[0].text,host:'127.0.0.1',compatibilityDate:'2026-01-15',
 d1Databases:['DB'],d1Persist:false,outboundService:async req=>{
  const t=list.find(t=>t.url===req.url);if(!t)return new Response(null,{status:403});
  calls++;return new Response(t.contains);
 }});
try{
 const db=await mf.getD1Database('DB');
 await db.prepare(readFileSync(base+'cloud/schema.sql','utf8')).run();
 const worker=await mf.getWorker();
 const scheduledTime=Date.now();
 await worker.scheduled({scheduledTime,cron:'*/5 * * * *'});
 const response=await mf.dispatchFetch('http://localhost/api/summary');
 assert.equal(response.status,200);
 const body=await response.json();
 assert.equal(body.pages.length,4);
 assert(body.pages.every(p=>p.state==='up'));
 await worker.scheduled({scheduledTime,cron:'*/5 * * * *'});
 assert.equal(calls,4);
 console.log('Cloudflare runtime and ephemeral D1 passed, no duplicate check. Bundled JS bytes',result.outputFiles[0].contents.length);
}finally{await mf.dispose()}
