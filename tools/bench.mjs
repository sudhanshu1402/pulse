import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {interval} from '../dist/src/model.js';
import {day} from '../dist/src/summary.js';
import {sweep} from '../dist/src/edge.js';
const db=new DatabaseSync(':memory:');
db.exec(readFileSync('cloud/schema.sql','utf8'));
const env={DB:{prepare(sql){
  const stmt=db.prepare(sql);
  let args=[];
  return {bind(...v){args=v;return this;},async first(){return stmt.get(...args)??null;},async run(){return {meta:stmt.run(...args)};}};
}}};
const count=1000;
let now=Date.UTC(2026,0,1),checks=0;
const sample=async()=>({at:now,ms:30+(checks++%180),code:200,issue:null});
for(let d=0;d<90;d++){
  now+=day;await sweep(now,env,sample);
}
const laps=[];
checks=0;
for(let i=0;i<count;i++){
  now+=interval;
  const before=performance.now();
  await sweep(now,env,sample);
  laps.push(performance.now()-before);
}
laps.sort((a,b)=>a-b);
const {body}=db.prepare('SELECT body FROM pulse WHERE id = 1').get();
const {pages}=JSON.parse(body);
assert.equal(checks,count*4);
assert.equal(pages.length,4);
for(const page of pages){
  assert.equal(page.days.length,90);
  assert.equal(page.recent.length,288);
}
db.close();
console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,sweeps:count,checks,
  p50_ms:+laps[499].toFixed(3),p95_ms:+laps[949].toFixed(3),snapshot_bytes:Buffer.byteLength(body)},null,2));
