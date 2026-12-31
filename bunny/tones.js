import chapter from '../chapters/10.json' with {type:'json'};
export const satin=chapter.library.find(t=>t.id==='satin');
const materialFields=['color','ink','rough','metal','spec','coat','coatRough','matId'];
const lightFields=['reflection','panelAngle','panelSpread','bg','environment','ambient','exposure','intensity','softness','fill','rim','direction','elevation','keyColor','fillColor','rimColor'];
const pick=(o,keys)=>Object.fromEntries(keys.map(k=>[k,o[k]]));
export function toneDefaults(s,tone){
 if(tone==='satin'){
  const light=pick(satin.light,lightFields.filter(k=>k in satin.light));
  const stand={color:'#958368',ink:'#453b30',rough:.51,metal:.12,spec:.34,coat:.045};
  return {envId:satin.id,light,materials:s.objects.map(o=>o.kind==='platform'?stand:
   pick({...(satin.byKind[o.kind]||satin.byKind['100']),matId:satin.id},materialFields.filter(k=>k!=='coatRough')))};
 }
 const amber=tone==='gold';
 const light={bg:amber?'#aeafaa':'#d8d9d4',environment:amber?'#aaaaa3':'#bcbcb8',
  ambient:amber?.91:1.03,exposure:amber?-.23:-.34,intensity:amber?1.22:1.09,
  softness:amber?.078:.11,fill:amber?.58:.83,rim:amber?.79:.92,direction:-54,elevation:54,
  keyColor:'#fff9e7',fillColor:'#fafbff',rimColor:'#fff9ee'};
 const metal={color:amber?'#f8ce68':'#ffe298',ink:amber?'#42321b':'#534937',
  rough:amber?.305:.36,metal:amber?.84:.69,spec:.48,coat:amber?.075:.05};
 const stand={color:amber?'#363634':'#99734f',ink:'#352e25',rough:.44,metal:.32,spec:.38,coat:.065};
 return {light,materials:s.objects.map(o=>o.kind==='platform'?stand:metal)};
}
export function switchTone(s,tone){
 const prev=s.tone||'original';
 if(prev===tone)return;
 s.tones??={};
 s.tones[prev]={envId:s.envId,light:pick(s.global,lightFields),materials:s.objects.map(o=>pick(o,materialFields))};
 const next=s.tones[tone]||toneDefaults(s,tone);
 s.envId=next.envId??(tone==='original'?'base':undefined);
 Object.assign(s.global,{reflection:['gold','champagne'].includes(tone)?2.3:0,panelAngle:0,panelSpread:12},next.light);
 s.objects.forEach((o,j)=>Object.assign(o,{matId:undefined,coatRough:.23},next.materials[j]));
 s.tone=tone;
}
