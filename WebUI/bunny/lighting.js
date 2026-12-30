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
 if(g.studio){
  for(const [i,r] of [[1,Math.hypot(4,2,2.4)],[2,Math.hypot(.3,3,3)]]){
   lights[i].distance=r;
   lights[i].energy*=100;
  }
 }
 return lights;
}
export function lightBall(element,get,snapshot,changed,reset){
 const ctx=element.getContext('2d'),N=element.width,half=N/2,r=half-14;
 const pixels=ctx.createImageData(N,N),normals=[];
 for(let y=0;y<N;y++)for(let x=0;x<N;x++){
  const nx=(x+.5-half)/r,ny=(half-y-.5)/r,d=nx*nx+ny*ny;
  if(d<=1)normals.push([4*(y*N+x),nx,ny,Math.sqrt(1-d)]);
 }
 let key='',start;
 function paint(){
  const g=get(),lamp=lightRig(g)[0];
  const sig=JSON.stringify(lamp);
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
  document.getElementById('angles').textContent=g.direction.toFixed(2)+'° / '+g.elevation.toFixed(2)+'°';
 }
 function move(a,e){
  const g=get();
  g.direction=+(((a%360+540)%360)-180).toFixed(2);
  g.elevation=+Math.min(89.9,Math.max(.1,e)).toFixed(2);
  changed();
 }
 element.onpointerdown=e=>{
  if(e.button!==0)return;
  element.setPointerCapture(e.pointerId);
  start={x:e.clientX,y:e.clientY,a:get().direction,e:get().elevation,delta:0,height:0,dirty:false};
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
  move(get().direction+dx*k,get().elevation+dy*k);
 };
 element.ondblclick=reset;
 document.getElementById('resetLight').onclick=reset;
 return paint;
}
