"""Generate both applications. The only external input is the map in figure 15.1."""
from pathlib import Path
from itertools import product
import numpy as np
from scipy.optimize import minimize
from scipy.spatial.transform import Rotation
HERE = Path(__file__).resolve().parent
corners = np.array([[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]])
faces = np.array([[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]])

def grid(n):
    u = np.indices([n+1]*3).reshape(3,-1).T/n
    a = np.indices([n]*3).reshape(3,-1).T
    h = np.ravel_multi_index((a[:,None]+corners).transpose(2,0,1),[n+1]*3)
    return u,h

def reverse(u,p,q,t):
    v=q[t]
    lo,hi=v.min(1)-1.e-10,v.max(1)+1.e-10
    inv=np.linalg.inv(v[:,1:]-v[:,:1])
    ids=[];weights=[]
    for x in u:
        a=np.flatnonzero(((lo<=x)&(x<=hi)).all(1))
        w=np.einsum('ij,ijk->ik',x-v[a,0],inv[a])
        w=np.column_stack([1-w.sum(1),w])
        j=w.min(1).argmax()
        assert min(w[j]) > -1e-8
        ids.append(a[j]);weights.append(w[j])
    w=np.array(weights);ids=np.array(ids)
    assert abs(np.einsum('ij,ijk->ik',w,v[ids])-u).max()<1e-10
    return np.einsum('ij,ijk->ik',w,p[t[ids]]),ids,w

# Det of a trilinear element is triquadratic. Change basis exactly
# from samples at 0,1/2,1 to degree-two Bernstein coefficients.
B=np.array([[1.,0,0],[-.5,2.,-.5],[0,0,1.]])
C=np.kron(np.kron(B,B),B)
X=np.array(list(product([0,.5,1],repeat=3)))
D=np.ones((27,3,8))
for k in range(3):
    for i in range(3):
        D[:,k]*=2*corners[:,i]-1 if k==i else np.where(corners[:,i],X[:,i,None],1-X[:,i,None])

def coeff(x,h):
    J=(D.reshape(81,8)@x[h]).reshape(-1,27,3,3)
    a,b,c=J.transpose(2,0,1,3)
    d=np.einsum('ijk,ijk->ij',a,np.cross(b,c))
    return d@C.T,d,J

def untangle(v,h):
    # Restrict the optimisation to the one-ring of initially poor cells.
    unit=np.median(coeff(v,h)[1][:,13])**(1/3)
    x=v/unit
    before=coeff(x,h)[0]
    bad=before.min(1)<.024
    free=np.unique(h[bad])
    rev=np.full(len(v),-1);rev[free]=np.arange(len(free))
    local=h[(rev[h]>=0).any(1)]
    i=rev[local].ravel()
    def energy(t):
        y=x.copy()
        y[free]+=t.reshape(-1,3)
        c,d,J=coeff(y,local)
        r=np.minimum(c-.018,0)
        A,B,E=J.transpose(2,0,1,3)
        dj=np.stack([np.cross(B,E),np.cross(E,A),np.cross(A,B)],2)
        G=(r@C)[:,:,None,None]*dj
        g=D.reshape(-1,8).T@G.reshape(len(local),81,3)
        dx=np.zeros((len(free)+1,3));np.add.at(dx,i,g.reshape(-1,3))
        return .5*((r*r).sum()+.0005*(t*t).sum()),dx[:-1].ravel()+.0005*t
    r=minimize(energy,np.zeros(3*len(free)),jac=True,method='L-BFGS-B',
               options={'ftol':1e-13,'gtol':1e-8,'maxiter':450,'maxcor':8})
    out=v.copy();out[free]+=r.x.reshape(-1,3)*unit
    after=coeff(out,h)[0]
    m=dict(hexahedra=len(h),cells_needing_repair=int((before.min(1)<=0).sum()),
           nonpositive_bernstein_coefficients_before=int((before<=0).sum()),
           min_bernstein_determinant=float(after.min()),
           checked_bernstein_coefficients=after.size,
           min_relative_determinant=float(after.min()/unit**3),
           movable_nodes=len(free),max_displacement_in_median_cells=float(np.linalg.norm(r.x.reshape(-1,3),axis=1).max()),
           iterations=int(r.nit))
    print(m)
    assert after.min()>1e-9*unit**3
    return out,m

def data(path):
    a=np.load(path)
    p,q,t,f=(a[k] for k in ['source','target','tets','faces'])
    u,h=grid(16)
    v,ids,w=reverse(u-.5,p,q,t)
    y,report=untangle(v,h)
    return p,q,f,u,h,v,y,ids,w,report

def boundary(h):
    a=h[:,faces].reshape(-1,4)
    _,i,n=np.unique(np.sort(a,1),axis=0,return_counts=True,return_index=True)
    return a[i[n==1]]

def tri(a):
    return np.vstack([a[:,[0,1,2]],a[:,[0,2,3]]])

def rods(x,edges,r,k=5):
    a,b=x[edges].transpose(1,0,2)
    v=b-a;v/=np.linalg.norm(v,axis=1,keepdims=True)
    first=np.cross(v,np.eye(3)[np.abs(v).argmin(1)])
    first/=np.linalg.norm(first,axis=1,keepdims=True)
    t=np.arange(k)[:,None]*2*np.pi/k
    ring=(first[:,None]*np.cos(t)+np.cross(v,first)[:,None]*np.sin(t))*r
    verts=np.concatenate([a[:,None]+ring,b[:,None]+ring],axis=1).reshape(-1,3)
    i=np.arange(k);j=(i+1)%k
    F=tri(np.stack([i,j,j+k,i+k],axis=1))
    return verts,(F+np.arange(len(edges))[:,None,None]*2*k).reshape(-1,3)

def shape(V,ax=.85,tilt=.46):
    return Rotation.from_euler('zx',[-ax,tilt]).apply(V)

def bezier(x,cp):
    def basis(t):
        return np.stack([(1-t)**3,3*t*(1-t)**2,3*t*t*(1-t),t**3],axis=1)
    return np.einsum('ni,nj,nk,ijkd->nd',*[basis(t) for t in x.T],cp)

def build():
    p,q,f,u,h,v,y,ids,w,stats=data(HERE.parents[1]/'15.1/source/g6-duck2-volume-map.npz')
    keep=~((u[h].mean(1)[:,0]>.5)&(u[h].mean(1)[:,1]<.5)&(u[h].mean(1)[:,2]<.5))
    quads=boundary(h[keep]);qc=u[quads].mean(1)
    shell=((qc==0)|(qc==1)).any(1)
    stats.update(removed_octant=int((~keep).sum()),kept_hexes=int(keep.sum()),
                 exposed_quads=int((~shell).sum()),max_inverse_sampling_residual=float(abs(np.einsum('ij,ijk->ik',w,q[np.load(HERE.parents[1]/'15.1/source/g6-duck2-volume-map.npz')['tets'][ids]])-(u-.5)).max()))
    np.savez_compressed(HERE/'duck-hex.npz',parameter=u,hexes=h,raw_inverse=v,corrected=y,owner=ids,barycentric=w,keep=keep,quads=quads,shell=shell)
    gold,teal,rose,ink,grey='#f8db88','#6BAEAA','#CD927D','#45484d','#ccc6db'
    parts=[]
    def add(name,color,x,t):
        used,j=np.unique(t.ravel(),return_inverse=True)
        parts.append(('part'+str(len(parts)),name,color,x[used],j.reshape(-1,3)))
    def place(V,cx,cz,size,ax=.85):
        V=shape(V,ax)
        return (V-(V.min(0)+V.max(0))*.5)*size/np.ptp(V,axis=0)[[0,2]].max()+[cx,0,cz]
    def wire(V,Q,r):
        edges=np.unique(np.sort(np.c_[Q.ravel(),np.roll(Q,-1,axis=1).ravel()],1),axis=0)
        add('四边形网线',ink,*rods(V,edges,r))
    add('输入小鸭',gold,place(p,-3.9,1.33,2.19),f)
    add('立方体参数域',gold,place(q,-1.3,1.33,2.07,.59),f)
    for j,V in enumerate([place(u,1.30,1.33,2.07,.59),place(y,3.90,1.33,2.19)]):
        add('六面体外表面',grey,V,tri(quads[shell]))
        add('剖切面',gold,V,tri(quads[~shell]))
        wire(V,quads,.0033 if j==0 else .0038)
    # Same 64 cubic Bezier controls as the original 15.2(b).
    a,cells=grid(3)
    s,t,r=(2*a-1).T
    cp=np.stack([s+.22*t*r+.12*r*r,t+.16*s*s,r+.26*s*s+.08*t*t],1).reshape(4,4,4,3)
    b,bh=grid(8)
    xyz=bezier(b,cp)
    d=coeff(xyz,bh)[0]
    assert d.min()>0
    stats.update(controls=64,bezier_mesh_min_bernstein_det=float(d.min()),bezier_mesh_elements=len(bh))
    np.savez_compressed(HERE/'bezier.npz',controls=cp,parameter=b,vertices=xyz,hexes=bh)
    cp=cp.reshape(-1,3)
    scale=2.23/np.ptp(shape(cp,.58),axis=0)[[0,2]].max()
    for xx,x,color in [(-3.04,2*b-1,teal),(0,cp,rose),(3.04,xyz,teal)]:
        a1=shape(x,.58)
        V=(a1-(a1.max(0)+a1.min(0))/2)*scale+[xx,0,-1.38]
        if xx!=0:
            Q=boundary(bh)
            add('参数域与几何像',color,V,tri(Q))
            wire(V,Q,.006)
        else:
            ind=np.arange(64).reshape(4,4,4)
            e=np.vstack([np.c_[w[:-1].ravel(),w[1:].ravel()] for w in (np.moveaxis(ind,k,0) for k in range(3))])
            add('控制网',ink,*rods(V,e,.010,8))
            from scipy.spatial import ConvexHull
            angle=np.arange(54)*np.pi*(3-np.sqrt(5))
            z=(np.arange(54)+.5)/27-1
            uv=np.c_[np.sqrt(1-z*z)*np.cos(angle),np.sqrt(1-z*z)*np.sin(angle),z]
            T=ConvexHull(uv).simplices.copy()
            inv=np.linalg.det(uv[T])<0
            T[inv]=T[inv][:,[0,2,1]]
            add('控制点',rose,(V[:,None]+uv*.046).reshape(-1,3),(T+np.arange(64)[:,None,None]*len(uv)).reshape(-1,3))
    return parts,stats
