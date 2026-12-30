import {cpSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
const root='dist/site';
const pkg='node_modules/@sudhanshu1402/keel';
cpSync('web',root,{recursive:true});
mkdirSync(root+'/keel/store',{recursive:true});
cpSync('public/pulse.svg',root+'/pulse.svg');
cpSync(pkg+'/LICENSE',root+'/keel/LICENSE.txt');
for(const name of ['runtime','workflow','errors','retry','store/serialize','store/memory']){
  const js=readFileSync(pkg+'/dist/'+name+'.js','utf8')
    .replace("import { randomUUID } from 'node:crypto';",'const randomUUID = () => crypto.randomUUID();')
    .replace(/\/\/# sourceMappingURL=.*/, '');
  if(js.includes("from 'node:"))throw Error('Keel module requires Node');
  writeFileSync(root+'/keel/'+name+'.js',js);
}
