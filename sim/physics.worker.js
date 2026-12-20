
import {routes,loadTour} from './fdm-bridge.js'
import {plan} from './planner.js'
let planned=''
function updateMission(){
 const d=routes[routeId]
 if(!d||d.tour)return
 const go=u[7]===4&&(u[32]>>12&3)===2
 const key=u[15]?'rtl':go?'goto'+u[38]+','+u[39]:u[7]===0?'auto':'clear'
 if(key===planned)return
 planned=key
 const start=[s[0],s[2]]
 const path=u[15]?plan(d,start,d.home):go?plan(d,start,[u[39],-u[38]],u[6]?350:160):u[7]===0?d.path:null
 fdm.waypoint(path?-path.via[1]:NaN,path?path.via[0]:NaN)
}
const FIXED_DT=1/240
let landingHere=false,routeId=-1
let fdm,u,s,values,revision,reset=false,acc=0,last=0
const DWELL=30*240,LOOP=1<<17,DEPART=1<<18,HOLD=1<<19
let cycles=0,waitTicks=0,lastWait=null,reference=null
function publish(){
 const snapshot=s.slice()
 if(reference){
  snapshot[0]+=reference.e
  snapshot[2]-=reference.n
  snapshot[1]+=reference.ground
  snapshot[19]+=reference.time
  snapshot[28]+=reference.energy
  snapshot[56]|=128
 }
 postMessage({snapshot,revision,waitTicks,cycles,lastWait})
}

// The Midtown roof is above the second launch point. For the return leg
// express the waypoints in the landing site's east/south and height frame.
function returnLeg(d){
 const local=([x,z])=>[x-d.e,z+d.n]
 const legs=d.back.legs.map(w=>({...w,p:local(w.p),entry:local(w.entry)}))
 return {...d,n:-d.n,e:-d.e,ground:-d.ground,base:d.base+d.ground,
  heading:d.hdg_deg*Math.PI/180,roundTrip:false,path:{legs}}
}
function inputs(){
 u.set(values.subarray(0,12))
 u[15]=values[13]
 u.set(values.subarray(14,22),32)
 if(reference){
  if(u[37])u[37]-=reference.ground
  u[38]-=reference.n
  u[39]-=reference.e
 }
}
// Shonan only. Command the FDM through its AP, GOTO and LAND inputs.
let climbing=true,returning=false,braking=false,landing=false
function shonanInputs(route){
 const back=!!(s[56]&128)
 if(back!==returning){
  returning=back
  climbing=true
  braking=landing=false
 }
 const heavy=!!u[6]
 const range=Math.hypot(s[0],s[2])
 const fromPad=back?Math.hypot(s[0]-route.e,s[2]+route.n):range
 // State height is relative to the crossing. Initial VTOL altitude commands
 // are pad-relative until the FDM switches to forward transition (stage 2).
 const lift=back?30:(heavy?48:45)
 if(s[1]>=lift+(back?route.ground:0)||fromPad>35)climbing=false
 if(values[7]!==0||values[13]||values[14]&64){
  braking=landing=false
  return
 }
 if(climbing||fromPad<(heavy?360:155)){
  u[7]=4
  u[33]=climbing?0:(heavy?106:64)
  u[34]=0
  u[35]=(back?route.back:route.path).departureHeading
  // Climb over the ridge while gaining airspeed, then rejoin the tour.
  if(climbing)u[37]=lift+5
  else if(s[57]<2)u[37]=lift+2
  else u[37]=back?route.ground+32+Math.min(45,fromPad*.16):123
  return
 }
 if(!back||range>=1260)return

 // Ease down over the ridge. A headwind shortens the ground braking run.
 u[7]=4
 u[34]=0
 u[35]=(360+Math.atan2(-s[0],s[2])*180/Math.PI)%360
 const groundSpeed=Math.hypot(s[3],s[5])
 const headwind=Math.min(1,Math.max(0,(s[16]-groundSpeed)/2))
 if(range<(heavy?638-136*headwind:350-120*headwind))braking=true
 if(!braking){
  u[33]=heavy?124:74
  u[37]=67+range*.017
  return
 }
 // Descend along the last stretch, allowing for altitude tracking lag.
 // Capture LAND only after reaching the pad at low speed and low altitude.
 if(range<.2&&groundSpeed<.55&&s[1]<=20)landing=true
 u[32]=(u[32]&~12288)|((landing?3:2)<<12)
 u[33]=0
 u[37]=Math.min(78,15.6+18*Math.min(1,range/2)+Math.max(0,range-8)*.95)
 const gain=range<4?Math.min(1,(4-range)/2):0
 u[38]=gain*s[2]
 u[39]=-gain*s[0]
 if(landing)u[35]=route.heading*180/Math.PI
}
function stepFlight(){
 const route=routes[routeId]
 if(route?.path?.departureHeading!=null){
  inputs()
  shonanInputs(route)
 }
 fdm.step()
}

function startRoute(back=false){
 climbing=true;returning=false;braking=landing=false
 routeId=values[22];planned='';landingHere=false;waitTicks=0
 const d=routes[routeId]
 reference=back?{e:d.e,n:d.n,ground:d.ground,time:s[19],energy:s[28]}:null
 inputs()
 fdm.reset()
 if(d?.tour){
  loadTour(fdm,back?returnLeg(d):d)
  u=new Float64Array(fdm.memory.buffer,fdm.input(),40)
  s=new Float64Array(fdm.memory.buffer,fdm.output(),81)
 }else if(d)fdm.destination(d.n,d.e,d.ground)
 updateMission()
}

function tick(){
 const now=performance.now(),elapsed=Math.min(.1,(now-last)/1000)
 last=now
 if(!revision)return
 if(values[22]>=4&&!routes[values[22]])return
 if(reset||routeId!==values[22]){
  cycles=0;lastWait=null;startRoute()
  reset=false;acc=0
  last=performance.now()
  publish()
  return
 }
 inputs()
 updateMission()
 if(routeId&&!u[15]&&u[7]===4&&(u[32]>>12&3)===2){
  const d=routes[routeId],r=Math.hypot(s[0]-d.e,s[2]+d.n)
  const t=Math.min(1,Math.max(0,(2500-r)/1500))
  u[37]-=d.ground*(d.id===3?+(r<=5.5):t*t*(3-2*t))
 }
 const repeat=!!(values[14]&LOOP)&&u[7]===0&&!u[15]&&!(u[32]&64)
 const depart=!!(values[14]&DEPART)
 if(values[10])return
 acc+=elapsed*Math.min(128,values[9])

 if(acc<FIXED_DT)return
 if(landingHere&&u[15]&&u[7]===4&&s[57]>=6&&s[57]<10){
  u[15]=0;fdm.step();acc-=FIXED_DT;u[15]=values[13]
 }
 landingHere=u[7]===4&&!u[15]&&(u[32]>>12&3)===3
 while(acc>=FIXED_DT){
  acc-=FIXED_DT
  if(s[31]===9&&!u[15]){
   const mid=!!(s[56]&64)
   if((values[14]&HOLD)||(!repeat&&!(mid&&depart))){acc=0;break}
   if(!mid){
    // The FDM stops its clock at the terminal. Count fixed simulation ticks.
    s[19]+=FIXED_DT
    if(++waitTicks===DWELL){
     lastWait={stop:'final',ticks:waitTicks}
     cycles++;startRoute()
    }
    continue
   }
   if(waitTicks===DWELL||depart){
    lastWait={stop:'intermediate',ticks:waitTicks}
    if(routes[routeId].ground<0){
     startRoute(true)
     fdm.step()
     continue
    }
   }
   fdm.step()
   waitTicks=s[31]===9&&(s[56]&64)?waitTicks+1:0
  }else{
   stepFlight()
   waitTicks=0
  }
 }
 publish()
}
self.onmessage=({data:d})=>{
 if(d.scenario)routes[d.scenario.id]=d.scenario
 if(d.values)values=d.values
 if(d.revision){
  revision=d.revision
  reset=true
 }
}
async function start(){

 const wasm=await WebAssembly.instantiateStreaming(fetch(new URL('./flight_fdm.wasm',import.meta.url)),{math:Math})
 fdm=wasm.instance.exports
 u=new Float64Array(fdm.memory.buffer,fdm.input(),40)
 s=new Float64Array(fdm.memory.buffer,fdm.output(),81)
 last=performance.now();setInterval(tick,1000/60)
}

// Run only in a separate overview worker. No clocks, controls or memory
// are shared with the vehicle. Use its actual fixed-step guidance, including
// the return leg, instead of joining pad elevations to landmark centres.
async function preview({data:{route,controls}}){
 const wasm=await WebAssembly.instantiateStreaming(fetch(new URL('./flight_fdm.wasm',import.meta.url)),{math:Math})
 fdm=wasm.instance.exports
 u=new Float64Array(fdm.memory.buffer,fdm.input(),40)
 s=new Float64Array(fdm.memory.buffer,fdm.output(),81)
 routes[route.id]=route
 values=controls
 inputs();startRoute()
 const lines=[[],[]]
 for(let tick=0;tick<240*3600;tick++){
  const stopped=s[31]===9&&!!(s[56]&64)
  if(!stopped&&route.path.departureHeading!=null){inputs();shonanInputs(route)}
  fdm.step()
  if(s[31]===11)break
  if(s[31]===9&&!(s[56]&64)){
   postMessage(lines)
   return
  }
  if(tick%12||s[31]===9)continue
  const back=!!(s[56]&128),line=lines[+back]
  const [x,y,z]=s
  // Vertical lift and touchdown are marked by the pad itself.
  const home=Math.hypot(x,z),away=Math.hypot(x-route.e,z+route.n)
  // The crossing has a sloping street and a wall adjacent to the launch point.
  const homeDeck=route.path.departureHeading!=null?34:29.5
  if((home<5&&y<homeDeck)||(away<5&&y-route.ground<29.5))continue
  line.push(x,y,z)
 }
 postMessage([[],[]])
}
if(self.name==='course-preview')self.onmessage=preview
else start()
