import {newBook} from './book.js';
import {libraryDefaults} from './projects.js';

const legacyKey='dgp-figs:workspace:v1';
const libraryKey='dgp-figs:library:v2';
const builtIns=new Map(libraryDefaults.map(item=>[item.id,item]));
export const publishedTemplate=id=>builtIns.has(id);

function personal(entries){
 return entries.filter(t=>t&&typeof t.id==='string'&&!publishedTemplate(t.id)&&
  (t.scope==='package'?t.profile?.name:t.name));
}

function readLibrary(store){
 const raw=store.getItem(libraryKey);
 if(raw!==null)return personal(JSON.parse(raw));
 // Old Pages saved whole workspaces. Recover only explicitly named library
 // entries. Preserve edits to a built-in as a separate, inactive template.
 let previous;
 try{previous=JSON.parse(store.getItem(legacyKey)||'{}')?.library}
 catch{return []}
 if(!Array.isArray(previous))return [];
 return personal(previous.map(t=>{
  const base=builtIns.get(t?.id);
  if(!base||JSON.stringify(base)===JSON.stringify(t))return t;
  return {...t,id:'legacy-'+t.id,name:t.name+'（旧版）'};
 }));
}

// One fresh set of published scenes per document. No active project, camera,
// renderer, imported file or unsubmitted edit belongs in browser storage.
export function openPages(notify,store){
 const book=newBook();
 let previous=[];
 try{
  store??=window.localStorage;
  previous=readLibrary(store);
  book.library.push(...structuredClone(previous));
 }catch{notify('无法读取本机方案库，已加载网页发布版。')}
 function saveLibrary(){
  try{
   const next=personal(book.library);
   const before=new Map(previous.map(t=>[t.id,JSON.stringify(t)]));
   const latest=new Map(readLibrary(store).map(t=>[t.id,t]));
   // A different tab may have saved a new preset since this page opened.
   const remaining=new Set();
   for(const t of next){
    remaining.add(t.id);
    if(before.get(t.id)!==JSON.stringify(t))latest.set(t.id,t);
   }
   for(const id of before.keys())if(!remaining.has(id))latest.delete(id);
   store.setItem(libraryKey,JSON.stringify([...latest.values()]));
   previous=structuredClone(next);
   notify();
   return true;
  }catch{
   notify('未能保存到此浏览器。请导出 JSON 以保留方案。');
   return false;
  }
 }
 return {book,saveLibrary};
}
