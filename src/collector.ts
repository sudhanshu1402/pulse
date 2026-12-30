import { Keel, FileStore, defineWorkflow } from '@sudhanshu1402/keel';
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { empty, interval, targets, transition, type Snapshot, type Target } from './model.js';
import { probe } from './probe.js';

export function collector(folder:string, list:Target[], sample:(t:Target)=>ReturnType<typeof probe>=probe){
  mkdirSync(folder,{recursive:true,mode:0o700});
  const history=join(folder,'history.json');
  const job=join(folder,'active.json');
  const lastJob=join(folder,'previous.json');
  function read():Snapshot{
    if(!existsSync(history))return empty(list);
    const snap:Snapshot=JSON.parse(readFileSync(history,'utf8'));
    const series=empty(list).series.map(blank=>{
      const prev=snap.series.find(s=>s.target.id===blank.target.id);
      if(!prev || prev.target.url!==blank.target.url || prev.target.contains!==blank.target.contains)return blank;
      return {...prev,target:blank.target};
    });
    return {interval,series,updated:Math.max(...series.map(s=>s.readings.at(-1)?.at??0))};
  }
  let snapshot=read();
  async function execute(){
    const store=new FileStore(job);
    const engine=new Keel({store});
    const workflow=defineWorkflow('pulse-sweep',async(ctx,input:unknown)=>{
      const selected=targets(input);
      const batch=await ctx.step('measure',()=>Promise.all(selected.map(async t=>({id:t.id,reading:await sample(t)}))));
      await ctx.step('publish',()=>{
        const next=transition(snapshot,batch);
        writeFileSync(history+'.tmp',JSON.stringify(next),{mode:0o600,flush:true});
        renameSync(history+'.tmp',history);
        snapshot=next;
        return next.updated;
      });
      return 'saved';
    });
    engine.register(workflow);
    const prior=(await store.listRuns())[0];
    if(prior && JSON.stringify(prior.input)!==JSON.stringify(list)){
      renameSync(job,lastJob);
      return;
    }
    const result=prior ? await engine.resume(prior.id) : await engine.run(workflow,list);
    if(result.status!=='completed')throw Error('Sweep did not finish');
    renameSync(job,lastJob);
  }
  let pending:Promise<void>|undefined;
  async function tick(){
    if(existsSync(job))await execute();
    if(snapshot.series.some(s=>Date.now()-(s.readings.at(-1)?.at??0)>=interval-1000))await execute();
  }
  return {
    get:()=>snapshot,
    tick:()=>pending??=(tick().finally(()=>{pending=undefined;}))
  };
}
