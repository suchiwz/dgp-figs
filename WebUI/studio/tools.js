const $=id=>document.getElementById(id);
const icons={
 undo:['撤销 (Ctrl Z)','M9 5 3 11l6 6M3 11h11q6 0 6 6v2'],
 redo:['重做 (Ctrl Shift Z)','M15 5l6 6-6 6m6-6H10q-6 0-6 6v2'],
 showFrame:['显示取景框','M3 6h18v12H3ZM8 3v6M16 15v6'],
 guides:['三分线 (G)','M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18'],
 expand:['专注视窗 (空格)','M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6'],
 collapse:['退出专注 (Esc)','M9 3v6H3m12-6v6h6m0 6h-6v6M3 15h6v6'],
 dark:['切换到暗色','M21 13a9 9 0 1 1-10-10 8 8 0 0 0 10 10Z'],
 light:['切换到亮色','M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2'],
 resetLight:['重置主光方向','M4 4v6h6M4 10a8 8 0 1 1 2 8']
};
function tool(id,key=id){
 const [name,path]=icons[key],el=$(id);
 el.title=name;el.setAttribute('aria-label',name);
 el.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>';
}
export function setupTools(){
 for(const key of ['undo','redo','showFrame','guides','expand','resetLight'])tool(key);
 const root=document.documentElement;
 const next=()=>root.dataset.theme==='dark'?'light':'dark';
 tool('theme',next());
 $('theme').onclick=()=>{
  root.dataset.theme=next();localStorage.setItem('studio-theme',root.dataset.theme);
  tool('theme',next());paintHistogram();
 };
 $('expand').onclick=()=>{
  const on=document.querySelector('main').classList.toggle('immersive');
  tool('expand',on?'collapse':'expand');
  $('expand').focus({preventScroll:true});
 };
 $('guides').onclick=()=>{
  const grid=$('grid');grid.hidden=!grid.hidden;
  $('guides').setAttribute('aria-pressed',String(!grid.hidden));
 };
}
export function sections(root,tab){
 for(const h of [...root.querySelectorAll('h3')]){
  const id='section:'+tab+':'+h.textContent;
  const box=document.createElement('details'),summary=document.createElement('summary');
  summary.textContent=h.textContent;
  box.append(summary);
  box.open=localStorage.getItem(id)!=='closed';
  box.ontoggle=()=>{if(box.isConnected)localStorage.setItem(id,box.open?'open':'closed')};
  while(h.nextElementSibling&&!h.nextElementSibling.matches('h3,#restore,#resetCamera'))box.append(h.nextElementSibling);
  h.replaceWith(box);
 }
}
const bins=new Uint32Array(128);
let sample;
export function measure(canvas){
 if($('meter').hidden)return;
 sample??=document.createElement('canvas');
 sample.width=360;sample.height=Math.max(40,Math.round(360*canvas.height/canvas.width));
 const ctx=sample.getContext('2d',{willReadFrequently:true});
 ctx.drawImage(canvas,0,0,sample.width,sample.height);
 const data=ctx.getImageData(0,0,sample.width,sample.height).data;
 bins.fill(0);
 let white=0;
 for(let i=0;i<data.length;i+=4){
  const y=.2126*data[i]+.7152*data[i+1]+.0722*data[i+2];
  bins[Math.floor(y/2)]++;
  if(y>=254.5)white++;
 }
 $('levels').textContent='含背景 · 纯白 '+(400*white/data.length).toFixed(1)+'%';
 paintHistogram();
}
function paintHistogram(){
 const c=$('histogram'),ctx=c.getContext('2d'),max=Math.log1p(Math.max(...bins))||1;
 ctx.clearRect(0,0,c.width,c.height);
 ctx.fillStyle=getComputedStyle(document.body).getPropertyValue('--blue');
 bins.forEach((value,i)=>ctx.fillRect(i*c.width/128,c.height,4,-Math.log1p(value)/max*120));
}
