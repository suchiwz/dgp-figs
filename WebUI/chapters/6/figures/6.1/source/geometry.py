import json, struct, numpy as np
from pathlib import Path
def read_source():
    src=Path(__file__).with_name('LeePerrySmith.glb').read_bytes()
    assert src[:4]==b'glTF'
    length=struct.unpack_from('<I',src,12)[0]
    doc=json.loads(src[20:length+20])
    def extract(ix,kind):
        bv=doc['bufferViews'][ix]
        return np.frombuffer(src,dtype=kind,offset=length+28+bv['byteOffset'],count=bv['byteLength']//np.dtype(kind).itemsize).reshape(-1,3)
    vertices,ids,inv=np.unique(extract(1,'<f4'),axis=0,return_index=True,return_inverse=True)
    return vertices.astype(float),inv.flatten()[extract(0,'<u2')],extract(2,'<f4')[ids].astype(float)

# Source: Infinite, 3D Head Scan by Lee Perry-Smith, CC BY 3.0, via three.js.
# All geometry after sampling is reconstructed only from samples and normals.
import os, sys
from scipy.spatial import Delaunay, cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.ndimage import gaussian_filter
from skimage.measure import marching_cubes
HERE=Path(__file__).resolve().parent
os.chdir(HERE)
Y_CUT=-1.36
def unit(x):
    return x/np.maximum(1e-16,np.linalg.norm(x,axis=-1,keepdims=True))
def f_norms(v,f):
    a,b,c=v[f].transpose(1,0,2)
    return np.cross(b-a,c-a)
def v_norms(v,f):
    n=np.zeros_like(v)
    for i in range(3): np.add.at(n,f[:,i],f_norms(v,f))
    return unit(n)
def loop(v,f):
    # Two passes on the closed input scan to smooth the coarse cranium.
    ed=np.vstack([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]])
    edges,eid,cnt=np.unique(np.sort(ed,axis=1),axis=0,return_inverse=True,return_counts=True)
    assert np.all(cnt==2)
    eid=eid.reshape(-1)
    val=np.bincount(ed[:,0])
    weights=np.where(val==3,3./16,3./(8*val))[:,None]
    a=np.zeros_like(v)
    np.add.at(a,ed[:,0],v[ed[:,1]])
    v0=v+(a-val[:,None]*v)*weights
    v1=.375*v[edges].sum(axis=1)
    np.add.at(v1,eid,.125*v[f[:,[2,0,1]].T.reshape(-1)])
    x,y,z=(eid+len(v)).reshape(3,-1)
    a,b,c=f.T
    return np.vstack((v0,v1)),np.vstack([np.c_[a,x,z],np.c_[b,y,x],np.c_[c,z,y],np.c_[x,y,z]])
def neck_ring(v,f,n,step):
    e=f[:,[0,1,2,0]]
    ed=np.stack([e[:,:-1],e[:,1:]],axis=-1).reshape(-1,2)
    a,b=ed[(v[ed[:,0],1]<Y_CUT)&(v[ed[:,1],1]>=Y_CUT)].T
    t=((Y_CUT-v[a,1])/(v[b,1]-v[a,1]))[:,None]
    p=v[a]+t*(v[b]-v[a]); ns=n[a]+t*(n[b]-n[a])
    order=np.argsort(np.arctan2(p[:,2]+.54,p[:,0]))
    order=np.r_[order,order[:1]]
    p=p[order];ns=ns[order]
    s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(p,axis=0),axis=1))]
    u=np.linspace(0,s[-1],round(s[-1]/step),endpoint=False)
    def interp(a):return np.stack([np.interp(u,s,z) for z in a.T],axis=1)
    ring=interp(p);ring[:,1]=Y_CUT
    return ring,unit(interp(ns))
def sample(step):
    v,f,n=read_source()
    for _ in range(2):v,f=loop(v,f)
    n=v_norms(v,f)
    ring,rn=neck_ring(v,f,n,step*1.16)
    f=f[v[f,1].max(1)>Y_CUT]
    area=np.linalg.norm(f_norms(v,f),axis=1)
    rng=np.random.default_rng(1260)
    tri=f[rng.choice(len(f),size=330000,p=area/area.sum())]
    bary=rng.dirichlet(np.ones(3),len(tri))
    cand=np.einsum('ki,kij->kj',bary,v[tri])
    normals=unit(np.einsum('ki,kij->kj',bary,n[tri]))
    ok=cand[:,1]>=Y_CUT+step*.72
    p=np.vstack([ring,cand[ok]]); ns=np.vstack([rn,normals[ok]])
    x,y,z=p.T
    # Finer sampling over the eyes, mouth, nose and ears, coarser on broad flats.
    features=np.exp(-((x+.1)/1.06)**4-((y-1.06)/1.12)**4)*np.clip((z-1.28)*2.1,0,1)
    ears=np.exp(-((abs(x)-1.69)/.43)**4-((y-1.32)/.74)**4-((z-.03)/.66)**4)
    nose=np.exp(-((x+.1)/.50)**4-((y-1.08)/.43)**4)*np.clip((z-1.91)*4.4,0,1)
    mouth=np.exp(-((x+.10)/.64)**4-((y-.37)/.23)**4)*np.clip((z-1.91)*5.6,0,1)
    eye=np.exp(-((abs(x+.10)-.59)/.52)**4-((y-1.65)/.26)**4)*np.clip((z-1.46)*4.5,0,1)
    spacing=step*(1-np.maximum.reduce([.35*features,.73*ears,.745*nose,.595*mouth,.58*eye]))
    tree=cKDTree(p)
    keep=[];live=np.ones(len(p),bool)
    for i in range(len(p)):
        if not live[i]:continue
        keep.append(i)
        j=np.array(tree.query_ball_point(p[i],step))
        d=np.linalg.norm(p[j]-p[i],axis=1)
        live[j[d<.5*(spacing[i]+spacing[j])]]=False
    assert keep[len(ring)-1]==len(ring)-1
    return p[keep],ns[keep],spacing[keep],len(ring)

def triangulate(p,n):
    # Restricted 3-D Delaunay. Mark inside tetrahedra from the sign of the
    # normal projection at their circumcentres and retain the separating faces.
    orig=len(p)
    k=(p[:,1]>Y_CUT)&(p[:,1]<Y_CUT+1.15)
    q=p[k].copy(); q[:,1]=2*Y_CUT-q[:,1]
    p=np.vstack((p,q));n=np.vstack((n,n[k]*[1,-1,1]))
    tet=Delaunay(p)
    ids=tet.simplices
    a=p[ids]
    A=a[:,1:]-a[:,0,None]
    b=.5*(A*A).sum(2)
    off=(np.linalg.pinv(A)@b[...,None])[...,0]
    ct=a[:,0]+off
    signed=((ct[:,None]-a)*n[ids]).sum(2)
    inside=(signed.mean(1)<0)&(ct[:,1]>=Y_CUT-.96)
    # Minimise area with a preference for triangles with sample-aligned normals.
    # Use area-weighted local relaxation, retaining all well-supported classifications.
    a=p[ids]
    normal=np.stack([np.cross(a[:,(i+2)%4]-a[:,(i+1)%4],a[:,(i+3)%4]-a[:,(i+1)%4]) for i in range(4)],axis=1)
    normal*=np.sign((normal*(a-np.roll(a,-1,axis=1))).sum(2))[:,:,None]*-1
    ar=np.linalg.norm(normal,axis=2)
    ns=n[ids]
    agreement=(unit(normal)*(ns.sum(1,keepdims=True)-ns)).sum(2)/3
    near=np.max(np.linalg.norm(a-np.roll(a,-1,axis=1),axis=2),axis=1)<.55
    for r in range(30):
        outside=(tet.neighbors<0)|(~inside[tet.neighbors])
        # Energy if inside minus energy if outside.
        costs=np.where(outside,ar*(1.18-agreement),-ar*(1.18+agreement)).sum(1)
        change=np.where(near & ((costs*(2.*inside-1))>1e-10))[0]
        if len(change)==0:break
        for i in change:
            outside=(tet.neighbors[i]<0)|(~inside[tet.neighbors[i]])
            c=np.where(outside,ar[i]*(1.18-agreement[i]),-ar[i]*(1.18+agreement[i])).sum()
            if abs(c)>1e-10:inside[i]=c<0
    faces=[]
    for i in range(4):
        nbr=tet.neighbors[:,i]
        m=inside&((nbr<0)|(~inside[nbr]))
        t=ids[m][:,[j for j in range(4) if j!=i]]
        reverse=(f_norms(p,t)*(p[ids[m,i]]-p[t[:,0]])).sum(1)>0
        t[reverse]=t[reverse,::-1]
        faces.append(t)
    f=np.vstack(faces)
    return f[(f.max(1)<orig)&(p[f,1].max(1)>Y_CUT+1e-6)]
def skin(f):
    e=np.vstack([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]])
    _,eid=np.unique(np.sort(e,axis=1),axis=0,return_inverse=True)
    eid=eid.reshape(3,-1).T
    graph=coo_matrix((np.ones(eid.size),(eid.ravel(),np.roll(eid,-1,axis=1).ravel())),shape=(eid.max()+1,)*2)
    _,cl=connected_components(graph,directed=False)
    which=cl[eid[:,0]]
    return f[which==np.bincount(which).argmax()]
def refine(p,n,h):
    for i in range(14):
        f=skin(triangulate(p,n))
        keep=np.zeros(len(p),bool);keep[f]=True
        e=np.vstack([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]])
        edges,c=np.unique(np.sort(e,axis=1),axis=0,return_counts=True)

        fn=unit(f_norms(p,f))
        score=(fn[:,None,:]*n[f]).sum(2)
        bad=score.mean(1)<.04

        if np.any(bad):
            rm=f[bad][np.arange(bad.sum()),score[bad].argmin(1)]
            keep[rm]=False
        if np.any(c>2):keep[edges[c>2,0]]=False
        if keep.all():break
        p,n,h=p[keep],n[keep],h[keep]
    else: raise RuntimeError('Refinement failed to converge')
    return p,n,h,f
import open3d as o3d
def cloud(p,n):
    pc=o3d.geometry.PointCloud()
    pc.points=o3d.utility.Vector3dVector(p)
    pc.normals=o3d.utility.Vector3dVector(n)
    return pc
def pivoting(p,n,step,factors=(.97,1.25,1.75,2.25)):
    pc=cloud(p,n)
    mesh=o3d.geometry.TriangleMesh.create_from_point_cloud_ball_pivoting(pc,o3d.utility.DoubleVector(np.array(factors)*step))
    assert np.allclose(np.asarray(mesh.vertices),p)
    f=np.asarray(mesh.triangles).copy()
    return f[p[f,1].max(1)>Y_CUT+1e-6]
def check(p,f):
    e=np.vstack([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]])
    edges,c=np.unique(np.sort(e,axis=1),axis=0,return_counts=True)
    bd=edges[c==1]
    interior=np.sum((p[bd,1]>Y_CUT+1e-6).any(axis=1))
    graph=coo_matrix((np.ones(len(e)),(e[:,0],e[:,1])),shape=(len(p),len(p)))
    out=dict(vertices=len(p),used=len(np.unique(f)),triangles=len(f),edges=len(edges),
       boundary=len(bd),boundary_above_cut=int(interior),nonmanifold=int((c>2).sum()),
       components=int(connected_components(graph,directed=False,return_labels=False)),
       euler=len(p)-len(edges)+len(f),misoriented=int(len(e)-len(np.unique(e,axis=0))))
    print(out,flush=True)
    return out
def save_obj(file,v,f):
    with open(file,'w',encoding='utf8') as out:
        out.write('# Adapted from Infinite, 3D Head Scan by Lee Perry-Smith (CC BY 3.0)\n')
        np.savetxt(out,v,fmt='v %.9f %.9f %.9f')
        np.savetxt(out,f+1,fmt='f %d %d %d')
def regularize(p,f):
    # Flip diagonals in nearly planar quadrilaterals if both new triangles are better shaped.
    f=f.copy()
    def quality(a,b,c):
        x,y,z=p[a],p[b],p[c]
        w=np.cross(y-x,z-x)
        q=np.linalg.norm(w,axis=-1)
        s=((y-x)**2+(z-x)**2+(y-z)**2).sum(axis=-1)
        return 2*np.sqrt(3.)*q/s,unit(w)
    for iteration in range(14):
        x=np.vstack([f,f[:,[1,2,0]],f[:,[2,0,1]]])
        code=x[:,0]*len(p)+x[:,1]; rev=x[:,1]*len(p)+x[:,0]
        idx=np.where((code<rev)&np.isin(rev,code))[0]
        order=code.argsort()
        j=order[np.searchsorted(code[order],rev[idx])]
        a,b,c=x[idx].T;d=x[j,2]
        q0,n0=quality(a,b,c);q1,n1=quality(b,a,d)
        q2,n2=quality(c,a,d);q3,n3=quality(c,d,b)
        gain=np.minimum(q2,q3)-np.minimum(q0,q1)
        ok=(gain>1e-4)&(np.sum(n0*n1,axis=1)>.73)&(np.sum(n2*n3,axis=1)>.69)
        ok&=(unit(n2+n3)*unit(n0+n1)).sum(1)>.9
        ok&=~np.isin(c*len(p)+d,code)
        used=set();new=set()
        for k in np.where(ok)[0][np.argsort(-gain[ok])]:
            i0,i1=idx[k]%len(f),j[k]%len(f);key=tuple(sorted((c[k],d[k])))
            if i0 in used or i1 in used or key in new:continue
            used.update([i0,i1]);new.add(key)
            f[i0]=[c[k],a[k],d[k]];f[i1]=[c[k],d[k],b[k]]
        if not used:break
    return f

def enrich(p,n,h):
    # Evaluate the first-order jets at six tangent sites per sample.
    x=unit(np.cross(n,np.where(abs(n[:,:1])<.85,[1.,0.,0.],[0.,1.,0.])))
    y=np.cross(n,x)
    a=np.arange(6)*np.pi/3
    delta=x[:,None]*np.cos(a)[None,:,None]+y[:,None]*np.sin(a)[None,:,None]
    q=(p[:,None]+delta*h[:,None,None]*.50).reshape(-1,3)
    tree=cKDTree(p)
    d,idx=tree.query(q,k=12)
    w=np.exp(-(d/(.78*h[idx[:,0],None]))**2)
    w/=w.sum(1)[:,None]
    planes=np.einsum('ijk,ijk->ij',q[:,None]-p[idx],n[idx])
    norm=unit((w[:,:,None]*n[idx]).sum(1))
    q-=norm*(w*planes).sum(1)[:,None]
    return np.vstack([p,q]),np.vstack([n,norm])

def voxel(m,step,sigma,span):
    # Rasterize crossing depths parallel to X, pair entry and exit events.
    # The head ends below the cutting plane, so there is no crossing from the neck opening.
    from scipy.ndimage import gaussian_filter, binary_closing, binary_fill_holes
    from skimage.morphology import ball
    v=np.asarray(m.vertices)
    f=np.asarray(m.triangles)
    lo=np.array([-2.15,Y_CUT-step*round(.34/step),-2.20])
    hi=np.array([2.03,4.19,2.85])
    shape=np.ceil((hi-lo)/step).astype(int)+1
    crossing=np.zeros(shape,dtype=np.int8)
    emit((v-lo)/step,np.asarray(f,dtype='i4'),crossing)
    # Use the oriented intersection count rather than even/odd at tangencies.
    vol=np.cumsum(crossing,axis=0,dtype='int16')>0
    vol=binary_fill_holes(binary_closing(vol,structure=ball(span)))
    # Continuous distances within a narrow band remove aliasing of the voxel signs.
    from scipy.ndimage import maximum_filter,minimum_filter
    band=maximum_filter(vol,size=9)!=minimum_filter(vol,size=9)
    x,y,z=np.nonzero(band)
    ray=o3d.t.geometry.RaycastingScene(nthreads=8)
    ray.add_triangles(o3d.t.geometry.TriangleMesh.from_legacy(m))
    d=ray.compute_distance((lo+np.c_[x,y,z]*step).astype('f4'),nthreads=8).numpy()
    sdf=np.where(vol,4.,-4.).astype('f4')
    sdf[x,y,z]*=np.minimum(d/(step*4),1.)
    vol=gaussian_filter(sdf,sigma)
    slice_id=round(.34/step)
    lo[1]=Y_CUT
    vs,ts,_,_=marching_cubes(vol[:,slice_id:,:],.000071,spacing=(step,)*3,allow_degenerate=False,gradient_direction='ascent')
    vs=vs.astype('f8')+lo
    # Orient outwards.
    if (f_norms(vs,ts)*(vs[ts[:,0]]-[0,1,0])).sum()<0:ts=ts[:,::-1]
    return o3d.geometry.TriangleMesh(o3d.utility.Vector3dVector(vs),o3d.utility.Vector3iVector(ts)).simplify_quadric_decimation(105000,boundary_weight=50)
from numba import njit
@njit
def emit(v,f,vol):
    nx,ny,nz=vol.shape
    for i,j,k in f:
        a,b,c=v[i],v[j],v[k]
        u=b-a;w=c-a
        det=u[1]*w[2]-w[1]*u[2]
        if abs(det)<1e-10: continue
        for y in range(max(0,int(min(a[1],b[1],c[1]))),min(ny,1+int(max(a[1],b[1],c[1])))):
            for z in range(max(0,int(min(a[2],b[2],c[2]))),min(nz,1+int(max(a[2],b[2],c[2])))):
                s=((y-a[1])*w[2]-(z-a[2])*w[1])/det
                t=((z-a[2])*u[1]-(y-a[1])*u[2])/det
                if s>=0 and t>=0 and s+t<=1:
                    x=int(np.ceil(a[0]+s*u[0]+t*w[0]))
                    if 0<=x<nx:vol[x,y,z]+=1 if det<0 else -1
def poisson(p,n,sc,span):
    pc=cloud(p,n)
    m,_=o3d.geometry.TriangleMesh.create_from_point_cloud_poisson(pc,depth=8,scale=sc,linear_fit=False,n_threads=4)
    m=voxel(m,.019,1.48,span)
    v=np.asarray(m.vertices).copy();t=skin(np.asarray(m.triangles).copy())
    ids,inv=np.unique(t,return_inverse=True);t=inv.reshape(t.shape);v=v[ids]
    e=np.vstack([t[:,[0,1]],t[:,[1,2]],t[:,[2,0]]])
    edges,ct=np.unique(np.sort(e,axis=1),axis=0,return_counts=True)
    v[edges[ct==1].flatten(),1]=Y_CUT

    return v,t

def validate(v,t):
    info=check(v,t)
    m=o3d.geometry.TriangleMesh(o3d.utility.Vector3dVector(v),o3d.utility.Vector3iVector(t))
    info['vertex_manifold']=m.is_vertex_manifold()
    issues=np.asarray(m.get_self_intersecting_triangles())
    print('contacts',len(issues),v[t[issues[:5,0]]].mean(axis=1),flush=True)
    info['self_intersection']=bool(len(issues))
    info['valid']=(info['euler']==1 and info['used']==len(v) and info['components']==1 and info['vertex_manifold'] and
        not(info['self_intersection'] or info['nonmanifold'] or info['boundary_above_cut'] or info['misoriented']))
    print('valid',info['valid'],'self intersection',info['self_intersection'],flush=True)
    return info

def output(p,n,h,f):
    info=validate(p,f)
    assert info['valid']
    bpa=pivoting(p,n,.137,(.4,.6,.77,.92,1.21,1.68,2.3))
    bpainfo=check(p,bpa)
    # Use each node's estimated normal, stabilised on steep folds.
    nq=unit(n+.65*v_norms(p,f))
    q,u=enrich(p,nq,h)
    sc=1.12
    for span in [2,3,4]:
        v,t=poisson(q,u,sc,span)
        info2=validate(v,t)
        if info2['valid']:break
    assert info2['valid']
    np.savez('sites.npz',p=p,n=n,h=h,f=f)
    np.savez('poisson.npz',v=v,f=t)
    np.savetxt('points.xyz',p,fmt='%.9f')
    np.savetxt('oriented.xyzn',np.c_[p,n],fmt='%.9f')
    save_obj('triangles.obj',p,f)
    save_obj('implicit.obj',v,t)
    assert np.array_equal(np.loadtxt('points.xyz'),np.loadtxt('triangles.obj',skiprows=1,max_rows=len(p),usecols=(1,2,3)))
    Path('topology.json').write_text(json.dumps({'triangles':info,'implicit':info2,'Poisson_scale':sc,'closing_radius':span,'BPA_comparison':bpainfo},indent=2))
    return v,t


def exterior(p,n,h):
    # The source scan includes internal eye sockets. Keep the outer eyelid.
    x,y,z=p.T
    eye=(np.abs(x+.1)<1.10) & (np.abs(x+.10)>.225) & (y>1.28)&(y<2.10)&(z>.91)
    tree=cKDTree(p[:,:2]);keep=np.ones(len(p),bool)
    for i in np.flatnonzero(eye):
        nearby=tree.query_ball_point(p[i,:2],.083)
        if z[i]<z[nearby].max()-.178 or n[i,2]<-.1:
            keep[i]=False
    return p[keep],n[keep],h[keep]
if __name__=='__main__':
    p,n,h,_=sample(.137)
    p,n,h,f=refine(*exterior(p,n,h))
    f=regularize(p,f)
    v,t=output(p,n,h,f)
