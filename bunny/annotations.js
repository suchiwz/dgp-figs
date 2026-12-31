import {figures,viewScale} from './projects.js';

// Subcaptions are typeset at output resolution. Keep their baselines aligned
// and follow the projected centres when the camera pans or zooms.
export const annotated=s=>!!Object.keys(figures[s.id].annotations||{}).length;
export function annotate(ctx,s){
 if(!annotated(s)||s.showLabels===false)return;
 const ref=figures[s.id],a=ref.annotations,c=s.camera;
 const {width:w,height:h}=ctx.canvas;
 const span=c.distance*viewScale(s,w/h),px=h/span;
 const roll=(s.roll||0)*Math.PI/180,ct=Math.cos(roll),st=Math.sin(roll);
 const axis=Math.cos(c.yaw),side=Math.sin(c.yaw),sn=Math.sin(c.pitch),cs=Math.cos(c.pitch);
 const anchors=s.objects.map(o=>{
  const [x,y,z]=o.position.map((v,i)=>v-c.pan[i]+(i===1?o.scale*o.height/2:0));
  const depth=x*side+z*axis;
  const r=x*axis-z*side,u=y*cs+depth*sn;
  const scale=s.ortho?px:h/(2*Math.tan(s.fov*Math.PI/360)*Math.max(.01,span-depth*cs+y*sn));
  return {x:w/2+(r*ct+u*st)*scale,y:h/2-(u*ct-r*st)*scale,visible:o.visible};
 });
 const visible=anchors.filter(p=>p.visible);
 if(!visible.length)return;
 const width=Math.min(w,ref.aspect*ref.camera.distance*px);
 const size=width*(a.fontsize||.03);
 ctx.save();
 ctx.fillStyle=parseInt(s.global.bg.slice(3,5),16)>120?'#242424':'#fafafa';
 ctx.textAlign='center';ctx.textBaseline='middle';
 if(a.arrow&&visible.length===2){
  const [l,r]=visible;
  ctx.font=size+'px "Times New Roman",serif';
  if(Math.abs(r.x-l.x)>width*.42)ctx.fillText(r.x>l.x?'→':'←',(l.x+r.x)/2,(l.y+r.y)/2);
 }else if(a.captions){
  ctx.font=size+'px '+(ref.figure==='9.1'?'"Times New Roman",SimSun,serif':'Arial,"Microsoft YaHei",sans-serif');
  const baseline=Math.max(...visible.map(p=>p.y))+(a.baseline-.405)*ref.camera.distance*px;
  const sorted=[...visible].sort((l,r)=>l.x-r.x);
  const spacing=Math.min(width/a.captions.length,...sorted.slice(1).map((p,i)=>p.x-sorted[i].x));
  if(spacing>size*3)anchors.forEach((p,i)=>{if(p.visible)ctx.fillText(a.captions[i],p.x,baseline,spacing*.97)});
 }
 ctx.restore();
}
export function annotatedURL(canvas,s){
 if(!annotated(s))return canvas.toDataURL();
 const copy=document.createElement('canvas');
 copy.width=canvas.width;copy.height=canvas.height;
 const ctx=copy.getContext('2d');
 ctx.drawImage(canvas,0,0);annotate(ctx,s);
 return copy.toDataURL();
}
