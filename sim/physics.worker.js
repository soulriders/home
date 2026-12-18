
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
let fdm,u,s,values,revision,reset=false,warmup,acc=0,last=0
function publish(){
 postMessage({snapshot:s.slice(),revision})
}

function tick(){
 const now=performance.now(),elapsed=Math.min(.1,(now-last)/1000)
 last=now
 if(!revision)return
 u.set(values.subarray(0,12))
 u[15]=values[13]
 u.set(values.subarray(14,22),32)

 if(values[22]>=4&&!routes[values[22]])return
 if(reset||routeId!==values[22]){
  routeId=values[22];planned=''
  landingHere=false;fdm.reset()
  const d=routes[routeId]
  if(d?.tour){
   loadTour(fdm,d)
   u=new Float64Array(fdm.memory.buffer,fdm.input(),40)
   s=new Float64Array(fdm.memory.buffer,fdm.output(),81)
  }else if(d)fdm.destination(d.n,d.e,d.ground)
  reset=false;acc=0
  updateMission()
  for(let i=0;i<warmup*240;i++)fdm.step()
  last=performance.now()
  publish()
  return
 }
 updateMission()
 if(routeId&&!u[15]&&u[7]===4&&(u[32]>>12&3)===2){
  const d=routes[routeId],r=Math.hypot(s[0]-d.e,s[2]+d.n)
  const t=Math.min(1,Math.max(0,(2500-r)/1500))
  u[37]-=d.ground*(d.id===3?+(r<=5.5):t*t*(3-2*t))
 }
 if(values[10]||s[31]===9&&!(s[56]&64)&&!u[15])return
 acc+=elapsed*Math.min(128,values[9])

 if(acc<FIXED_DT)return
 if(landingHere&&u[15]&&u[7]===4&&s[57]>=6&&s[57]<10){
  u[15]=0;fdm.step();acc-=FIXED_DT;u[15]=values[13]
 }
 landingHere=u[7]===4&&!u[15]&&(u[32]>>12&3)===3
 while(acc>=FIXED_DT){fdm.step();acc-=FIXED_DT}
 publish()
}
self.onmessage=({data:d})=>{
 if(d.scenario)routes[d.scenario.id]=d.scenario
 if(d.values)values=d.values
 if(d.revision){
  revision=d.revision
  warmup=d.warmup
  reset=true
 }
}
async function start(){

 const wasm=await WebAssembly.instantiateStreaming(fetch(new URL('./flight_deck.wasm',import.meta.url)),{math:Math})
 fdm=wasm.instance.exports
 u=new Float64Array(fdm.memory.buffer,fdm.input(),40)
 s=new Float64Array(fdm.memory.buffer,fdm.output(),81)
 last=performance.now();setInterval(tick,1000/60)
}
start()
