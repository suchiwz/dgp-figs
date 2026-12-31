import {measure} from './tools.js';
import {modelFor,settings} from './projects.js';
import {rgb} from './draw.js';
const resolve=`
@group(0) @binding(0) var src:texture_2d<f32>;
@vertex fn fullscreen(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
 return vec4f(select(-1.,3.,i==1u),select(-1.,3.,i==2u),0.,1.);
}
@group(0) @binding(1) var zbuf:texture_depth_2d;
@group(0) @binding(2) var<uniform> lens:array<vec4f,2>;
fn depth(p:vec2i)->f32{
 if(any(p<vec2i(0))||any(p>=vec2i(textureDimensions(zbuf)))){return 10000.;}
 let z=textureLoad(zbuf,p,0);
 if(z>=1.){return 10000.;}
 if(lens[0].y>.5){return 200.*(z-.5);}
 return .01/(1.-z*.99998);
}
fn slope(a:f32,b:f32)->f32{return select(-a,b,abs(b)<abs(a));}
@fragment fn copy(@builtin(position) p:vec4f)->@location(0) vec4f{
 let xy=vec2i(p.xy);
 let c=textureLoad(src,xy,0);
 if(lens[1].x==0.||lens[0].z==0.||textureLoad(zbuf,xy,0)>=1.){return c;}
 let z=depth(xy);
 let dx=slope(depth(xy-vec2i(1,0))-z,depth(xy+vec2i(1,0))-z);
 let dy=slope(depth(xy-vec2i(0,1))-z,depth(xy+vec2i(0,1))-z);
 let pixel=lens[0].x*select(z,1.,lens[0].y>.5);
 let n=normalize(vec3f(dx,dy,-pixel));
 var ao=0.;
 let phi=6.28318*fract(52.982*fract(dot(p.xy,vec2f(.06711056,.00583715))))+lens[0].w*2.4;
 for(var i=0;i<10;i++){
  let t=phi+f32(i)*2.4;
  let r=(f32(i)+.5)/10.;
  let off=round(vec2f(cos(t),sin(t))*(1.5+r*r*min(144.,.89*lens[1].y/pixel)));
  let q=vec3f(off*pixel,depth(xy+vec2i(off))-z);
  let len=max(.00001,length(q));
  ao+=max(0.,(dot(q,n)-.002)/len-.08)*(1.-smoothstep(.02,lens[1].y,len));
 }
 return vec4f(c.rgb*exp(-min(1.25,ao*.22*lens[1].x)),c.a);
}
@fragment fn present(@builtin(position) p:vec4f)->@location(0) vec4f{
 let v=textureLoad(src,vec2i(p.xy),0);
 let alpha=clamp(v.a/lens[0].w,0.,1.);
 let rgb=clamp(v.rgb/max(v.a,.00001),vec3f(0),vec3f(1));
 let color=select(1.055*pow(rgb,vec3f(1./2.4))-.055,12.92*rgb,rgb<=vec3f(.0031308));
 return vec4f(color*alpha,alpha);
}`;
function halton(i,b){
 let x=0,k=1;
 while(i){k/=b;x+=(i%b)*k;i=Math.floor(i/b)}
 return x;
}
const background=hex=>rgb(hex).map(q=>q<=.04045?q/12.92:((q+.055)/1.055)**2.4);
const linear=hex=>rgb(hex).map(q=>q**2.2);
const rad=Math.PI/180;
export async function createStudio(v,data,canvas,failed){
 if(!navigator.gpu)throw Error('浏览器不支持 WebGPU');
 const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
 if(!adapter||adapter.info?.isFallbackAdapter)throw Error('未找到硬件适配器');
 const device=await adapter.requestDevice(),queue=device.queue;
 const ctx=canvas.getContext('webgpu'),format=navigator.gpu.getPreferredCanvasFormat();
 ctx.configure({device,format,alphaMode:'premultiplied'});
 const code=await (await fetch('studio/studio.wgsl',{cache:'no-cache'})).text();
 const shader=device.createShaderModule({code}),post=device.createShaderModule({code:resolve});
 for(const m of [shader,post]){
  const errors=(await m.getCompilationInfo()).messages.filter(x=>x.type==='error');
  if(errors.length)throw Error(errors.map(e=>e.lineNum+' '+e.message).join('\n'));
 }
 device.addEventListener('uncapturederror',e=>failed(e.error));
 device.lost.then(info=>failed(Error(info.message||'设备已断开')));
 const layout=[{arrayStride:36,attributes:[0,1,2].map(i=>({shaderLocation:i,format:'float32x3',offset:i*12}))}];
 const depthStencil={format:'depth32float',depthWriteEnabled:true,depthCompare:'less'};
 const hdr='rgba16float';
 const add={operation:'add',srcFactor:'one',dstFactor:'one'};
 const pipeline=(entryPoint,lit=false)=>device.createRenderPipelineAsync({layout:'auto',
  vertex:{module:shader,entryPoint,buffers:layout},depthStencil,
  ...(lit?{fragment:{module:shader,entryPoint:'light',targets:[{format:hdr}]}}:{})});
 const screen=(entryPoint,target)=>device.createRenderPipelineAsync({layout:'auto',vertex:{module:post,entryPoint:'fullscreen'},
  fragment:{module:post,entryPoint,targets:[target]}});
 const [sun,sky,light,sum,show,fill,rim]=await Promise.all([pipeline('sunDepth'),pipeline('skyDepth'),pipeline('surface',true),
  screen('copy',{format:hdr,blend:{color:add,alpha:add}}),screen('present',{format}),pipeline('fillDepth'),pipeline('rimDepth')]);
 const meshes={};
 data.floor=new Float32Array([-60,-60,60,-60,60,60,-60,-60,60,60,-60,60].reduce((a,x,i,t)=>i%2?a.concat([t[i-1],0,x,0,1,0,0,1,0]):a,[]));
 for(const [key,arr] of Object.entries(data)){
  const buf=device.createBuffer({size:arr.byteLength,usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST});
  queue.writeBuffer(buf,0,arr);meshes[key]={buf,count:arr.length/9};
 }
 const values=new Float32Array(52+20*6+28+8+12);
 const uniform=device.createBuffer({size:values.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
 const texture=(w,h,format)=>device.createTexture({size:[w,h],format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING});
 const lens=device.createBuffer({size:32,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
 const maps=[2048,1536,1024,1024].map(r=>texture(r,r,'depth32float').createView());
 const sampler=device.createSampler({compare:'less-equal',minFilter:'linear',magFilter:'linear'});
 const bind=(pipe,...resources)=>device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:resources.map((resource,binding)=>({resource,binding}))});
 const groups=[bind(sun,{buffer:uniform}),bind(sky,{buffer:uniform}),bind(fill,{buffer:uniform}),bind(rim,{buffer:uniform}),bind(light,{buffer:uniform},maps[0],maps[1],sampler,maps[2],maps[3])];
 let assets=[],depth,frame,accum,copyGroup,showGroup;
 function resize(w,h){
  if(assets.length&&w===canvas.width&&h===canvas.height)return;
  canvas.width=w;canvas.height=h;
  assets.forEach(t=>t.destroy());
  assets=['depth32float',hdr,hdr].map(fmt=>texture(w,h,fmt));
  [depth,frame,accum]=assets.map(t=>t.createView());
  copyGroup=bind(sum,frame,depth,{buffer:lens});showGroup=device.createBindGroup({layout:show.getBindGroupLayout(0),entries:[
   {binding:0,resource:accum},{binding:2,resource:{buffer:lens}}]});
 }
 function uniforms(s,w,h,i){
  const {eye,back,up,span,aspect,ortho,lights,objects,reflectors}=settings(s,v,w/h),g=s.global;
  const projection=ortho?new Float32Array([2/(span*aspect),0,0,0,0,2/span,0,0,0,0,-.01,0,0,0,0,1]):v.perspective(s.fov*rad,aspect,.01,500);
  values.set(v.multiplyMat4(projection,v.lookAt(eye,v.cameraPan,up)));
  values.set([...eye,+ortho,...back,0],16);
  // Stratified samples on each emitter's spherical cap. First draw uses the centre.
  function ray({direction:d,size},index){
   if(i===1)return d;
   const a=Math.atan2(d[0],d[2]),c=Math.cos(a),sn=Math.sin(a);
   const dx=[c,0,-sn],dy=[-sn*d[1],Math.hypot(d[0],d[2]),-c*d[1]];
   const t=2*Math.PI*halton(i-1,[3,5,7][index]),z=1-halton(i-1,[2,7,11][index])*(1-Math.cos(size*.5));
   return d.map((x,j)=>x*z+Math.sqrt(1-z*z)*(dx[j]*Math.cos(t)+dy[j]*Math.sin(t)));
  }
  const [key,fill,rim]=lights,dir=ray(key,0);
  if(g.studio)for(const sun of [fill,rim]){
   sun.size=2*Math.atan(sun.size/(2*sun.distance));
   sun.energy/=Math.PI*sun.distance**2;
  }
  values.set([g.studio&&!g.overview?fill.distance:0,g.studio&&!g.overview?rim.distance:0,+!!(g.studio||g.textbook),w],196);
  values.set([...linear(key.color),key.size,...ray(fill,1),fill.size,...linear(fill.color),fill.energy,
   ...ray(rim,2),rim.size,...linear(rim.color),rim.energy,...linear(g.environment),g.ambient],172);
  // Decouple ambient visibility from emitter sampling and subpixel jitter.
  const y=i===1?.95:2*((.5+(i-1)*.414213562)%1)-1,rr=Math.sqrt(1-y*y),az=i*1.324717957*6.283185;
  values.set([...dir,key.energy/2.05,rr*Math.sin(az),y,rr*Math.cos(az),g.ambient,...background(g.bg),s.transparent?0:1,
   g.rim,g.fill,g.exposure,0,+g.shadow,g.ao,g.softness,+s.objects.some(o=>o.kind==='platform'&&o.visible),
   i===1?0:(2*((.5+(i-1)*.754877666)%1)-1)/w,i===1?0:(2*((.5+(i-1)*.569840296)%1)-1)/h,i,+(s.tone==='gold'||s.tone==='champagne')],24);
  values.set([g.highlight??0,g.contrast??1,g.saturation??1,s.diagnostic||0],208);
  values.set([...reflectors.left,reflectors.strength,...reflectors.right,reflectors.exponent],212);
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(()=>-Infinity);
  objects.forEach((o,j)=>{
   values[200+j]=o.coatRough??.23;
   const scale=o.scale*(o.kind==='platform'?1:o.height);
   values.set([...o.position,scale,...linear(o.color),o.rough,...linear(o.ink),o.wire?o.opacity:0,
    o.yaw*rad,o.spec,o.width*w/2400*.57*(g.studio?o.fraction:1),o.smooth?1:(o.normalBlend||0),o.metal,o.coat,o.smooth?o.normalFilter||0:0,o.smooth?o.shadowReach||0:0],52+j*20);
   if(o.visible)o.position.forEach((x,k)=>{
    const radius=o.kind==='platform'?6.7*scale:scale;
    lo[k]=Math.min(lo[k],x-radius);hi[k]=Math.max(hi[k],x+radius);
   });
  });
  const center=lo.map((l,j)=>(l+hi[j])*.5||0);
  values.set([...center,Math.max(2,...hi.map((x,j)=>x-center[j]))*1.18],48);
  values.set([0,s.ground-.002,0,1],152);
  queue.writeBuffer(lens,0,new Float32Array([(ortho?span:2*Math.tan(s.fov*rad*.5))/h,+ortho,g.shadow&&!s.diagnostic?1:0,i,g.contact??1,g.radius??.36,0,0]));
  queue.writeBuffer(uniform,0,values);
  return (ortho||g.studio||g.textbook)&&g.shadow&&(ortho?back[1]>.0001:eye[1]>s.ground)&&(!s.transparent||s.keepShadow);
 }
 const attachment=(view,loadOp='clear',clearValue=[0,0,0,0])=>({view,loadOp,storeOp:'store',clearValue});
 function sample(s,w,h,i,last){
  resize(w,h);
  const floor=uniforms(s,w,h,i),enc=device.createCommandEncoder();
  [sun,sky,fill,rim,light].forEach((pipe,k)=>{
   const lit=k===4;
   const pass=enc.beginRenderPass({colorAttachments:lit?[attachment(frame,'clear',s.transparent?undefined:[...background(s.global.bg),1])]:[],
    depthStencilAttachment:{view:lit?depth:maps[k],depthClearValue:1,depthLoadOp:'clear',depthStoreOp:'store'}});
   pass.setPipeline(pipe);pass.setBindGroup(0,groups[k]);
   const mesh=(key,j)=>{const m=meshes[key];pass.setVertexBuffer(0,m.buf);pass.draw(m.count,1,0,j)};
   s.objects.forEach((o,j)=>{if(o.visible&&(lit||(s.global.shadow&&o.cast)))mesh(modelFor(s,o).path,j)});
   if(lit&&floor)mesh('floor',5);
   pass.end();
  });
  function blit(pipe,group,dest){
   const pass=enc.beginRenderPass({colorAttachments:[dest]});
   pass.setPipeline(pipe);pass.setBindGroup(0,group);pass.draw(3);pass.end();
  }
  blit(sum,copyGroup,attachment(accum,i===1?'clear':'load'));
  if(last)blit(show,showGroup,attachment(ctx.getCurrentTexture().createView()));
  queue.submit([enc.finish()]);
 }
 let serial=0,raf=0,settle=0;
 function stop(){serial++;clearTimeout(settle);cancelAnimationFrame(raf)}
 function preview(s,report,drag=false,diagnostic=0){
  s={...s,diagnostic};
  stop();const id=serial;
  const ratio=Math.min(2,devicePixelRatio)*s.global.res;
  const w=Math.round(v.canvas.clientWidth*ratio),h=Math.round(v.canvas.clientHeight*ratio);
  if(!w||!h)return;
  const start=performance.now(),limit=s.global.samples;
  let i=0,first=0;
  function tick(){
   if(id!==serial)return;
   try{
    const end=Math.min(limit,i+(i===0?1:3));
    // Present a deterministic interaction frame and the completed accumulation only.
    while(i<end)sample(s,w,h,++i,i===1||i===limit);
    if(drag)return;
    if(i===limit)measure(canvas);
    if(i===1&&limit>1){
     queue.onSubmittedWorkDone().then(()=>{
      if(id!==serial)return;
      first=performance.now()-start;
      settle=setTimeout(()=>{if(id===serial)raf=requestAnimationFrame(tick)},120);
     });
     return;
    }

    if(i<limit)queue.onSubmittedWorkDone().then(()=>{if(id===serial)raf=requestAnimationFrame(tick)});
    else queue.onSubmittedWorkDone().then(()=>{if(id===serial)report(i,performance.now()-start,first)});
   }catch(e){failed(e)}
  }
  raf=requestAnimationFrame(tick);
 }
 async function save(s,out,done){
  stop();const id=serial;
  s={...s,transparent:out.transparent,keepShadow:out.keepShadow};
  const limit=out.limit||Math.max(48,s.global.samples);
  for(let i=1;i<=limit;i++){
   if(out.signal?.aborted)return false;
   sample(s,out.w,out.h,i,i===limit);
   if(i===limit){done(canvas,out);return true}
   if(i%4===0){
    await queue.onSubmittedWorkDone();
    if(id!==serial||out.signal?.aborted)return false;
    out.progress?.(i);
   }
  }
 }
 return {preview,stop,save,vendor:adapter.info?.vendor||'GPU'};
}
