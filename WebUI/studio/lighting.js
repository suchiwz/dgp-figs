const rad=Math.PI/180;
export const lightDefaults={
 keyColor:'#ffffff',fillColor:'#ffffff',rimColor:'#ffffff',
 fillAz:-63.435,fillEl:37.245,fillSize:.95,rimAz:174.29,rimEl:52.993,rimSize:.68,
 environment:'#a4a4ae',cyclesSamples:128
};
export function lightRig(g){
 function lamp(az,el,energy,size,color){
  const a=az*rad,e=el*rad;
  return {direction:[Math.sin(a)*Math.cos(e),Math.sin(e),Math.cos(a)*Math.cos(e)],energy,size,color};
 }
 const lights=[lamp(g.direction,g.elevation,2.05*g.intensity,g.softness,g.keyColor),
  lamp(g.fillAz,g.fillEl,g.fill,g.fillSize,g.fillColor),lamp(g.rimAz,g.rimEl,g.rim,g.rimSize,g.rimColor)];
 ['keyOn','fillOn','rimOn'].forEach((key,i)=>{if(g[key]===false)lights[i].energy=0});
 if(g.studio){
  for(const [i,r] of [[1,Math.hypot(4,2,2.4)],[2,Math.hypot(.3,3,3)]]){
   lights[i].distance=r;
   lights[i].energy*=100;
  }
 }
 return lights;
}
export function lightBall(element,get,snapshot,changed,reset,active=()=>0){
 const axes=[['direction','elevation'],['fillAz','fillEl'],['rimAz','rimEl']];
 const current=()=>axes[active()].map(k=>get()[k]);
 const ctx=element.getContext('2d'),N=element.width,half=N/2,r=half-14;
 const pixels=ctx.createImageData(N,N),normals=[];
 for(let y=0;y<N;y++)for(let x=0;x<N;x++){
  const nx=(x+.5-half)/r,ny=(half-y-.5)/r,d=nx*nx+ny*ny;
  if(d<=1)normals.push([4*(y*N+x),nx,ny,Math.sqrt(1-d)]);
 }
 let key='',start;
 function paint(){
  const g=get(),lamp=lightRig(g)[active()];
  const sig=JSON.stringify([active(),lamp]);
  if(sig===key)return;
  key=sig;
  const [a,b,c]=lamp.direction,col=[1,3,5].map(j=>(parseInt(lamp.color.slice(j,j+2),16)/255)**2.2);
  const len=Math.sqrt(2+2*c),power=2/(.026+lamp.size**2*.2);
  for(const [j,x,y,z] of normals){
   const nl=a*x+b*y+c*z;
   const k=lamp.energy*(.29*Math.max(0,nl)+.34*Math.max(0,(nl+z)/len)**power);
   for(let t=0;t<3;t++)pixels.data[j+t]=255*(.047+.07*(1-z)+.019*y+k*col[t])**.4545;
   pixels.data[j+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  const x=half+r*a,y=half-r*b;
  ctx.beginPath();ctx.arc(x,y,8,0,Math.PI*2);
  ctx.fillStyle=c>=0?'#ffb445':'#415573';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.stroke();
  const name=['主光','补光','轮廓光'][active()];
  const edit=document.getElementById('editLamp');
  edit.textContent=name;edit.setAttribute('aria-label','编辑'+name);
  element.setAttribute('aria-label',name+'方向');
  element.title='拖动调整'+name+' · Shift 微调 · 双击复位';
  const resetButton=document.getElementById('resetLight');
  resetButton.title='重置'+name+'方向';resetButton.setAttribute('aria-label',resetButton.title);
  document.getElementById('angles').textContent=current().map(x=>x.toFixed(1)+'°').join(' / ');
 }
 function move(a,e){
  const g=get();
  g[axes[active()][0]]=+(((a%360+540)%360)-180).toFixed(2);
  g[axes[active()][1]]=+Math.min(89.9,Math.max(.1,e)).toFixed(2);
  changed();
 }
 element.onpointerdown=e=>{
  if(e.button!==0)return;
  element.setPointerCapture(e.pointerId);
  start={x:e.clientX,y:e.clientY,a:current()[0],e:current()[1],delta:0,height:0,dirty:false};
 };
 element.onpointermove=e=>{
  if(!start||!element.hasPointerCapture(e.pointerId))return;
  if(!start.dirty){snapshot();start.dirty=true}
  const gain=e.shiftKey?.06:1;
  start.delta+=(e.clientX-start.x)*gain*1.6;
  start.height+=(start.y-e.clientY)*gain*.85;
  start.x=e.clientX;start.y=e.clientY;
  move(start.a+start.delta,start.e+start.height);
 };
 element.onlostpointercapture=()=>{start=null};
 element.onkeydown=e=>{
  const offsets={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]};
  if(!offsets[e.key])return;
  e.preventDefault();snapshot();
  const [dx,dy]=offsets[e.key],k=e.shiftKey?.1:1;
  move(current()[0]+dx*k,current()[1]+dy*k);
 };
 element.ondblclick=reset;
 document.getElementById('resetLight').onclick=reset;
 return paint;
}

// RGB approximation for a black-body illuminant, 2000–10000 K.
export function kelvin(value){
 const t=Math.min(10000,Math.max(2000,value))/100;
 const channels=[t<=66?255:329.6987*(t-60)**-.133205,
  t<=66?99.4708*Math.log(t)-161.1196:288.1222*(t-60)**-.075515,
  t>=66?255:138.5177*Math.log(t-10)-305.0448];
 return '#'+channels.map(v=>Math.round(Math.max(0,Math.min(255,v))).toString(16).padStart(2,'0')).join('');
}

export const reflectorDefaults={reflection:0,panelAngle:0,panelSpread:12};
export function reflectionPanels(g){
 const a=(g.panelAngle||0)*rad,c=Math.cos(a),s=Math.sin(a);
 const rotate=([x,y,z])=>{
  const d=Math.hypot(x,y,z);
  return [(x*c+z*s)/d,y/d,(z*c-x*s)/d];
 };
 return {left:rotate([-.81,.37,.45]),right:rotate([.83,.48,-.28]),
  strength:g.reflection??0,exponent:g.panelSpread??12};
}
