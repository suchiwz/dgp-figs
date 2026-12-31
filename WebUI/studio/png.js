import {makeProfile} from './profiles.js';
const onPages=document.documentElement.hasAttribute('data-pages');
import {settings,pathDefaults} from './projects.js';
import {frameOf,originalFrame,fitRatio,outputSize,validFrame,viewport} from './framing.js';
import {showGate} from './gate.js';
const $=id=>document.getElementById(id);

export async function cycles(scene,v,out,signal,preview=false){
 const config={...settings(scene,v,out.aspect,out.frame),device:$('device').value||'AUTO',
  transparent:out.transparent,keepShadow:out.keepShadow,preview,size:preview?800:scene.global.size};

 let res;
 try{
  const url=onPages?'http://127.0.0.1:3010/cycles':'/cycles';
  const post=(body,signal)=>fetch(url,{method:'POST',credentials:'omit',signal,
   headers:{'Content-Type':'application/json','X-DGP-Render':'1'},body:JSON.stringify(body)});
  if(onPages){
   // Bound the permission/connection wait separately from the Blender job.
   const probe=await post({probe:true},AbortSignal.any([signal,AbortSignal.timeout(15000)]));
   if(probe.status!==204)throw Error('Unavailable');
  }
  res=await post(config,signal);
 }catch(e){
  if(signal.aborted)throw e;
  throw Error('未连上本机服务。请启动新版 node server.cjs 并允许本地访问，或选择「在本机打开当前方案」。');
 }
 if(!res.ok)throw Error(({400:'参数或模型不匹配，请同步本机仓库并重启服务。',403:'请更新并重启本机服务。',409:'渲染设备正忙，请稍后重试。',422:'该 GPU 后端不可用，请换一个设备或选择 CPU。'})[res.status]||'Cycles 渲染失败，请检查 Blender 路径和服务日志。');
 const backend=res.headers.get('X-Cycles-Device'),hardware=decodeURIComponent(res.headers.get('X-Cycles-Hardware')||'');
 const time=res.headers.get('X-Render-Seconds');
 const info=[backend,hardware!==backend&&hardware,time&&time+' s'].filter(Boolean).join(' · ');
 return {blob:await res.blob(),info};
}

export function installExport({get,v,mini,pathTrace,enqueue,setJobCamera,draw,display,snapshot,persist,update,submit}){
 const dialog=$('exportDialog'),canvas=$('exportPreview'),label=$('previewInfo'),test=$('testCycles');
 let controller;
 const engine=()=>$('exportEngine').value;
 function options(){
  const s=get(),ratio=$('ratio').value;
  let frame=frameOf(s);
  if(ratio==='view')frame=viewport(s,v.canvas.clientWidth/v.canvas.clientHeight);
  else if(ratio==='original')frame=originalFrame(s);
  else if(ratio!=='frame')frame=fitRatio(frame,+ratio);
  return {...outputSize(frame,+$('quality').value),transparent:$('transparent').checked,
   keepShadow:$('keepShadow').checked,path:engine()==='path',bounces:+$('bounces').value,
   denoise:$('denoise').checked,limit:+$(engine()==='path'?'pathSamples':'gpuSamples').value};
 }
 function paint(img,out,bg){
  canvas.width=out.w;canvas.height=out.h;
  canvas.classList.toggle('alpha',out.transparent);
  const ctx=canvas.getContext('2d');
  if(!out.transparent){ctx.fillStyle=bg;ctx.fillRect(0,0,out.w,out.h)}
  ctx.drawImage(img,0,0,out.w,out.h);
  canvas.hidden=false;
 }
 function cancel(){
  controller?.abort();
  $('testPath').textContent='路径追踪试渲 · 1280 px';
  test.textContent='Cycles 试渲 · 800 px';
  $('confirm').disabled=false;
 }
 async function refresh(trial=false){
  cancel();
  const scene=structuredClone(get()),g=scene.global,offline=engine()==='cycles';
  const path=engine()==='path';
  $('pathOptions').hidden=!path;
  if(path)$('pathInfo').textContent=mini.vendor.toUpperCase()+' · 浏览器本机渲染，无需安装';
  $('testPath').disabled=test.disabled=false;
  const useGPU=mini&&engine()!=='gl';
  $('gpuOptions').hidden=engine()!=='gpu';
  $('offline').hidden=!offline;
  $('cyclesSamples').disabled=!offline;
  $('shadowOption').hidden=!$('transparent').checked||engine()==='gl'||!g.shadow||!(scene.ortho||g.studio||g.textbook);
  const out=options();
  $('dimensions').textContent=out.w+' × '+out.h+' px';
  label.classList.remove('error');
  if(!validFrame(out.frame)){
   canvas.hidden=true;$('testPath').disabled=test.disabled=true;$('confirm').disabled=true;
   label.textContent='画幅超出范围，请调整取景框或选择原画幅。';return;
  }
  controller=new AbortController();
  const {signal}=controller;
  const previewSize=trial?(path?1280:800):960;
  const small={...out,...outputSize(out.frame,previewSize),preview:true,
   limit:trial&&path?Math.min(32,out.limit):8,signal};
  const done=img=>{if(!signal.aborted)paint(img,small,g.bg)};
  try{
   if(trial&&path){
    $('testPath').textContent='取消试渲';$('confirm').disabled=true;
    const started=performance.now();
    label.textContent='正在准备路径追踪…';
    small.progress=msg=>{if(!signal.aborted)label.textContent='路径追踪 · '+msg};
    await enqueue(async()=>{
     if(signal.aborted)return;
     setJobCamera(scene.camera);
     await pathTrace(scene,small,done);
    });
    if(!signal.aborted)label.textContent='WebGPU 路径追踪 · '+small.limit+' 采样 · '+((performance.now()-started)/1000).toFixed(1)+' s';
   }else if(trial){
    test.textContent='取消试渲';$('confirm').disabled=true;
    label.textContent=onPages?'正在连接本机并试渲，请允许浏览器访问本机…':'正在本机运行 Cycles · 8 采样…';
    const {blob,info}=await cycles(scene,v,small,signal,true);
    const img=await createImageBitmap(blob);
    try{done(img)}finally{img.close()}
    if(!signal.aborted)label.textContent='Cycles 试渲 · '+info;
   }else{
    canvas.hidden=true;label.textContent='正在生成预览…';
    if(useGPU)await enqueue(async()=>{
     if(signal.aborted)return;
     setJobCamera(scene.camera);
     await mini.save(scene,small,done);
    });
    else{
     try{draw(scene,null,small);done(v.canvas)}finally{display()}
    }
    if(!signal.aborted)label.textContent=(useGPU?'WebGPU':'WebGL')+' 构图预览'+(offline?' · 试渲可查看 Cycles 光影':path?' · 试渲可查看路径追踪效果':'');
   }
  }catch(error){
   if(!signal.aborted){
    label.classList.add('error');
    label.textContent=(trial&&path?'试渲失败，可切换 WebGPU 快速出图 · ':'')+error.message;
   }
  }finally{
   if(!signal.aborted){$('testPath').textContent='路径追踪试渲 · 1280 px';test.textContent='Cycles 试渲 · 800 px';$('confirm').disabled=false}
  }
 }
 $('exportForm').onchange=e=>{
  // A different sample budget or long edge does not change the 800 px trial.
  if(e.target.id==='quality'){
   const {w,h}=options();$('dimensions').textContent=w+' × '+h+' px';
  }else if(!['cyclesSamples','gpuSamples','pathSamples'].includes(e.target.id))refresh();
 };
 $('testPath').onclick=test.onclick=()=>refresh(!$('confirm').disabled);
 $('localSession').hidden=!onPages;
 if(onPages)$('bridgeHint').prepend('请允许浏览器访问本机。');
 else $('bridgeHint').textContent=location.search==='?session=cycles'?'本机临时方案 · 不写入工作区，刷新后清除。':'使用本机 Blender 渲染。';
 $('localSession').onclick=()=>{
  if(!$('exportForm').reportValidity())return;
  const draft=structuredClone(get()),out=options();
  if(!validFrame(out.frame))return;
  draft.camera.crop=out.frame;
  draft.global.size=+$('quality').value;
  draft.global.cyclesSamples=+$('cyclesSamples').value;
  draft.exportTransparent=out.transparent;draft.exportShadow=out.keepShadow;
  try{
   const profile=makeProfile('scene','Pages',draft);
   const payload=encodeURIComponent(JSON.stringify({profile,device:$('device').value}));
   // Transfer in the fragment only. The local user must explicitly start rendering.
   cancel();
   window.open('http://127.0.0.1:3010/?session=cycles#'+payload,'_blank','noopener,noreferrer');
   label.textContent='请在本机临时页面中确认取景，再选择试渲或导出。';
  }catch(e){label.textContent=e.message}
 };
 $('save').onclick=()=>{
  const s=get();
  $('keepShadow').checked=!!s.exportShadow;
  $('exportEngine').value=mini&&!$('exportEngine').querySelector('[value=gpu]').disabled?'path':'gl';
  if(!$('device').value)$('device').value='AUTO';
  $('pathSamples').value=s.pathSamples??pathDefaults.pathSamples;
  $('bounces').value=s.pathBounces??pathDefaults.pathBounces;
  $('denoise').checked=s.pathDenoise??pathDefaults.pathDenoise;
  $('gpuSamples').value=s.exportSamples||96;
  $('cyclesSamples').value=s.global.cyclesSamples??128;
  $('transparent').checked=!!s.exportTransparent;$('quality').value=s.global.size;$('ratio').value='frame';
  dialog.showModal();refresh();
 };
 dialog.onclose=cancel;
 $('dismiss').onclick=()=>dialog.close();
 $('editFrame').onclick=()=>{dialog.close();showGate();$('camera').click();$('workControls').scrollTop=0};
 $('exportForm').onsubmit=e=>{
  e.preventDefault();
  const s=get(),out=options(),mode=engine();
  if(!validFrame(out.frame)||$('confirm').disabled)return;
  snapshot();
  if($('ratio').value==='original')delete s.camera.crop;
  else if($('ratio').value!=='frame')s.camera.crop=out.frame;
  s.exportTransparent=out.transparent;s.exportShadow=out.keepShadow;
  if(mode==='cycles')s.global.cyclesSamples=+$('cyclesSamples').value;
  if(mode==='path'){
   s.pathSamples=out.limit;s.pathBounces=out.bounces;s.pathDenoise=out.denoise;
  }
  if(mode==='gpu')s.exportSamples=out.limit;
  s.exportRatio='original';s.global.size=+$('quality').value;
  cancel();dialog.close();persist();update();submit(mode,out);
 };
}
