import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {newBook,upgradePalette} from '../WebUI/studio/book.js';
import {pathDefaults} from '../WebUI/studio/projects.js';
import {figures,formats,legacyOrder as legacy} from '../WebUI/studio/manifest.js';

// Only v1 used positional identity. Never infer a legacy ID from current order.
const read=file=>JSON.parse(readFileSync(file,'utf8'));
function write(file,record){
 mkdirSync(dirname(file),{recursive:true});
 writeFileSync(file+'.tmp',JSON.stringify(record,null,2)+'\n');
 renameSync(file+'.tmp',file);
}
function valid(key,value){
 if(key==='library')return Array.isArray(value);
 const spec=figures[formats.indexOf(key)];
 return spec&&value?.camera&&Array.isArray(value.camera.pan)&&value.global&&
  Array.isArray(value.objects)&&value.objects.length===spec.objects.length&&
  value.objects.every((o,i)=>o?.kind===spec.objects[i].kind&&Array.isArray(o.position));
}
export function workspace(root){
 const files=new Map(formats.map(f=>[f,join(root,f.split('.')[0],f,'scene.json')]));
 files.set('library',join(root,'library.json'));
 const old=join(root,'workspace.json');
 const base=newBook(),issues=[],blocked=new Set();
 if(existsSync(old)&&[...files.values()].some(file=>!existsSync(file))){
  let data;
  try{data=read(old)}
  catch{issues.push('旧版工作区无法读取，已保留原文件');data={}}
  if(Array.isArray(data.library))base.library=data.library;
  for(const p of data.projects??[]){
   const key=legacy[p.id],id=formats.indexOf(key);
   if(id>=0&&valid(key,p))base.projects[id]={...p,id};
  }
  upgradePalette(base);
  for(const [key,file] of files){
   if(existsSync(file))continue;
   if(key!=='library'&&!data.projects?.some(p=>legacy[p.id]===key&&valid(key,p)))continue;
   const value=key==='library'?base.library:base.projects[formats.indexOf(key)];
   write(file,{key,revision:0,value:serialize(key,value)});
  }
 }
 function serialize(key,value){
  if(key==='library')return value;
  const {id,...scene}=value;
  return scene;
 }
 const state=newBook();
 state.revisions={};
 state.issues=issues;
 for(const [key,file] of files){
  state.revisions[key]=0;
  if(!existsSync(file))continue;
  try{
   const record=read(file),{value,revision}=record;
   if(record.key!==key||!Number.isSafeInteger(revision)||!valid(key,value))throw Error('记录与项目不匹配');
   if(key==='library')state.library=value;
   else{
    const id=formats.indexOf(key);
    // Previous workspaces had no path options before their first trace.
    // Upgrade only that old starter size, leaving named profiles and custom budgets intact.
    if(value.global.size===2400&&Object.keys(pathDefaults).every(k=>value[k]===undefined)){
     value.global.size=state.projects[id].global.size;
    }
    state.projects[id]={...pathDefaults,...value,id};
   }
   state.revisions[key]=revision;
  }catch(error){
   blocked.add(key);
   issues.push(key+' 本地文件读取失败，已使用只读默认值');
   console.error(file,error.message);
  }
 }
 function put(key,{value,revision}={}){
  if(!files.has(key)||!valid(key,value))return {status:400};
  if(blocked.has(key)||revision!==state.revisions[key])return {status:409};
  const record={key,value:serialize(key,value),revision:revision+1};
  write(files.get(key),record);
  state.revisions[key]=record.revision;
  if(key==='library')state.library=value;
  else{
   const id=formats.indexOf(key);
   state.projects[id]={...record.value,id};
  }
  return {status:200,revision:record.revision};
 }
 return {state,put};
}
