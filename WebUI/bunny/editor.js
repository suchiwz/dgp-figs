import {meshRenderer} from './native.js';
import {newBook,storage} from './book.js';
import {bookUI} from './catalog.js';
import {MeshViewerPanel} from '../ui/mesh_viewer_panel.js';
import {toneDefaults} from './tones.js';
import {lightBall} from './lighting.js';
import {createStudio} from './webgpu.js';
import {renderer} from './draw.js';
import {defaults,files,names,keys,faces,cameraAxes,viewScale,settings} from './projects.js';
const $=id=>document.getElementById(id);
const v=new MeshViewerPanel(),storeKey='dgp-figs-view';
const paths={mesh:'M2 5L10 1L18 5L18 15L10 19L2 15Z M2 5L10 10L18 5M10 10V19M2 15L10 10L18 15',eye:'M1 10Q10 -2 19 10Q10 22 1 10ZM7 10a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',off:'M2 2L18 18M1 10Q10 -2 19 10Q10 22 1 10Z',folder:'M1 4H8L10 6H19V17H1Z'};
const icon=k=>'<svg viewBox="0 0 20 20"><path d="'+paths[k]+'"/></svg>';
const state=await (await fetch('/api/book')).json();
const book=state.projects?state:newBook();
const saveBook=storage(book,error=>{$('warning').hidden=!error;$('warning').textContent=error||''});
const projects=book.projects;
let syncBook=()=>{},nativeDraw,s,draw,tab='object',timer,request,version=0,busy=false,ready=false;
let active=0,gpu=null,lamp=0,paintBall=()=>{},syncLights=()=>{};
const isGPU=()=>$('engine').value==='gpu'&&gpu;
try{
 const view=JSON.parse(localStorage.getItem(storeKey));
 if(projects[view?.active]){active=view.active;$('engine').value=view.engine;$('device').value=view.device}
}catch{}
const history=projects.map(()=>[]);

const current=()=>s.objects[s.selected];
const persist=()=>{
 if(!s)return;
 syncCamera();paintBall();syncLights();
 s.camera={pan:[...v.cameraPan],yaw:v.orbitYaw,pitch:v.orbitPitch,distance:v.cameraDistance};
 syncBook();saveBook();
 try{localStorage.setItem(storeKey,JSON.stringify({active:s.id,engine:$('engine').value,device:$('device').value}))}
 catch{console.warn('无法保存项目')}
};
function snapshot(p=s){const list=history[p.id];list.push(structuredClone(p));if(list.length>50)list.shift()}
function restoreCamera(c){
 v.orbitYaw=c.yaw;v.orbitPitch=c.pitch;v.cameraPan=[...c.pan];v.cameraDistance=c.distance;v.updateViewQuatFromOrbit();
}
function display(drag=false){
 if(!ready)return;
 $('gpuCanvas').hidden=!isGPU();
 if(isGPU())gpu.preview(s,(n,ms,first)=>{
  if(isGPU()&&!busy&&!checking&&$('result').hidden)status('WebGPU · '+gpu.vendor.toUpperCase()+' · 首帧 '+Math.round(first)+' ms · '+n+' 采样 '+Math.round(ms)+' ms');
 },drag);
 else nativeDraw(s,{points:$('points').checked,lines:$('edges').checked,faces:$('faces').checked});
 $('result').style.backgroundColor=s.global.bg;
}
let clock,checking=false;
function status(text,working=false,start=performance.now()){
 clearInterval(clock);
 const foot=$('status').parentElement;
 foot.classList.toggle('working',working);
 foot.classList.toggle('cycles',text.startsWith('Cycles'));
 $('elapsed').textContent='';
 if(working){
  const tick=()=>$('elapsed').textContent=((performance.now()-start)/1000).toFixed(1)+' s';
  tick();clock=setInterval(tick,200);
 }
 busy=working;$('status').textContent=text;
 $('render').hidden=!working;$('save').disabled=!ready;
 $('check').textContent=$('result').hidden?'Cycles 校验':'返回实时';
 $('device').hidden=false;$('check').disabled=working||!ready;
}
function cancel(stopGPU=true){
 if(stopGPU)gpu?.stop();
 version++;clearTimeout(timer);request?.abort();request=null;
}
function update(drag=false){
 if(!ready)return;
 cancel();
 $('result').hidden=true;display(drag);
 if(checking){
  if(drag){status('Cycles · 拖动中，松开后重绘');return}
  status('Cycles · 已更新，等待重绘',true);
  timer=setTimeout(()=>trace(false),550);
 }else status(isGPU()?'WebGPU':'Mesh Viewer · WebGL 2');

}
async function trace(output,retry=0,start=performance.now()){
 const hd=!!output;
 cancel(false);
 const token=version,ctl=request=new AbortController();
 const config={...settings(s,v,output?.aspect),device:$('device').value,hd,transparent:!!output?.transparent,keepShadow:!!output?.keepShadow,size:s.global.size};
 status('Cycles · '+config.device+(hd?' · 正在导出 PNG':' · 正在计算预览'),true,start);
 $('save').disabled=hd;
 try{
  const res=await fetch('/cycles',{method:'POST',headers:{'Content-Type':'application/json'},signal:ctl.signal,body:JSON.stringify(config)});
  if(token!==version)return;
  if(res.status===409&&retry<60){status("Cycles · 等待设备释放",true,start);$("save").disabled=hd;timer=setTimeout(()=>trace(output,retry+1,start),500);return}
  if(!res.ok)throw Error(res.status===409?'设备忙，请稍后重试':'渲染失败，请检查本地 Blender 服务');
  const url=URL.createObjectURL(await res.blob());
  const img=new Image();img.src=url;
  try{await img.decode();if(token!==version)return;
   if(hd)download(img,output);
   else{
    img.id='result';img.alt=names[s.id];img.style.backgroundColor=s.global.bg;
    $('result').replaceWith(img);
    $('gpuCanvas').hidden=true;
   }
   const unit=res.headers.get('X-Cycles-Device');
   status('Cycles · '+(unit==='CPU'&&config.device!=='CPU'?'回退 CPU':unit)+' · '+(hd?'已导出':'预览')+'　'+img.naturalWidth+' × '+img.naturalHeight+'　'+((performance.now()-start)/1000).toFixed(1)+' 秒');
   $('save').disabled=false;
  }finally{URL.revokeObjectURL(url)}
 }catch(e){if(token===version)status(e.message)}
}
function dimensions(){
 const ratio=$('ratio').value,size=+$('quality').value;
 const aspect=ratio==='view'?v.canvas.clientWidth/v.canvas.clientHeight:ratio==='original'?s.aspect:+ratio;
 const w=Math.round(size*Math.min(1,aspect)),h=Math.round(size/Math.max(1,aspect));
 $('dimensions').textContent=w+' × '+h+' px';
 return {aspect,w,h};
}
function download(img,output){
 const c=document.createElement('canvas'),ctx=c.getContext('2d');
 c.width=output.w;c.height=output.h;
 if(img===v.canvas)draw(s,null,output);
 if(!output.transparent){ctx.fillStyle=s.global.bg;ctx.fillRect(0,0,c.width,c.height)}ctx.drawImage(img,0,0);
 // Fade the shadow catcher's low-alpha noise on otherwise empty pixels.
 if(output.transparent&&output.keepShadow&&img!==v.canvas){
  const frame=ctx.getImageData(0,0,c.width,c.height),pixels=frame.data;
  for(let i=3;i<pixels.length;i+=4){
   if(pixels[i]>=20)continue;
   const t=Math.max(0,(pixels[i]-6)/14);
   pixels[i]*=t*t*(3-2*t);
  }
  ctx.putImageData(frame,0,0);
 }
 if(img===v.canvas)display();
 const name=files[s.id];
 const suffix=s.tone&&s.tone!=='original'?'_'+s.tone:'';
 c.toBlob(blob=>{const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=name+suffix+'.png';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000)});
}
function project(id){
 checking=false;
 cancel();s=projects[id];active=id;
 restoreCamera(s.camera);
 $('projects').value=id;$('tone').value=s.tone||'original';
 tree();inspect();persist();update();
}
function tree(){
 const row=(o,i)=>'<div class="item '+(i===s.selected?'active ':'')+(!o.visible?'muted':'')+'"><button data-select="'+i+'">'+icon('mesh')+o.name+'</button><button data-eye="'+i+'" title="'+(o.visible?'隐藏':'显示')+o.name+'">'+icon(o.visible?'eye':'off')+'</button></div>';
 const group=(title,body)=>'<details '+(s.closed?.includes(title)?'':'open')+'><summary>'+icon('folder')+title+'</summary>'+body+'</details>';
 const other=s.objects[4]?group('场景',row(s.objects[4],4)):'';
 $('tree').innerHTML=group('Bunny 网格',s.objects.slice(0,4).map(row).join(''))+other;
 $('total').textContent=s.objects.length;
 $('focus').disabled=!current().visible;
 $('tree').querySelectorAll('details').forEach(d=>d.ontoggle=()=>{
  s.closed=[...$('tree').querySelectorAll('details:not([open]) summary')].map(e=>e.textContent);persist();
 });
}
function select(i){
 const group=i===4?'场景':'Bunny 网格';
 s.closed=s.closed?.filter(name=>name!==group);
 s.selected=i;tab='object';tree();inspect();persist()}
const rad=Math.PI/180;
const scaleNow=()=>viewScale(s,v.canvas.clientWidth/v.canvas.clientHeight);
const frustum=()=>2*Math.tan(s.fov*rad/2);
const clampDistance=d=>Math.max(.05,Math.min(100,d));
let syncCamera=()=>{};
function cameraPanel(root){
 const controls=[];
 const section=name=>root.insertAdjacentHTML('beforeend','<h3>'+name+'</h3>');
 function field(name,min,max,step,read,write){
  const row=document.createElement('div');
  row.className='cameraRow';
  row.innerHTML='<span>'+name+'</span><input type="range" aria-label="'+name+'滑块"><input type="number" aria-label="'+name+'">';
  root.append(row);
  const [slider,num]=row.querySelectorAll('input');
  for(const input of [slider,num])Object.assign(input,{min,max,step});
  num.step='any';
  const zoom=min===.01&&max===500,axis=name.length===1;
  if(zoom||axis)Object.assign(slider,{min:zoom?0:-1,max:1,step:.001});
  const toSlider=x=>zoom?Math.log(x/.05)/Math.log(2000):axis?Math.asinh(x)/Math.asinh(max):x;
  const fromSlider=x=>zoom?.05*Math.pow(2000,x):axis?Math.sinh(x*Math.asinh(max)):x;
  const sync=()=>{
   const value=+read().toFixed(4);
   slider.value=toSlider(value);num.value=value;
  };
  controls.push(sync);
  let editing=false;
  function apply(x){
   if(!Number.isFinite(x)){sync();return}
   if(!editing)snapshot();
   editing=true;
   write(Math.min(max,Math.max(min,x)));
   v.updateViewQuatFromOrbit();persist();update();
  }
  slider.oninput=()=>apply(fromSlider(slider.valueAsNumber));
  slider.onchange=()=>{editing=false};
  num.onchange=()=>{apply(num.valueAsNumber);editing=false};
  num.onkeydown=e=>{if(e.key==='Enter')num.blur();if(e.key==='Escape'){sync();num.blur()}};
 }
 root.innerHTML='<label class="prop">投影方式<select id="projection"><option value="ortho">正交</option><option value="perspective">透视</option></select></label>';
 $('projection').value=s.ortho?'ortho':'perspective';
 $('projection').onchange=()=>{
  snapshot();
  v.cameraDistance=clampDistance(v.cameraDistance*(s.ortho?1/frustum():frustum()));
  s.ortho=!s.ortho;inspect();persist();update();
 };
 if(!s.ortho)field('垂直视角 °',5,120,.1,()=>s.fov,x=>s.fov=x);
 field(s.ortho?'视野高度':'相机距离',.01,500,.01,()=>v.cameraDistance*scaleNow(),x=>v.cameraDistance=clampDistance(x/scaleNow()));
 section('视角');
 field('方位角 °',-180,180,.1,()=>Math.atan2(Math.sin(v.orbitYaw),Math.cos(v.orbitYaw))/rad,x=>v.orbitYaw=x*rad);
 field('仰角 °',-90,90,.1,()=>-v.orbitPitch/rad,x=>v.orbitPitch=-x*rad);
 field('滚转角 °',-180,180,.1,()=>s.roll,x=>s.roll=x);
 const presets=document.createElement('div');presets.className='views';root.append(presets);
 for(const [name,yaw,pitch] of [['正视',0,0],['侧视',90,0],['俯视',0,-90]]){
  const b=document.createElement('button');b.textContent=name;presets.append(b);
  b.onclick=()=>{snapshot();v.orbitYaw=yaw*rad;v.orbitPitch=pitch*rad;s.roll=0;v.updateViewQuatFromOrbit();persist();update()};
 }
 section('观察目标');
 ['X','Y','Z'].forEach((axis,i)=>field(axis,-100,100,.01,()=>v.cameraPan[i],x=>v.cameraPan[i]=x));
 root.insertAdjacentHTML('beforeend','<button id="resetCamera">恢复默认相机</button>');
 $('resetCamera').onclick=()=>$('fit').click();
 syncCamera=()=>controls.forEach(fn=>fn());syncCamera();
}


function inspect(){
 for(const el of document.querySelectorAll('[data-panel]'))el.hidden=el.dataset.panel!==tab;
 const global=tab==='global',o=global?s.global:current(),platform=o.kind==='platform';
 for(const id of ['camera','object','global'])$(id).classList.toggle('active',tab===id);
 syncCamera=()=>{};syncLights=()=>{};
 const root=$('inspector');root.replaceChildren();
 if(tab==='camera')return cameraPanel(root);
 function add(html){root.insertAdjacentHTML('beforeend',html)}
 const title=t=>add('<h3>'+t+'</h3>');
 function prop(label,k,min,max,step,unit='',target=o){
  const value=target[k],type=typeof value==='boolean'?'checkbox':typeof value==='string'?'color':'range';
  const labelEl=document.createElement('label');labelEl.className='prop';
  labelEl.innerHTML='<span>'+label+'</span>'+(type==='color'?'<output class="hex"></output>':'')+'<input type="'+type+'" aria-label="'+label+'">'+(type==='range'?'<output></output>':'');
  const f=labelEl.querySelector('input'),out=labelEl.querySelector('output');
  if(type==='checkbox')f.checked=value;
  else{
   if(type==='range')Object.assign(f,{min,max,step});
   f.value=value;out.textContent=value+unit;
  }
  let started=false;
  f.oninput=()=>{
   if(!started){snapshot();started=true}
   target[k]=type==='checkbox'?f.checked:type==='color'?f.value:+f.value;
   if(out)out.textContent=target[k]+unit;
   if(k==='visible')tree();
   if(k==='smooth')inspect();
   persist();
   update();
  };
  f.onchange=()=>{started=false};
  root.append(labelEl);
 }
 if(global){

  const names=['主光','补光','轮廓光'],controls=[];
  const fields=[['intensity','direction','elevation','softness','keyColor'],['fill','fillAz','fillEl','fillSize','fillColor'],['rim','rimAz','rimEl','rimSize','rimColor']];
  add('<div class="lampTabs">'+names.map((n,i)=>'<button class="'+(i===lamp?'active':'')+'">'+n+'</button>').join('')+'</div>');
  root.querySelectorAll('.lampTabs button').forEach((el,i)=>el.onclick=()=>{lamp=i;inspect()});
  function fine(name,key,min,max,step,prefix=''){
   const row=document.createElement('div');row.className='lightRow';
   row.innerHTML='<span>'+name+'</span><input type="range" aria-label="'+prefix+name+'滑块"><input type="number" aria-label="'+prefix+name+'">';
   const [slider,input]=row.querySelectorAll('input');
   for(const el of [slider,input])Object.assign(el,{min,max,step});
   const refresh=()=>{slider.value=o[key];input.value=o[key]};
   controls.push(refresh);refresh();root.append(row);
   let editing=false;
   const commit=value=>{
    if(!Number.isFinite(value)){refresh();return}
    if(!editing)snapshot();editing=true;
    o[key]=+Math.min(max,Math.max(min,value)).toFixed(4);
    persist();update();
   };
   slider.oninput=()=>commit(slider.valueAsNumber);slider.onchange=()=>editing=false;
   input.onchange=()=>{commit(input.valueAsNumber);editing=false};
   input.onkeydown=e=>{if(e.key==='Enter')input.blur();if(e.key==='Escape'){refresh();input.blur()}};
  }
  syncLights=()=>controls.forEach(fn=>fn());
  const [power,az,el,size,color]=fields[lamp];
  prop('光色',color);
  const disk=o.studio&&lamp>0;
  fine(disk?'功率 ×100':'强度',power,0,3,.001,names[lamp]);
  fine('方位 °',az,-180,180,.01,names[lamp]);
  fine('仰角 °',el,.1,89.9,.01,names[lamp]);
  fine(disk?'直径 m':'光径 rad',size,.01,disk?8:1.5,.001,names[lamp]);
  title('环境与曝光');prop('环境色','environment');
  fine('环境光','ambient',0,3,.001);fine('曝光 EV','exposure',-3,3,.01);
  prop('开启投影','shadow');
  title('Cycles');prop('导出采样','cyclesSamples',32,256,16);
  title('WebGPU');
  prop('环境遮蔽','ao',0,2,.05);prop('采样数','samples',4,96,4);prop('预览倍率','res',.5,1.5,.1);
  title('输出');prop('背景色','bg');
 }else{
  add('<h2>'+o.name+'</h2><small>'+(platform?'台面 · 12 个三角面':faces[keys.indexOf(o.kind)].toLocaleString('en-US')+' 个三角面')+'</small>');
  title('表面材质');prop('底色','color');prop('粗糙度','rough',.05,1,.01);prop('高光','spec',0,1,.01);
  prop('金属度','metal',0,1,.01);prop('清漆','coat',0,1,.005);
  if(!platform)prop('平滑着色','smooth');
  if((s.global.studio||s.global.textbook)&&o.kind!=='platform'&&!o.smooth)prop('法线混合','normalBlend',0,1,.01);
  prop('投射阴影','cast');
  if(!platform&&o.smooth){
   title('平滑修正 · Cycles');
   prop('法线滤波','normalFilter',0,.5,.005);
   prop('阴影修正','shadowReach',0,.6,.005);
  }
  title('网格线');prop('显示网格','wire');prop('线条颜色','ink');prop('线宽','width',.1,5,.05);prop('不透明度','opacity',0,1,.01);
  title('变换');prop('缩放','scale',.25,2,.01);prop('旋转','yaw',-180,180,1,'°');
  ['横向 X','高度 Y','纵深 Z'].forEach((name,i)=>prop(name,i,-10,10,.005,'',o.position));
 }
 add('<button id="restore">恢复'+(global?'全局':'所选物体')+'默认值</button>');
 $('restore').onclick=()=>{snapshot();const d=defaults(s.id);
  if(s.tone&&s.tone!=='original'){
   const t=toneDefaults(d,s.tone);
   Object.assign(d.global,t.light);
   d.objects.forEach((o,j)=>Object.assign(o,t.materials[j]));
  }
  if(global){
   s.global=d.global;s.envId=d.envId;
   if(!s.tone||s.tone==='original')Object.assign(s.global,book.library.find(t=>t.id===d.envId)?.light);
  }else{
   const o=s.objects[s.selected]=d.objects[s.selected];
   if(!s.tone||s.tone==='original')Object.assign(o,book.library.find(t=>t.id===o.matId)?.byKind?.[o.kind]);
  }
  tree();inspect();persist();update()};
}
function install(){
 names.forEach((name,id)=>$('projects').add(new Option(name,id)));
 for(const btn of document.querySelectorAll('[data-mode]'))btn.onclick=()=>{
  $('engine').value=btn.dataset.mode;$('engine').onchange();
 };
 $('meshTools').onchange=()=>{if(!['points','edges','faces'].some(id=>$(id).checked))$('faces').checked=true;update()};
 $('projects').onchange=()=>project(+$('projects').value);

 $('camera').onclick=()=>{tab='camera';inspect()};
 $('tree').onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.eye!==undefined){
   snapshot();const i=+b.dataset.eye,o=s.objects[i];o.visible=!o.visible;
   tree();inspect();persist();update();
  }else select(+b.dataset.select);
 };
 $('global').onclick=()=>{tab='global';inspect()};
 $('object').onclick=()=>{tab='object';inspect()};
 $('engine').onchange=()=>{checking=false;persist();update()};
 $('device').onchange=()=>{persist();update()};
 $('check').onclick=()=>{if($('result').hidden){checking=true;trace(false)}
  else{checking=false;persist();update()}};
 paintBall=lightBall($('lightBall'),()=>s.global,snapshot,()=>{
  if(tab!=='global'||lamp!==0){tab='global';lamp=0;inspect()}
  persist();update();
 },()=>{
  snapshot();const d=defaults(s.id).global;
  Object.assign(s.global,{direction:d.direction,elevation:d.elevation});
  persist();update();
 });
 $('fit').onclick=()=>{snapshot();const d=defaults(s.id);s.ortho=d.ortho;s.fov=d.fov;s.roll=d.roll;restoreCamera(d.camera);inspect();persist();update()};
 $('focus').onclick=()=>{
  const o=current();if(!o.position)return;
  snapshot();v.cameraPan=o.position.slice();if(o.kind!=='platform')v.cameraPan[1]+=o.height*o.scale/2;
  const aspect=v.canvas.clientWidth/v.canvas.clientHeight;
  v.cameraDistance=clampDistance((o.kind==='platform'?14*o.scale:2.6*o.scale*Math.max(1,1/aspect)/viewScale(s,aspect))/(s.ortho?1:frustum()));
  persist();update();
 };
 $('render').onclick=()=>{cancel();checking=false;display();status('已取消')};
 function shadowOption(){
  $('shadowOption').hidden=!$('transparent').checked||$('exportEngine').value==='gl'||!s.global.shadow||!(s.ortho||s.global.studio);
 }
 $('transparent').onchange=$('exportEngine').onchange=shadowOption;
 $('save').onclick=()=>{
  $('keepShadow').checked=!!s.exportShadow;
  $('exportEngine').value=isGPU()?'gpu':'cycles';
  $('transparent').checked=!!s.exportTransparent;$('quality').value=s.global.size;$('ratio').value=s.exportRatio||'original';
  shadowOption();dimensions();$('exportDialog').showModal();
 };
 $('quality').onchange=$('ratio').onchange=dimensions;
 $('dismiss').onclick=()=>$('exportDialog').close();
 $('exportForm').onsubmit=e=>{
  e.preventDefault();const output=dimensions();
  output.transparent=s.exportTransparent=$('transparent').checked;
  output.keepShadow=s.exportShadow=$('keepShadow').checked;
  s.exportRatio=$('ratio').value;s.global.size=+$('quality').value;persist();
  $('exportDialog').close();
  const engine=$('exportEngine').value;
  if(engine==='cycles')trace(output);
  else if(engine==='gpu'&&gpu){
   cancel();status('WebGPU · 正在导出…',true);$('save').disabled=true;
   gpu.save(s,output,download).then(ok=>{if(ok){status('WebGPU · 已导出');display()}}).catch(fallback);
  }else{
   download(v.canvas,output);
   if(!busy)status('WebGL 2 · 已导出');
  }
 };
 window.addEventListener('keydown',e=>{
  if(e.target.matches('select,input,textarea')||document.querySelector('dialog[open]'))return;
  if(e.ctrlKey&&e.key.toLowerCase()==='z'){
   e.preventDefault();const last=history[s.id].pop();if(!last)return;
   const activeTab=tab;projects[s.id]=last;project(s.id);tab=activeTab;inspect();
  }else if(e.key.toLowerCase()==='f')$('focus').click();
 });
 const c=v.canvas;
 c.addEventListener('dblclick',e=>{e.stopImmediatePropagation();$('fit').click()},true);
 let start=null,moved=false,lastWheel=0;
 c.addEventListener('mousedown',e=>{start=[e.clientX,e.clientY];moved=false},true);
 v.emitCameraInteraction=(phase)=>{
  if(phase==='begin')return;
  if(phase==='commit'&&start&&!moved){start=null;return}
  if(phase==='update'){
   if(v.dragging){if(!moved)snapshot()}
   else{const now=performance.now();if(!lastWheel||now-lastWheel>400)snapshot();lastWheel=now}
  }
  moved=true;persist();update(phase==='update'&&v.dragging);
 };
 c.addEventListener('click',e=>{
  if(moved)return;
  const r=c.getBoundingClientRect(),i=draw(s,[(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]);
  if(!isGPU())display();
  if(i>=0&&i<s.objects.length)select(i);
 });
 new ResizeObserver(()=>{syncCamera();update()}).observe($('workspace'));
}
function fallback(e){
 console.error(e);gpu?.stop();gpu=null;
 document.querySelector('[data-mode=gpu]').disabled=true;
 $('engine').value='mesh';
 for(const el of [$('engine'),$('exportEngine')]){
  const option=el.querySelector('[value=gpu]');
  if(el.value==='gpu')el.value=el.id==='engine'?'mesh':'cycles';
  option.disabled=true;option.textContent='WebGPU 不可用';option.title=e.message;
 }
 if(ready){update();status('WebGL 2 · '+e.message.slice(0,65))}
}
async function init(){
 v.ensurePanel();if(!v.gl)throw Error('浏览器未启用 WebGL 2');
 $('frame').prepend(v.panel);v.currentPayload={boundsMin:[-1,-1,-1],boundsMax:[1,1,1]};
 v.startRenderLoop=()=>{};
 v.applyPan=(dx,dy)=>{
  const k=viewScale(s,v.canvas.clientWidth/v.canvas.clientHeight)*v.cameraDistance*(s.ortho?1:frustum())/v.canvas.clientHeight;
  const {up,right}=cameraAxes(s,v);
  const delta=up.map((x,i)=>(dy*x-dx*right[i])*k);
  v.cameraPan=v.cameraPan.map((x,i)=>x+delta[i]);
 };
 const data={},indexed={};draw=await renderer(v,data,indexed);
 nativeDraw=meshRenderer(v,indexed);
 try{gpu=await createStudio(v,data,$('gpuCanvas'),fallback)}catch(e){fallback(e)}
 const thumbView=Object.create(v),canvas=document.createElement('canvas');
 const mini=gpu?await createStudio(thumbView,data,canvas,console.error).catch(()=>null):null;
 async function preview(scene){
  const c=scene.camera,w=1100,h=Math.round(w/scene.aspect);
  Object.assign(thumbView,{orbitYaw:c.yaw,orbitPitch:c.pitch,cameraDistance:c.distance,cameraPan:c.pan});
  thumbView.updateViewQuatFromOrbit();
  let result;
  if(mini)await mini.save(scene,{w,h,limit:12},img=>result=img.toDataURL());
  else{
   const prev=s.camera;restoreCamera(c);draw(scene,null,{w,h});
   result=v.canvas.toDataURL();restoreCamera(prev);display();
  }
  return result;
 }
 ready=true;install();
 syncBook=bookUI({book,get:()=>s,save:saveBook,open:project,refresh:()=>{restoreCamera(s.camera);tree();inspect();persist();update()},backup:snapshot,preview});

 project(active);
}
init().catch(e=>{console.error(e);$('status').textContent=e.message});
