import {extractGeometry} from '../ui/mesh_viewer_geometry.js';
import {modelPaths} from './manifest.js';
import {modelFor,settings} from './projects.js';
const vs=`#version 300 es
layout(location=0) in vec3 pos;
layout(location=1) in vec3 normal;
uniform mat4 vp;uniform vec3 offset;uniform float angle,scale;
out vec3 N,P,bar;
void main(){
 float c=cos(angle),s=sin(angle);
 mat3 R=mat3(c,0,-s,0,1,0,s,0,c);
 P=R*pos*scale+offset;N=R*normal;
 bar=vec3(0);bar[gl_VertexID%3]=1.;
 gl_Position=vp*vec4(P,1);
}`;
const fs=`#version 300 es
precision highp float;
in vec3 N,P,bar;
uniform vec3 color,ink,light,eye;
uniform float rough,spec,width,opacity,intensity,ambient,pick;
uniform bool smoothMode;
out vec4 frag;
void main(){
 if(pick>0.){frag=vec4(pick/255.,0,0,1);return;}
 vec3 n=smoothMode?normalize(N):normalize(cross(dFdx(P),dFdy(P)));
 vec3 v=normalize(eye-P);
 if(dot(n,v)<0.)n=-n;
 float diffuse=max(dot(n,light),0.);
 float shine=pow(max(dot(n,normalize(v+light)),0.),mix(150.,4.,sqrt(rough)))*spec;
 float fill=.12*max(dot(n,normalize(vec3(.3,4.,-3.))),0.)+.12*max(dot(n,normalize(vec3(-4.,3.,2.))),0.);
 vec3 c=pow(color,vec3(2.2))*(ambient*.39+intensity*.57*diffuse+fill)+intensity*shine*.55;
 vec3 dist=bar/max(fwidth(bar),vec3(.00001));
 float edge=1.-smoothstep(max(0.,width*.5-.45),width*.5+.45,min(dist.x,min(dist.y,dist.z)));
 frag=vec4(mix(pow(c,vec3(1./2.2)),ink,opacity*edge),1.);
}`;
export function rgb(hex){return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)}
export async function renderer(v,geometry={},indexed={}){
 const gl=v.gl,program=gl.createProgram(),meshes={};
 for(const [type,src] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
  const shader=gl.createShader(type);gl.shaderSource(shader,src);gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
  gl.attachShader(program,shader);
 }
 gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
 const u=Object.fromEntries('vp offset angle scale color ink light eye rough spec width opacity intensity ambient pick smoothMode'.split(' ').map(k=>[k,gl.getUniformLocation(program,k)]));
 function build(key,pts,indices){
  indexed[key]={pts,indices};
  const norms=pts.map(()=>[0,0,0]);
  // Angle-weighted normals, followed by Blender's one-ring, fold-aware filter.
  const adjacent=pts.map(()=>new Set());
   for(let i=0;i<indices.length;i+=3)for(let t=0;t<3;t++){
    const k=indices[i+t],p=pts[k];
    adjacent[k].add(indices[i+(t+1)%3]);adjacent[k].add(indices[i+(t+2)%3]);
    const edge=m=>pts[indices[i+(t+m)%3]].map((x,j)=>x-p[j]);
    const a=edge(1),b=edge(2);
    const n=a.map((_,j)=>a[(j+1)%3]*b[(j+2)%3]-a[(j+2)%3]*b[(j+1)%3]);
    const len=Math.hypot(...n)||1,weight=Math.atan2(len,a.reduce((sum,x,j)=>sum+x*b[j],0))/len;
    n.forEach((x,j)=>norms[k][j]+=x*weight);
   }
   for(const n of norms){const len=Math.hypot(...n)||1;for(let j=0;j<3;j++)n[j]/=len}
  const filtered=norms.map((n,i)=>{
   const avg=[0,0,0];
   for(const k of adjacent[i]){
    const m=norms[k],weight=Math.max(0,n[0]*m[0]+n[1]*m[1]+n[2]*m[2])**3;
    for(let j=0;j<3;j++)avg[j]+=weight*m[j];
   }
   const length=Math.hypot(...avg);
   return length>1e-6?avg.map(x=>x/length):n;
  });
  const data=new Float32Array(indices.length*6);
  indices.forEach((k,i)=>{data.set(pts[k],6*i);data.set(norms[k],6*i+3)});
  const gpuData=new Float32Array(indices.length*9);
  indices.forEach((k,i)=>{
   gpuData.set(pts[k],9*i);gpuData.set(norms[k],9*i+3);gpuData.set(filtered[k],9*i+6);
  });
  geometry[key]=gpuData;
  const vao=gl.createVertexArray();gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
  for(let i=0;i<2;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,3,gl.FLOAT,false,24,i*12)}
  gl.bindVertexArray(null);meshes[key]={vao,count:indices.length};
 }
 function mesh(k,payload){
  const {vertices,triIndices}=extractGeometry(v,{positions:payload.vertices.flat(),triIndices:payload.triIndices});
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(()=>-Infinity);
  for(const a of vertices)a.forEach((x,j)=>{lo[j]=Math.min(lo[j],x);hi[j]=Math.max(hi[j],x)});
  build(k,vertices.map(([x,y,z])=>[x-(lo[0]+hi[0])/2,z-lo[2],(lo[1]+hi[1])/2-y].map(t=>t/(hi[2]-lo[2]))),triIndices);
 }
 await Promise.all(modelPaths.map(async path=>{
  try{
   const response=await fetch(path,{cache:'no-cache'});
   if(!response.ok)throw Error(response.status);
   mesh(path,await response.json());
  }catch(error){
   delete indexed[path];delete geometry[path];
   console.error('无法加载模型',path,error);
  }
 }));
 build('platform',Array.from({length:8},(_,i)=>[(i&1?1:-1)*1.25,(i&2?1:-1)*.08,(i&4?1:-1)*6.5]),[0,1,3,0,3,2,4,6,7,4,7,5,0,4,5,0,5,1,2,3,7,2,7,6,0,2,6,0,6,4,1,5,7,1,7,3]);
 return function draw(scene,point=null,output=null){
  const c=v.canvas,ratio=Math.min(2,devicePixelRatio);
  const w=output?.w||Math.round(c.clientWidth*ratio),h=output?.h||Math.round(c.clientHeight*ratio);
  if(!w||!h)return;
  if(c.width!==w||c.height!==h){c.width=w;c.height=h}
  const {eye,up,span,aspect,ortho,objects}=settings(scene,v,w/h),g=scene.global;
  gl.viewport(0,0,w,h);gl.enable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.disable(gl.BLEND);
  if(output?.transparent)gl.clearColor(0,0,0,0);else gl.clearColor(...(point?[0,0,0]:rgb(g.bg)),1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  gl.useProgram(program);
  const proj=ortho?new Float32Array([2/(span*aspect),0,0,0,0,2/span,0,0,0,0,-.01,0,0,0,0,1]):v.perspective(scene.fov*Math.PI/180,aspect,.01,500);
  gl.uniformMatrix4fv(u.vp,false,v.multiplyMat4(proj,v.lookAt(eye,v.cameraPan,up)));
  gl.uniform3fv(u.eye,eye);
  const rad=Math.PI/180,a=g.direction*rad;
  gl.uniform3fv(u.light,[.378*Math.sin(a),.926,.378*Math.cos(a)]);
  for(const k of ['ambient','intensity'])gl.uniform1f(u[k],g[k]);
  objects.forEach((o,i)=>{
   if(!o.visible)return;
   const m=meshes[modelFor(scene,o).path];
   gl.bindVertexArray(m.vao);gl.uniform1f(u.pick,point?(i+1)*32:0);
   gl.uniform3fv(u.offset,o.position);gl.uniform1f(u.angle,o.yaw*rad);gl.uniform1f(u.scale,o.scale*(o.kind==='platform'?1:o.height));
   gl.uniform3fv(u.color,rgb(o.color));gl.uniform3fv(u.ink,rgb(o.ink));
   gl.uniform1f(u.width,o.width*w/2400*(g.studio?o.fraction:1));gl.uniform1f(u.opacity,o.wire?o.opacity:0);
   gl.uniform1f(u.spec,o.spec);gl.uniform1f(u.rough,o.rough);gl.uniform1i(u.smoothMode,o.smooth?1:0);
   gl.drawArrays(gl.TRIANGLES,0,m.count);
  });
  gl.bindVertexArray(null);
  if(point){
   const pixel=new Uint8Array(4);gl.readPixels(Math.floor(point[0]*w),h-1-Math.floor(point[1]*h),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
   return Math.round(pixel[0]/32)-1;
  }
 };
}
