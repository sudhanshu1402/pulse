import test from 'node:test';
import assert from 'node:assert/strict';
import {probe} from '../src/probe.js';
import {targets} from '../src/model.js';
import config from '../targets.json' with {type:'json'};

const page={id:'lab',name:'Lab',url:'https://lab.invalid/docs/',contains:'Healthy',assets:true} as const;
const markup='Healthy<link href="../a.css" rel="stylesheet"><script defer src="app.js"></script>';
function fake(html:string,script:()=>Response){
  const seen:string[]=[];
  const request:typeof fetch=async (input,options)=>{
    const url=String(input);
    seen.push(url);
    assert.equal(options?.redirect,'manual');
    if(url===page.url)return new Response(html);
    assert.equal(new Headers(options?.headers).get('range'),'bytes=0-127');
    if(url.endsWith('.css'))return new Response('body{}',{headers:{'content-type':'text/css'}});
    if(url.endsWith('logo.svg'))return new Response('<svg/>',{headers:{'content-type':'image/svg+xml'}});
    return script();
  };
  return {seen,request};
}
const js=(body:string)=>new Response(body,{status:206,headers:{'content-type':'application/javascript; charset=utf-8'}});

test('four enabled targets stay within a maximum of 44 page and asset requests',()=>{
  assert.equal(targets(config).length,4);
  assert.ok(targets(config).every(t=>t.assets));
  assert.throws(()=>targets([{...page,assets:'true'}]));
});

test('resolves paths, deduplicates fragments and skips external, credentialed and commented tags',async()=>{
  const sample=fake(markup+'<script src="app.js#again"></script><img src="logo.svg"><img src="//else.invalid/i"><img src="https://user@lab.invalid/i"><!-- <script src="bad"></script> -->',()=>js('let x'));
  assert.equal((await probe(page,sample.request)).issue,null);
  assert.deepEqual(sample.seen,[page.url,'https://lab.invalid/a.css',page.url+'app.js',page.url+'logo.svg']);
});

test('a successful HTML response alone does not make the site healthy',async()=>{
  for(const [response,issue] of [
    [new Response(null,{status:404}),'script HTTP 404'],
    [new Response(null,{status:302}),'script HTTP 302'],
    [new Response('html',{headers:{'content-type':'text/html'}}),'Wrong script content type'],
    [js(''),'Empty script'],[js('<!DOCTYPE html>'),'HTML served as script']
  ] as const){
    const reading=await probe(page,fake(markup,()=>response).request);
    assert.equal(reading.code,200);
    assert.equal(reading.issue,issue);
  }
});

test('bad references and excess requests fail before issuing subrequests',async()=>{
  for(const [html,issue] of [
    ['Healthy','Missing stylesheet reference'],['Healthy<link rel="stylesheet" href="a.css">','Missing script reference'],
    [markup+Array.from({length:9},(_,i)=>'<img src="i'+i+'">').join(''),'Asset budget exceeded'],
    ['unhealthy','Missing content']
  ] as const){
    const sample=fake(html,()=>js('x'));
    assert.equal((await probe(page,sample.request)).issue,issue);
    assert.equal(sample.seen.length,1);
  }
});

test('network errors and the shared deadline cover file checks too',async()=>{
  const sample=fake(markup,()=>{throw Error('connection reset');});
  assert.equal((await probe(page,sample.request)).issue,'Asset network error');
  const wait=setTimeout(()=>{},100);
  try{
    const reading=await probe(page,async(url,options)=>{
      if(url===page.url)return new Response(markup);
      return new Promise<Response>((_,reject)=>options?.signal?.addEventListener('abort',()=>reject(Error('timeout'))));
    },10);
    assert.equal(reading.issue,'Asset timeout');
  }finally{clearTimeout(wait);}
});
