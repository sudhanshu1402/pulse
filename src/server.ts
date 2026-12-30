import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { targets, drill } from './model.js';
import { collector } from './collector.js';

const port=Number(process.argv[2]??4317);
const list=targets(JSON.parse(readFileSync('targets.json','utf8')));
const monitor=collector('.pulse',list);
const files:Record<string,[string,string]>={
  '/':['index.html','text/html'],
  '/style.css':['style.css','text/css'],
  '/app.js':['app.js','text/javascript'],
  '/pulse.svg':['pulse.svg','image/svg+xml']
};
const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  try {
    if(!['GET','HEAD'].includes(req.method??'')){res.writeHead(405).end(); return;}
    const path=req.url?.split('?')[0]??'/';
    if(path==='/api/status'||path==='/api/drill'){
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify(path==='/api/drill'?drill():monitor.get()));
    } else if(Object.hasOwn(files,path)){
      const [file,type]=files[path]!;
      const body=readFileSync('public/'+file);
      res.writeHead(200,{'Content-Type':type+'; charset=utf-8'}).end(body);
    } else res.writeHead(404).end();
  } catch { res.writeHead(503).end(); }
});
server.listen(port,'127.0.0.1',()=>{
  console.log('Pulse is running at http://127.0.0.1:'+port);
  const run=()=>monitor.tick().catch(()=>console.error('Sweep failed. Retrying on the next tick.'));
  void run();
  setInterval(run,10000);
});
