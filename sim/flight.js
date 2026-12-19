import {translateUI} from './strings.js'
import * as T from './vendor/three.module.min.js'
import {rad} from './airport.js'

const order='M1FLO M2FLI M3FRI M4FRO M5RLO M6RLI M7RRI M8RRO'.split(' ')
const V=(...a)=>new T.Vector3(...a)
async function read(path,options){
 const r=await fetch(new URL(path,import.meta.url),options)
 if(!r.ok)throw Error(path+' HTTP '+r.status)
 return r
}
// Share the source bytes. Each airframe needs its own mutable geometry.
const buffers=new Map()
async function sourceBytes(path){
 const bytes=await (await read(path)).arrayBuffer()
 if(path.endsWith('.gz')&&new DataView(bytes).getUint16(0)===0x1f8b){
  const unpack=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(unpack).arrayBuffer()
 }
 return bytes
}
async function stl(path,count){
 if(!buffers.has(path))buffers.set(path,sourceBytes(path).catch(e=>{buffers.delete(path);throw e}))
 const view=new DataView(await buffers.get(path))
 const n=view.getUint32(80,true)
 if(!n||84+50*n!==view.byteLength||count!=null&&count!==n)throw Error(path+translateUI(' STL 길이 오류'))
 const xyz=new Float32Array(9*n)
 for(let i=0;i<n;i++)for(let j=0;j<9;j++)xyz[9*i+j]=view.getFloat32(96+50*i+4*j,true)
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.BufferAttribute(xyz,3))
 g.computeVertexNormals()
 if(/\/(LG-|MotorHinge|ServoMount|Motor4108|FUS-|HATCH-|W-|TM-|STRUT-)/.test(path)){
  smoothEdges(g)
 }
 return g
}
function smoothEdges(g){
 const xyz=g.attributes.position.array
 const normals=g.attributes.normal,groups=new Map(),limit=Math.cos(32*rad)
 for(let i=0;i<normals.count;i++){
  const k=xyz.subarray(3*i,3*i+3).join(',')
  if(!groups.has(k))groups.set(k,[])
  groups.get(k).push([i,V().fromBufferAttribute(normals,i)])
 }
 for(const list of groups.values())for(const [i,v] of list){
  const avg=V()
  for(const [,other] of list)if(v.dot(other)>limit)avg.add(other)
  avg.normalize().toArray(normals.array,3*i)
 }

}
function group(parent,pos){
 const o=new T.Group()
 if(pos)o.position.fromArray(pos)
 parent.add(o)
 return o
}
function mesh(parent,name,g,material,pos){
 const o=new T.Mesh(g,material)
 o.name=name;o.castShadow=o.receiveShadow=true
 if(pos)o.position.fromArray(pos)
 parent.add(o)
 return o
}
function surfaceUV(g,project){
 const {position:p,normal:n}=g.attributes
 const uv=new Float32Array(p.count*2),ink=project&&new Float32Array(p.count*2)
 for(let i=0;i<p.count;i++){
  const j=i-i%3,a=Math.abs(n.getX(j)),b=Math.abs(n.getY(j)),c=Math.abs(n.getZ(j))
  const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
  uv[2*i]=(a>b&&a>c?y:x)/64
  uv[2*i+1]=(c>=Math.max(a,b)?y:z)/64
  if(ink)ink.set(project(x,y,z,p.getX(j)+p.getX(j+1)+p.getX(j+2)),2*i)
 }
 g.setAttribute('uv',new T.BufferAttribute(uv,2))
 if(ink)g.setAttribute('uv1',new T.BufferAttribute(ink,2))
}
function canvasMap(w,h,draw){
 const c=document.createElement('canvas')
 c.width=w;c.height=h
 draw(c.getContext('2d'),w,h)
 const map=new T.CanvasTexture(c)
 map.anisotropy=8;map.colorSpace=T.SRGBColorSpace
 return map
}
function grain(kind){
 const size=256,bytes=new Uint8Array(size*size*4)
 let seed=519
 const noise=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)-.5
 for(let y=0;y<size;y++){
  const brush=noise()
  for(let x=0;x<size;x++){
   const u=x/8,v=y/8,warp=((Math.floor(u)+Math.floor(v))%4)<2
   const s=warp?u:v,t=warp?v:u
   const tow=Math.sin(Math.PI*(s%1))*(.84+.16*Math.cos(8*Math.PI*s))
   const weave=tow*(.85+.15*Math.sin(Math.PI*t))
   const panel=x<2||y<2
   const k=kind==='carbon'?96+(warp?78:40)*weave+noise()*8:
    kind==='metal'?180+brush*52+noise()*19:panel?206:163+weave*13+noise()*6
   const i=(y*size+x)*4
   bytes[i]=bytes[i+1]=bytes[i+2]=k;bytes[i+3]=255
  }
 }
 const tex=new T.DataTexture(bytes,size,size)
 tex.wrapS=tex.wrapT=T.RepeatWrapping
 tex.generateMipmaps=true;tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter
 tex.anisotropy=4;tex.needsUpdate=true
 return tex
}
const physical=options=>new T.MeshPhysicalMaterial({side:T.DoubleSide,...options})
const twill=grain('carbon'),brushed=grain('metal'),pearl=grain('paint')
const carbon=physical({color:0x343f4b,map:twill,bumpMap:twill,bumpScale:.042,roughnessMap:twill,roughness:.68,clearcoat:.42,clearcoatRoughness:.24})
const titanium=physical({color:0xb5bcc1,metalness:.86,roughness:.46,roughnessMap:brushed,bumpMap:brushed,bumpScale:.018})
const gunmetal=physical({color:0x526070,metalness:.8,roughness:.44,roughnessMap:brushed,bumpMap:brushed,bumpScale:.024})
const rubber=physical({color:0x202327,roughness:.94})
const white=physical({color:0xf4f6f9,roughness:.46,roughnessMap:pearl,bumpMap:pearl,bumpScale:.012,
 clearcoat:.57,clearcoatRoughness:.21,metalness:.045})
const navy='#102a46',teal='#008f95'
function paint(draw,w=2048,h=512){
 const m=white.clone()
 m.map=canvasMap(w,h,(c,w,h)=>{
  c.fillStyle='white';c.fillRect(0,0,w,h)
  c.scale(w/1024,h/256);draw(c)
 })
 m.map.channel=1
 return m
}
function lettering(c,text,x,y,width,size){
 c.fillStyle=navy;c.font='italic 900 '+size+'px Arial, sans-serif';c.textAlign='center'
 c.save();c.translate(x,y);c.scale(width/c.measureText(text).width,1);c.fillText(text,0,0);c.restore()
}
const flank=(x,y,z,side)=>[.5+(side<0?-y:y)/1000,(side<0?.25:.75)+z/500]
function livery(large){
 const fuselage=paint(c=>{
  for(const side of [1,-1]){
   c.save();c.translate(0,side<0?128:0);c.scale(1,.5)
   for(const [color,dy,thick] of [[teal,10,3],[navy,0,7]]){
    c.fillStyle=color;c.beginPath();c.moveTo(72,135+dy)
    c.bezierCurveTo(240,121+dy,660,141+dy,944,127+dy)
    c.bezierCurveTo(705,149+dy+thick,400,123+dy+thick,72,135+dy);c.fill()
   }
   lettering(c,large?'LAMBDA V3-500':'LAMBDA V3',512-112*side,109,large?200:192,38)
   lettering(c,large?'HL-V500':'HL-V307',512-112*side,170,99,19)
   c.fillStyle=teal
   for(let i=0;i<3;i++)c.fillRect(512-112*side+62+i*9,156,6,13)
   c.restore()
  }
 },2048,1024)
 const wings=[false,true].map(right=>paint(c=>{
  if(right){c.translate(1024,0);c.scale(-1,1)}
  lettering(c,right?(large?'V3-500':'V3'):'LAMBDA',512,175,right?(large?489:220):570,139)
  c.fillStyle=teal;c.fillRect(223,199,578,10)
 }))
 const pod=paint(c=>{
  c.fillStyle=navy;c.fillRect(0,164,1024,25)
  c.fillStyle=teal;c.fillRect(0,149,1024,7)
 },512,128)
 return {fuselage,wings,pod}
}
function carve(g,planes){
 const src=g.attributes.position.array,out=[]
 for(let i=0;i<src.length;i+=9){
  let loop=[0,3,6].map(j=>V().fromArray(src,i+j))
  for(const [axis,sign,level] of planes){
   const keep=[],inside=[]
   for(let j=0;j<loop.length;j++){
    const a=loop[j],b=loop[(j+1)%loop.length]
    const p=sign*(a[axis]-level),q=sign*(b[axis]-level)
    if(p<=0)keep.push(a)
    if(p>=0)inside.push(a)
    if(p*q<0){
     const cut=a.clone().lerp(b,p/(p-q))
     keep.push(cut);inside.push(cut)
    }
   }
   for(let j=2;j<keep.length;j++)for(const v of [keep[0],keep[j-1],keep[j]])out.push(v.x,v.y,v.z)
   if(inside.length<3)break
   loop=inside
  }
 }
 const result=new T.BufferGeometry()
 result.setAttribute('position',new T.Float32BufferAttribute(out,3))
 result.computeVertexNormals()
 smoothEdges(result)
 return result
}
const sections=[
 [3,96,96.9,99.5,102.9,104.7,103.7,101.1,97.6,95.3,95],
 [100,97.1,97.9,100.4,103.7,105.3,103.7,100.7,97.5,95.4,95.1],
 [150,97.5,98.3,100.6,103.7,105,103.3,100.3,97.1,95.2,95.2],
 [190,97.6,98.3,100.4,103,104.1,102.7,99.8,96.6,94.9,95],
 [220,97,97.7,99.5,101.5,102.4,101.3,98.9,96,94.2,94.4],
 [250,95,95.7,97.2,98.4,98.9,98.8,97.3,94.9,93.3,93.4],
 [280,91.2,91.7,92.7,93.4,94.1,94.7,94.5,93.1,92.1,92.3],
 [320,83.6,83.8,84.3,84.9,85.9,86.9,87.8,88,88.1,89.1],
 [360,73.6,73.7,74.1,74.7,75.3,75.9,76.8,78,79.2,80.9],
 [390,64,64.1,64.3,64.9,65.4,66,66.8,68.2,70,72.3],
 [414,54.1,54.2,54.4,54.9,55.4,56.1,57,58.7,60.9,63.7]
]
function skin(a,y,inset=0){
 const k=Math.min(8,Math.floor(Math.abs(a)/10)),t=Math.abs(a)/10-k
 function radius(row){
  const b=row[k+1],c=row[k+2],m=(c-(k?row[k]:c))*.5,n=((row[k+3]??(2*c-b))-b)*.5
  return b+t*(m+t*(3*(c-b)-2*m-n+t*(2*(b-c)+m+n)))
 }
 let i=1
 while(i<sections.length-1&&sections[i][0]<y)i++
 const lo=sections[i-1],hi=sections[i],u=(y-lo[0])/(hi[0]-lo[0])
 const prev=sections[Math.max(i-2,0)],next=sections[Math.min(i+1,sections.length-1)]
 const b=radius(lo),c=radius(hi),dy=hi[0]-lo[0]
 const m=dy*(c-radius(prev))/(hi[0]-prev[0]),n=dy*(radius(next)-b)/(next[0]-lo[0])
 const smooth=T.MathUtils.smoothstep
 const crown=6.35*smooth(y,5,48)*(1-smooth(y,267,371))*(1-smooth(Math.abs(a),9,62))
 const nose=.95*smooth(y,362,384)*(1-smooth(y,395,410))*(1-smooth(Math.abs(a),12,48))
 const r=b+u*(m+u*(3*(c-b)-2*m-n+u*(2*(b-c)+m+n)))-inset-crown-nose
 return [Math.sin(a*rad)*r,y,12+Math.cos(a*rad)*r]
}
function canopy(air,geo){
 for(const name of ['FUS-1_front','FUS-2_center']){
  const lower=carve(geo[name],[['z',1,12]])
  geo[name]=carve(lower,[['y',1,12],['y',-1,350],['z',1,-51],['x',1,-69],['x',-1,69]])
 }
 const glass=physical({color:0x153649,roughness:.105,metalness:.14,clearcoat:1,clearcoatRoughness:.07,
  envMapIntensity:1.63,transparent:true,opacity:.39,depthWrite:false,side:T.FrontSide})
 glass.onBeforeCompile=shader=>{
  shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
   diffuseColor.a+=.54*pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),2.);
   #include <opaque_fragment>`)
 }
 const frame=carbon.clone()
 frame.clearcoat=.055;frame.roughness=1;frame.roughnessMap=null
 const outer=white.clone(),lining=frame.clone()
 outer.side=T.FrontSide;lining.side=T.BackSide
 const cap=group(air)
 cap.name='Canopy'
 function patch(name,material,from,to,band,cols,rows){
  const xyz=[],uv=[],idx=[]
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
   const a=T.MathUtils.lerp(from,to,i/cols),s=Math.abs(a)/90
   const sweep=s**3
   const bounds=[3,16+44*sweep,24+44*sweep,181+13*sweep,189+13*sweep,393-76*sweep,402-76*sweep,414]
   const y=T.MathUtils.lerp(bounds[band],bounds[band+1],j/rows)
   const recess=.38+.32*Math.min(1,(y-3)/8,(414-y)/8)
   xyz.push(...skin(a,y,recess));uv.push(a/34,y/64)
   if(i&&j){
    const v=j*(cols+1)+i
    idx.push(v-cols-2,v-cols-1,v,v-cols-2,v,v-1)
   }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(idx);g.computeVertexNormals()
  const part=mesh(cap,name,g,material)
  if(material===glass){part.castShadow=false;part.renderOrder=1}
  if(material===outer){
   mesh(cap,'Interior reveal',g,lining).castShadow=false
  }
 }
 for(const side of [-1,1]){
  const edge=[0,2,85,90]
  for(let k=0;k<3;k++)for(let j=0;j<7;j++){
   const a=edge[k]*side,b=edge[k+1]*side
   const mat=j===0||j===6?outer:j%2||k!==1?frame:glass
   patch(mat===glass?'Smoke glass':mat===frame?'Carbon rail':'Fairing',mat,Math.min(a,b),Math.max(a,b),j,[2,42,3][k],[10,3,38,3,52,3,24][j])
  }
 }
 for(const sign of [-1,1]){
  const xyz=[]
  for(let y=3;y<=414;y++){
   const [x]=skin(90*sign,y,.7)
   xyz.push(x,y,12,x-sign*1.5,y,8)
  }
  ribbon(cap,'Sill return',xyz,white)
 }
 for(const y of [3,414]){
  const xyz=[]
  for(let a=-90;a<=90;a++)xyz.push(...skin(a,y,.38),...skin(a,y===3?1:416,3))
  ribbon(cap,'End seal',xyz,frame)
 }
 cockpit(air)
}
function ribbon(parent,name,xyz,mat){
 const g=new T.BufferGeometry(),idx=[],uv=[]
 for(let i=0;i<xyz.length/3;i+=2){
  if(i)idx.push(i-2,i-1,i,i,i-1,i+1)
  uv.push(i/48,0,i/48,.12)
 }
 g.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
 g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 g.setIndex(idx);g.computeVertexNormals()
 return mesh(parent,name,g,mat)
}
function instruments(nav){
 const map=canvasMap(512,384,c=>{
  c.fillStyle='#081524';c.fillRect(0,0,512,384)
  c.textAlign='center';c.lineWidth=4;c.font='bold 24px monospace'
  if(nav){
   c.strokeStyle='#79b9bd'
   for(const r of [62,108,150]){c.beginPath();c.arc(253,199,r,0,Math.PI*2);c.stroke()}
   c.strokeStyle='#4dffd0';c.lineWidth=8;c.beginPath()
   c.moveTo(124,300);c.lineTo(253,201);c.lineTo(276,98);c.lineTo(398,65);c.stroke()
   c.fillStyle='white';c.fillText('V3',399,90);c.fillText('▲',251,201)
   for(let j=0;j<6;j++){
    c.fillStyle='#24caa7';c.fillRect(26,81+j*38,35+j%3*6,14)
    c.fillStyle='#f2bb52';c.fillRect(450,81+j*38,30,14)
   }
  }else{
   c.fillStyle='#157fc4';c.fillRect(87,45,338,141)
   c.fillStyle='#ae633c';c.fillRect(87,186,338,153)
   c.fillStyle='white'
   for(let j=-5;j<=5;j++){const w=j===0?330:j%2?50:100;c.fillRect(256-w/2,186+j*24,w,4)}
   for(let i=0;i<5;i++){c.fillText(160-10*i,44,96+49*i);c.fillText(300-50*i,465,96+49*i)}
   c.fillStyle='#ffde58';c.fillRect(175,179,162,12)
  }
  c.fillStyle='#72ffe5';c.fillText(nav?'MAP    5 NM    GPS':'SPD    345°    ALT',256,29)
  c.fillText('COM 1   118.00    NAV',256,372)
 })
 return new T.MeshBasicMaterial({map,toneMapped:false})
}
function liveDisplay(map,s,nav){
 const c=map.image.getContext('2d'),st=s.state
 const box=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h)}
 const label=(str,x,y,size=32,color='#f4fcff')=>{
  c.font='bold '+size+'px Consolas, monospace';c.fillStyle=color;c.fillText(str,x,y)
 }
 const cyan='#60f9ee',ink='#071727',amber='#ffd060'
 c.textAlign='center';box(0,0,512,384,ink)
 if(nav){
  label('G1 '+Math.round(s.g1)+'°',120,49,34,cyan)
  label('G2 '+Math.round(s.g2)+'°',380,49,34,amber)
  const peak=Math.max(s.large?1100:5500,...st.subarray(40,48))
  for(let i=0;i<8;i++){
   const x=17+i*61,h=140*Math.abs(st[40+i])/peak
   box(x,78,48,140,'#183449')
   box(x,218-h,48,h,[1,2,5,6].includes(i)?cyan:amber)
   label(order[i],x+24,244,15)
  }
  label('RPM  '+Math.round(Math.max(...st.subarray(40,48))),128,295)
  label((st[27]/1000).toFixed(1)+' kW',386,295,32,cyan)
  label(s.icao+'   BRG  '+s.course+'°',256,360,38,amber)
 }else{
  c.save();c.beginPath();c.rect(0,55,512,263);c.clip()
  c.translate(256,185);c.rotate(-s.roll*rad);c.translate(0,s.pitch*5)
  box(-500,-1000,1000,1000,'#117dcb');box(-500,0,1000,1000,'#9c512f')
  for(let i=-90;i<=90;i+=5){
   const y=-i*5,w=i===0?950:i%10?50:112
   box(-w/2,y-2,w,4,'white')
   if(i&&!(i%10))label(Math.abs(i),-78,y+7,20)
  }
  c.restore()
  box(162,181,72,9,amber);box(278,181,72,9,amber);box(250,179,12,12,amber)
  for(const [x,unit,value] of [[65,'KM/H',s.v*3.6],[447,'AGL M',s.y]]){
   box(x-64,130,128,107,ink);label(unit,x,163,25,cyan);label(Math.round(value),x,219,48)
  }
  label(s.modes,256,48,32,s.stall?amber:cyan)
  label(s.heading+'°',85,364,38,cyan)
  label('VS '+s.vz.toFixed(1)+' m/s',334,362,32)
 }
 map.needsUpdate=true
}
function cockpit(air){
 const cabin=group(air)
 cabin.name='Tandem cockpit'
 const trim=physical({color:0x212c36,roughness:.76})
 const leather=physical({color:0x495765,roughness:.62})
 const pad=physical({color:0xd9d2bf,roughness:.78,bumpMap:pearl,bumpScale:.014})
 const belt=physical({color:0x107882,roughness:.68})
 const buckle=physical({color:0xd36b2e,metalness:.35})
 function soft(name,mat,x,y,z,w,d,h,r=1,rx=0){
  const g=new T.BoxGeometry(w,d,h,6,6,6),p=g.attributes.position,n=g.attributes.normal
  const limit=V(w,d,h).multiplyScalar(.5).addScalar(-r),min=limit.clone().negate()
  for(let i=0;i<p.count;i++){
   const v=V().fromBufferAttribute(p,i),base=v.clone().clamp(min,limit)
   v.sub(base).normalize()
   n.setXYZ(i,v.x,v.y,v.z)
   base.addScaledVector(v,r);p.setXYZ(i,base.x,base.y,base.z)
  }
  const item=mesh(cabin,name,g,mat,[x,y,z])
  item.rotation.x=rx
  return item
 }
 function rail(name,mat,r,...points){
  return mesh(cabin,name,new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p=>V(...p))),16,r,8,false),mat)
 }
 soft('Cabin floor',trim,0,183,-45,137,328,8,3)
 soft('Aft bulkhead',trim,0,22,13,140,8,115,4)
 soft('Aft crown',trim,0,24,78,99,10,32,5)
 for(const sign of [-1,1]){
  soft('Tub wall',trim,sign*71,181,-16,9,328,58,4)
  soft('Armrest',leather,sign*65,178,8,11,300,10,4)
  rail('Piping',titanium,1,[sign*61,35,11],[sign*61,170,11],[sign*61,318,11])
 }
 for(const sign of [-1,1]){
  const ledge=[]
  for(let y=15;y<=365;y+=2)ledge.push(sign*65,y,9,...skin(sign*90,y,2.5))
  ribbon(cabin,'Side console',ledge,trim)
 }
 for(const y of [60,209]){
  for(const side of [-1,1]){
   rail('Seat welt',leather,.78,[side*34,y+16,-14],[side*34,y+47,-13],[side*34,y+70,-14])
   for(let j=0;j<3;j++)soft('Cushion seam',leather,side*24,y+22+j*16,-13,18,.9,.65,.3)
  }
  soft('Seat pan',trim,0,y+32,-32,107,88,19,8)
  soft('Seat cushion',pad,0,y+36,-20,79,75,14,6)
  soft('Bucket shell',trim,0,y-3,23,98,21,112,10,.18)
  soft('Lumbar pad',pad,0,y+10,23,70,17,91,8,.18)
  for(const s of [-1,1]){
   soft('Side bolster',leather,43*s,y+12,20,20,30,97,9,.21)
   soft('Thigh support',leather,46*s,y+45,-16,17,68,24,8,-.08)
   soft('Headrest post',titanium,15*s,y-11,68,4,4,24)
   const strap=[]
   for(const [x,dy,z] of [[22,0,69],[22,13,65],[20,18,43],[17,24,12],[10,39,-5],[5,46,-8]]){
    strap.push(s*x-5,y+dy,z,s*x+5,y+dy,z)
   }
   ribbon(cabin,'Shoulder harness',strap,belt)
   ribbon(cabin,'Lap belt',[s*49,y+25,-4,s*49,y+36,-4,s*28,y+34,-6,s*28,y+46,-6,s*6,y+41,-7,s*6,y+51,-7],belt)
   soft('Harness adjuster',titanium,s*20,y+19,43,12,4,9,1,.18)
   soft('Webbing',belt,s*20,y+21,43,8,2,5)
  }
  soft('Headrest',leather,0,y-11,78,57,27,30,10,.18)
  soft('Head cushion',pad,0,y+1,79,44,10,21,5,.18)
  soft('Harness clasp',titanium,0,y+46,-7,18,13,7,3)
  soft('Release',buckle,0,y+45,-3,9,7,3)
 }
 for(const front of [true,false]){
  const fan=[]
  for(let a=-90;a<=90;a+=2){
   const s=Math.abs(a)/90
   const y=front?395-76*s**3:20+44*s**3
   fan.push(...skin(a,y,2.2),0,front?346:23,front?20:2)
  }
  ribbon(cabin,front?'Coaming':'Rear liner',fan,trim)
 }
 for(const sign of [-1,1]){
  soft('Switch bank',gunmetal,sign*78,257,12,14,80,4,2)
  for(let j=0;j<6;j++){
   soft('Rocker',j===5?buckle:trim,sign*78,227+j*10,15,9,7,4,1,.15)
   soft('Indicator',j===5?titanium:belt,sign*78,226+j*10,17,5,1.5,1,.45)
  }
  soft('Console dial',titanium,sign*78,290,16,8,8,6,3)
 }
 soft('Instrument pedestal',trim,0,333,-14,119,31,56,8)
 const tilt=.96
 soft('Panel',trim,0,324,20,125,49,13,5,tilt)
 soft('Glare shield',carbon,0,336,44,123,42,6,3)
 for(const s of [-1,1]){
  soft('MFD bezel',gunmetal,s*28,316,25,54,41,6,2,tilt)
  mesh(cabin,s<0?'PFD':'MFD',new T.PlaneGeometry(46,34),instruments(s>0),[s*28,312.5,27.6]).rotation.x=tilt
  for(let i=0;i<5;i++)soft('Softkey',titanium,s*28-16+i*8,301,12,4,3,3,1,tilt)
 }
 const stick=group(cabin,[0,300,-41]);stick.name='Stick pivot'
 rail('Control column',gunmetal,3.5,[0,300,-41],[0,297,-19],[0,283,-3],[0,283,14])
 soft('Stick grip',trim,0,283,11,10,13,21,4,-.16)
 soft('Trigger',buckle,0,278,19,5,5,5,2)
 for(const item of cabin.children.slice(-3)){
  item.position.sub(stick.position);stick.add(item)
 }
}
export const SCALE=5.2
async function v3(air,drive,large){
 const data=await (await read('v3-public-mesh.json',{referrerPolicy:'origin'})).json()
 const {layout:L,pivots:P,qa}=data,root=qa.wing_root
 const models=data.models.filter(m=>m.web&&/^(FUS-|HATCH-|W-|STRUT-|TM-|ESC_COVER|03_|04_|LG-|Servo|Motor|Prop13x9x3_)/.test(m.name))
 const files=new Map(),geo={},paintwork=livery(large)
 await Promise.all(models.map(async m=>{
  if(!files.has(m.web))files.set(m.web,stl(m.web,m.web_tris))
  geo[m.name]=await files.get(m.web)
 }))
 if(large)canopy(air,geo)
 function part(parent,name,pos,right=false){
  const g=geo[name]
  if(!g)throw Error(translateUI('누락된 형상 ')+name)
  let mat=white,project
  if(/^FUS-\d_/.test(name)){mat=paintwork.fuselage;project=flank}
  else if(name==='W-0201-L_lid'){
   mat=paintwork.wings[+right]
   project=(x,y)=>[.5+(x+118)/236,.5+(y+71)/59]
  }else if(name.startsWith('TM-')){
   const foot=carve(g,[['z',1,11]])
   surfaceUV(foot)
   const top=carve(g,[['z',-1,11]])
   const pod=group(parent,pos)
   surfaceUV(top,(x,y,z)=>[y/256,z/40])
   mesh(pod,'Carbon underside',foot,carbon)
   mesh(pod,'Pylon',top,paintwork.pod)
   return pod
  }else if(/^(STRUT-|LG-|Prop|W-TIP)/.test(name))mat=carbon
  else if(/^(Motor4108|Servo_RDS)/.test(name))mat=gunmetal
  else if(/^(04_|MotorHinge|ServoMount)/.test(name))mat=titanium
  else if(name.startsWith('03_'))mat=rubber
  if(!g.attributes.uv)surfaceUV(g,project)
  return mesh(parent,name,g,mat,pos)
 }
 for(const {name} of models){
  if(large&&/^HATCH-[12]_/.test(name))continue // replaced completely by the glazed upper shell
  if(/^(FUS-|HATCH-|STRUT-)/.test(name))part(air,name)
 }
 for(const wheel of [true,false]){
  const name=wheel?'03_출력용_TPU바퀴_30mm':'04_출력용_단일_T핀_관통축'
  geo[name].translate(...data.gearPlacement[wheel?'wheel_center_source':'pin_center_source'].map(v=>-v))
  for(const [id,pos] of Object.entries(data.gearAxes)){
   if(wheel)part(air,id)
   const o=part(air,name,pos)
   o.name=(wheel?'LG-WHEEL-':'LG-PIN-')+id
   o.quaternion.setFromRotationMatrix(new T.Matrix4().set(0,0,1,0,1,0,0,0,0,1,0,0,0,0,0,1))
   if(id!=='LG-MAIN-L')o.scale.z=-1
  }
 }
 geo['W-03-R_lid'].scale(-1,1,1).translate(.254395,-.294334,0).computeVertexNormals()
 for(const side of ['front','rear']){
  const [rx,y,z]=root[side+'_pose_rx_y_z'],mount=group(air,[0,y,z])
  mount.rotation.x=rx*rad
  for(const right of [false,true]){
   const wing=group(mount)
   wing.scale.x=right?-1:1
   const prefix=(side==='front'?'F':'R')+(right?'R':'L')+'-0'
   const base=part(wing,right?'W-00-R_u':'W-00-L_u',data.wingOffsets[prefix+0])
   if(right)base.scale.x=-1
   for(const [n,offset] of L.panels){
    const own=right&&n===4,panel=group(wing,own?data.right04.map((v,i)=>i?v:-v):offset)
    if(own)panel.scale.x=-1
    const body=part(panel,'W-0'+n+(right?'-R':'-L')+'_body')
    if(n!==4){
     body.position.fromArray(data.wingOffsets[prefix+n]).sub(panel.position)
     if(right)body.scale.x=-1
    }
    if(n!==1)part(panel,'W-'+(n===2?'0201':'0'+n)+(right&&n>=3?'-R':'-L')+'_lid',undefined,right)
   }
   part(wing,'W-TIP-L',L.offsets.tip).rotation.y=L.tip_deg*rad
   for(const inner of [true,false]){
    const key=inner?'I_L':'O_L',g=inner?'G1':'G2'
    const {id}=data.hubs.find(h=>h.group===g&&h.id[2]===(side==='rear'?'R':'F')&&h.id[3]===(right?'R':'L'))
    for(const [file,world] of Object.entries(data.podWorld[id])){
     const cover=file.startsWith('ESC_COVER_')
     const item=part(air,file.slice(0,-4))
     item.name=(cover?'ESC_COVER_':'TM-')+id
     item.matrixAutoUpdate=false;item.matrix.set(...world.flat())
    }
    part(wing,'ServoMount_Saddle_'+key)
    part(wing,'Servo_RDS3225_'+key)
    const pivot=group(wing,P[key])
    part(pivot,'MotorHinge_'+key)
    part(pivot,'Motor4108_'+key)
    const hub=group(pivot,P.hub_offset_0deg_mm[key])
    hub.rotation.x=-Math.PI/2
    const {rotation}=data.hubs.find(h=>h.id===id)
    const blade=part(hub,'Prop13x9x3_'+rotation)
    blade.scale.x=wing.scale.x
    drive(id,g,rotation,pivot,blade,wing.scale.x)
   }
  }
 }
 const tyre=air.getObjectByName('LG-WHEEL-LG-MAIN-L')
 tyre.geometry.computeBoundingBox()
 return [large?SCALE:1,tyre.position.z+tyre.geometry.boundingBox.min.y]
}

function smoke(){
 const c=document.createElement('canvas')
 c.width=c.height=192
 const g=c.getContext('2d')
 g.translate(96,96)
 const wash=g.createRadialGradient(0,0,8,0,0,96)
 for(const [r,color] of [[0,'#26394810'],[.38,'#40536580'],[.84,'#b2cbd985'],[1,'#24374960']])wash.addColorStop(r,color)
 g.fillStyle=wash;g.fillRect(-96,-96,192,192)
 for(let i=0;i<3;i++){
  g.rotate(Math.PI*2/3)
  for(let j=0;j<35;j++){
   g.fillStyle='rgba(243,252,255,'+(.42*(1-j/35))+')'
   g.beginPath();g.moveTo(0,0);g.arc(0,0,96,j*.023,(j+1)*.023);g.fill()
  }
 }
 const map=new T.CanvasTexture(c)
 map.colorSpace=T.SRGBColorSpace
 return map
}
const haze=smoke(),circle=new T.CircleGeometry(165,80),lip=new T.TorusGeometry(164,1.8,6,80)
function blur(blade,spin){
 blade.material=blade.material.clone()
 blade.material.transparent=true
 const group=new T.Group()
 blade.parent.add(group)
 const color=spin>0?0x72d7d3:0xc5def2
 const mat=new T.MeshBasicMaterial({transparent:true,depthWrite:false,map:haze,side:T.DoubleSide,toneMapped:false})
 const disk=new T.Mesh(circle,mat)
 disk.name='RPM disc'
 const rim=new T.MeshBasicMaterial({transparent:true,depthWrite:false,color,toneMapped:false})
 group.add(disk)
 for(const z of [-2,2]){
  const ring=new T.Mesh(lip,rim);ring.position.z=z;group.add(ring)
 }
 return (rpm,mode,dt,large,sign)=>{
  const fade=T.MathUtils.smoothstep(rpm,380,1100),high=T.MathUtils.smoothstep(rpm,1100,1450)
  const angle=rpm<20?0:Math.min(.97,rpm*Math.PI/30*dt)
  blade.rotation.z+=angle*sign
  blade.material.opacity=1-.88*fade+high*(large ? .02 : -.06)
  blade.material.depthWrite=!fade
  blade.castShadow=fade<.55
  group.visible=fade>0
  disk.rotation.z+=sign*Math.min(angle,dt*8,.4)
  mat.opacity=.85*fade+.07*high
  rim.color.setHex(mode===2?0xff633a:color)
  rim.opacity=fade*.92
 }
}
async function build(large){
 const air=new T.Group(),motors=[]
 air.name=large?'LAMBDA V3-500':'LAMBDA V3'
 function drive(id,g,rotation,pivot,blade,mirror){
  const i=order.indexOf(id),spin=rotation==='CCW'?1:-1
  if(i<0||motors[i]||g!==([1,2,5,6].includes(i)?'G1':'G2')||
    rotation!==([0,2,5,7].includes(i)?'CCW':'CW'))throw Error(id)
  pivot.name=id;blade.userData.motor=id
  motors[i]={pivot,blade,animate:blur(blade,spin),sign:mirror*spin,field:g.toLowerCase()}
 }
 const [scale,ground]=await v3(air,drive,large)
 if(motors.filter(Boolean).length!==8)throw Error(translateUI('8축 조립 오류'))
 air.rotation.x=-Math.PI/2
 air.scale.setScalar(scale/1000)
 const glass=[],stick=air.getObjectByName('Stick pivot')
 const displays=['PFD','MFD'].map(n=>air.getObjectByName(n)?.material.map)
 const clear=new T.MeshBasicMaterial({color:0xa9eaff,transparent:true,opacity:.028,depthWrite:false,side:T.BackSide})
 air.traverse(o=>{if(o.name==='Smoke glass')glass.push([o,o.material])})
 return {air,motors,height:-ground*air.scale.x,glass,clear,stick,displays,next:0}
}
export function aircraft(scene){
 const root=group(scene),models=new Map()
 let current
 function load(large){
  if(!models.has(large))models.set(large,build(large).catch(e=>{models.delete(large);throw e}))
  return models.get(large)
 }
 function update(s,fpv,wallDt,inside=false){
  root.visible=!fpv
  root.quaternion.fromArray(s.state,6)
  if(current){
   const {air,motors,height}=current
   if(current.stick){
    current.stick.rotation.set(T.MathUtils.clamp(s.pitch*rad,-.21,.21),T.MathUtils.clamp(s.roll*rad,-.27,.27),0)
    for(const [pane,smoke] of current.glass)pane.material=inside?current.clear:smoke
    const now=performance.now()
    if(inside&&now>=current.next){
     current.displays.forEach((map,i)=>liveDisplay(map,s,i))
     current.next=now+1000/30
    }
   }
   air.position.y=height+Math.max(0,s.ground-s.state[1])
   motors.forEach(({pivot,animate,sign,field},i)=>{
    pivot.rotation.x=s[field]*rad
    animate(s.state[40+i],s.state[48+i],wallDt,s.large,sign)
   })
  }
  return root
 }
 function eye(out,large){
  if(!current)return out.set(0,.3,0)
  if(large)out.set(0,74,-230)
  else out.set(0,141,-45)
  return out.multiplyScalar(current.air.scale.x).add(current.air.position).applyQuaternion(root.quaternion)
 }
 return {update,load,eye,show(model){
  root.clear();current=model;root.add(model.air)
 }}
}

