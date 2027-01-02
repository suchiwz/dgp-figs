"""Generate the five stages of an original topology-constrained example.

No input meshes or images. The implicit sculptural teapot is a closed solid.
Requires Python 3.11, NumPy and SciPy.
"""
from pathlib import Path
import itertools
import json
import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

# Axis-aligned primitives in grid coordinates. The final entry is a fillet radius.
# A button, flared lid, neck, belly and foot, a rising spout and a loop handle.
SHAPES = [
    ((-4,-4, 1), (4,4,11), 2.45),
    ((-3,-3,10), (3,3,14), 1.85),
    ((-4,-4,13), (4,4,15), 1.00),
    ((-1,-1,15), (1,1,17), 0.98),
    ((-3,-3, 0), (3,3, 2), 0.95),
    ((-7,-2, 7),(-3,2,10), 1.45),
    ((-8,-1, 8),(-6,1,13), 0.95),
    ((-9,-1,12),(-6,1,14), 0.95),
    (( 2,-1,10), (9,1,12), 0.98),
    (( 3,-1, 3), (9,1, 5), 0.98),
    (( 7,-1, 4), (9,1,11), 0.98),
]
GRID_ORIGIN = np.array([-10,-6,-2])
GRID_SHAPE = (21,12,21)
LIMIT = 0.11
PALETTE = [
    ('side','侧向面片','#CD927D'),
    ('front','正背面片','#6BAEAA'),
    ('cap','上下端面','#f8db88'),
    ('ink','网格和分区边界','#45484d'),
    ('curve','表面对应曲线','#FCF5DA'),
]


def sdf(p, i, r=None):
    lo, hi, radius = SHAPES[i]
    if r is None:
        r = radius
    center = (np.asarray(hi) + lo) / 2
    q = np.abs(p - center) - (center - lo) + r
    return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(0, q.max(axis=-1)) - r


def field(p):
    d = sdf(p, 0)
    for i in range(1, len(SHAPES)):
        u = sdf(p, i)
        # C1 smooth union in a narrow transition band.
        d = np.minimum(d, u) - np.maximum(0, 0.72-np.abs(d-u))**2 / (4*0.72)
    return d


def gradient(p):
    shift = 0.0001 * np.eye(3)
    return np.stack([(field(p+s)-field(p-s)) / 0.0002 for s in shift], axis=-1)


def project(p):
    for _ in range(12):
        f = field(p)
        sel = np.abs(f) > 1.e-9
        if not sel.any():
            break
        g = gradient(p[sel])
        p[sel] -= f[sel,None] * g / np.maximum(np.sum(g*g, axis=1, keepdims=True), 1.e-10)
    assert np.abs(field(p)).max() < 1.e-7
    return p


def boundary(vol):
    all_quads = []
    for axis, sign in itertools.product(range(3), [-1,1]):
        cells = np.argwhere(vol & ~np.roll(vol, -sign, axis=axis)) + GRID_ORIGIN
        if sign > 0:
            cells[:,axis] += 1
        a, b = np.eye(3,dtype=int)[[(axis+sign)%3, (axis-sign)%3]]
        all_quads.append(cells[:,None,:] + np.array([a*0,a,a+b,b]))
    quads = np.vstack(all_quads)
    v, ids = np.unique(quads.reshape(-1,3), axis=0, return_inverse=True)
    return v.astype(float), ids.reshape(-1,4)


def oriented_edges(q):
    return np.stack([q, np.roll(q,-1,axis=1)], axis=-1).reshape(-1,2)


def axes(v, q):
    a,b,c,d = v[q].transpose(1,0,2)
    return np.cross(b-a, d-a)


def graph(n, edges):
    return coo_matrix((np.ones(len(edges)),edges.T),shape=(n,n)).tocsr()


def analyze(vol):
    # Connected closed oriented two-manifold. Check each vertex link is one cycle.
    v,q = boundary(vol)
    oriented = oriented_edges(q)
    edges, counts = np.unique(np.sort(oriented,axis=1),axis=0,return_counts=True)
    if not (counts == 2).all() or len(np.unique(oriented,axis=0)) != len(oriented):
        return None
    chi = len(v) - len(edges) + len(q)
    if connected_components(graph(len(v),oriented),directed=False)[0] != 1:
        return None
    links = [dict() for _ in v]
    for face in q:
        for i,node in enumerate(face):
            links[node][face[i-1]] = face[(i+1)%4]
    for link in links:
        start = u = next(iter(link))
        while u in link:
            u = link.pop(u)
        if link or u != start:
            return None
    incident = np.zeros((len(v),3), dtype=bool)
    np.logical_or.at(incident, q.ravel(), np.repeat(np.abs(axes(v,q)),4,axis=0))
    return dict(corners=int(incident.all(axis=1).sum()), vertices=len(v), quads=len(q),
                euler=chi, genus=1-chi//2, voxels=int(vol.sum()))


def simplify():
    samples = np.moveaxis(np.indices(GRID_SHAPE),0,-1) + GRID_ORIGIN + 0.5
    start = field(samples) <= 0
    stats = analyze(start)
    assert stats and stats['genus'] == 1
    # For each filleted component try its sampled mask and its enclosing box,
    # and for the largest body also a one-cell erosion of the rounded corners.
    choices = []
    for i in range(len(SHAPES)):
        base = sdf(samples,i)
        masks = [base <= 0, sdf(samples,i,0) <= 0]
        if i == 0:
            masks.append(base <= -0.3)
        choices.append([m for j,m in enumerate(masks) if all(not np.array_equal(m,a) for a in masks[:j])])
    best = (stats['corners'], 0)
    target = start
    tested = 0
    feasible = 0
    for masks in itertools.product(*choices):
        vol = np.logical_or.reduce(masks)
        tested += 1
        error = np.count_nonzero(vol ^ start) / np.count_nonzero(start)
        if error > LIMIT or ndimage.label(vol)[1] != 1:
            continue
        result = analyze(vol)
        if not result or result['genus'] != stats['genus']:
            continue
        feasible += 1
        cost = (result['corners'],error)
        if cost < best:
            best = cost
            target = vol
    assert best[0] < stats['corners']
    return target, dict(input=stats, simplified=analyze(target), candidates=tested, feasible=feasible,
             removed=int((start & ~target).sum()), filled=int((target & ~start).sum()),
             relative_voxel_error=best[1], bound=LIMIT)

def refine(v, q):
    edges = np.sort(oriented_edges(q),axis=1)
    e, remap = np.unique(edges,axis=0,return_inverse=True)
    m = len(v) + remap.reshape(-1,4)
    c = (len(v)+len(e)+np.arange(len(q)))[:,None]
    quads = np.stack([q,m,np.repeat(c,4,axis=1),np.roll(m,1,axis=1)],axis=-1).reshape(-1,4)
    return np.vstack([v, v[e].mean(axis=1), v[q].mean(axis=1)]), quads


def unit(x):
    return x / np.maximum(np.linalg.norm(x,axis=-1,keepdims=True), 1e-12)


def triangles(q):
    return q[:,[[0,1,2],[0,2,3]]].reshape(-1,3)


def score(v,q):
    f = v[q]
    a = np.roll(f,-1,axis=1) - f
    b = np.roll(f,1,axis=1) - f
    lengths2 = np.sum(a*a+b*b,axis=2)
    n = unit(gradient(v))[q]
    signed = 2*np.sum(np.cross(a,b)*n,axis=2)/lengths2
    return float(signed.min()), float(signed.mean())


def relax(p,q,steps=8):
    edges = oriented_edges(q)
    adjacency = graph(len(p),edges)
    deg = np.asarray(adjacency.sum(axis=1))
    p = project(p)
    scores = [score(p,q)]
    for _ in range(steps):
        tangent = unit(gradient(p))
        disp = adjacency @ p / deg - p
        disp -= np.sum(disp*tangent,axis=-1,keepdims=True)*tangent
        trial = project(p + .55*disp)
        scores.append(score(trial,q))
        p = trial
    return p, scores


def edge_pairs(q):
    edges = np.sort(oriented_edges(q),axis=1)
    order = np.lexsort(edges.T).reshape(-1,2)
    assert np.array_equal(edges[order[:,0]],edges[order[:,1]])
    return edges[order[:,0]], order//4


def ribbons(v, q, use, width):
    # Each strip follows the quad boundary and is displaced slightly outward.
    edges, paired = edge_pairs(q)
    e = edges[use]
    normals = unit(axes(v,q))
    n = unit(normals[paired[use]].sum(axis=1))
    s,t = v[e].transpose(1,0,2)
    d = unit(t-s)
    u = unit(np.cross(n,d)) * width * .5
    lift = n * (width * .58)
    a = s + lift - d * width * .28
    b = t + lift + d * width * .28
    strip = np.stack([a-u,b-u,b+u,a+u],axis=1).reshape(-1,3)
    return strip, triangles(np.arange(len(strip)).reshape(-1,4))


def blossom(source, cube, tri):
    # Sample a ceramic motif on the front. The very same barycentric coordinates
    # put it on C. This is a visible, pointwise demonstration of the map.
    front = tri[np.all(source[tri,1]<-2,axis=1)]
    p = source[front][:,:,[0,2]]
    mat = (p[:,1:,:]-p[:,0:1,:]).transpose(0,2,1)
    valid = np.abs(np.linalg.det(mat))>1.e-8
    front,p = front[valid],p[valid]
    inv = np.linalg.inv(mat[valid])
    curves = []
    for mean,amp in [(1.76,.52),(.43,0)]:
        t = np.linspace(0,2*np.pi,200,endpoint=False)
        radius = mean + amp * np.sin(5*t)
        xz = np.stack((radius*np.cos(t),6+radius*np.sin(t)),axis=1)
        xy = np.einsum('nij,knj->kni',inv,xz[:,None,:]-p[None,:,0,:])
        bary = np.concatenate([1-xy.sum(axis=2,keepdims=True),xy],axis=2)
        idx = bary.min(axis=2).argmax(axis=1)
        w = bary[np.arange(len(t)),idx]
        assert w.min() > -1.e-7
        pair = []
        for mesh in (source,cube):
            f = mesh[front[idx]]
            points = np.einsum('ni,nij->nj',w,f)
            n = unit(np.cross(f[:,1]-f[:,0],f[:,2]-f[:,0]))
            assert (n[:,1]<-.55).all()
            center = points + n*.045
            tangent = np.roll(center,-1,axis=0)-np.roll(center,1,axis=0)
            side = unit(np.cross(n,tangent))*.105
            strip = np.vstack([center-side,center+side])
            j = np.arange(len(t))
            k = np.roll(j,-1)
            pair.append((strip, triangles(np.stack([j,k,k+len(t),j+len(t)],axis=1))))
        curves.append(pair)
    return curves


def unrelated_intersections(v,tri):
    # Broad phase followed by a separating-axis test on non-adjacent triangles.
    # Include in-plane edge normals so coplanar pairs also have separating axes.
    x = v[tri]
    center = x.mean(axis=1)
    radius = np.linalg.norm(x-center[:,None,:],axis=-1).max()
    pairs = cKDTree(center).query_pairs(radius*2.01,output_type='ndarray')
    i,j = pairs.T
    low,high = x.min(axis=1),x.max(axis=1)
    overlap = ((high[i] >= low[j]) & (high[j] >= low[i])).all(axis=1)
    i,j = i[overlap],j[overlap]
    nonadj = ~(tri[i,:,None] == tri[j,None,:]).any(axis=(1,2))
    a,b = x[i[nonadj]],x[j[nonadj]]
    u,w = np.roll(a,1,axis=1)-a,np.roll(b,1,axis=1)-b
    n,m = np.cross(u[:,0],u[:,1])[:,None,:],np.cross(w[:,0],w[:,1])[:,None,:]
    products = np.cross(u[:,:,None,:],w[:,None,:,:]).reshape(-1,9,3)
    dirs = np.concatenate([n,m,products,np.cross(u,n),np.cross(w,m)],axis=1)
    left = np.einsum('ijk,ilk->ijl',unit(dirs),a)
    right = np.einsum('ijk,ilk->ijl',unit(dirs),b)
    gaps = np.maximum(left.min(2)-right.max(2),right.min(2)-left.max(2))
    return int((gaps.max(axis=1)<1.e-9).sum())


def build(archive=Path(__file__).resolve().parent / 'arrays.npz'):
    vol, report = simplify()
    coarse, faces = boundary(vol)
    p, scores = relax(coarse.copy(), faces, 2)
    cube,q = refine(coarse,faces)
    raw, copyq = refine(p,faces)
    assert np.array_equal(q,copyq)
    mapped, refined_scores = relax(raw,q,2)
    assert scores[-1][0] > 0 and refined_scores[-1][0] > 0
    assert scores[-1][1] > scores[0][1] and refined_scores[-1][1] > refined_scores[0][1]
    assert np.all(axes(cube,q) == np.repeat(axes(coarse,faces),4,axis=0)*.25)
    tri = triangles(q)
    report['nonincident_intersections'] = unrelated_intersections(mapped,tri)
    assert report['nonincident_intersections'] == 0
    if archive is not None:
        grid = np.moveaxis(np.indices(GRID_SHAPE),0,-1) + GRID_ORIGIN + 0.5
        np.savez_compressed(archive,origin=GRID_ORIGIN, initial=field(grid)<=0, target=vol,
                 coarse_cube=coarse, coarse_quad=faces, coarse_surface=p,
                 cube=cube, surface=mapped, quad=q, triangle=tri,
                 axis=np.argmax(np.abs(axes(cube,q)),axis=1))
    a,b,c = mapped[tri].transpose(1,0,2)
    cross = np.cross(b-a,c-a)
    dot = np.sum(unit(cross)*unit(gradient((a+b+c)/3)),axis=1)
    assert dot.min() > 0
    center = (a+b+c)/3
    report.update(
        relaxation_min_mean=scores, refined_min_mean=refined_scores,
        paired_vertices=len(cube), paired_quads=len(q), paired_triangles=len(tri),
        minimum_outward_cosine=float(dot.min()),
        max_vertex_residual=float(np.abs(field(mapped)).max()),
        max_barycenter_residual=float(np.abs(field(center)).max()),
        vertex_displacement_rms=float(np.sqrt(np.mean(np.sum((mapped-cube)**2,axis=1)))),
        map='Shared oriented triangle indices, piecewise linear in barycentric coordinates',
        stage_sequence=['prealigned', 'polycube', 'optimized_quads', 'segmentation', 'surface_map'],
        source='Original analytic solid and finite candidate search; teaching example, not a paper result')
    # Each pair uses the same camera. Negative yaw exposes the handle side.
    yaw, pitch = np.deg2rad([-18,13])
    cy,sy,cp,sp = np.cos(yaw),np.sin(yaw),np.cos(pitch),np.sin(pitch)
    rot = np.array([[cy,-sy,0],[sy*cp,cy*cp,-sp],[sy*sp,cy*sp,cp]])
    grouped = [[] for _ in PALETTE]
    def draw(stage, color, points, triangles3):
        ids, remap = np.unique(triangles3,return_inverse=True)
        pts = (points[ids] - [0,0,8.5]) @ rot.T + [(stage-2)*20.35,0,0]
        grouped[color].append((pts,remap.reshape(-1,3)))
    draw(0, 1, mapped, tri)
    labels = np.argmax(np.abs(axes(cube,q)),axis=1)
    edges, pair = edge_pairs(q)
    seam = labels[pair[:,0]] != labels[pair[:,1]]
    for stage,points in enumerate([cube,mapped,mapped,cube],1):
        for color in range(3):
            draw(stage,color,points,triangles(q[labels == color]))
        if stage <= 2:
            sel = edges[:,0] < len(coarse)
            if stage == 1:
                draw(stage,3,*ribbons(coarse,faces,slice(None),.074))
            else:
                draw(stage,3,*ribbons(points,q,sel,.073))
        else:
            draw(stage,3,*ribbons(points,q,seam,.100))
    for pair in blossom(mapped,cube,tri):
        for i,(verts,inds) in enumerate(pair):
            draw(i+3,4,verts,inds)
    parts = []
    for materials,meshes in zip(PALETTE,grouped):
        offset = 0
        verts,inds = [],[]
        for v,f in meshes:
            verts.append(v)
            inds.append(f+offset)
            offset += len(v)
        v,f = np.vstack(verts),np.vstack(inds)
        a,b,c = v[f].transpose(1,0,2)
        assert np.linalg.norm(np.cross(b-a,c-a),axis=1).min() > 1.e-9
        parts.append((*materials,v,f))
    report['render_triangles'] = sum(len(part[-1]) for part in parts)
    return parts,report


if __name__ == '__main__':
    _, results = build()
    print(json.dumps(results, ensure_ascii=False,indent=2))
