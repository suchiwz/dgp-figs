import {frameOf,frameRect,viewport,outputSize,dragFrame,validFrame} from './framing.js';
const $=id=>document.getElementById(id);
export function showGate(on=true){
 $('gate').classList.toggle('off',!on);
 $('showFrame').setAttribute('aria-pressed',String(on));
}
export function syncGate(scene){
 const {clientWidth:w,clientHeight:h}=$('frame');
 if(!w||!h)return;
 const rect=frameRect(scene,w,h);
 for(const key of ['left','top','width','height'])$('gate').style[key]=rect[key]+'px';
 const size=outputSize(frameOf(scene),scene.global.size);
 $('gateInfo').textContent=size.w+' × '+size.h;
 $('gateInfo').style.top=rect.top>=26?'-25px':'5px';
}
export function installGate(get,snapshot,persist,update){
 const gate=$('gate');
 $('showFrame').onclick=()=>showGate(gate.classList.contains('off'));
 $('gateInfo').ondblclick=()=>$('camera').click();
 for(const edge of ['n','s','w','e','nw','ne','sw','se']){
  const el=document.createElement('span');
  el.dataset.edge=edge;
  el.className=edge.split('').join(' ')+' '+(edge.length===2?'corner':'ns'.includes(edge)?'edgeX':'edgeY');
  gate.append(el);
 }
 let drag;
 gate.onpointerdown=e=>{
  if(drag||e.button!==0||!e.target.dataset.edge)return;
  const scene=get(),{clientWidth:w,clientHeight:h}=$('frame');
  drag={scene,start:frameOf(scene),screen:viewport(scene,w/h),pixels:frameRect(scene,w,h).pixels,
   handle:e.target.dataset.edge,id:e.pointerId,x:e.clientX,y:e.clientY};
  e.target.setPointerCapture(e.pointerId);
 };
 gate.onpointermove=e=>{
  if(drag?.id!==e.pointerId||drag.scene!==get())return;
  const {scene,start,screen,pixels,handle,x,y}=drag;
  const next=dragFrame(start,screen,handle,(e.clientX-x)/pixels,(e.clientY-y)/pixels);
  if(!validFrame(next))return;
  if(!drag.edited){snapshot();drag.edited=true}
  scene.camera.crop=next;
  syncGate(scene);
 };
 gate.onlostpointercapture=e=>{
  if(drag?.id!==e.pointerId)return;
  if(drag.edited&&drag.scene===get()){persist();update()}
  drag=null;
 };
}
