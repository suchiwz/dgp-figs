"""Companion data for the existing vector figure 15.4 / single chapter 1.4.

Actual tetrahedral fan coordinates match native_diagrams/build.py.
Only NumPy is required. No renderer or external geometry is involved.
"""
from pathlib import Path
import argparse
import itertools
import json
import shutil
import numpy as np


def build(out):
    out=out.resolve(); out.mkdir(parents=True,exist_ok=True)
    p=np.array([[0,0,-1],[0,0,1],[1.05,.10,.03],[-.65,.91,-.05],[-.65,-.85,.04]])
    t=np.array([[0,1,2,3],[0,1,3,4],[0,1,4,2]])
    assembly=np.zeros((5,5)); records=[]; local=[]; volumes=[]
    for ti,ids in enumerate(t):
        x=p[ids]; det=np.linalg.det((x[1:]-x[0]).T); assert det>0
        volume=det/6; volumes.append(volume)
        gradients=np.linalg.inv(np.column_stack([np.ones(4),x]))[1:,:].T
        K=volume*gradients@gradients.T; local.append(K)
        assembly[np.ix_(ids,ids)]+=K
        for a,b in itertools.combinations(range(4),2):
            c,d=[i for i in range(4) if i not in [a,b]]
            opposite=x[d]-x[c]; length=np.linalg.norm(opposite); direction=opposite/length
            ca=x[a]-x[c]; cb=x[b]-x[c]
            pa=ca-np.dot(ca,direction)*direction; pb=cb-np.dot(cb,direction)*direction
            cos=np.dot(pa,pb)/(np.linalg.norm(pa)*np.linalg.norm(pb))
            theta=np.arccos(np.clip(cos,-1,1))
            cot=length/(6*np.tan(theta)); fem=-K[a,b]
            assert abs(cot-fem)<2e-14
            records.append(dict(tetrahedron=ti,edge=[int(ids[a]),int(ids[b])],
                opposite_edge=[int(ids[c]),int(ids[d])],volume=float(volume),
                opposite_edge_length=float(length),interior_dihedral_radians=float(theta),
                weight_fem=float(fem),weight_cotan=float(cot),absolute_difference=float(abs(cot-fem))))
    eigen=np.linalg.eigvalsh(assembly)
    assert abs(assembly.sum(1)).max()<1e-14 and eigen[0]>-1e-13 and eigen[1]>0
    test_scalar=np.array([.7,-.4,1.1,2.,-.3])
    fem_energy=.5*test_scalar@assembly@test_scalar
    edge_energy=sum(.5*(-assembly[i,j])*(test_scalar[i]-test_scalar[j])**2 for i,j in itertools.combinations(range(5),2))
    assert abs(fem_energy-edge_energy)<1e-13
    np.savez(out/'tetrahedral_fan.npz',vertices=p,tetrahedra=t,stiffness=assembly,
             local_stiffness=np.array(local),volumes=np.array(volumes))
    np.savetxt(out/'vertices.csv',np.column_stack([np.arange(5),p]),delimiter=',',
               header='index,x,y,z',comments='',fmt=['%d','%.17g','%.17g','%.17g'])
    np.savetxt(out/'tetrahedra.csv',t,delimiter=',',header='u,v,r_i,r_next',comments='',fmt='%d')
    vtk=['# vtk DataFile Version 3.0','Original analytic tetrahedral fan','ASCII','DATASET UNSTRUCTURED_GRID','POINTS 5 double']
    vtk.extend(' '.join(format(x,'.17g') for x in row) for row in p)
    vtk.extend(['CELLS 3 15']+['4 '+' '.join(map(str,row)) for row in t]+['CELL_TYPES 3','10','10','10'])
    (out/'tetrahedral_fan.vtk').write_text('\n'.join(vtk)+'\n',encoding='utf-8')
    report=dict(figure='15.4',single_chapter_figure='1.4',vertex_names=['u','v','r_1','r_2','r_3'],
        coordinates_match_existing_vector_diagram=True,vertices=p.tolist(),tetrahedra=t.tolist(),
        assembled_stiffness=assembly.tolist(),stiffness_eigenvalues=eigen.tolist(),
        shared_edge_01_weights=[r['weight_fem'] for r in records if r['edge']==[0,1]],
        assembled_shared_edge_01_weight=float(-assembly[0,1]),all_local_edge_checks=records,
        max_cotan_fem_difference=max(r['absolute_difference'] for r in records),
        energy_check=dict(vertex_values=test_scalar.tolist(),integral_energy=float(fem_energy),
                          unordered_edge_energy=float(edge_energy),absolute_difference=float(abs(fem_energy-edge_energy))),
        teaching_note='The shared interior edge has a negative assembled weight although stiffness is positive semidefinite; FEM weights need not be positive.')
    (out/'validation.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    if Path(__file__).resolve() != out/'verify_fan.py':
        shutil.copyfile(Path(__file__),out/'verify_fan.py')
    print(json.dumps({k:report[k] for k in ['assembled_shared_edge_01_weight','max_cotan_fem_difference','stiffness_eigenvalues','energy_check']},indent=2))


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--output',type=Path,required=True)
    build(parser.parse_args().output)
