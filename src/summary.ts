import { advance, empty, type Snapshot, type Target, type Reading, type Incident, type State } from './model.js';

export const day=86_400_000;
const date=(at:number)=>Math.floor(at/day);
export interface Daily { date:number; total:number; passed:number; ms:number }
interface Page {
  id:string; name:string; url:string; state:State; last:Reading|null; days:Daily[];
  incident:Incident|null; recent:[number,number|null][];
}
export interface Summary { updated:number; pages:Page[] }

function measure(page:Page,r:Reading):Page {
  if(page.last && page.last.at>=r.at)return page;
  const key=date(r.at);
  const days=page.days.filter(d=>d.date>key-90);
  const prev=days.at(-1);
  const stats=prev?.date===key?{...days.pop()!}:{date:key,total:0,passed:0,ms:0};
  stats.total++;
  if(!r.issue){stats.passed++;stats.ms+=r.ms;}
  days.push(stats);
  const recent=page.recent.filter(([at])=>at>r.at-day);
  recent.push([r.at,r.issue?null:r.ms]);
  return {...page,last:r,days,recent};
}

function initial(t:Target):Page{
  return {id:t.id,name:t.name,url:t.url,state:'unknown',last:null,days:[],incident:null,recent:[]};
}
export function localSummary(s:Snapshot):Summary{
  return {updated:s.updated,pages:s.series.map(series=>{
    let page=initial(series.target);
    for(const r of series.readings)page=measure(page,r);
    return {...page,state:series.state,incident:series.incidents.at(-1)??null};
  })};
}
export function updatePage(t:Target,prior:Page|undefined,r:Reading):Page{
  const page=prior?.url===t.url?prior:initial(t);
  if(page.last && page.last.at>=r.at)return page;
  const series=advance({...empty([t]).series[0]!,state:page.state,
    readings:page.last?[page.last]:[],incidents:page.incident?[page.incident]:[]},r);
  return {...measure(page,r),name:t.name,state:series.state,incident:series.incidents.at(-1)??null};
}
