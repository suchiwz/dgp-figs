import {switchTone} from './tones.js';
import {figures,restoreFloor,defaultTone,defaults,formats,libraryDefaults} from './projects.js';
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
 if(kind!=='platform'&&t.byKind?.['100']){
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
  // A missing crop represents the original gate, including in pre-gate templates.
  const follows=JSON.stringify(s.camera.crop)===JSON.stringify(old.view.camera.crop);
  merge(s,old.view,next.view);
  merge(s.camera,old.view.camera,next.view.camera);
  merge(s.camera.pan,old.view.camera.pan,next.view.camera.pan);
  if(follows){
   if(next.view.camera.crop)s.camera.crop=structuredClone(next.view.camera.crop);
   else delete s.camera.crop;
  }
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
  const chapterEdition=figures[s.id].edition;
  const outdated=chapterEdition&&s.edition!==chapterEdition;
  if(outdated){
   s.edition=chapterEdition;
   if(formats[s.id]==='10.8'){
    const ref=defaults(s.id);
    s.ground=ref.ground;
    for(const [j,o] of s.objects.entries()){
     if(o.kind!=='platform'&&o.position[1]===-.35)o.position[1]=ref.objects[j].position[1];
    }
    s.approved=false;
   }
  }
  if(!outdated&&s.defaultTone===defaultTone)continue;
  s.defaultTone=defaultTone;
  // Older builds stamped defaultTone even when a single material override
  // stopped the migration. Compare each object, not the whole scene.
  if(!['original','satin'].includes(s.tone))continue;
  const warm=defaults(s.id,'original'),published=defaults(s.id);
  const surface=['color','ink','rough','spec','coat','metal'];
  const mixed=s.tone==='satin'||s.objects.some(o=>['#f8db88','#f8ce68','#ffe298','#ebc270'].includes(o.color?.toLowerCase()));
  const matches=s.objects.map((o,i)=>same(o,warm.objects[i],surface)&&(o.coatRough??.23)===.23);
  if(!mixed&&!matches.every(Boolean))continue;
  const builtIn=saved||preset;
  let changed=false;
  for(const [i,o] of s.objects.entries()){
   const before=warm.objects[i],after=published.objects[i];
   if(!matches[i]&&!(mixed&&o.kind!=='platform'&&o.color===before.color))continue;
   for(const key of surface)if(o[key]===before[key])o[key]=after[key];
   if(builtIn.byKind[o.kind]&&same(o,builtIn.byKind[o.kind],surface))o.matId=builtIn.id;
   else delete o.matId;
   changed=true;
  }
  if(!changed)continue;
  const keys=Object.keys(preset.light).filter(k=>k!=='ao'&&k!=='exposure');
  if(same(s.global,warm.global,keys)&&[warm.global.exposure,-.19].includes(s.global.exposure)){
   for(const key of [...keys,'exposure'])s.global[key]=published.global[key];
   s.envId=builtIn.id;
  }
  s.tones??={};
  s.tones.original??=published.tones.original;
  // Cached copies of the active palette must not overwrite migrated materials.
  delete s.tones[defaultTone];
  s.tone=defaultTone;
  s.approved=false;
 }
}
export function picture(s){
 const {edition,defaultTone,selected,closed,approved,tones,exportRatio,exportTransparent,exportShadow,exportSamples,pathSamples,pathBounces,pathDenoise,cameraId,envId,...scene}=s;
 const {size,cyclesSamples,...lighting}=s.global;
 scene.global=lighting;
 scene.objects=s.objects.map(({matId,...o})=>o);
 return JSON.stringify(scene);
}
// Each figure and the library have independent revisions and write queues.
export function storage(book,notify){
 const errors=new Map();
 const queues=[...formats,'library'].map((key,id)=>{
  const current=()=>JSON.stringify(key==='library'?book.library:book.projects[id]);
  let saved=current(),writing=false,timer;
  async function flush(){
   if(writing)return;
   const json=current();
   if(json===saved)return;
   writing=true;
   try{
    const res=await fetch('/api/book/'+key,{method:'PUT',headers:{'Content-Type':'application/json'},
     keepalive:json.length<48000,body:JSON.stringify({value:JSON.parse(json),revision:book.revisions[key]})});
    if(!res.ok)throw Error(res.status===409?'版本冲突，请刷新':'保存失败');
    book.revisions[key]=(await res.json()).revision;
    saved=json;errors.delete(key);
   }catch(error){errors.set(key,key+' '+error.message)}
   finally{
    writing=false;
    notify([...book.issues,...errors.values()].join(' · '));
    if(json!==current())flush();
   }
  }
  return {flush,schedule(){
   clearTimeout(timer);
   if(!writing&&current()!==saved)timer=setTimeout(flush,180);
  }};
 });
 window.addEventListener('pagehide',()=>queues.forEach(q=>q.flush()));
 return ()=>queues.forEach(q=>q.schedule());
}
