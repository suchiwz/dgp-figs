import {cpSync,copyFileSync,readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const out=join(root,'.pages','dgp-figs');
const vendor=join(root,'vendor','USTC-DGP');
mkdirSync(out,{recursive:true});
// Only publish the client, chapter defaults and viewer dependencies.
for(const file of ['book.css','studio-ui.css','chapters','bunny'])
 cpSync(join(root,'WebUI',file),join(out,file),{recursive:true});
for(const file of ['style.css','ui','core'])
 cpSync(join(vendor,'WebUI',file),join(out,file),{recursive:true});
copyFileSync(join(vendor,'LICENSE'),join(out,'USTC-DGP-LICENSE.txt'));
const page=readFileSync(join(root,'WebUI','index.html'),'utf8');
// Pages caches module dependencies separately from the HTML entry point.
const imports={};
function versioned(path){
 const digest=createHash('sha256').update(readFileSync(join(out,path))).digest('hex').slice(0,12);
 return path+'?v='+digest;
}
for(const dir of ['bunny','chapters']){
 for(const file of readdirSync(join(out,dir))){
  if(!file.endsWith(dir==='bunny'?'.js':'.json'))continue;
  const path='./'+dir+'/'+file;
  imports[path]=versioned(path);
 }
}
const template=page.replace('<html lang=', '<html data-pages lang=')
 .replace(/href="([^"]+\.css)"/g,(_,path)=>'href="'+versioned(path)+'"')
 .replace('<script type="module" src="bunny/editor.js">',
  '<script type="importmap">'+JSON.stringify({imports})+'</script>\n'+
  `<script type="module">
const url=new URL(location.href);
let latest;
try{
 const response=await fetch('./release.txt?t='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(3000)});
 if(response.ok)latest=(await response.text()).trim();
}catch{}
if(/^[a-f0-9]{16}$/.test(latest)&&latest!=='__RELEASE__'&&url.searchParams.get('v')!==latest){
 url.searchParams.set('v',latest);
 location.replace(url);
}else{
 await import('${imports['./bunny/editor.js']}');
}`);
const release=createHash('sha256').update(template).digest('hex').slice(0,16);
const html=template.replace('__RELEASE__',release);
writeFileSync(join(out,'release.txt'),release+'\n');
writeFileSync(join(out,'index.html'),html);
writeFileSync(join(out,'.nojekyll'),'');
console.log(out);
