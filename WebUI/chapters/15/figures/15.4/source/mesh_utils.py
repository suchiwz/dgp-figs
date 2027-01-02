"""Display geometry helpers for the tetrahedral edge-weight scene."""
import json
import math
import numpy as np


def write_json(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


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
