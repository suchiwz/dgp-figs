"""Prepare the verified PolyCut Kitten pair for the official DGP workbench.

This converter changes coordinates only by recorded similarities and a proper
axis rotation. It does not decimate, smooth, remesh, voxelize or recompute PolyCut.
"""
from pathlib import Path
import argparse,sys,json,hashlib,shutil,platform
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

EXPECTED={'kitten_param.obj':'7c5bc9b471afb0a2fcd67f4bdbfdbdc5aae612902da14730a801a76de5c97468','kitten_poly.obj':'ebe1dd35dc98d8b57c3e9ddd1c74d41736ce3c1a7d0ddc256a681179144c81a9'}
ap=argparse.ArgumentParser(description=__doc__)
ap.add_argument('--source-dir',type=Path,default=Path(__file__).resolve().parents[3]/'source/polycut')
ap.add_argument('--output',type=Path,default=Path(__file__).resolve().parent.parent)
ap.add_argument('--studio-root',type=Path,default=None,help='Optional override for an official repository preset')
args=ap.parse_args();out=args.output.resolve();src=args.source_dir.resolve();studio=args.studio_root.resolve() if args.studio_root else None
(out/'source').mkdir(parents=True,exist_ok=True);(out/'models').mkdir(exist_ok=True)
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def dump(path,value):path.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def obj(path):
 v=[];f=[]
 for line in path.read_text(encoding='utf8').splitlines():
  s=line.split()
  if s and s[0]=='v':v.append(list(map(float,s[1:4])))
  if s and s[0]=='f':
   face=[int(x.split('/')[0])-1 for x in s[1:]]
   assert len(face)==3,'Unexpected n-gon; do not silently triangulate author results'
   f.append(face)
 return np.array(v,dtype=np.float64),np.array(f,dtype=np.int64)
for name,expected in EXPECTED.items():
 p=src/name;assert sha(p)==expected,(name,'source hash differs from independently verified prior result')
 dest=out/'source'/name
 assert p.is_file()
v,f=obj(src/'kitten_param.obj');p,g=obj(src/'kitten_poly.obj')
assert v.shape==p.shape==(29399,3) and f.shape==g.shape==(58798,3)
assert np.all(np.any(np.stack([np.all(f==np.roll(g,k,axis=1),axis=1) for k in range(3)]),axis=0))
for verts,faces in [(v,f),(p,g)]:
 assert np.isfinite(verts).all() and faces.min()==0 and faces.max()==len(verts)-1
edges=np.sort(np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),axis=1)
ue,ei,ec=np.unique(edges,axis=0,return_inverse=True,return_counts=True)
assert np.all(ec==2)
chi=len(v)-len(ue)+len(f);assert chi==0
cross=np.cross(p[g[:,1]]-p[g[:,0]],p[g[:,2]]-p[g[:,0]])
area2=np.linalg.norm(cross,axis=1);assert np.all(area2>0)
n=cross/area2[:,None];axis=np.argmax(abs(n),axis=1)
signed=axis*2+(n[np.arange(len(n)),axis]<0)
incident=np.tile(np.arange(len(f)),3)[np.argsort(ei)].reshape(-1,2)
same=signed[incident[:,0]]==signed[incident[:,1]]
adj=coo_matrix((np.ones(same.sum()*2),(np.r_[incident[same,0],incident[same,1]],np.r_[incident[same,1],incident[same,0]])),shape=(len(f),len(f)))
num_charts,chart_ids=connected_components(adj);assert num_charts==16

# Source OBJs are Y-up. Domain coordinates are parametric grid units; surface
# coordinates have an unrelated scale. Retain the earlier textbook display
# convention: both heights 2.4, using a uniform similarity per source mesh.
# This is NOT an assertion that the author map preserves physical size.
height=2.4;yaw=-.35;pitch=-.12;right=np.array([np.cos(yaw),0.,-np.sin(yaw)])
world=[];transforms=[]
for name,q,side in [('kitten_param.obj',v,-1),('kitten_poly.obj',p,1)]:
 c=(q.min(0)+q.max(0))*.5;scale=height/np.ptp(q[:,1]);offset=right*(side*1.32)+np.array([0.,height/2,0.])
 w=(q-c)*scale+offset;world.append(w)
 transforms.append(dict(file=name,source_bbox_min=q.min(0).tolist(),source_bbox_max=q.max(0).tolist(),source_up_axis='Y',source_units='unspecified author surface units' if side<0 else 'author parametric grid units; not physical units',source_center=c.tolist(),uniform_scale=float(scale),rotation_source_to_world=np.eye(3).tolist(),translation_source_to_world=(offset-c*scale).tolist(),display_height=height,screen_side='left' if side<0 else 'right'))
world=np.vstack(world);fullfaces=np.vstack([f,g+len(v)]);face_axis=np.tile(axis,2)
# Proper rotation from workbench world Y-up to its required raw Z-up storage:
# raw = (world.x, -world.z, world.y), determinant +1.
raw=world[:,[0,2,1]]*np.array([1,-1,1])
models={};objects=[];groups=[]
if studio:
 presets=json.loads((studio/'WebUI/presets.json').read_text(encoding='utf8'));satin=next(x for x in presets['library'] if x['id']=='satin')
else:
 satin=json.loads((Path(__file__).resolve().parent/'render-preset.json').read_text(encoding='utf8'))
base={k:satin['byKind']['100'][k] for k in ['color','ink','rough','spec','metal','coat']}
materials={};mapping_arrays={}
names=['x','y','z'];colors=['#6BAEAA','#CD927D',base['color']]
for k in range(3):
 ids=np.flatnonzero(face_axis==k);faces=fullfaces[ids];used,inv=np.unique(faces,return_inverse=True);verts=raw[used];faces_local=inv.reshape(-1,3)
 name=f'kitten-pair-axis-{names[k]}.json';kind=f'ch15_kitten_axis_{names[k]}'
 data=dict(vertices=verts.tolist(),triIndices=faces_local.ravel().tolist())
 (out/'models'/name).write_text(json.dumps(data,separators=(',',':'))+'\n',encoding='utf8')
 lo,hi=verts.min(0),verts.max(0);span=float(hi[2]-lo[2]);center=(lo+hi)/2
 # Exact inverse of draw.js normalization, and of scripts/studio/project.py.
 position=np.array([center[0],lo[2],-center[1]])
 loaded=np.column_stack([verts[:,0]-center[0],verts[:,2]-lo[2],center[1]-verts[:,1]])/span
 reconstructed=loaded*span+position
 err=float(np.max(abs(reconstructed-world[used])));assert err<1e-13
 objects.append(dict(kind=kind,name=f'{names[k].upper()} 轴对应面片（两模型）',faces=len(faces),position=position.tolist(),height=span,scale=1,yaw=0,visible=True,wire=False,smooth=False,normalFilter=0,normalBlend=0,shadowReach=0,cast=True,width=.75,opacity=.22,coatRough=.23))
 models[kind]=dict(file=name,faces=len(faces))
 materials[kind]={**base,'color':colors[k],'ink':'#3C3A37','coatRough':.23,'matId':'satin'}
 groups.append(dict(kind=kind,axis=names[k],color=colors[k],source_signed_labels=[2*k,2*k+1],faces=len(faces),vertices=len(used),loader_compensation_position=position.tolist(),loader_compensation_height=span,loader_world_max_error=err,model_sha256=sha(out/'models'/name)))
 mapping_arrays[kind+'_source_vertices']=used
 mapping_arrays[kind+'_source_faces']=ids
mapping_arrays.update(source_surface_vertices=v,source_polycube_vertices=p,surface_faces=f,polycube_faces=g,source_signed_labels=signed,source_chart_ids=chart_ids)
np.savez_compressed(out/'source/correspondence.npz',**mapping_arrays)
pan=np.array([0.,1.2,0.]);elev=-pitch;up=np.array([-np.sin(yaw)*np.sin(elev),np.cos(elev),-np.cos(yaw)*np.sin(elev)])
projection=(world-pan)@np.stack([right,up]).T
distance=3.10;aspect=1.9;limits=np.array([distance*aspect/2,distance/2]);assert np.all(abs(projection).max(0)<limits)
project=dict(figure='15.10',title='Kitten 的边界面片与 Polycube 域',file='fig_15_10_kitten_polycube',objects=objects,aspect=aspect,ground=0,ortho=True,roll=0,fov=31,camera=dict(pan=pan.tolist(),distance=distance,yaw=yaw,pitch=pitch),models=models,render={'tone':'satin','global':satin['light'],'materials':materials},**{'global':dict(cyclesSamples=128,samples=32,res=1,size=2048,textbook=True,paper=True)})
for item in project['objects']:
    item.update(project.get('render',{}).get('materials',{}).get(item['kind'],{}))
project.setdefault('global',{}).update(project.get('render',{}).get('global',{}))
dump(out/'project.json',project)
qa=dict(figure='15.10',source_file_sha256=EXPECTED,source_vertices_per_mesh=len(v),source_triangles_per_mesh=len(f),identical_indexed_faces_up_to_cyclic_rotation=True,source_closed_two_manifold=True,euler_characteristic=chi,genus=1,axis_charts=num_charts,zero_area_polycube_faces=int((area2==0).sum()),no_geometry_edit='No decimation, voxelization, smoothing, snapping, algorithm re-solve or nonuniform scale.',normal_color_semantics='Classify each paired face by the dominant axis of its actual author PolyCube normal. Transfer the same face class to the corresponding curved surface; do not classify by the curved face normal.',raw_rotation_world_to_storage=[[1,0,0],[0,0,-1],[0,1,0]],source_to_world=transforms,object_groups=groups,total_render_triangles=sum(o['faces'] for o in objects),official_object_limit_pass=len(objects)<=5,projected_bounds_relative_camera=[projection.min(0).tolist(),projection.max(0).tolist()],camera_frame_half_extents=limits.tolist(),camera_fit_pass=True,dependencies=dict(python=platform.python_version(),numpy=np.__version__),studio_snapshot='b4e2c6b41af35e8fd9428ad3370cfa8389c6a533',project_sha256=sha(out/'project.json'))
assert qa['total_render_triangles']==2*len(f)
dump(out/'source/validation.json',qa)
dump(out/'source/transforms.json',dict(source_to_world=transforms,raw_rotation_world_to_storage=qa['raw_rotation_world_to_storage'],objects=groups))
this=Path(__file__).resolve();copy=out/'source/convert.py'
if this!=copy:shutil.copy2(this,copy)
print(json.dumps({'figure':'15.10','objects':len(objects),'faces':qa['total_render_triangles'],'max_loader_error':max(x['loader_world_max_error'] for x in groups),'projected_bounds':qa['projected_bounds_relative_camera'],'project':str(out/'project.json')},indent=2))
