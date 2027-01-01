type Kind = 'stylesheet'|'script'|'image';
const mime = {
  stylesheet: /^text\/css$/i,
  script: /^(application|text)\/(x-)?(java|ecma)script$/i,
  image: /^image\//i
};

function references(html:string,page:string){
  const files=new Map<string,Kind>();
  const origin=new URL(page).origin;
  for(const match of html.replace(/<!--[\s\S]*?-->/g,'').matchAll(/<(script|link|img)\b([^>]{0,4096})>/gi)){
    const tag=match[1]!.toLowerCase();
    const attrs=new Map<string,string>();
    for(const a of match[2]!.matchAll(/\s([a-z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+))/gi)){
      attrs.set(a[1]!.toLowerCase(),a[2]??a[3]??a[4]??'');
    }
    const kind=tag==='link'?'stylesheet':tag==='img'?'image':'script';
    if(kind==='stylesheet' && !/(^|\s)stylesheet(\s|$)/i.test(attrs.get('rel')||''))continue;
    const path=attrs.get(kind==='stylesheet'?'href':'src');
    if(!path)continue;
    let url:URL;
    try {url=new URL(path.replace(/&amp;/g,'&'),page);}catch{continue;}
    if(url.protocol!=='https:' || url.origin!==origin || url.username || url.password)continue;
    url.hash='';
    files.set(url.href,kind);
    if(files.size>10)break;
  }
  return files;
}

export async function checkAssets(html:string,page:string,request:typeof fetch,signal:AbortSignal){
  const files=references(html,page);
  if(files.size>10)return 'Asset budget exceeded';
  for(const type of ['stylesheet','script'] as const){
    if(![...files.values()].includes(type))return 'Missing '+type+' reference';
  }
  for(const [url,kind] of files){
    try {
      const res=await request(url,{redirect:'manual',signal,cache:'no-store',headers:{range:'bytes=0-127'}});
      const reader=res.body?.getReader();
      try {
        if(!res.ok)return kind+' HTTP '+res.status;
        const type=res.headers.get('content-type')?.split(';')[0]?.trim()??'';
        if(!mime[kind].test(type))return 'Wrong '+kind+' content type';
        const chunk=await reader?.read();
        if(!chunk?.value?.length)return 'Empty '+kind;
        const sample=new TextDecoder().decode(chunk.value.subarray(0,128));
        if(/^\s*<(?:!doctype\s+html|html\b)/i.test(sample))return 'HTML served as '+kind;
      } finally {await reader?.cancel().catch(()=>{});}
    }catch{return signal.aborted?'Asset timeout':'Asset network error';}
  }
  return null;
}
