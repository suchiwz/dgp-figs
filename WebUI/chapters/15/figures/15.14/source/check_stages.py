from pathlib import Path
import json, numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
BASE=Path(__file__).resolve().parents[2]
def read(p):
    v=[];f=[];uv=[];uf=[]
    for line in p.open():
        s=line.split()
        if not s: continue
        if s[0]=='v': v.append(list(map(float,s[1:4])))
        elif s[0]=='vt': uv.append(list(map(float,s[1:3])))
        elif s[0]=='f':
            f.append([int(q.split('/')[0])-1 for q in s[1:]])
            if '/' in s[1]: uf.append([int(q.split('/')[1])-1 for q in s[1:]])
    return tuple(np.array(a) for a in (v,f,uv,uf))
def check(name,folder):
    v,f,uv,uf=read(folder/f'{name}_param.obj');p,g,_,_=read(folder/f'{name}_poly.obj')
    assert f.shape==g.shape and v.shape==p.shape
    cyclic=np.any(np.stack([np.all(f==np.roll(g,k,axis=1),axis=1) for k in range(3)]),axis=0)
    assert cyclic.all()
    e=np.sort(np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),1)
    ue,ei,ec=np.unique(e,axis=0,return_inverse=True,return_counts=True);assert (ec==2).all()
    n=np.cross(p[g[:,1]]-p[g[:,0]],p[g[:,2]]-p[g[:,0]])
    area=np.linalg.norm(n,axis=1);assert (area>0).all();n/=area[:,None]
    axis=np.argmax(abs(n),axis=1);labels=2*axis+(n[np.arange(len(n)),axis]<0)
    incident=np.tile(np.arange(len(f)),3)[np.argsort(ei)].reshape(-1,2)
    same=labels[incident[:,0]]==labels[incident[:,1]]
    adj=coo_matrix((np.ones(2*same.sum()),(np.r_[incident[same,0],incident[same,1]],np.r_[incident[same,1],incident[same,0]])),shape=(len(f),len(f)))
    cc,cids=connected_components(adj)
    result=dict(vertices=len(v),faces=len(f),charts=cc,euler_characteristic=len(v)-len(ue)+len(f),closed_two_manifold=True,cyclic_face_correspondence=True,uv_coordinates=len(uv),uv_faces=len(uf),uv_min=uv.min(0).tolist(),uv_max=uv.max(0).tolist(),polycube_bbox=[p.min(0).tolist(),p.max(0).tolist()],surface_bbox=[v.min(0).tolist(),v.max(0).tolist()],boundary_segments=int((~same).sum()))
    return result,(v,f,p,g,axis,labels,ue[~same],cids,uv,uf)
if __name__=='__main__':
    source=Path(__file__).resolve().parent
    name={'15.13':'kitten','15.14':'bunny'}[source.parent.name]
    result=check(name,source.parents[2]/'source/polycut')[0]
    print(json.dumps(result,indent=2))
