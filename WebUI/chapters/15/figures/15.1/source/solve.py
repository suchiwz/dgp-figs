"""Recompute the G6 duck2 volume map using only files beside this script.

    python solve.py

Inputs: official-duck2.mesh, official-duck2_pc.txt.
g6-duck2-volume-map.npz is read only after the solve, for comparison.
Outputs: recomputed/data.npz, recomputed/validation.json.
"""
from pathlib import Path
import argparse,hashlib,json,os,time,sys
os.environ.setdefault('OPENBLAS_NUM_THREADS','1')
os.environ.setdefault('OMP_NUM_THREADS','1')
import numpy as np
import scipy
import scipy.sparse as sp
from scipy.sparse.linalg import spsolve
from scipy.optimize import minimize

HERE=Path(__file__).resolve().parent
OUT=HERE/'recomputed'

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()

def read_medit(path):
    """Read the elementary ASCII Medit sections used by this official file."""
    lines=[s.split('#',1)[0].strip() for s in path.read_text(encoding='utf8').splitlines()]
    lines=[s for s in lines if s]
    def section(name,width,dtype):
        i=lines.index(name);count=int(lines[i+1])
        return np.array([line.split()[:width] for line in lines[i+2:i+2+count]],dtype=dtype)
    return section('Vertices',3,float),section('Tetrahedra',4,np.int64)-1

def boundary_faces(p,t):
    allf=np.concatenate([t[:,[0,2,1]],t[:,[0,1,3]],t[:,[0,3,2]],t[:,[1,2,3]]])
    _,ix,count=np.unique(np.sort(allf,axis=1),axis=0,return_index=True,return_counts=True)
    assert np.all((count==1)|(count==2)), 'Non-manifold tetrahedral connectivity'
    f=allf[ix[count==1]].copy()
    owner=np.tile(np.arange(len(t)),4)[ix[count==1]]
    normals=np.cross(p[f[:,1]]-p[f[:,0]],p[f[:,2]]-p[f[:,0]])
    to_interior=p[t[owner]].mean(1)-p[f].mean(1)
    flip=np.einsum('ij,ij->i',normals,to_interior)>0
    f[flip]=f[flip][:,[0,2,1]]
    return f

def harmonic_tet(p,t,f,target):
    """P1 FEM Dirichlet Laplace assembly; same arithmetic as the prior solve."""
    D=p[t[:,1:]]-p[t[:,0,None]]
    inv=np.linalg.inv(D)
    grad=np.concatenate([-inv.sum(2)[:,:,None],inv],axis=2).transpose(0,2,1)
    volume=np.abs(np.linalg.det(D))/6
    local=np.einsum('tij,tkj,t->tik',grad,grad,volume)
    rows=np.repeat(t,4,axis=1).ravel();cols=np.tile(t,(1,4)).ravel()
    K=sp.coo_matrix((local.ravel(),(rows,cols)),shape=(len(p),len(p))).tocsr()
    fixed=np.unique(f);free=np.setdiff1d(np.arange(len(p)),fixed)
    q=target.copy();q[free]=spsolve(K[free][:,free],-K[free][:,fixed]@target[fixed])
    J=np.linalg.det(q[t[:,1:]]-q[t[:,0,None]])/np.linalg.det(D)
    delta=K-K.T
    report=dict(interior_unknown_vertices=len(free),max_equation_residual=float(np.max(abs(K[free]@q))),
        min_tet_detJ=float(J.min()),nonpositive_tets=int(sum(J<=0)),
        stiffness_shape=list(K.shape),stiffness_nonzeros=K.nnz,
        stiffness_max_asymmetry=float(abs(delta.data).max()) if delta.nnz else 0.,
        stiffness_max_row_sum=float(abs(np.asarray(K.sum(axis=1))).max()))
    return q,report,K

def canonical(a):return sorted(map(tuple,np.sort(a,axis=1)))

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-precision',choices=['float32','float64'],default='float32',
        help='float32 reproduces the previously used VTU coordinates; float64 uses the original Medit values')
    parser.add_argument('--assemble-only',action='store_true',help='Compute the FEM harmonic solution and compare assembly; skip untangling')
    args=parser.parse_args()
    OUT.mkdir(exist_ok=True)
    clock=time.perf_counter()
    meshfile=HERE/'official-duck2.mesh';bcfile=HERE/'official-duck2_pc.txt'
    original_p,original_t=read_medit(meshfile)
    # This deterministic swap reproduces the prior Medit -> VTU convention.
    t=original_t[:,[0,2,1,3]].copy()
    p=original_p.astype(np.float32).astype(float) if args.source_precision=='float32' else original_p.copy()
    f=boundary_faces(p,t)
    bc=np.loadtxt(bcfile);boundary=bc[:,0].astype(int)
    assert len(set(boundary))==len(boundary)
    assert np.array_equal(np.sort(boundary),np.unique(f)), 'Boundary conditions do not cover exactly the tet boundary'
    q=np.zeros_like(p);q[boundary]=bc[:,1:]
    q,qa,K=harmonic_tet(p,t,f,q);initial=q.copy()
    free=np.setdiff1d(np.arange(len(p)),boundary)
    den=np.linalg.det(p[t[:,1:]]-p[t[:,0,None]])
    assert np.all(den>0), 'Expected the prior positive source orientation convention'
    def det(x):return np.linalg.det(x[t[:,1:]]-x[t[:,0,None]])/den
    history=[]
    print(json.dumps({'phase':'harmonic','elapsed_seconds':time.perf_counter()-clock,**qa}),flush=True)
    # Save the independently computed harmonic map even if optimization is interrupted.
    np.savez_compressed(OUT/'harmonic.npz',source=p,target=initial,tets=t,faces=f)
    if not args.assemble_only:
        for iteration in range(5):
            bad=np.flatnonzero(det(q)<1e-4)
            if not len(bad):break
            nodes=np.unique(t[bad]);nodes=np.unique(t[np.any(np.isin(t,nodes),axis=1)])
            nodes=np.intersect1d(nodes,free)
            affected=np.flatnonzero(np.any(np.isin(t,nodes),axis=1))
            tt=t[affected];ref=q.copy();index=np.full(len(p),-1);index[nodes]=np.arange(len(nodes))
            def unpack(x):
                v=ref.copy();v[nodes]=x.reshape(-1,3);return v
            def con(x):return det(unpack(x))[affected]-1e-4
            def jac(x):
                v=unpack(x);ds=v[tt[:,1:]]-v[tt[:,0,None]]
                aa,bb,cc=np.transpose(ds,(1,0,2))
                g=np.stack([np.cross(bb,cc),np.cross(cc,aa),np.cross(aa,bb)],axis=1)/den[affected,None,None]
                grad=np.concatenate([-g.sum(1)[:,None],g],axis=1)
                J=np.zeros((len(tt),len(nodes),3))
                for j in range(4):
                    mask=index[tt[:,j]]>=0
                    J[np.arange(len(tt))[mask],index[tt[mask,j]]]+=grad[mask,j]
                return J.reshape(len(tt),-1)
            x0=q[nodes].ravel().copy()
            result=minimize(lambda x:(.5*np.sum((x-x0)**2),x-x0),x0,jac=True,method='SLSQP',
                constraints=[dict(type='ineq',fun=con,jac=jac)],options=dict(maxiter=600,ftol=1e-12))
            q=unpack(result.x)
            entry=dict(iteration=iteration,variables=len(nodes)*3,constraints=len(affected),
                success=bool(result.success),message=str(result.message),iterations=int(result.nit),
                min_detJ=float(det(q).min()),nonpositive=int(sum(det(q)<=0)),elapsed_seconds=time.perf_counter()-clock)
            history.append(entry);print(json.dumps(entry),flush=True)
            (OUT/'optimization-progress.json').write_text(json.dumps(history,indent=2)+'\n',encoding='utf8')
    final=det(q)
    report=dict(source_precision=args.source_precision,assemble_only=args.assemble_only,
        python=sys.version.split()[0],numpy=np.__version__,scipy=scipy.__version__,
        source_volume=meshfile.name,boundary_source=bcfile.name,
        source_sha256=sha(meshfile),boundary_sha256=sha(bcfile),
        source_coordinate_rounding_max_error=float(abs(p-original_p).max()),
        source_tetrahedra_orientation_permutation=[0,2,1,3],vertices=len(p),tetrahedra=len(t),boundary_vertices=len(boundary),
        boundary_triangles=len(f),harmonic=qa,untangling=history,min_detJ=float(final.min()),
        nonpositive=int(sum(final<=0)),boundary_max_error=float(abs(q[boundary]-bc[:,1:]).max()),
        elapsed_seconds=time.perf_counter()-clock,
        scope='Independent FEM harmonic extension plus local minimum-displacement untangling, fixed supplied boundary; all local Jacobians checked, no general global-injectivity proof')
    # The reference NPZ is not read until all computation above is complete.
    refpath=HERE/'g6-duck2-volume-map.npz'
    if refpath.is_file():
        with np.load(refpath) as reference:
            report['reference_comparison']=dict(reference_file=refpath.name,reference_sha256=sha(refpath),
                reference_used_as_solver_input=False,
                source_max_abs_error=float(abs(p-reference['source']).max()),
                tetrahedra_exact_equal=bool(np.array_equal(t,reference['tets'])),
                boundary_triangles_equal_up_to_order_and_winding=canonical(f)==canonical(reference['faces']),
                harmonic_max_abs_error=float(abs(initial-reference['harmonic_target']).max()),
                harmonic_reference_free_equation_residual=float(abs(K[free]@reference['harmonic_target']).max()),
                target_max_abs_error=float(abs(q-reference['target']).max()),
                target_rms_error=float(np.sqrt(np.mean((q-reference['target'])**2))),
                boundary_max_abs_error=float(abs(q[boundary]-reference['target'][boundary]).max()))
    np.savez_compressed(OUT/'data.npz',source=p,target=q,harmonic_target=initial,tets=t,faces=f)
    (OUT/'validation.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
    print(json.dumps(report,indent=2),flush=True)
    if not args.assemble_only:
        assert report['nonpositive']==0 and report['boundary_max_error']==0
    return report

if __name__=='__main__':main()
