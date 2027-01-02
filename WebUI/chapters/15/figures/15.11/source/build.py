"""Original, genus-two amphora for an educational reconstruction of Fig. 15.11."""
from pathlib import Path
import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.sparse import coo_matrix, csgraph
from scipy.sparse.linalg import spsolve

N = 72
outer = PchipInterpolator([0,.07,.13,.19,.3,.7,1.24,1.68,2.1,2.65,2.91,3.38,3.8,4,4.09,4.16],
                          [.67,.74,.74,.68,.7,.97,1.23,1.29,1.18,.8,.68,.6,.64,.78,.83,.79])
inner = PchipInterpolator([.43,.55,.85,1.45,1.81,2.2,2.75,3.4,3.85,4.16],
                          [.4,.6,.89,1.055,1.06,.905,.525,.405,.45,.615])
L, H = 2.84, 3.81
def vase():
    # The two handles join square ports in the surface parameter grid.
    z=np.r_[.0,.04,.07,.13,.16,.19,np.linspace(.25,L-.155,32),
            np.linspace(L-.155,L+.155,7)[1:],np.linspace(L+.155,H-.155,10)[1:],
            np.linspace(H-.155,H+.155,7)[1:],4.,4.04,4.09,4.13,4.16]
    q=np.linspace(4.16,.43,42)
    r=np.r_[.19,.4,.57,outer(z),.74,.66,inner(q),.29,.15]
    h=np.r_[-.014,-.010,-.005,z,4.182,4.182,q,.38,.36]
    a=np.arange(N)*2*np.pi/N
    v=np.stack([r[:,None]*np.cos(a),r[:,None]*np.sin(a),np.repeat(h[:,None],N,axis=1)],-1).reshape(-1,3).tolist()
    foot=len(v);v.extend([[0,0,-.016],[0,0,.355]])
    ports=[np.argmin(abs(h[:len(z)+3]-height)) for height in (L,H)]
    def idx(i,j):return i*N+j%N
    f=[]
    for j in range(N):
        f.extend([[foot,(j+1)%N,j],[foot+1,idx(len(h)-1,j),idx(len(h)-1,j+1)]])
        for i in range(len(h)-1):
            if any(p-3<=i<p+3 for p in ports) and (j+3)%(N//2)<6:continue
            b,c,d,e=idx(i,j),idx(i,j+1),idx(i+1,j+1),idx(i+1,j)
            f.extend([[b,c,d],[b,d,e]] if (i+j)%2 else [[b,c,e],[c,d,e]])
    k=np.arange(-3,3)
    x=np.r_[k,k*0+3,-k,k*0-3];y=np.roll(x,6)
    t=np.arctan2(y,x)
    for side in (1,-1):
        base=0 if side==1 else N//2
        rings=[[idx(ports[0]+j,base+i) for i,j in zip(x,y)]]
        # Cubic Bezier centreline, swept in the normal plane.
        for u in np.linspace(0,1,37)[1:-1]:
            a=1-u
            X=outer(L)*a**3+1.633*3*a*u+outer(H)*u**3
            Z=L+(H-L)*(3*u*u-2*u**3)
            dX=3*(-outer(L)*a*a+1.633*(1-2*u)+outer(H)*u*u)
            dZ=(H-L)*6*a*u
            theta=np.arctan2(dZ,dX)
            rad=.147+.027*(2*u-1)**4
            rings.append(np.arange(len(v),len(v)+len(t)))
            v.extend(np.c_[side*(X-rad*np.sin(t)*np.sin(theta)+a**9*(outer(L+rad*np.sin(t))-outer(L))+u**9*(outer(H-rad*np.sin(t))-outer(H))),
                           side*rad*np.cos(t), Z+rad*np.sin(t)*np.cos(theta)].tolist())
        rings.append([idx(ports[1]-j,base+i) for i,j in zip(x,y)])
        for q,r0 in zip(rings,rings[1:]):
            for j in range(len(x)):
                b,c,d,e=q[j-1],q[j],r0[j],r0[j-1]
                f.extend([[b,c,d],[b,d,e]])
    used,f=np.unique(f,return_inverse=True)
    return np.array(v)[used],f.reshape(-1,3)

def check(v,f):
    e=np.vstack([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]])
    key=e[:,0]*len(v)+e[:,1]
    assert len(np.unique(key))==len(key) and np.all(np.sort(key)==np.sort(e[:,1]*len(v)+e[:,0]))
    assert len(v)-len(e)//2+len(f)==-2
    graph=coo_matrix((np.ones(len(e)),e.T),shape=(len(v),len(v))).tocsr()
    assert csgraph.connected_components(graph,directed=False)[0]==1
    a,b,c=v[f].transpose(1,0,2)
    assert np.min(np.linalg.norm(np.cross(b-a,c-a),axis=1))>1e-10
    assert np.sum(a*np.cross(b,c))>0
    return graph

def harmonic(v,f,graph,top=(-.55,.50,4.18)):
    # Positive inverse-length weights on the mesh edges give a discrete
    # harmonic field with a maximum principle.
    i,j=graph.nonzero()
    graph.data[:]=1/np.linalg.norm(v[i]-v[j],axis=1)
    A=csgraph.laplacian(graph).tocsr()
    p0=int(v[:,2].argmin());p1=int(np.linalg.norm(v-top,axis=1).argmin())
    fixed=[p0,p1];free=np.setdiff1d(np.arange(len(v)),fixed)
    u=np.zeros(len(v));u[p1]=1
    u[free]=spsolve(A[free][:,free],-(A@u)[free])
    residual=np.max(abs((A@u)[free]))
    # At each vertex count the transitions between the upper and lower
    # links. A simple saddle has four, an extremum has zero.
    turns=np.zeros(len(v),int)
    for a,b,c in (f.T,np.roll(f,1,axis=1).T,np.roll(f,-1,axis=1).T):
        np.add.at(turns,a,(u[b]<u[a])!=(u[c]<u[a]))
    ids=np.flatnonzero(turns==4)
    ids=ids[np.argsort(u[ids])]
    assert np.sum(turns==0)==2 and len(ids)==4 and turns.max()==4
    assert residual<1.e-9 and min(abs(u[i]-u[j]))>0
    return u,np.array(fixed),ids,float(residual)

def section(v,f,z):
    edges={}
    for i,j,k in f[np.any(v[f,2]>z,axis=1)&np.any(v[f,2]<z,axis=1)]:
        edge=[]
        for a,b in ((i,j),(j,k),(k,i)):
            if (v[a,2]>z)!=(v[b,2]>z):
                edge.append(tuple(sorted((int(a),int(b)))))
        a,b=edge
        edges.setdefault(a,[]).append(b)
        edges.setdefault(b,[]).append(a)
    loops=[]
    while edges:
        a=next(iter(edges)); node=a; loop=[]
        while True:
            i,j=node
            loop.append(v[i]+(z-v[i,2])/(v[j,2]-v[i,2])*(v[j]-v[i]))
            b,c=edges.pop(node)
            node=b if b in edges else c
            if node not in edges:break
        loops.append(np.array(loop))
    return sorted(loops,key=lambda p:np.ptp(p[:,1]),reverse=True)
def approx(loops):
    # Pair of rectangles for each round profile, plus support rectangles
    # for the handle stems / joints. Signed rectangles preserve the cavity.
    rect=[]
    def add(a,b,c,sign=1):rect.append([min(a,b),max(a,b),c,sign])
    for k,loop in enumerate(loops[:2]):
        r=loop[:,1].max();s=1 if k==0 else -1
        a,b=np.round([(.97 if k==1 else .94)*r/.04,.56*r/.04])*.04
        add(-a,a,b,s);add(-b,b,a,s)
        if k==0 and loop[:,0].max()>1.6*r:
            w=round(loop[:,0].max()/.04)*.04
            for sign in [-1,1]:add(sign*(a-.04),sign*w,.16)
    if len(loops)==4:
        for loop in loops[2:]:
            x0,x1=loop[:,0].min(),loop[:,0].max()
            if x1<0:x0,x1=-x1,-x0;sign=-1
            else:sign=1
            add(sign*np.floor(x0/.08)*.08,sign*np.ceil(x1/.04)*.04,.16)
    return np.round(rect,6)

def grid(rects):
    a,b,c,s=np.concatenate(rects).T
    x=np.unique(np.r_[a,b]);y=np.unique(np.r_[c,-c])
    X=.5*(x[:-1,None]+x[1:,None]);Y=.5*(y[None,:-1]+y[None,1:])
    M=[]
    for rect in rects:
        m=np.zeros((len(x)-1,len(y)-1),bool)
        for a,b,c,s in rect:
            m[(X>a)&(X<b)&(abs(Y)<c)]=s>0
        M.append(m)
    return x,y,np.stack(M,axis=2)

def boundary(x,y,z,m):
    # Extract only the exterior. Horizontal faces are exactly the symmetric
    # difference of the polygons in the two adjacent intervals.
    x,y,z=map(np.array,(x,y,z))
    quads=[];types=[]
    for k in (0,1,2):
        jump=np.diff(np.pad(m.astype(int),[(int(t==k),)*2 for t in range(3)]),axis=k)
        p=np.argwhere(jump)
        e,f=np.eye(3,dtype=int)[[(k+1)%3,(k+2)%3]]
        q=np.stack((p,p+e,p+e+f,p+f),axis=1)
        reverse=jump[tuple(p.T)]>0
        q[reverse]=q[reverse,::-1]
        quads.extend(q);types.extend([k]*len(p))
    points,ids=np.unique(np.array(quads).reshape(-1,3),axis=0,return_inverse=True)
    verts=np.c_[x[points[:,0]],y[points[:,1]],z[points[:,2]]]
    return verts,ids.reshape(-1,4)[:,[0,1,2,0,2,3]].reshape(-1,3),np.repeat(types,2)
def ortho_paths(x,y,m):
    neighbors={}
    def add(a,b):
        neighbors.setdefault(a,[]).append(b)
        neighbors.setdefault(b,[]).append(a)
    for i,j in np.argwhere(np.diff(np.pad(m,((1,1),(0,0))),axis=0)):
        add((x[i],y[j]),(x[i],y[j+1]))
    for i,j in np.argwhere(np.diff(np.pad(m,((0,0),(1,1))),axis=1)):
        add((x[i],y[j]),(x[i+1],y[j]))
    loops=[]
    while neighbors:
        p=next(iter(neighbors));loop=[]
        while p in neighbors:
            loop.append(p);a,b=neighbors.pop(p)
            p=a if a in neighbors else b
        q=np.array(loop)
        q=q[np.all(np.roll(q,-1,axis=0)!=np.roll(q,1,axis=0),axis=1)]
        loops.append(np.c_[q,np.zeros(len(q))])
    return loops

def pipe(q,r,k=6):
    d=np.roll(q,-1,axis=0)-q
    d/=np.linalg.norm(d,axis=1,keepdims=True)
    a=.5*(np.roll(d,1,axis=0)+d)
    # Mitred joints at the corners of the fitted polygons.
    n=np.c_[a[:,1],-a[:,0],a[:,2]]/np.sum(a*a,axis=1,keepdims=True)
    t=2*np.pi*np.arange(k)/k
    ring=q[:,None,:]+r*(n[:,None,:]*np.cos(t)[None,:,None]+np.c_[0*t,0*t,np.sin(t)])
    x=np.arange(len(q)*k).reshape(-1,k)
    y=np.roll(x,-1,axis=1)
    ids=np.stack([x,y,np.roll(y,-1,axis=0),np.roll(x,-1,axis=0)],axis=-1).reshape(-1,4)
    return ring.reshape(-1,3),ids[:,[0,1,2,0,2,3]].reshape(-1,3)

def ball(p,r,n=10):
    a=np.arange(2*n)*np.pi/n
    b=np.arange(1,n)*np.pi/n
    v=np.stack([np.outer(np.sin(b),np.cos(a)),np.outer(np.sin(b),np.sin(a)),np.outer(np.cos(b),np.ones_like(a))],-1)
    v=np.vstack([[0,0,1],v.reshape(-1,3),[0,0,-1]])
    i=np.arange(1,len(v)-1).reshape(-1,n*2)
    j=np.roll(i,-1,axis=1);f=[]
    for k in range(n*2):
        f.extend([[0,i[0,k],j[0,k]],[len(v)-1,j[-1,k],i[-1,k]]])
        for l in range(n-2):
            f.extend([[i[l,k],i[l+1,k],j[l+1,k]],[i[l,k],j[l+1,k],j[l,k]]])
    return p+r*v,np.array(f)

def move(v,x,z,angle=90,turn=0,scale=1):
    a,b=np.deg2rad([angle,turn])
    X,Y,Z=v.T
    A=X*np.cos(b)-Y*np.sin(b);B=Y*np.cos(b)+X*np.sin(b)
    return scale*np.c_[A,B*np.cos(a)-Z*np.sin(a),B*np.sin(a)+Z*np.cos(a)]+[x,0,z]

def build():
    v,f=vase();graph=check(v,f)
    u,p,s,res=harmonic(v,f,graph)
    # Group the four saddles into two narrow horizontal bands.
    heights=np.sort(v[s,2])
    breaks=np.array([0,.143,.365,.556,.70,.875,1.14,1.51,1.86,2.10,2.31,2.51,2.69,
                     np.mean(heights[:2]),np.mean(heights[2:]),3.955,4.182])
    z=[.084,.21,.50,.635,.76,1.,1.27,1.72,2.,2.2,2.42,2.6,2.857,3.335,3.775,4.11]
    assert np.all(breaks[:-1]<z) and np.all(breaks[1:]>z)
    loops=[section(v,f,h) for h in z]
    rects=[approx(t) for t in loops]
    x,y,m=grid(rects)
    V,F,axis=boundary(x,y,breaks,m);check(V,F)
    # These two samples straddle the upper pair of saddle points.
    i=13
    assert [len(loops[i]),len(loops[i+1])]==[4,2]
    X,Y,M=grid(rects[i:i+2])
    palette=[('ceramic','双柄花瓶与目标域','#f8db88'),
             ('slice','横截线与外轮廓','#45484d'),
             ('critical','极值与四个鞍点','#aa5040'),
             ('inside','内轮廓与下层独有区域','#6BAEAA'),
             ('fitted','正交逼近与上层独有区域','#CD927D')]
    groups=[([],[],[0]) for _ in palette]
    def add(group,w,t,*args):
        if not len(t):return
        keep,inv=np.unique(t,return_inverse=True)
        vs,fs,counts=groups[group]
        vs.append(move(w[keep],*args))
        fs.append(inv.reshape(-1,3)+counts[-1])
        counts.append(counts[-1]+len(keep))
    pose=(0,-2.09,3,0)
    add(0,v,f,*pose)
    # Place each sphere externally. The exact critical vertex is a pole
    # of its spherical marker, avoiding occlusion inside the bottle wall.
    dirs=[]
    for k in np.r_[p,s]:
        a,b,c=v[f[np.any(f==k,axis=1)]].transpose(1,0,2)
        normal=np.sum(np.cross(b-a,c-a),axis=0)
        normal/=np.linalg.norm(normal)
        guide=normal+np.array([0,-.40,0.6*np.sign(normal[2])])
        guide/=np.linalg.norm(guide)
        dirs.append(guide)
        r=.091
        # Right-handed local frame, so the south pole is the anchor.
        right=np.cross([0,1,0],guide)
        right/=np.linalg.norm(right)
        frame=np.stack([right,np.cross(guide,right),guide])
        sphere,tri=ball(np.zeros(3),r)
        sphere=sphere@frame+v[k]+r*guide
        assert np.linalg.norm(sphere[-1]-v[k])<1.e-12
        add(2,sphere,tri,*pose)
    for j,ll in enumerate(loops):
        for k,q in enumerate(ll):
            if k==1:continue
            # Keep every intersection on the actual triangle mesh.
            add(1,*pipe(q,.008 if j not in (i,i+1) else .018,4),*pose)
    for j,b in enumerate((1.08,-1.08)):
        for k,q in enumerate(loops[i+j]):
            q=q.copy();q[:,2]=0
            add(3 if k==1 else 1,*pipe(q,.020,8),3.65,b,90,0,1.12)
        ol=ortho_paths(X,Y,M[:,:,j])
        assert len(ol)==len(loops[i+j])
        for q in ol:
            q[:,2]=.04
            add(4,*pipe(q,.012,8),3.65,b,90,0,1.12)
    a,b,ax=boundary(X,Y,[-.28,0,.28],M)
    ds=np.diff(X)[:,None]*np.diff(Y)[None,:]
    exclusive=[]
    for j,k in enumerate((3,4)):
        diff=M[:,:,j]&~M[:,:,1-j]
        exclusive.append(float(ds[diff].sum()))
        w,t,_=boundary(X,Y,[-.022,.022],diff[:,:,None])
        add(k,w,t,7.65,1.08,90,0,1.12)
        wall=(ax!=2)&((a[b,2].mean(axis=1)>0)==bool(j))
        add(k,a,b[wall],7.65,-1.08,37,-9,1.09)
    add(0,V,F,11.45,-2.03,14,-13)
    parts=[(*tag,np.vstack(vs),np.vstack(fs)) for tag,(vs,fs,_) in zip(palette,groups)]
    metrics=dict(construction='original two-handled hollow vase; harmonic graph + polygon sweep',
                 original_faces=len(f),target_faces=len(F),original_genus=2,target_genus=2,
                 laplace_infinity_norm=res,extrema=v[p].tolist(),saddles=v[s].tolist(),
                 critical_values=u[np.r_[p,s]].tolist(),samples=z,interfaces=breaks.tolist(),
                 section_loops=list(map(len,loops)),pair=z[i:i+2],horizontal_exclusive_areas=exclusive,
                 symmetric_difference_area=sum(exclusive),render_triangles=sum(len(t[-1]) for t in parts))
    # Store all pre-layout geometry, including the original critical vertices
    # and intersections. No image coordinates are used in the construction.
    raw=[q for ll in loops for q in ll]
    np.savez_compressed(Path(__file__).resolve().with_name('amphora.npz'),
        source_vertices=v,source_faces=f,graph_harmonic=u,poles=p,saddles=s,
        marker_directions=np.array(dirs),marker_radius=.091,
        section_z=np.array(z),section_breaks=breaks,
        section_first_loop=np.cumsum([0]+list(map(len,loops))),
        loop_first_point=np.cumsum([0]+list(map(len,raw))),
        loop_points=np.vstack(raw),rectangles=np.vstack(rects),
        section_first_rectangle=np.cumsum([0]+list(map(len,rects))),
        polygon_x=x,polygon_y=y,polygon_mask=m,section_pair=[i,i+1],
        target_vertices=V,target_faces=F,target_face_axis=axis)
    return parts,metrics
