const path=require('node:path'),fs=require('node:fs');
const express=require('./vendor/USTC-DGP/node_modules/express');
const app=express(),port=Number(process.env.PORT||3010);
const figures=[...require('./WebUI/chapters/10.json').items,...require('./WebUI/chapters/9.json').items];
const stateFile=path.resolve(__dirname,'projects/workspace.json');
let state=fs.existsSync(stateFile)?JSON.parse(fs.readFileSync(stateFile,'utf8')):{revision:0};
app.use((req,res,next)=>{
 if(!['localhost:'+port,'127.0.0.1:'+port].includes(req.headers.host))return res.sendStatus(403);
 if(req.method!=='GET' && req.headers.origin!=='http://'+req.headers.host)return res.sendStatus(403);
 res.set('Cache-Control','no-store');next();
});
app.get('/api/book',(_,res)=>res.json(state));
app.put('/api/book',express.json({limit:'2mb'}),(req,res)=>{
 const {revision,projects,library}=req.body;
 if(revision!==state.revision)return res.sendStatus(409);
 if(!Array.isArray(projects)||projects.length!==figures.length||!projects.every((p,i)=>p?.id===i&&Array.isArray(p.objects)&&p.objects.length===figures[i].objects.length&&p.objects.every((o,j)=>o.kind===figures[i].objects[j].kind))||!Array.isArray(library))return res.sendStatus(400);
 const next={revision:revision+1,projects,library};
 fs.writeFileSync(stateFile+'.tmp',JSON.stringify(next,null,2));
 fs.renameSync(stateFile+'.tmp',stateFile);state=next;
 res.json({revision:state.revision});
});
app.post('/cycles',express.json({limit:'40kb'}),require('./scripts/cycles.cjs'));
app.use(express.static(path.join(__dirname,'WebUI')));
for(const dir of ['core','ui'])app.use('/'+dir,express.static(path.join(__dirname,'vendor/USTC-DGP/WebUI',dir)));
app.get('/style.css',(_,res)=>res.sendFile(path.join(__dirname,'vendor/USTC-DGP/WebUI/style.css')));
app.listen(port,'127.0.0.1',()=>console.log('DGP Figures · http://127.0.0.1:'+port));
