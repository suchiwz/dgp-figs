import test from 'node:test';
import assert from 'node:assert/strict';
import {newBook,capture,applyTemplate,updateTemplate,picture} from '../WebUI/bunny/book.js';
import {switchTone} from '../WebUI/bunny/tones.js';
import {formats} from '../WebUI/bunny/projects.js';

test('Independent project cameras, named meshes and shared base',()=>{
 const {projects:p}=newBook();
 assert.deepEqual(formats,['10.1','10.7','10.8']);
 assert.deepEqual(p.map(s=>s.objects.length),[4,4,5]);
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
 switchTone(s,'original');assert.equal(picture(s),a);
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
