"""Small finite-dimensional experiment in axis alignment versus normal variation."""
from pathlib import Path
import numpy as np
from scipy.sparse import coo_matrix,diags
from scipy.spatial.transform import Rotation
from itertools import product
HERE=Path(__file__).resolve().parent

def template():
    # A square annulus with 16 inset caps. Each cap has four transition rings.
    cells=np.indices((20,20,6)).reshape(3,-1).T-[10,10,3]
    cells=cells[(abs(cells[:,:2]+.5).max(1)>4)]
    corners=np.array([[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]])
    Q=np.array([[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]])
    v,ix=np.unique((cells[:,None]+corners).reshape(-1,3),axis=0,return_inverse=True)
    q=ix.reshape(-1,8)[:,Q].reshape(-1,4)
    _,i,c=np.unique(np.sort(q,1),axis=0,return_index=True,return_counts=True)
    q=q[i[c==1]]
    cent=v[q].mean(1)
    rem=np.zeros(len(q),bool)
    base=v.astype(float).tolist();delta=np.zeros_like(v,float).tolist()
    patches=[]
    for x,y,sign in product([-7,0,7],[-7,0,7],[-1,1]):
        if x==y==0:continue
        ctr=np.array([x,y,3*sign])
        selected=(cent[:,2]==ctr[2])&(np.max(abs(cent[:,:2]-ctr[:2]),1)<2.)
        ids=q[selected]; rem|=selected
        assert len(ids)==16
        E=np.c_[ids.ravel(),np.roll(ids,-1,axis=1).ravel()]
        _,id0,c0=np.unique(np.sort(E,1),axis=0,return_index=True,return_counts=True)
        border=E[id0[c0==1]]
        idx=np.unique(border)
        old=border
        for k in range(1,5):
            r=k/4
            new=np.arange(len(v))
            for j in idx:
                new[j]=len(base)
                base.append(ctr+(v[j]-ctr)*(1-.61*r))
                delta.append((v[j]-ctr)*(.61*r)+[0,0,sign*4*r])
            ring=new[border]
            patches.extend(np.c_[old,ring[:,::-1]])
            old=ring
        for j in np.setdiff1d(ids,idx):
            new[j]=len(base)
            base.append(ctr+(v[j]-ctr)*.39)
            delta.append((v[j]-ctr)*.61+[0,0,sign*4])
        patches.extend(new[ids])
    q=np.vstack([q[~rem],patches])
    ids,r=np.unique(q.ravel(),return_inverse=True)
    q=r.reshape(-1,4)
    f=np.vstack([q[:,[0,1,2]],q[:,[0,2,3]]])
    edges=np.c_[q.ravel(),np.roll(q,-1,1).ravel()]
    A=coo_matrix((np.ones(len(edges)),edges.T),shape=(len(ids),len(ids))).tocsr()
    assert (A!=A.T).nnz==0
    L=diags(1./np.asarray(A.sum(1)).ravel())@A
    return np.array(base)[ids],np.array(delta)[ids],f,L

def evaluate():
    b,d,f,L=template()
    a=np.c_[f.ravel(),np.roll(f,-1,axis=1).ravel()]
    ee,ids,c=np.unique(np.sort(a,1),axis=0,return_inverse=True,return_counts=True)
    assert c.min()==c.max()==2 and len(b)-len(ee)+len(f)==0
    ia,ib=(np.argsort(ids.ravel()).reshape(-1,2)//3).T
    def relax(X):
        for _ in range(18):
            yield X
            X=.38*X+.62*(L@X)
    B=np.array(list(relax(b)))
    D=np.array(list(relax(d)))
    start=B[-1]+D[-1]
    def cost(x):
        p,q,r=x[f].transpose(1,0,2)
        N=np.cross(q-p,r-p)
        A=np.linalg.norm(N,axis=1); assert A.min()>1e-7
        n=N/A[:,None]
        length=np.linalg.norm(x[ee[:,0]]-x[ee[:,1]],axis=1)
        fidelity=np.square(x-start).sum(1).mean()
        alignment=abs(N).sum()/A.sum()-1
        jumps=length@np.linalg.norm(n[ia]-n[ib],axis=1)/20000
        return fidelity,alignment,jumps
    candidates=[]; costs=[]; settings=[]
    for i in range(len(B)):
        for j in range(17):
            x=B[i]+D[i]*(j/16)
            costs.append(cost(x)); candidates.append(x); settings.append((i,j/16))
    return f,np.array(candidates),np.array(costs),np.array(settings)

def build():
    f,x,c,s=evaluate()
    source={'triangles':f,'settings':s,'cost_terms':c,'input':x[-1]}
    parts=[]
    rows=[]
    for beta,z in [(2,13.6),(200,-13.6)]:
        energy=c@[1,22,beta]
        i=len(x)-1
        log=[i]
        for _ in range(len(x)):
            ns=np.flatnonzero((abs(s-s[i])<=[4,3/16]).all(1))
            j=ns[energy[ns].argmin()]
            if energy[j]>=energy[i]-1.e-12:break
            i=int(j)
            log.append(i)
        assert i==energy.argmin() and np.all(np.diff(energy[log])<0)
        assert c[i,1]<1.e-12
        shown=[0,len(log)//2,len(log)-2,len(log)-1]
        source[f'path_{beta}']=np.array(log)
        source[f'states_{beta}']=x[log]
        rows.append(dict(beta=beta,steps=len(log)-1,shown=shown,
                         energies=energy[log],settings=s[log],
                         mean_l1_minus_one=c[log,1],jump_term=c[log,2]))
        for j,index in enumerate(shown):
            v=x[log[index]]
            p,q,r=v[f].transpose(1,0,2)
            N=np.cross(q-p,r-p)
            axes=np.abs(N).argmax(1)
            pos=Rotation.from_euler('zx',[-31,39],degrees=True).apply(v)
            pos+=np.array([(j-1.5)*32,0,z])
            for axis,(name,color) in enumerate([('X 轴','#6BAEAA'),('Y 轴','#CD927D'),('Z 轴','#f8db88')]):
                t=f[axes==axis]
                used,u=np.unique(t.ravel(),return_inverse=True)
                parts.append((f'b{beta}_s{index}_{axis}',name+'主导的面片',color,pos[used],u.reshape(-1,3)))
    np.savez_compressed(HERE/'comparison.npz',**source)
    return parts,dict(search_candidates=len(x),alpha=22,genus=1,
                      input_triangles=len(f),vertices=len(x[-1]),rows=rows)
