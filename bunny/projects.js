import {switchTone} from './tones.js';
import {lightRig,reflectionPanels} from './lighting.js';
import chapter from '../chapters/10.json' with {type:'json'};
import ninth from '../chapters/9.json' with {type:'json'};
// Preserve existing workspace IDs. Presentation order is independent of storage.
export const figures=[...chapter.items,...ninth.items];
export const chapters=[{title:'第九章',items:ninth.items},{title:'第十章',items:chapter.items}];
export const formats=figures.map(p=>p.figure);
export const names=figures.map(p=>p.title);
export const files=figures.map(p=>p.file);
export const chapterEdition=chapter.edition;
export const defaultTone=chapter.defaultTone;
export const libraryDefaults=chapter.library.toSorted((a,b)=>Number(b.id===defaultTone)-Number(a.id===defaultTone));
export const bunnyKeys=['100','010','001','0001'];
const extra=ninth.items.flatMap(item=>item.objects);
export const keys=[...bunnyKeys,...extra.map(o=>o.kind)];
export const faces=[70678,7068,706,70,...extra.map(o=>o.faces)];
export const groupName=s=>s.global.paper?'对比网格':'Bunny 网格';
export function defaults(id,tone=defaultTone){
 const {objects,global,camera,ortho,ground,aspect,fov,roll}=structuredClone(figures[id]);
 const t=chapter.library.find(t=>t.id==='base');
 const scene={id,defaultTone,...(global.paper?{}:{edition:chapterEdition}),ground,aspect,ortho,camera,fov,roll,selected:0,tone:'original',exportRatio:'original',
  envId:t.id,global:{...t.light,...global},objects:objects.map(o=>o.kind==='platform'?o:{...(t.byKind[o.kind]||t.byKind['100']),matId:t.id,...o})};
 switchTone(scene,tone);
 return scene;
}
// Legacy chapter 9 placed each result at the centre of a labelled cell.
// Only translate unedited heights and an unedited camera from that layout.
export function restoreFloor(s,moveObjects=true,moveView=true){
 const ref=figures[s.id];
 if(!ref.legacyBottoms)return;
 s.ground=ref.ground;
 if(moveObjects)s.objects.forEach((o,i)=>{
  if(o.position[1]===ref.legacyBottoms[i])o.position[1]=ref.ground;
 });
 const c=s.camera;
 if(moveView&&c.distance===3&&c.pan.every(x=>x===0)&&c.yaw===ref.camera.yaw&&c.pitch===ref.camera.pitch){
  s.camera=structuredClone(ref.camera);
 }
 delete s.showLabels;
}
export function viewScale(s,aspect){
 return Math.max(1,s.aspect/aspect);
}
export function cameraAxes(s,v){
 const r=(s.roll||0)*Math.PI/180;
 return {up:v.rotateByQuat([-Math.sin(r),Math.cos(r),0],v.viewQuat),right:v.rotateByQuat([Math.cos(r),Math.sin(r),0],v.viewQuat)};
}
function wireFrame(s,aspect){
 const scale=s.global.overview?4:1;
 const fraction=s.aspect/viewScale(s,aspect)/aspect/scale;
 return {fraction};
}
export function settings(s,v,aspect=v.canvas?.clientWidth/v.canvas?.clientHeight||s.aspect){
 const distance=v.cameraDistance*viewScale(s,aspect);
 const back=v.rotateByQuat([0,0,1],v.viewQuat);
 return {tone:s.tone,reflectors:reflectionPanels(s.global),lights:lightRig(s.global),fov:s.fov||31,objects:s.objects.map(o=>({...o,...wireFrame(s,aspect)})),global:s.global,ortho:s.ortho,ground:s.ground,aspect,span:distance,
   eye:back.map((k,i)=>v.cameraPan[i]+k*(s.ortho?25:distance)),back,up:cameraAxes(s,v).up};
}
