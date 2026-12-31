// Linear-light integration. One thread owns a pixel for a small batch of paths.
// Tiles include a halo for the edge-aware resolve; random numbers depend only
// on the absolute film coordinate and sample index, never on tile boundaries.
export const shader=/* wgsl */`
struct Node { lo:vec4f, hi:vec4f }
struct Triangle { a:vec4f, e:vec4f, f:vec4f, na:vec4f, nb:vec4f, nc:vec4f }
struct Material { base:vec4f, ink:vec4f, surface:vec4f, shade:vec4f }
struct Light { axis:vec4f, power:vec4f, disk:vec4f }
struct Scene {
 eye:vec4f, back:vec4f, right:vec4f, up:vec4f,
 film:vec4f, sky:vec4f, ground:vec4f, paper:vec4f,
 panelA:vec4f, panelB:vec4f, grade:vec4f, options:vec4f,
 lamps:array<Light,3>, materials:array<Material,5>
}
struct Batch { tile:vec4u, path:vec4u }
struct Pixel { sum:vec4f, guide:vec4f, color:vec4f }
struct Hit { t:f32, index:u32, uv:vec2f }
@group(0) @binding(0) var<uniform> s:Scene;
@group(0) @binding(1) var<uniform> job:Batch;
@group(0) @binding(2) var<storage,read> nodes:array<Node>;
@group(0) @binding(3) var<storage,read> triangles:array<Triangle>;
@group(0) @binding(4) var<storage,read_write> film:array<Pixel>;
@group(0) @binding(5) var<storage,read_write> result:array<u32>;
const pi=3.14159265;
const eps=0.000018;
const far=10000.;
const miss=0xffffffffu;
var<private> seed:u32;
var<private> albedo:vec3f;
var<private> sampleId:u32;
var<private> dimension:u32;
fn hash(x:u32)->u32{
 var v=x;v=(v^(v>>16u))*0x7feb352du;v=(v^(v>>15u))*0x846ca68bu;
 return v^(v>>16u);
}
fn random()->f32{
 seed=hash(seed+0x9e3779b9u);
 return f32(seed>>8u)/16777216.;
}
// Randomly shifted 2D low-discrepancy point set for each light and bounce.
fn pair()->vec2f{
 let x=random();let y=random();
 dimension++;
 let stride=select(vec2f(.754877666,.569840296),vec2f(.41421356,.7320508),dimension==2u);
 if(dimension>2u){
  let j=hash(dimension*0x85ebca6bu+sampleId);
  return fract(vec2f(x,y)+vec2f(f32(j>>16u),f32(j&65535u))/65536.);
 }
 return fract(vec2f(x,y)+f32(sampleId)*stride);
}
fn basis(n:vec3f)->mat3x3f{
 let side=select(1.,-1.,n.z<0.);
 let a=-1./(side+n.z);let b=n.x*n.y*a;
 return mat3x3f(vec3f(1.+side*n.x*n.x*a,side*b,-side*n.x),
  vec3f(b,side+n.y*n.y*a,-n.y),n);
}
fn disk(u:vec2f)->vec2f{
 return sqrt(u.x)*vec2f(cos(2.*pi*u.y),sin(2.*pi*u.y));
}
fn cosine(n:vec3f)->vec3f{
 let u=pair();return basis(n)*vec3f(disk(u),sqrt(1.-u.x));
}
fn intersect(o:vec3f,d:vec3f,maxT:f32,shadow:bool,ignore:u32,reach:f32)->Hit{
 var hit=Hit(maxT,miss,vec2f(0));
 let inv=select(vec3f(-1.),vec3f(1.),d>=vec3f(0))/max(abs(d),vec3f(1e-12));
 var i=0u;
 while(i<u32(s.back.w)){
  let node=nodes[i];
  let a=(node.lo.xyz-vec3f(.000002)-o)*inv;
  let b=(node.hi.xyz+vec3f(.000002)-o)*inv;
  let lo=min(a,b);let hi=max(a,b);
  let first=u32(node.lo.w);let count=u32(node.hi.w);
  i++;
  if(max(max(lo.x,lo.y),max(lo.z,eps))>min(min(hi.x,hi.y),min(hi.z,hit.t))){
   if(count==0u){i=first;}continue;
  }
  for(var j=first;j<first+count;j++){
   let tri=triangles[j];
   if(shadow&&tri.e.w==0.){continue;}
   let p=cross(d,tri.f.xyz);
   let det=dot(tri.e.xyz,p);
   if(abs(det)<1e-12){continue;}
   let v=o-tri.a.xyz;
   let u=dot(v,p)/det;
   if(u<0.||u>1.){continue;}
   let q=cross(v,tri.e.xyz);
   let w=dot(d,q)/det;
   if(w<0.||w+u>1.){continue;}
   let t=dot(tri.f.xyz,q)/det;
   if(t<=eps||t>=hit.t){continue;}
   if(shadow&&u32(tri.a.w)==ignore&&t<reach){continue;}
   hit=Hit(t,j,vec2f(u,w));
   if(shadow){return hit;}
  }
 }
 return hit;
}
fn pow5(x:f32)->f32{let y=x*x;return y*y*x;}
fn fresnel(f0:vec3f,v:f32)->vec3f{return f0+(1.-f0)*pow5(1.-clamp(v,0.,1.));}
fn ggx(nh:f32,nl:f32,nv:f32,rough:f32)->f32{
 let a=max(.003,rough*rough);let a2=a*a;
 let d=nh*nh*(a2-1.)+1.;
 let g=nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2);
 return a2/(pi*d*d)*.5/max(.00001,g);
}
fn brdf(v:vec3f,l:vec3f,n:vec3f,base:vec3f,f0:vec3f,m:Material)->vec3f{
 let h=normalize(v+l);let vh=max(0.,dot(v,h));let nh=clamp(dot(n,h),0.,1.);
 let nv=max(.001,dot(n,v));let nl=max(0.,dot(n,l));
 let f=fresnel(f0,vh);
 let coat=m.surface.z*(.04+.96*pow5(1.-vh));
 // Compensate some of the rough microfacet energy lost to single scattering.
 let diff=base*(1.-m.surface.y)*(1.-f)*(1.+.08*m.base.w)/pi;
 return nl*((diff+f*ggx(nh,nl,nv,m.base.w))*(1.-coat)+coat*ggx(nh,nl,nv,m.surface.w));
}
// Sample a GGX visible normal in stretched view space.
fn glossy(n:vec3f,v:vec3f,rough:f32)->vec3f{
 let frame=basis(n);let a=max(.003,rough*rough);
 let stretch=vec3f(a,a,1);
 let eye=normalize(stretch*(transpose(frame)*v));
 let t=select(vec3f(1,0,0),normalize(vec3f(-eye.y,eye.x,0)),eye.z<.99999);
 let q=disk(pair());
 let y=mix(sqrt(max(0.,1.-q.x*q.x)),q.y,.5+.5*eye.z);
 let h=q.x*t+y*cross(eye,t)+sqrt(max(0.,1.-q.x*q.x-y*y))*eye;
 return frame*normalize(vec3f(a*h.xy,max(.00001,h.z)));
}
fn environment(d:vec3f,specular:bool)->vec3f{
 let card=pow(max(0.,dot(d,s.panelA.xyz)),s.panelB.w)+.68*pow(max(0.,dot(d,s.panelB.xyz)),s.panelB.w);
 return s.sky.rgb*select(1.,1.+s.panelA.w*card,specular);
}
fn wire(t:Triangle,p:vec3f,d:vec3f,width:f32)->f32{
 let a=t.a.xyz-p;let b=a+t.e.xyz;let c=a+t.f.xyz;
 let edges=vec3f(length(cross(t.e.xyz,d)),length(cross(t.f.xyz,d)),length(cross(t.f.xyz-t.e.xyz,d)));
 let dist=abs(vec3f(dot(cross(a,b),d),dot(cross(a,c),d),dot(cross(b,c),d)))/max(edges,vec3f(1e-9));
 let pixel=s.film.z*select(max(.001,dot(p-s.eye.xyz,-s.back.xyz)),1.,s.eye.w>.5)/s.film.y;
 return select(0.,1.,min(min(dist.x,dist.y),dist.z)<.5*width*pixel);
}
fn trace(coord:vec2f,index:u32,first:bool)->vec4f{
 let uv=(coord+pair())/s.film.xy-.5;
 let offset=s.right.xyz*(uv.x*s.film.x/s.film.y+s.right.w)+s.up.xyz*(-uv.y+s.up.w);
 var o=s.eye.xyz;var d=-s.back.xyz;
 if(s.eye.w>.5){o+=offset*s.film.z;}else{d=normalize(d+offset*s.film.z);}
 var beta=vec3f(1);var radiance=vec3f(0);var specular=false;
 var direct=vec3f(0);var diffusePath=false;
 albedo=vec3f(1);
 for(var bounce=0u;bounce<=u32(s.options.x);bounce++){
  if(bounce>0u){seed=hash(seed+sampleId);}
  var floorT=far;
  if(s.ground.y>.5&&d.y<-.000001&&o.y>s.ground.x){floorT=min(far,(s.ground.x-o.y)/d.y);}
  let hit=intersect(o,d,floorT,false,miss,0.);
  let floorHit=hit.index==miss&&floorT<far;
  if(hit.index==miss&&!floorHit){
   if(bounce==0u){return s.paper;}
   radiance+=beta*environment(d,specular);break;
  }
  let p=o+d*hit.t;
  var n=vec3f(0,1,0);var ng=n;var id=miss;
  var m=Material(vec4f(.49,.49,.49,1),vec4f(0),vec4f(0,0,0,1),vec4f(0));
  if(!floorHit){
   let t=triangles[hit.index];id=u32(t.a.w);m=s.materials[id];
   ng=normalize(cross(t.e.xyz,t.f.xyz));
   if(dot(ng,d)>0.){ng=-ng;}
   n=ng;
   if(m.shade.x>0.){
    let avg=t.na.xyz*(1.-hit.uv.x-hit.uv.y)+t.nb.xyz*hit.uv.x+t.nc.xyz*hit.uv.y;
    n=normalize(mix(ng,select(-avg,avg,dot(ng,avg)>0.),m.shade.x));
    if(dot(n,d)>=0.){n=ng;}
   }
   if(bounce==0u&&m.ink.w>0.){
    m.base=vec4f(mix(m.base.rgb,m.ink.rgb,m.ink.w*wire(t,p,d,m.shade.y)),m.base.w);
   }
  }
  if(bounce==0u){albedo=m.base.rgb;}
  if(first&&bounce==0u){
   film[index].guide=vec4f(n,hit.t);
   film[index].color=vec4f(vec3f(0),select(f32(id)+1.,-1.,floorHit));
  }
  // Suppress high-variance specular caustics only after a diffuse event.
  if(diffusePath){
   m.base.w=max(m.base.w,.38);m.surface.w=max(m.surface.w,.35);
  }
  let base=m.base.rgb;
  let f0=mix(vec3f(.08*m.surface.x),base,m.surface.y);
  let origin=p+ng*eps*2.;
  var lit=vec3f(0);var unblocked=vec3f(0);
  for(var j=0u;j<3u;j++){
   let lamp=s.lamps[j];
   if(lamp.axis.w<=0.){continue;}
   let axis=lamp.axis.xyz;
   let r=pair();let sampled=disk(r);
   var l=axis;var power=lamp.power.xyz*lamp.axis.w;var limit=far;
   if(lamp.disk.x>0.){
    let delta=vec3f(0,1,0)+axis*lamp.disk.x+basis(axis)*vec3f(sampled*lamp.power.w*.5,0)-p;
    limit=length(delta);l=delta/limit;power*=max(0.,dot(axis,l))/(pi*limit*limit);
   }else{
    let z=1.-r.x*(1.-cos(.5*lamp.power.w));
    l=basis(axis)*vec3f(sampled*sqrt((1.-z*z)/max(1e-8,r.x)),z);
   }
   if(dot(n,l)<=0.){continue;}
   let contrib=select(brdf(-d,l,n,base,f0,m),vec3f(dot(n,l)/pi),floorHit)*power;
   unblocked+=contrib;
   if(s.ground.z>.5){
    let reach=m.shade.z*select(0.,1.,dot(ng,l)<.25);
    if(intersect(origin,l,limit,true,id,reach).index!=miss){continue;}
   }
   lit+=contrib;
  }
  if(floorHit){
   let skyRay=cosine(n);
   let blocker=intersect(origin,skyRay,far,true,miss,0.);
   let blocked=blocker.index!=miss;
   let received=lit+select(s.sky.rgb,vec3f(0),blocked);
   if(bounce==0u){
    let loss=max(vec3f(0),unblocked+s.sky.rgb-received);
    let opacity=clamp(dot(loss*.49*s.sky.w,vec3f(.2126,.7152,.0722)),0.,.95);
    if(s.paper.w==0.){return vec4f(0,0,0,select(0.,1.-pow(1.-opacity,1./2.2),s.ground.w>.5));}
    let attenuation=max(vec3f(0),loss*.49*s.sky.w-s.options.z);
    return vec4f(s.paper.rgb*max(vec3f(0),1.-attenuation),1.);
   }
   radiance+=beta*(.067+.49*received);break;
  }
  if(bounce==0u){direct=lit;}else{radiance+=beta*lit;}
  if(bounce==u32(s.options.x)){break;}
  // Importance-sample the diffuse, dielectric/metal and clearcoat lobes.
  let v=-d;let nv=max(.001,dot(n,v));
  let pc=m.surface.z*.12;
  let ps=mix(.24,1.,m.surface.y);
  let choice=fract(random()+f32(sampleId)*.618033989);
  let coat=choice<pc;
  specular=coat||choice<pc+(1.-pc)*ps;
  if(specular){
   let rough=select(m.base.w,m.surface.w,coat);
   let h=glossy(n,v,rough);d=reflect(-v,h);
   let nl=dot(n,d);
   if(nl<=0.){break;}
   let a2=pow(rough,4.);
   let mask=2.*nl/(nl+sqrt(nl*nl*(1.-a2)+a2));
   let weight=select(fresnel(f0,dot(h,v))*(1.-.04*m.surface.z)/((1.-pc)*ps),
     fresnel(vec3f(.04),dot(h,v))*m.surface.z/max(pc,.0001),coat);
   beta*=weight*mask;
  }else{
   diffusePath=true;d=cosine(n);
   beta*=base*(1.-f0)*(1.-m.surface.y)*(1.-.04*m.surface.z)/max(.0001,(1.-pc)*(1.-ps));
  }
  if(dot(ng,d)<=0.){break;}
  o=origin;
  if(bounce>=2u){
   let survive=clamp(max(max(beta.r,beta.g),beta.b),.1,.92);
   if(random()>survive){break;}beta/=survive;
  }
 }
 // Limit rare secondary outliers without flattening the direct softbox highlights.
 var indirect=radiance*s.sky.w;
 let peak=max(indirect.x,max(indirect.y,indirect.z));
 indirect*=min(1.,3./max(.00001,peak));
 return vec4f(clamp(direct*s.sky.w+indirect,vec3f(0),vec3f(16)),1.);
}
@compute @workgroup_size(8,8)
fn accumulate(@builtin(global_invocation_id) tid:vec3u){
 if(any(tid.xy>=job.tile.zw)){return;}
 let index=tid.y*job.tile.z+tid.x;
 let pixel=job.tile.xy+tid.xy;
 let salt=hash(pixel.x+pixel.y*u32(s.film.x));
 var sum=vec4f(0);
 if(job.path.x>0u){sum=film[index].sum;}
 else{film[index].guide=vec4f(0);film[index].color=vec4f(0);}
 for(var k=0u;k<job.path.y;k++){
  sampleId=job.path.x+k;seed=salt;dimension=0u;
  sum+=trace(vec2f(pixel),index,sampleId==0u);
  film[index].color=vec4f(film[index].color.rgb+albedo,film[index].color.w);
 }
 film[index].sum=sum;
}
@compute @workgroup_size(8,8)
fn resolve(@builtin(global_invocation_id) tid:vec3u){
 if(any(tid.xy>=job.tile.zw)){return;}
 let index=tid.y*job.tile.z+tid.x;
 let center=film[index];let samples=f32(job.path.z);
 let alpha=clamp(center.sum.w/samples,0.,1.);
 var rgb=center.sum.rgb/max(.00001,center.sum.w);
 // Avoid crossing silhouette, ink, depth and normal discontinuities.
 if(s.options.y>.5&&alpha>.999&&center.color.w!=0.){
  // Filter irradiance, then restore the antialiased primary albedo. A single
  // noisy first-hit wire sample is not a reliable denoising guide.
  let tint=.13+center.color.rgb/samples;
  var total=1.;var weighted=rgb;
  for(var y=-2;y<=2;y++){for(var x=-2;x<=2;x++){
   let pos=vec2i(tid.xy)+vec2i(x,y);
   if(any(pos<vec2i(0))||any(pos>=vec2i(job.tile.zw))||(x==0&&y==0)){continue;}
   let near=film[u32(pos.y)*job.tile.z+u32(pos.x)];
   if(near.color.w!=center.color.w||near.sum.w<samples-.01){continue;}
   let value=(near.sum.rgb/samples)*mix(vec3f(1),tint/(.13+near.color.rgb/samples),.72);
   let dv=value-rgb;
   let dz=abs(near.guide.w-center.guide.w)/max(.01,center.guide.w);
   let weight=exp(-.36*f32(x*x+y*y)-64.*max(0.,1.-dot(center.guide.xyz,near.guide.xyz))
    -120.*dz-min(100.,samples)*.22*dot(dv,dv));
   weighted+=weight*value;total+=weight;
  }}
  rgb=weighted/total;
 }
 if(center.color.w>0.){
  let l=dot(rgb,vec3f(.2126,.7152,.0722));
  rgb=mix(vec3f(l),rgb,s.grade.y);
  rgb=(rgb-.18)*s.grade.x+.18;
  let bright=max(vec3f(0),rgb-.62);
  rgb-=s.grade.z*bright*bright/(.38+bright);
 }
 rgb=clamp(rgb,vec3f(0),vec3f(1));
 let srgb=select(1.055*pow(rgb,vec3f(1./2.4))-.055,12.92*rgb,rgb<=vec3f(.0031308));
 result[index]=pack4x8unorm(vec4f(srgb,alpha));
}
`;
