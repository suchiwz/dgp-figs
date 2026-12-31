// Units are fractions of the original camera gate height. Screen Y grows down.
// Storing camera-space values keeps the crop stable across window sizes and DPI.
export const originalFrame=s=>({x:0,y:0,w:s.aspect,h:1});
export const frameOf=s=>s.camera.crop??originalFrame(s);
export function validFrame(f){
 return f&&['x','y','w','h'].every(k=>Number.isFinite(f[k]))&&Object.keys(f).length===4&&
  Math.abs(f.x)<=20&&Math.abs(f.y)<=20&&f.h>=.04&&f.w>=.04&&f.h<=20&&f.w<=20&&
  f.w/f.h>=.1-1e-8&&f.w/f.h<=12+1e-8;
}
export function viewport(s,aspect){
 const f=frameOf(s);
 const h=Math.max(1.1,s.aspect*1.1/aspect,f.h+2*Math.abs(f.y),(f.w+2*Math.abs(f.x))/aspect);
 return {x:0,y:0,w:h*aspect,h};
}
export function fitRatio(frame,ratio){
 const h=Math.min(frame.h,frame.w/ratio);
 return {...frame,w:h*ratio,h};
}
export function outputSize(frame,longEdge){
 const ratio=frame.w/frame.h;
 const w=Math.round(longEdge*Math.min(1,ratio)),h=Math.round(longEdge/Math.max(1,ratio));
 return {w,h,aspect:w/h,frame};
}
export function frameRect(s,width,height){
 const f=frameOf(s),pixels=height/viewport(s,width/height).h;
 return {left:width/2+(f.x-f.w/2)*pixels,top:height/2+(f.y-f.h/2)*pixels,width:f.w*pixels,height:f.h*pixels,pixels};
}
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
export function dragFrame(f,screen,handle,dx,dy){
 const mx=screen.w/2,my=screen.h/2;
 if(handle==='move')return {...f,x:clamp(f.x+dx,-mx+f.w/2,mx-f.w/2),y:clamp(f.y+dy,-my+f.h/2,my-f.h/2)};
 let l=f.x-f.w/2,r=l+f.w,t=f.y-f.h/2,b=t+f.h;
 if(handle.includes('w'))l=clamp(l+dx,-mx,r-.05);
 if(handle.includes('e'))r=clamp(r+dx,l+.05,mx);
 if(handle.includes('n'))t=clamp(t+dy,-my,b-.05);
 if(handle.includes('s'))b=clamp(b+dy,t+.05,my);
 return {x:(l+r)/2,y:(t+b)/2,w:r-l,h:b-t};
}
// Off-axis projection for sub-frusta. Never move the eye for perspective crops.
export function projection(view,v){
 const {ortho,span,aspect,fov,shiftX,shiftY}=view;
 if(ortho)return new Float32Array([2/(span*aspect),0,0,0,0,2/span,0,0,0,0,-.01,0,-2*shiftX/aspect,-2*shiftY,0,1]);
 const m=v.perspective(fov*Math.PI/180,aspect,.01,500);
 m[8]=2*shiftX/aspect;m[9]=2*shiftY;
 return m;
}
