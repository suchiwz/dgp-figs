const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const {spawn} = require('node:child_process');
const web = path.resolve(__dirname,'../WebUI');
const blender = process.env.BLENDER_PATH || (process.platform==='win32'?'C:/Program Files/Blender Foundation/Blender 5.1/blender.exe':
 process.platform==='darwin'?'/Applications/Blender.app/Contents/MacOS/Blender':'blender');
let busy=false;
module.exports=figures=>async(req,res)=>{
 const host=req.get('host');
 if((!res.locals.pagesRender&&req.get('origin')!=='http://'+host)||!req.is('application/json'))return res.sendStatus(403);
 const c=req.body;
 if(res.locals.pagesRender&&c?.probe===true)return res.sendStatus(204);
 const vector=v=>Array.isArray(v)&&v.length===3&&v.every(a=>Number.isFinite(a)&&Math.abs(a)<10000);
 const figure=figures.find(p=>p.figure===c?.figure);
 const project=figure&&Array.isArray(c?.objects)&&c.objects.length===figure.objects.length;
 const range=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
 const valid=(o,i)=>o&&o.kind===figure.objects[i].kind&&
   vector(o.position)&&range(o.height,.01,10)&&range(o.yaw,-360,360)&&range(o.scale,.1,4)&&
   [o.color,o.ink].every(x=>typeof x==='string'&&/^#[a-f0-9]{6}$/i.test(x))&&
   [o.rough,o.spec,o.opacity].every(x=>range(x,0,1))&&range(o.width,.05,10)&&
   [o.visible,o.cast,o.wire,o.smooth].every(x=>typeof x==='boolean');
 if(project){
  const g=c.global;
  if(!g||!range(g.ambient,0,3)||!range(g.direction,-180,180)||!range(g.softness,.01,1.5)||
     !range(g.intensity,0,3)||typeof g.shadow!=='boolean'||!range(c.span,.001,2000)||!range(c.shiftX??0,-100,100)||!range(c.shiftY??0,-100,100)||!range(c.fov,.01,180)||
     !range(c.ground,-10,10)||typeof c.ortho!=='boolean'||c.objects.length>5||
     !c.objects.every(valid))return res.sendStatus(400);
 }
 if(!project||!range(c.global.cyclesSamples,32,256)||!(c.preview===true?c.size===800:[1600,2048,2400,3600,4800].includes(c.size))||
    ![c.eye,c.back,c.up].every(vector)||
    !Number.isFinite(c.aspect)||c.aspect<.099||c.aspect>12.1)return res.sendStatus(400);
 const requested=c.device??'AUTO';
 if(!['CPU','AUTO','CUDA','OPTIX','HIP','ONEAPI','METAL'].includes(requested))return res.sendStatus(400);
 if(busy)return res.status(409).send('渲染器正在释放上一帧');
 busy=true;
 let tmp,child,timer;
 const stop=()=>{if(child&&child.exitCode===null)child.kill()};
 res.on('close',stop);
 try {
  const size=c.size;
  tmp=await fs.mkdtemp(path.join(os.tmpdir(),'dgp-cycles-'));
  const cfg=path.join(tmp,'view.json');
  const objects=c.objects.map(o=>({...o,model:figure.assets[o.kind].path}));
  const view={...c,objects,width:Math.round(size*Math.min(1,c.aspect)),height:Math.round(size/Math.max(1,c.aspect))};
  const file=path.join(tmp,'bunny');
  const args=['-b','--factory-startup','--disable-autoexec','-t','18','--python-exit-code','1','-P',path.join(__dirname,'studio/project.py'),'--',web,file,cfg];
  async function run(device){
  await fs.writeFile(cfg,JSON.stringify({...view,device}));
  if(res.destroyed)return;
  child=spawn(blender,args,{windowsHide:true});
  let log='';
  const collect=x=>{log=(log+x.toString()).slice(-65536)};
  child.stdout.on('data',collect);child.stderr.on('data',collect);
  timer=setTimeout(stop,size>=4800?600000:240000);
  await new Promise((resolve,reject)=>{
   child.once('error',reject);
   child.once('close',code=>code===0?resolve():reject(Error(log)));
  });
  clearTimeout(timer);
  const confirmed=log.match(/DGP_DEVICE ([A-Z0-9]+) ([^\r\n]+)/);
  if(!confirmed||(device!=='AUTO'&&confirmed[1]!==device))throw Error('Missing Cycles device confirmation');
  res.set('X-Cycles-Hardware',encodeURIComponent(confirmed[2].trim()));
  const seconds=log.match(/DGP_RENDER_SECONDS ([0-9.]+)/)?.[1];
  if(seconds)res.set('X-Render-Seconds',seconds);
  res.set('X-Cycles-Device',confirmed[1]);
  }
  await run(requested);
  if(!res.destroyed)res.set('Cache-Control','no-store').type('png').send(await fs.readFile(file+'.png'));
 } catch(e){
  if(!res.destroyed){
   if(e.message.includes('DGP_NO_GPU'))return res.status(422).send('没有可用的 Cycles GPU，请切换设备或手动选择 CPU。');
   console.error(e.message.slice(-1600));
   res.status(500).send('Cycles 渲染失败，请检查本机 Blender 路径和服务日志。');
  }
 } finally {
  clearTimeout(timer);busy=false;
  if(tmp)await fs.rm(tmp,{recursive:true,force:true,maxRetries:3}).catch(console.error);
 }
};
