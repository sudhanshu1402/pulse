import { interval, targets, type Reading, type Target } from './model.js';
import { probe } from './probe.js';
import { updatePage, type Summary } from './summary.js';
import config from '../targets.json' with {type:'json'};

const list=targets(config);
interface Row {slot:number; body:string; pending:string}
export interface Statement {
  bind(...values:(number|string)[]):Statement;
  first():Promise<Row|null>;
  run():Promise<{meta:{changes:number}}>;
}
export interface Bindings {
  DB:{prepare(sql:string):Statement};
  ASSETS:{fetch(req:Request):Promise<Response>};
  TELEGRAM_BOT_TOKEN?:string;
  TELEGRAM_CHAT_ID?:string;
}
const read=(env:Bindings)=>env.DB.prepare('SELECT slot,body,pending FROM pulse WHERE id=1').first();
const write='INSERT INTO pulse(id,slot,body,pending) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET slot=excluded.slot, body=excluded.body, pending=excluded.pending WHERE pulse.slot < excluded.slot AND pulse.slot=? AND pulse.pending=?';

export async function telegram(env:Bindings,text:string,request:typeof fetch=fetch):Promise<boolean>{
  if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID)return false;
  try{
    const res=await request('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/sendMessage',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),headers:{'content-type':'application/json'},
      body:JSON.stringify({chat_id:env.TELEGRAM_CHAT_ID,text,link_preview_options:{is_disabled:true}})
    });
    return res.ok && (await res.json() as {ok?:boolean}).ok===true;
  }catch{return false;}
}

export async function sweep(at:number,env:Bindings,sample:(t:Target)=>Promise<Reading>=probe,send=telegram){
  const slot=Math.floor(at/interval);
  const row=await read(env);
  if(row && row.slot>=slot)return;
  const prior:Summary=row?JSON.parse(row.body):{updated:0,pages:[]};
  const changes:string[]=[];
  const batch=await Promise.all(list.map(t=>sample(t)));
  const pages=list.map((t,i)=>{
    const old=prior.pages.find(p=>p.id===t.id&&p.url===t.url);
    const page=updatePage(t,old,batch[i]!);
    if(page.state==='down'&&old?.state!=='down')changes.push(t.name+' · DOWN · '+page.last?.issue);
    if(page.state==='up'&&old?.state==='down')changes.push(t.name+' · RECOVERED');
    return page;
  });
  const updated=Math.max(...pages.map(p=>p.last!.at));
  const enabled=env.TELEGRAM_BOT_TOKEN&&env.TELEGRAM_CHAT_ID;
  const note=changes.length?'Pulse · '+new Date(updated).toISOString()+'\n'+changes.join('\n'):'';
  const pending=enabled?[row?.pending,note].filter(Boolean).join('\n').slice(-3800):'';
  const result=await env.DB.prepare(write).bind(slot,JSON.stringify({updated,pages}),pending,row?.slot??-1,row?.pending??'').run();
  if(!result.meta.changes||!pending)return;
  if(await send(env,pending)){
    await env.DB.prepare("UPDATE pulse SET pending='' WHERE id=1 AND slot=? AND pending=?").bind(slot,pending).run();
  }else console.warn('Pulse alert pending. Retry at the next sweep.');
}

export default {
  async scheduled(event:{scheduledTime:number},env:Bindings){
    if(Math.abs(Date.now()-event.scheduledTime)>interval)return;
    await sweep(event.scheduledTime,env);
  },
  async fetch(req:Request,env:Bindings){
    if(!['GET','HEAD'].includes(req.method))return new Response(null,{status:405});
    const {pathname}=new URL(req.url);
    if(pathname!=='/api/summary')return env.ASSETS.fetch(req);
    const headers={'Content-Type':'application/json','Access-Control-Allow-Origin':'*',
      'Cache-Control':'public, max-age=30','X-Content-Type-Options':'nosniff'};
    try{
      const row=await read(env);
      if(row)return new Response(req.method==='HEAD'?null:row.body,{headers});
    }catch{}
    return new Response(null,{status:503,headers});
  }
};
