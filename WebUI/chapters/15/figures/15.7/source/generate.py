"""Chapter 15.7(b), exact translated horizontal sections with a marked leaf."""
from pathlib import Path
import numpy as np
import json,sys,shutil

here=Path(__file__).resolve()
out=Path(sys.argv[1]) if len(sys.argv)>1 else here.parent.parent
src=out/'source'
models=out/'models'
for folder in (src,models): folder.mkdir(exist_ok=True,parents=True)
if (src/'generate.py').resolve()!=here: shutil.copy2(here,src/'generate.py')
def save(p,data):
    p.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def F(u,v,h):
    return np.stack((u+.14*np.sin(np.pi*h),v+.10*np.sin(np.pi*h),h),axis=-1)
def unit(v): return v/np.linalg.norm(v)
class Mesh:
    def __init__(self):self.v=[];self.f=[]
    def tube(self,points,r,steps=12):
        c=np.asarray(points,dtype=float)
        d=np.gradient(c,axis=0)
        first=len(self.v)
        axis=np.eye(3)[np.argmin(abs(d[0]))]
        for i,(p,n) in enumerate(zip(c,d)):
            n=unit(n)
            a=unit(axis-np.dot(n,axis)*n)
            b=np.cross(n,a)
            axis=a
            for j in range(steps):
                angle=2*np.pi*j/steps
                self.v.append(p+r*(a*np.cos(angle)+b*np.sin(angle)))
                if i:
                    q=first+(i-1)*steps+j
                    z=first+(i-1)*steps+(j+1)%steps
                    self.f.extend([[q,z,z+steps],[q,z+steps,q+steps]])
        for i in range(1,steps-1):
            self.f.append([first,first+i+1,first+i])
            k=first+(len(c)-1)*steps
            self.f.append([k,k+i,k+i+1])
    def ball(self,c,r):
        from math import sin,cos,pi
        n,m=24,14
        k=len(self.v);self.v.append(c+[0,0,r])
        for i in range(1,m):
            t=pi*i/m
            for j in range(n):
                phi=2*pi*j/n
                self.v.append(c+r*np.array([sin(t)*cos(phi),sin(t)*sin(phi),cos(t)]))
        last=len(self.v);self.v.append(c-[0,0,r])
        for j in range(n):
            a=k+j+1;b=k+1+(j+1)%n
            self.f.append([k,a,b])
            for i in range(m-2):
                self.f.extend([[a,a+n,b+n],[a,b+n,b]])
                a+=n;b+=n
            self.f.append([a,last,b])

h=np.linspace(0,1,81)
uv=np.array([[u,v] for v in [.12,.5,.88] for u in [.12,.5,.88]])
curves=np.array([F(u,v,h) for u,v in uv])
square=np.array([[0,0],[1,0],[1,1],[0,1]])
sections=np.array([np.array([F(u,v,z) for u,v in square]) for z in (0,.5,1.)])
speed=np.sqrt(1+np.pi**2*(.14**2+.1**2)*np.cos(np.pi*h)**2)
arc=np.r_[0,np.cumsum((speed[1:]+speed[:-1])/2*np.diff(h))];t=arc/arc[-1]
assert np.isclose(t[40],.5) and np.all(np.diff(t)>0)
original=np.stack((curves[:,:,0]-.14*np.sin(np.pi*curves[:,:,2]),
                   curves[:,:,1]-.10*np.sin(np.pi*curves[:,:,2])),axis=-1)
assert abs(original-uv[:,None]).max()<1e-12
np.savez_compressed(src/'leaves.npz',uv=uv,h=h,normalized_arc=t,leaves=curves,
                    sections=sections,marked_point=curves[4,40],selected_leaf=4)
regular,focus,outer,middle,dot=[Mesh() for _ in range(5)]
for i,line in enumerate(curves):
    (focus if i==4 else regular).tube(line,.016 if i==4 else .009)
for k,corners in enumerate(sections):
    for a,b in zip(corners,np.roll(corners,-1,axis=0)):
        (middle if k==1 else outer).tube([a,b],.011 if k==1 else .008)
    for u in [.12,.5,.88]:
        lattice=middle if k==1 else outer
        thickness=.0038 if k==1 else .0025
        lattice.tube([F(u,0,k/2),F(u,1,k/2)],thickness,8)
        lattice.tube([F(0,u,k/2),F(1,u,k/2)],thickness,8)
dot.ball(curves[4,40],.036)
scene=dict(figure='15.7',title='三维叶族与横截面',file='fig_15_7_spatial_leaves',objects=[],models={},
           ortho=True,aspect=1.02,ground=-.032,roll=0,fov=31,
           camera=dict(pan=[1.14,1.,-1.10],distance=3.38,yaw=.39,pitch=-.32),
           render=dict(tone='satin',materials={}))
scene['global']=dict(cyclesSamples=128,samples=32,res=1,size=2048,textbook=True,paper=True)
for mesh,key,name,color in [(regular,'leaves','一般叶','#f8db88'),(focus,'selected','标记叶','#cc6643'),
                            (outer,'ends','起始与终止截面','#897044'),(middle,'section','中间横截面','#458f89'),
                            (dot,'point','标记点 p','#863b28')]:
    v=np.asarray(mesh.v);f=np.asarray(mesh.f)
    assert np.min(np.linalg.norm(np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]]),axis=1))>1e-12
    bbox=(v.max(0)+v.min(0))/2
    kind='ch15_flow_'+key
    scene['models'][kind]=dict(file=key+'.json',faces=len(f))
    (models/(key+'.json')).write_text(json.dumps(dict(vertices=v.round(10).tolist(),
        triIndices=f.ravel().tolist(),faces=len(f)),separators=(',',':'))+'\n',encoding='utf8')
    scene['objects'].append(dict(kind=kind,name=name,faces=len(f),position=[2*bbox[0],2*v[:,2].min(),-2*bbox[1]],
        height=2*np.ptp(v[:,2]),scale=1,yaw=0,visible=True,wire=False,smooth=True,normalFilter=0,
        normalBlend=0,shadowReach=0,cast=True,width=.75,opacity=.2,coatRough=.23))
    scene['render']['materials'][kind]=dict(color=color,rough=.4,coat=.16,spec=.5)
# Keep semantic overrides in the original-palette cache as well.
for o in scene['objects']:
    o.update(scene.get('render',{}).get('materials',{}).get(o['kind'],{}))
scene.setdefault('global',{}).update(scene.get('render',{}).get('global',{}))
save(out/'project.json',scene)
save(src/'validation.json',dict(jacobian_determinant=1,leaf_count=len(curves),marked_point=curves[4,40].tolist(),
    inverse_uv_error=float(abs(original-uv[:,None]).max()),normalized_arc_at_marker=float(t[40]),
    faces=[o['faces'] for o in scene['objects']]))
(src/'README.md').write_text("""# 图 15.7(b)　三维叶族与横截面

对应单章图 1.7(b)。本章独立构造的解析例，沿用前版三维向量示意图中的坐标，未使用外部模型。Campen 等的叶状结构思想见正文引文。此处演示坐标组织方式，不是原论文的三维可壳化实验结果。

以无量纲坐标和 Z 轴向上记录，原点与尺度对所有组一致。令

    F(u,v,h) = (u+0.14 sin(πh), v+0.10 sin(πh), h)

固定 (u,v) 取一条叶。每个水平截面只作平移，Jacobian 行列式恒为 1。第三坐标 h 可由高度恢复，沿叶的归一化弧长 t 则由弧长积分得到。两者在中点均为 1/2。棕红小球为 p = (0.64, 0.60, 0.50)。

`leaves.npz` 存储横截面四角、9 条叶的 81 个等高样点、归一化弧长、选中叶与坐标。相同的线管在 3D 中表示叶，端面用线框，中间截面用青色网格，管径和球半径只影响显示。所有点共用两倍展示尺度，并在配置中抵消逐物体的底面居中。文字和方向箭头由教材单独排印。

在本目录运行以下命令重建数据、渲染网格与场景，依赖 Python 3.11 和 NumPy。请先备份手动调整过的工程。

    python generate.py ..
""",encoding='utf8')
