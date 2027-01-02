"""Rebuild Fig. 6.1 from the saved experiment with Blender's Python."""
import json
import math
from pathlib import Path
import sys

import bmesh
from mathutils import Euler, Vector
from mathutils.bvhtree import BVHTree
import numpy as np

SOURCE = Path(__file__).resolve().parent
FIGURE = SOURCE.parent
SPAN = 2.52
ASPECT = 710 / 252
# Matching the source frame preserves the whitespace reserved for the arrow.
CENTRES = (96, 407, 621)


def save(path, data, compact=False):
    style = dict(separators=(',', ':')) if compact else dict(indent=2)
    with path.open('w', encoding='utf-8', newline='\n') as out:
        json.dump(data, out, ensure_ascii=False, allow_nan=False, **style)
        out.write('\n')


def check_obj(file, positions, indices):
    with (SOURCE / file).open(encoding='utf-8') as src:
        rows = [line.split() for line in src if line.startswith(('v ', 'f '))]
    n = len(positions)
    np.testing.assert_allclose(np.array([r[1:] for r in rows[:n]], float),
                               positions, atol=5.1e-10, rtol=0)
    np.testing.assert_array_equal(np.array([r[1:] for r in rows[n:]], int), indices + 1)


def markers(view, triangles, spacing, scale):
    # As in the original scene, remove the far side without filling gaps between dots.
    bvh = BVHTree.FromPolygons(view.tolist(), triangles.tolist(), all_triangles=True)
    visible = []
    for i, xyz in enumerate(view):
        hit, _, _, depth = bvh.ray_cast(Vector(xyz) + Vector((0, 0, 10)), (0, 0, -1), 20)
        if hit is None or depth >= 9.975:
            visible.append(i)
    sphere = bmesh.new()
    bmesh.ops.create_icosphere(sphere, subdivisions=2, radius=1)
    sphere.verts.index_update()
    unit = np.array([v.co[:] for v in sphere.verts])
    faces = np.array([[v.index for v in f.verts] for f in sphere.faces])
    sphere.free()
    radii = 1.46 / scale * np.maximum(.46, (spacing[visible] / .137) ** .675)
    vertices = view[visible, None, :] + radii[:, None, None] * unit
    indices = faces + len(unit) * np.arange(len(visible))[:, None, None]
    print(f'6.1a: {len(visible)} visible / {len(view)} samples, {len(faces)} faces per marker')
    return vertices.reshape(-1, 3), indices.reshape(-1, 3)


def main():
    with np.load(SOURCE / 'sites.npz') as data:
        p, normals, h, f = (data[k] for k in ('p', 'n', 'h', 'f'))
    with np.load(SOURCE / 'poisson.npz') as data:
        v, t = data['v'], data['f']
    np.testing.assert_allclose(np.loadtxt(SOURCE / 'points.xyz'), p, atol=5.1e-10, rtol=0)
    np.testing.assert_allclose(np.loadtxt(SOURCE / 'oriented.xyzn'),
                               np.c_[p, normals], atol=5.1e-10, rtol=0)
    check_obj('triangles.obj', p, f)
    check_obj('implicit.obj', v, t)
    np.testing.assert_array_equal(np.unique(f), np.arange(len(p)))

    rotation = np.array(Euler(tuple(map(math.radians, (4, -16.5, -7.5))), 'YXZ').to_matrix())
    view = p @ rotation.T
    centre = (view.min(0) + view.max(0)) / 2
    scale = 222 / np.ptp(view[:, 1])
    dots, spheres = markers(view, f, h, scale)
    models = {}
    objects = []
    (FIGURE / 'models').mkdir(exist_ok=True)
    for x, (kind, name, points, faces) in zip(CENTRES, (
        ('ch6_points', '输入：点云', dots, spheres),
        ('ch6_triangles', '输出：三角网格曲面', view, f),
        ('ch6_implicit', '输出：隐式曲面', v @ rotation.T, t),
    )):
        world = (points - centre) * (scale / 100) + [0, -.014, 0]
        # Workbench JSON is Z-up. Restore each bounding box after loader normalization.
        mesh = np.round(world[:, [0, 2, 1]] * [1, -1, 1], 8)
        lo, hi = mesh.min(0), mesh.max(0)
        position = [(x - 355) / 100 + (lo[0] + hi[0]) / 2, lo[2], -(lo[1] + hi[1]) / 2]
        filename = kind.removeprefix('ch6_') + '.json'
        models[kind] = dict(file=filename, faces=len(faces))
        save(FIGURE / 'models' / filename, dict(vertices=mesh.tolist(),
             triIndices=faces.ravel().tolist(), faces=len(faces)), compact=True)
        wire = kind == 'ch6_triangles'
        objects.append(dict(kind=kind, name=name, faces=len(faces),
                            position=np.round(position, 9).tolist(),
                            height=round(float(hi[2] - lo[2]), 8), scale=1, yaw=0,
                            visible=True, wire=wire, smooth=True, normalFilter=0,
                            normalBlend=0, shadowReach=0, cast=kind != 'ch6_points',
                            width=1.48 if wire else .86, opacity=.89 if wire else .22,
                            coatRough=.23))
        print(filename, len(mesh), 'vertices,', len(faces), 'triangles')

    project = dict(figure='6.1', title='点云与曲面重建', file='fig_6_1_surface_reconstruction',
                   objects=objects, models=models, aspect=ASPECT,
                   ground=round(min(o['position'][1] for o in objects) - .002, 9),
                   ortho=True, roll=0, fov=31,
                   camera=dict(pan=[0, 0, 0], distance=SPAN, yaw=0, pitch=0))
    project['global'] = dict(cyclesSamples=128, samples=32, res=1, size=2048,
                             textbook=True, paper=True)
    point_material = dict(color='#785723', rough=.58, metal=.02, spec=.16, coat=0)
    # Keep the same point contrast when switching back to the original palette.
    objects[0].update(point_material)
    surface = dict(spec=.53, rough=.43, coat=.16, coatRough=.32)
    project['render'] = dict(tone='satin', materials={
        'ch6_points': point_material, 'ch6_triangles': surface, 'ch6_implicit': surface
    })
    target = FIGURE / 'project.json'
    if not target.exists() or '--reset-project' in sys.argv:
        save(target, project)
    else:
        print('Kept project.json. Use -- --reset-project to regenerate it.')


if __name__ == '__main__':
    main()
