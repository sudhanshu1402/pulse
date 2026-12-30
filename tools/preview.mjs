import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {extname} from 'node:path';
import {localSummary} from '../dist/src/summary.js';
const types={'.svg':'image/svg+xml','.css':'text/css','.html':'text/html','.js':'text/javascript','.txt':'text/plain'};
createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  try{
    if(!['GET','HEAD'].includes(req.method))return res.writeHead(405).end();
    const path=new URL(req.url,'http://localhost').pathname;
    if(path==='/api/summary'){
      const r=await fetch('http://127.0.0.1:4317/api/status',{signal:AbortSignal.timeout(3000)});
      if(!r.ok)throw Error();
      return res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'}).end(JSON.stringify({...localSummary(await r.json()),local:true}));
    }
    const file=path==='/'?'/index.html':path;
    if(!/^\/(?:keel\/(?:store\/)?)?[a-zA-Z-]+\.[a-z]+$/.test(file)||!types[extname(file)])return res.writeHead(404).end();
    const body=readFileSync('dist/site'+file);
    res.writeHead(200,{'Content-Type':types[extname(file)]+'; charset=utf-8','Content-Security-Policy':"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}).end(body);
  }catch{res.writeHead(503).end();}
}).listen(4320,'127.0.0.1',()=>console.log('Pulse report at http://127.0.0.1:4320/'));
