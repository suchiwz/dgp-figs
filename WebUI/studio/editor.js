import {frameOf,validFrame,outputSize} from './framing.js';
import {showGate,installGate,syncGate} from './gate.js';
import {cycles,installExport} from './png.js';
import {applyProfile} from './profiles.js';
import {profileUI} from './profile-ui.js';
import {setupTools,sections} from './tools.js';
import {meshRenderer} from './native.js';
import {openPages} from './pages.js';
import {manifestErrors} from './manifest.js';
import {newBook,storage,resetLighting} from './book.js';
import {bookUI} from './catalog.js';
import {MeshViewerPanel} from '../ui/mesh_viewer_panel.js';
import {satin} from './tones.js';
import {lightBall,kelvin,reflectorDefaults} from './lighting.js';
import {createTracer,fadeShadowNoise} from './path-tracer.js';
import {createStudio} from './webgpu.js';
import {renderer} from './draw.js';
import {groupName,formats,defaults,files,names,modelFor,chapters,cameraAxes,viewScale} from './projects.js';
const $=id=>document.getElementById(id);
const v=new MeshViewerPanel(),storeKey='dgp-figs-view';
const paths={mesh:'M2 5L10 1L18 5L18 15L10 19L2 15Z M2 5L10 10L18 5M10 10V19M2 15L10 10L18 15',eye:'M1 10Q10 -2 19 10Q10 22 1 10ZM7 10a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',off:'M2 2L18 18M1 10Q10 -2 19 10Q10 22 1 10Z',folder:'M1 4H8L10 6H19V17H1Z'};
const icon=k=>'<svg viewBox="0 0 20 20"><path d="'+paths[k]+'"/></svg>';
const localSession=location.search==='?session=cycles'&&!document.documentElement.hasAttribute('data-pages');
const browserOnly=localSession||document.documentElement.hasAttribute('data-pages');
const notify=error=>{$('warning').hidden=!error;$('warning').textContent=error||''};
let book,saveBook,saveLibrary;
if(browserOnly){
 $('engine').value='gpu';
 ({book,saveLibrary}=openPages(notify));
 saveBook=()=>{};
 // A browser back/forward snapshot may contain a previous session's edits.
 window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
}else{
 const state=await (await fetch('/api/book')).json();
 const projects=formats.map((key,id)=>{
  const saved=state.scenes[key];
  return saved?{...saved,id}:defaults(id);
 });
 book={projects,library:state.library,revisions:state.revisions,issues:[...state.issues,...manifestErrors]};
}
if(browserOnly)book.issues=manifestErrors;
if(book.issues.length)notify(book.issues.join(' · '));
const projects=book.projects;
let sessionFigure;
if(localSession){
 try{
  if(location.hash.length>64000)throw Error();
  const {profile,device}=JSON.parse(decodeURIComponent(location.hash.slice(1)));
  const id=formats.indexOf(profile.data.figure);
  if(profile.scope!=='scene'||id<0)throw Error();
  [projects[id]]=applyProfile(profile,projects,id);
  $('device').value=device;
  sessionFigure=id;
 }catch{notify('临时方案已失效，请从网页版重新打开。')}
 window.history.replaceState(null,'',location.pathname+location.search+'#'+(formats[sessionFigure]||''));
}
const gradeDefaults={contrast:1,saturation:1,highlight:0,contact:1,radius:.36};
function fillDefaults(scene){
 for(const [k,x] of Object.entries(gradeDefaults))scene.global[k]??=x;
 for(const [k,x] of Object.entries(reflectorDefaults))scene.global[k]??=k==='reflection'&&['gold','champagne'].includes(scene.tone)?2.3:x;
 for(const k of ['keyOn','fillOn','rimOn'])scene.global[k]??=true;
 for(const o of scene.objects)o.coatRough??=.23;
}
projects.forEach(fillDefaults);
if(!browserOnly)saveLibrary=saveBook=storage(book,notify);
let diagnostic=0;
const passes=['渲染图','世界法线','基础色','粗糙度'];
let syncBook=()=>{},nativeDraw,s,draw,tab='object',request,busy=false,ready=false;
let active=formats.indexOf(chapters.find(c=>c.items.length).items[0].figure),gpu=null,lamp=0,paintBall=()=>{},syncLights=()=>{};
const isGPU=()=>$('engine').value==='gpu'&&gpu;
if(!browserOnly)try{
 const view=JSON.parse(localStorage.getItem(storeKey));
 if(view&&formats.includes(view.figure)){active=formats.indexOf(view.figure);$('engine').value=view.engine;$('device').value=view.device}
}catch{}
const linkedProject=()=>formats.indexOf(location.hash.slice(1));
if(linkedProject()>=0)active=linkedProject();
const history=projects.map(()=>[]),future=projects.map(()=>[]);
function travel(back){
 const prev=(back?history:future)[s.id].pop();
 if(!prev)return;
 (back?future:history)[s.id].push(structuredClone(s));
 projects[s.id]=prev;project(s.id);
}

const current=()=>s.objects[s.selected];
const persist=()=>{
 if(!s)return;
 syncCamera();paintBall();syncLights();
 s.camera={...s.camera,pan:[...v.cameraPan],yaw:v.orbitYaw,pitch:v.orbitPitch,distance:v.cameraDistance};
 $('undo').disabled=!history[s.id].length;
 $('redo').disabled=!future[s.id].length;
 syncBook();
 if(browserOnly)return;
 saveBook();
 try{localStorage.setItem(storeKey,JSON.stringify({figure:formats[s.id],engine:$('engine').value,device:$('device').value}))}
 catch{console.warn('无法保存项目')}
};
function snapshot(p=s){future[p.id].length=0;const list=history[p.id];list.push(structuredClone(p));if(list.length>50)list.shift()}
function restoreCamera(c){
 v.orbitYaw=c.yaw;v.orbitPitch=c.pitch;v.cameraPan=[...c.pan];v.cameraDistance=c.distance;v.updateViewQuatFromOrbit();
}
function display(drag=false){
 if(!ready)return;
 syncGate(s);
 $('gpuCanvas').hidden=!isGPU();
 $('passNotice').hidden=!isGPU()||!diagnostic;
 $('beauty').textContent=passes[diagnostic]+' · 返回渲染图';
 if(isGPU())gpu.preview(s,(n,ms,first)=>{
  if(isGPU()&&!busy)status('WebGPU · '+gpu.vendor.toUpperCase()+' · 首帧 '+Math.round(first)+' ms · '+n+' 采样 '+Math.round(ms)+' ms');
 },drag,diagnostic);
 else nativeDraw(s,{points:$('points').checked,lines:$('edges').checked,faces:$('faces').checked});

}
let clock,exportWebGPU;
function status(text,working=false,start=performance.now()){
 clearInterval(clock);
 const foot=$('status').parentElement;
 foot.classList.toggle('working',working);

 $('elapsed').textContent='';
 if(working){
  const tick=()=>$('elapsed').textContent=((performance.now()-start)/1000).toFixed(1)+' s';
  tick();clock=setInterval(tick,200);
 }
 busy=working;$('status').textContent=text;
 $('render').hidden=!working;$('save').disabled=working||!ready;
}
function update(drag=false){
 if(!ready)return;
 gpu?.stop();
 display(drag);
 if(!request)status(isGPU()?'WebGPU':'Mesh Viewer · WebGL 2');
}
// Freeze the scene before submitting. Subsequent viewport edits cannot change the job.
async function exportCycles(output){
 const scene=structuredClone(s);
 const ctl=request=new AbortController();
 status('Cycles · '+$('device').value+' · 正在导出 PNG',true);
 try{
  const {blob,info}=await cycles(scene,v,output,ctl.signal);
  if(ctl.signal.aborted)return;
  if(output.transparent)savePNG(blob,scene);
  else{
   const image=await createImageBitmap(blob);
   try{if(!ctl.signal.aborted)download(image,output,scene)}finally{image.close()}
  }
  if(!ctl.signal.aborted)status('Cycles · '+info+' · 已导出 '+output.w+' × '+output.h);
 }catch(e){if(!ctl.signal.aborted)status(e.message)}
 finally{if(request===ctl)request=null}
}
function download(img,output,scene=s){
 // The path tracer has already composited the paper and resolved all tiles.
 // Encode directly instead of allocating another full-size RGBA canvas.
 if(output.path){
  return new Promise((resolve,reject)=>img.toBlob(blob=>{
   if(!blob){reject(Error('PNG 编码失败，请降低分辨率'));return}
   if(!output.signal.aborted)savePNG(blob,scene);
   resolve();
  },'image/png'));
 }
 const c=document.createElement('canvas'),ctx=c.getContext('2d');
 c.width=output.w;c.height=output.h;
 if(img===v.canvas)draw(s,null,output);
 if(!output.transparent){ctx.fillStyle=scene.global.bg;ctx.fillRect(0,0,c.width,c.height)}ctx.drawImage(img,0,0);
 // Fade the shadow catcher's low-alpha noise on otherwise empty pixels.
 if(output.transparent&&output.keepShadow&&img!==v.canvas){
  const frame=ctx.getImageData(0,0,c.width,c.height);
  fadeShadowNoise(frame.data);
  ctx.putImageData(frame,0,0);
 }
 if(img===v.canvas)display();
 c.toBlob(blob=>savePNG(blob,scene),'image/png');
}
function savePNG(blob,scene){
 const name=files[scene.id];
 const suffix=scene.tone&&scene.tone!=='original'?'_'+scene.tone:'';
 const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=name+suffix+'.png';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
let available;
function project(id){
 if(!available(id)){notify('图 '+formats[id]+' 模型加载失败，请刷新重试');return}
 s=projects[id];active=id;
 if(linkedProject()!==id)window.history.replaceState(null,'','#'+formats[id]);
 restoreCamera(s.camera);
 $('projects').value=id;$('tone').value=s.tone||'original';
 tree();inspect();persist();update();
}
function tree(){
 const row=(o,i)=>'<div class="item '+(i===s.selected?'active ':'')+(!o.visible?'muted':'')+'"><button data-select="'+i+'">'+icon('mesh')+o.name+'</button><button data-eye="'+i+'" title="'+(o.visible?'隐藏':'显示')+o.name+'">'+icon(o.visible?'eye':'off')+'</button></div>';
 const group=(title,body)=>'<details '+(s.closed?.includes(title)?'':'open')+'><summary>'+icon('folder')+title+'</summary>'+body+'</details>';
 const rows=platform=>s.objects.map((o,i)=>(o.kind==='platform')===platform?row(o,i):'').join('');
 const other=rows(true);
 $('tree').innerHTML=group(groupName(s),rows(false))+(other?group('场景',other):'');
 $('total').textContent=s.objects.length;
 $('focus').disabled=!current().visible;
 $('showAll').disabled=s.objects.every(o=>o.visible);
 $('isolate').disabled=s.objects.every((o,i)=>o.visible===(i===s.selected));
 $('tree').querySelectorAll('details').forEach(d=>d.ontoggle=()=>{
  s.closed=[...$('tree').querySelectorAll('details:not([open]) summary')].map(e=>e.textContent);persist();
 });
}
function select(i){
 const group=s.objects[i].kind==='platform'?'场景':groupName(s);
 s.closed=s.closed?.filter(name=>name!==group);
 s.selected=i;tab='object';tree();inspect();persist()}
const rad=Math.PI/180;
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
  else slider.step="any";
  const toSlider=x=>zoom?Math.log(x/.05)/Math.log(2000):axis?Math.asinh(x)/Math.asinh(max):x;
  const fromSlider=x=>zoom?.05*Math.pow(2000,x):axis?Math.sinh(x*Math.asinh(max)):x;
  const sync=()=>{
   const value=+read().toFixed(4);
   slider.value=toSlider(value);num.value=value;
   slider.setAttribute('aria-valuetext',String(value));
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
 if(!s.ortho){
  field('垂直视角 °',5,120,.1,()=>s.fov,x=>s.fov=x);
  field('焦距 mm',12/Math.tan(60*rad),12/Math.tan(2.5*rad),.1,()=>12/Math.tan(s.fov*rad/2),x=>s.fov=2*Math.atan(12/x)/rad);
  root.insertAdjacentHTML('beforeend','<small>按 24 mm 传感器高度换算</small>');
 }
 field(s.ortho?'视野高度':'相机距离',.01,500,.01,()=>v.cameraDistance,x=>v.cameraDistance=clampDistance(x));
 section('取景框');
 for(const [name,key] of [['宽度','w'],['高度','h'],['水平偏移','x'],['垂直偏移','y']]){
  const factor='wx'.includes(key)?s.aspect:1,offset='xy'.includes(key);
  field(name+' %',offset?-100:5,offset?100:200,.1,()=>frameOf(s)[key]*100/factor,x=>{
   const crop={...frameOf(s),[key]:x*factor/100};
   if(validFrame(crop)){s.camera.crop=crop;showGate()}
  });
 }
 root.insertAdjacentHTML('beforeend','<button id="resetGate">恢复原画幅</button>');
 $('resetGate').onclick=()=>{snapshot();delete s.camera.crop;showGate();persist();update()};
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
 const imaging=tab==='imaging';
 $('panelPresets').hidden=imaging;
 $('meter').hidden=!imaging||!isGPU();
 for(const el of $('tabs').children){
  el.classList.toggle('active',el.id===tab);
  el.setAttribute('aria-pressed',String(el.id===tab));
 }
 const scroll=$('workControls');
 const top=scroll.dataset.tab===tab?scroll.scrollTop:0;
 scroll.dataset.tab=tab;
 buildPanel();
 sections($('inspector'),tab);
 scroll.scrollTop=top;
}
function buildPanel(){
 for(const el of document.querySelectorAll('[data-panel]'))el.hidden=el.dataset.panel!==tab;
 const global=tab==='global',o=global||tab==='imaging'?s.global:current(),platform=o.kind==='platform';
 for(const id of ['camera','object','global'])$(id).classList.toggle('active',tab===id);
 syncCamera=()=>{};syncLights=()=>{};
 const root=$('inspector');root.replaceChildren();
 $('tabs').querySelector('#imaging').title='WebGPU 画质与诊断';
 $('meshHint').hidden=isGPU()||tab==='camera'||tab==='imaging';
 if(tab==='camera')return cameraPanel(root);
 function add(html){root.insertAdjacentHTML('beforeend',html)}
 const title=t=>add('<h3>'+t+'</h3>');
 function prop(label,k,min,max,step,unit='',target=o){
  const value=target[k],type=typeof value==='boolean'?'checkbox':typeof value==='string'?'color':'range';
  if(type==='range'&&k!=='samples')step=Math.min(step,.001);
  const labelEl=document.createElement('div');labelEl.className='prop';
  labelEl.innerHTML='<span>'+label+unit+'</span><input type="'+type+'" aria-label="'+label+(type==='range'?'滑块':'')+'">';
  const f=labelEl.querySelector('input');
  let exact;
  if(type==='checkbox')f.checked=value;
  else{
   exact=document.createElement('input');exact.setAttribute('aria-label',label+(type==='color'?' HEX':''));
   if(type==='range'){
    Object.assign(f,{min,max,step});Object.assign(exact,{type:'number',min,max,step});
    labelEl.append(exact);
   }else{
    exact.className='hex';exact.maxLength=7;labelEl.insertBefore(exact,f);
   }
   f.value=exact.value=value;
   exact.onchange=()=>{
    const x=exact.value.trim();
    if((type==='color'&&!/^#?[0-9a-f]{6}$/i.test(x))||!x){exact.value=target[k];return}
    f.value=type==='color'?'#'+x.replace('#',''):x;
    f.oninput();started=false;
   };
   exact.onkeydown=e=>{
    if(e.key==='Escape'){exact.value=target[k];exact.blur()}
    if(e.key==='Enter')exact.blur();
   };
  }
  let started=false;
  f.oninput=()=>{
    if(!started){snapshot();started=true}
   target[k]=type==='checkbox'?f.checked:type==='color'?f.value:+f.value;
   if(exact)exact.value=target[k];
   if(type==='color'&&$('temperature')&&k!=='environment'&&k!=='bg')$('temperature').value='';
   if(k==='wire')inspect();
   if(k==='samples'||k==='res')qualityState();
   if(k==='color'||k==='metal'||k==='rough'||k==='coat'||k==='coatRough'||k==='spec')finishState();
   if(k==='visible')tree();
   if(k==='smooth')inspect();
   persist();
   update();
  };
  f.onchange=()=>{started=false};
  root.append(labelEl);
 }
 const tiers=[[12,.75],[32,1],[80,1.25]];
 function qualityState(){
  root.querySelectorAll('#qualityModes button').forEach((b,i)=>{
   const [samples,res]=tiers[i];
   b.title=samples+' 采样 · '+res+'× 预览';
   b.setAttribute('aria-pressed',String(o.samples===samples&&o.res===res));
  });
 }
 const {color,rough,spec,metal,coat}=satin.byKind['100'];
 const finishes=[
  ['缎金',color,rough,spec,metal,coat,.23],
  ['暖瓷','#e6dcd3',.32,.48,0,.078,.23],['石膏','#e7e6e3',.76,.28,0,0,.3],
  ['黄铜','#ebc270',.29,.5,.89,.12,.2],['铝合金','#c3ccda',.38,.52,.94,.05,.28]
 ].map(([name,color,rough,spec,metal,coat,coatRough])=>({name,params:{color,rough,spec,metal,coat,coatRough}}));
 function finishState(){
  root.querySelectorAll('#finishes button').forEach((b,i)=>{
   const {params}=finishes[i];
   b.style.setProperty('--swatch',params.color);
   b.setAttribute('aria-pressed',String(Object.keys(params).every(k=>params[k]===o[k])));
  });
 }
 if(tab==='imaging'){
  if(!isGPU()){
   add('<button id="goGPU">切换到 WebGPU</button>');
   $('goGPU').disabled=!gpu;
   $('goGPU').onclick=()=>document.querySelector('[data-mode=gpu]').click();
   return;
  }
  add('<label class="prop">视窗通道<select id="diagnostic">'+passes.map((p,i)=>'<option value="'+i+'">'+p+'</option>').join('')+'</select></label><small>诊断通道仅用于视窗，导出使用渲染图。</small>');
  $('diagnostic').value=diagnostic;
  $('diagnostic').onchange=()=>{diagnostic=+$('diagnostic').value;update()};
  title('WebGPU 色调');
  prop('高光压缩','highlight',0,1,.01);
  prop('对比度','contrast',.6,1.4,.01);
  prop('饱和度','saturation',0,2,.01);
  title('采样与阴影');
  add('<div class="views" id="qualityModes"><button>快速</button><button>均衡</button><button>精细</button></div>');
  root.querySelectorAll('#qualityModes button').forEach((b,i)=>b.onclick=()=>{
   snapshot();[o.samples,o.res]=tiers[i];inspect();persist();update();
  });
  qualityState();
  prop('环境遮蔽','ao',0,2,.01);
  prop('接触强度','contact',0,2,.01);prop('接触半径','radius',.04,1,.01);
  prop('采样数','samples',4,96,4);prop('预览倍率','res',.5,1.5,.05);
  add('<small>色调与采样仅用于 WebGPU。预览倍率不改变 PNG 尺寸。</small><button id="restore">恢复默认成像</button>');
  $('restore').onclick=()=>{
   snapshot();const {samples,res,ao}=defaults(s.id).global;
   Object.assign(o,gradeDefaults,{samples,res,ao});diagnostic=0;inspect();persist();update();
  };
  return;
 }
 if(global){
  title('三点布光');
  const names=['主光','补光','轮廓光'],controls=[];
  const fields=[['intensity','direction','elevation','softness','keyColor'],['fill','fillAz','fillEl','fillSize','fillColor'],['rim','rimAz','rimEl','rimSize','rimColor']];
  add('<div class="lampTabs">'+names.map((n,i)=>'<button class="'+(i===lamp?'active':'')+'">'+n+'</button>').join('')+'</div>');
  root.querySelectorAll('.lampTabs button').forEach((el,i)=>el.onclick=()=>{lamp=i;inspect();paintBall()});
  function fine(name,key,min,max,step,prefix=''){
   const row=document.createElement('div');row.className='lightRow';
   row.innerHTML='<span>'+name+'</span><input type="range" aria-label="'+prefix+name+'滑块"><input type="number" aria-label="'+prefix+name+'">';
   const [slider,input]=row.querySelectorAll('input');
   for(const el of [slider,input])Object.assign(el,{min,max,step});
   const refresh=()=>{slider.value=o[key];input.value=o[key];slider.setAttribute('aria-valuetext',String(o[key]))};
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
  prop('启用'+names[lamp],['keyOn','fillOn','rimOn'][lamp]);
  prop('光色',color);
  add('<div class="kelvin"><span>色温 K</span><button>3200</button><button>5600</button><button>6500</button><input type="number" min="2000" max="10000" step="50" placeholder="自定义" id="temperature" aria-label="色温 K"></div>');
  const temperature=$('temperature');
  function setTemp(t){
   if(!Number.isFinite(t))return;
   t=Math.max(2000,Math.min(10000,t));snapshot();o[color]=kelvin(t);
   inspect();$('temperature').value=t;persist();update();
  }
  root.querySelectorAll('.kelvin button').forEach(b=>b.onclick=()=>setTemp(+b.textContent));
  temperature.onchange=()=>setTemp(temperature.valueAsNumber);
  temperature.onkeydown=e=>{if(e.key==='Enter')temperature.blur()};
  for(let t=2000;t<=10000;t+=50)if(kelvin(t)===o[color]){temperature.value=t;break}
  const disk=o.studio&&lamp>0;
  fine(disk?'功率 ×100':'强度',power,0,3,.001,names[lamp]);
  fine('方位 °',az,-180,180,.001,names[lamp]);
  fine('仰角 °',el,.1,89.9,.001,names[lamp]);
  fine(disk?'直径 m':'光径 rad',size,.01,disk?8:1.5,.001,names[lamp]);
  title('环境与曝光');prop('环境色','environment');
  fine('环境光','ambient',0,3,.001);fine('曝光 EV','exposure',-3,3,.01);
  prop('开启投影','shadow');


  title('摄影棚反光板');
  fine('反射增益','reflection',0,8,.01);
  fine('旋转 °','panelAngle',-180,180,.1);
  fine('聚光指数','panelSpread',2,80,.1);
  add('<small>增益为 0 时关闭。指数越大，反射亮斑越集中。</small>');
  title('输出');prop('背景色','bg');
 }else{
  add('<h2>'+o.name+'</h2><small>'+(platform?'台面 · 12 个三角面':modelFor(s,o).faces.toLocaleString('en-US')+' 个三角面')+'</small>');
  title('表面材质');
  add('<div id="finishes">'+finishes.map(t=>'<button>'+t.name+'</button>').join('')+'</div>');
  root.querySelectorAll('#finishes button').forEach((b,i)=>b.onclick=()=>{
   snapshot();Object.assign(o,finishes[i].params);delete o.matId;inspect();persist();update();
  });
  finishState();
  prop('底色','color');prop('粗糙度','rough',.05,1,.01);prop('高光','spec',0,1,.01);
  prop('金属度','metal',0,1,.01);prop('清漆','coat',0,1,.001);prop('清漆粗糙度','coatRough',.03,1,.005);
  if(!platform)prop('平滑着色','smooth');
  if((s.global.studio||s.global.textbook)&&o.kind!=='platform'&&!o.smooth)prop('法线混合','normalBlend',0,1,.01);
  prop('投射阴影','cast');
  if(!platform&&o.smooth){
   title('平滑修正');
   prop('法线滤波','normalFilter',0,.5,.005);
   prop('阴影修正','shadowReach',0,.6,.005);
  }
  title('网格线');prop('显示网格','wire');if(o.wire){prop('线条颜色','ink');prop('线宽','width',.1,5,.05);prop('不透明度','opacity',0,1,.01)}
  title('变换');prop('缩放','scale',.25,2,.01);prop('旋转','yaw',-180,180,1,'°');
  ['横向 X','高度 Y','纵深 Z'].forEach((name,i)=>prop(name,i,-10,10,.005,'',o.position));
 }
 add('<button id="restore">恢复'+(global?'灯光与环境':'所选物体')+'默认值</button>');
 $('restore').onclick=()=>{snapshot();const d=defaults(s.id,s.tone);
  if(global){
   s.envId=d.envId;
   resetLighting(s,{...reflectorDefaults,...d.global});
  }else{
   s.objects[s.selected]=d.objects[s.selected];
  }
  fillDefaults(s);tree();inspect();persist();update()};
}
function install(){
 setupTools();
 $('undo').onclick=()=>travel(true);
 $('redo').onclick=()=>travel(false);
 $('imaging').onclick=()=>{tab='imaging';inspect();update()};
 $('editLamp').onclick=()=>{tab='global';inspect();$('workControls').scrollTop=0};
 $('useGpu').onclick=()=>document.querySelector('[data-mode=gpu]').click();
 $('useGpu').disabled=!gpu;
 $('beauty').onclick=()=>{diagnostic=0;inspect();update()};
 for(const id of ['isolate','showAll'])$(id).onclick=()=>{
  snapshot();s.objects.forEach((o,i)=>o.visible=id==='showAll'||i===s.selected);
  tree();persist();update();
 };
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
 $('engine').onchange=()=>{diagnostic=0;inspect();persist();update()};
 paintBall=lightBall($('lightBall'),()=>s.global,snapshot,()=>{
  if(tab!=='global'){tab='global';inspect()}
  persist();update();
 },()=>{
  snapshot();const d=defaults(s.id,s.tone).global;
  for(const k of [['direction','elevation'],['fillAz','fillEl'],['rimAz','rimEl']][lamp])s.global[k]=d[k];
  persist();update();
 },()=>lamp);
 $('fit').onclick=()=>{snapshot();const d=defaults(s.id);s.ortho=d.ortho;s.fov=d.fov;s.roll=d.roll;s.camera=d.camera;restoreCamera(d.camera);inspect();persist();update()};
 $('focus').onclick=()=>{
  const o=current();if(!o.position)return;
  snapshot();v.cameraPan=o.position.slice();if(o.kind!=='platform')v.cameraPan[1]+=o.height*o.scale/2;
  const aspect=v.canvas.clientWidth/v.canvas.clientHeight;
  v.cameraDistance=clampDistance((o.kind==='platform'?14*o.scale:2.6*o.scale*Math.max(1,1/aspect)/viewScale(s,aspect))/(s.ortho?1:frustum()));
  persist();update();
 };
 $('render').onclick=()=>{if(request){request.abort();request=null}else{gpu?.stop();display()}status('已取消导出')};
 installGate(()=>s,snapshot,persist,update);
 window.addEventListener('keydown',e=>{
  if(e.target.matches('select,input,textarea')||document.querySelector('dialog[open]'))return;
  const k=e.key.toLowerCase();
  if(e.ctrlKey||e.metaKey){
   if(k==='z'||k==='y'){e.preventDefault();travel(k==='z'&&!e.shiftKey)}
   return;
  }
  if(k==='f')$('focus').click();
  if(k==='g'&&!e.repeat)$('guides').click();
  if((k===' '&&!e.repeat&&(!e.target.closest('button')||e.target.matches('#expand')))||(k==='escape'&&document.querySelector('main.immersive'))){
   e.preventDefault();$('expand').click();
  }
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
  if(el.value==='gpu')el.value=el.id==='engine'?'mesh':'gl';
  const trace=el.querySelector('[value=path]');
  if(trace){trace.disabled=true;if(el.value==='path')el.value='gl'}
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
 available=id=>projects[id].objects.every(o=>indexed[modelFor(projects[id],o).path]);
 if(!available(active)){
  notify('图 '+formats[active]+' 模型加载失败');
  active=projects.findIndex(p=>available(p.id));
  if(active<0)throw Error('无可用项目');
 }
 nativeDraw=meshRenderer(v,indexed);
 try{gpu=await createStudio(v,data,$('gpuCanvas'),fallback)}catch(e){fallback(e)}
 const thumbView=Object.create(v),canvas=document.createElement('canvas');
 const mini=gpu?await createStudio(thumbView,data,canvas,console.error).catch(()=>null):null;
 // Serialize thumbnail and offline jobs on a second canvas. Viewport interactions
 // can stop their own accumulation without invalidating a pending export.
 let jobs=Promise.resolve();
 function enqueue(job){
  const result=jobs.then(job);
  jobs=result.catch(()=>{});
  return result;
 }
 function setJobCamera(c){
  Object.assign(thumbView,{orbitYaw:c.yaw,orbitPitch:c.pitch,cameraDistance:c.distance,cameraPan:[...c.pan]});
  thumbView.updateViewQuatFromOrbit();
 }
 const pathTrace=mini&&createTracer(mini.device,data,thumbView);
 exportWebGPU=async output=>{
  if(!mini){status('离线设备不可用，请刷新或选择 WebGL 快照');return}
  const scene=structuredClone(s),ctl=request=new AbortController();
  const name=(output.path?'路径追踪':'WebGPU')+' · '+mini.vendor.toUpperCase();
  const started=performance.now();
  status(name+' · 正在准备 PNG',true);
  try{
   const ok=await enqueue(async()=>{
    if(ctl.signal.aborted)return false;
    setJobCamera(scene.camera);
    output.signal=ctl.signal;
    if(output.path){
     output.progress=text=>{if(!ctl.signal.aborted)$('status').textContent=name+' · '+text};
     return pathTrace(scene,output,img=>download(img,output,scene));
    }
    output.progress=i=>{if(!ctl.signal.aborted)$('status').textContent='WebGPU · '+mini.vendor.toUpperCase()+' · '+i+' / '+output.limit+' 采样'};
    return mini.save(scene,output,img=>download(img,output,scene));
   });
   if(!ctl.signal.aborted)status(ok?name+' · 已导出 '+output.w+' × '+output.h+' · '+((performance.now()-started)/1000).toFixed(1)+' s':'导出未完成');
  }catch(error){if(!ctl.signal.aborted)status('导出失败 · '+error.message)}
  finally{if(request===ctl)request=null}
 };
 async function preview(scene){
  return enqueue(()=>thumbnail(scene));
 }
 async function thumbnail(scene){
  const c=scene.camera,{w,h}=outputSize(frameOf(scene),1100);
  setJobCamera(c);
  let result;
  if(mini)await mini.save(scene,{w,h,limit:12},img=>result=img.toDataURL());
  else{
   const prev=s.camera;restoreCamera(c);draw(scene,null,{w,h});
   result=v.canvas.toDataURL();restoreCamera(prev);display();
  }
  return result;
 }
 if(!mini)for(const mode of ['gpu','path'])$('exportEngine').querySelector('[value='+mode+']').disabled=true;
 ready=true;install();
 installExport({get:()=>s,v,mini,pathTrace,enqueue,setJobCamera,draw,display,snapshot,persist,update,submit(mode,out){
  if(mode==='cycles')exportCycles(out);
  else if(mode==='gpu'||mode==='path')exportWebGPU(out);
  else{download(v.canvas,out);status('WebGL 2 · 已导出')}
 }});
 profileUI(book,()=>s,snapshot,()=>project(s.id),saveLibrary,browserOnly,ids=>{
  const activeId=s.id;
  for(const id of ids){
   snapshot(projects[id]);
   projects[id]=defaults(id);
   fillDefaults(projects[id]);
  }
  $('engine').value=gpu?'gpu':'mesh';
  diagnostic=0;
  project(activeId);
 });
 $('manageProfiles').disabled=false;
 syncBook=bookUI({book,get:()=>s,save:saveBook,saveLibrary,open:project,refresh:()=>{restoreCamera(s.camera);tree();inspect();persist();update()},backup:snapshot,preview,available});

 window.addEventListener('hashchange',()=>{
  const id=linkedProject();
  if(id>=0&&id!==active)project(id);
 });
 project(active);
 if(sessionFigure===active){
  $('save').click();
  $('exportEngine').value='cycles';
  $('exportEngine').dispatchEvent(new Event('change',{bubbles:true}));
 }
}
init().catch(e=>{console.error(e);$('status').textContent=e.message});
