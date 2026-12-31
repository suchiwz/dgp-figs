import {modelFor,settings} from './projects.js';
import {rgb} from './draw.js';

// Use USTC's own GPU buffers, material program, line extraction and drawing.
// Adapt the camera so both renderers frame the same world-space meshes.
export function meshRenderer(viewer,indexed){
 let signature='',revision=0;
 const perspective=viewer.perspective.bind(viewer),lookAt=viewer.lookAt.bind(viewer);
 viewer.chooseLodIndex=()=>0;
 return (s,flags)=>{
  const next=JSON.stringify(s.objects.map(o=>[modelFor(s,o).path,o.position,o.scale,o.height,o.yaw,o.color]));
  if(next!==signature){
   const objects=s.objects.map(o=>{
    const {pts,indices}=indexed[modelFor(s,o).path],a=o.yaw*Math.PI/180,c=Math.cos(a),d=Math.sin(a);
    const k=o.scale*(o.kind==='platform'?1:o.height),[X,Y,Z]=o.position;
    const positions=pts.flatMap(([x,y,z])=>[X+k*(c*x+d*z),Y+k*y,Z+k*(c*z-d*x)]);
    // The studio box is wound inward. Mesh Viewer deliberately paints back faces black.
    const triIndices=o.kind==='platform'?indices.map((_,i)=>indices[i+2-2*(i%3)]):indices;
    return {type:'mesh',positions,triIndices,colors:Array(pts.length).fill(rgb(o.color)).flat()};
   });
   for(const part of viewer.currentMeshHandle?.parts||[])viewer.releaseHandleGpuResources(part);
   viewer.meshCache.clear();
   viewer.currentPayload={meshId:'figure',viewerType:'mesh',version:++revision,objects,boundsMin:[-1,-1,-1],boundsMax:[1,1,1]};
   viewer.bindMesh(viewer.currentPayload);
   signature=next;
  }
  const {aspect,span,eye,up,lights,fov}=settings(s,viewer);
  viewer.currentPayload.lightDirection=lights[0].direction;
  viewer.currentPayload.lightIntensity=lights[0].energy/2.05;
  viewer.currentMeshHandle.parts.forEach((part,i)=>{
   viewer.objectVisibility.set(part.key,s.objects[i].visible);
   viewer.objectDisplayModes.set(part.key,flags);
  });
  viewer.perspective=()=>s.ortho?new Float32Array([2/(span*aspect),0,0,0,0,2/span,0,0,0,0,-.01,0,0,0,0,1]):perspective(fov*Math.PI/180,aspect,.01,500);
  viewer.lookAt=()=>lookAt(eye,viewer.cameraPan,up);
  try{viewer.renderFrame()}finally{viewer.perspective=perspective;viewer.lookAt=lookAt}
 };
}
