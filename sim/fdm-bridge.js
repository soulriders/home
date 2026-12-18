const gridRef={lat:35.671667,lon:139.527972,base:42.3,yaw:16.79207}

function route(id,lat,lon,msl,name,label,tiles,ref=gridRef){
 const rad=Math.PI/180,a=6378137,e2=.00669437999014,h=id===3?msl-.1+36.793471001871374:ref.base+36.7
 const {sin,cos,sqrt}=Math,b=lat*rad,b0=ref.lat*rad,l=(lon-ref.lon)*rad
 const N=t=>a/sqrt(1-e2*sin(t)**2),x=t=>(N(t)+h)*cos(t),z=t=>(N(t)*(1-e2)+h)*sin(t)
 const east=x(b)*sin(l),south=sin(b0)*(x(b)*cos(l)-x(b0))-cos(b0)*(z(b)-z(b0))
 const yaw=ref.yaw*rad,ex=east+(id===3?0:4.13),sz=south-(id===3?0:13.752)
 const px=ex*cos(yaw)-sz*sin(yaw),pz=ex*sin(yaw)+sz*cos(yaw)
 return {id,lat,lon,msl,name,label,tiles,east,south,x:px,z:pz,ground:msl-ref.base,
  n:px*sin(15*rad)-pz*cos(15*rad),e:px*cos(15*rad)+pz*sin(15*rad)}
}
export const routes=[]
import {scenarioPlan,project,scan} from './planner.js'

export function createFdmBridge(){
 const worker=new Worker(new URL('./physics.worker.js',import.meta.url),{type:'module'})
 let snapshot,revision=0
 worker.onmessage=({data})=>{
  if(data.revision===revision)snapshot=data.snapshot
 }
 return {
  setInputs(values){worker.postMessage({values})},
  scenario(scenario){worker.postMessage({scenario})},
  reset(values,warmup=0){
   snapshot=null
   worker.postMessage({values,revision:++revision,warmup})
  },
  destroy(){worker.terminate()},
  readConsistentState(out){
   if(!snapshot)return false
   out.set(snapshot)
   return true
  }
 }
}

export const tileSets={
 "14204": "fe/641541-cf5c-42a9-bcb8-532d159db8c9/14204_kamakura-shi_city_2024_citygml_1_op_bldg_3dtiles_lod2",
 "14205": "22/a4cda2-f741-43fb-8d75-a51b941b7577/14205_fujisawa-shi_city_2025_citygml_1_op_bldg_3dtiles_lod2",

 "13102": "09/83a3f6-6605-477c-84dc-a973008b5a27/13102_chuo-ku_pref_2025_citygml_1_op_bldg_3dtiles_13102_chuo-ku_lod2",
 "13101": "28/07d0a1-b6be-46ef-bd87-4f0683b5ef6e/13101_chiyoda-ku_pref_2025_citygml_1_op_bldg_3dtiles_13101_chiyoda-ku_lod2",
 "13108": "80/e01efb-831d-4752-a10e-63b407ee2201/13108_koto-ku_pref_2025_citygml_1_op_bldg_3dtiles_13108_koto-ku_lod2",
 "13123": "ab/8f247e-adad-49c8-8ead-038bf23c8f00/13123_edogawa-ku_pref_2025_citygml_1_op_bldg_3dtiles_13123_edogawa-ku_lod2",
 "13103": "b5/b5f79e-0c6c-4fc7-adde-6522014243a2/13103_minato-ku_pref_2025_citygml_1_op_bldg_3dtiles_13103_minato-ku_lod2",
 "13109": "e3/6b15f6-43f5-442f-abb8-dea27f5b16c3/13109_shinagawa-ku_pref_2025_citygml_1_op_bldg_3dtiles_13109_shinagawa-ku_lod2"
}
export function makeScenario(doc,id){
 const a=doc.startPad,base=a.ground_m
 const ref={...a,base,icao:doc.icao,yaw:15,japan:true,geoid:36.793471001871374,scenario:doc}
 const localPoint=p=>{
  const loc=route(3,p.lat,p.lon,base,p.name,p.name,null,ref)
  return [loc.east,loc.south]
 }
 const point=p=>{
  const [east,south]=localPoint(p),c=Math.cos(Math.PI/12),s=Math.sin(Math.PI/12)
  return {...p,east,south,label:p.name,x:east*c-south*s,z:east*s+south*c,
          n:-south,e:east,ground:p.ground_m-base,msl:p.ground_m,helipad:true}
 }
 const start=point(a),end=point(doc.endPad)
 // v135 treats each waypoint as a mandatory position capture. Short
 // terrain samples inside a turn can trap the aircraft in a continuous orbit.
 // Keep all named stops and the ridge high point for both directions.
 const guide=doc.icao==='SHONAN'?{...doc,waypoints:[2,7,9,11,13,16,18,19,21].map(i=>doc.waypoints[i])}:doc
 const path=scenarioPlan(guide,localPoint),back=scenarioPlan(guide,localPoint,true)
 const dest={...end,id,base,path,back,alt:path.alt,home:path.from,end:path.to,heading:a.hdg_deg*Math.PI/180,
             tour:true,roundTrip:doc.roundTrip&&Math.hypot(end.e,end.n)>1}
 const gridOrigin=route(0,a.lat,a.lon,base,'','',null)
 const angle=(a.lon-gridRef.lon)*Math.PI/180*Math.sin(gridRef.lat*Math.PI/180)
 dest.grid=[gridOrigin.east,gridOrigin.south,Math.cos(angle),Math.sin(angle)]
 for(const p of [path,back]){
  const samples=p.lines.map(([a,b])=>scan(project(dest,a),project(dest,b)))
  for(const [x,z,r] of p.rings){
   const center=project(dest,[x,z])
   samples.push(scan(center,center,r))
  }
  p.peak=Math.max(...samples.map(s=>s.peak))
  p.unknown=samples.reduce((n,s)=>n+s.unknown,0)
  p.count=samples.reduce((n,s)=>n+s.count,0)
 }
 return {...ref,start,dest}
}
export function loadTour(fdm,d){
 fdm.scenario(d.n,d.e,d.ground,d.heading,+d.roundTrip)
 for(const path of d.roundTrip?[d.path,d.back]:[d.path])
  for(const w of path.legs)
   fdm.landmark(+(path===d.back),-w.p[1],w.p[0],w.alt_m-d.base,-w.entry[1],w.entry[0],Math.abs(w.r),w.sweep)
}
