"""A four-junction, three-handle GPC example.  All coordinates are procedural."""
from collections import defaultdict
from itertools import product
from pathlib import Path
import json
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve

TEAL, RED, GOLD, VIOLET, INK = '#6BAEAA', '#CD927D', '#f8db88', '#ccc6db', '#45484d'
PALETTE = [TEAL, RED, GOLD, VIOLET, INK]
N = 8

def framework():
    # A trivalent K4 graph, thickened in the plane. Each T is one junction
    # block and its three adjacent half-arms. The 2D squares are CCW.
    w, r = .57, 3.34
    def pair(a, s):
        d = np.array([np.cos(a), np.sin(a)])
        return s*d - w*d[::-1]*[-1,1], s*d + w*d[::-1]*[-1,1]
    def radial(a, p):
        return np.array(p) @ np.array([[np.cos(a), np.sin(a)],[-np.sin(a), np.cos(a)]])
    angles = np.deg2rad([90,210,330])
    corners = [radial(a, [[r-w,-w],[r+w,-w],[r+w,w],[r-w,w]]) for a in angles]
    c = np.array([[-w,-w],[w,-w],[w,w],[-w,w]])
    inner = [pair(a, r*.5) for a in angles]
    blocks = []
    for j,a in enumerate(angles):
        A,B,C,D = corners[j]
        E,F = radial(a+np.pi/3, [[r*.85-w,0],[r*.85+w,0]])
        G,H = radial(a-np.pi/3, [[r*.85-w,0],[r*.85+w,0]])
        P,Q = inner[j]
        blocks.extend([corners[j],[D,C,F,E],[P,A,D,Q],[G,H,B,A]])
    blocks.append(c)
    for (P,Q),i in zip(inner,[2,3,1]):
        blocks.append([c[i],P,Q,c[(i+1)%4]])
    xy = np.asarray(blocks)
    # A gentle nonplanar crown gives depth to the middle junction.
    x, y = xy.transpose(2,0,1)
    z = 1.06*np.exp(-(x*x+y*y)/3.8)+.10*y
    half = w*(1+.17*np.exp(-(x*x+y*y)/5.0))
    out = np.stack([np.dstack((x,y,z-half)),np.dstack((x,y,z+half))],axis=2)
    return out[:,[0,3,1,2]].reshape(16,2,2,2,3)

def grid(base,n):
    t = np.linspace(0.,1.,n+1)
    a = np.stack([1-t,t],axis=1)
    xyz = np.einsum('ia,jb,kc,nabcd->nijkd',a,a,a,base,optimize=True)
    unique,idx = np.unique(xyz.reshape(-1,3).round(9),axis=0,return_inverse=True)
    return unique,idx.reshape(xyz.shape[:-1])

def face(blocks,b,a,s):
    v = blocks[b].transpose((a,(a+1)%3,(a+2)%3))
    return v[-1] if s else v[0,::-1]

def connectivity(ids):
    domain = defaultdict(list)
    for i in product(range(16),range(3),range(2)):
        f = face(ids,*i)
        domain[tuple(sorted(f[::len(f)-1,::len(f)-1].flat))].append(i)
    external = [l[0] for l in domain.values() if len(l)==1]
    pairs = [l for l in domain.values() if len(l)==2]
    assert len(external)==60 and len(pairs)==18
    return external,pairs

def squares(a):
    return np.stack([a[...,:-1,:-1],a[...,1:,:-1],a[...,1:,1:],a[...,:-1,1:]],-1).reshape(-1,4)

def edges(q):
    ee = np.stack([q,np.roll(q,-1,axis=1)],axis=-1).reshape(-1,2)
    u,idx,c = np.unique(np.sort(ee,axis=1),axis=0,return_inverse=True,return_counts=True)
    assert np.all(c==2)
    assert np.all(np.bincount(idx.ravel(),np.sign(ee[:,1]-ee[:,0]))==0)
    return u,idx.reshape(-1,4)

def average(idx,x,n):
    i = idx.ravel()
    s = np.zeros((n,3))
    np.add.at(s,i,x.reshape(-1,3))
    return s/np.maximum(np.bincount(i,minlength=n)[:,None],1)

def round_shell(x,shell):
    # Catmull-Clark subdivision on the welded exterior, including all branch seams.
    stride = N
    while stride>1:
        coarse = shell[:,::stride,::stride]
        q = squares(coarse)
        u,_ = edges(q)
        old = np.unique(u)
        fp = x[q].mean(1)
        mp = x[u].mean(1)
        favg = average(q,np.repeat(fp,4,axis=0),len(x))
        mavg = average(u,np.repeat(mp,2,axis=0),len(x))
        n = np.bincount(u.ravel())[old,None]
        x[old] += (favg[old]+2*mavg[old]-3*x[old])/n
        f = shell[:,::stride//2,::stride//2]
        x[f[:,1::2,1::2].ravel()] = fp
        mi = np.stack([f[:,1::2,::2][:,:,:-1],f[:,2::2,1::2],
                       f[:,1::2,2::2],f[:,::2,1::2][:,:-1]],axis=-1).reshape(-1,4)
        avg = average(mi,np.repeat(fp,4,axis=0),len(x))
        _,ind = edges(q)
        mid = np.empty(len(u),int)
        mid[ind] = mi
        x[mid] = .5*(mp+avg[mid])
        stride //= 2

def laplace(x,patches):
    interior = (slice(None),)+(slice(1,-1),)*(patches.ndim-1)
    core = patches[interior].ravel()
    lookup = np.full(len(x),-1)
    lookup[core] = np.arange(len(core))
    assert np.unique(core).size==len(core)
    adj = np.stack([np.roll(patches,d,axis=a)[interior].ravel()
                    for a in range(1,patches.ndim) for d in (-1,1)],axis=1)
    l = lookup[adj]
    ii,jj = np.where(l>=0)
    m = coo_matrix((-np.ones(len(ii)),(ii,l[ii,jj])),shape=(len(core),)*2).tocsr()
    m.setdiag(adj.shape[1])
    rhs = np.where((l<0)[...,None],x[adj],0).sum(1)
    x[core] = spsolve(m,rhs)
    return float(abs(x[core]-x[adj].mean(1)).max())

def basis(t):
    u = 1-t
    return np.array([u**3,3*u*u*t,3*u*t*t,t**3]).T

def fit(base,X,ids):
    # Global least squares on a C0-connected cubic Bezier volume complex.
    _, controls = grid(base,3)
    ix = controls.reshape(16,-1)
    t = np.linspace(0,1,N+1)
    a = basis(t)
    M = np.kron(np.kron(a,a),a)
    gram = np.tile(M.T@M,(16,1,1))
    i,j = np.broadcast_arrays(ix[:,:,None],ix[:,None,:])
    mat = coo_matrix((gram.ravel(),(i.ravel(),j.ravel()))).tocsc()
    rhs = np.zeros((mat.shape[0],3))
    np.add.at(rhs,ix,M.T@X[ids].reshape(16,-1,3))
    coeff = spsolve(mat,rhs)
    vals = (M@coeff[ix]).reshape(ids.shape+(3,))
    fitx = np.zeros_like(X)
    fitx[ids] = vals
    seam = float(abs(vals-fitx[ids]).max())
    d = np.array([-3*(1-t)**2,3*(1-t)*(1-3*t),3*t*(2-3*t),3*t*t]).T
    der = [np.kron(np.kron(p,q),r)@coeff[ix] for p,q,r in [(d,a,a),(a,d,a),(a,a,d)]]
    jac = np.linalg.det(np.stack(der,axis=2))
    return fitx,coeff,controls,dict(free_controls=len(coeff),max_interface_error=seam,
        min_spline_sample_det=float(jac.min()),spline_samples=int(jac.size),
        fit_rms=float(np.sqrt(((fitx-X)**2).sum(1).mean())))

def compute():
    base = framework()
    x,ids = grid(base,N)
    ext,pairs = connectivity(ids)
    shell = np.array([face(ids,*i) for i in ext])
    q = squares(shell)
    e,_ = edges(q)
    chi = int(np.unique(q).size-len(e)+len(q))
    assert chi == -4
    original = x.copy()
    round_shell(x,shell)
    x[:] = .925*x+.075*original
    shared = np.asarray([face(ids,*p) for p,_ in pairs])
    e2 = laplace(x,shared)
    e3 = laplace(x,ids)
    fitx,coeff,controls,m = fit(base,x,ids)
    det = []
    for i,j,k in product(range(2),repeat=3):
        sl = [slice(0,-1),slice(1,None)]
        p = x[ids]
        det.append(np.linalg.det(np.stack([np.diff(p,axis=1)[:,:,sl[j],sl[k]],
           np.diff(p,axis=2)[:,sl[i],:,sl[k]],np.diff(p,axis=3)[:,sl[i],sl[j],:]],axis=-1)))
    m.update(chi=chi,genus=1-chi//2,interfaces=len(pairs),blocks=len(ids),external_faces=len(ext),
             block_adjacency=[[a[0],b[0]] for a,b in pairs],harmonic_max_error=e3,
             face_harmonic_max_error=e2,hex_count=16*N**3,hex_corners=int(np.size(det)),
             min_hex_corner_det=float(np.min(det)))
    return base,x,ids,ext,pairs,fitx,coeff,controls,m

def hex_bound(P):
    # det of a trilinear cell is at most quadratic in each parameter.
    # Evaluate at tensor nodes (0, 1/2, 1) and change to Bernstein coefficients.
    h=P.shape[1]-1
    cells=P[:,:-1,:-1,:-1].size//3
    nodes=np.stack([P[:,i:i+h,j:j+h,k:k+h] for i,j,k in product(range(2),repeat=3)],axis=-2)
    nodes=nodes.reshape(cells,2,2,2,3)
    B=np.array([[1,0],[.5,.5],[0,1]])
    D=np.array([[-1,1]]*3)
    d=[np.einsum("ia,jb,kc,nabcd->nijkd",a,b,c,nodes,optimize=True)
       for a,b,c in ((D,B,B),(B,D,B),(B,B,D))]
    jac=np.linalg.det(np.stack(d,axis=-2))
    for axis in (1,2,3):
        a=np.moveaxis(jac,axis,0)
        a[1]=2*a[1]-.5*(a[0]+a[2])
    return float(jac.min())

def spline_bound(coeff,controls):
    # det DB has tensor degree (8,8,8). Convert products by convolution
    # of binomial-weighted Bernstein coefficients.
    import math
    from itertools import permutations
    from scipy.signal import convolve
    def weights(shape):
        p,q,r=[np.array([math.comb(n-1,k) for k in range(n)]) for n in shape]
        return p[:,None,None]*q[None,:,None]*r[None,None,:]
    bounds=[]
    for pp in coeff[controls]:
        d = [3*np.diff(pp,axis=a) for a in range(3)]
        d = [x*weights(x.shape[:3])[...,None] for x in d]
        det=0
        for i,j,k in permutations(range(3)):
            sign=1 if (i+1)%3==j else -1
            det+=sign*convolve(convolve(d[0][...,i],d[1][...,j]),d[2][...,k])
        bounds.append(float(np.min(det/weights(det.shape))))
    return min(bounds)

def norm(a):
    return a / np.linalg.norm(a,axis=-1,keepdims=True)

def triang(q):
    return q[:,[0,1,2,0,2,3]].reshape(-1,3)

def boxedges(f):
    return [f[0],f[-1],f[:,0],f[:,-1]]

def rod(points,radius,sides=5):
    d=norm(np.gradient(points,axis=0))
    u=norm(np.cross(d[0],np.eye(3)[np.argmin(abs(d[0]))]))
    # Rotation-minimizing frame along a polyline.
    ring=[]
    t=np.arange(sides)*2*np.pi/sides
    for v,w in zip(points,d):
        u=norm(u-u.dot(w)*w)
        ring.append(v+radius*(np.cos(t)[:,None]*u+np.sin(t)[:,None]*np.cross(w,u)))
    q=np.arange(len(points)*sides).reshape(-1,sides)
    cells=squares(np.c_[q,q[:,0]].T)
    return np.vstack(ring),triang(cells)

def bands(x,f,stride=2):
    # Thin, outward-offset ribbons follow parameter lines. Each face has
    # two families of regular samples. Seams use one half-width per face.
    v=x[f]
    a,b=np.gradient(v,axis=(0,1))
    n=norm(np.cross(a,b))
    for axis in range(2):
        for i in range(0,len(v),stride):
            w=.0135 if stride==2 else .018
            points=v[i]+n[i]*.0075
            d=norm(a[i])*w
            p1=points-d*(i!=0)
            p2=points+d*(i!=len(v)-1)
            if axis: p1,p2=p2,p1
            yield np.vstack((p1,p2)),triang(squares(np.arange(len(points)*2).reshape(2,-1)))
        v=v.transpose(1,0,2)
        n=n.transpose(1,0,2)
        a=b.transpose(1,0,2)

def build():
    base,x,ids,ext,pairs,fitx,coeff,controls,m=compute()
    m['min_det_bernstein_coefficient']=spline_bound(coeff,controls)
    m['min_hex_bernstein_coefficient']=hex_bound(x[ids])
    assert m['min_hex_bernstein_coefficient']>0
    # Explicit orientation correspondences are encoded by shared global node IDs.
    for p,q in pairs:
        assert np.array_equal(np.sort(face(ids,*p).flat),np.sort(face(ids,*q).flat))
        assert np.array_equal(np.sort(face(controls,*p).flat),np.sort(face(controls,*q).flat))
    np.savez_compressed(Path(__file__).resolve().parent/'gpc.npz',
        corners=base,xyz=x,blocks=ids,external=np.array(ext),interfaces=np.array(pairs),
        controls=coeff,control_ids=controls,spline_xyz=fitx)
    assert m['min_hex_corner_det']>0 and m['min_det_bernstein_coefficient']>0
    assert m['harmonic_max_error']<1e-10 and m['max_interface_error']<1e-10
    meshes=defaultdict(list)
    spacing=8.36
    def add(color,p,t):
        meshes[color].append((p,t))
    def patch(color,xx,f):
        add(color,xx[f].reshape(-1,3),triang(squares(np.arange(f.size).reshape(f.shape))))
    def panel(num,angle=12,zoom=1):
        # Orthographic local framing, world convention +Z up and -Y observer.
        pts=np.vstack([v for k in meshes for v,_ in meshes[k][start[k]:]])
        a=np.deg2rad(angle)
        s,c=np.sin(a),np.cos(a)
        r=np.array([[1,0,0],[0,-s,c],[0,-c,-s]])
        pts=pts@r
        cent=.5*(pts.max(0)+pts.min(0))
        scale=min(7.65/np.ptp(pts[:,0]),7.48/np.ptp(pts[:,2]))*zoom
        delta=np.array([spacing*(num%4-1.5),0,4.08*(1-2*(num//4))])
        for k in meshes:
            for i in range(start[k],len(meshes[k])):
                v,t=meshes[k][i]
                meshes[k][i]=((v@r-cent)*scale+delta,t)
            start[k]=len(meshes[k])
    start=defaultdict(int)
    color=[GOLD,VIOLET,TEAL,RED]
    for idx in ext:
        patch(color[idx[0]//4],x,face(ids,*idx))
    panel(0)
    # Split at the six T-to-T interfaces to reveal the four-block construction.
    shift=.12*base[::4].mean((1,2,3))
    for idx in ext+[a for pair in pairs if pair[0][0]//4!=pair[1][0]//4 for a in pair]:
        b=idx[0]
        patch(color[b%4],x+shift[b//4],face(ids,*idx))
    panel(1)
    # Assembled block outlines.
    paths={}
    for idx in ext:
        f=face(ids,*idx)
        patch(VIOLET,x,f)
        for l in boxedges(f):
            paths[tuple(sorted((l[0],l[-1])))]=l
    for l in paths.values():
        add(INK,*rod(x[l],.026,5))
    panel(2)
    # Enlarge one T and separate the four edge cages. The colored
    # faces are the three arm sections that attach to the junction.
    th=np.deg2rad(29)
    spin=np.array([[np.cos(th),0,-np.sin(th)],[0,1,0],[np.sin(th),0,np.cos(th)]])
    for j in range(4):
        paths={}
        delta=np.array([[0,0,0],[-.75,-.15,0],[0,-1.45,0],[.75,-.15,0]])[j]
        y=(x+delta)@spin
        for a,s in product(range(3),range(2)):
            f=face(ids,j,a,s)
            for l in boxedges(f):
                paths[tuple(sorted((l[0],l[-1])))]=l
        for a,b in pairs:
            if a[0]==0 and b[0]==j:
                patch(color[j%4],y,face(ids,*b))
        for l in paths.values():
            add(INK,*rod(y[l],.022,6))
    panel(3,angle=31,zoom=.98)
    # The dual graph has a cube for every block and an edge for every shared face.
    ctr=base.mean((1,2,3))
    ctr[:,2]=0
    v,ix=grid(np.array([np.array(list(product([-.265,.265],repeat=3))).reshape(2,2,2,3)]),1)
    quads=np.vstack([squares(face(ix,0,a,s)) for a,s in product(range(3),range(2))])
    th=np.deg2rad(-17)
    rot=np.array([[np.cos(th),np.sin(th),0],[-np.sin(th),np.cos(th),0],[0,0,1]])
    for j,pt in enumerate(ctr):
        add(color[j%4],v@rot+pt,triang(quads))
    for a,b in pairs:
        add(INK,*rod(ctr[[a[0],b[0]]],.047,8))
    panel(4,angle=25)
    # The discrete volume, a cut through three interfaces, and the fitted spline.
    for num in [5,6,7]:
        xx=fitx if num==7 else x
        remaining=[idx for idx in ext if num!=6 or idx[0]>=4]
        caps=[b for a,b in pairs if a[0]<4 and b[0]>=4] if num==6 else []
        for idx in remaining+caps:
            f=face(ids,*idx)
            patch(GOLD if idx in caps else TEAL if num==7 else VIOLET,xx,f)
            for v,q in bands(xx,f,4 if num==7 else 2):
                add(INK,v,q)
        panel(num,angle=35 if num==6 else 12)
    result=[]
    for k,label,c in zip(['teal','red','gold','violet','ink'],
                     ['青绿分块与三次体样条','珊瑚红分块','金色分块与剖面','紫灰分块与调和网格','块边界、邻接与参数线'],PALETTE):
        vertices,faces=zip(*meshes[c])
        offset=np.cumsum([0]+list(map(len,vertices)))
        result.append((k,label,c,np.vstack(vertices),np.vstack([f+i for i,f in zip(offset,faces)])))
    m['triangle_count']=sum(len(p[-1]) for p in result)
    m['panels']=['T components','block subdivision','block boundaries','detail of one T',
                 'dual graph','harmonic parameter grid','section after removing top T','cubic volume']
    return result,m

if __name__=='__main__':
    print(json.dumps(build()[1],indent=2))
