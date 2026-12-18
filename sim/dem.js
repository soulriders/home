// GSI DEM pixels are signed centimetres. Never send them through an image or colour pipeline.
export async function decodeDEM(buffer,base){
 const bytes=new Uint8Array(buffer),view=new DataView(buffer),parts=[]
 if(view.getUint32(0)!==0x89504e47||view.getUint32(4)!==0x0d0a1a0a)throw Error('DEM signature')
 let channels,palette,alpha
 for(let p=8;p+12<=bytes.length;){
  const n=view.getUint32(p),tag=view.getUint32(p+4),i=p+8
  if(i+n+4>bytes.length)throw Error('DEM chunk')
  const b=bytes.subarray(i,i+n)
  if(tag===0x49484452){
   channels=({2:3,3:1,6:4})[b[9]]
   if(view.getUint32(i)!==256||view.getUint32(i+4)!==256||b[8]!==8||!channels||b[12])throw Error('DEM format')
  }else if(tag===0x504c5445)palette=b
  else if(tag===0x74524e53)alpha=b
  else if(tag===0x49444154)parts.push(b)
  else if(tag===0x49454e44)break
  p=i+n+4
 }
 const stream=new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))
 const raw=new Uint8Array(await new Response(stream).arrayBuffer()),stride=256*channels
 if(raw.length!==(stride+1)*256||channels===1&&!palette)throw Error('DEM size')
 const data=new Float32Array(65536)
 for(let y=0,p=0,k=0;y<256;y++){
  const filter=raw[p++]
  if(filter>4)throw Error('DEM filter')
  for(let j=0;j<stride;j++,p++){
   const a=j>=channels?raw[p-channels]:0,b=y?raw[p-stride-1]:0,c=y&&j>=channels?raw[p-stride-1-channels]:0
   const l=Math.abs(b-c),u=Math.abs(a-c),d=Math.abs(a+b-2*c)
   raw[p]+=filter===0?0:filter===1?a:filter===2?b:filter===3?(a+b)>>1:l<=u&&l<=d?a:u<=d?b:c
  }
  for(let j=p-stride;j<p;j+=channels){
   const indexed=channels===1,rgb=indexed?palette:raw,i=indexed?3*raw[j]:j
   const v=rgb[i]*65536+rgb[i+1]*256+rgb[i+2],h=(v>=8388608?v-16777216:v)*.01
   const clear=indexed?alpha?.[raw[j]]===0:channels===4?raw[j+3]===0:alpha&&v===alpha[1]*65536+alpha[3]*256+alpha[5]
   data[k++]=!clear&&v!==8388608&&h>=-30&&h<=900?h:NaN
  }
 }
 return repair(data,base)
}
// Reject isolated discontinuities, then propagate the valid boundary one ring per pass.
export function repair(data,base){
 const missing=[],bad=[]
 function neighbours(i,check){
  let n=0,sum=0,min=Infinity,max=-Infinity
  const x=i%256
  for(let j=i-256;j<=i+256;j+=256)for(let k=j-+(x>0);k<=j+ +(x<255);k++){
   const v=data[k]
   if(k===i||!Number.isFinite(v))continue
   sum+=v;n++;min=Math.min(min,v);max=Math.max(max,v)
  }
  if(check)return n>=2&&(data[i]>max+30||data[i]<min-30)
  return sum/n
 }
 for(let i=0;i<data.length;i++){
  if(!Number.isFinite(data[i]))missing.push(i)
  else if(neighbours(i,true))bad.push(i)
 }
 for(const i of bad){missing.push(i);data[i]=NaN}
 const vals=new Float32Array(missing.length)
 while(missing.length){
  const n=missing.length
  for(let k=0;k<n;k++)vals[k]=neighbours(missing[k],false)
  let left=0
  for(let k=0;k<n;k++){
   if(Number.isFinite(vals[k]))data[missing[k]]=vals[k]
   else missing[left++]=missing[k]
  }
  if(left===n){for(const i of missing)data[i]=base;break}
  missing.length=left
 }
 return data
}
