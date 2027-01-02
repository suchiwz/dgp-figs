"""Original cubic Bezier volume -> dgp-figs figure 15.2 (NumPy only).

Run from a figure directory:
    python source/generate.py --figure-dir .
No downloaded geometry, image tracing, or rendering is used here.
"""
from pathlib import Path
import argparse
import hashlib
import itertools
import json
import math
import shutil
import numpy as np


def write_json(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def grid(n):
    q = np.array(list(itertools.product(np.linspace(-1, 1, n + 1), repeat=3)))
    ids = np.arange(len(q)).reshape((n + 1,) * 3)
    h = []
    for i, j, k in itertools.product(range(n), repeat=3):
        h.append([ids[i,j,k], ids[i+1,j,k], ids[i+1,j+1,k], ids[i,j+1,k],
                  ids[i,j,k+1], ids[i+1,j,k+1], ids[i+1,j+1,k+1], ids[i,j+1,k+1]])
    return q, np.array(h)


def boundary(h):
    table = {}
    for cell in h:
        for face in [[0,3,2,1], [4,5,6,7], [0,1,5,4], [1,2,6,5], [2,3,7,6], [3,0,4,7]]:
            ids = tuple(cell[face]); key = tuple(sorted(ids))
            table[key] = None if key in table else ids
    return np.array([f for f in table.values() if f is not None])


def compact_surface(v, quads):
    used, inv = np.unique(quads, return_inverse=True)
    f = inv.reshape(-1, 4)
    return v[used], np.concatenate([f[:, [0,1,2]], f[:, [0,2,3]]])


def bernstein(t, degree):
    return np.array([math.comb(degree, i) * t**i * (1-t)**(degree-i) for i in range(degree+1)]).T


def evaluate(q, cp):
    b = [bernstein((q[:,k]+1)/2, 3) for k in range(3)]
    f = np.einsum('ni,nj,nk,ijkd->nd', *b, cp)
    deriv = []
    for axis in range(3):
        c = bernstein((q[:,axis]+1)/2, 2)
        db = 1.5 * (np.pad(c, ((0,0),(1,0))) - np.pad(c, ((0,0),(0,1))))
        factors = b.copy(); factors[axis] = db
        deriv.append(np.einsum('ni,nj,nk,ijkd->nd', *factors, cp))
    return f, np.stack(deriv, axis=-1)


def make_sphere(center, radius, segments=12, latitude=8):
    vv = [[0,0,radius]]
    for j in range(1, latitude):
        phi = math.pi*j/latitude
        vv.extend([[radius*math.sin(phi)*math.cos(2*math.pi*i/segments),
                    radius*math.sin(phi)*math.sin(2*math.pi*i/segments), radius*math.cos(phi)]
                   for i in range(segments)])
    vv.append([0,0,-radius]); bottom = len(vv)-1; ff = []
    for i in range(segments):
        nxt = (i+1)%segments
        ff.append([0, 1+i, 1+nxt])
        for j in range(latitude-2):
            a=1+j*segments+i; b=1+j*segments+nxt; c=a+segments; d=b+segments
            ff.extend([[a,c,d], [a,d,b]])
        a=1+(latitude-2)*segments+i; b=1+(latitude-2)*segments+nxt
        ff.append([bottom,b,a])
    return np.array(vv)+center, np.array(ff)


def make_tube(a, b, radius, segments=12):
    axis=b-a; axis=axis/np.linalg.norm(axis)
    ref=np.eye(3)[np.argmin(abs(axis))]
    u=np.cross(axis,ref); u/=np.linalg.norm(u); v=np.cross(axis,u)
    ring=np.array([radius*(u*math.cos(2*math.pi*i/segments)+v*math.sin(2*math.pi*i/segments)) for i in range(segments)])
    vv=np.concatenate([ring+a, ring+b, a[None], b[None]])
    ff=[]
    for i in range(segments):
        j=(i+1)%segments
        ff.extend([[i,j,j+segments],[i,j+segments,i+segments],
                   [2*segments,j,i],[2*segments+1,i+segments,j+segments]])
    return vv,np.array(ff)


def cage(cp, edges):
    vertices=[]; faces=[]; off=0
    for point in cp:
        v,f=make_sphere(point,.032); vertices.append(v); faces.append(f+off); off+=len(v)
    for a,b in edges:
        v,f=make_tube(cp[a],cp[b],.014); vertices.append(v); faces.append(f+off); off+=len(v)
    return np.concatenate(vertices),np.concatenate(faces)


def obj(path, v, f):
    lines=['# Original analytic geometry; Z-up; dimensionless units.']
    lines.extend('v '+' '.join(format(x,'.17g') for x in row) for row in v)
    lines.extend('f '+' '.join(str(int(i)+1) for i in row) for row in f)
    path.write_text('\n'.join(lines)+'\n',encoding='utf-8')


def mesh_checks(v, f):
    tri=v[f]; area2=np.linalg.norm(np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0]),axis=1)
    edges=np.sort(np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),axis=1)
    counts=np.unique(edges,axis=0,return_counts=True)[1]
    volume=np.einsum('ij,ij->i',tri[:,0],np.cross(tri[:,1],tri[:,2])).sum()/6
    assert np.isfinite(v).all() and f.min()>=0 and f.max()<len(v) and area2.min()>1e-12
    assert np.all(counts==2) and volume>0
    return dict(vertices=len(v),faces=len(f),min_double_area=float(area2.min()),
                indexed_edges_all_incident_to_two_faces=True,oriented_volume_sum=float(volume))


def build(folder, input_npz=None):
    folder=folder.resolve(); source=folder/'source'; models=folder/'models'
    source.mkdir(parents=True,exist_ok=True); models.mkdir(exist_ok=True)
    supplied_hash=None
    if input_npz:
        original=Path(input_npz)
        supplied_hash=hashlib.sha256(original.read_bytes()).hexdigest()
        if original.resolve() != (source/'bezier_volume.npz').resolve():
            shutil.copyfile(original, source/'bezier_volume.npz')
    if (source/'bezier_volume.npz').exists():
        data=np.load(source/'bezier_volume.npz')
        cp=data['control_points']; q=data['sampled_parameters']; v=data['sampled_vertices']; h=data['hexes']
    else:
        base=np.array(list(itertools.product(np.linspace(-1,1,4),repeat=3))).reshape(4,4,4,3)
        u,y,z=np.moveaxis(base,-1,0)
        cp=np.stack([u+.22*y*z+.12*z*z,y+.16*u*u,z+.26*u*u+.08*y*y],axis=-1)
        q,h=grid(18); v,J=evaluate(q,cp)
        np.savez(source/'bezier_volume.npz',control_points=cp,sampled_parameters=q,
                 sampled_vertices=v,hexes=h,jacobian_determinants=np.linalg.det(J))
    calculated,J=evaluate(q,cp)
    assert cp.shape==(4,4,4,3) and np.max(abs(calculated-v))<1e-12
    ids=np.arange(64).reshape(4,4,4); ee=[]
    for p in itertools.product(range(4),repeat=3):
        for axis in range(3):
            nxt=list(p); nxt[axis]+=1
            if nxt[axis]<4: ee.append([ids[p],ids[tuple(nxt)]])
    ee=np.array(ee)
    assert len(ee)==144
    np.savetxt(source/'control_points.csv',np.column_stack([np.arange(64),cp.reshape(-1,3)]),
               delimiter=',',header='index,x,y,z',comments='',fmt=['%d','%.17g','%.17g','%.17g'])
    np.savetxt(source/'control_edges.csv',ee,delimiter=',',header='index_a,index_b',comments='',fmt='%d')
    domain,dh=grid(1)
    geometries={
        'parameter_domain':compact_surface(domain,boundary(dh)),
        'control_cage':cage(cp.reshape(-1,3),ee),
        'bezier_image':compact_surface(v,boundary(h)),
    }
    yaw=.68; pitch=-.36; span=3.2; aspect=3.65; scale=.72
    right=np.array([math.cos(yaw),0,-math.sin(yaw)])
    up=np.array([-math.sin(yaw)*math.sin(pitch),math.cos(pitch),-math.cos(yaw)*math.sin(pitch)])
    frame=np.stack([right,up]); center_x=[-3.65,0,3.65]
    objects=[]; mapping={}; geometry_review={}; panels=[]
    names=['参数域', '64 个控制点与控制网', 'Bézier 体的几何像']
    for i,(stem,(verts,faces)) in enumerate(geometries.items()):
        kind='ch15_bezier_'+stem
        (models/(stem+'.json')).write_text(json.dumps(dict(vertices=verts.tolist(),triIndices=faces.ravel().tolist()),separators=(',',':'))+'\n',encoding='utf-8')
        obj(source/(stem+'.obj'),verts,faces)
        geometry_review[stem]=mesh_checks(verts,faces)
        y_up=verts[:,[0,2,1]]*np.array([1,1,-1])
        origin=(y_up.min(0)+y_up.max(0))/2; origin[1]=y_up[:,1].min()
        projected=y_up@frame.T
        pc=(projected.min(0)+projected.max(0))/2
        offset=right*(center_x[i]-scale*pc[0])+up*(.14-scale*pc[1])
        pos=origin*scale+offset
        height=float(np.ptp(verts[:,2])*scale)
        objects.append(dict(kind=kind,name=names[i],faces=len(faces),position=pos.tolist(),height=height,
                            scale=1,yaw=0,visible=True,wire=False,smooth=(i!=0),normalFilter=0,normalBlend=0,
                            shadowReach=0,cast=True,width=.7,opacity=.2,coatRough=.23))
        mapping[kind]=dict(file=stem+'.json',faces=len(faces))
        projected_scene=projected*scale+offset@frame.T
        limits=np.array([projected_scene.min(0),projected_scene.max(0)])
        panels.append(dict(kind=kind,label=names[i],screen_x_world=center_x[i],
            projected_bounds_world=limits.tolist(),
            bounds_normalized=[float(.5+limits[0,0]/(span*aspect)),float(.5-limits[1,1]/span),
                               float(.5+limits[1,0]/(span*aspect)),float(.5-limits[0,1]/span)],
            label_anchor_normalized=[float(.5+center_x[i]/(span*aspect)),.92],
            source_to_scene_uniform_scale=height/np.ptp(verts[:,2])))
    ground=min(o['position'][1] for o in objects)-.035
    project=dict(figure='15.2',title='三次张量积 Bézier 体：参数域、控制网与几何像',file='fig_15_2_bezier_volume',
        objects=objects,aspect=aspect,ground=ground,ortho=True,roll=0,fov=31,
        camera=dict(pan=[0,0,0],distance=span,yaw=yaw,pitch=pitch),
        models=mapping)
    project['global']=dict(cyclesSamples=128,samples=32,res=1,size=2048,textbook=True,paper=True)
    project['render']={'tone':'satin','global':{'bg':'#ffffff'},
                       'materials':{'ch15_bezier_control_cage':{'color':'#74502d'}}}
    # Keep semantic overrides in the original-palette cache as well.
    for o in project['objects']:
        o.update(project.get('render',{}).get('materials',{}).get(o['kind'],{}))
    project.setdefault('global',{}).update(project.get('render',{}).get('global',{}))
    write_json(folder/'project.json',project)
    arrows=[]
    for i in range(2):
        left=panels[i]['projected_bounds_world'][1][0]+.22
        right_edge=panels[i+1]['projected_bounds_world'][0][0]-.22
        assert right_edge-left>.45
        mid=(left+right_edge)/2
        arrows.append(dict(between=[i+1,i+2],screen_x_world=mid,
            from_normalized=[.5+left/(span*aspect),.45625],
            to_normalized=[.5+right_edge/(span*aspect),.45625],
            scene_midpoint=(right*mid+up*.14).tolist()))
    write_json(source/'layout.json',dict(coordinates='Normalized image fractions: x right, y down; original camera gate, no margins/crop.',
        frame_aspect=aspect,vertical_span=span,horizontal_span=span*aspect,
        recommended_width_cm=14.2,recommended_height_cm=14.2/aspect,
        labels='Textbook overlays in SimSun/LMR/CM 10 TeX pt; no text is baked into meshes.',panels=panels,arrows=arrows,
        cautions=['Arrows are construction / evaluation order, not two independently computed volume maps.',
                  'Use a direct F annotation from parameter domain to geometry image when explaining the mapping.']))
    lower=1-(.1024+.07626666666666667+.005006222222222223+.003640888888888889)
    lipschitz=math.sqrt(.22**2+.38**2+(4*.16/3)**2+(4*.26/3)**2+(4*.08/3)**2)
    assert np.linalg.det(J).min()>0 and lower>0 and lipschitz<1
    review=dict(figure='15.2',scope='Original analytic construction, not an algorithm reproduction or scanned model.',
        original_npz_sha256=supplied_hash or hashlib.sha256((source/'bezier_volume.npz').read_bytes()).hexdigest(),
        controls=64,control_edges=144,parameter_samples=len(q),hexahedra=len(h),
        sampled_vertex_max_difference=float(np.max(abs(calculated-v))),
        minimum_analytic_sampled_Jacobian=float(np.linalg.det(J).min()),
        global_determinant_lower_bound=lower,global_error_jacobian_frobenius_upper_bound=lipschitz,
        global_injectivity_basis='F(q)=q+g(q), cube convex, ||Dg||_2 <= ||Dg||_F <= bound < 1.',
        meshes=geometry_review,object_count=3,all_objects_share_uniform_physical_scale=scale,
        no_downloaded_assets=True,no_external_images=True,official_renderer_run=False,
        render_pending='Run the unmodified official Cycles renderer and visually check the export.')
    write_json(source/'validation.json',review)
    actual_self=Path(__file__).resolve(); portable=source/'generate.py'
    if actual_self!=portable:shutil.copyfile(actual_self,portable)
    print(json.dumps({'figure':'15.2','output':str(folder),'faces':[o['faces'] for o in objects],
                      'jacobian_min':review['minimum_analytic_sampled_Jacobian'],
                      'arrows':arrows},ensure_ascii=False,indent=2))


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--figure-dir',type=Path,required=True)
    parser.add_argument('--input-npz',type=Path)
    options=parser.parse_args()
    build(options.figure_dir,options.input_npz)
