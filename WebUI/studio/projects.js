import {viewport} from './framing.js';
import {switchTone} from './tones.js';
import {lightRig,reflectionPanels} from './lighting.js';
import presets from '../presets.json' with {type:'json'};
import {figures,formats} from './manifest.js';
export {figures,formats,chapters,modelFor} from './manifest.js';
export const names=figures.map(p=>p.title);
export const files=figures.map(p=>p.file);
export const pathDefaults=Object.freeze({pathSamples:128,pathBounces:4,pathDenoise:true});
export const defaultTone=presets.defaultTone;
export const libraryDefaults=presets.library.toSorted((a,b)=>Number(b.id===defaultTone)-Number(a.id===defaultTone));
export const groupName=s=>s.global.paper?'对比网格':'Bunny 网格';
export function defaults(id,tone=figures[id].render.tone??defaultTone){
 const {objects,render,global,camera,ortho,ground,aspect,fov,roll}=structuredClone(figures[id]);
 const t=libraryDefaults.find(t=>t.id==='base');
 const scene={id,...pathDefaults,defaultTone,...(figures[id].edition?{edition:figures[id].edition}:{}),ground,aspect,ortho,camera,fov,roll,selected:0,tone:'original',exportRatio:'original',
  envId:t.id,global:{...t.light,...global},objects:objects.map(o=>o.kind==='platform'?o:{...(t.byKind[o.kind]||t.byKind['100']),matId:t.id,...o})};
 switchTone(scene,tone);
 // Explicit figure settings take precedence over the studio palette.
 Object.assign(scene.global,render.global);
 for(const o of scene.objects)Object.assign(o,render.materials?.[o.kind]);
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
 return viewport(s,aspect).h;
}
export function cameraAxes(s,v){
 const r=(s.roll||0)*Math.PI/180;
 return {up:v.rotateByQuat([-Math.sin(r),Math.cos(r),0],v.viewQuat),right:v.rotateByQuat([Math.cos(r),Math.sin(r),0],v.viewQuat)};
}
export function settings(s,v,aspect=v.canvas?.clientWidth/v.canvas?.clientHeight||s.aspect,frame=s.outputFrame){
 const gate=frame??viewport(s,aspect);
 const span=v.cameraDistance*gate.h;
 const back=v.rotateByQuat([0,0,1],v.viewQuat);
 const fov=360/Math.PI*Math.atan(Math.tan((s.fov||31)*Math.PI/360)*gate.h);
 const fraction=s.aspect/gate.w/(s.global.overview?4:1);
 return {figure:formats[s.id],tone:s.tone,reflectors:reflectionPanels(s.global),lights:lightRig(s.global),
  fov,shiftX:gate.x/gate.h,shiftY:-gate.y/gate.h,objects:s.objects.map(o=>({...o,fraction})),
  global:s.global,ortho:s.ortho,ground:s.ground,aspect,span,
  eye:back.map((k,i)=>v.cameraPan[i]+k*(s.ortho?25:v.cameraDistance)),back,up:cameraAxes(s,v).up};
}
