
export function boxGlb(w,h,d){
  const x=w/2,z=d/2; const v=[],ix=[];
  const c=[[-x,0,-z],[x,0,-z],[x,0,z],[-x,0,z],[-x,h,-z],[x,h,-z],[x,h,z],[-x,h,z]];
  for(const p of c)v.push(...p);
  ix.push(0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7);
  const pos=Buffer.from(new Float32Array(v).buffer), idx=Buffer.from(new Uint16Array(ix).buffer);
  const bin=Buffer.concat([pos,idx, Buffer.alloc((4-(pos.length+idx.length)%4)%4)]);
  const json={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],
   accessors:[{bufferView:0,componentType:5126,count:8,type:'VEC3',min:[-x,0,-z],max:[x,h,z]},{bufferView:1,componentType:5123,count:ix.length,type:'SCALAR'}],
   bufferViews:[{buffer:0,byteOffset:0,byteLength:pos.length},{buffer:0,byteOffset:pos.length,byteLength:idx.length}],buffers:[{byteLength:bin.length}]};
  let j=Buffer.from(JSON.stringify(json)); j=Buffer.concat([j,Buffer.alloc((4-j.length%4)%4,32)]);
  const hd=Buffer.alloc(12); hd.writeUInt32LE(0x46546C67,0); hd.writeUInt32LE(2,4); hd.writeUInt32LE(12+8+j.length+8+bin.length,8);
  const jh=Buffer.alloc(8); jh.writeUInt32LE(j.length,0); jh.writeUInt32LE(0x4E4F534A,4);
  const bh=Buffer.alloc(8); bh.writeUInt32LE(bin.length,0); bh.writeUInt32LE(0x004E4942,4);
  return Buffer.concat([hd,jh,j,bh,bin]);
}
