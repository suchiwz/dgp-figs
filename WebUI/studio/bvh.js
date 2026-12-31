// World-space, depth-first BVH. Internal nodes store the first node outside
// the subtree, so each GPU ray can skip a whole branch without a private stack.
export function buildBVH(parts){
 const count=parts.reduce((n,p)=>n+p.data.length/27,0);
 const tris=new Float32Array(24*count),order=new Uint32Array(count);
 const center=new Float32Array(3*count);
 let total=0;
 for(const {data,object:o,id} of parts){
  const yaw=o.yaw*Math.PI/180,c=Math.cos(yaw),s=Math.sin(yaw);
  const scale=o.scale*(o.kind==='platform'?1:o.height),filter=o.smooth?o.normalFilter||0:0;
  for(let i=0;i<data.length;i+=27){
   const base=total*24;
   for(let k=0;k<3;k++){
    const src=i+k*9,dst=base+k*4;
    const x=data[src],y=data[src+1],z=data[src+2];
    tris[dst]=o.position[0]+scale*(c*x+s*z);
    tris[dst+1]=o.position[1]+scale*y;
    tris[dst+2]=o.position[2]+scale*(c*z-s*x);
    const nx=data[src+3]*(1-filter)+data[src+6]*filter;
    const ny=data[src+4]*(1-filter)+data[src+7]*filter;
    const nz=data[src+5]*(1-filter)+data[src+8]*filter;
    const len=Math.hypot(nx,ny,nz)||1;
    tris[dst+12]=(c*nx+s*nz)/len;tris[dst+13]=ny/len;tris[dst+14]=(c*nz-s*nx)/len;
   }
   tris[base+3]=id;tris[base+7]=+o.cast;
   for(let j=0;j<3;j++)center[3*total+j]=(tris[base+j]+tris[base+4+j]+tris[base+8+j])/3;
   order[total]=total;total++;
  }
 }
 const nodes=new Float32Array(Math.max(1,2*count)*8);
 const packed=new Float32Array(Math.max(1,count)*24);
 let next=0;
 function build(start,end,depth){
  const n=next++*8;
  nodes.fill(Infinity,n,n+3);nodes.fill(-Infinity,n+4,n+7);
  for(let i=start;i<end;i++){
   const k=order[i]*24;
   for(let j=0;j<3;j++){
    const a=tris[k+j],b=tris[k+4+j],c=tris[k+8+j];
    nodes[n+j]=Math.min(nodes[n+j],a,b,c);
    nodes[n+4+j]=Math.max(nodes[n+4+j],a,b,c);
   }
  }
  if(end-start<=4){
   nodes[n+3]=start;nodes[n+7]=end-start;
   for(let i=start;i<end;i++){
    const k=order[i]*24;
    packed.set(tris.subarray(k,k+24),24*i);
    // Möller-Trumbore uses the two edge vectors instead of B and C.
    for(let j=0;j<3;j++){
     packed[i*24+4+j]-=packed[i*24+j];packed[i*24+8+j]-=packed[i*24+j];
    }
   }
   return;
  }
  let axis=0;
  for(let i=1;i<3;i++)if(nodes[n+4+i]-nodes[n+i]>nodes[n+4+axis]-nodes[n+axis])axis=i;
  const pivot=(nodes[n+axis]+nodes[n+4+axis])*.5;
  let split=start;
  for(let i=start;i<end;i++)if(center[order[i]*3+axis]<pivot){
   const item=order[i];order[i]=order[split];order[split++]=item;
  }
  if(split===start||split===end||depth>32)split=(start+end)>>1;
  build(start,split,depth+1);build(split,end,depth+1);
  nodes[n+3]=next;
 }
 if(count)build(0,count,0);
 return {nodes:nodes.subarray(0,Math.max(next,1)*8),triangles:packed,nodeCount:next};
}
