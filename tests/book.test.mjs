import {openPages} from '../WebUI/studio/pages.js';
import {makeProfile,applyProfile,validateProfile,labels} from '../WebUI/studio/profiles.js';
import {lightRig,kelvin,reflectionPanels} from '../WebUI/studio/lighting.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {newBook,upgradePalette,resetLighting,capture,applyTemplate,updateTemplate,picture} from '../WebUI/studio/book.js';
import {switchTone} from '../WebUI/studio/tones.js';
import {readFileSync,writeFileSync,existsSync,mkdtempSync,rmSync,cpSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {workspace} from '../scripts/workspace.mjs';
import {resolveModels,modelPaths} from '../WebUI/studio/manifest.js';
import {formats,defaults,figures,chapters} from '../WebUI/studio/projects.js';

test('Independent project cameras, named meshes and shared base',()=>{
 const {projects:p}=newBook();
 assert.deepEqual(formats.slice(0,8),['10.1','10.7','10.8','9.1','9.2','9.3','9.4','9.5']);
 assert.deepEqual(p.slice(0,8).map(s=>s.objects.length),[4,4,5,4,3,2,5,2]);
 assert.equal(p[0].objects[0].kind,p[1].objects[3].kind);
 assert.equal(p[0].objects[0].matId,p[1].objects[3].matId);
 p[0].camera.pan[0]=12;
 assert.equal(p[1].camera.pan[0],0);
});
test('Template edits propagate by mesh kind and preserve overrides',()=>{
 const {projects:p,library:[base]}=newBook();
 p[0].global.ambient=1.5;p[0].objects[0].rough=.45;
 p[2].objects[0].rough=.12;
 const next=capture(p[0],'both','new',base.id);
 for(const s of p)updateTemplate(s,base,next);
 assert.equal(p[1].objects[3].rough,.45);assert.equal(p[2].objects[0].rough,.12);
 assert.equal(p[2].global.ambient,1.5);
});
test('Material and light templates only affect targeted fields',()=>{
 const {projects:[a,b]}=newBook();
 a.objects[0].metal=.9;a.global.direction=34;
 const before=structuredClone(b);
 applyTemplate(b,capture(a,'surface','metal'));
 assert.equal(b.objects[0].metal,.9);
 assert.deepEqual(b.objects.slice(1),before.objects.slice(1));assert.deepEqual(b.global,before.global);
 applyTemplate(b,capture(a,'light','sky'));
 assert.equal(b.global.direction,34);assert.equal(b.objects[0].metal,.9);
 assert.deepEqual(b.camera,before.camera);
});
test('Navigation and review do not invalidate the picture, edits do',()=>{
 const s=newBook().projects[0],a=picture(s);
 s.selected=2;s.approved=true;s.closed=['Bunny'];assert.equal(picture(s),a);
 switchTone(s,'gold');assert.notEqual(picture(s),a);
 switchTone(s,'satin');assert.equal(picture(s),a);
 s.objects[0].visible=false;assert.notEqual(picture(s),a);
});

test('Camera templates keep lighting, material and individual pan edits independent',()=>{
 const {projects:[a,b,c]}=newBook();
 const t=capture(c,'camera','View','v');
 const before=structuredClone([a.global,a.objects]);
 applyTemplate(a,t);
 applyTemplate(b,t);
 assert.deepEqual([a.global,a.objects],before);
 assert.deepEqual(a.camera,c.camera);
 a.camera.pan[0]+=2;
 assert.notDeepEqual(a.camera.pan,b.camera.pan);
 const next=structuredClone(t);
 next.view.camera.pan[0]+=1;
 next.view.camera.pitch+=0.1;
 updateTemplate(a,t,next);
 updateTemplate(b,t,next);
 assert.equal(a.camera.pan[0],c.camera.pan[0]+2);
 assert.deepEqual(b.camera,next.view.camera);
 assert.equal(a.camera.pitch,b.camera.pitch);
});

test('Offline output parameters do not invalidate the live proof',()=>{
 const {projects:[scene]}=newBook();
 const stamp=picture(scene);
 scene.global.cyclesSamples=64;
 scene.global.size=3600;
 assert.equal(picture(scene),stamp);
});

test('A surface preset in a gold scene keeps unrelated materials, tone and lighting',()=>{
 const {projects:[a,b]}=newBook();
 switchTone(a,'gold');
 const before=structuredClone(a);
 applyTemplate(a,capture(b,'surface','clay'));
 assert.equal(a.tone,'gold');
 assert.deepEqual(a.global,before.global);
 assert.deepEqual(a.objects.slice(1),before.objects.slice(1));
 assert.equal(a.objects[0].color,b.objects[0].color);
 const mats=structuredClone(a.objects);
 applyTemplate(a,capture(b,'light','soft'));
 assert.deepEqual(a.objects,mats);
 assert.equal(a.tone,'gold');
});
test('Lighting reset preserves all proof controls and offline samples',()=>{
 const {projects:[s,t]}=newBook();
 const proof={contrast:.9,res:.75,highlight:.27,saturation:.8,cyclesSamples:96,ao:1.12,radius:.5,contact:1.5,samples:12};
 Object.assign(s.global,proof,{fillOn:false,intensity:0});
 resetLighting(s,t.global,{ambient:1.4,ao:.4});
 for(const k in proof)assert.equal(s.global[k],proof[k]);
 assert.equal(s.global.intensity,t.global.intensity);
 assert.equal(s.global.ambient,1.4);
 assert.equal(s.global.fillOn,true);
});
test('Lamp mute is non-destructive and reflector rotation preserves unit vectors',()=>{
 const g=newBook().projects[0].global;
 const normal=lightRig(g);
 for(const [i,key] of ['keyOn','fillOn','rimOn'].entries()){
  const lights=lightRig({...g,[key]:false});
  assert.equal(lights[i].energy,0);
  assert.deepEqual(lights[(i+1)%3],normal[(i+1)%3]);
 }
 const p=reflectionPanels({panelAngle:142,reflection:3.25,panelSpread:28});
 assert.ok(Math.abs(Math.hypot(...p.right)-1)<1e-7);
 assert.ok(Math.abs(Math.hypot(...p.left)-1)<1e-7);
 assert.equal(p.strength,3.25);
 assert.equal(p.exponent,28);
 assert.match(kelvin(3200),/^#ff[0-9a-f]{4}$/);
 assert.notEqual(kelvin(3200),kelvin(6500));
});

test('Portable scene and component files round trip with independent transforms',()=>{
 const {projects}=newBook();
 const a=projects[0];
 a.objects[0].rough=.257;a.objects[0].position[1]=1.7;
 Object.assign(a.global,{keyColor:'#77abdd',highlight:.7,contact:.57,reflection:4.2});
 a.exportSamples=256;a.camera.pan[1]=2;
 for(const scope of Object.keys(labels)){
  const raw=JSON.stringify(makeProfile(scope,'custom',a,projects));
  assert.equal(validateProfile(JSON.parse(raw)).scope,scope);
 }
 const p=makeProfile('scene','scene',a,projects);
 const target=newBook().projects;
 const all=applyProfile(p,target,0,true);
 assert.equal(all[1].objects.find(o=>o.kind==='100').rough,.257);
 assert.deepEqual(all[1].objects.map(o=>o.position),target[1].objects.map(o=>o.position));
 assert.equal(all[2].global.contact,.57);assert.equal(all[2].global.keyColor,'#77abdd');
 assert.equal(all[1].exportSamples,256);assert.equal(all[1].camera.pan[1],2);
 assert.deepEqual(applyProfile(p,target,0,true,false)[2].camera,target[2].camera);
 assert.equal(applyProfile(p,target,0)[0].objects[0].position[1],1.7);
 const saved=makeProfile('chapter','all',a,projects);
 assert.deepEqual(makeProfile('chapter','all',a,applyProfile(saved,target,0)),saved);
});
test('Reject malformed profile before applying any part of a backup',()=>{
 const {projects}=newBook(),copy=structuredClone(projects);
 const file=makeProfile('chapter','all',projects[0],projects);
 file.data[2].image.samples=-10;
 assert.throws(()=>applyProfile(file,projects,0,true));
 assert.deepEqual(projects,copy);
 const preset=makeProfile('surface','test',projects[0],projects);
 preset.data={rough:.37};
 assert.equal(applyProfile(preset,projects,1)[0].objects[0].rough,.37);
 for(const data of [{rough:3},{color:'invalid'},{name:'<button>'},{constructor:{}},{}]){
  assert.throws(()=>validateProfile({...preset,data}));
 }
});

test('A portable gold scene can return to the original warm palette',()=>{
 const {projects}=newBook(),gold=structuredClone(projects[0]);
 switchTone(gold,'gold');
 const file=makeProfile('scene','gold',gold,projects);
 const imported=applyProfile(file,projects,0,true);
 for(const s of imported){
  assert.equal(s.tone,'gold');
  switchTone(s,'original');
  assert.deepEqual(s.objects.map(o=>o.color),defaults(s.id,'original').objects.map(o=>o.color));
  assert.equal(s.global.bg,defaults(s.id,'original').global.bg);
 }
});

test('The eight initial figures start with the white-background satin preset and original wire weights',()=>{
 const {projects,library}=newBook();
 for(const scene of projects.slice(0,8)){
  const warm=defaults(scene.id,'original');
  assert.equal(scene.tone,'satin');
  assert.equal(scene.envId,'satin');
  assert.equal(scene.global.exposure,-.22);
  assert.equal(scene.global.direction,12);
  assert.equal(scene.global.elevation,56);
  assert.deepEqual(scene.camera,warm.camera);
  for(const [i,o] of scene.objects.entries()){
   const original=warm.objects[i];
   for(const k of ['wire','smooth','width','opacity','position'])assert.deepEqual(o[k],original[k]);
   if(o.kind==='platform')continue;
   assert.equal(o.matId,'satin');
   assert.equal(o.color,'#f8db88');
   assert.equal(o.rough,.37);
   assert.equal(o.coat,.48);
  }
  switchTone(scene,'original');
  assert.equal(scene.objects[0].color,'#e6dcd3');
  applyTemplate(scene,library.find(t=>t.id==='satin'));
  assert.equal(scene.tone,'satin');
 }
});
test('The warm starter migrates only once and preserves custom palettes and camera edits',()=>{
 const book=newBook();
 book.projects=book.projects.map(s=>defaults(s.id,'original'));
 const [a,b,c]=book.projects;
 for(const p of book.projects)delete p.defaultTone;
 a.camera.pan[0]=.35;
 b.objects[0].rough=.14;
 switchTone(c,'champagne');
 upgradePalette(book);
 assert.equal(a.tone,'satin');
 assert.equal(a.camera.pan[0],.35);
 assert.equal(b.objects[0].rough,.14);
 assert.equal(b.tone,'original');
 assert.equal(c.tone,'champagne');
 switchTone(a,'original');
 const saved=structuredClone(book);
 upgradePalette(book);
 assert.deepEqual(book,saved);
});

test('The denoising figures use the 16 result grids in PDF order and valid topology',()=>{
 const original=['9.1','9.2','9.3','9.4','9.5'].map(f=>figures[formats.indexOf(f)]);
 const data=Object.fromEntries(original.flatMap(p=>Object.entries(p.assets).map(([kind,{path}])=>[kind,JSON.parse(readFileSync(new URL('../WebUI/'+path,import.meta.url)))])));
 assert.deepEqual(original.map(p=>p.figure),['9.1','9.2','9.3','9.4','9.5']);
 const fields=['noisy light medium over','noisy uniform cotangent','noisy filtered','noisy k5 k20 k100 k500','noisy optimized'];
 assert.equal(Object.keys(data).length,16);
 for(const [i,p] of original.entries()){
  assert.deepEqual(p.objects.map(o=>o.kind.split('_').at(-1)),fields[i].split(' '));
  assert.equal(p.annotations,undefined);
  assert.equal(defaults(formats.indexOf(p.figure)).global.shadow,true);
  assert.ok(p.objects.every(o=>o.position[1]===p.ground&&o.cast));
  for(const o of p.objects){
   const {vertices,triIndices}=data[o.kind];
   assert.equal(triIndices.length,3*o.faces);
   assert.ok(triIndices.every(j=>Number.isInteger(j)&&j>=0&&j<vertices.length));
   assert.ok(vertices.every(v=>v.length===3&&v.every(Number.isFinite)));
  }
 }
});
test('Upgrading an existing workspace and importing a legacy backup preserve unrelated figures',()=>{
 const book=newBook();
 book.projects=book.projects.slice(0,3);
 book.projects[0].camera.pan[0]=1.23;
 const before=structuredClone(book.projects);
 upgradePalette(book);upgradePalette(book);
 assert.equal(book.projects.length,formats.length);
 assert.deepEqual(book.projects.slice(0,3),before);
 const p=makeProfile('chapter','backup',book.projects[0],book.projects);
 p.data=p.data.slice(0,3);
 assert.equal(applyProfile(p,book.projects,6,true).length,3);
 p.data[1]=p.data[0];
 assert.throws(()=>validateProfile(p));
});
test('Chapter 9 exports omit labels and preserve the fifth spectral mesh',()=>{
 const {projects}=newBook();
 const i=formats.indexOf('9.4'),s=projects[i];
 s.objects[4].visible=false;
 const p=makeProfile('scene','spectral',s,projects);
 const [restored]=applyProfile(p,newBook().projects,i);
 assert.ok(!Object.hasOwn(p.data,"showLabels"));
 assert.equal(restored.objects[4].kind,'ch9_spectral_k500');
 assert.equal(restored.objects[4].visible,false);

});

test('Legacy chapter 9 layouts migrate to the floor once and ignore obsolete captions',()=>{
 const book=newBook();
 const i=formats.indexOf('9.4'),s=book.projects[i],ref=figures[i];
 s.ground=-2;s.approved=true;s.showLabels=true;
 s.camera.distance=3;s.camera.pan=[0,0,0];
 s.objects.forEach((o,j)=>o.position[1]=ref.legacyBottoms[j]);
 const file=makeProfile('scene','legacy',s,book.projects);
 file.data.showLabels=true;
 const [imported]=applyProfile(file,book.projects,i);
 assert.deepEqual(imported.camera,ref.camera);
 assert.ok(imported.objects.every(o=>o.position[1]===ref.ground));
 assert.ok(!Object.hasOwn(imported,'showLabels'));
 s.objects[1].position[1]+=.32;s.camera.pan[0]=.7;
 const custom=s.objects[1].position[1];
 upgradePalette(book);
 assert.equal(s.ground,ref.ground);
 assert.equal(s.objects[2].position[1],ref.ground);
 assert.equal(s.objects[1].position[1],custom);
 assert.equal(s.camera.pan[0],.7);
 assert.equal(s.approved,false);
 assert.equal(s.showLabels,undefined);
 const copy=structuredClone(book);
 upgradePalette(book);
 assert.deepEqual(book,copy);
});

test('A previously stamped warm starter gets the published satin look without overwriting personal work',()=>{
 const book=newBook();
 const [a,b,c]=[0,1,2].map(id=>defaults(id,'original'));
 book.projects.splice(0,3,a,b,c);
 const nine=structuredClone(book.projects.slice(3));
 for(const p of [a,b,c])delete p.edition;
 a.camera.pan[0]=.55;
 b.objects[0].color='#123456';
 c.ground=-.35;c.global.direction=27;
 for(const o of c.objects)if(o.kind!=='platform')o.position[1]=-.35;
 upgradePalette(book);
 assert.equal(a.tone,'satin');
 assert.equal(a.global.direction,12);
 assert.equal(a.camera.pan[0],.55);
 assert.equal(b.objects[0].color,'#123456');
 assert.equal(c.global.direction,27);
 assert.equal(c.tone,'satin');
 const base=c.objects[4];
 assert.ok(Math.abs(base.position[1]-.08-c.ground)<1e-6);
 assert.ok(c.objects.slice(0,4).every(o=>Math.abs(o.position[1]-(base.position[1]+.08))<1e-6));
 assert.deepEqual(book.projects.slice(3),nine);
 switchTone(a,'original');
 upgradePalette(book);
 assert.equal(a.tone,'original');
});

test('One gold and three warm bunnies upgrade independently even after the old migration flag',()=>{
 for(const tone of ['original','satin']){
  const book=newBook(),a=book.projects[0]=defaults(0,'original');
  delete a.edition;
  a.tone=tone;
  const gold=defaults(0).objects[0];
  a.objects[0]={...gold,rough:.251};
  a.objects[2].opacity=.45;
  a.objects[3].wire=false;
  a.tones={satin:{materials:structuredClone(a.objects)}};
  const other=structuredClone(book.projects.slice(1));
  upgradePalette(book);
  assert.deepEqual(a.objects.map(o=>o.color),Array(4).fill('#f8db88'));
  assert.equal(a.objects[0].rough,.251);
  assert.equal(a.objects[2].opacity,.45);
  assert.equal(a.objects[3].wire,false);
  assert.equal(a.global.direction,12);
  assert.equal(a.tone,'satin');
  assert.deepEqual(book.projects.slice(1),other);
  switchTone(a,'original');switchTone(a,'satin');
  assert.ok(a.objects.every(o=>o.color==='#f8db88'));
  a.objects[2].color='#e6dcd3';
  upgradePalette(book);
  assert.equal(a.objects[2].color,'#e6dcd3');
 }
});

function browserStore(previous){
 const data=new Map([['dgp-figs:workspace:v1',JSON.stringify(previous)]]);
 return {data,getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)};
}
test('Pages ignores old project state and opens saved profiles only on demand',()=>{
 const old=newBook(),s=old.projects[0];
 s.camera.pan[0]=20;
 s.objects[1].color='#ffffff';
 s.global.exposure=1.7;
 old.library.push(capture(s,'camera','Saved camera','cam'));
 const profile=makeProfile('scene','Saved scene',s,old.projects);
 old.library.push({id:'saved',scope:'package',profile});
 const store=browserStore(old);
 const {book,saveLibrary}=openPages(()=>{},store);
 assert.deepEqual(book.projects,newBook().projects);
 assert.deepEqual(book.library.at(-1).profile,profile);
 assert.equal(book.library.at(-2).view.camera.pan[0],20);
 book.projects[0].camera.pan[0]=5;
 assert.equal(store.data.size,1);
 assert.deepEqual(openPages(()=>{},store).book.projects,newBook().projects);
 book.library.push(capture(book.projects[0],'camera','New camera','second'));
 assert.equal(saveLibrary(),true);
 assert.deepEqual(JSON.parse(store.getItem('dgp-figs:library:v2')).map(e=>e.id),['cam','saved','second']);
 const fresh=openPages(()=>{},store);
 assert.deepEqual(fresh.book.projects,newBook().projects);
 assert.equal(fresh.book.library.at(-1).view.camera.pan[0],5);
 fresh.book.library=newBook().library;
 assert.equal(fresh.saveLibrary(),true);
 assert.deepEqual(openPages(()=>{},store).book,newBook());
});
test('Pages separates edited factory presets and merges explicit saves from other tabs',()=>{
 const old=newBook();
 old.library[0].name='Earlier';
 const store=browserStore(old);
 const a=openPages(()=>{},store),b=openPages(()=>{},store);
 assert.equal(a.book.library[0].name,newBook().library[0].name);
 assert.match(a.book.library.at(-1).name,/Earlier/);
 for(const [tab,id] of [[a,'first'],[b,'second']]){
  tab.book.library.push(capture(tab.book.projects[0],'light',id,id));
  assert.equal(tab.saveLibrary(),true);
 }
 const saved=openPages(()=>{},store).book.library;
 assert.deepEqual(saved.slice(-2).map(t=>t.id),['first','second']);
});
test('Pages still opens published projects if storage is unavailable',()=>{
 const store={getItem(){throw new Error('blocked')}};
 const {book,saveLibrary}=openPages(()=>{},store);
 assert.deepEqual(book,newBook());
 assert.equal(saveLibrary(),false);
});

test('Figure-local meshes override only their own chapter asset',()=>{
 const chapter=chapters.find(c=>c.chapter===10),[a,b]=figures;
 assert.ok(modelPaths.length>=20);
 const local={...a,models:{'100':{file:'example.json',faces:12}}};
 const own=resolveModels(chapter,local);
 assert.equal(own['100'].path,'chapters/10/figures/10.1/models/example.json');
 assert.equal(b.assets['100'].path,'chapters/10/models/bunny_100.json');
 assert.deepEqual(own['010'],b.assets['010']);
 local.models['100'].file='../private.json';
 assert.throws(()=>resolveModels(chapter,local));
});
test('Restoring a chapter only returns the listed projects, independent of order',()=>{
 const {projects}=newBook();
 const nine=projects.filter(p=>formats[p.id].startsWith('9.'));
 const profile=makeProfile('chapter','nine',nine[0],nine.toReversed());
 const result=applyProfile(profile,projects,0,true);
 assert.deepEqual(result.map(p=>formats[p.id]),nine.map(p=>formats[p.id]));
});
function scratch(t){
 const dir=mkdtempSync(join(tmpdir(),'dgp-test-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 return dir;
}
test('Per-figure saves and conflicts do not write sibling projects or the library',t=>{
 const dir=scratch(t),{put,state}=workspace(dir);
 const a=structuredClone(state.projects[0]),b=structuredClone(state.projects[3]);
 a.camera.pan[0]=12;b.global.exposure=.5;
 assert.equal(put('10.1',{revision:0,value:a}).status,200);
 assert.equal(existsSync(join(dir,'9')),false);
 assert.equal(existsSync(join(dir,'library.json')),false);
 assert.equal(put('10.1',{revision:0,value:a}).status,409);
 assert.equal(put('9.1',{revision:0,value:b}).status,200);
 assert.equal(put('9.1',{revision:1,value:a}).status,400);
 assert.equal(put('../9.1',{revision:0,value:b}).status,400);
 const reloaded=workspace(dir).state;
 assert.equal(reloaded.projects[0].camera.pan[0],12);
 assert.equal(reloaded.projects[3].global.exposure,.5);
 assert.equal(reloaded.revisions['9.2'],0);
 assert.deepEqual(reloaded.projects[4],defaults(4));
});
test('v1 workspace migration preserves the original file and never replays over edits',t=>{
 const dir=scratch(t),old=newBook();
 old.projects[1].approved=true;
 old.projects[0].camera.yaw=.125;
 old.library.push(capture(old.projects[0],'camera','view','unique'));
 const file=join(dir,'workspace.json'),snapshot=JSON.stringify(old);
 writeFileSync(file,snapshot);
 const {state,put}=workspace(dir);
 assert.equal(state.projects[1].approved,true);
 assert.equal(state.projects[0].camera.yaw,.125);
 assert.equal(state.library.at(-1).id,'unique');
 state.projects[0].camera.yaw=.5;
 assert.equal(put('10.1',{revision:0,value:state.projects[0]}).status,200);
 assert.equal(workspace(dir).state.projects[0].camera.yaw,.5);
 assert.equal(readFileSync(file,'utf8'),snapshot);
});

test('A missing project is reported without hiding healthy sibling figures',async t=>{
 const dir=scratch(t);
 cpSync(new URL('../WebUI/chapters/',import.meta.url),join(dir,'chapters'),{
  recursive:true,filter:path=>!path.endsWith('models')&&!path.endsWith('9.2')
 });
 cpSync(new URL('../WebUI/studio/manifest.js',import.meta.url),join(dir,'studio','manifest.mjs'));
 const catalog=await import(pathToFileURL(join(dir,'studio','manifest.mjs')));
 assert.deepEqual(catalog.formats,formats.filter(f=>f!=='9.2'));
 assert.equal(catalog.manifestErrors.length,1);
 assert.match(catalog.manifestErrors[0],/9[.]2/);
});

import {settings} from '../WebUI/studio/projects.js';
import {frameOf,frameRect,fitRatio,dragFrame,outputSize,viewport,validFrame,projection} from '../WebUI/studio/framing.js';

test('An asymmetric frame survives resize, camera profiles and chapter isolation',()=>{
 const {projects}=newBook(),s=projects[0],original=frameOf(s);
 const frame=dragFrame(original,viewport(s,2),'se',-original.w/2,-.1);
 assert.ok(validFrame(frame));
 assert.equal(frame.x,-original.w/4);
 assert.ok(Math.abs(frame.y+.05)<1e-8);
 s.camera.crop=frame;
 const p=JSON.parse(JSON.stringify(makeProfile('camera','crop',s,projects)));
 const restored=applyProfile(p,newBook().projects,0)[0];
 assert.deepEqual(frameOf(restored),frame);
 assert.equal(projects[1].camera.crop,undefined);
 for(const [w,h] of [[480,850],[1700,600]]){
  const rect=frameRect(restored,w,h);
  assert.ok(Math.abs((rect.left+rect.width/2-w/2)/rect.pixels-frame.x)<1e-8);
  assert.ok(Math.abs(rect.height/rect.pixels-frame.h)<1e-8);
 }
 p.data.camera.crop.w=0;
 assert.throws(()=>validateProfile(p),/camera.crop/);
});

test('Off-axis orthographic and perspective projections frame the same camera-space region',()=>{
 const s=defaults(0);
 const v={cameraDistance:5,cameraPan:[0,0,0],rotateByQuat:v=>v,
  perspective:(angle,a)=>{const m=new Float32Array(16);m[5]=1/Math.tan(angle/2);m[0]=m[5]/a;m[11]=-1;return m}};
 const f={x:-.6,y:-.12,w:1.2,h:.8};
 const {w,h,aspect}=outputSize(f,2400);
 assert.deepEqual([w,h],[2400,1600]);
 assert.equal(fitRatio(f,1).w,.8);
 for(const ortho of [true,false]){
  s.ortho=ortho;
  const view=settings(s,v,aspect,f),m=projection(view,v);
  assert.deepEqual(view.eye,settings(s,v,2).eye);
  const z=-5,span=ortho?5:10*Math.tan(s.fov*Math.PI/360);
  for(const edge of [-1,0,1]){
   const x=(f.x+edge*f.w/2)*span,y=(-f.y+edge*f.h/2)*span;
   const d=m[11]*z+m[15];
   assert.ok(Math.abs((m[0]*x+m[8]*z+m[12])/d-edge)<1e-6);
   assert.ok(Math.abs((m[5]*y+m[9]*z+m[13])/d-edge)<1e-6);
  }
 }
});
test('Camera template updates copy a gate independently and preserve local reframing',()=>{
 const {projects:[s,linked,custom]}=newBook();
 const old=capture(s,'camera','original','ref');
 for(const target of [linked,custom])applyTemplate(target,old);
 custom.camera.crop={x:.2,y:.15,w:1,h:1};
 s.camera.crop={x:0,y:0,w:1.6,h:.9};
 const next=capture(s,'camera','new','ref');
 for(const target of [linked,custom])updateTemplate(target,old,next);
 assert.deepEqual(linked.camera.crop,s.camera.crop);
 assert.notEqual(linked.camera.crop,next.view.camera.crop);
 assert.equal(custom.camera.crop.x,.2);
 updateTemplate(linked,next,old);
 assert.equal(linked.camera.crop,undefined);
});
import {buildBVH} from '../WebUI/studio/bvh.js';
import {packScene} from '../WebUI/studio/path-tracer.js';
test('Stackless BVH preserves triangle coverage, transforms, cast flags and skip targets',()=>{
 const array=new Float32Array(27*19);
 for(let i=0;i<19;i++)for(let k=0;k<3;k++){
  array.set([i,+(k===1),+(k===2),1,0,0,1,0,0],i*27+k*9);
 }
 const object={kind:'x',scale:2,height:1,yaw:90,position:[3,0,-1],smooth:true,cast:false};
 const {nodes,triangles,nodeCount}=buildBVH([{object,id:2,data:array}]);
 assert.equal(nodes[3],nodeCount);
 const visited=[];
 function check(i){
  const start=nodes[i*8+3],length=nodes[i*8+7];
  if(!length){
   assert.equal(check(check(i+1)),start);
   return start;
  }
  assert.ok(length<=4);
  for(let j=start;j<start+length;j++){
   visited.push(j);
   const t=triangles.subarray(j*24,j*24+24);
   assert.equal(t[3],2);assert.equal(t[7],0);
   assert.equal(t[8],2);assert.equal(t[14],-1);
   for(const k of [0,1,2])for(const edge of [0,4,8]){
    const p=t[k]+(edge?t[k+edge]:0);
    assert.ok(p>=nodes[i*8+k]-1e-6&&p<=nodes[i*8+k+4]+1e-6);
   }
  }
  return i+1;
 }
 assert.equal(check(0),nodeCount);
 assert.deepEqual(visited,Array.from({length:19},(_,i)=>i));
 assert.equal(buildBVH([]).nodeCount,0);
});
test('All chapter projects pack matching film, material and light uniforms for path tracing',()=>{
 for(const [i,s] of newBook().projects.entries()){
  const v={cameraDistance:s.camera.distance,cameraPan:s.camera.pan,rotateByQuat:x=>x};
  const frame=frameOf(s),out={...outputSize(frame,1600),keepShadow:true,bounces:4,denoise:true};
  const view=settings(s,v,out.aspect,frame);
  const a=packScene(s,view,[1,0,0],out,79);
  assert.equal(a.length,164);
  assert.equal(a[7],79);
  assert.deepEqual([...a.slice(16,18)],[out.w,out.h]);
  assert.deepEqual([...a.slice(44,46)],[4,1]);
  assert.equal(a[51],Math.fround(view.lights[0].energy));
  assert.equal(a[87],Math.fround(s.objects[0].rough),formats[i]);
  out.transparent=true;
  assert.deepEqual([...packScene(s,view,[1,0,0],out,0).slice(28,32)],[0,0,0,0]);
 }
});
test('Path budgets are optional in old profiles and validated on round trip',()=>{
 const {projects}=newBook(),s=projects[0];
 const legacy=makeProfile('scene','old',s);
 for(const key of ['pathSamples','pathBounces','pathDenoise'])delete legacy.data.image[key];
 legacy.data.image.size=2400;
 validateProfile(legacy);
 assert.equal(legacy.data.image.pathBounces,undefined);
 Object.assign(s,{pathSamples:128,pathBounces:4,pathDenoise:false});
 const file=JSON.parse(JSON.stringify(makeProfile('scene','pt',s)));
 const [restored]=applyProfile(file,newBook().projects,0);
 assert.equal(restored.pathBounces,4);
 assert.equal(restored.pathSamples,128);
 assert.equal(restored.pathDenoise,false);
 file.data.image.pathBounces=100;
 assert.throws(()=>validateProfile(file),/pathBounces/);
});

test('Published projects use 2048 px path tracing, independent of live rendering',()=>{
 const {projects}=newBook();
 for(const s of projects){
  assert.equal(s.global.size,2048);
  assert.deepEqual([s.pathSamples,s.pathBounces,s.pathDenoise],[128,4,true]);
  const full=makeProfile('scene','default',s);
  const frame=outputSize(frameOf(s),s.global.size);
  assert.equal(Math.max(frame.w,frame.h),2048);
  const [copy]=applyProfile(full,projects,s.id);
  assert.equal(copy.global.size,2048);
  const before=picture(copy);
  Object.assign(copy,{pathSamples:32,pathBounces:2,pathDenoise:false});
  copy.global.size=1600;
  assert.equal(picture(copy),before);
 }
});

test('Old workspace starter upgrades in memory without rewriting a saved budget or user file',t=>{
 const dir=scratch(t),{put,state}=workspace(dir);
 for(const [i,edge] of [2400,3600,2400].entries()){
  const s=state.projects[i];
  s.global.size=edge;
  if(i<2){
   delete s.pathSamples;delete s.pathBounces;delete s.pathDenoise;
  }else Object.assign(s,{pathSamples:32,pathBounces:1,pathDenoise:false});
  assert.equal(put(formats[i],{revision:0,value:s}).status,200);
 }
 const raw=join(dir,'10','10.1','scene.json'),before=readFileSync(raw,'utf8');
 const [a,b,c]=workspace(dir).state.projects;
 assert.deepEqual([a.global.size,b.global.size,c.global.size],[2048,3600,2400]);
 assert.deepEqual([a.pathSamples,a.pathBounces,a.pathDenoise],[128,4,true]);
 assert.deepEqual([c.pathSamples,c.pathBounces,c.pathDenoise],[32,1,false]);
 assert.equal(readFileSync(raw,'utf8'),before);
});

test('High-resolution profiles still import without changing the published defaults',()=>{
 const {projects}=newBook();
 const profile=makeProfile('scene','print',projects[0]);
 Object.assign(profile.data.image,{size:4800,pathSamples:256,pathBounces:6});
 const [copy]=applyProfile(profile,projects,0);
 assert.deepEqual([copy.global.size,copy.pathSamples,copy.pathBounces],[4800,256,6]);
 assert.equal(projects[0].global.size,2048);
});
