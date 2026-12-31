import {validFrame} from './framing.js';
import {switchTone} from './tones.js';
import {restoreFloor,formats,defaults} from './projects.js';

export const labels={scene:'整套渲染方案',surface:'所选物体材质',light:'灯光与环境',camera:'相机',imaging:'成像与导出',chapter:'全部项目备份'};

const bool=x=>typeof x==='boolean';
const range=(a,b)=>x=>Number.isFinite(x)&&x>=a&&x<=b;
const oneOf=(...choices)=>x=>choices.includes(x);
const color=x=>typeof x==='string'&&/^#[0-9a-f]{6}$/i.test(x);
const vector=x=>Array.isArray(x)&&x.length===3&&x.every(range(-1000,1000));
const unit=range(0,1),angle=range(-180,180),power=range(0,3),el=range(.1,89.9);
const material={color,ink:color,rough:range(.05,1),spec:unit,metal:unit,coat:unit,coatRough:range(.03,1),
 normalBlend:unit,normalFilter:range(0,.5),shadowReach:range(0,.6),smooth:bool,cast:bool,
 wire:bool,width:range(.1,5),opacity:unit};
const lighting={keyOn:bool,fillOn:bool,rimOn:bool,keyColor:color,fillColor:color,rimColor:color,
 intensity:power,fill:power,rim:power,direction:angle,fillAz:angle,rimAz:angle,elevation:el,fillEl:el,rimEl:el,
 softness:range(.01,1.5),fillSize:range(.01,8),rimSize:range(.01,8),environment:color,ambient:power,
 exposure:range(-3,3),shadow:bool,bg:color,reflection:range(0,8),panelAngle:angle,panelSpread:range(2,80)};
const imaging={ao:range(0,2),contact:range(0,2),radius:range(.04,1),highlight:unit,contrast:range(.6,1.4),
 saturation:range(0,2),samples:x=>Number.isInteger(x)&&range(4,96)(x),res:range(.5,1.5),
 size:oneOf(1600,2048,2400,3600,4800),cyclesSamples:x=>Number.isInteger(x)&&range(32,256)(x)};
const output={exportRatio:oneOf('original','view','1.7777777778','1.3333333333','1','0.5625'),exportTransparent:bool,
 exportShadow:bool,exportSamples:oneOf(48,96,128,256)};
const tracing={pathSamples:oneOf(16,32,64,128,256),pathBounces:oneOf(1,2,4,6),pathDenoise:bool};
const optionalTrace=x=>Object.fromEntries(Object.entries(tracing).filter(([k])=>Object.hasOwn(x??{},k)));
const pose={pan:vector,distance:range(.001,500),yaw:range(-1e5,1e5),pitch:range(-Math.PI,Math.PI)};
const layout={position:vector,yaw:range(-360,360),scale:range(.1,4),visible:bool};
function object(x){return !!x&&typeof x==='object'&&!Array.isArray(x)}
function check(ok,path){if(!ok)throw Error('配置格式或数值无效 · '+path)}
function record(x,fields,path,partial=false){
 check(object(x)&&Object.keys(x).length,path);
 for(const k of Object.keys(x))check(Object.hasOwn(fields,k)&&fields[k](x[k]),path+'.'+k);
 if(!partial)for(const k in fields)check(Object.hasOwn(x,k),path+'.'+k);
 return true;
}
const pick=(x,fields)=>Object.fromEntries(Object.keys(fields).filter(k=>x[k]!==undefined).map(k=>[k,x[k]]));
const camera={ortho:bool,roll:angle,fov:range(5,120),camera:x=>record(x,Object.hasOwn(x??{},'crop')?{...pose,crop:validFrame}:pose,'camera')};
const group=(fields,name)=>x=>record(x,fields,name);
function sceneData(s,scope){
 const m=o=>pick({normalBlend:0,normalFilter:0,shadowReach:0,coatRough:.23,...o},material);
 const global={keyOn:true,fillOn:true,rimOn:true,reflection:0,panelAngle:0,panelSpread:12,contact:1,radius:.36,
  highlight:0,contrast:1,saturation:1,cyclesSamples:128,...s.global};
 const view=pick(s,camera),light=pick(global,lighting);
 const image={...pick(global,imaging),...pick({exportTransparent:false,exportRatio:'original',exportShadow:false,exportSamples:96,...s},{...output,...tracing})};
 if(scope==='surface')return m(s.objects[s.selected]);
 if(scope==='camera')return view;
 if(scope==='light')return light;
 if(scope==='imaging')return image;
 return {figure:formats[s.id],tone:s.tone||'original',view,light,image,
  objects:Object.fromEntries(s.objects.map(o=>[o.kind,{material:m(o),layout:pick(o,layout)}]))};
}
export function makeProfile(scope,name,s,projects){
 const data=scope==='chapter'?projects.map(p=>sceneData(p,'scene')):sceneData(s,scope);
 return validateProfile(structuredClone({format:'dgp-figs',version:1,scope,name,data}));
}
function validateScene(data){
 record(data,{...(Object.hasOwn(data||{},'showLabels')?{showLabels:bool}:{}),figure:oneOf(...formats),tone:oneOf('original','satin','gold','champagne'),view:group(camera,'view'),
  light:group(lighting,'light'),image:x=>record(x,{...imaging,...output,...optionalTrace(x)},'image'),objects:object},'scene');
 const expected=defaults(formats.indexOf(data.figure)).objects.map(o=>o.kind);
 check(Object.keys(data.objects).length===expected.length,'objects');
 for(const k of expected)record(data.objects[k],{material:group(material,k),layout:group(layout,k)},k);
}
export function validateProfile(p){
 record(p,{format:oneOf('dgp-figs'),version:oneOf(1),scope:oneOf(...Object.keys(labels)),
  name:x=>typeof x==='string'&&x.trim().length>0&&x.length<=60,data:x=>object(x)||Array.isArray(x)},'dgp-figs v1');
 const {scope,data}=p;
 if(scope==='chapter'){
  check(Array.isArray(data)&&data.length>0&&data.length<=formats.length,'chapter');
  data.forEach(validateScene);
  check(new Set(data.map(x=>x.figure)).size===data.length,'figure');
 }else if(scope==='scene')validateScene(data);
 else record(data,{surface:material,light:lighting,camera,imaging:{...imaging,...output,...tracing}}[scope],scope,scope!=='camera');
 return p;
}
export function applyProfile(p,projects,selected,all=false,includeCamera=true){
 validateProfile(p);
 const changes=[];
 for(const original of projects){
  if(p.scope!=='chapter'&&!all&&original.id!==selected)continue;
  const s=structuredClone(original),id=formats[s.id];
  const d=p.scope==='chapter'?p.data.find(x=>x.figure===id):p.data;
  if(!d)continue; // A v1 backup of the three chapter 10 figures leaves chapter 9 intact.
  const full=['chapter','scene'].includes(p.scope);
  if(full){
   // Retain the target's own warm preset when loading a gold scene.
   // Only copy the cache so a missing platform keeps its material.
   if(s.tone!==d.tone){
    const previous=structuredClone(s);
    switchTone(previous,d.tone);
    s.tones=previous.tones;
    s.tone=d.tone;
   }
   const primary=(d.objects['100']||Object.values(d.objects)[0]).material;
   for(const o of s.objects){
    const config=d.objects[o.kind];
    if(!config){
     if(o.kind!=='platform'){
      for(const k of ['color','ink','rough','metal','spec','coat','coatRough'])o[k]=primary[k];
      delete o.matId;
     }
     continue;
    }
    Object.assign(o,config.material);delete o.matId;
    if(p.scope==='chapter'||(!all&&id===d.figure))Object.assign(o,structuredClone(config.layout));
   }
  }
  if(p.scope==='surface'){
   for(const [j,o] of s.objects.entries()){
    if(all?o.kind==='platform':j!==s.selected)continue;
    Object.assign(o,d);delete o.matId;
   }
  }
  if(full||p.scope==='light'){Object.assign(s.global,full?d.light:d);delete s.envId}
  if(p.scope==='camera'||(full&&(includeCamera||p.scope==='chapter'))){
   Object.assign(s,structuredClone(full?d.view:d));delete s.cameraId;
  }
  if(full||p.scope==='imaging'){
   const image=full?d.image:d;
   Object.assign(s.global,pick(image,imaging));Object.assign(s,pick(image,{...output,...tracing}));
  }
  if(full&&id===d.figure&&Object.hasOwn(d,'showLabels')){
   restoreFloor(s,p.scope==='chapter'||!all,p.scope==='chapter'||includeCamera);
  }
  changes.push(s);
 }
 return changes;
}
