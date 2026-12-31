import {settings,modelFor,cameraAxes} from './projects.js';
import {buildBVH} from './bvh.js';
import {shader} from './path-shader.js';

const linear=hex=>[1,3,5].map(i=>(parseInt(hex.slice(i,i+2),16)/255)**2.2);
const background=hex=>[1,3,5].map(i=>{
 const c=parseInt(hex.slice(i,i+2),16)/255;
 return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
});
export function packScene(scene,view,right,out,nodeCount){
 const g=scene.global,panels=view.reflectors;
 const env=linear(g.environment).map(x=>x*g.ambient);
 const span=scene.ortho?view.span:2*Math.tan(view.fov*Math.PI/360);
 const params=new Float32Array(41*4);
 params.set([...view.eye,+scene.ortho,...view.back,nodeCount,...right,view.shiftX,...view.up,view.shiftY,
  out.w,out.h,span,0,...env,2**g.exposure,
  scene.ground-.002,+(g.shadow&&(scene.ortho||g.studio||g.textbook)),+g.shadow,+out.keepShadow,
  ...(out.transparent?[0,0,0,0]:[...background(g.bg),1]),
  ...panels.left,panels.strength,...panels.right,panels.exponent,
  g.contrast??1,g.saturation??1,g.highlight??0,0,out.bounces,+out.denoise,(g.textbook&&g.bg==='#ffffff') ? .014 : 0,0]);
 view.lights.forEach(({direction,energy,color,size,distance=0},i)=>{
  if(g.overview&&distance){
   energy/=Math.PI*distance**2;size=2*Math.atan(size/(2*distance));distance=0;
  }
  params.set([...direction,energy,...linear(color),size,distance,0,0,0],48+12*i);
 });
 view.objects.forEach((o,i)=>{
  params.set([...linear(o.color),o.rough,...linear(o.ink),o.wire?o.opacity:0,
   o.spec,o.metal??0,o.coat??.035,o.coatRough??.23,
   o.smooth?1:o.normalBlend||0,o.width*out.w/2400*(g.studio?o.fraction:1),
   o.smooth?(o.shadowReach||0)*o.height*o.scale:0,0],84+i*16);
 });
 if(!params.every(Number.isFinite))throw Error('路径追踪参数无效');
 return params;
}
async function compile(device){
 const module=device.createShaderModule({code:shader,label:'DGP path tracing'});
 const errors=(await module.getCompilationInfo()).messages.filter(m=>m.type==='error');
 if(errors.length)throw Error(errors.map(m=>m.lineNum+' '+m.message).join(' / ').slice(0,260));
 const layout=device.createBindGroupLayout({entries:['uniform','uniform','read-only-storage','read-only-storage','storage','storage']
  .map((type,binding)=>({binding,visibility:GPUShaderStage.COMPUTE,buffer:{type}}))});
 const spec=device.createPipelineLayout({bindGroupLayouts:[layout]});
 const [trace,resolve]=await Promise.all(['accumulate','resolve'].map(entryPoint=>
  device.createComputePipelineAsync({layout:spec,compute:{module,entryPoint}})));
 return {trace,resolve,layout};
}
// Shared with the rapid export. Scale only the shadow catcher's faintest alpha.
export function fadeShadowNoise(pixels){
 for(let i=3;i<pixels.length;i+=4){
  if(pixels[i]>=20)continue;
  const t=Math.max(0,(pixels[i]-6)/14);
  pixels[i]*=t*t*(3-2*t);
 }
}
const block=192,halo=2,capacity=(block+2*halo)**2;
export function createTracer(device,data,v){
 let pipeline;
 return async(scene,out,done)=>{
  const {w,h,limit,signal,progress}=out;
  progress?.('编译着色器');
  const {trace,resolve,layout}=await (pipeline??=compile(device));
  if(signal.aborted)return false;
  progress?.('构建网格加速结构');
  const view=settings(scene,v,w/h,out.frame);
  const parts=view.objects.map((object,id)=>({object,id,data:data[modelFor(scene,object).path]}))
   .filter(p=>p.object.visible);
  const {nodes,triangles,nodeCount}=buildBVH(parts);
  const params=packScene(scene,view,cameraAxes(scene,v).right,out,nodeCount);
  const canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw Error('无法分配导出画布，请降低分辨率');
  const buffers=[],U=GPUBufferUsage,queue=device.queue;
  function buffer(size,usage,array){
   if((usage&U.STORAGE)&&size>device.limits.maxStorageBufferBindingSize)throw Error('模型超过本机 GPU 缓冲区限制');
   const b=device.createBuffer({size,usage:usage|(array?U.COPY_DST:0)});
   buffers.push(b);
   if(array)queue.writeBuffer(b,0,array);
   return b;
  }
  // The offscreen queue is serialized with thumbnail jobs. Keep GPU allocation
  // failures inside this job so an invalid frame cannot be reported as exported.
  device.pushErrorScope('out-of-memory');
  device.pushErrorScope('validation');
  let open=true;
  async function check(){
   open=false;
   const errors=await Promise.all([device.popErrorScope(),device.popErrorScope()]);
   const error=errors.find(Boolean);
   if(error)throw Error(error.message||'GPU 内存不足，请降低分辨率');
  }
  try{
   const sceneBuf=buffer(params.byteLength,U.UNIFORM,params);
   const batch=buffer(32,U.UNIFORM|U.COPY_DST);
   const tree=buffer(nodes.byteLength,U.STORAGE,nodes);
   const mesh=buffer(triangles.byteLength,U.STORAGE,triangles);
   const film=buffer(capacity*48,U.STORAGE);
   const pixels=buffer(capacity*4,U.STORAGE|U.COPY_SRC);
   const read=buffer(capacity*4,U.COPY_DST|U.MAP_READ);
   const group=device.createBindGroup({layout,entries:buffers.slice(0,6).map((buffer,binding)=>({binding,resource:{buffer}}))});
   let completed=0,chunk=1,lastPercent=-1;
   for(let y=0;y<h;y+=block)for(let x=0;x<w;x+=block){
    const x0=Math.max(0,x-halo),y0=Math.max(0,y-halo);
    const tw=Math.min(x+block+halo,w)-x0,th=Math.min(y+block+halo,h)-y0;
    const area=Math.min(w-x,block)*Math.min(h-y,block);
    let start=0;
    while(start<limit){
     if(signal.aborted)return false;
     const samples=Math.min(limit-start,chunk),end=start+samples;
     const time=performance.now();
     queue.writeBuffer(batch,0,new Uint32Array([x0,y0,tw,th,start,samples,limit,0]));
     const cmd=device.createCommandEncoder();
     function dispatch(pipeline){
      const pass=cmd.beginComputePass();
      pass.setPipeline(pipeline);pass.setBindGroup(0,group);
      pass.dispatchWorkgroups(Math.ceil(tw/8),Math.ceil(th/8));pass.end();
     }
     dispatch(trace);
     if(end===limit){dispatch(resolve);cmd.copyBufferToBuffer(pixels,0,read,0,tw*th*4)}
     queue.submit([cmd.finish()]);
     await queue.onSubmittedWorkDone();
     const ms=performance.now()-time;
     // Keep batches short enough for cancellation and viewport work on slower GPUs.
     if(ms>48)chunk=Math.max(1,chunk>>1);
     else if(ms<14&&chunk<4)chunk*=2;
     start=end;
     const percent=Math.floor(100*(completed+area*start/limit)/(w*h));
     if(percent!==lastPercent){
      lastPercent=percent;
      progress?.(percent+'% · '+limit+' 采样');
     }
    }
    await read.mapAsync(GPUMapMode.READ,0,tw*th*4);
    const image=new ImageData(new Uint8ClampedArray(read.getMappedRange(0,tw*th*4)),tw,th);
    // Apply the shadow catcher fade tile by tile, without reading back a
    // second full canvas for a transparent 4800-pixel export.
    if(out.transparent&&out.keepShadow)fadeShadowNoise(image.data);
    ctx.putImageData(image,x0,y0,x-x0,y-y0,Math.min(w-x,block),Math.min(h-y,block));
    read.unmap();completed+=area;
   }
   if(signal.aborted)return false;
   await check();
   if(signal.aborted)return false;
   if(!out.preview)progress?.('正在编码 PNG');
   await done(canvas);return !signal.aborted;
  }finally{
   for(const b of buffers)b.destroy();
   if(open)await check();
  }
 };
}
