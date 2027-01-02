"""Author-result final stages only; no reconstruction of unavailable a,b states."""
from check_stages import *
import shutil,hashlib
SOURCE=Path(__file__).resolve().parent
OUT=SOURCE.parent;BASE=OUT.parent
satin=json.loads((SOURCE/'render-preset.json').read_text(encoding='utf8'))
mat={k:satin['byKind']['100'][k] for k in ['color','ink','rough','spec','metal','coat']};mat['coatRough']=.23
def dump(p,x):p.write_text(json.dumps(x,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def ribbons(a,b,n,width=.0015):
    delta=b-a;l=np.linalg.norm(delta,axis=1);ok=l>1e-9;a=a[ok];b=b[ok];n=n[ok];delta=delta[ok]/l[ok,None]
    side=np.cross(n,delta)*width/2;lift=n*.00025
    verts=np.stack([a-side+lift,a+side+lift,b+side+lift,b-side+lift],1).reshape(-1,3)
    faces=np.tile([[0,2,1],[0,3,2]],(len(a),1))+np.repeat(np.arange(len(a))*4,2)[:,None]
    return verts,faces
def uv_grid(q,f,uv,uf,boundaries):
    tri=q[f];n=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0]);n/=np.linalg.norm(n,axis=1)[:,None]
    t=uv[uf];starts=[];ends=[];norms=[]
    for dim in range(2):
        values=t[:,:,dim];lo=values.min(1);hi=values.max(1)
        for level in range(int(np.floor(lo.min())),int(np.ceil(hi.max()))+1):
            ids=np.flatnonzero((lo<level-1e-7)&(hi>level+1e-7))
            if not len(ids):continue
            tv=values[ids];den=np.roll(tv,-1,axis=1)-tv
            frac=np.divide(level-tv,den,out=np.full_like(tv,-2),where=abs(den)>1e-12)
            cross=(frac>=0)&(frac<1)
            good=cross.sum(1)==2;ids=ids[good];frac=frac[good];cross=cross[good]
            if not len(ids):continue
            row,col=np.nonzero(cross);pts=tri[ids[row],col]*(1-frac[row,col,None])+tri[ids[row],(col+1)%3]*frac[row,col,None]
            pts=pts.reshape(-1,2,3);starts.append(pts[:,0]);ends.append(pts[:,1]);norms.append(n[ids])
    # Chart seams are true author domain boundaries, not an invented segmentation.
    vn=np.zeros_like(q)
    for k in range(3):np.add.at(vn,f[:,k],n)
    vn/=np.maximum(np.linalg.norm(vn,axis=1)[:,None],1e-20)
    bn=vn[boundaries].mean(1);bn/=np.maximum(np.linalg.norm(bn,axis=1)[:,None],1e-20)
    starts.append(q[boundaries[:,0]]);ends.append(q[boundaries[:,1]]);norms.append(bn)
    a=np.vstack(starts);b=np.vstack(ends);n=np.vstack(norms)
    return (*ribbons(a,b,n),len(a))
CONFIG={'15.13':('kitten','Y',2.5,2),'15.14':('bunny','Z',3.95,1)}
name,source_up,yaw,goldaxis=CONFIG[OUT.name]
for name,num,srcnum,source_up,yaw,goldaxis in [(name,OUT.name,OUT.name,source_up,yaw,goldaxis)]:
    out=BASE/num;src=BASE.parent/'source/polycut';(out/'source').mkdir(parents=True,exist_ok=True);(out/'models').mkdir(exist_ok=True)
    meta,(v,f,p,g,axis,labels,boundaries,cids,uv,uf)=check(name,src)
    for file in [f'{name}_param.obj',f'{name}_poly.obj']:
        assert (src/file).exists()
    for file in ['checkerboard.mtl','checkerboard.png']:
        assert (src/file).is_file(),f'Missing local original: {file}'
    # Proper rotations only; domains and mapped surfaces retain their own original units.
    R=np.eye(3) if source_up=='Y' else np.array([[1,0,0],[0,0,1],[0,-1,0]])
    C=np.array([[np.cos(yaw),0,-np.sin(yaw)],[0,1,0],[np.sin(yaw),0,np.cos(yaw)]])
    worlds=[];trans=[]
    for role,q,side in [('polycube',p,-1),('parameterization',v,1)]:
        u=q@R.T;center=(u.min(0)+u.max(0))/2;scale=2.4/np.ptp(u[:,1]);w=(u-center)*scale@C.T
        width=np.ptp(w[:,0]);worlds.append(w)
        trans.append(dict(role=role,source_up=source_up,rotation=(C@R).tolist(),uniform_scale=float(scale),center_in_up_coordinates=center.tolist(),projected_width=float(width)))
    gap=.26;sep=(np.ptp(worlds[0][:,0])+np.ptp(worlds[1][:,0]))/2+gap
    for k in range(2):
        off=np.array([(-1 if k==0 else 1)*sep/2,1.2,0]);worlds[k]+=off
        trans[k]['translation']=(off-np.array(trans[k]['center_in_up_coordinates'])*trans[k]['uniform_scale']@C.T).tolist()
    pw,sw=worlds;gridv,gridf,segments=uv_grid(sw,f,uv,uf,boundaries)
    groups=[('polycube',pw,g,mat['color'])]
    color=['#6BAEAA','#CD927D','#CD927D'];color[goldaxis]=mat['color']
    for ax in range(3):
        ids=np.flatnonzero(axis==ax);used,inv=np.unique(f[ids],return_inverse=True)
        groups.append((f'mapped-axis-{ax}',sw[used],inv.reshape(-1,3),color[ax]))
    groups.append(('uv-grid',gridv,gridf,'#655846'))
    objects=[];models={};materials={};groupaudit=[]
    for label,q,faces,c in groups:
        raw=q[:,[0,2,1]]*np.array([1,-1,1]);lo,hi=raw.min(0),raw.max(0);center=(lo+hi)/2;height=float(hi[2]-lo[2]);pos=np.array([center[0],lo[2],-center[1]])
        loaded=np.column_stack([raw[:,0]-center[0],raw[:,2]-lo[2],center[1]-raw[:,1]])/height
        err=float(abs(loaded*height+pos-q).max());assert err<1e-12
        file=f'{name}-{label}.json';kind=f'ch15_{name}_{label.replace("-","_")}'
        (out/'models'/file).write_text(json.dumps(dict(vertices=raw.tolist(),triIndices=faces.ravel().tolist()),separators=(',',':')))
        models[kind]=dict(file=file,faces=len(faces))
        objects.append(dict(kind=kind,name=label,faces=len(faces),position=pos.tolist(),height=height,scale=1,yaw=0,visible=True,wire=False,smooth=False,normalBlend=0,normalFilter=0,shadowReach=0,cast=label!='uv-grid',width=.75,opacity=.22,coatRough=.23))
        materials[kind]={**mat,'color':c,'matId':'satin'}
        if label=='uv-grid':materials[kind].update(rough=.9,spec=.1,coat=0,metal=0)
        groupaudit.append(dict(kind=kind,faces=len(faces),vertices=len(q),loader_error=err))
    world=np.vstack([pw,sw]);aspect=(np.ptp(world[:,0])+.48)/2.95;distance=3.05
    project=dict(figure=num,title='Kitten 的 Polycube 域与参数化网格 (c, d)',file='fig_'+num.replace('.','_')+'_polycut_final_stages',objects=objects,aspect=aspect,ground=0,ortho=True,roll=0,fov=31,camera=dict(pan=[float((world[:,0].min()+world[:,0].max())/2),1.2,0],distance=distance,yaw=0,pitch=-.15),models=models,render=dict(tone='satin',global_=satin['light'],materials=materials),**{'global':dict(cyclesSamples=128,samples=32,res=1,size=2048,textbook=True,paper=True)})
    project['render']['global']=project['render'].pop('global_')
    for item in project['objects']:
        item.update(project.get('render',{}).get('materials',{}).get(item['kind'],{}))
    project.setdefault('global',{}).update(project.get('render',{}).get('global',{}))
    dump(out/'project.json',project)
    validation=dict(**meta,figure=num,source_paper_figure=2 if name=='kitten' else 4,available_stages=['c: final PolyCube geometry','d: final mapped surface with exact indexed correspondence and per-corner UV'],missing_stages=['a: initial/non-monotone chart labelling and turning-point annotations','b: final discrete/all-monotone chart state before geometric construction; final output is remeshed and cannot establish this intermediate state'],source_matching='Same named author result, same published chart count and same distinctive PolyCube and surface structure. Camera adjusted by rigid rotation; image-level exact screenshot identity is not claimed.',transforms=trans,display_normalization='Uniform independent height=2.4 for domain and surface because source units differ; within-model aspect ratios and all original face/vertex data are unchanged.',uv_grid=dict(source='Exact integer isolines of author per-corner OBJ texture coordinates, barycentrically interpolated on the unchanged triangles; true chart boundary edges included.',spacing=1,segments=segments,ribbon_width=.0015,surface_normal_lift=.00025,limitation='A narrow geometric overlay visualizes existing UV lines; original mapped surface geometry is unchanged. This is not a new parameterization solve.'),objects=groupaudit,size=2048)
    dump(out/'source/validation.json',validation);dump(out/'source/transforms.json',trans)
    # This portable converter and helper are already beside the local originals.
