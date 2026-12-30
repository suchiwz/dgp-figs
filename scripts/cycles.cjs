const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const {spawn} = require('node:child_process');
const web = path.resolve(__dirname,'../WebUI');
const blender = process.env.BLENDER_PATH || 'C:/Program Files/Blender Foundation/Blender 5.1/blender.exe';
let busy=false;
module.exports=async(req,res)=>{
 const host=req.get('host');
 if(req.get('origin')!=='http://'+host||!req.is('application/json'))return res.sendStatus(403);
 const c=req.body;
 const vector=v=>Array.isArray(v)&&v.length===3&&v.every(a=>Number.isFinite(a)&&Math.abs(a)<10000);
 const project=Array.isArray(c?.objects);
 const range=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
 const valid=o=>o&&['100','010','001','0001','platform'].includes(o.kind)&&
   vector(o.position)&&range(o.height,.01,10)&&range(o.yaw,-360,360)&&range(o.scale,.1,4)&&
   [o.color,o.ink].every(x=>typeof x==='string'&&/^#[a-f0-9]{6}$/i.test(x))&&
   [o.rough,o.spec,o.opacity].every(x=>range(x,0,1))&&range(o.width,.05,10)&&
   [o.visible,o.cast,o.wire,o.smooth].every(x=>typeof x==='boolean');
 if(project){
  const g=c.global;
  if(!g||!range(g.ambient,0,3)||!range(g.direction,-180,180)||!range(g.softness,.01,1.5)||
     !range(g.intensity,0,3)||typeof g.shadow!=='boolean'||!range(c.span,.01,500)||
     !range(c.ground,-10,10)||typeof c.ortho!=='boolean'||c.objects.length>5||
     !c.objects.every(valid))return res.sendStatus(400);
 }
 if(!project||!c||(!project&&(!['100','010','001','0001'].includes(c.level)||![0,1,2,3].includes(c.finish)||
    !Number.isFinite(c.intensity)||c.intensity<0||c.intensity>2||typeof c.wire!=='boolean'))||
    ![c.eye,c.back,c.up].every(vector)||
    !Number.isFinite(c.aspect)||c.aspect<.1||c.aspect>12)return res.sendStatus(400);
 const requested=c.device??'CUDA';
 if(!['CPU','CUDA','OPTIX'].includes(requested))return res.sendStatus(400);
 if(busy)return res.status(409).send('渲染器正在释放上一帧');
 busy=true;
 let tmp,child,timer;
 const stop=()=>{if(child&&child.exitCode===null)child.kill()};
 res.on('close',stop);
 try {
  const [size,samples]=c.hd===true?[project&&[1600,2400,3600].includes(c.size)?c.size:2400,40]:[project?1440:1100,10];
  tmp=await fs.mkdtemp(path.join(os.tmpdir(),'dgp-cycles-'));
  const cfg=path.join(tmp,'view.json');
  const view={...c,width:Math.round(size*Math.min(1,c.aspect)),height:Math.round(size/Math.max(1,c.aspect))};
  const file=path.join(tmp,'bunny');
  const args=['-b','--factory-startup','--disable-autoexec','-t','18','--python-exit-code','1','-P',path.join(__dirname,project?'studio/project.py':'studio/studio.py'),'--',path.join(web,'bunny/bunny_'+(project?'010':c.level)+'.json'),file,c.wire?'wire':'solid',String(size),String(samples),'--viewer',cfg];
  async function run(device){
  await fs.writeFile(cfg,JSON.stringify({...view,device}));
  if(res.destroyed)return;
  child=spawn(blender,args,{windowsHide:true});
  let log='';
  const collect=x=>{log=(log+x.toString()).slice(-1500)};
  child.stdout.on('data',collect);child.stderr.on('data',collect);
  timer=setTimeout(stop,240000);
  await new Promise((resolve,reject)=>{
   child.once('error',reject);
   child.once('close',code=>code===0?resolve():reject(Error(log)));
  });
  clearTimeout(timer);
  if(!log.includes('DGP_DEVICE '+device))throw Error('Missing Cycles device confirmation');
  const seconds=log.match(/DGP_RENDER_SECONDS ([0-9.]+)/)?.[1];
  if(seconds)res.set('X-Render-Seconds',seconds);
  res.set('X-Cycles-Device',device);
  }
  try{await run(requested)}
  catch(e){
   clearTimeout(timer);
   if(res.destroyed)return;
   if(requested==='CPU')throw e;
   console.warn('GPU failed, retrying on CPU:',e.message);
   await run('CPU');
  }
  if(!res.destroyed)res.set('Cache-Control','no-store').type('png').send(await fs.readFile(file+'.png'));
 } catch(e){
  if(!res.destroyed){console.error(e);res.status(500).send('Cycles 渲染失败，请检查 Blender 5.1 和本地服务日志');}
 } finally {
  clearTimeout(timer);busy=false;
  if(tmp)await fs.rm(tmp,{recursive:true,force:true,maxRetries:3}).catch(console.error);
 }
};
