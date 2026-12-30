import {switchTone} from './tones.js';
import {defaults,formats,libraryDefaults} from './projects.js';
const env='bg environment ambient exposure direction elevation intensity softness keyColor fill fillAz fillEl fillSize fillColor rim rimAz rimEl rimSize rimColor shadow ao'.split(' ');
const mat='color ink rough spec metal coat opacity width'.split(' ');
const extract=(obj,keys)=>Object.fromEntries(keys.map(key=>[key,obj[key]]));
export function capture(s,scope,name,id=crypto.randomUUID()){
 const item={id,name,scope};
 if(scope==='camera')return {...item,view:structuredClone(extract(s,['camera','ortho','fov','roll']))};
 if(scope!=='surface')item.light=extract(s.global,env);
 if(scope==='surface')item.material=extract(s.objects[s.selected],mat);
 if(scope==='both')item.byKind=Object.fromEntries(s.objects.filter(o=>o.kind!=='platform').map(o=>[o.kind,extract(o,mat)]));
 return item;
}
export function applyTemplate(s,item,allObjects=false){
 if(item.view){
  Object.assign(s,structuredClone(item.view));s.cameraId=item.id;return;
 }
 if(s.tone&&s.tone!=='original')switchTone(s,'original');
 if(item.light){
  Object.assign(s.global,item.light);
  s.envId=item.id;
 }
 s.objects.forEach((o,j)=>{
  const material=item.byKind?.[o.kind]??(item.material&&(allObjects?o.kind!=='platform':j===s.selected)?item.material:null);
  if(material){Object.assign(o,material);o.matId=item.id}
 });
 s.tone='original';
}
export function updateTemplate(s,old,next){
 const merge=(target,base,values)=>{
  if(!base||!values)return;
  for(const key of Object.keys(values))if(target[key]===base[key])target[key]=values[key];
 };
 if(old.view&&s.cameraId===old.id){
  merge(s,old.view,next.view);
  merge(s.camera,old.view.camera,next.view.camera);
  merge(s.camera.pan,old.view.camera.pan,next.view.camera.pan);
 }
 if(s.envId===old.id)merge(s.global,old.light,next.light);
 for(const o of s.objects)if(o.matId===old.id)merge(o,old.material||old.byKind?.[o.kind],next.material||next.byKind?.[o.kind]);
}
export function newBook(){
 const projects=formats.map((_,i)=>defaults(i));
 return {projects,library:structuredClone(libraryDefaults),revision:0};
}
export function picture(s){
 const {selected,closed,approved,tones,exportRatio,exportTransparent,exportShadow,cameraId,envId,...scene}=s;
 const {size,cyclesSamples,...lighting}=s.global;
 scene.global=lighting;
 scene.objects=s.objects.map(({matId,...o})=>o);
 return JSON.stringify(scene);
}
export function storage(book,notify){
 let saved=JSON.stringify([book.projects,book.library]),pending,writing=false,timer;
 async function flush(){
  if(writing||!pending)return;
  writing=true;
  const json=pending;pending=null;
  try{
   const [projects,library]=JSON.parse(json);
   const res=await fetch('/api/book',{method:'PUT',headers:{'Content-Type':'application/json'},keepalive:json.length<48000,body:JSON.stringify({projects,library,revision:book.revision})});
   if(!res.ok)throw Error(res.status===409?'版本冲突，请刷新':'保存失败');
   book.revision=(await res.json()).revision;
   saved=json;notify();
  }catch(err){notify(err.message);pending=null}
  finally{writing=false;if(pending)flush()}
 }
 window.addEventListener('pagehide',flush);
 return ()=>{
  const json=JSON.stringify([book.projects,book.library]);
  if(json===saved&&!writing){pending=null;notify();return}
  pending=json;clearTimeout(timer);timer=setTimeout(flush,180);
 };
}
