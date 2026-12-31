struct ObjectData {
 offset:vec4f, base:vec4f, ink:vec4f, params:vec4f, finish:vec4f
}
struct Scene {
 vp:mat4x4f, eye:vec4f, back:vec4f,
 key:vec4f, sky:vec4f, bg:vec4f, lamps:vec4f, shade:vec4f, jitter:vec4f, center:vec4f,
 objects:array<ObjectData,6>,
 keyTint:vec4f,fillDir:vec4f,fillTint:vec4f,rimDir:vec4f,rimTint:vec4f,environment:vec4f,studio:vec4f,coatRough:array<vec4f,2>,grade:vec4f,panelA:vec4f,panelB:vec4f
}
@group(0) @binding(0) var<uniform> s:Scene;
@group(0) @binding(1) var sunMap:texture_depth_2d;
@group(0) @binding(2) var skyMap:texture_depth_2d;
@group(0) @binding(3) var cmp:sampler_comparison;
@group(0) @binding(4) var fillMap:texture_depth_2d;
@group(0) @binding(5) var rimMap:texture_depth_2d;
struct Input {
 @location(0) p:vec3f, @location(1) n:vec3f, @location(2) filtered:vec3f,
 @builtin(vertex_index) index:u32, @builtin(instance_index) id:u32
}
fn turn(p:vec3f,a:f32)->vec3f{
 return vec3f(p.x*cos(a)+p.z*sin(a),p.y,p.z*cos(a)-p.x*sin(a));
}
fn world(i:Input)->vec3f{
 let o=s.objects[i.id];
 return turn(i.p,o.params.x)*o.offset.w+o.offset.xyz;
}
fn lightSpace(p:vec3f,d:vec3f)->vec4f{
 let x=normalize(cross(select(vec3f(0,1,0),vec3f(1,0,0),abs(d.y)>.99999),d));
 let y=cross(d,x);
 let q=p-s.center.xyz;
 return vec4f(dot(q,x)/s.center.w,dot(q,y)/s.center.w,0.5-dot(q,d)/80.,1.);
}
@vertex fn sunDepth(i:Input)->@builtin(position) vec4f{return lightSpace(world(i),s.key.xyz);}
@vertex fn skyDepth(i:Input)->@builtin(position) vec4f{return lightSpace(world(i),s.sky.xyz);}
@vertex fn fillDepth(i:Input)->@builtin(position) vec4f{return lightSpace(world(i),s.fillDir.xyz);}
@vertex fn rimDepth(i:Input)->@builtin(position) vec4f{return lightSpace(world(i),s.rimDir.xyz);}
struct Surface {
 @builtin(position) clip:vec4f, @location(0) p:vec3f,@location(1) n:vec3f,
 @location(2) bary:vec3f,@location(3) @interpolate(flat) id:u32
}
@vertex fn surface(i:Input)->Surface{
 var o:Surface;
 o.p=world(i);o.id=i.id;
 o.n=turn(normalize(mix(i.n,i.filtered,s.objects[i.id].finish.z)),s.objects[i.id].params.x);
 o.bary=vec3f(0);o.bary[i.index%3u]=1.;
 let c=s.vp*vec4f(o.p,1.);
 o.clip=vec4f(c.xy+c.w*s.jitter.xy,(c.z+c.w)*.5,c.w);
 return o;
}
fn visibility(tex:texture_depth_2d,p:vec3f,n:vec3f,d:vec3f,r:f32,reach:f32)->f32{
 let q=lightSpace(p+n*(.0014*s.center.w),d);
 let uv=q.xy*vec2f(.5,-.5)+.5;
 if(any(uv<vec2f(0))||any(uv>vec2f(1))||s.shade.x<.5){return 1.;}
 let z=q.z-.000035;
 if(reach>0.){
  let depth=textureLoad(tex,vec2i(uv*vec2f(textureDimensions(tex))),0);
  let gap=max(0.,(q.z-depth)*80.);
  if(gap<reach){
   let vis=textureSampleCompareLevel(tex,cmp,uv,z);
   return mix(1.,vis,smoothstep(reach*2./7.,reach,gap));
  }
 }
 if(r<.001){return textureSampleCompareLevel(tex,cmp,uv,z);}
 var total=0.;
 for(var j=0;j<12;j++){
  let t=f32(j)*2.39996;
  let off=vec2f(cos(t),sin(t))*sqrt((f32(j)+.5)/12.)*r;
  total+=textureSampleCompareLevel(tex,cmp,uv+off,z);
 }
 return total/12.;
}
const PI=3.14159265;
fn brdf(n:vec3f,v:vec3f,l:vec3f,base:vec3f,o:ObjectData,coatRough:f32,blur:f32)->vec3f{
 let h=normalize(v+l);
 let nl=max(dot(n,l),0.);
 let nv=max(dot(n,v),.001);
 let nh=max(dot(n,h),0.);
 let a=max(.012,o.base.w*o.base.w+blur);

 let den=1.+(a*a-1.)*nh*nh;
 let D=a*a/(PI*den*den);
 // Smith height-correlated GGX masking and shadowing.
 let G=.5/max(1e-5,nl*sqrt(a*a+(1.-a*a)*nv*nv)+nv*sqrt(a*a+(1.-a*a)*nl*nl));
 let f0=mix(vec3f(.08*o.params.y),base,o.finish.x);
 let F=f0+(1.-f0)*pow(1.-clamp(dot(v,h),0.,1.),5.);
 let ac=max(.012,coatRough*coatRough+blur);
 let coat=ac*ac/(PI*pow(1.+(ac*ac-1.)*nh*nh,2.))*o.finish.y*.01;
 return nl*((1.-F)*base*(1.-o.finish.x)/PI+F*min(D*G,80.)+coat);
}
@fragment fn light(i:Surface)->@location(0) vec4f{
 let o=s.objects[i.id];
 let v=normalize(select(s.eye.xyz-i.p,s.back.xyz,s.eye.w>.5));
 let face=normalize(cross(dpdy(i.p),dpdx(i.p)));
 let front=select(face,-face,dot(face,v)<0.);
 var n=normalize(mix(front,normalize(i.n),o.params.w));
 n=select(n,-n,dot(n,v)<0.);
 let bx=dpdx(i.bary);let by=dpdy(i.bary);
 let b=i.bary/max(sqrt(bx*bx+by*by),vec3f(.000001));
 let dist=min(b.x,min(b.y,b.z));
 let floorPlane=i.id==5u;
 if(floorPlane){n=vec3f(0,1,0);}
 if(s.grade.w>0.){
  if(floorPlane){return vec4f(s.bg.rgb,1.);}
  if(s.grade.w==1.){return vec4f(.5+.5*n,1.);}
  if(s.grade.w==2.){return vec4f(o.base.rgb,1.);}
  return vec4f(vec3f(o.base.w),1.);
 }
 let first=s.jitter.z<1.5;
 let spread=select(0.,s.shade.z*.014,first);
 let reach=select(0.,o.finish.w*o.offset.w,!floorPlane&&i.p.y>o.offset.y+.001*o.offset.w);
 let keyVis=visibility(sunMap,i.p,n,s.key.xyz,spread,reach);
 let fillVis=visibility(fillMap,i.p,n,s.fillDir.xyz,select(0.,s.fillDir.w*.009,first),reach);
 let rimVis=visibility(rimMap,i.p,n,s.rimDir.xyz,select(0.,s.rimDir.w*.009,first),reach);
 let dp=vec3f(0,1,0)-i.p;
 let df=s.fillDir.xyz*s.studio.x+dp;
 let dr=s.rimDir.xyz*s.studio.y+dp;
 let f=select(s.fillDir.xyz,normalize(df),s.studio.x>0.);
 let r=select(s.rimDir.xyz,normalize(dr),s.studio.y>0.);
 let fp=select(1.,s.studio.x*s.studio.x*max(dot(f,s.fillDir.xyz),0.)/max(.01,dot(df,df)),s.studio.x>0.);
 let rp=select(1.,s.studio.y*s.studio.y*max(dot(r,s.rimDir.xyz),0.)/max(.01,dot(dr,dr)),s.studio.y>0.);
 let skyVis=visibility(skyMap,i.p,n,s.sky.xyz,.0009,0.);
 let skyQ=lightSpace(i.p,s.sky.xyz);
 let uv=skyQ.xy*vec2f(.5,-.5)+.5;
 let gap=80.*(skyQ.z-textureLoad(skyMap,vec2i(uv*vec2f(textureDimensions(skyMap))),0));
 let occlusion=(1.-skyVis)*max(dot(n,s.sky.xyz),0.)*s.shade.y*(1.-smoothstep(.08,1.,gap));
 if(floorPlane){
  let power=vec3f(s.key.w*2.05,s.fillTint.w,s.rimTint.w);
  let incident=power*max(vec3f(0),vec3f(s.key.y,s.fillDir.y,s.rimDir.y));
  let loss=s.keyTint.rgb*incident.x*(1.-keyVis)+s.fillTint.rgb*incident.y*(1.-fillVis)+s.rimTint.rgb*incident.z*(1.-rimVis);
  let shadow=clamp(.94*loss/(.4+dot(incident,vec3f(1))+s.sky.w)+1.15*occlusion,vec3f(0),vec3f(.94));
  if(s.bg.a==0.){
   // Only the shadow contributes to alpha on a transparent floor.
   let opacity=1.-pow(1.-dot(shadow,vec3f(.2126,.7152,.0722)),1./2.2);
   return vec4f(0.,0.,0.,opacity);
  }
  if(s.jitter.w>.5){return vec4f(s.bg.rgb*(1.-shadow),1.);}
  if(s.studio.z>.5&&s.studio.x==0.){
   let level=vec3f(1.012)-(.49/PI)*loss*exp2(s.lamps.z)-.36*occlusion;
   return vec4f(s.bg.rgb*clamp(level,vec3f(.23),vec3f(1.)),1.);
  }
  if(s.studio.x>0.){
   let direct=s.keyTint.rgb*incident.x*keyVis+s.fillTint.rgb*s.fillTint.w*fp*max(f.y,0.)*fillVis+s.rimTint.rgb*s.rimTint.w*rp*max(r.y,0.)*rimVis;
   let floorLight=.49*(s.environment.rgb*s.environment.w+direct/PI);
   let level=1.+(floorLight-.453)*exp2(s.lamps.z)-.36*occlusion;
   return vec4f(s.bg.rgb*clamp(level,vec3f(.23),vec3f(1.)),1.);
  }
  return vec4f(s.bg.rgb*(1.-shadow),1.);
 }
 let width=o.params.z*select(1.19,1.05,s.studio.x>0.);
 // Integrate the edge band over a pixel footprint to suppress subpixel shimmer.
 let kernel=select(.64,.85,first);
 let coverage=smoothstep(-kernel,kernel,dist+.5*width)-smoothstep(-kernel,kernel,dist-.5*width);
 let base=mix(o.base.rgb,o.ink.rgb,o.ink.w*coverage);
 let env=s.environment.rgb*s.environment.w;
 let refl=reflect(-v,n);
 let fresnel=mix(vec3f(.08*o.params.y),base,o.finish.x);
 let grazing=pow(1.-max(0.,dot(n,v)),5.)*(1.-o.base.w);
 let specEnv=mix(fresnel,vec3f(1.),grazing*select(1.,.28,s.studio.z>.5));
 var indirect=env*(base*(1.-o.finish.x)*(1.-fresnel)+specEnv);
 if(s.panelA.w>0.){
  // Approximate convolution of the two studio cards with each gloss lobe.
  let width=s.panelB.w;
  let exponent=width/(1.+width*pow(o.base.w,4.));
  let reflected=pow(max(dot(refl,s.panelA.xyz),0.),exponent)
    +.68*pow(max(dot(refl,s.panelB.xyz),0.),exponent);
  let coatR=s.coatRough[i.id/4u][i.id%4u];
  let polish=width/(1.+width*pow(coatR,4.));
  let clear=pow(max(dot(refl,s.panelA.xyz),0.),polish)
    +.68*pow(max(dot(refl,s.panelB.xyz),0.),polish);
  indirect+=env*s.panelA.w*(specEnv*reflected*exponent+.04*o.finish.y*clear*polish)/width;
 }
 // Diffuse return from the plinth prevents crushed, nearly black contact patches.
 let aoLimit=select(.95,.72,i.id==4u&&s.shade.w>.5);
 var col=indirect*(1.-min(aoLimit,occlusion*2.9));
 let coatRough=s.coatRough[i.id/4u][i.id%4u];
 col+=brdf(n,v,s.key.xyz,base,o,coatRough,select(.0,.25*s.shade.z,first))*s.keyTint.rgb*s.key.w*2.05*keyVis;
 col+=rp*brdf(n,v,r,base,o,coatRough,select(.015,.23*s.rimDir.w,first))*s.rimTint.rgb*s.rimTint.w*rimVis;
 col+=fp*brdf(n,v,f,base,o,coatRough,select(.015,.23*s.fillDir.w,first))*s.fillTint.rgb*s.fillTint.w*fillVis;
 // Half-space integral of diffuse radiance returning from the white shadow catcher.
 if(s.eye.w>.5 && s.shade.x>.5){
  let sunlight=s.keyTint.rgb*s.key.w*2.05*max(0.,s.key.y)+s.rimTint.rgb*s.rimTint.w*max(0.,s.rimDir.y)+s.fillTint.rgb*s.fillTint.w*max(0.,s.fillDir.y);
  let open=smoothstep(.0,.26,i.p.y-s.objects[5].offset.y);
  // The sweep replaces the lower hemisphere of the environment.
  // Subtract the ambient already counted there before adding reflected light.
  let sweep=(.067+(.49/PI)*sunlight)*(.46+.54*open)-.51*env;
  let reflected=select(sunlight*(.47/PI)*(.34+.66*open),sweep,s.studio.z>.5);
  col+=select(reflected,reflected*s.bg.rgb,s.jitter.w>.5)*(base*(1.-o.finish.x)*(.5-.5*n.y)+specEnv*smoothstep(-.2,.3,-refl.y))*(1.-min(.85,occlusion*2.));
 }
 if(s.shade.w>.5&&i.id!=4u){
  let table=s.objects[4];
  let offset=turn(i.p-table.offset.xyz,-table.params.x)/table.offset.w;
  let reach=(1.-smoothstep(1.,2.,abs(offset.x)))*(1.-smoothstep(6.,7.,abs(offset.z)))/(1.+max(0.,offset.y)*.95);
  let irradiance=env+.31*(s.keyTint.rgb*s.key.w*2.05*max(0.,s.key.y)+s.rimTint.rgb*s.rimTint.w*max(0.,s.rimDir.y)+s.fillTint.rgb*s.fillTint.w*max(0.,s.fillDir.y));
  let bounce=table.base.rgb*irradiance*reach;
  col+=bounce*base*(1.-o.finish.x)*(.15-.14*n.y);
  col+=specEnv*(bounce-env)*smoothstep(-.15,.45,-refl.y)*reach*.65;
 }
 if(s.studio.x>0.){
  col*=.955;
  col+=.046*base*env*(1.-o.finish.x)*(1.-n.y);
 }
 col*=exp2(s.lamps.z);
 // WebGPU print proof controls. Work in linear light with a middle gray pivot.
 let luma=dot(col,vec3f(.2126,.7152,.0722));
 col=max(vec3f(0),mix(vec3f(luma),col,s.grade.z));
 col*=pow(max(.001,luma)/.18,s.grade.y-1.);
 if(s.grade.x>0.){
  let knee=1.-.55*s.grade.x;
  let peak=max(col.r,max(col.g,col.b));
  if(peak>knee){
   let d=peak-knee;
   col*=(knee+d/(1.+d/(1.-knee)))/peak;
  }
 }
 return vec4f(clamp(col,vec3f(0),vec3f(5)),1.);
}
