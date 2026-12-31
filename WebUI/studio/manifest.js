import numbers from '../chapters/index.json' with {type:'json'};

// Disambiguate equally named meshes by their owning folder. Model paths are
// resolved from checked-in manifests only, never from a saved scene or upload.
export function resolveModels(chapter,project){
 const root='chapters/'+chapter.chapter;
 const models=Object.create(null);
 for(const {kind} of project.objects){
  if(Object.hasOwn(models,kind))throw Error('重复的模型标识 '+kind);
  if(kind==='platform'){models[kind]={path:'platform',faces:12};continue}
  const local=project.models?.[kind],spec=local??chapter.models?.[kind];
  if(!/^[\w.-]+\.json$/.test(spec?.file)||!Number.isSafeInteger(spec.faces)||spec.faces<=0)
   throw Error('模型定义无效 '+project.figure+' / '+kind);
  const dir=local?root+'/figures/'+project.figure:root;
  models[kind]={path:dir+'/models/'+spec.file,faces:spec.faces};
 }
 return models;
}

async function read(path){
 return (await import('../chapters/'+path+'.json',{with:{type:'json'}})).default;
}
// Editors may work on the remaining figures while a file is being repaired.
// The publishing script treats any of these diagnostics as a build failure.
export const manifestErrors=[];
async function collect(ids,load){
 const results=await Promise.allSettled(ids.map(load));
 const good=[];
 for(const [i,r] of results.entries()){
  if(r.status==='fulfilled')good.push(r.value);
  else manifestErrors.push(ids[i]+' 配置读取失败 · '+r.reason.message);
 }
 return good;
}
async function loadChapter(number){
 if(!Number.isInteger(number))throw Error('章节编号无效');
 const chapter=await read(number+'/chapter');
 if(chapter.chapter!==number)throw Error('章节编号不匹配 '+number);
 const items=await collect(chapter.figures,async figure=>{
  if(!/^\d+\.\d+$/.test(figure)||!figure.startsWith(number+'.'))throw Error('图号无效 '+figure);
  const project=await read(number+'/figures/'+figure+'/project');
  if(project.figure!==figure||!project.objects?.length||project.objects.length>5)
   throw Error('项目定义无效 '+figure);
  return {...project,edition:project.edition??chapter.edition,assets:resolveModels(chapter,project),
   render:{...chapter.render,...project.render,
    global:{...chapter.render?.global,...project.render?.global},
    materials:{...chapter.render?.materials,...project.render?.materials}}};
 });
 return {...chapter,items};
}
const loaded=await collect(numbers,loadChapter);
// Keep the original numeric slots for v1 migration. UI order comes only
// from the chapter manifests and new saves are addressed by figure number.
export const legacyOrder=['10.1','10.7','10.8','9.1','9.2','9.3','9.4','9.5'];
const rank=new Map(legacyOrder.map((f,i)=>[f,i]));
export const figures=loaded.flatMap(c=>c.items).sort((a,b)=>
 (rank.get(a.figure)??Infinity)-(rank.get(b.figure)??Infinity));
export const chapters=loaded.toSorted((a,b)=>a.chapter-b.chapter);
export const formats=figures.map(p=>p.figure);
if(!formats.length||new Set(formats).size!==formats.length)throw Error('项目图号为空或重复');
export const modelFor=(scene,o)=>figures[scene.id].assets[o.kind];
export const modelPaths=[...new Set(figures.flatMap(p=>Object.values(p.assets).map(a=>a.path)))].filter(p=>p!=='platform');
