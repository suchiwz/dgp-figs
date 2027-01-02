"""Five-object official scene for the actual tetrahedral edge-weight fan."""
from pathlib import Path
import argparse
import itertools
import json
import math
import shutil
import numpy as np

from mesh_utils import make_sphere, make_tube, mesh_checks, obj, write_json
import verify_fan as fan_data


def combine(parts):
    vv=[];ff=[];off=0
    for v,f in parts:
        vv.append(v);ff.append(f+off);off+=len(v)
    return np.concatenate(vv),np.concatenate(ff)


def network(p, edges, nodes=(),radius=.018):
    parts=[make_tube(p[a],p[b],radius) for a,b in edges]
    parts.extend(make_sphere(p[i],.045) for i in nodes)
    return combine(parts)


def build(folder):
    folder=folder.resolve();source=folder/'source';models=folder/'models'
    source.mkdir(parents=True,exist_ok=True);models.mkdir(exist_ok=True)
    fan_data.build(source)
    data=np.load(source/'tetrahedral_fan.npz');p=data['vertices'];t=data['tetrahedra']
    edge_set=set()
    for cell in t:
        edge_set.update(tuple(sorted(e)) for e in itertools.combinations(cell,2))
    assert len(edge_set)==10
    single=list(itertools.combinations(range(4),2))
    midpoint=(p[2]+p[3])/2;direction=p[3]-p[2];direction/=np.linalg.norm(direction)
    a=p[0]-midpoint;a-=np.dot(a,direction)*direction;a/=np.linalg.norm(a)
    b=p[1]-midpoint;b-=np.dot(b,direction)*direction;b/=np.linalg.norm(b)
    theta=math.acos(float(np.clip(np.dot(a,b),-1,1)))
    ortho=(b-np.dot(a,b)*a);ortho/=np.linalg.norm(ortho)
    angles=np.linspace(0,theta,25)
    arc=midpoint+.28*(np.cos(angles)[:,None]*a+np.sin(angles)[:,None]*ortho)
    parts=[make_tube(arc[i],arc[i+1],.012) for i in range(len(arc)-1)]
    parts.extend([make_tube(midpoint,arc[0],.009),make_tube(midpoint,arc[-1],.009)])
    geometries=[
        ('fan_edges',network(p,sorted(edge_set-{(0,1)}),range(5)),0,'三四面体扇的其余边',False),
        ('fan_shared_edge',network(p,[(0,1)],radius=.029),0,'共用内部边 u-v',True),
        ('single_edges',network(p,[e for e in single if e not in [(0,1),(2,3)]],range(4)),1,'选定四面体 T_1 的边框',False),
        ('single_opposite_edges',network(p,[(0,1),(2,3)],radius=.026),1,'边 u-v 与其对边 r_1-r_2',True),
        ('dihedral_marker',combine(parts),1,'对边处的内二面角',True),
    ]
    yaw=.30;pitch=-.36;span=2.65;aspect=2.05;scale=.86
    right=np.array([math.cos(yaw),0,-math.sin(yaw)])
    up=np.array([-math.sin(yaw)*math.sin(pitch),math.cos(pitch),-math.cos(yaw)*math.sin(pitch)])
    frame=np.stack([right,up]);centers=[-1.15,1.15]; offsets=[]; panels=[]
    for panel in range(2):
        vv=np.concatenate([v for _,(v,f),pi,_,_ in geometries if pi==panel])
        yy=vv[:,[0,2,1]]*np.array([1,1,-1]);proj=yy@frame.T
        center=(proj.min(0)+proj.max(0))/2
        offset=right*(centers[panel]-center[0]*scale)+up*(.12-center[1]*scale)
        offsets.append(offset)
        scene_proj=proj*scale+offset@frame.T;limits=np.array([scene_proj.min(0),scene_proj.max(0)])
        anchors=[]
        for i in range(5 if panel==0 else 4):
            point=p[i,[0,2,1]]*np.array([1,1,-1])*scale+offset
            coord=point@frame.T
            anchors.append(dict(label=['u','v','r_1','r_2','r_3'][i],scene_xyz=point.tolist(),
                image_normalized=[float(.5+coord[0]/(span*aspect)),float(.5-coord[1]/span)]))
        panels.append(dict(panel=panel+1,label=['三个四面体围绕共用边','单个四面体的对边与内二面角'][panel],
            bounds_normalized=[float(.5+limits[0,0]/(span*aspect)),float(.5-limits[1,1]/span),
                               float(.5+limits[1,0]/(span*aspect)),float(.5-limits[0,1]/span)],
            label_anchor_normalized=[float(.5+centers[panel]/(span*aspect)),.92],vertex_anchors=anchors))
    objects=[];mapping={};checks={};materials={}
    for stem,(v,f),panel,name,bronze in geometries:
        kind='ch15_laplacian_'+stem
        y_up=v[:,[0,2,1]]*np.array([1,1,-1])
        origin=(y_up.min(0)+y_up.max(0))/2;origin[1]=y_up[:,1].min()
        position=origin*scale+offsets[panel]
        height=float(np.ptp(v[:,2])*scale)
        (models/(stem+'.json')).write_text(json.dumps(dict(vertices=v.tolist(),triIndices=f.ravel().tolist()),separators=(',',':'))+'\n',encoding='utf-8')
        obj(source/(stem+'.obj'),v,f);checks[stem]=mesh_checks(v,f)
        objects.append(dict(kind=kind,name=name,faces=len(f),position=position.tolist(),height=height,scale=1,yaw=0,
            visible=True,wire=False,smooth=True,normalFilter=0,normalBlend=0,shadowReach=0,cast=True,
            width=.7,opacity=.2,coatRough=.23))
        mapping[kind]=dict(file=stem+'.json',faces=len(f))
        if bronze:materials[kind]={'color':'#74502d'}
    project=dict(figure='15.4',title='四面体边权：共用边、对边与内二面角',file='fig_15_4_tetrahedral_edge_weight',
        objects=objects,aspect=aspect,ground=min(o['position'][1] for o in objects)-.045,
        ortho=True,roll=0,fov=31,camera=dict(pan=[0,0,0],distance=span,yaw=yaw,pitch=pitch),models=mapping)
    project['global']=dict(cyclesSamples=128,samples=32,res=1,size=2048,textbook=True,paper=True)
    project['render']={'tone':'satin','global':{'bg':'#ffffff'},'materials':materials}
    # Keep semantic overrides in the original-palette cache as well.
    for o in project['objects']:
        o.update(project.get('render',{}).get('materials',{}).get(o['kind'],{}))
    project.setdefault('global',{}).update(project.get('render',{}).get('global',{}))
    write_json(folder/'project.json',project)
    np.savetxt(source/'dihedral_arc.csv',arc,delimiter=',',header='x,y,z',comments='',fmt='%.17g')
    midarc=arc[len(arc)//2];ymid=midarc[[0,2,1]]*np.array([1,1,-1])*scale+offsets[1];coord=ymid@frame.T
    write_json(source/'layout.json',dict(aspect=aspect,vertical_span=span,uniform_scale=scale,panels=panels,
        dihedral_angle=theta,theta_label_anchor_normalized=[float(.5+coord[0]/(span*aspect)),float(.5-coord[1]/span)],
        label_note='Overlay vector labels at 10 TeX pt; anchors are geometry centers, shift labels outward to avoid lines.',
        displayed_formula='omega_uv^T = -|T| grad(lambda_u) dot grad(lambda_v) = ell_opposite cot(theta_opposite) / 6',
        intended_use='Online 3D companion. Keep the existing complete vector formula figure in the textbook.'))
    report=json.loads((source/'validation.json').read_text(encoding='utf-8'))
    angle_record=next(r for r in report['all_local_edge_checks'] if r['tetrahedron']==0 and r['edge']==[0,1])
    assert abs(theta-angle_record['interior_dihedral_radians'])<1e-13
    report['scene']=dict(object_count=5,geometry_checks=checks,uniform_scale=scale,view_direction_shared=True,
        dihedral_marker_exact_angle=theta,display_geometry='Closed sphere/tube components overlap at joins; not a Boolean solid.',
        official_renderer_run=False,retained_existing_vector_textbook_figure=True)
    write_json(source/'validation.json',report)
    this=Path(__file__).resolve()
    if this != source/'generate.py':shutil.copyfile(this,source/'generate.py')
    print(json.dumps(dict(figure='15.4',objects=5,faces=[x['faces'] for x in objects],theta_degrees=theta*180/math.pi,
                         output=str(folder)),ensure_ascii=False,indent=2))


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--figure-dir',type=Path,required=True)
    build(parser.parse_args().figure_dir)
