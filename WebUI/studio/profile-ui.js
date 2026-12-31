import {makeProfile,applyProfile,validateProfile,labels} from './profiles.js';
import {chapters,formats} from './projects.js';

export function profileUI(book,get,backup,refresh,save,browserOnly,restore){
 const $=id=>document.getElementById(id);
 const dialog=$('profiles'),list=$('savedProfiles'),scope=$('profileType'),name=$('profileName');
 const note=text=>$('profileStatus').textContent=text;
 const entries=()=>book.library.filter(t=>t.scope==='package');
 const stored=()=>entries().find(t=>t.id===list.value)?.profile;
 for(const [key,label] of Object.entries(labels))scope.add(new Option(label,key));
 scope.add(new Option('本章项目备份','section'));
 $('profileLocation').textContent=browserOnly?'每次打开均使用发布版。临时调整在刷新后清除，点击「另存方案」可在此浏览器保留。':'方案保存在本机工作区。可导出 JSON 与网页版互通。';
 let loaded=null;
 function current(){
  if(loaded||stored())return loaded||stored();
  if(scope.value==='section'){
   const c=chapter(),items=c.items.map(p=>book.projects[formats.indexOf(p.figure)]);
   return makeProfile('chapter',name.value.trim()||c.title+'项目备份',get(),items);
  }
  return makeProfile(scope.value,name.value.trim()||'图 '+formats[get().id]+' '+labels[scope.value],get(),book.projects);
 }
 function sync(){
  $('jsonEdit').open=false;
  $('profileText').value='';
  const p=loaded||stored(),kind=p?.scope||scope.value;
  name.value=p?.name||'';
  const bundle=kind==='chapter'||kind==='section';
  scope.disabled=!!p;scope.value=p&&bundle&&p.data.length<formats.length?'section':kind;
  $('profileCamera').hidden=kind!=='scene';
  $('profileApply').disabled=bundle||(!p&&kind!=='surface');
  $('profileApply').textContent=kind==='surface'?'应用到选中物体':'应用到当前图';
  $('profileAll').textContent=bundle?'恢复备份中的项目':kind==='surface'?'应用到所有模型':'应用到全部项目';
  $('profileAll').disabled=bundle&&!p;
  $('profileDelete').hidden=!stored();
  $('profileInfo').textContent=bundle?(p?'只恢复图 '+p.data.map(x=>x.figure).join('、'):'按图号备份机位、灯光、材质、成像、位置和可见性。'):kind==='scene'?'批量应用优先匹配同类网格，跨章复用主体材质，保留各图布局。仅还原到原图时恢复物体位置和可见性。':kind==='surface'?'批量应用保留展示台。包含网格线、平滑着色和阴影设置。':'仅更改所选类别的参数。';
  note(p?(loaded?'已读取文件，尚未应用。':'已选择保存的方案。'):'');
 }
 function rebuild(id=''){
  loaded=null;
  list.replaceChildren(new Option('当前设置',''));
  for(const t of entries())list.add(new Option(t.profile.name+' · '+(t.profile.scope==='chapter'&&t.profile.data.length<formats.length?'部分项目备份':labels[t.profile.scope]),t.id));
  list.value=id;sync();
 }
 const chapter=()=>chapters.find(c=>c.items.some(p=>p.figure===formats[get().id]));
 $('restoreEdition').onclick=()=>{
  const {title,items}=chapter();
  if(!confirm('恢复'+title+'的 '+items.length+' 张图到网页发布版？将重置材质、灯光、机位、布局和导出参数，保留方案库与其他章节。各图可分别撤销。'))return;
  restore(items.map(item=>formats.indexOf(item.figure)));
  dialog.close();
 };
 $('manageProfiles').onclick=()=>{
  $('restoreEdition').textContent='恢复'+chapter().title+'发布版';
  scope.value='scene';$('withCamera').checked=true;rebuild();dialog.showModal();
 };
 list.onchange=()=>{loaded=null;list.querySelector('[value=import]')?.remove();sync()};
 scope.onchange=sync;
 function handle(fn){
  return async()=>{try{await fn()}catch(error){note(error.message)}};
 }
 $('importProfile').onclick=()=>$('profileFile').click();
 async function parse(raw){
  if(raw.length>512*1024)throw Error('文件超过 512 KB');
  let p;
  try{p=JSON.parse(raw.replace(/^\uFEFF/,''))}catch{throw Error('无法解析 JSON，请检查格式。')}
  loaded=validateProfile(p);list.value='';sync();
  list.querySelector('[value=import]')?.remove();
  list.add(new Option('导入 · '+loaded.name,'import'),1);list.value='import';
 }
 $('profileFile').onchange=handle(async()=>{
  const file=$('profileFile').files[0];$('profileFile').value='';
  if(!file)return;
  if(file.size>512*1024)throw Error('文件超过 512 KB');
  await parse(await file.text());
 });
 $('readProfile').onclick=handle(async()=>{await parse($('profileText').value);$('jsonEdit').open=false});
 // Populate before the details panel opens, so a fast chapter switch never
 // exposes the previous figure's JSON while waiting for an async toggle.
 $('jsonEdit').querySelector('summary').onclick=()=>{
  if($('jsonEdit').open)return;
  try{$('profileText').value=JSON.stringify(current(),null,2)}
  catch(error){note(error.message)}
 };
 $('storeProfile').onclick=handle(()=>{
  const p=structuredClone(current());
  if(name.value.trim())p.name=name.value.trim();
  if(entries().some(e=>e.profile.name===p.name))throw Error('名称已使用，请换一个名称再另存。');
  const id=crypto.randomUUID();
  if(JSON.stringify(book).length+JSON.stringify(p).length>900000)throw Error('方案库已满，请先导出并移除旧方案。');
  book.library.push({id,scope:'package',profile:p});
  if(save()===false){book.library.pop();note('保存失败，请导出 JSON。');return}
  rebuild(id);note('已加入方案库。');
 });
 $('profileDelete').onclick=()=>{
  const index=book.library.findIndex(t=>t.id===list.value&&t.scope==='package');
  if(index<0||!confirm('从方案库移除「'+stored().name+'」？已应用的参数保持不变。'))return;
  const [removed]=book.library.splice(index,1);
  if(save()===false){book.library.splice(index,0,removed);note('移除失败。');return}
  rebuild();
 };
 $('exportProfile').onclick=handle(()=>{
  const p=structuredClone(current());p.name=name.value.trim()||p.name;
  const link=document.createElement('a');
  link.download=p.name.replace(/[^\p{L}\p{N} ._-]/gu,'_')+'.dgp.json';
  link.href=URL.createObjectURL(new Blob([JSON.stringify(p,null,2)],{type:'application/json'}));
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
 });
 function apply(all){
  const p=current(),changes=applyProfile(p,book.projects,get().id,all,$('withCamera').checked);
  if(all&&!confirm('将「'+p.name+'」应用到 '+changes.length+' 个项目？各图可分别撤销。'))return;
  for(const scene of changes){
   const original=book.projects[scene.id];backup(original);
   for(const key of Object.keys(original))delete original[key];
   Object.assign(original,scene);
  }
  refresh();dialog.close();
 }
 $('profileApply').onclick=handle(()=>apply(false));
 $('profileAll').onclick=handle(()=>apply(true));
}
