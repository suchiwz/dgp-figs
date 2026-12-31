import {publishedTemplate} from './pages.js';
import {chapters,defaults,names,formats,modelFor} from './projects.js';
import {materialFor,capture,applyTemplate,updateTemplate,picture} from './book.js';
import {switchTone} from './tones.js';
const $=id=>document.getElementById(id);
const icons={save:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',review:'M9 12l2 2 5-5M5 4h14v16H5z',library:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'};
export function bookUI({book,get,save,saveLibrary,open,refresh,backup,preview,available}){
 const {projects,library}=book;
 document.querySelector('progress').max=projects.length;
 for(const [id,d] of Object.entries(icons))$(id).insertAdjacentHTML('afterbegin','<svg viewBox="0 0 24 24"><path d="'+d+'"/></svg>');
 for(const button of document.querySelectorAll('.fold')){
  const id=button.getAttribute('aria-controls'),key='dgp-collapsed-'+id;
  const name=id==='left'?'模型栏':'项目栏';
  button.innerHTML='<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>';
  function set(folded){
   document.querySelector('main').classList.toggle(id+'-closed',folded);
   button.setAttribute('aria-expanded',String(!folded));
   button.title=(folded?'展开':'折叠')+name;
   button.setAttribute('aria-label',button.title);
  }
  set(localStorage.getItem(key)==='1');
  button.onclick=()=>{
   const folded=button.getAttribute('aria-expanded')==='true';
   set(folded);localStorage.setItem(key,folded?'1':'0');
  };
 }
 const cameras=projects.map(p=>capture(defaults(p.id),'camera','图 '+formats[p.id]+' 原始机位','view-'+formats[p.id]));
 const cards=[],proofs=[],stamps=[];
 let timer,rendering=false;
 const queue=new Set();
 async function renderQueue(){
  if(rendering)return;
  rendering=true;
  try{
   while(queue.size){
    const id=queue.values().next().value;
    queue.delete(id);
    const stamp=stamps[id];
    const url=await preview(structuredClone(projects[id]));
    if(url&&stamp===stamps[id])for(const card of [cards[id],proofs[id]])card.querySelector('img').src=url;
   }
  }catch(e){console.error(e)}finally{rendering=false}
 }
 const groups=[];
 for(const chapter of chapters){
  const group=document.createElement('details');
  group.className='chapterGroup';
  const summary=document.createElement('summary');
  summary.innerHTML=chapter.title+'<small>'+chapter.items.length+' 图</small>';
  group.append(summary);$('figures').append(group);
  for(const item of chapter.items){
   const i=formats.indexOf(item.figure);
   groups[i]=group;
   const card=document.createElement('button');card.className='card';
   card.innerHTML='<div class="thumb"><img alt=""></div><div class="caption"><span>图 '+formats[i]+'</span><i></i></div><strong>'+names[i]+'</strong>';
   if(!available(i)){
    card.disabled=true;card.title='模型加载失败，请刷新重试';
    card.querySelector('.thumb').textContent='模型加载失败';
   }
   card.onclick=()=>open(i);cards[i]=card;group.append(card);
   const proof=document.createElement('section');
   proof.innerHTML='<img alt="'+names[i]+'"><div><b>图 '+formats[i]+'　'+names[i]+'</b><button>编辑</button><button></button></div>';
   if(!available(i))for(const b of proof.querySelectorAll('button'))b.disabled=true;
   proof.querySelector('button').onclick=()=>{$('proof').close();open(i)};
   proof.querySelector('button:last-child').onclick=()=>pass(projects[i]);
   proofs[i]=proof;$('proofs').append(proof);
  }
 }
 function pass(p){p.approved=!p.approved;sync();save()}
 $('pass').onclick=()=>pass(get());
 $('review').onclick=()=>{$('proof').showModal();renderQueue()};
 document.querySelectorAll('[data-close]').forEach(btn=>btn.onclick=()=>btn.closest('dialog').close());
 let scope='surface';
 $('library').onclick=()=>{
  scope=$('camera').classList.contains('active')?'camera':$('global').classList.contains('active')?'light':'surface';
  $('libraryTitle').textContent={surface:'材质',camera:'相机',light:'环境与灯光'}[scope]+'预设库';
  for(const opt of $('scope').options)opt.hidden=opt.value!==scope&&!(scope!=='camera'&&opt.value==='both');
  $('scope').value=scope;$('scope').parentElement.hidden=scope==='camera';
  $('hint').textContent='';templates();sync();$('presets').showModal();
 };
 $('scope').onchange=()=>{templates();sync()};
 function apply(t,all){
  if(all&&!confirm('将模板应用到全部 '+projects.length+' 个项目？各图可分别撤销。'))return;
  for(const p of all?projects:[get()]){backup(p);applyTemplate(p,t,all)}
  $('presets').close();refresh();
 }
 function templates(){
  $('templates').replaceChildren();
  for(const id of ['preset','materialPreset','cameraPreset'])$(id).replaceChildren(new Option('自定义',''));
  for(const t of [...cameras,...library]){
   if(t.view)$('cameraPreset').add(new Option(t.name,t.id));
   if(t.light)$('preset').add(new Option(t.name,t.id));
   if(t.material||t.byKind)$('materialPreset').add(new Option(t.name,t.id));
   const type=$('scope').value||scope;
   if(t.scope!==type&&!(t.scope==='both'&&['surface','light'].includes(type)))continue;
   const scoped=t.scope!=='both'||type==='both'?t:type==='light'?{id:t.id,light:t.light}:{id:t.id,byKind:t.byKind};
   const row=document.createElement('div');
   const title=document.createElement('b');title.textContent=t.name;
   const sub=document.createElement('small');sub.textContent={camera:'相机',light:'环境与灯光',surface:'材质',both:'环境与材质'}[type];
   row.append(title,sub);
   const btn=(label,fn)=>{const b=document.createElement('button');b.textContent=label;b.onclick=fn;row.append(b)};
   btn(t.scope==='surface'?'选中物体':'当前图',()=>apply(scoped,false));
   btn(t.scope==='surface'?'所有模型':'全部项目',()=>apply(scoped,true));
   if(!cameras.includes(t)&&!publishedTemplate(t.id))btn('更新模板',()=>{
    const next=capture(get(),t.scope,t.name,t.id);
    if(t.scope==='both'&&type==='surface')next.light=t.light;
    if(t.scope==='both'&&type==='light')next.byKind=t.byKind;
    const index=library.indexOf(t);
    library[index]=next;
    if(saveLibrary()===false){library[index]=t;$('hint').textContent='模板更新失败，请导出 JSON。';return}
    backup(get());updateTemplate(get(),t,next);
    templates();refresh();$('hint').textContent='已更新模板和当前图，其他项目保持不变。';
   });
   $('templates').append(row);
  }
 }
 $('createPreset').onclick=()=>{
  const name=$('presetName').value.trim();
  if(!name||[...library,...cameras].some(t=>t.name===name)){$('hint').textContent='请输入未使用的名称';return}
  const t=capture(get(),$('scope').value,name);
  library.push(t);
  if(saveLibrary()===false){library.pop();$('hint').textContent='模板保存失败，请导出 JSON。';return}
  templates();sync();$('presetName').value='';$('hint').textContent='模板已保存，可应用到当前图或全部项目。';
 };
 for(const id of ['preset','materialPreset','cameraPreset'])$(id).onchange=()=>{
  const t=[...cameras,...library].find(t=>t.id===$(id).value),s=get();
  backup(s);
  if(!t){
   if(id==='cameraPreset')delete s.cameraId;else if(id==='preset')delete s.envId;else delete s.objects[s.selected].matId;
   refresh();return;
  }
  if(t.view)apply(t,false);
  else if(id==='preset')apply({id:t.id,light:t.light},false);
  else{
   const material=t.material||materialFor(t,s.objects[s.selected].kind);
   if(material)apply({id:t.id,material},false);else sync();
  }
 };
 $('tone').onchange=()=>{const s=get();backup(s);switchTone(s,$('tone').value);refresh()};
 templates();
 let shown;
 function sync(){
  const s=get();
  if(shown!==s.id){
   groups[s.id].open=true;
   shown=s.id;
   requestAnimationFrame(()=>cards[s.id].scrollIntoView({block:'nearest'}));
  }
  for(const p of projects){
   const i=p.id,stamp=picture(p);
   if(stamps[i]!==stamp){
    if(stamps[i])p.approved=false;
    stamps[i]=stamp;if(available(i))queue.add(i);
    proofs[i].querySelector('img').removeAttribute('src');
    clearTimeout(timer);timer=setTimeout(renderQueue,380);
   }
   cards[i].classList.toggle('chosen',s===p);cards[i].setAttribute('aria-current',String(s===p));
   cards[i].querySelector('i').textContent=p.approved?'已通过':'待验收';
   cards[i].classList.toggle('done',!!p.approved);
   proofs[i].querySelector('button:last-child').textContent=p.approved?'撤回通过':'标记通过';
  }
  const passed=projects.filter(p=>p.approved).length;
  $('count').textContent=passed+' / '+projects.length;document.querySelector('progress').value=passed;
  $('pass').textContent=s.approved?'✓ 已通过':'标记通过';$('pass').classList.toggle('done',!!s.approved);
  const o=s.objects[s.selected];

  const views=[...cameras,...library.filter(t=>t.view)];
  const values=({camera:c,ortho,fov,roll})=>[ortho,fov,roll,c.yaw,c.pitch,c.distance,...c.pan,JSON.stringify(c.crop??null)];
  const current=values(s);
  const same=t=>values(t.view).every((v,i)=>v===current[i]);
  $('cameraPreset').value=(views.find(t=>t.id===s.cameraId&&same(t))||cameras.find(same))?.id||'';
  $('preset').value=s.envId||'';
  $('materialPreset').value=o.matId||'';
  for(const option of $('materialPreset').options){
   const t=library.find(t=>t.id===option.value);
   option.disabled=!!t?.byKind&&!materialFor(t,o.kind);
  }
  $('stats').textContent=s.objects.filter(o=>o.visible).reduce((n,o)=>n+(modelFor(s,o).faces),0).toLocaleString('en-US')+' 个可见三角面';
  $('tone').value=s.tone||'original';
  document.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('active',b.dataset.mode===$('engine').value));
  $('lightWidget').hidden=$('engine').value==='mesh';
  $('meshTools').hidden=$('engine').value!=='mesh';
 }
 return sync;
}
