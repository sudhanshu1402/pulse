import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { Keel, FileStore, defineWorkflow } from '@sudhanshu1402/keel';
import { advance, drill, empty, interval, retention, targets, transition } from '../src/model.js';
import { probe } from '../src/probe.js';
import { collector } from '../src/collector.js';

const target={id:'site',name:'Site',url:'https://example.invalid/',contains:'healthy'};
const list=[target];
const blank=empty(list).series[0]!;
const pass=(at:number)=>({at,ms:36,code:200,issue:null});
const fail=(at:number)=>({at,ms:83,code:503,issue:'HTTP 503'});
const folder=()=>mkdtempSync(join(tmpdir(),'pulse-test-'));

test('rejects malformed or repeated targets',()=>{
  for(const v of [null,[],[{}],[target,target],[target,{...target,id:'two'}],
    [target,{...target,url:target.url+'other'}],Array(21).fill(target)])assert.throws(()=>targets(v));
  for(const patch of [{url:'http://example.invalid/'},{url:'https://user@example.invalid/'},
    {url:target.url+'?q=hello'},{name:' '},{name:'a'.repeat(61)},{contains:''},{id:'<bad>'}]){
    assert.throws(()=>targets([{...target,...patch}]));
  }
  assert.deepEqual(targets(list),list);
});
test('checks both HTTP status and content without following redirects',async()=>{
  for(const code of [302,503]){
    const r=await probe(target,async(_,options)=>{
      assert.equal(options?.redirect,'manual');
      return new Response('healthy',{status:code});
    });
    assert.equal(r.issue,'HTTP '+code);
  }
  for(const body of [null,'blank','x'.repeat(262144)+'healthy']){
    assert.equal((await probe(target,async()=>new Response(body))).issue,'Missing content');
  }
});
test('marker may cross chunk boundaries and end on the last allowed byte',async()=>{
  const stream=new ReadableStream({start(controller){
    for(const chunk of ['x'.repeat(262144-7)+'heal','thy'])controller.enqueue(new TextEncoder().encode(chunk));
    controller.close();
  }});
  assert.equal((await probe(target,async()=>new Response(stream))).issue,null);
});
test('timeout and network errors are distinguishable',async()=>{
  const slow=await probe(target,async(_,opts)=>{
    await wait(30,null,{signal:opts!.signal!});
    return new Response('healthy');
  },3);
  assert.equal(slow.issue,'Timeout');
  assert.equal((await probe(target,async()=>{throw Error('test');})).issue,'Network error');
});
test('two close failures confirm one incident and the first success resolves it',()=>{
  const states=drill();
  assert.deepEqual(states.map(s=>s.state),['up','pending','down','up']);
  assert.equal(states[1]!.incidents.length,0);
  assert.equal(states[2]!.incidents[0]!.end,null);
  const issue=states[3]!.incidents[0]!;
  assert.equal(issue.end!-issue.start,2*interval);
  const repeated=advance(states[2]!,fail(issue.confirmed+interval));
  assert.equal(repeated.incidents.length,1);
  assert.equal(advance(repeated,pass(issue.end!+interval)).state,'up');
});
test('gaps, transient failures and replayed samples do not fabricate outages',()=>{
  const first=advance(blank,fail(1));
  assert.equal(advance(first,fail(2*interval)).state,'pending');
  assert.equal(advance(first,pass(2)).incidents.length,0);
  assert.equal(advance(first,pass(1)),first);
  assert.equal(advance(first,pass(0)),first);
});
test('old readings and closed incidents roll off, open incidents survive',()=>{
  const down=advance(advance(blank,fail(1)),fail(2));
  assert.equal(advance(down,fail(retention+3)).incidents.length,1);
  const clean=advance(advance(down,pass(3)),pass(retention+4));
  assert.equal(clean.incidents.length,0);
  assert.equal(clean.readings.length,1);
});
test('incomplete, duplicate and unrelated batches cannot be saved',()=>{
  const snapshot=empty([...list,{...target,id:'other'}]);
  const a={id:'site',reading:pass(10)};
  for(const batch of [[a],[a,a],[a,{...a,id:'unexpected'}]]){
    assert.throws(()=>transition(snapshot,batch));
  }
});
test('overlapping ticks and restarts do not repeat fresh measurements',async()=>{
  const dir=folder();
  let calls=0;
  const sample=async()=>{calls++;return pass(Date.now());};
  const c=collector(dir,list,sample);
  await Promise.all([c.tick(),c.tick(),c.tick()]);
  const restart=collector(dir,list,sample);
  await restart.tick();
  assert.equal(calls,1);
  assert.deepEqual(restart.get(),c.get());
  const changed=collector(dir,[{...target,contains:'new'}],sample);
  assert.equal(changed.get().series[0]!.state,'unknown');
  await changed.tick();
  assert.equal(calls,2);
});
test('Keel resumes between measurement and publish without a second request',async()=>{
  const dir=folder();
  const active=join(dir,'active.json');
  const store=new FileStore(active);
  const engine=new Keel({store});
  const id=await engine.enqueue(defineWorkflow('pulse-sweep',async()=>true),list);
  const now=Date.now();
  const result=[{id:target.id,reading:pass(now)}];
  await store.saveStep({runId:id,name:'measure',index:0,status:'completed',attempts:1,result,startedAt:now,finishedAt:now});
  let requests=0;
  const sample=async()=>{requests++;return fail(Date.now());};
  const c=collector(dir,list,sample);
  await c.tick();
  assert.deepEqual(c.get().series[0]!.readings,[pass(now)]);
  copyFileSync(join(dir,'previous.json'),active);
  const reload=collector(dir,list,sample);
  await reload.tick();
  assert.deepEqual(reload.get(),c.get());
  assert.equal(requests,0);
});
