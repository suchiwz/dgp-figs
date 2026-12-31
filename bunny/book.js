import {switchTone} from './tones.js';
import {restoreFloor,defaultTone,defaults,formats,libraryDefaults} from './projects.js';
const env='reflection panelAngle panelSpread keyOn fillOn rimOn bg environment ambient exposure direction elevation intensity softness keyColor fill fillAz fillEl fillSize fillColor rim rimAz rimEl rimSize rimColor shadow'.split(' ');
const mat='color ink rough spec metal coat coatRough opacity width'.split(' ');
const extract=(obj,keys)=>Object.fromEntries(keys.map(key=>[key,obj[key]]));
export function resetLighting(scene,source,shared){
 const values={...source,...shared};
 for(const k of env){
  if(values[k]!==undefined)scene.global[k]=values[k];
  else if(k.endsWith('On'))scene.global[k]=true;
 }
}
export function capture(s,scope,name,id=crypto.randomUUID()){
 const item={id,name,scope};
 if(scope==='camera')return {...item,view:structuredClone(extract(s,['camera','ortho','fov','roll']))};
 if(scope!=='surface')item.light=extract(s.global,env);
 if(scope==='surface')item.material=extract(s.objects[s.selected],mat);
 if(scope==='both')item.byKind=Object.fromEntries(s.objects.filter(o=>o.kind!=='platform').map(o=>[o.kind,extract(o,mat)]));
 return item;
}
export function materialFor(t,kind){
 if(t.byKind?.[kind])return t.byKind[kind];
 if(kind.startsWith('ch9_')&&t.byKind?.['100']){
  const {width,opacity,...surface}=t.byKind['100'];
  return surface;
 }
}
export function applyTemplate(s,item,allObjects=false){
 if(item.view){
  Object.assign(s,structuredClone(item.view));s.cameraId=item.id;return;
 }
 if(item.light&&item.byKind)switchTone(s,item.id==='satin'?'satin':'original');
 if(item.light){
  for(const k of env)if(item.light[k]!==undefined)s.global[k]=item.light[k];
  s.envId=item.id;
 }
 s.objects.forEach((o,j)=>{
  const material=materialFor(item,o.kind)??(item.material&&(allObjects?o.kind!=='platform':j===s.selected)?item.material:null);
  if(material){Object.assign(o,material);o.matId=item.id}
 });

}
export function updateTemplate(s,old,next){
 const merge=(target,base,values)=>{
  if(!base||!values)return;
  for(const key of Object.keys(values))if(values[key]!==undefined&&target[key]===base[key])target[key]=values[key];
 };
 if(old.view&&s.cameraId===old.id){
  merge(s,old.view,next.view);
  merge(s.camera,old.view.camera,next.view.camera);
  merge(s.camera.pan,old.view.camera.pan,next.view.camera.pan);
 }
 if(s.envId===old.id&&next.light)merge(s.global,old.light,extract(next.light,env));
 for(const o of s.objects)if(o.matId===old.id)merge(o,old.material||materialFor(old,o.kind),next.material||materialFor(next,o.kind));
}
export function newBook(){
 const projects=formats.map((_,i)=>defaults(i));
 return {projects,library:structuredClone(libraryDefaults),revision:0};
}
// Upgrade the old warm starter once. Explicit palette choices on later visits win.
export function upgradePalette(book){
 for(let id=book.projects.length;id<formats.length;id++)book.projects.push(defaults(id));
 const preset=libraryDefaults.find(t=>t.id===defaultTone);
 const same=(a,b,keys)=>keys.every(k=>a[k]===b[k]);
 // Early local workspaces assigned a UUID to the built-in satin preset.
 const saved=book.library.find(t=>t.id===preset.id||(
  t.name===preset.name&&t.scope===preset.scope&&t.light&&same(t.light,preset.light,Object.keys(preset.light))&&
  Object.entries(preset.byKind).every(([k,m])=>t.byKind?.[k]&&same(t.byKind[k],m,Object.keys(m)))));
 if(!saved)book.library.unshift(structuredClone(preset));
 for(const s of book.projects){
  if(s.global.paper&&s.ground===-2){
   restoreFloor(s);
   s.approved=false;
  }
  if(s.defaultTone===defaultTone)continue;
  s.defaultTone=defaultTone;
  if(s.tone!=='original')continue;
  const warm=defaults(s.id,'original');
  if(!s.objects.every((o,i)=>same(o,warm.objects[i],['color','ink','rough','spec','coat','metal'])&&(o.coatRough??.23)===.23))continue;
  const keys=Object.keys(preset.light).filter(k=>k!=='ao'&&k!=='exposure');
  if(!same(s.global,warm.global,keys)||![warm.global.exposure,-.19].includes(s.global.exposure))continue;
  switchTone(s,defaultTone);
  const builtIn=saved||preset;
  if(same(s.global,builtIn.light,keys)&&s.global.exposure===builtIn.light.exposure)s.envId=builtIn.id;
  for(const o of s.objects){
   const m=builtIn.byKind[o.kind];
   if(m&&same(o,m,['color','ink','rough','spec','coat','metal']))o.matId=builtIn.id;
  }
  s.approved=false;
 }
}
export function picture(s){
 const {defaultTone,selected,closed,approved,tones,exportRatio,exportTransparent,exportShadow,exportSamples,cameraId,envId,...scene}=s;
 const {size,cyclesSamples,...lighting}=s.global;
 scene.global=lighting;
 scene.objects=s.objects.map(({matId,...o})=>o);
 return JSON.stringify(scene);
}
export const browserKey='dgp-figs:workspace:v1';
export function storage(book,notify,browserOnly=false){
 let saved=JSON.stringify([book.projects,book.library]),pending,writing=false,timer;
 async function flush(){
  if(writing||!pending)return;
  writing=true;
  const json=pending;pending=null;
  try{
   const [projects,library]=JSON.parse(json);
   if(browserOnly){
    const previous=JSON.parse(localStorage.getItem(browserKey)||'{}');
    if((previous.revision??0)!==book.revision)throw Error('另一标签页已修改方案。请导出当前配置后刷新。');
    const revision=book.revision+1;
    localStorage.setItem(browserKey,JSON.stringify({projects,library,revision}));
    book.revision=revision;saved=json;notify();return;
   }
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
