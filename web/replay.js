import { Keel } from './keel/runtime.js';
import { MemoryStore } from './keel/store/memory.js';
import { defineWorkflow } from './keel/workflow.js';
self.onmessage=async ({data})=>{
  const store=new MemoryStore();
  const keel=new Keel({store});
  const workflow=defineWorkflow('receipt',async ctx=>{
    const order=await ctx.step('validate',()=>{postMessage({type:'validated'});return {id:'D-104'};});
    const receipt=await ctx.step('issue',()=>{postMessage({type:'issued'});return 'Receipt '+order.id;});
    if(!data){
      const [run]=await store.listRuns();
      postMessage({type:'checkpoint',run,steps:await store.listSteps(run.id)});
      await new Promise(()=>{});
    }
    return ctx.step('deliver',()=>{postMessage({type:'delivered'});return receipt;});
  });
  keel.register(workflow);
  if(data){
    await store.createRun(data.run);
    for(const step of data.steps)await store.saveStep(step);
    const result=await keel.resume(data.run.id);
    postMessage({type:result.status,output:result.output});
  }else{
    await keel.run(workflow,{});
    postMessage({type:'failed'});
  }
};
