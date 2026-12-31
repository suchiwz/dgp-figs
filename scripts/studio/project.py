"""Render the same project-space transforms used by Geometry Viewer."""
import bpy,json,math,sys,time
from pathlib import Path
from mathutils import Vector, Matrix
args=sys.argv[sys.argv.index('--')+1:]
root=Path(args[0])
cfg=json.loads(Path(args[-1]).read_text())
g=cfg['global']
studio=g.get('studio',False)
textbook=g.get('textbook',False)
def xyz(v):return Vector((v[0],-v[2],v[1]))
def rgb(val):return tuple((int(val[i:i+2],16)/255)**2.2 for i in (1,3,5))+(1.,)
bpy.ops.wm.read_factory_settings(use_empty=True)
s=bpy.context.scene
s.render.engine='CYCLES'
backend=cfg['device']
hardware='CPU'
if backend!='CPU':
 pref=bpy.context.preferences.addons['cycles'].preferences
 options=['OPTIX','CUDA','HIP','ONEAPI','METAL'] if backend=='AUTO' else [backend]
 for candidate in options:
  try:
   pref.compute_device_type=candidate
   devices=pref.get_devices_for_type(candidate)
   selected=[d for d in devices if d.type==candidate]
   if not selected:continue
   for dev in devices:dev.use=dev.type==candidate
   hardware=', '.join(d.name for d in selected)
   backend=candidate
   s.cycles.device='GPU'
   break
  except (TypeError,ValueError,RuntimeError):
   continue
 else:raise RuntimeError('DGP_NO_GPU')
print('DGP_DEVICE',backend,hardware,flush=True)
s.cycles.samples=8 if cfg.get('preview') else max(32,min(256,int(g.get('cyclesSamples',128))))
s.cycles.use_adaptive_sampling=True
s.cycles.adaptive_min_samples=min(32,s.cycles.samples)
s.cycles.adaptive_threshold=.003
s.cycles.sample_clamp_indirect=12
s.render.image_settings.color_depth='16'
s.render.film_transparent=True
s.cycles.use_denoising=True
s.cycles.max_bounces=8
s.cycles.diffuse_bounces=4
s.cycles.glossy_bounces=4
s.cycles.diffuse_bounces=2
s.render.resolution_x=cfg['width'];s.render.resolution_y=cfg['height']
s.render.resolution_percentage=100
s.render.film_transparent=True
s.render.image_settings.color_mode='RGBA'
s.render.image_settings.file_format='PNG'
s.view_settings.view_transform='Standard'
s.view_settings.exposure=max(-5,min(5,float(g.get('exposure',0))))
s.world=bpy.data.worlds.new('Studio')
s.world.use_nodes=True
bg=s.world.node_tree.nodes['Background']
bg.inputs[0].default_value=rgb(g.get('environment','#a4a4ae'))
bg.inputs[1].default_value=g['ambient']
cards_config=cfg.get('reflectors',{})
if cards_config.get('strength',0)>0:
 # Broad studio reflections, separate from the diffuse environment.
 nodes=s.world.node_tree.nodes
 link=s.world.node_tree.links.new
 direction=nodes.new('ShaderNodeTexCoord').outputs['Generated']
 def math_op(op,x,y):
  n=nodes.new('ShaderNodeMath');n.operation=op
  for j,val in enumerate((x,y)):
   if isinstance(val,(float,int)):n.inputs[j].default_value=val
   else:link(val,n.inputs[j])
  return n.outputs[0]
 def panel(d):
  n=nodes.new('ShaderNodeVectorMath');n.operation='DOT_PRODUCT'
  link(direction,n.inputs[0]);n.inputs[1].default_value=xyz(Vector(d).normalized())
  return math_op('POWER',math_op('MAXIMUM',n.outputs['Value'],0),cards_config['exponent'])
 gloss=nodes.new('ShaderNodeLightPath').outputs['Is Glossy Ray']
 cards=math_op('ADD',panel(cards_config['left']),math_op('MULTIPLY',panel(cards_config['right']),.68))
 link(math_op('MULTIPLY',g['ambient'],math_op('ADD',1,math_op('MULTIPLY',gloss,math_op('MULTIPLY',cards,cards_config['strength'])))),bg.inputs[1])
bpy.ops.object.camera_add()
cam=s.camera=bpy.context.object
cam.location=xyz(cfg['eye'])
z=xyz(cfg['back']).normalized()
x=xyz(cfg['up']).cross(z).normalized()
cam.rotation_euler=Matrix((x,z.cross(x),z)).transposed().to_euler()
cam.data.clip_start=.01
cam.data.sensor_fit='VERTICAL'
cam.data.shift_x=cfg.get('shiftX',0)
cam.data.shift_y=cfg.get('shiftY',0)
if cfg['ortho']:
 cam.data.type='ORTHO';cam.data.ortho_scale=cfg['span']
else:
 cam.data.sensor_height=24;cam.data.lens=12/math.tan(math.radians(float(cfg.get('fov',31))/2))
def smooth_controls(o):
 # Only explicitly smooth objects. Keep the faceted studio presets unchanged.
 if not o['smooth'] or o['kind']=='platform':return 0,0
 default={'001':(.105,.42),'0001':(.07,.35)}.get(o['kind'],(0,0))
 return (max(0,min(.5,float(o.get('normalFilter',default[0])))),
         max(0,min(.6,float(o.get('shadowReach',default[1])))))

def filter_normals(mesh,amount):
 # One ring, one pass. Low weights across folds preserve highlight placement.
 original=[v.normal.copy() for v in mesh.vertices]
 adjacent=[[] for _ in original]
 for edge in mesh.edges:
  i,j=edge.vertices
  adjacent[i].append(j);adjacent[j].append(i)
 result=[]
 for n,neighbors in zip(original,adjacent):
  mean=Vector((0,0,0))
  for k in neighbors:
   m=original[k]
   mean+=m*max(0.,n.dot(m))**3
  result.append(n.lerp(mean.normalized(),amount).normalized() if mean.length>1e-6 else n)
 mesh.normals_split_custom_set_from_vertices(result)
 mesh.update()

def short_shadow_filter(nodes,link,bsdf,o,reach):
 # Restrict the correction to short shadow rays. No camera or BSDF changes.
 def math_node(operation,*args):
  node=nodes.new('ShaderNodeMath');node.operation=operation
  for k,value in enumerate(args):
   if isinstance(value,(float,int)):node.inputs[k].default_value=value
   else:link(value,node.inputs[k])
  return node.outputs[0]
 def z_component(vector):
  sep=nodes.new('ShaderNodeSeparateXYZ');link(vector,sep.inputs[0]);return sep.outputs[2]
 path=nodes.new('ShaderNodeLightPath')
 geo=nodes.new('ShaderNodeNewGeometry')
 length=path.outputs['Ray Length']
 # Recover the receiver height in world space, protecting the floor and plinth.
 origin=math_node('MULTIPLY_ADD',length,z_component(geo.outputs['Incoming']),z_component(geo.outputs['Position']))
 receivers=[cfg['ground']-.002]
 for item in cfg['objects']:
  if item['visible'] and item['kind']=='platform':
   receivers.append(item['position'][1]+.08*item['scale'])
 height=o['height']*o['scale']
 cutoff=max(o['position'][1],*receivers)+height*.001
 above=math_node('GREATER_THAN',origin,cutoff)
 ramp=nodes.new('ShaderNodeMapRange');ramp.clamp=True;ramp.interpolation_type='SMOOTHERSTEP'
 link(length,ramp.inputs[0])
 ramp.inputs[1].default_value=height*reach*2/7
 ramp.inputs[2].default_value=height*reach
 ramp.inputs[3].default_value=1;ramp.inputs[4].default_value=0
 weight=math_node('MULTIPLY',path.outputs['Is Shadow Ray'],ramp.outputs[0])
 mix=nodes.new('ShaderNodeMixShader')
 link(math_node('MULTIPLY',weight,above),mix.inputs[0])
 link(bsdf.outputs[0],mix.inputs[1])
 link(nodes.new('ShaderNodeBsdfTransparent').outputs[0],mix.inputs[2])
 link(mix.outputs[0],nodes['Material Output'].inputs['Surface'])

def material(ob,o):
 m=bpy.data.materials.new(ob.name);m.use_nodes=True;ob.data.materials.append(m)
 n=m.node_tree.nodes;link=m.node_tree.links.new
 b=n['Principled BSDF']
 b.inputs['Roughness'].default_value=o['rough']
 b.inputs['Specular IOR Level'].default_value=o['spec']
 b.inputs['Coat Weight'].default_value=float(o.get('coat',.035))
 if studio or textbook:b.inputs['Coat Roughness'].default_value=o.get('coatRough',.23)
 b.inputs['Metallic'].default_value=float(o.get('metal',0))
 b.inputs[0].default_value=rgb(o['color'])
 if o['wire']:
  w=n.new('ShaderNodeWireframe');w.use_pixel_size=True
  w.inputs[0].default_value=o['width']*cfg['width']/2400*(o['fraction'] if studio else 1)
  mix=n.new('ShaderNodeMixRGB');mix.inputs[1].default_value=rgb(o['color']);mix.inputs[2].default_value=rgb(o['ink'])
  mul=n.new('ShaderNodeMath');mul.operation='MULTIPLY';mul.inputs[1].default_value=o['opacity']
  link(w.outputs[0],mul.inputs[0]);link(mul.outputs[0],mix.inputs[0]);link(mix.outputs[0],b.inputs[0])
 ob.visible_shadow=g['shadow'] and o['cast']
 reach=smooth_controls(o)[1]
 if ob.visible_shadow and reach:short_shadow_filter(n,link,b,o,reach)
for o in cfg['objects']:
 if not o['visible']:continue
 if o['kind']=='platform':
  bpy.ops.mesh.primitive_cube_add(size=1)
  ob=bpy.context.object;ob.dimensions=(2.5,13,.16)
  bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
 else:
  data=json.loads((root/o['model']).read_text(encoding='utf8'))
  verts=data['vertices'];t=data['triIndices']
  lo,hi=[Vector([f(v[j] for v in verts) for j in range(3)]) for f in (min,max)]
  center=Vector(((lo.x+hi.x)/2,(lo.y+hi.y)/2,lo.z))
  mesh=bpy.data.meshes.new(o['kind'])
  mesh.from_pydata([(Vector(v)-center)*o['height']/(hi.z-lo.z) for v in verts],[],[t[i:i+3] for i in range(0,len(t),3)])
  mesh.update()
  ob=bpy.data.objects.new(o['kind'],mesh);s.collection.objects.link(ob)
  blend=o.get('normalBlend',0) if not o['smooth'] else 1
  if 0<blend<1:
   normals=[p.normal.lerp(mesh.vertices[k].normal,blend).normalized() for p in mesh.polygons for k in p.vertices]
   for poly in mesh.polygons:poly.use_smooth=True
   for edge in mesh.edges:edge.use_edge_sharp=True
   mesh.normals_split_custom_set(normals)
  else:
   for p in mesh.polygons:p.use_smooth=blend>0
  strength=smooth_controls(o)[0]
  if strength:filter_normals(mesh,strength)
 ob.location=xyz(o['position']);ob.rotation_euler.z=math.radians(o['yaw'])
 ob.scale=(o['scale'],)*3
 material(ob,o)
# Parallel rays can point upward even if the nominal camera is above the floor.
floor_visible=z.z>.0001 if cfg['ortho'] else cam.location.z>cfg['ground']
if (cfg['ortho'] or studio or textbook) and g['shadow']:
 bpy.ops.mesh.primitive_plane_add(size=120,location=(0,0,cfg['ground']-.002))
 if (studio or textbook) and not (cfg.get('transparent') and cfg.get('keepShadow')) and not g.get('overview') and g['bg']=='#ffffff':
  floor=bpy.context.object
  mat=bpy.data.materials.new('Porcelain sweep');mat.use_nodes=True;floor.data.materials.append(mat)
  nodes=mat.node_tree.nodes;link=mat.node_tree.links.new;bs=nodes['Principled BSDF']
  bs.inputs[0].default_value=(.49,.49,.49,1);bs.inputs['Specular IOR Level'].default_value=0
  bs.inputs['Emission Color'].default_value=(1,1,1,1)
  path=nodes.new('ShaderNodeLightPath');power=nodes.new('ShaderNodeMath');power.operation='MULTIPLY_ADD'
  power.inputs[1].default_value=.48+2**(-s.view_settings.exposure)-1
  power.inputs[2].default_value=.067
  if textbook:
   # Expose the white sweep just above white while retaining soft shadows.
   direct=sum(l['energy']*max(0,l['direction'][1]) for l in cfg['lights'])
   power.inputs[1].default_value=1.012*2**(-s.view_settings.exposure)-.067-.49*(min(rgb(g['environment'])[:3])*g['ambient']+direct/math.pi)
  link(path.outputs[0],power.inputs[0]);link(power.outputs[0],bs.inputs['Emission Strength'])
 else:bpy.context.object.is_shadow_catcher=True
 if not floor_visible or (cfg.get('transparent') and not cfg.get('keepShadow')):
  bpy.context.object.visible_camera=False
  bpy.context.object.is_shadow_catcher=False
def sun(loc,power,angle,color='#ffffff'):
 bpy.ops.object.light_add(type='SUN',location=loc)
 ob=bpy.context.object;ob.data.energy=power;ob.data.angle=angle;ob.data.color=rgb(color)[:3]
 ob.rotation_euler=(-Vector(loc)).to_track_quat('-Z','Y').to_euler()
if 'lights' in cfg:
 for lamp in cfg['lights'][:3]:
  if studio and lamp.get('distance'):
   d=xyz(lamp['direction']);r=lamp['distance']
   if g.get('overview'):
    sun(d,lamp['energy']/(math.pi*r*r),2*math.atan(lamp['size']/(2*r)),lamp['color'])
   else:
    bpy.ops.object.light_add(type='AREA',location=Vector((0,0,1))+r*d)
    area=bpy.context.object;area.rotation_euler=(-d).to_track_quat('-Z','Y').to_euler()
    area.data.shape='DISK';area.data.size=lamp['size'];area.data.energy=lamp['energy'];area.data.color=rgb(lamp['color'])[:3]
   continue
  sun(xyz(lamp['direction']),max(0,min(6.15,lamp['energy'])),max(.01,min(1.5,lamp['size'])),lamp['color'])
else:
 a=math.radians(g['direction'])
 e=math.radians(float(g.get('elevation',67.8)))
 sun((math.cos(e)*math.sin(a),-math.cos(e)*math.cos(a),math.sin(e)),2.05*g['intensity'],g['softness'])
 sun((.3,3,4),float(g.get('rim',.52)),.68)
 sun((-4,-2,3.4),float(g.get('fill',.33)),.95)
s.render.filepath=args[1]+'.png'
start=time.perf_counter()
bpy.ops.render.render(write_still=True)
print('DGP_RENDER_SECONDS',round(time.perf_counter()-start,3),flush=True)
