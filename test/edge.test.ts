import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import edge,{sweep,telegram,type Bindings,type Statement} from '../src/edge.js';
import {day,updatePage,type Summary} from '../src/summary.js';
import { interval } from '../src/model.js';
const start=Date.UTC(2026,1,1);
const reading=(at:number,down=false)=>({at,ms:down?70:36,code:down?503:200,issue:down?'HTTP 503':null});
const req=new Request('https://example.invalid/api/summary');
function setup(){
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync('cloud/schema.sql','utf8'));
  const env:Bindings={
    DB:{prepare(sql){
      const stmt=db.prepare(sql);
      let args:(number|string)[]=[];
      const prepared:Statement={
        bind(...values){args=values;return prepared;},
        async first(){return (stmt.get(...args) as unknown as Awaited<ReturnType<Statement['first']>>)??null;},
        async run(){return {meta:{changes:Number(stmt.run(...args).changes)}};}
      };
      return prepared;
    }},
    ASSETS:{fetch:async()=>new Response('test asset')},
    TELEGRAM_CHAT_ID:'fixture',TELEGRAM_BOT_TOKEN:'fixture'
  };
  const messages:string[]=[];
  const run=(i:number,down=false,ok=true)=>sweep(start+interval*i,env,async t=>reading(start+interval*i,down&&t.id==='portfolio'),
    async(_,text)=>{messages.push(text);return ok;});
  const state=async()=>await (await edge.fetch(req,env)).json() as Summary;
  return {env,messages,run,state,db};
}
test('scheduled sweeps confirm a single incident and recovery, including concurrent duplicates',async()=>{
  const {messages,run,state,db}=setup();
  await Promise.all([run(0),run(0)]);
  await run(1,true);
  assert.equal(messages.length,0);
  await Promise.all([run(2,true),run(2,true)]);
  await run(3,true);
  assert.equal(messages.length,1);
  assert.match(messages[0]!,/DOWN/);
  await run(4);
  await run(2,true);
  assert.match(messages[1]!,/RECOVERED/);
  assert.equal(messages.length,2);
  const snapshot=await state();
  assert.equal(snapshot.pages.length,4);
  assert.equal(snapshot.pages[0]!.recent.length,5);
  assert.equal(snapshot.pages[0]!.days[0]!.passed,2);
  assert.equal(snapshot.pages[0]!.incident?.end,start+4*interval);
  db.close();
});
test('pending alerts survive failed delivery and never reach the public JSON',async()=>{
  const {env,messages,run,db}=setup();
  await run(0,true);await run(1,true,false);
  assert.doesNotMatch(await (await edge.fetch(req,env)).text(),/pending":|fixture|DOWN|TELEGRAM/);
  await run(2,true);await run(3,true);
  assert.equal(messages.length,2);
  assert.equal(messages[0],messages[1]);
  db.close();
});
test('no credentials means no outbound alerts',async()=>{
  const {env,run,messages,db}=setup();
  delete env.TELEGRAM_BOT_TOKEN;
  await run(0,true);await run(1,true);await run(2);
  assert.deepEqual(messages,[]);
  db.close();
});
test('public reads never trigger checks or provide writes',async()=>{
  const {env,db}=setup();
  assert.equal((await edge.fetch(req,env)).status,503);
  assert.equal((await edge.fetch(new Request(req.url,{method:'POST'}),env)).status,405);
  assert.equal(await (await edge.fetch(new Request('https://example.invalid/'),env)).text(),'test asset');
  await edge.scheduled({scheduledTime:0},env);
  assert.equal((await edge.fetch(req,env)).status,503);
  db.close();
});
test('alert adapter requires a positive Telegram acknowledgement',async()=>{
  const {env,db}=setup();
  assert.equal(await telegram(env,'incident',async(_,init)=>{
    assert.equal(init?.redirect,'error');
    assert.equal(JSON.parse(String(init?.body)).text,'incident');
    return Response.json({ok:true});
  }),true);
  assert.equal(await telegram(env,'x',async()=>Response.json({ok:false})),false);
  assert.equal(await telegram(env,'x',async()=>new Response(null,{status:429})),false);
  assert.equal(await telegram(env,'x',async()=>{throw Error('offline');}),false);
  db.close();
});
test('90 UTC days and 24 hours of raw checks remain bounded without filling gaps',()=>{
  const t={id:'fixture',name:'Fixture',url:'https://example.invalid/',contains:'pass'};
  let p=updatePage(t,undefined,reading(start));
  for(let i=1;i<=91;i++)p=updatePage(t,p,reading(start+i*day));
  assert.equal(p.days.length,90);
  assert.equal(p.days[0]!.date,Math.floor(start/day)+2);
  assert.equal(p.recent.length,1);
  const latest=updatePage(t,p,reading(start+95*day,true));
  assert.equal(latest.days.length,87);
  assert.equal(latest.days.at(-1)!.ms,0);
  assert.equal(latest.days.at(-1)!.passed,0);
  assert.equal(updatePage(t,latest,reading(start)),latest);
});
