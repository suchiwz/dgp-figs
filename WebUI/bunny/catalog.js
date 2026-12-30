import {names,formats,keys,faces} from './projects.js';
import {capture,applyTemplate,updateTemplate,picture} from './book.js';
import {switchTone} from './tones.js';
const $=id=>document.getElementById(id);
const icons={save:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',review:'M9 12l2 2 5-5M5 4h14v16H5z',library:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'};
export function bookUI({book,get,save,open,refresh,backup,preview}){
 const {projects,library}=book;
 for(const [id,d] of Object.entries(icons))$(id).insertAdjacentHTML('afterbegin','<svg viewBox="0 0 24 24"><path d="'+d+'"/></svg>');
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
 for(const s of projects){
  const i=s.id;
  const card=document.createElement('button');card.className='card';
  card.innerHTML='<div class="thumb"><img alt=""></div><div class="caption"><span>图 '+formats[i]+'</span><i></i></div><strong>'+names[i]+'</strong>';
  card.onclick=()=>open(i);cards.push(card);$('figures').append(card);
  const proof=document.createElement('section');
  proof.innerHTML='<img alt="'+names[i]+'"><div><b>图 '+formats[i]+'　'+names[i]+'</b><button>编辑</button><button></button></div>';
  proof.querySelector('button').onclick=()=>{$('proof').close();open(i)};
  proof.querySelector('button:last-child').onclick=()=>pass(projects[i]);
  proofs.push(proof);$('proofs').append(proof);
 }
 function pass(p){p.approved=!p.approved;sync();save()}
 $('pass').onclick=()=>pass(get());
 $('review').onclick=()=>{$('proof').showModal();renderQueue()};
 document.querySelectorAll('[data-close]').forEach(btn=>btn.onclick=()=>btn.closest('dialog').close());
 $('library').onclick=()=>{templates();$('presets').showModal()};
 function apply(t,all){
  for(const p of all?projects:[get()]){backup(p);applyTemplate(p,t,all)}
  $('presets').close();refresh();
 }
 function templates(){
  $('templates').replaceChildren();
  for(const id of ['preset','materialPreset'])$(id).replaceChildren(new Option('自定义',''));
  for(const t of library){
   if(t.light)$('preset').add(new Option(t.name,t.id));
   if(t.material||t.byKind)$('materialPreset').add(new Option(t.name,t.id));
   const row=document.createElement('div');
   const title=document.createElement('b');title.textContent=t.name;
   const sub=document.createElement('small');sub.textContent={light:'环境与灯光',surface:'材质',both:'环境与材质'}[t.scope];
   row.append(title,sub);
   const btn=(label,fn)=>{const b=document.createElement('button');b.textContent=label;b.onclick=fn;row.append(b)};
   btn(t.scope==='surface'?'选中物体':'当前图',()=>apply(t,false));
   btn(t.scope==='surface'?'所有兔子':'全部项目',()=>apply(t,true));
   btn('更新模板',()=>{
    const next=capture(get(),t.scope,t.name,t.id);
    for(const p of projects){backup(p);updateTemplate(p,t,next)}
    Object.assign(t,next);refresh();$('hint').textContent='已同步关联项目，保留单独调过的参数。';
   });
   $('templates').append(row);
  }
 }
 $('createPreset').onclick=()=>{
  const name=$('presetName').value.trim();
  if(!name||library.some(t=>t.name===name)){$('hint').textContent='请输入未使用的名称';return}
  const t=capture(get(),$('scope').value,name);
  library.push(t);templates();sync();$('presetName').value='';$('hint').textContent='模板已保存，可应用到当前图或全部项目。';save();
 };
 for(const id of ['preset','materialPreset'])$(id).onchange=()=>{
  const t=library.find(t=>t.id===$(id).value),s=get();
  backup(s);
  if(!t){
   if(id==='preset')delete s.envId;else delete s.objects[s.selected].matId;
   refresh();return;
  }
  if(id==='preset')apply({id:t.id,light:t.light},false);
  else{
   const material=t.material||t.byKind?.[s.objects[s.selected].kind];
   if(material)apply({id:t.id,material},false);else sync();
  }
 };
 $('tone').onchange=()=>{const s=get();backup(s);switchTone(s,$('tone').value);refresh()};
 templates();
 function sync(){
  const s=get();
  for(const p of projects){
   const i=p.id,stamp=picture(p);
   if(stamps[i]!==stamp){
    if(stamps[i])p.approved=false;
    stamps[i]=stamp;queue.add(i);
    proofs[i].querySelector('img').removeAttribute('src');
    clearTimeout(timer);timer=setTimeout(renderQueue,380);
   }
   cards[i].classList.toggle('chosen',s===p);
   cards[i].querySelector('i').textContent=p.approved?'已通过':'待验收';
   cards[i].classList.toggle('done',!!p.approved);
   proofs[i].querySelector('button:last-child').textContent=p.approved?'撤回通过':'标记通过';
  }
  const passed=projects.filter(p=>p.approved).length;
  $('count').textContent=passed+' / '+projects.length;document.querySelector('progress').value=passed;
  $('pass').textContent=s.approved?'✓ 已通过':'标记通过';$('pass').classList.toggle('done',!!s.approved);
  const o=s.objects[s.selected];
  const custom=s.tone&&s.tone!=='original';
  $('preset').value=custom?'':s.envId||'';
  $('materialPreset').value=custom?'':o.matId||'';
  for(const option of $('materialPreset').options){
   const t=library.find(t=>t.id===option.value);
   option.disabled=!!t?.byKind&&!t.byKind[o.kind];
  }
  $('stats').textContent=s.objects.filter(o=>o.visible).reduce((n,o)=>n+(faces[keys.indexOf(o.kind)]||12),0).toLocaleString('en-US')+' 个可见三角面';
  $('tone').value=s.tone||'original';
  document.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('active',b.dataset.mode===$('engine').value));
  $('meshTools').hidden=$('engine').value!=='mesh';
 }
 return sync;
}
