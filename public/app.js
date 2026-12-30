'use strict';
const $ = id => document.getElementById(id);
const esc = v => String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const time = (v,date=false) => new Date(v).toLocaleTimeString([],{
  hour:'2-digit',minute:'2-digit',...(date ? {month:'short',day:'numeric'} : {second:'2-digit'})
});
const duration = ms => ms<60000 ? 'Under a minute' : Math.round(ms/60000)+' min';
const windows = {1:'1 hour',24:'24 hours',168:'7 days'};
const names = {up:'Online',pending:'Checking',down:'Down',unknown:'No data'};
const glyphs = [
  'M4 5h16v14H4zM4 10h16M8 5v5',
  'm3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5',
  'M6 3v18l14-9z',
  'M2 12h5l3-8 4 16 3-8h5'
];
const icon = d => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+d+'"/></svg>';
const tag = s => '<span class="health '+s+'"><i></i>'+names[s]+'</span>';
let data, drill, failed=false, hours=24, current=0, alerts=false, detailId;
const labNames=['Normal','First failure','Confirmed','Recovered'];
const evidence=[
  'A successful check establishes a healthy starting point.',
  'The endpoint returned HTTP 503. Pulse waits for the next check before opening an incident.',
  'Two consecutive checks failed. Pulse opens one incident, backdated to the first failure.',
  'The endpoint returned HTTP 200 and matched its content marker. The incident closed after 10 minutes.'
];
function view(){return ['#incidents','#lab'].includes(location.hash)?location.hash.slice(1):'overview';}
function theme(dark){
  document.documentElement.classList.toggle('dark',dark);
  $('theme').innerHTML=icon(dark?'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0':'M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z');
}
try {theme((localStorage.getItem('theme')||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'))==='dark');}catch{}
$('theme').onclick=()=>{
  const dark=!document.documentElement.classList.contains('dark');
  theme(dark);
  try{localStorage.setItem('theme',dark?'dark':'light');}catch{}
};
function artwork(){
  let svg='<defs><pattern id="dot" width="17" height="17" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".9" fill="currentColor" opacity=".25"/></pattern></defs><rect width="640" height="230" fill="url(#dot)"/>';
  for(let i=0;i<32;i++){
    const d='M-5 '+(142+i*2)+' C130 '+(175-i*3)+' 143 '+(74+i*3)+' 239 '+(116+i*1.9)+' S346 '+(187-i*3)+' 399 '+(97+i*2)+' S490 '+(-50+i*6)+' 537 '+(68+i*2.8)+' S596 '+(165-i*1.4)+' 650 '+(111+i*2.3);
    svg+='<path d="'+d+'" fill="none" stroke="currentColor" stroke-width="1.1" opacity="'+(.12+.32*(1-i/32))+'"/>';
    if(i===3)svg+='<path class="trace" d="'+d+'" fill="none" stroke="currentColor" stroke-width="3"/>';
  }
  $('waves').innerHTML=svg;
}
artwork();
function status(s,now=Date.now()){
  return failed || now-(s.readings.at(-1)?.at??0)>data.interval*1.5 ? 'unknown' : s.state;
}
const cutoff=()=>Date.now()-hours*3600000;
const samples=s=>s.readings.filter(x=>x.at>cutoff());
function ratio(rows){
  if(!rows.length)return '–';
  const good=rows.filter(r=>!r.issue).length;
  return (good===rows.length?'100':(good*100/rows.length).toFixed(2))+'%';
}
function median(rows){
  const v=rows.filter(r=>!r.issue).map(r=>r.ms).sort((a,b)=>a-b);
  return v.length?Math.round((v[Math.floor(v.length/2)]+v[Math.floor((v.length-1)/2)])/2):null;
}
function header(){
  const lab=view()==='lab';
  const list=lab?[drill[current]]:data.series;
  const online=list.filter(s=>(lab?s.state:status(s))==='up').length;
  const states=list.map(s=>lab?s.state:status(s));
  const readings=list.flatMap(s=>lab?s.readings:samples(s));
  const ms=median(readings);
  const state=states.includes('down')?'down':states.includes('unknown')?'unknown':states.includes('pending')?'warning':'up';
  $('hero').dataset.state=state;
  $('headline').textContent=lab?['Sample API online','Waiting for confirmation','Incident detected','Sample API recovered'][current]:
    {up:'All systems operational',unknown:'Waiting for fresh data',warning:'Investigating a failure',down:'Service disruption'}[state];
  $('mode').textContent=lab?'SIMULATION':'SYSTEM STATUS';
  $('note').textContent=lab?'Fictional checks only. Live data stays separate.':failed?'Cannot reach the local monitor. Showing saved readings.':data.updated?
    'Last checked '+time(data.updated)+' · Past '+windows[hours]:'The first sweep is in progress.';
  $('online').innerHTML=online+' <small>/ '+list.length+'</small>';
  $('ratio').textContent=ratio(readings);
  $('latency').innerHTML=ms===null?'–':ms+' <small>ms</small>';
  $('heading').textContent={overview:'Monitors',incidents:'Incidents',lab:'Test lab'}[view()];
  $('period').hidden=lab;
  $('csv').hidden=lab;
  $('schedule').textContent=lab?'Simulated checks do not trigger alerts':failed?'Monitor disconnected':'Automatic checks every 5 minutes';
  $('schedule').previousElementSibling.classList.toggle('stale',failed||lab||state==='unknown');
  document.querySelectorAll('nav a').forEach(a=>{
    if(a.hash==='#'+view())a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  });
}
function strip(rows){
  const count=hours===1?12:36;
  const step=hours*3600000/count, end=Date.now();
  const buckets=Array.from({length:count},()=>[]);
  for(const r of rows){
    const index=count-1-Math.floor((end-r.at)/step);
    buckets[Math.min(index,count-1)]?.push(r);
  }
  return '<span class="strip" aria-hidden="true">'+buckets.map((bucket,i)=>{
    const n=bucket.filter(r=>!r.issue).length;
    const quality=bucket.length?n===0?'bad':n===bucket.length?'good':'mixed':'';
    const title=time(end-(count-i)*step,true)+' · '+(bucket.length?n+'/'+bucket.length+' passed':'No checks');
    return '<i class="'+quality+'" title="'+title+'"></i>';
  }).join('')+'</span>';
}
function overview(){
  let markup='<div class="panel"><div class="row labels"><span>Endpoint</span><span>Status</span><span>Check history</span><span class="right">Latest</span><span></span></div>';
  for(const [i,s] of data.series.entries()){
    const target=s.target, rows=samples(s), last=rows.at(-1);
    const link=new URL(target.url);
    markup+='<button class="row" data-detail="'+target.id+'" aria-haspopup="dialog"><span class="endpoint"><span class="symbol">'+icon(glyphs[i%4])+'</span><span><strong>'+esc(target.name)+'</strong><small>'+esc(link.host+(link.pathname==='/'?'':link.pathname))+'</small></span></span>'+tag(status(s))+strip(rows)+'<span class="right">'+(last?(last.issue?esc(last.issue):last.ms+' ms'):'–')+'</span><svg class="arrow" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button>';
  }
  const count=data.series.reduce((v,s)=>v+samples(s).length,0);
  return markup+'</div><div class="legend"><span><i class="good"></i>Passed</span><span><i class="mixed"></i>Mixed</span><span><i class="bad"></i>Failed</span><span><i></i>No checks</span><span>'+count+' checks · Past '+windows[hours]+'</span></div>';
}
function incidents(){
  const events=data.series.flatMap(s=>s.incidents.map(i=>({...i,name:s.target.name}))).filter(i=>!i.end||i.end>cutoff()).sort((a,b)=>b.start-a.start);
  if(!events.length)return '<div class="drill"><h3>No incidents recorded</h3><p>Pulse opens an incident after two consecutive failures. No incident overlaps the past '+windows[hours]+'.</p><div class="lab-controls"><a class="cta" href="#lab">Try an outage simulation →</a></div></div>';
  return '<div class="panel">'+events.map(i=>'<div class="story"><span class="health '+(i.end?'up':'down')+'">'+(i.end?'Resolved':'Open')+'</span><div><h3>'+esc(i.name)+'</h3><p>'+esc(i.reason)+' · '+time(i.start,true)+' → '+(i.end?time(i.end,true):'Ongoing')+'</p></div><span>'+(i.end?duration(i.end-i.start):'Since '+time(i.start))+'</span></div>').join('')+'</div>';
}
function lab(){
  return '<div class="drill"><h3>Follow a ten-minute outage</h3><p>Step through four simulated responses from a sample API. Each check uses the same incident rules as the live monitor.</p><div class="lab-track">'+drill.map((s,i)=>'<button data-step="'+i+'" aria-pressed="'+(current===i)+'"><small>'+new Date(s.readings.at(-1).at).toISOString().slice(11,16)+' UTC</small><b>'+labNames[i]+'</b>'+tag(s.state)+'</button>').join('')+'</div><p aria-live="polite">'+evidence[current]+'</p><div class="lab-controls"><button class="cta" id="next">'+(current===3?'Replay':'Next check →')+'</button><a href="#overview">Back to live status</a></div></div>';
}
function details(){
  const s=data.series.find(x=>x.target.id===detailId);
  if(!s)return;
  const rows=samples(s),ms=median(rows);
  $('dialog-body').innerHTML='<h2 id="dialog-title">'+esc(s.target.name)+'</h2><a class="url" href="'+esc(s.target.url)+'" target="_blank" rel="noopener">'+esc(s.target.url)+' ↗</a><div class="details"><div class="meter-label">Current state'+tag(status(s))+'</div><div class="meter-label">Checks passed<b>'+rows.filter(r=>!r.issue).length+' of '+rows.length+' · '+ratio(rows)+'</b></div><div class="meter-label">Median response<b>'+(ms===null?'–':ms+' ms')+'</b></div></div><h3>Recent checks</h3><table><thead><tr><th>Local time</th><th>Result</th><th>Response</th></tr></thead><tbody>'+rows.slice(-8).reverse().map(r=>'<tr><td>'+time(r.at,true)+'</td><td>'+esc(r.issue||'HTTP '+r.code)+'</td><td>'+r.ms+' ms</td></tr>').join('')+'</tbody></table><p style="margin-top:16px">A pass requires a 2xx response and the text “'+esc(s.target.contains)+'”. The median counts successful checks only.</p>';
  $('modal').setAttribute('aria-labelledby','dialog-title');
  if(!$('modal').open)$('modal').showModal();
}
function paint(){
  if(!data||!drill)return;
  const active=document.activeElement;
  const key=active?.dataset.detail, step=active?.dataset.step, next=active?.id==='next';
  header();
  $('content').innerHTML={overview,incidents,lab}[view()]();
  if(key)document.querySelector('[data-detail="'+key+'"]')?.focus({preventScroll:true});
  if(step)document.querySelector('[data-step="'+step+'"]')?.focus({preventScroll:true});
  if(next)$('next')?.focus({preventScroll:true});
  if($('modal').open)details();
}
$('period').onclick=e=>{
  const b=e.target.closest('[data-h]'); if(!b)return;
  hours=Number(b.dataset.h);
  for(const el of $('period').children)el.setAttribute('aria-pressed',String(el===b));
  paint();
};
$('content').onclick=e=>{
  const b=e.target.closest('button'); if(!b)return;
  if(b.dataset.detail){detailId=b.dataset.detail;details();return;}
  if(b.id==='next')current=(current+1)%4;
  else if(b.dataset.step)current=Number(b.dataset.step);
  paint();
};
$('close').onclick=()=>$('modal').close();
$('modal').onclick=e=>{if(e.target!==$('modal'))return;
  const box=e.target.getBoundingClientRect();
  if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)e.target.close();};
window.onhashchange=()=>{ $('modal').close();current=0;paint(); };
function message(text){$('message').textContent=text;$('message').hidden=!text;}
$('alerts').onclick=async()=>{
  if(!('Notification' in window)){message('Browser alerts are unavailable here. Incidents are still logged.');return;}
  try{
    alerts=!alerts && await Notification.requestPermission()==='granted';
    $('alerts').classList.toggle('on',alerts);
    $('alerts').querySelector('span').textContent=alerts?'Alerts on':'Alerts off';
    message(alerts?'This tab will notify you when an incident opens or recovers. Keep it open.':Notification.permission==='denied'?'Notifications are blocked by your browser. Incidents are still logged.':'');
  }catch{message('Notifications could not be enabled in this browser.');}
};
function notify(before,after){
  if(!alerts||!before)return;
  for(const s of after.series){
    const previous=before.series.find(x=>x.target.id===s.target.id)?.state;
    if(!previous||previous===s.state||after.updated-s.readings.at(-1)?.at>after.interval*1.5||Date.now()-after.updated>after.interval*1.5)continue;
    const change=s.state==='down'?'Incident confirmed':previous==='down'&&s.state==='up'?'Recovered':null;
    if(change)try{new Notification(change,{body:s.target.name,tag:s.target.id});}catch{message(change+' · '+s.target.name);}
  }
}
$('csv').onclick=()=>{
  if(!data)return;
  const csv=['time_utc,endpoint,http_code,response_ms,result'];
  for(const s of data.series)for(const r of samples(s))csv.push([new Date(r.at).toISOString(),s.target.id,r.code,r.ms,r.issue||'passed'].join(','));
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([csv.join('\n')+'\n'],{type:'text/csv'}));
  a.download='pulse-'+hours+'h.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
async function get(url){
  const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw Error('Offline');
  return r.json();
}
async function sync(){
  try{
    const [fresh,example]=await Promise.all([get('/api/status'),drill||get('/api/drill')]);
    notify(data,fresh);
    data=fresh;drill=example;failed=false;paint();
  }catch{
    failed=true;
    if(data)paint();
    else {$('headline').textContent='Monitor unavailable';$('note').textContent='Retrying in 15 seconds.';$('hero').dataset.state='unknown';}
  }finally{setTimeout(sync,15000);}
}
sync();
