"""Build the chapter's independent teaching examples with the studio satin preset."""
from pathlib import Path
import sys, json, os, importlib.util
import numpy as np
sys.dont_write_bytecode=True
ROOT=Path(__file__).resolve().parents[1]
def read(path):
    return json.loads(path.read_text('utf8'))
def write(p,data,compact=False):
    p.write_text(json.dumps(data,ensure_ascii=False,allow_nan=False,
        indent=None if compact else 2,separators=(',',':') if compact else None,
        default=lambda v:v.tolist())+'\n',encoding='utf8',newline='\n')
def generate(n):
    name='15.'+str(n)
    base=ROOT/'figures'/name
    src=base/'source'
    md=base/'models'
    md.mkdir(exist_ok=True)
    conf=read(src/'view.json')
    preset=read(ROOT/'source/satin.json')
    spec=importlib.util.spec_from_file_location('example'+str(n),src/'build.py')
    mod=importlib.util.module_from_spec(spec)
    sys.modules[spec.name]=mod
    spec.loader.exec_module(mod)
    parts,metrics=mod.build()
    groups={}
    sources={}
    for i,(k,label,c,v,f) in enumerate(parts):
        v=np.asarray(v,float)
        f=np.asarray(f,dtype=np.int64)
        assert f.ndim==2 and f.shape[1]==3 and f.min()>=0 and f.max()<len(v)
        assert v.shape[1]==3 and np.isfinite(v).all()
        tag='p%02d'%i
        sources[tag+'_v']=v
        sources[tag+'_f']=f
        assert c.startswith('#') and len(c)==7
        groups.setdefault(c.lower(),[]).append((label,v,f))
    assert 1<=len(groups)<=5,list(groups)
    np.savez_compressed(src/'scene.npz',**sources)
    write(src/'layers.json',[dict(id='p%02d'%i,key=k,label=l,color=c) for i,(k,l,c,v,f) in enumerate(parts)])
    bounds=np.vstack([v for _,_,_,v,f in parts])
    lo,hi=bounds.min(0),bounds.max(0)
    center=(lo+hi)*.5
    scale=3.8/(hi-lo)[2]
    aspect=round((hi-lo)[0]/(hi-lo)[2]*.965,5)
    globalLight=preset['light']
    p=dict(figure=name,title=conf['title'],file='fig_15_'+str(n)+'_'+conf['name'],
           objects=[],models={},aspect=aspect,ground=-.02,ortho=True,roll=0,fov=31,
           camera=dict(pan=[0,1.9,0],distance=4.36,yaw=0,pitch=0),
           render=dict(tone='satin',materials={},**{'global':globalLight}))
    p['global']=dict(cyclesSamples=64,samples=32,res=1,size=2048,textbook=True,paper=True,**globalLight)
    for j,(color,arr) in enumerate(groups.items()):
        vs=[];fs=[];start=0
        for l,v,f in arr:
            vs.append(v)
            fs.append(f+start)
            start+=len(v)
        V=np.vstack(vs); F=np.vstack(fs)
        V=np.round((V-center)*scale+[0,0,1.9],9)
        a,b=V.min(0),V.max(0)
        area=np.linalg.norm(np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]),axis=1)
        if (area<=1e-14).any():raise ValueError((n,j,color,int((area<=1e-14).sum()),'degenerate faces'))
        assert b[2]-a[2]>1e-7
        key=f'ch15_{n}_'+color[1:]
        fn=key+'.json'
        write(md/fn,dict(vertices=V,triIndices=F.ravel()),True)
        p['models'][key]=dict(file=fn,faces=len(F))
        mat=dict(preset['material'],color=color)
        if max(bytes.fromhex(color[1:]))<130:
            mat.update(metal=0,spec=.14,rough=.59,coat=.03)
        p['render']['materials'][key]=mat
        labels='、'.join(dict.fromkeys(l for l,v,f in arr))
        label=conf.get('layers',{}).get(color,labels)
        p['objects'].append(dict(kind=key,name=label,faces=len(F),position=[(a[0]+b[0])*.5,a[2],-(a[1]+b[1])*.5],
            height=b[2]-a[2],scale=1,yaw=0,visible=True,wire=False,smooth=False,normalFilter=0,normalBlend=0,
            shadowReach=0,cast=True,width=.75,opacity=.22,**mat))
    write(base/'project.json',p)
    write(src/'validation.json',metrics)
    print(name,'aspect',aspect,'objects',[(o['name'][:24],o['faces']) for o in p['objects']],flush=True)
if __name__=='__main__':
    for n in sys.argv[1:] or ['2','11','12','15','18']: generate(int(n))
