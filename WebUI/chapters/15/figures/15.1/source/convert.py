"""Package the validated G6 duck2 map for the official DGP figure workbench.

This converter never solves a new map, remeshes the duck, or changes face IDs.
Run from this figure directory: python source/convert.py
Inputs are read only from the directory containing this script.
"""
from pathlib import Path
import hashlib,json,math
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

SRC=Path(__file__).resolve().parent
OUT=SRC.parent
MOD=OUT/'models'
MOD.mkdir(parents=True,exist_ok=True)

data=np.load(SRC/'g6-duck2-volume-map.npz')
p,q,t,f=[data[k] for k in ['source','target','tets','faces']]
n=np.cross(q[f[:,1]]-q[f[:,0]],q[f[:,2]]-q[f[:,0]])
axes=abs(n).argmax(1)
centers=q[f].mean(1)
labels=2*axes+(centers[np.arange(len(f)),axes]>0)
face_names=['-X','+X','-Y','+Y','-Z','+Z']
colors={'axis_x_gold':'#f8db88','axis_y_red':'#d69c8e','axis_z_green':'#6cc2bf',
        'cut_interior':'#b1ada6','mesh_edges':'#584936'}
report={'figure':'15.1','source_vertices':len(p),'source_tetrahedra':len(t),
        'boundary_faces':len(f),'face_id_rule':'2 * axis + (target plane coordinate > 0)',
        'six_ids_unchanged':True,'color_semantics':'same color identifies the two opposite faces of one coordinate axis',
        'boundary_partition':[]}
for lab in range(6):
    ff=f[labels==lab]; vs=np.unique(ff)
    ee,c=np.unique(np.sort(np.concatenate([ff[:,[0,1]],ff[:,[1,2]],ff[:,[2,0]]]),axis=1),axis=0,return_counts=True)
    adj=coo_matrix((np.ones(len(ee)),(np.searchsorted(vs,ee[:,0]),np.searchsorted(vs,ee[:,1]))),shape=(len(vs),)*2)
    components=connected_components(adj,directed=False)[0]
    area=np.linalg.norm(n[labels==lab],axis=1).sum()/2
    euler=len(vs)-len(ee)+len(ff)
    assert components==1 and euler==1 and abs(area-1)<1e-10
    report['boundary_partition'].append(dict(id=lab,direction=face_names[lab],triangles=len(ff),components=components,euler=euler,target_area=float(area)))
den=np.linalg.det(p[t[:,1:]]-p[t[:,0,None]])
num=np.linalg.det(q[t[:,1:]]-q[t[:,0,None]])
report.update(min_detJ=float((num/den).min()),nonpositive=int(sum(num/den<=0)),
              mapped_volume=float(abs(num).sum()/6),cube_plane_error=float(np.ptp(q[f],axis=1)[np.arange(len(f)),axes].max()))
assert report['nonpositive']==0 and report['cube_plane_error']==0
np.savez_compressed(SRC/'face-correspondence.npz',source_faces=f,target_faces=f,face_id=labels,axis=axes,
                    target_face_centers=centers,source_vertex_ids=np.arange(len(p)))
boundary=np.unique(f)
np.savetxt(SRC/'G6_duck2_pc-recovered.txt',np.column_stack([boundary,q[boundary]]),fmt=['%d','%.17g','%.17g','%.17g'])

# Physical coordinates remain native Z-up. Workbench positions are Y-up.
yaw=.85; pitch=-.5
back=np.array([math.sin(yaw)*math.cos(pitch),-math.cos(yaw)*math.cos(pitch),-math.sin(pitch)])
right=np.array([math.cos(yaw),math.sin(yaw),0.])
up=np.cross(back,right)
unit_p=(p-(p.min(0)+p.max(0))/2)*(2.05/np.ptp(p,axis=0)[2])
unit_p[:,2]-=unit_p[:,2].min()
cube_side=1.42
unit_q=(q+.5)*cube_side;unit_q[:,:2]-=cube_side/2
# World translations along screen-right keep all stages on one horizontal row.
offsets=[-3.0,0.,3.15]
left=unit_p+offsets[0]*right
middle=unit_p+offsets[1]*right
cube=unit_q+offsets[2]*right
parts={k:[] for k in colors}
def add(kind,v,tri):
    ids,inverse=np.unique(np.asarray(tri).ravel(),return_inverse=True)
    parts[kind].append((np.asarray(v)[ids],inverse.reshape(-1,3)))

# Excise the same lower front corner as the scientifically revised figure.
centered=unit_p.copy(); centered[:,2]-=np.ptp(unit_p,axis=0)[2]/2
cc=centered[t].mean(1)
keep=~((cc[:,0]>0)&(cc[:,1]<0)&(cc[:,2]<0))
tt=t[keep]
allf=np.concatenate([tt[:,[0,2,1]],tt[:,[0,1,3]],tt[:,[0,3,2]],tt[:,[1,2,3]]])
_,ix,c=np.unique(np.sort(allf,axis=1),axis=0,return_index=True,return_counts=True)
cut=allf[ix[c==1]].copy()
# Ensure outward winding with respect to the retained parent tetrahedron.
owner=np.tile(np.arange(len(tt)),4)[ix[c==1]]
cross=np.cross(left[cut[:,1]]-left[cut[:,0]],left[cut[:,2]]-left[cut[:,0]])
inside=left[tt[owner]].mean(1)-left[cut].mean(1)
flip=np.einsum('ij,ij->i',cross,inside)>0
cut[flip]=cut[flip][:,[0,2,1]]
source_set={tuple(z) for z in np.sort(f,axis=1)}
outer=np.array([tuple(z) in source_set for z in np.sort(cut,axis=1)])
add('axis_x_gold',left,cut[outer]); add('cut_interior',left,cut[~outer])
for axis,kind in enumerate(['axis_x_gold','axis_y_red','axis_z_green']):
    add(kind,middle,f[axes==axis]);add(kind,cube,f[axes==axis])
np.savez_compressed(SRC/'cutaway-selection.npz',kept_tet_ids=np.flatnonzero(keep),exposed_faces=cut,original_exterior=outer)
report['cutaway']={'retained_tetrahedra':len(tt),'removed_tetrahedra':int(sum(~keep)),
                  'exterior_faces':int(sum(outer)),'interior_exposed_faces':int(sum(~outer)),
                  'operation':'remove whole tetrahedra by the sign of their centroids; no invented cross-section triangles'}

def tubes(v,edges,radius):
    verts=[];tris=[]
    for a,b in edges:
        delta=v[b]-v[a];direction=delta/np.linalg.norm(delta)
        ref=np.eye(3)[abs(direction).argmin()]
        e=np.cross(direction,ref);e/=np.linalg.norm(e);g=np.cross(direction,e)
        ring=np.array([e*math.cos(k*math.pi/3)+g*math.sin(k*math.pi/3) for k in range(6)])*radius
        start=len(verts); verts.extend(v[a]+ring);verts.extend(v[b]+ring)
        for k in range(6):
            j=(k+1)%6;tris.extend([[start+k,start+j,start+6+j],[start+k,start+6+j,start+6+k]])
    return np.asarray(verts),np.asarray(tris)
edge=np.unique(np.sort(np.concatenate([cut[:,[0,1]],cut[:,[1,2]],cut[:,[2,0]]]),axis=1),axis=0)
ev,et=tubes(left,edge,.0017);add('mesh_edges',ev,et)
# Chart seams are true boundary edges of the six source charts, not heuristic stripes.
seams=[]
for lab in range(6):
    ff=f[labels==lab]
    ee,count=np.unique(np.sort(np.concatenate([ff[:,[0,1]],ff[:,[1,2]],ff[:,[2,0]]]),axis=1),axis=0,return_counts=True)
    seams.extend(ee[count==1])
seams=np.unique(seams,axis=0)
for v,r in [(middle,.0024),(cube,.0022)]:
    ev,et=tubes(v,seams,r);add('mesh_edges',ev,et)

models={};objects=[];materials={};roundtrip=[]
for kind,arr in parts.items():
    vv=[];ff=[];offset=0
    for v,tri in arr:vv.append(v);ff.append(tri+offset);offset+=len(v)
    v=np.concatenate(vv);tri=np.concatenate(ff)
    mesh={'vertices':v.tolist(),'triIndices':tri.ravel().tolist()}
    (MOD/(kind+'.json')).write_text(json.dumps(mesh,separators=(',',':'))+'\n',encoding='utf8')
    lo=v.min(0);hi=v.max(0);ctr=np.array([(lo[0]+hi[0])/2,(lo[1]+hi[1])/2,lo[2]])
    h=float(hi[2]-lo[2]);position=[float(ctr[0]),float(ctr[2]),float(-ctr[1])]
    restored=(v-ctr)*h/(hi[2]-lo[2])+np.array([position[0],-position[2],position[1]])
    roundtrip.append(float(abs(restored-v).max()))
    models[kind]={'file':kind+'.json','faces':len(tri)}
    objects.append(dict(kind=kind,name={'axis_x_gold':'金色：±X 面及剖视外表面','axis_y_red':'红色：±Y 面',
        'axis_z_green':'绿色：±Z 面','cut_interior':'体网格剖面','mesh_edges':'真实网格边与面区边界'}[kind],
        faces=len(tri),position=position,height=h,scale=1,yaw=0,visible=True,wire=False,
        smooth=False,normalFilter=0,normalBlend=0,shadowReach=0,cast=True,width=.7,opacity=.35,coatRough=.23))
    materials[kind]=dict(color=colors[kind],ink='#39280e',rough=.37,spec=.86,metal=.015,coat=.48,coatRough=.23)
    if kind=='mesh_edges':materials[kind].update(rough=.6,spec=.1,metal=0,coat=0)
    if kind=='cut_interior':materials[kind].update(rough=.5,spec=.35,metal=0,coat=.12)
project=dict(figure='15.1',title='小鸭的体网格与立方体边界对应',file='fig_15_1_duck_volume_map',objects=objects,
             models=models,aspect=3.7,ground=-.008,ortho=True,roll=0,fov=31,
             camera=dict(pan=[0,.96,0],distance=2.8,yaw=yaw,pitch=pitch),
             render=dict(tone='satin',materials=materials))
project['global']=dict(cyclesSamples=128,samples=32,res=1,size=2048,textbook=True,paper=True)
for item in project['objects']:
    item.update(project.get('render',{}).get('materials',{}).get(item['kind'],{}))
project.setdefault('global',{}).update(project.get('render',{}).get('global',{}))
(OUT/'project.json').write_text(json.dumps(project,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
report['loader_roundtrip_max_error']=max(roundtrip)
report['objects']=len(objects);report['total_render_triangles']=sum(m['faces'] for m in models.values())
report['coordinate_convention']={'source':'Z-up unchanged','project_position':'[world X, world Z, -world Y]',
    'loader_compensation':'height equals merged mesh Z extent; position restores each mesh bounding-box center and Z minimum',
    'yaw_radians':yaw,'pitch_radians':pitch,'camera_back_native_z_up':back.tolist(),
    'camera_right_native_z_up':right.tolist(),'visible_cube_faces':['+X','-Y','+Z']}
report['source_sha256']=hashlib.sha256((SRC/'g6-duck2-volume-map.npz').read_bytes()).hexdigest()
(SRC/'validation.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
# Positions for vector direction annotations: exact face centers in
# native world and screen coordinates; these are not baked into model geometry.
pan=np.array([0,0,.96])
annotations=[]
for lab in range(6):
    a=lab//2;sign=-1 if lab%2==0 else 1;center=offsets[2]*right+np.array([0,0,cube_side/2]);center[a]+=sign*cube_side/2
    annotations.append(dict(id=lab,direction=face_names[lab],color=colors[['axis_x_gold','axis_y_red','axis_z_green'][a]],
        visible=bool(sign*back[a]>0),world_z_up=center.tolist(),screen_xy=((center-pan)@np.stack([right,up]).T).tolist()))
(SRC/'annotation-anchors.json').write_text(json.dumps(annotations,indent=2)+'\n',encoding='utf8')

print(json.dumps({'objects':len(objects),'models':models,'min_detJ':report['min_detJ'],'roundtrip':max(roundtrip)},indent=2))
