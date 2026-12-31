"""Prepare figures 9.1–9.5 from the supplied NPZ results, without rerunning the filters."""
from pathlib import Path
import io
import json
import argparse
import zipfile
import numpy as np

# PDF page order, aspect, projected width and height
# available to each experiment. All outputs of an experiment share one scale.
rows = [
    ('smoothing', '光滑强度对比', '8.1_smoothing', ['noisy','light','medium','over'],
     ['输入带噪','轻度光滑输出','中度光滑输出','过度光滑输出'], 3.46, .216, .716, .406, 41, 19),
    ('laplacian', 'Laplacian 光滑', '8.2.1_laplacian', ['noisy','uniform','cotangent'],
     ['带噪输入','等权光滑','余切权重光滑'], 3548/838, .185, .77, .402, 38, 24),
    ('bilateral', '阶梯双边滤波', '8.3_bilateral_staircase', ['noisy','filtered'],
     ['带噪输入','双边滤波输出'], 3966/1586, .427, .69, .5, 29, 26),
    ('spectral', 'Laplacian 谱截断', '8.2.3_spectral', ['noisy','k5','k20','k100','k500'],
     ['带噪输入','K = 5','K = 20','K = 100','K = 500'], 4350/922, .155, .765, .405, 38, 24),
    ('l0', 'L₀ 边响应稀疏化', '8.4.1_l0', ['noisy','optimized'],
     ['带噪输入','L₀ 优化输出'], 2742/1070, .35, .89, .5, 41, 20),
]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('archive')
parser.add_argument('--figure', choices=[f'9.{n}' for n in range(1, len(rows)+1)])
parser.add_argument('--output', type=Path, default=Path(__file__).resolve().parents[1]/'WebUI'/'chapters'/'9')
parser.add_argument('--reset-config', action='store_true', help='replace existing scene settings')
args = parser.parse_args()
count = 0
with zipfile.ZipFile(args.archive) as archive:
    for number,(stem,title,group,fields,labels,aspect,width,height,cy,az,el) in enumerate(rows,1):
        figure = f'9.{number}'
        if args.figure and args.figure != figure:
            continue
        folder = args.output/'figures'/figure
        (folder/'models').mkdir(parents=True, exist_ok=True)
        models = {}
        src = np.load(io.BytesIO(archive.read(f'fig{group}/mesh_data.npz')), allow_pickle=False)
        faces = src['faces']
        yaw, elev = np.radians([az,el])
        right = np.array([np.cos(yaw),0,-np.sin(yaw)])
        up = np.array([-np.sin(yaw)*np.sin(elev), np.cos(elev), -np.cos(yaw)*np.sin(elev)])
        frame = np.stack([right, up])
        # The data is Z-up. The WebGPU viewer uses Y-up and Blender uses Z-up.
        vertices = {k:src[k][:,[0,2,1]]*[1,1,-1] for k in fields}
        projected = np.vstack(list(vertices.values())) @ frame.T
        center = (projected.max(0)+projected.min(0))*.5
        span = 3.0
        scale = span*min(np.array([aspect*width,height])/np.ptp(projected,axis=0))
        objects = []
        for i,k in enumerate(fields):
            v = vertices[k]
            if not (np.isfinite(v).all() and faces.min()>=0 and faces.max()<len(v)):
                raise ValueError(group)
            key = f'ch9_{stem}_{k}'
            models[key] = dict(file=k+'.json',faces=len(faces))
            mesh = dict(vertices=src[k].tolist(),triIndices=faces.flatten().tolist())
            (folder/'models'/(k+'.json')).write_text(json.dumps(mesh,separators=(',',':'))+'\n',encoding='utf8')
            count += 1
            origin = (v.min(0)+v.max(0))/2
            origin[1] = v[:,1].min()
            cx = (i+.5)/len(fields)
            if number==1: cx = .12+.253333333*i
            if number==3: cx = .242+.516*i
            offset = right*(cx-.5)*aspect*span+up*(.5-cy)*span
            position = (origin-center@frame)*scale+offset
            objects.append(dict(kind=key,name=labels[i],faces=len(faces),position=position.round(8).tolist(),
                height=round(np.ptp(v[:,1])*scale,8),scale=1,yaw=0,visible=True,wire=True,
                smooth=number in (2,4),normalFilter=0,normalBlend=.22 if number==1 and i>0 else 0,
                shadowReach=0,cast=True,width=.86,opacity=.31 if number in (3,5) else .22,coatRough=.23))
        # Use one floor per comparison. The mesh loader anchors each mesh at its
        # minimum Z. Translate the instances without altering their scale.
        previous = [o['position'][1] for o in objects]
        ground = min(previous)
        for o in objects:
            o['position'][1] = ground
        # Reclaim the former label margin and leave room for the penumbra.
        pan_y = [.23, .22, -.05, .22, -.025][number-1]
        distance = [3.16, 3.0, 3.15, 3.32, 3.25][number-1]
        project = dict(figure=figure,title=title,file=f'fig_9_{number}_{stem}',objects=objects,
            legacyBottoms=previous,aspect=aspect,ground=ground,ortho=True,roll=0,fov=31,
            camera=dict(pan=[0,pan_y,0],distance=distance,yaw=yaw,pitch=-elev),
            **{'global':dict(cyclesSamples=128,samples=32,res=1,size=4800,textbook=True,paper=True)},models=models)
        config = folder/'project.json'
        if args.reset_config or not config.exists():
            config.write_text(json.dumps(project,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(count,'mesh instances')
