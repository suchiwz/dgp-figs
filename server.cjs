const path=require('node:path');
const express=require('./vendor/USTC-DGP/node_modules/express');
const app=express(),port=Number(process.env.PORT||3010);
async function start(){
const {workspace}=await import('./scripts/workspace.mjs');
const {figures,formats}=await import('./WebUI/studio/manifest.js');
const {state,put}=workspace(path.resolve(__dirname,'projects'));
app.use((req,res,next)=>{
 if(!['localhost:'+port,'127.0.0.1:'+port].includes(req.headers.host))return res.sendStatus(403);
 if(req.method!=='GET' && req.headers.origin!=='http://'+req.headers.host)return res.sendStatus(403);
 res.set('Cache-Control','no-store');next();
});
app.get('/api/book',(_,res)=>{
 const {library,revisions,issues,projects}=state;
 const scenes=Object.fromEntries(formats.map((f,i)=>[f,projects[i]]));
 res.json({scenes,library,revisions,issues});
});
app.put('/api/book/:key',express.json({limit:'2mb'}),(req,res)=>{
 const {status,revision}=put(req.params.key,req.body);
 res.status(status).json({revision});
});
app.post('/cycles',express.json({limit:'40kb'}),require('./scripts/cycles.cjs')(figures));
app.use(express.static(path.join(__dirname,'WebUI')));
for(const dir of ['core','ui'])app.use('/'+dir,express.static(path.join(__dirname,'vendor/USTC-DGP/WebUI',dir)));
app.get('/style.css',(_,res)=>res.sendFile(path.join(__dirname,'vendor/USTC-DGP/WebUI/style.css')));
app.listen(port,'127.0.0.1',()=>console.log('DGP Figures · http://127.0.0.1:'+port));
}
start().catch(error=>{console.error(error);process.exitCode=1});
