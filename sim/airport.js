import {decodeDEM} from './dem.js'
import {tileSets} from './fdm-bridge.js'
import * as T from './vendor/three.module.min.js'
import {TilesRenderer,GLTFLoader,DRACOLoader} from './vendor/scene.js'

export const tower=new T.Vector3(163,36,-67),pads=[[108,220],[108,162]],rad=Math.PI/180
export function paint(w,h,draw){
 const c=new OffscreenCanvas(w,h)
 draw(c.getContext('2d'),w,h)
 const map=new T.CanvasTexture(c)
 map.colorSpace=T.SRGBColorSpace;map.anisotropy=8
 return new T.MeshBasicMaterial({map,transparent:true,side:T.DoubleSide})
}
export const scenes={}
const axis=new T.Vector3(0,1,0),smooth=T.MathUtils.smoothstep
export function registered(p){

 return p.applyAxisAngle(axis,15*rad)
}
export function airport(scene,renderer,id){
 const spec=scenes[id],shonan=spec.icao==='SHONAN',dest=spec.dest,home='esri'
 const lifetime=new AbortController(),{signal}=lifetime
 const lat=spec.lat*rad,lon=spec.lon*rad,sin=Math.sin,cos=Math.cos
const a=6378137,e2=.00669437999014,N=a/Math.sqrt(1-e2*sin(lat)**2)
const base=spec.base,roof=true,h=base+spec.geoid+0.10
const frame=new T.Matrix4().set(
 -sin(lon),cos(lon),0,0,
 cos(lat)*cos(lon),cos(lat)*sin(lon),sin(lat),0,
 sin(lat)*cos(lon),sin(lat)*sin(lon),-cos(lat),0,
 0,0,0,1)
const ref=new T.Vector3((N+h)*cos(lat)*cos(lon),(N+h)*cos(lat)*sin(lon),(N*(1-e2)+h)*sin(lat))
frame.setPosition(ref.applyMatrix4(frame).negate())
const yaw=spec.yaw*rad,center=new T.Vector3()
const mx=.5+lon/(2*Math.PI),my=.5-Math.asinh(Math.tan(lat))/(2*Math.PI)
const scale=2*Math.PI*N*cos(lat)
const tx=dest?dest.lon/360+.5:mx,ty=dest?.lat? .5-Math.asinh(Math.tan(dest.lat*rad))/(2*Math.PI):my
const demZoom=spec.scenario?12:dest?15:14
function enu(u,v){
 const b=Math.atan(Math.sinh(Math.PI*(1-2*v))),l=(u-mx)*2*Math.PI
 const n=a/Math.sqrt(1-e2*sin(b)**2)
 const x=(n+h)*cos(b),z=(n*(1-e2)+h)*sin(b)
 return [x*sin(l),sin(lat)*(x*cos(l)-(N+h)*cos(lat))-cos(lat)*(z-(N*(1-e2)+h)*sin(lat))]
}
const gsi='https://cyberjapandata.gsi.go.jp/xyz/'
async function bitmap(url,crop=[]){
 const r=await fetch(url,{credentials:'omit',signal})
 if(!r.ok)throw Error(String(r.status))
 const img=await createImageBitmap(await r.blob(),...crop,{imageOrientation:'flipY'})
 if(signal.aborted){img.close();signal.throwIfAborted()}
 return img
}
const ocean=new Set(['908/405','909/406','910/406','911/406','904/407','906/407','909/407','910/407','911/407'])
// Sagami Bay sea cells with no published GSI elevation grid.
const bay=new Set(['11/1816/810','11/1816/811','11/1817/811','11/1818/811',
 '12/3632/1619','12/3633/1619','12/3634/1619','12/3635/1619','12/3634/1620','12/3635/1620',
 '12/3634/1621','12/3635/1621','12/3636/1621','12/3637/1621'])
async function elevation(z,x,y){
 // Two open-water Tokyo Bay cells in the extended eastern footprint.
 if(shonan&&bay.has([z,x,y].join('/')))return ()=>0
 if(z===12&&y===1614&&(x===3639||x===3640))return ()=>0
 if(z===10&&ocean.has(x+'/'+y))return ()=>0
 const url=gsi+(z===15?'dem5a_png/':'dem_png/')+[z,x,y].join('/')+'.png'
 const res=await fetch(url,{credentials:'omit',signal})
 if(!res.ok)throw Error('DEM '+res.status)
 const data=await decodeDEM(await res.arrayBuffer(),spec.scenario?0:base)
 const height=(i,j)=>data[Math.min(j,255)*256+Math.min(i,255)]
 return (u,v)=>{
  const p=Math.max(0,u*256-.5),q=Math.max(0,v*256-.5),i=Math.floor(p),j=Math.floor(q)
  const lerp=T.MathUtils.lerp
  return lerp(lerp(height(i,j),height(i+1,j),p-i),lerp(height(i,j+1),height(i+1,j+1),p-i),q-j)
 }
}
// Retain the regional DEM for distant scenery. The two terminal areas use
// the 5 m mesh, including the z18 children of the closest ortho tiles.
function demLevel(t){
 return shonan&&t.dist<420&&t.z>=15?15:demZoom
}
// Register the local orthophoto to the surveyed crossing, E 3.82 / S 15.42 m.
// The aerial image shows the centre of the track at E 7.32 / S 13.90 m.
// Taper the image displacement outside the junction; keep physics, DEM
// and PLATEAU in their original geodetic frame.
function photoShift(east,south){
 return shonan?1-smooth(Math.hypot(east,south),25,68):0
}
function surface(t,get){
 const {x,y,z}=t,n=2**z,d=2**Math.max(0,z-demLevel(t))
 const steps=z<=12?64:z<=15?48:z>=17&&dest?48:16
 const pos=[],uv=[],idx=[],row=steps+1
 for(let j=0;j<=steps;j++)for(let i=0;i<=steps;i++){
  const u=i/steps,v=j/steps,[px,pz]=enu((x+u)/n,(y+v)/n)
  const shift=photoShift(px,pz),east=px-3.50*shift,south=pz+1.52*shift
  const ex=east-center.x,sz=south-center.z
  const r=ex*cos(yaw)-sz*sin(yaw),f=ex*sin(yaw)+sz*cos(yaw)
  const runway=Math.max(Math.abs(r)-36,Math.abs(f)-460)
  const apron=Math.max(Math.abs(r-96)-54,Math.abs(f)-335)
  const delta=shift*n/scale
  let alt=get((x%d+u-3.50*delta)/d,(y%d+v+1.52*delta/.99557)/d)-base
  // Keep the gear footprint tangent at the sampled takeoff elevation.
  if(shonan)alt*=smooth(Math.hypot(east,south),3.5,6.5)
  if(!roof)alt*=smooth(Math.min(runway,apron),0,62)
  if(dest&&!spec.scenario){
   const pad=spec.start||dest,radius=Math.hypot(east-pad.east,south-pad.south)
   alt=T.MathUtils.lerp(pad.ground,alt,smooth(radius,28,52))-.08*(1-smooth(radius,20,24))
  }
  pos.push(east,alt,south);uv.push(u,1-v)
  const k=j*row+i
  if(i*j)idx.push(k-row-1,k-1,k-row,k-1,k,k-row)
 }
 for(const [start,step] of [[0,1],[steps,row],[row*row-1,-1],[row*steps,-row]]){
  for(let i=0;i<=steps;i++){
   const k=start+step*i,m=pos.length/3
   pos.push(pos[3*k],pos[3*k+1]-(z<=12?200:20),pos[3*k+2]);uv.push(uv[k*2],uv[k*2+1])
   if(i)idx.push(k-step,k,m,m,m-1,k-step)
  }
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 geo.setIndex(idx);geo.computeVertexNormals()
 for(let i=0;i<row*row;i++)if(i%row===0||i%row===steps||i<row||i>=row*steps)geo.attributes.normal.setXYZ(i,0,1,0)
 return geo
}
function atlas(cx=mx,cy=my){
 const canvas=new OffscreenCanvas(4096,4096),ctx=canvas.getContext('2d')
 const map=new T.CanvasTexture(canvas)
 map.colorSpace=T.SRGBColorSpace;map.anisotropy=4
 ctx.fillStyle='#939798';ctx.fillRect(0,0,4096,4096)
 const x0=cx*131072-8,y0=cy*131072-8
 let dirty=false
 return {map,draw(t,img){
  const size=256*2**(17-t.z),x=t.x*size-256*x0,y=t.y*size-256*y0
  if(x>4096||y>4096||x+size<0||y+size<0)return
  ctx.setTransform(1,0,0,-1,x,y+size);ctx.drawImage(img,0,0,size,size)
  dirty=true
 },flush(){if(dirty)map.needsUpdate=true;dirty=false}}
}
function terrain(group,stats,roofs){
 const grids=new Map()
 const tiles=[],cache=new Map(),queue=[]
 let active=0,mode=home
 function visit(z,x,y){
  const w=scale/2**z
  const dx=Math.max(0,Math.abs((x+.5)*w-mx*scale)-w/2)
  const dz=Math.max(0,Math.abs((y+.5)*w-my*scale)-w/2)
  let dist=Math.hypot(dx,dz),corridor=false
  if(dest){
   const px=(x+.5)*w-mx*scale,py=(y+.5)*w-my*scale
   const vx=(tx-mx)*scale,vy=(ty-my)*scale
   const fraction=T.MathUtils.clamp((px*vx+py*vy)/(vx*vx+vy*vy||1),0,1)
   dist=Math.min(dist,Math.hypot(Math.max(0,Math.abs(px-vx)-w/2),Math.max(0,Math.abs(py-vy)-w/2)))
   corridor=z<14&&Math.hypot(px-fraction*vx,py-fraction*vy)<w*.71+(z===13?850:2300)
  }
  if(spec.scenario){
   const px=(x+.5)*w-mx*scale,py=(y+.5)*w-my*scale
   for(const [a,b] of dest.path.lines){
    const dx=b[0]-a[0],dz=b[1]-a[1]
    const f=T.MathUtils.clamp(((px-a[0])*dx+(py-a[1])*dz)/(dx*dx+dz*dz||1),0,1)
    if(z<14&&Math.hypot(px-a[0]-f*dx,py-a[1]-f*dz)<w*.72+1200)corridor=true
   }
   for(const p of dest.path.legs)
    if(z<16&&Math.hypot(px-p.p[0],py-p.p[1])<w*.72+Math.abs(p.r)+320)corridor=true
  }
  const limit=[35000,17500,9000,5200,3100,1740,1020,475][z-10]
  if(z<17&&(dist<limit||corridor)||shonan&&(z===17&&dist<150||z===18&&distToStart({x,y,z})<120)){
   for(let i=0;i<4;i++)visit(z+1,2*x+i%2,2*y+(i>>1))
  }else tiles.push({z,x,y,dist})
 }
 const cx=Math.floor(mx*1024),cy=Math.floor(my*1024)
 const x0=cx-2,y0=cy-2
 for(let y=y0;y<y0+5;y++)for(let x=x0;x<x0+5;x++)visit(10,x,y)
 tiles.sort((a,b)=>a.dist-b.dist)
 function distToStart({x,y,z}){
  return scale*Math.hypot((x+.5)/2**z-mx,(y+.5)/2**z-my)
 }
 async function load(t,source){
  const {x,y,z}=t,d=2**Math.max(0,z-demLevel(t)),key=[Math.min(z,demLevel(t)),Math.floor(x/d),Math.floor(y/d)]
  if(!cache.has(key+''))cache.set(key+'',elevation(...key).catch(()=>{if(!signal.aborted)stats.demErrors++;return ()=>base}))
  const esri=()=>bitmap('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/'+[z,y,x].join('/'))
  // The crossing has z19 geometry but GSI seamless photography stops at z18.
  const photo=()=>{
   const parent=z===19
   const tile=parent?[18,x>>1,y>>1]:[z,x,y]
   return bitmap(gsi+'seamlessphoto/'+tile.join('/')+'.jpg',parent?[(x&1)*128,(y&1)*128,128,128]:[])
  }
  const ortho=source==='gsi'&&(!shonan||z>=17&&distToStart(t)<400)
  if(source==='gsi'&&!ortho)stats.offshore++
  const img=await (ortho?photo().catch(()=>{signal.throwIfAborted();stats.fallback++;return esri()}):esri())
  const get=await cache.get(key+'')
  if(signal.aborted||mode!==source){img.close();return}
  roofs?.draw(t,img);cityRoofs?.draw(t,img)
  const map=new T.Texture(img)
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;map.needsUpdate=true
  if(!t.mesh){
   const mat=new T.MeshStandardMaterial({map,roughness:1,side:T.FrontSide,color:0xd6d6d6})
   const mesh=t.mesh=new T.Mesh(surface(t,get),mat)
   mesh.receiveShadow=true;group.add(mesh)
   grids.set([z,x,y]+'',mesh.geometry.attributes.position)
  }else{
   const old=t.mesh.material.map
   t.mesh.material.map=map;old.dispose();old.image.close()
  }
  stats.loaded++
 }
 function pump(){
  while(!signal.aborted&&active<8&&queue.length){
   active++
   load(queue.shift(),mode).catch(()=>{if(!signal.aborted)stats.errors++}).finally(()=>{active--;pump()})
  }
  stats.pending=active+queue.length
 }
 function change(m){
  mode=m;stats.loaded=0;queue.length=0;queue.push(...tiles);pump()
 }
 change(mode)
 function sample(east,south){
  for(let z=shonan?19:18;z>=13;z--){
   let off=photoShift(east,south)
   if(off>0&&off<1)for(let i=0;i<4;i++)off=photoShift(east+3.50*off,south-1.52*off)
   let u=mx+(east+3.50*off)/scale,v=my+(south-1.52*off)/(scale*.99557)
   if(dest&&east>10000){
    const [x,y]=enu(u,v)
    u+=(east-x)/scale;v+=(south-y)/(scale*.99557)
   }
   u*=2**z;v*=2**z
   const p=grids.get([z,Math.floor(u),Math.floor(v)]+'')
   if(!p)continue
   const n=z<=15||z>=17&&dest?48:16
   const x=(u%1)*n,y=(v%1)*n,k=Math.floor(y)*(n+1)+Math.floor(x)
   const lerp=T.MathUtils.lerp,r=i=>lerp(p.getY(i),p.getY(i+1),x%1)
   return lerp(r(k),r(k+n+1),y%1)
  }
 }
 return {change,sample,stop(){
  queue.length=tiles.length=0;grids.clear();cache.clear();stats.pending=active
 }}
}
function airfield(world){
 const lamps=[]
 for(const dest of (spec.scenario?(Math.hypot(spec.dest.e,spec.dest.n)<1?[spec.start]:[spec.start,spec.dest]):roof?[spec.start,spec.dest]:spec.dest?[spec.dest]:[])){
  if(dest.showPad===false)continue
  const helipad=dest.helipad||dest.id===3
  const mat=paint(1024,1024,c=>{
   const circle=r=>{c.beginPath();c.arc(512,512,r,0,Math.PI*2)}
   if(helipad){
    c.fillStyle='#18554e';c.fillRect(0,0,1024,1024)
    c.lineWidth=18;c.strokeStyle='#fff9cf';circle(469);c.stroke()
    c.lineWidth=7;c.strokeStyle='#ffd04b';circle(434);c.stroke()
    c.font='900 490px Arial';c.textAlign='center';c.lineWidth=18
    c.strokeStyle='#ffda45';c.strokeText('H',512,675)
    c.fillStyle='#dc3526';c.fillText('H',512,675)
    c.fillStyle='#fff9cf';c.font='bold 43px Arial';c.fillText(dest.label,512,788,590)
    for(let i=0;i<4;i++){
     c.fillStyle='#ffca44';c.fillRect(501,99,22,61)
     c.translate(512,512);c.rotate(Math.PI/2);c.translate(-512,-512)
    }
    return
   }
   c.fillStyle='#21383e';circle(510);c.fill()
   c.strokeStyle='#75ffdb';c.lineWidth=16;circle(476);c.stroke()
   c.strokeStyle='#d9fff7';c.lineWidth=6;circle(448);c.stroke()
   c.strokeStyle='#87c2c6';c.lineWidth=5;circle(210);c.stroke()
   c.fillStyle='#fff9ce';c.font='bold 72px Arial';c.textAlign='center'
   c.fillText(dest.label,512,794,284)
   c.fillRect(420,395,37,234);c.fillRect(567,395,37,234);c.fillRect(455,493,114,38)
   c.fillStyle='#75ffdb'
   for(let i=0;i<24;i++){
    if(i%6!==0)c.fillRect(508,82,8,30)
    c.translate(512,512);c.rotate(Math.PI/12);c.translate(-512,-512)
   }
  })
  const deck=new T.MeshStandardMaterial({map:mat.map,roughness:.92})
  mat.dispose()
  const pad=new T.Mesh(new T.CircleGeometry(helipad?5.5:20,128).rotateX(-Math.PI/2),deck)
  pad.name=dest.label;pad.receiveShadow=true
  if(helipad){
   for(const x of [-5.7,5.7])for(const z of [-5,5]){
    const lamp=new T.Mesh(new T.SphereGeometry(.115,12,8),new T.MeshBasicMaterial({color:0xffdf62}))
    lamp.position.set(x,.04,z);pad.add(lamp)
   }
  }
  pad.rotation.y=helipad?-56.7*rad:dest.id===1?155*rad:-72*rad
  pad.position.set(dest.x,dest.ground,dest.z)
  world.add(pad)
 }
 return ()=>{}
}

 const worldGroup=new T.Group(),geo=new T.Group(),ground=new T.Group(),site=new T.Group()
 worldGroup.rotation.y=15*rad;scene.add(worldGroup);worldGroup.add(site);site.add(geo)
 geo.rotation.y=-yaw;geo.position.copy(center).negate().applyAxisAngle(axis,-yaw)
 if(!spec.rwy&&!roof)geo.position.set(pads[0][0],0,pads[0][1])
 geo.add(ground)
 const lights=airfield(site)
 const stats={offshore:0,pending:0,loaded:0,errors:0,demErrors:0,fallback:0,models:0,meshes:0,textures:0,min:Infinity}
 const cityRoofs=dest?atlas(tx,ty):null
 const roofs=atlas(),{change:switchPhoto,sample,stop}=terrain(ground,stats,roofs)
 const waiting=new Set()
 function building(m,projection,district){
  const g=m.geometry,p=g.attributes.position,batch=g.attributes._batchid
  const tr=projection.clone().multiply(m.matrixWorld),v=new T.Vector3()
  // Convert tangent-plane height back to MSL along the Shonan corridor.
  const inverse=shonan?tr.clone().invert():null,local=new T.Vector3()
  if(shonan&&district&&p.count){
   v.fromBufferAttribute(p,0).applyMatrix4(tr)
   district=Math.hypot(v.x-dest.east,v.z-dest.south)<Math.hypot(v.x,v.z)
  }
  const floor=new Map(),xyz=new T.BufferAttribute(new Float32Array(3*p.count),3)
  for(let i=0;i<p.count;i++){
   v.fromBufferAttribute(p,i).applyMatrix4(tr)
   if(inverse){
    v.y+=(v.x*v.x+v.z*v.z)/12742000
    local.copy(v).applyMatrix4(inverse)
    p.setXYZ(i,local.x,local.y,local.z)
   }
   xyz.setXYZ(i,district?v.x-dest.east:v.x,v.y,district?v.z-dest.south:v.z)
   const id=batch?.getX(i)??0
   if(!floor.has(id)||v.y<floor.get(id).y)floor.set(id,v.clone())
   if(Math.abs(v.x)<400&&Math.abs(v.z)<500)stats.min=Math.min(stats.min,v.y)
  }
  if(inverse){p.needsUpdate=true;g.computeBoundingBox();g.computeBoundingSphere()}
  if(!m.material.map){
   g.setAttribute('enu',xyz)
   m.material=new T.MeshStandardMaterial({roughness:.91,side:T.DoubleSide})
   m.material.userData.roof=true
   m.material.onBeforeCompile=shader=>{
    shader.uniforms.roofs={value:(district?cityRoofs:roofs).map}
    shader.vertexShader='attribute vec3 enu; varying vec3 site;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nsite=enu;')
    shader.fragmentShader='uniform sampler2D roofs; varying vec3 site;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
     vec2 uvSite=vec2(.5)+site.xz/vec2(3976.,-3958.);
     vec3 photo=texture2D(roofs,clamp(uvSite,.001,.999)).rgb;
     vec3 face=normalize(cross(dFdx(site),dFdy(site)));
     float glass=smoothstep(.10,.22,fract(site.y/3.6))*(1.-smoothstep(.64,.76,fract(site.y/3.6)));
     float seam=smoothstep(.06,.13,fract((site.x+site.z)/2.15));
     float fade=1.-smoothstep(500.,1650.,length(site.xz));
     vec3 wall=mix(vec3(.44,.43,.40),vec3(.105,.15,.19),glass*seam*fade);
     diffuseColor.rgb=mix(wall,photo*.84,smoothstep(.35,.72,abs(face.y)));
     if(max(abs(uvSite.x-.5),abs(uvSite.y-.5))>.497)diffuseColor.rgb=vec3(.29,.30,.31);
    `)
   }
  }
  if(roof)return // Preserve surveyed RTC surface heights, including the deck.
  const up=new T.Vector3(0,1,0).transformDirection(tr.invert())
  function settle(){
   const dy=new Map()
   for(const [id,v] of floor){
    const h=sample(v.x,v.z)
    if(h!=null&&Math.abs(h-v.y)<3)dy.set(id,h-v.y-.1)
   }
   for(let i=0;i<p.count;i++){
    const d=dy.get(batch?.getX(i)??0)
    if(d)p.setXYZ(i,p.getX(i)+d*up.x,p.getY(i)+d*up.y,p.getZ(i)+d*up.z)
   }
   p.needsUpdate=true;g.computeBoundingSphere()
  }
  if(stats.pending)waiting.add(settle)
  else settle()
 }
 const draco=new DRACOLoader().setDecoderPath('./vendor/').setWorkerLimit(2)
 const $=id=>document.getElementById(id),source=$('source')
 source.value=home

 $('notice').textContent=''
 let free=home
 function stream(url,district=false){

  const projection=frame.clone(),bounds=frame.clone()
  let correction
  if(district){
   const centre=spec.start
   const height=h
   const b=centre.lat*rad,l=centre.lon*rad,n=a/Math.sqrt(1-e2*sin(b)**2)
   const up=new T.Vector3(cos(b)*cos(l),cos(b)*sin(l),sin(b))
   const xyz=new T.Vector3((n+height)*up.x,(n+height)*up.y,(n*(1-e2)+height)*up.z)
   const m=projection.elements
   m[1]=up.x;m[5]=up.y;m[9]=up.z;m[13]=-up.dot(xyz)
   bounds.makeBasis(new T.Vector3(-sin(l),cos(l),0),up,
    new T.Vector3(sin(b)*cos(l),sin(b)*sin(l),-cos(b))).transpose()
   bounds.setPosition(xyz.clone().applyMatrix4(projection).sub(xyz.clone().applyMatrix4(bounds)))
   correction=bounds.clone().invert().multiply(projection)
  }
  const tiles=new TilesRenderer(url)
  const deckFile=url.includes('/14204_')?'data/data48.b3dm':url.includes('/13103_')?'data/data232.b3dm':null
  const pinned=deckFile?new URL(deckFile,url).href:null
  const isDeck=uri=>pinned&&uri&&new URL(uri,url).href===pinned
  let leaf

  tiles.registerPlugin({name:'SceneFetch',async fetchData(uri,opts){
   signal.throwIfAborted()
   opts?.signal?.throwIfAborted()
   if(isDeck(uri))return new Response(await leaf)
   return fetch(uri,{...opts,signal:undefined})
  }})

  const loader=new GLTFLoader(tiles.manager).setDRACOLoader(draco)
  loader.register(parser=>({name:'CESIUM_RTC',afterRoot(result){
   const c=parser.json.extensions?.CESIUM_RTC?.center
   if(c)result.scene.position.fromArray(c)
  }}))
  tiles.manager.addHandler(/\.(gltf|glb)$/i,loader)
  tiles.group.matrixAutoUpdate=false;tiles.group.matrix.copy(bounds)
  geo.add(tiles.group)
  tiles.errorTarget=district?9:18
  tiles.downloadQueue.maxJobs=4;tiles.parseQueue.maxJobs=2
  if(pinned){
   leaf=fetch(pinned,{signal}).then(r=>{
    if(!r.ok)throw Error('PLATEAU '+r.status)
    return r.arrayBuffer()
   })
   leaf.then(async bytes=>{
    const header=new DataView(bytes)
    let offset=28
    for(let j=12;j<28;j+=4)offset+=header.getUint32(j,true)
    const {scene:model}=await loader.parseAsync(bytes.slice(offset),new URL('.',pinned).href)
    if(signal.aborted){
     model.traverse(m=>{m.geometry?.dispose();m.material?.map?.dispose();m.material?.dispose()})
     return
    }
    model.rotation.x=Math.PI/2
    model.updateMatrixWorld(true)
    model.traverse(m=>{
     if(!m.isMesh)return
     m.castShadow=m.receiveShadow=true
     building(m,projection,true)
    })
    model.matrixAutoUpdate=false
    model.matrix.premultiply(projection)
    model.matrixWorldNeedsUpdate=true
    geo.add(model)
    tiles.deckModel=model
    stats.roofPinned=true
   }).catch(e=>{if(!signal.aborted){stats.errors++;console.error(e)}})
  }
  tiles.addEventListener('load-model',({scene:model,tile})=>{
   if(isDeck(tile?.content?.uri||tile?.content?.url)){
    model.traverse(m=>{if(m.isMesh)m.visible=false})
    return
   }
   if(signal.aborted)return
   stats.models++
   if(shonan){
    const city=url.includes('/14204_')?'kamakura':'fujisawa'
    stats[city]=(stats[city]||0)+1
   }
   model.updateMatrixWorld(true)
   model.traverse(m=>{
    if(!m.isMesh)return
    m.castShadow=m.receiveShadow=true;stats.meshes++
    if(m.material.map)stats.textures++
    building(m,projection,district===1)
   })
   if(correction){
    model.matrixAutoUpdate=false
    model.matrix.premultiply(correction)
    model.matrixWorldNeedsUpdate=true
   }
  })
  tiles.addEventListener('dispose-model',({scene})=>scene.traverse(m=>{
   if(m.material?.userData.roof)m.material.dispose()
  }))

  return tiles
 }
 const layers=[]
 if(spec.scenario){
  for(const code of spec.scenario.plateauTiles){
   const path=tileSets[code]
   if(path)layers.push(stream('https://assets.cms.plateau.reearth.io/assets/'+path+'/tileset.json',code==='13103'||code==='14204'?1:2))
  }
 }

 source.onchange=()=>{
  if(free!==source.value)switchPhoto(free=source.value)
 }

 function dispose(){
  if(signal.aborted)return
  lifetime.abort()
  stop();waiting.clear()
  for(const t of layers){
   if(!t)continue
   geo.remove(t.group);t.dispose()
  }
  layers.length=0;draco.dispose();roofs?.map.dispose();cityRoofs?.map.dispose()
  worldGroup.removeFromParent()
  worldGroup.traverse(o=>{
   o.geometry?.dispose()
   const mat=o.material
   if(!mat)return
   if(mat.map){mat.map.image?.close?.();mat.map.dispose()}
   mat.dispose()
  })
  ground.clear();site.clear();worldGroup.clear()
  source.onchange=null
 }
 return {worldGroup,pads,tower,rad,stats,layers,spec,frame,dispose,sample,update(camera,s,origin,visual=origin){
  worldGroup.position.copy(origin).negate()
  site.position.copy(origin).sub(visual).applyAxisAngle(axis,-15*rad)
  lights(s)
  if(stats.pending===0){
   roofs?.flush();cityRoofs?.flush()
   for(const fn of waiting)fn()
   waiting.clear()
  }

  geo.updateWorldMatrix(true,false)
  for(const t of layers){
   if(!t)continue

   if(!t.hasCamera(camera))t.setCamera(camera)
   for(const tile of t.group.children)if(!tile.matrixAutoUpdate)tile.matrixWorldNeedsUpdate=true
   t.group.updateMatrixWorld(true)
   t.setResolutionFromRenderer(camera,renderer);t.update()
  }
  const credit=

   [free==='esri'||stats.fallback||stats.offshore?'Esri World Imagery':'','国土地理院',shonan?'MLIT PLATEAU 2024/25':'MLIT PLATEAU 2025'].filter(Boolean).join(' · ')
  if($('credit').textContent!==credit)$('credit').textContent=credit
 }}
}
