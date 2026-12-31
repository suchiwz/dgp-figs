import {switchTone} from './tones.js';
import {lightRig,reflectionPanels} from './lighting.js';
import chapter from '../chapters/10.json' with {type:'json'};
export const formats=chapter.items.map(p=>p.figure);
export const names=chapter.items.map(p=>p.title);
export const files=chapter.items.map(p=>p.file);
export const defaultTone=chapter.defaultTone;
export const libraryDefaults=chapter.library.toSorted((a,b)=>Number(b.id===defaultTone)-Number(a.id===defaultTone));
export const keys=['100','010','001','0001'];
export const faces=[70678,7068,706,70];
export function defaults(id,tone=defaultTone){
 const {objects,global,camera,ortho,ground,aspect,fov,roll}=structuredClone(chapter.items[id]);
 const t=chapter.library.find(t=>t.id==='base');
 const scene={id,defaultTone,ground,aspect,ortho,camera,fov,roll,selected:0,tone:'original',exportRatio:'original',
  envId:t.id,global:{...t.light,...global},objects:objects.map(o=>t.byKind[o.kind]?{...t.byKind[o.kind],matId:t.id,...o}:o)};
 switchTone(scene,tone);
 return scene;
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
