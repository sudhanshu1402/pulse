export interface Target { id:string; name:string; url:string; contains:string; assets?:true }
export interface Reading { at:number; ms:number; code:number; issue:string|null }
export interface Incident { start:number; confirmed:number; end:number|null; reason:string }
export type State = 'unknown'|'up'|'pending'|'down';
export interface Series {
  target:Target; readings:Reading[]; incidents:Incident[]; state:State
}
export interface Snapshot { series:Series[]; updated:number; interval:number }
export const interval = 300_000;
export const retention = 7*24*60*60*1000;

export function targets(value:unknown):Target[] {
  if (!Array.isArray(value) || !value.length || value.length > 20) throw Error('Choose 1 to 20 targets');
  const ids=new Set<string>(), urls=new Set<string>();
  return value.map(t=>{
    if (!t || (t.assets!==undefined && t.assets!==true) || typeof t.id!=='string' || !/^[a-z][a-z0-9-]{0,35}$/.test(t.id) ||
        typeof t.name!=='string' || !t.name.trim() || t.name.length>60 ||
        typeof t.url!=='string' || typeof t.contains!=='string' || !t.contains.trim() || t.contains.length>160) {
      throw Error('Invalid target definition');
    }
    const u=new URL(t.url);
    if (u.protocol!=='https:' || u.username || u.password || u.search || u.hash || u.port ||
        ids.has(t.id) || urls.has(u.href)) throw Error('Use a unique public HTTPS address and ID');
    ids.add(t.id); urls.add(u.href);
    return {id:t.id, name:t.name.trim(),url:u.href,contains:t.contains,...(t.assets?{assets:true as const}:{})};
  });
}

export function empty(list:Target[]):Snapshot {
  return {series:list.map(target=>({target,readings:[],incidents:[],state:'unknown'})),updated:0,interval};
}

export function advance(s:Series,r:Reading):Series {
  const previous=s.readings.at(-1);
  if(previous && previous.at>=r.at) return s;
  const cutoff=r.at-retention;
  const incidents=s.incidents.filter(i=>i.end===null || i.end>=cutoff);
  let state:State='up';
  const open=incidents.at(-1);
  if(r.issue===null){
    if(open && open.end===null) incidents[incidents.length-1]={...open,end:r.at};
  } else if(open && open.end===null){
    state='down';
  } else if(previous?.issue && r.at-previous.at<=interval*1.5){
    state='down';
    incidents.push({start:previous.at,confirmed:r.at,end:null,reason:previous.issue});
  } else state='pending';
  return {target:s.target,readings:[...s.readings.filter(x=>x.at>cutoff),r],incidents,state};
}

export function transition(snap:Snapshot, batch:{id:string;reading:Reading}[]):Snapshot {
  const byId=new Map(batch.map(m=>[m.id,m.reading]));
  if(batch.length!==snap.series.length || byId.size!==batch.length) throw Error('Incomplete batch');
  const series=snap.series.map(s=>{
    const r=byId.get(s.target.id);
    if(!r) throw Error('Unknown endpoint');
    return advance(s,r);
  });
  return {series,interval,updated:Math.max(...series.map(s=>s.readings.at(-1)!.at))};
}

export function drill(){
  let sample=empty([{id:'example',name:'Sample API',url:'https://example.invalid/',contains:'ok'}]).series[0]!;
  return [200,503,503,200].map((code,i)=>{
    sample=advance(sample,{at:Date.UTC(2026,0,1,10,5*i),code,ms:[86,157,173,91][i]!,issue:code===200?null:'HTTP 503'});
    return sample;
  });
}
