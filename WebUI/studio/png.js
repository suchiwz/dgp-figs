import {settings} from './projects.js';
import {frameOf,originalFrame,fitRatio,outputSize,validFrame,viewport} from './framing.js';
import {showGate} from './gate.js';
const $=id=>document.getElementById(id);

export async function cycles(scene,v,out,signal,preview=false){
 const config={...settings(scene,v,out.aspect,out.frame),device:$('device').value||'AUTO',
  transparent:out.transparent,keepShadow:out.keepShadow,preview,size:preview?800:scene.global.size};
 const pages=document.documentElement.hasAttribute('data-pages');
 let res;
 try{
  res=await fetch(pages?'http://127.0.0.1:3010/cycles':'/cycles',{method:'POST',credentials:'omit',signal,
   headers:{'Content-Type':'application/json','X-DGP-Render':'1'},body:JSON.stringify(config)});
 }catch(e){
  if(signal.aborted)throw e;
  throw Error('无法连接 Cycles，请在本机启动新版 node server.cjs 并允许访问 127.0.0.1:3010。');
 }
 if(!res.ok)throw Error(({400:'参数或模型不匹配，请同步本机仓库并重启服务。',403:'请更新并重启本机服务。',409:'渲染设备正忙，请稍后重试。',422:'该 GPU 后端不可用，请换一个设备或选择 CPU。'})[res.status]||'Cycles 渲染失败，请检查 Blender 路径和服务日志。');
 const backend=res.headers.get('X-Cycles-Device'),hardware=decodeURIComponent(res.headers.get('X-Cycles-Hardware')||'');
 const time=res.headers.get('X-Render-Seconds');
 const info=[backend,hardware!==backend&&hardware,time&&time+' s'].filter(Boolean).join(' · ');
 return {blob:await res.blob(),info};
}

export function installExport({get,v,mini,enqueue,setJobCamera,draw,display,snapshot,persist,update,submit}){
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
   keepShadow:$('keepShadow').checked,limit:+$('gpuSamples').value};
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
  test.textContent='Cycles 试渲 · 800 px';
  $('confirm').disabled=false;
 }
 async function refresh(trial=false){
  cancel();
  const scene=structuredClone(get()),g=scene.global,offline=engine()==='cycles';
  test.disabled=false;
  const useGPU=mini&&engine()!=='gl';
  $('gpuOptions').hidden=engine()!=='gpu';
  $('offline').hidden=!offline;
  $('cyclesSamples').disabled=!offline;
  $('shadowOption').hidden=!$('transparent').checked||engine()==='gl'||!g.shadow||!(scene.ortho||g.studio||g.textbook);
  const out=options();
  $('dimensions').textContent=out.w+' × '+out.h+' px';
  label.classList.remove('error');
  if(!validFrame(out.frame)){
   canvas.hidden=true;test.disabled=true;$('confirm').disabled=true;
   label.textContent='画幅超出范围，请调整取景框或选择原画幅。';return;
  }
  controller=new AbortController();
  const {signal}=controller;
  const small={...out,...outputSize(out.frame,trial?800:960),limit:8,signal};
  const done=img=>{if(!signal.aborted)paint(img,small,g.bg)};
  try{
   if(trial){
    test.textContent='取消试渲';$('confirm').disabled=true;
    label.textContent='正在本机运行 Cycles · 8 采样…';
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
    if(!signal.aborted)label.textContent=(useGPU?'WebGPU':'WebGL')+' 构图预览'+(offline?' · 试渲可查看 Cycles 光影':'');
   }
  }catch(error){
   if(!signal.aborted){label.classList.add('error');label.textContent=error.message}
  }finally{
   if(!signal.aborted){test.textContent='Cycles 试渲 · 800 px';$('confirm').disabled=false}
  }
 }
 $('exportForm').onchange=e=>{
  // A different sample budget or long edge does not change the 800 px trial.
  if(e.target.id==='quality'){
   const {w,h}=options();$('dimensions').textContent=w+' × '+h+' px';
  }else if(!['cyclesSamples','gpuSamples'].includes(e.target.id))refresh();
 };
 test.onclick=()=>refresh(!$('confirm').disabled);
 $('save').onclick=()=>{
  const s=get();
  $('keepShadow').checked=!!s.exportShadow;
  $('exportEngine').value=mini&&!$('exportEngine').querySelector('[value=gpu]').disabled?'gpu':'gl';
  if(!$('device').value)$('device').value='AUTO';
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
  if(mode==='gpu')s.exportSamples=out.limit;
  s.exportRatio='original';s.global.size=+$('quality').value;
  cancel();dialog.close();persist();update();submit(mode,out);
 };
}
