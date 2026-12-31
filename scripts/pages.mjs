import {cpSync,copyFileSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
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
writeFileSync(join(out,'index.html'),page.replace('<html lang=', '<html data-pages lang='));
writeFileSync(join(out,'.nojekyll'),'');
console.log(out);
