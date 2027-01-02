"""Create original 3D mathematical companions for textbook Figure 15.3.

The sphere and arrow geometry is procedural. Matrices are explicitly
defined below and recorded in matrices.json; no illustration is traced.
"""
from pathlib import Path
import json,math,shutil
import numpy as np
SCRIPT=Path(__file__).resolve()
OUT=SCRIPT.parent.parent
SRC=OUT/'source';MOD=OUT/'models'
SRC.mkdir(parents=True,exist_ok=True);MOD.mkdir(exist_ok=True)
if SCRIPT!=(SRC/'build_scene.py').resolve():shutil.copy2(SCRIPT,SRC/'build_scene.py')
M=np.array([np.eye(3),np.diag([2.,1.,.5]),np.eye(3)*.28,np.diag([-1.,1.,1.])])
names=['原球：单位阵 I','保体积：diag(2,1,1/2)','保角缩小：0.28 I','等距反向：diag(-1,1,1)']
formulas=['I','diag(2, 1, 0.5)','0.28 I','diag(-1, 1, 1)']
colors={'sphere_cages':'#f8db88','directed_x':'#d58372','directed_y':'#6fa88b','directed_z':'#7eabd0'}

def outward(v,f):
    f=np.asarray(f,int)
    normal=np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]])
    flip=np.einsum('ij,ij->i',normal,v[f].mean(1))<0
    f[flip]=f[flip][:,[0,2,1]]
    return f

def sphere(nlat=24,nlon=48):
    v=[[0.,0.,1.]]
    for j in range(1,nlat):
        theta=math.pi*j/nlat
        for k in range(nlon):
            phi=2*math.pi*k/nlon;v.append([math.sin(theta)*math.cos(phi),math.sin(theta)*math.sin(phi),math.cos(theta)])
    south=len(v);v.append([0.,0.,-1.]);f=[]
    for k in range(nlon):f.append([0,1+k,1+(k+1)%nlon])
    for j in range(nlat-2):
        a=1+j*nlon;b=a+nlon
        for k in range(nlon):
            kk=(k+1)%nlon;f.extend([[a+k,b+k,b+kk],[a+k,b+kk,a+kk]])
    a=1+(nlat-2)*nlon
    for k in range(nlon):f.append([a+k,south,a+(k+1)%nlon])
    v=np.array(v);return v,outward(v,f)

V,F=sphere()
P=np.einsum('kij,nj->kni',M,V)

def volume(v,f):return float(np.einsum('ij,ij->i',v[f[:,0]],np.cross(v[f[:,1]],v[f[:,2]])).sum()/6)
v0=volume(V,F);assert v0>0
det=np.linalg.det(M);signed=np.array([volume(p,F) for p in P]);ratio=signed/v0
assert np.allclose(ratio,det,atol=1e-12,rtol=1e-12)
expected=np.array([1,1,.28**3,-1]);assert np.allclose(det,expected)
axis_ends=np.einsum('kij,nj->kni',M,np.eye(3)*1.4)
triple=np.array([np.linalg.det(e.T) for e in axis_ends])/(1.4**3)
assert np.allclose(triple,det,atol=1e-14)

def tube_curve(curve,r=.009,sides=8):
    # All curves are planar circles; use radial direction and plane normal.
    center=curve.mean(0);radial=curve-center;radial/=np.linalg.norm(radial,axis=1)[:,None]
    normal=np.cross(radial[0],radial[1]);normal/=np.linalg.norm(normal)
    v=[];f=[]
    for p,a in zip(curve,radial):
        for k in range(sides):v.append(p+r*(a*math.cos(k*2*math.pi/sides)+normal*math.sin(k*2*math.pi/sides)))
    for i in range(len(curve)):
        ii=(i+1)%len(curve)
        for k in range(sides):
            kk=(k+1)%sides;a=i*sides+k;b=ii*sides+k;c=ii*sides+kk;d=i*sides+kk
            f.extend([[a,b,c],[a,c,d]])
    return np.asarray(v),np.asarray(f)

def arrow(axis,sides=16):
    # Every vertex of the shaft/cone is transformed with A, including thickness.
    direction=np.eye(3)[axis];e=np.eye(3)[(axis+1)%3];g=np.cross(direction,e)
    v=[];f=[]
    # Shaft from the center to 1.18, arrow cone to 1.4; all positive axes.
    rings=[(0.,.022),(1.18,.022),(1.18,.072)]
    for x,r in rings:
        for k in range(sides):v.append(x*direction+r*(e*math.cos(k*2*math.pi/sides)+g*math.sin(k*2*math.pi/sides)))
    origin=len(v);v.append(np.zeros(3));tip=len(v);v.append(1.4*direction)
    for k in range(sides):
        kk=(k+1)%sides
        f.extend([[k,kk,sides+kk],[k,sides+kk,sides+k],
                  [sides+k,sides+kk,2*sides+kk],[sides+k,2*sides+kk,2*sides+k],
                  [2*sides+k,2*sides+kk,tip],[origin,kk,k]])
    # Tube construction follows a right-handed (direction,e,g) basis.
    return np.asarray(v),np.asarray(f)

angle=np.arange(96)*2*math.pi/96
cages=[]
for latitude in [-math.pi/4,0,math.pi/4]:
    r=math.cos(latitude);cages.append(tube_curve(np.c_[r*np.cos(angle),r*np.sin(angle),np.full(96,math.sin(latitude))]))
for meridian in [0,math.pi/4,math.pi/2,3*math.pi/4]:
    cages.append(tube_curve(np.c_[np.cos(angle)*math.cos(meridian),np.cos(angle)*math.sin(meridian),np.sin(angle)]))

yaw=.45;pitch=-.4;scale=.72
right=np.array([math.cos(yaw),math.sin(yaw),0.])
back=np.array([math.sin(yaw)*math.cos(pitch),-math.cos(yaw)*math.cos(pitch),-math.sin(pitch)])
up=np.cross(back,right)
translations=np.array([-4.5,-1.5,1.5,4.5])[:,None]*right
parts={k:[] for k in colors}
def add(kind,v,f,i):
    transformed=(v@M[i].T)*scale+translations[i]
    # Reflection flips mathematical orientation; flip only render triangles to
    # maintain outward shading. The original sphere indices remain unchanged.
    render_faces=f[:,[0,2,1]] if det[i]<0 else f
    parts[kind].append((transformed,render_faces))
for i in range(4):
    for v,f in cages:add('sphere_cages',v,f,i)
    for a,kind in enumerate(['directed_x','directed_y','directed_z']):
        v,f=arrow(a);add(kind,v,f,i)

np.savez_compressed(SRC/'sphere-and-linear-images.npz',vertices=V,faces=F,matrices=M,transformed_vertices=P,
                    source_axis_endpoints=np.eye(3)*1.4,transformed_axis_endpoints=axis_ends,
                    display_scale=scale,display_translations=translations,
                    display_vertices=P*scale+translations[:,None,:])
matrix_info=[]
for i in range(4):
    matrix_info.append(dict(stage=i,title=names[i],formula=formulas[i],matrix=M[i].tolist(),
        singular_values=np.linalg.svd(M[i],compute_uv=False).tolist(),determinant=float(det[i]),
        signed_mesh_volume=float(signed[i]),signed_volume_ratio=float(ratio[i]),
        positive_oriented_axis_triple_product_ratio=float(triple[i]),
        display_scale=scale,display_translation=translations[i].tolist(),magnification=1))
(SRC/'matrices.json').write_text(json.dumps(matrix_info,ensure_ascii=False,indent=2)+'\n',encoding='utf8')

models={};objects=[];materials={};world={};errors=[]
for kind,arr in parts.items():
    vv=[];ff=[];offset=0
    for v,f in arr:vv.append(v);ff.append(f+offset);offset+=len(v)
    v=np.concatenate(vv);f=np.concatenate(ff);world[kind]=(v,f)
    (MOD/(kind+'.json')).write_text(json.dumps({'vertices':v.tolist(),'triIndices':f.ravel().tolist()},separators=(',',':'))+'\n',encoding='utf8')
    lo=v.min(0);hi=v.max(0);origin=np.array([(lo[0]+hi[0])/2,(lo[1]+hi[1])/2,lo[2]])
    height=float(hi[2]-lo[2]);position=[float(origin[0]),float(origin[2]),float(-origin[1])]
    restored=(v-origin)*height/(hi[2]-lo[2])+np.array([position[0],-position[2],position[1]])
    errors.append(float(abs(restored-v).max()))
    models[kind]=dict(file=kind+'.json',faces=len(f))
    objects.append(dict(kind=kind,name={'sphere_cages':'四阶段球面与椭球面：缎金经纬线笼','directed_x':'红色有向轴：X 及其像',
        'directed_y':'绿色有向轴：Y 及其像','directed_z':'蓝色有向轴：Z 及其像'}[kind],faces=len(f),
        position=position,height=height,scale=1,yaw=0,visible=True,wire=False,smooth=True,normalFilter=0,
        normalBlend=0,shadowReach=0,cast=True,width=.6,opacity=.3,coatRough=.23))
    materials[kind]=dict(color=colors[kind],ink='#39280e',rough=.37,spec=.86,metal=.015,coat=.48,coatRough=.23)
    if kind!='sphere_cages':materials[kind].update(rough=.42,spec=.5,metal=0,coat=.25)
project=dict(figure='15.3',title='局部线性变换：保体积、保角缩小与等距反向',file='fig_15_3_linear_distortion_3d',
    objects=objects,models=models,aspect=4.6,ground=-.9,ortho=True,roll=0,fov=31,
    camera=dict(pan=[0,0,0],distance=2.65,yaw=yaw,pitch=pitch),render=dict(tone='satin',materials=materials))
project['global']=dict(cyclesSamples=128,samples=32,res=1,size=2048,textbook=True,paper=True)
# Keep semantic overrides in the original-palette cache as well.
for o in project['objects']:
    o.update(project.get('render',{}).get('materials',{}).get(o['kind'],{}))
project.setdefault('global',{}).update(project.get('render',{}).get('global',{}))
(OUT/'project.json').write_text(json.dumps(project,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
edges=np.sort(np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]),axis=1)
unique,counts=np.unique(edges,axis=0,return_counts=True)
normal=np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]])
assert np.all(counts==2) and len(V)-len(unique)+len(F)==2
assert np.all(np.einsum('ij,ij->i',normal,V[F].mean(1))>0)
checks=dict(figure='15.3',original_geometry=True,third_party_meshes=False,
    source_sphere_vertices=len(V),source_sphere_faces=len(F),closed_manifold=bool(np.all(counts==2)),euler_characteristic=2,
    sphere_radius_max_error=float(abs(np.linalg.norm(V,axis=1)-1).max()),source_signed_polyhedral_volume=v0,
    exact_analytic_sphere_volume=4*math.pi/3,matrices=matrix_info,
    volume_ratio_error=float(abs(ratio-det).max()),direction_triple_product_error=float(abs(triple-det).max()),
    maximum_loader_roundtrip_error=max(errors),object_count=len(objects),render_triangle_count=sum(x['faces'] for x in models.values()),
    all_stages_share_display_scale=True,stage2_magnification=1,stage2_radius_ratio=.28,
    render_cages='Three latitude circles and four meridian great circles, thickened as 3D tubes; full closed sphere mesh preserved in source',
    coordinate_convention='Native Z-up; workbench position [worldX,worldZ,-worldY]; independent loader normalization exactly undone',
    mathematical_specification='matrices.json; explicit matrices in this script',
    backend_rendering_verified=False)
(SRC/'validation.json').write_text(json.dumps(checks,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
anchors=[]
for i in range(4):
    anchors.append(dict(stage=i,title=names[i],center_world_z_up=translations[i].tolist(),
        center_screen_xy=(translations[i]@np.stack([right,up]).T).tolist(),
        arrow_tip_world_z_up=(axis_ends[i]*scale+translations[i]).tolist(),
        arrow_tip_screen_xy=((axis_ends[i]*scale+translations[i])@np.stack([right,up]).T).tolist()))
(SRC/'annotation-anchors.json').write_text(json.dumps(anchors,ensure_ascii=False,indent=2)+'\n',encoding='utf8')

print(json.dumps({k:checks[k] for k in ['object_count','render_triangle_count','volume_ratio_error','direction_triple_product_error','maximum_loader_roundtrip_error']},indent=2))
