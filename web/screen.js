const $=id=>document.getElementById(id);
const day=86_400_000;
const stamp=at=>new Date(at).toISOString().slice(0,16).replace('T',' ');
const names={up:'Online',down:'Incident',pending:'Checking',unknown:'No data'};
const text=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;return el;};
const percent=(pass,n)=>n?(n===pass?'100':Math.min(99.99,100*pass/n).toFixed(2))+'%':'—';
let report,selected,offline=false;
const fresh=p=>!offline&&p.last&&Math.abs(Date.now()-p.last.at)<450000?p.state:'unknown';
const today=()=>Math.floor(Date.now()/day);
for(let i=0;i<34;i++){
  const d='M-10 '+(95+i*2)+' C100 '+(164-i*3)+' 110 '+(32+i*4)+' 204 '+(103+i*1.7)+' S320 '+(-90+i*9)+' 389 '+(54+i*3)+' S486 '+(160-i*2)+' 530 '+(104+i*2);
  $('art').insertAdjacentHTML('beforeend','<path d="'+d+'" stroke="currentColor" fill="none" opacity="'+(.5-i*.012)+'"/>');
}
function render(){
  const pages=report?.pages??[];
  const states=pages.map(fresh);
  const problem=states.includes('down')||states.includes('pending');
  const unknown=states.includes('unknown')||!states.length;
  $('health').textContent=problem?(states.includes('down')?'Service disruption':'Confirming a failure'):unknown?'Awaiting fresh data':'All systems operational';
  document.querySelector('.hero').dataset.state=problem?'problem':unknown?'unknown':'up';
  $('mode').textContent=(report?.local?'Local preview':'System status')+' · Every 5 min';
  $('stamp').textContent=offline?'Feed unavailable. Retrying in one minute.':report?.updated?'Checked '+stamp(report.updated)+' UTC':'Waiting for the first check.';
  const focus=document.activeElement?.dataset.page;
  $('history').replaceChildren();
  for(const p of pages){
    const row=document.createElement('button');
    row.className='row';row.dataset.page=p.id;
    row.setAttribute('aria-pressed',String(selected===p.id));
    const label=text('span',''),summary=text('span',''),track=text('span','');
    label.append(text('strong',p.name),text('small',names[fresh(p)]));
    track.className='track';track.setAttribute('aria-hidden','true');
    let total=0,passed=0;
    const days=new Map(p.days.map(d=>[d.date,d]));
    for(let date=today()-89;date<=today();date++){
      const d=days.get(date);
      const bar=text('i','');
      bar.className=!d?'missing':!d.passed?'bad':d.passed===d.total?'':'partial';
      bar.title=stamp(date*day).slice(0,10)+' · '+(d?d.passed+'/'+d.total+' passed':'No checks');
      total+=d?.total??0;passed+=d?.passed??0;track.append(bar);
    }
    summary.append(text('strong',percent(passed,total)),text('small',total.toLocaleString()+' checks'));
    row.append(label,track,summary);
    row.onclick=()=>{selected=p.id;render();};
    $('history').append(row);
    if(focus===p.id)row.focus({preventScroll:true});
  }
  draw();
}
function draw(){
  const p=report?.pages.find(x=>x.id===selected);
  if(!p){$('plot').textContent='No measurements yet.';return;}
  const wide=$('range').value==='90';
  const hours=Number($('range').value);
  const until=Date.now(),start=wide?(today()-89)*day:until-hours*3600000;
  const values=wide?p.days.map(d=>({at:d.date*day,n:d.total,pass:d.passed,ms:d.passed?Math.round(d.ms/d.passed):null})):
    p.recent.map(([at,ms])=>({at,ms,pass:ms===null?0:1,n:1}));
  const rows=values.filter(r=>r.at>=start&&r.at<=until);
  const ok=rows.filter(r=>r.ms!==null);
  const width=Math.max(212,$('plot').clientWidth),max=Math.max(100,...ok.map(r=>Math.ceil(r.ms/100)*100));
  const x=t=>54+(width-62)*(t-start)/(wide?89*day:hours*3600000);
  const y=v=>155-135*v/max;
  let svg='<svg viewBox="0 0 '+width+' 194" role="img" aria-label="Response time in milliseconds. Values are listed below.">';
  for(const tick of [0,max/2,max])svg+='<text x="0" y="'+(y(tick)+4)+'">'+tick+'</text><line x1="48" x2="'+width+'" y1="'+y(tick)+'" y2="'+y(tick)+'"/>';
  svg+='<text x="48" y="184">'+(wide?'89 days ago':hours+'h ago')+'</text><text text-anchor="end" x="'+width+'" y="184">'+(wide?'Today':'Now')+'</text>';
  let last;
  for(const r of rows){
    if(r.ms===null){last=undefined;continue;}
    if(last&&r.at-last.at<=(wide?day:450000))svg+='<path d="M'+x(last.at)+' '+y(last.ms)+' L'+x(r.at)+' '+y(r.ms)+'" stroke="currentColor" stroke-width="1.7"/>';
    svg+='<circle cx="'+x(r.at)+'" cy="'+y(r.ms)+'" r="'+(ok.length<20?4:2)+'"><title>'+stamp(r.at)+' UTC · '+r.ms+' ms</title></circle>';
    last=r;
  }
  $('chart-name').textContent=p.name;
  $('chart-name').append(text('span',wide?'Daily mean · ms':'Individual checks · ms'));
  $('plot').innerHTML=svg+'</svg>';
  $('caption').textContent=ok.length?'Successful responses only. '+(wide?'Days with readings':'Recorded checks')+' in this window: '+rows.length+'.':'No passing checks in this window.';
  if(p.last?.issue)$('caption').textContent+=' Latest check · '+p.last.issue+'.';
  if(p.incident)$('caption').textContent+=' Latest incident started '+stamp(p.incident.start)+' UTC ('+p.incident.reason+')'+(p.incident.end?' and recovered '+stamp(p.incident.end)+' UTC.':'. Recovery unconfirmed.');
  $('values').replaceChildren(...rows.reverse().map(r=>{
    const tr=text('tr','');
    tr.append(text('td',stamp(r.at).slice(0,wide?10:16)),text('td',r.pass+'/'+r.n),text('td',r.ms===null?'—':r.ms+' ms'));return tr;
  }));
}
$('range').onchange=draw;
new ResizeObserver(draw).observe($('plot'));
async function sync(){
  try{
    const res=await fetch('api/summary',{signal:AbortSignal.timeout(8000)});
    if(!res.ok)throw Error();
    const body=await res.json();
    if(!body.pages?.length)throw Error();
    report=body;offline=false;
    if(!report.pages.some(p=>p.id===selected))selected=report.pages[0].id;
  }catch{offline=true;}
  render();setTimeout(sync,60000);
}
sync();

let worker,saved,phase='start';
const counter=['validated','issued','delivered'];
function next(state,label,msg){
  phase=state;$('run').textContent=label;$('run').disabled=false;$('event').textContent=msg;
}
function reset(){
  worker?.terminate();worker=undefined;saved=null;
  for(const id of counter)$(id).textContent='0';
  next('start','Start sample order','Synthetic order D-104. No payments or messages leave this tab.');
}
function run(checkpoint){
  $('run').disabled=true;
  const w=new Worker('replay.js',{type:'module'});worker=w;
  function fail(){w.terminate();next('reset','Try again','The worker could not finish. Reset the experiment to retry.');}
  w.onerror=()=>{if(worker===w)fail();};
  w.onmessage=({data})=>{
    if(worker!==w)return;
    if(counter.includes(data.type))$(data.type).textContent=String(Number($(data.type).textContent)+1);
    else if(data.type==='checkpoint'){
      saved=data;next('kill','Stop worker','Two steps saved. The worker is waiting before delivery.');
    }else if(data.type==='completed'&&counter.every(id=>$(id).textContent==='1')){
      w.terminate();next('reset','Run again',data.output+' delivered. Keel reused both saved steps. One receipt issued, one delivered.');
    }else fail();
  };
  w.postMessage(checkpoint);
}
$('run').onclick=()=>{
  if(phase==='kill'){
    worker.terminate();worker=undefined;
    next('resume','Resume with Keel','Worker stopped. This tab holds the checkpoint for a new worker.');
  }else{
    if(phase==='reset')reset();
    run(saved);
  }
};
$('reset').onclick=reset;
