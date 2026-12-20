import {createMapLayer} from './cesium-layer.js'
import {translateUI,localizeRoute} from './strings.js'
import {createDeck} from './cockpit747.js'
import * as T from './vendor/three.module.min.js'
import {Sky} from './vendor/scene.js'
import {airport,scenes,pads,tower,rad,registered} from './airport.js'
import {aircraft,SCALE} from './flight.js'

import {plan,chart,flightLabel} from './planner.js'
import {createFdmBridge,makeScenario} from './fdm-bridge.js'
const bridge=createFdmBridge(),u=new Float64Array(23),state=new Float64Array(81)
const axisY=new T.Vector3(0,1,0),origin=new T.Vector3(),rotation=new T.Euler()
const toWorld=p=>p.applyAxisAngle(axisY,15*rad)
const visual=new T.Vector3(),local=p=>toWorld(p).sub(visual)
const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)]

const canvas=$('#world'),view=$('#view'),hud=$('#ladder'),ctx=hud.getContext('2d')
const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,logarithmicDepthBuffer:true})
const scene=new T.Scene(),camera=new T.PerspectiveCamera(48,1,.03,260000)
renderer.outputColorSpace=T.SRGBColorSpace
renderer.toneMapping=T.ACESFilmicToneMapping
renderer.toneMappingExposure=.82
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFSoftShadowMap
const sky=new Sky(),sun=new T.DirectionalLight(0xfff1d9,2.13)
const dir=new T.Vector3(-.61,.86,.42).normalize()
sky.scale.setScalar(140000)
const uniforms=sky.material.uniforms
uniforms.sunPosition.value.copy(dir)
uniforms.turbidity.value=2.8
sky.material.fragmentShader=sky.material.fragmentShader.replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb *= vec3(.34,.56,.8);\n#include <tonemapping_fragment>')
uniforms.rayleigh.value=1.65
uniforms.mieCoefficient.value=.004
uniforms.mieDirectionalG.value=.82
function daylight(){
 const dome=new T.Scene(),pmrem=new T.PMREMGenerator(renderer)
 const reflector=new T.Mesh(new T.SphereGeometry(12,48,24),new T.ShaderMaterial({
  side:T.BackSide,uniforms:{lightDir:{value:dir}},
  vertexShader:`varying vec3 ray;
   void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec3 ray;
   uniform vec3 lightDir;
   void main(){
    vec3 d=normalize(ray);
    float h=d.y,mu=max(0.,dot(d,lightDir));
    vec3 air=mix(vec3(1.32,1.59,1.87),vec3(.16,.38,.84),pow(max(h,0.),.50));
    vec3 land=mix(vec3(.24,.23,.21),vec3(.52,.56,.60),pow(1.+min(h,0.),5.));
    vec3 L=mix(land,air,smoothstep(-.055,.01,h));
    L+=vec3(1.15,1.18,1.20)*exp(-abs(h-.045)*29.);
    L+=vec3(1.,.925,.79)*(.62*pow(mu,12.)+4.*pow(mu,240.)+36.*smoothstep(.99945,.99986,mu));
    gl_FragColor=vec4(L,1.);
   }`
 }))
 dome.add(reflector)
 scene.environment=pmrem.fromScene(dome,0,.1,30).texture
 pmrem.dispose();reflector.geometry.dispose();reflector.material.dispose()
}
daylight()
scene.environmentIntensity=.64
scene.fog=new T.FogExp2(0xc7d8e5,.000094)
const rim=new T.DirectionalLight(0xe1efff,.69)
rim.position.set(.45,.38,-1)
scene.add(sky,sun,sun.target,rim,new T.HemisphereLight(0xf2f7ff,0xd6c8ba,.67))
sun.castShadow=true
sun.shadow.mapSize.set(2048,2048)
sun.shadow.bias=-.000085
function illuminate(cam){
 sky.position.copy(cam.position)
 const alt=Math.max(0,origin.y+cam.position.y)
 uniforms.rayleigh.value=1.65/(1+alt/7000)
 if(scene.fog)scene.fog.density=.000094/(1+alt/700)
 const span=cam===camera&&cam.fov===47&&cam.position.length()>350?600:1.4*scale()
 const c=sun.shadow.camera
 Object.assign(c,{left:-span,right:span,top:span,bottom:-span,near:.1,far:span*4+Math.max(0,s.y)*2})
 c.updateProjectionMatrix()
 sun.shadow.normalBias=span*.00068
 sun.target.position.set(0,0,0)
 sun.position.copy(dir).multiplyScalar(span*2)
}
const model=aircraft(scene)
const lang=document.documentElement.lang
const label=(ko,en,ja)=>lang==='en'?en:lang==='ja'?ja:ko
const picker=$('#scene')
await Promise.all([4,3].map(async n=>{
 const id='scenary-'+n
 const doc=await (await fetch(new URL('./scenarios/'+id+'.json',import.meta.url))).json()
 localizeRoute(doc)
 scenes[id]=makeScenario(doc,n+2)
 bridge.scenario(scenes[id].dest)
}))
let siteId='scenary-4',environment=loadSite()
const maps=createMapLayer({scene,renderer,sky,environment:()=>environment})
function loadSite(){
 const environment=airport(scene,renderer,siteId)
 const spec=environment.spec
 $('#icao').textContent=spec.icao
 $('#runway').textContent=spec.rwy||'V-PAD'
 $('#modes button').textContent=label(translateUI('자동비행'),'Auto','自動')

environment.worldGroup.traverse(o=>{
 if(!o.userData.runwayInk)return
 o.position.y=.0001
 const ink=o.material
 o.material=new T.MeshStandardMaterial({map:ink.map,transparent:true,opacity:ink.opacity,
  roughness:1,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-3})
 o.receiveShadow=true
 ink.dispose()
})
 return environment
}
picker.onchange=()=>{
 environment.dispose()
 siteId=picker.value
 environment=loadSite()
 maps.siteChanged()
 reset(0)
}

const keys=new Set(),ranges=all('.tilt input'),angles=all('.angles b'),readouts=all('strong'),out=all('output')
let s={mode:0,large:true,h:0,origin,state},cam=3,paused=false,rate=1,target=0,az=28,el=20,distance=1.28,drag
let width,height
const look={yaw:0,pitch:0,fov:73}
function forward(){Object.assign(look,{yaw:0,pitch:0,fov:73})}
const offset=()=>0
const rangeTo=d=>Math.hypot(s.x-d.x,s.z-d.z)
function nearbyPad(){
 const d=environment.spec.dest
 const start=environment.spec.start
 if(start&&rangeTo(start)<rangeTo(d))return start
 return d&&rangeTo(d)<3000?d:null
}
const compass=h=>Math.round((h+offset()+720)%360)%360
function resize(){
 width=view.clientWidth;height=view.clientHeight
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.6))
 renderer.setSize(width,height,false)
 camera.aspect=width/height
 hud.width=width*2;hud.height=height*2
}
new ResizeObserver(resize).observe(view)
resize()
function active(id,n){
 all('#'+id+' button').forEach((b,i)=>b.setAttribute('aria-pressed',i===n))
}
function group(id,run){
 all('#'+id+' button').forEach((b,i)=>b.onclick=()=>{active(id,i);run(i)})
}
function pause(value){
 paused=value
 const btn=$('#pause')
 btn.title=value?translateUI('재생'):translateUI('일시정지')
 btn.setAttribute('aria-label',btn.title)
 btn.querySelector('path').setAttribute('d',value?'M6 4v16l13-8Z':'M8 4v16M16 4v16')
}
const fold=$('#fold')
fold.onclick=()=>{
 const closed=$('#data').classList.toggle('closed')
 fold.setAttribute('aria-expanded',!closed)
 fold.textContent=closed?label('패널 열기','Panel +','パネル開'):label(translateUI('패널 접기'),'Panel −','パネル閉');placeMotors()
}
const apToggle=$('#apToggle'),keyToggle=$('#keyToggle'),telemetry=$('#telemetry'),clean=$('#clean')
const touchLayout=matchMedia('(max-width:740px)')
let showKeys=false,keyPreference=null
function updateKeys(){
 showKeys=keyPreference??(touchLayout.matches&&s.mode===3)
 $('#keys').hidden=!showKeys
 keyToggle.setAttribute('aria-pressed',showKeys)
}
touchLayout.onchange=()=>{keyPreference=null;updateKeys();placeMotors()}
keyToggle.onclick=()=>{keyPreference=!showKeys;updateKeys()}
function updateHud(){
 hud.hidden=view.classList.contains('quiet')||view.classList.contains('noTelemetry')||cam!==1&&cam!==4
}
telemetry.onclick=()=>{
 const off=view.classList.toggle('noTelemetry')
 telemetry.setAttribute('aria-expanded',!off)
 telemetry.textContent=off?label('계기판 열기','Show data','計器表示'):label('계기판 접기','Hide data','計器を隠す')
 updateHud()
}
clean.onclick=()=>{
 const off=view.classList.toggle('quiet')
 clean.setAttribute('aria-pressed',off);resize()
 clean.textContent=off?label('화면 복구','Restore','復元'):label('화면 정리','Clean view','画面整理')
 updateHud()
}
let manualNotice=0,diversion=null
const autoActive=()=>s.mode!==3||!!u[13]||navMode()===3
const cityControl=()=>!!environment.spec.dest&&(s.mode===0||!!u[13])
const mission=()=>!!u[13]||s.mode<3||navMode()!==0
const autoButton=$('#modes button'),autoLabel=autoButton.textContent
const canResumeRoute=()=>(s.mode===3||s.mode===4)&&inFlight()
function controlLaw(){
 const auto=autoActive()
 apToggle.setAttribute('aria-pressed',auto)
 const resume=canResumeRoute()
 if(resume!==autoButton.hasAttribute('aria-keyshortcuts')){
  const [target,other]=resume?[autoButton,apToggle]:[apToggle,autoButton]
  other.removeAttribute('aria-keyshortcuts')
  target.setAttribute('aria-keyshortcuts','Z')
  autoButton.textContent=autoLabel+(resume?' (Z)':'')
  const disc=$('[data-key="disc"]')
  if(disc){
   disc.textContent=resume?'AP OFF':'AP OFF (Z)'
   disc.title=translateUI('자동조종 해제 (Z)').replace(' (Z)',resume?'':' (Z)')
  }
 }
 apToggle.textContent=resume?(auto?'AP ON':'AP OFF'):lang!=='ko'?(auto?(mission()?translateUI('항로 자동 중 · 해제(Z)'):'AP ON · Z'):'AP OFF · Z'):!auto?'AP OFF · 켜기':mission()?translateUI('항로 자동 중 · 해제(Z)'):'AP ON · 끄기(Z)'
 $('#controlLaw').textContent=lang!=='ko'?(!auto?'MANUAL · AP OFF':mission()?'AUTO · LNAV/VNAV':'AP · SPD/ALT/VS/HDG'):!auto?'수동 조종  /  MANUAL · AP OFF':mission()?'항로 임무  /  AUTO · LNAV/VNAV':'오토파일럿  /  AP · SPD/ALT/VS/HDG'
}
const routePlan=()=>u[13]||navMode()===2?diversion:cityControl()?(s.returning?environment.spec.dest.back:environment.spec.dest.path):null
const homeXY=()=>[0,0]
apToggle.onclick=()=>{
 
 const off=autoActive()
 u[18]=0;glide.setAttribute('aria-pressed',false)
 selectMode(off?3:4)
 manualNotice=off?performance.now()+3400:0
}
const STANDBY=64,takeoff=$('#takeoff'),rtl=$('#rtl')
function setRtl(on){
 if(on)cancelLoop()
 u[13]=+on
 rtl.setAttribute('aria-pressed',on)
 const auto=s.mode!==3||on
 updateKeys()
 all('#link button').forEach(b=>b.disabled=auto)
 apToggle.disabled=false
 controlLaw()
 apToggle.title=auto?translateUI('오토파일럿 해제 (Z)'):translateUI('현재 고도·방위로 오토파일럿 시작 (Z)')
 if(canResumeRoute())apToggle.title=apToggle.title.replace(' (Z)','')
 $('#manualHelp').hidden=auto
 if(on&&environment.spec.dest){
  const d=environment.spec.dest
  diversion=plan(d,[state[0],state[2]],d.home)
  u[19]=Math.max(diversion.alt,s.mode===0?u[19]:0)
 }
 showTargets()
 ranges.forEach(r=>{
  r.disabled=auto;r.setAttribute('aria-disabled',auto)
  r.tabIndex=auto?-1:0
 })
}
rtl.onclick=()=>{
 if(s.done&&s.y<.05)return
 if(!u[13])setNav(0)
 if(u[13]&&s.mode===3){
  u[4]=s.g1;u[5]=s.g2
  if(!target&&s.g1!==s.g2){active('link',target=1);u[8]=0}
 }
 setRtl(!u[13])
 resetting=s.done
 pause(false)
 u[10]=0;bridge.setInputs(u)
}
const ap=$('#ap'),glide=$('#glide')
const clampAlt=h=>Math.max(12,Math.min(s.large||environment.spec.dest?600:300,Math.round(h)))
const currentAlt=()=>clampAlt(cityControl()||routePlan()?state[1]:s.y)
const captured=()=>u[19]>0&&Math.abs(u[19]-(cityControl()?state[1]:s.y))<=.8&&Math.abs(s.vz)<.25
function changeAlt(delta){
 const hold=delta===translateUI('현재')||!u[19]
 u[19]=hold?currentAlt():clampAlt(u[19]+delta)
 if(hold||(u[19]-s.y)*u[16]<=0)u[16]=0
}
function changeVs(delta){
 const fromHold=!u[16]&&captured()
 u[16]=delta==='0'?0:Math.max(-5,Math.min(5,u[16]+delta))
 if(!u[16]&&!u[19])u[19]=currentAlt()
 if(u[16]&&(fromHold||(u[19]-s.y)*u[16]<=0))u[19]=0
}
const altitudeMode=document.createElement('span')
altitudeMode.id='altMode'
const targets={}
for(const [label,title,steps,change] of [
 ['SPD',translateUI('목표 대기속도'),[-5,null,5],d=>u[15]=Math.max(0,Math.min(s.large?185:90,u[15]+d))],
 ['ALT',translateUI('목표 고도'),[-50,-10,null,10,50,translateUI('현재')],changeAlt],
 ['VS',translateUI('수직속도'),[-.5,null,.5,'0'],changeVs],
 ['HDG',translateUI('방위'),[-15,-5,null,5,15,translateUI('현재')],d=>u[17]=d===translateUI('현재')?bearing():(360+u[17]+d)%360]
]){
 const row=document.createElement('div'),value=document.createElement('b')
 row.dataset.target=label;row.title=title
 row.append(label);ap.append(row)
 value.id=label.toLowerCase()
 targets[label]=value
 for(const delta of steps){
  if(delta===null){row.append(value);continue}
  const b=document.createElement('button')
  b.textContent=typeof delta==='string'?delta:(delta>0?'+':'')+delta+(label==='HDG'?'°':'')
  b.setAttribute('aria-label',title+' '+b.textContent)
  b.onclick=()=>{change(delta);showTargets();bridge.setInputs(u)}
  row.append(b)
 }
 if(label==='SPD'){
  const slow=document.createElement('button')
  slow.id='slow';slow.textContent='MIN';slow.title=translateUI('플랩 단계별 최저 순항 속도')
  slow.onclick=()=>{u[15]=wingMin();showTargets();bridge.setInputs(u)}
  row.append(slow,altitudeMode)
 }
}
const wingMin=()=>(s.large?[105,88,74,58]:[55,46,38,28])[u[14]>>8&3]
const navMode=()=>u[14]>>12&3
function setNav(n){
 u[14]=(u[14]&~12288)|(n<<12)
 active('nav',[0,1,-1,2][n])
}
function choices(id,label,items,fn){
 const row=document.createElement('div')
 row.id=id;row.className='choices';row.append(label);ap.append(row)
 for(const item of items){
  const b=document.createElement('button')
  b.textContent=item;row.append(b)
 }
 group(id,fn);active(id,0)
}
choices('bank',translateUI('선회각'),['15°','25°','30°'],i=>{
 u[14]=(u[14]&~3072)|([1,0,2][i]<<10);bridge.setInputs(u)
})
active('bank',1)
choices('nav','AP',[translateUI('직진'),translateUI('선회대기'),translateUI('현위치착륙')],i=>{
 if(u[13])setRtl(false)
 if(!i&&navMode())u[17]=bearing()
 setNav([0,1,3][i]);showTargets();bridge.setInputs(u)
})
active('flaps',0)
group('flaps',i=>{
 const min=wingMin()
 u[14]=(u[14]&~768)|(i<<8)
 if(u[15]===min)u[15]=wingMin()
 showTargets();bridge.setInputs(u)
})
function showTargets(){
 const route=cityControl()||!!routePlan(),d=environment.spec.dest
 ap.classList.toggle('route',route)
 const holding=!(u[14]&STANDBY)&&!u[13]&&!u[18]&&captured()
 altitudeMode.textContent=u[13]?'RTL':u[18]?'GLIDE':!u[19]?'VS':holding?'ALT HOLD':'ALT SEL'
 targets.SPD.textContent=u[15]+' km/h'
 targets.ALT.textContent=u[19]?Math.round(u[19]+(cityControl()?d.base:0))+' m':translateUI('현재 ')+Math.round(s.y)+'m'
 targets.VS.textContent=(u[16]>0?'+':'')+u[16].toFixed(1)+' m/s'
 targets.HDG.textContent=String(compass(u[17])).padStart(3,'0')+'°'
}
glide.onclick=()=>{
 u[18]=+!u[18];glide.setAttribute('aria-pressed',!!u[18]);bridge.setInputs(u)
}
const loop=$('#loop'),LOOP=1<<17,DEPART=1<<18,HOLD=1<<19
let loopOn=true,loopArmed=false
function armLoop(){
 if(loopOn&&loopArmed&&s.mode===0&&!u[13])u[14]|=LOOP
 else u[14]&=~LOOP
}
function cancelLoop(){
 loopArmed=false
 armLoop()
 if(s.dwell||s.done)u[14]|=HOLD
 bridge.setInputs(u)
 $('#phase').removeAttribute('data-wait')
}
loop.onclick=()=>{
 loopOn=!loopOn
 loop.classList.toggle('on',loopOn)
 loop.setAttribute('aria-pressed',String(loopOn))
 if(!loopOn&&(s.dwell||s.done))cancelLoop()
 else {armLoop();bridge.setInputs(u)}
 display()
}
function launch(){
 loopArmed=s.mode===0
 u[14]&=~HOLD
 armLoop()
 u[14]&=~STANDBY
 if(u[13])setRtl(false)
 takeoff.disabled=true
 pause(false);u[10]=0
 bridge.setInputs(u)
}
takeoff.onclick=()=>{
 if(s.dwell){
  s.mode=u[7]=0;setNav(0);active('modes',0)
  u[14]|=DEPART
  launch();return
 }
 if(!(u[14]&STANDBY))reset()
 if(s.mode===3){
  u[4]=u[5]=90
  u[0]=s.large?.58:.5
 }
 launch()
}
const flown=[]
let launchMode=0
function reset(mode=s.mode,start=false){
 clearGraphs()
 loopArmed=start&&mode===0
 u[14]&=~(LOOP|HOLD|DEPART)
 s.dwell=false;s.waitTicks=0
 $('#phase').removeAttribute('data-wait')
 flown.length=0
 deck.reset();u[14]=(u[14]&~49155)|2;active('cruise',2)
 launchMode=mode
 u[22]=environment.spec.dest?.id||0
 setNav(0);if(start)u[14]&=~STANDBY;else u[14]|=STANDBY
 takeoff.disabled=false
 if(mode!==s.mode||u[6]!==+s.large||mode!==4)u.set([s.large?(mode===0&&environment.spec.dest?140:138):75,0,345],15)
 manualNotice=0;diversion=null
 u[19]=mode===0&&environment.spec.dest?environment.spec.dest.alt:s.large?100:45;u[16]=0
 u[18]=0;glide.disabled=false;glide.setAttribute('aria-pressed',false)
 ap.inert=false
 showTargets()
 resetting=true;s.mode=mode;armLoop();s.done=false;keys.clear();pause(false)
 u.set([0,0,0,0,90,90,+s.large,mode,1,rate,0,0,0])
 setRtl(false)
 bridge.reset(u)
 $('#land').disabled=rtl.disabled=false
 $('#data').scrollTop=0
 switches.forEach(b=>b.disabled=false)
 active('modes',mode);active('models',+s.large)
 target=0;active('link',0)
 if(cam===3)selectCam(3)
}
function selectCam(i){
 drag=null;cam=i;view.classList.toggle('cockpit',i===5);active('cams',[0,5,1,2,3,4].indexOf(i))
 resize();if(cam===5)forward()
 if(i===3){az=28-s.h;el=20;distance=1.28}
 updateHud()
}
group('cams',i=>selectCam([0,5,1,2,3,4][i]))
let requested
async function selectModel(i){
 cancelLoop()
 requested=i
 const notice=$('#notice')
 notice.textContent='LAMBDA …'
 try{
  const ready=await model.load(!!i)
  if(requested!==i)return
   model.show(ready);s.large=!!i;reset(0)
  notice.textContent=''
 }catch(e){
  if(requested===i){
   active('models',+s.large)
   notice.textContent='LAMBDA · '+e.message
   if($('#loading'))$('#loading').textContent=notice.textContent
  }
 }
}
active('cruise',2);u[14]=2 | 16
group('cruise',i=>{u[14]=(u[14]&~3)|i;bridge.setInputs(u)})
const switches=all('#switches button[aria-pressed]')
switches.forEach((b,i)=>b.onclick=()=>{
 u[14]^=i===4?128:4<<i
 b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true')
 bridge.setInputs(u)
})
group('models',selectModel)
function manualThrottle(){
 const weight=(s.large?500:7)*9.80665
 const max=weight*(s.large?1.8/8:.26)
 const four=s.g1<.5&&s.g2<.5&&(u[14]&3)===0
 let thrust=state[26]
 if(four){
  const rho=1.225*(1-.0065*Math.min(s.y+42.3,11000)/288.15)**4.25588
  const disk=Math.PI/4*(.3302*(s.large?5.2:1))**2
  const axial=s.v*Math.cos(state[17]*rad)*Math.cos(state[18]*rad)
  thrust+=4*.035*.5*rho*disk*axial*Math.abs(axial)
 }
 return Math.min(1,(thrust>0?thrust:weight)/((four?4:8)*max))
}
function inFlight(){
 return !(u[14]&STANDBY)&&!s.done&&!s.dwell&&state[31]!==8&&state[31]!==11
}
function selectMode(i,defer=false){
 if(i>=3)cancelLoop()
 if(i===3)u[14]&=~49152
 const airborne=inFlight()
 if(i===s.mode&&!(i===3&&u[13]||i===4&&(u[13]||navMode())))return
 if(s.done&&i===3){
  s.mode=u[7]=3;u[0]=0;u[4]=u[5]=90;setNav(0);setRtl(false)
  active('modes',3);bridge.setInputs(u);return
 }
 if(airborne&&i===0){
  // Keep the worker, flight state and current leg. Only guidance changes.
  manualNotice=0;diversion=null;keys.clear()
  u[18]=0;glide.setAttribute('aria-pressed',false)
  u[14]&=~49152
  if(environment.spec.dest)u[19]=environment.spec.dest.alt
  s.mode=u[7]=0;setNav(0);setRtl(false);active('modes',0)
  loopArmed=true;armLoop()
  if(!defer)bridge.setInputs(u)
  return
 }
 if(i<3||s.done||state[31]===11)return reset(i)
 if(!airborne){
  if(i===4){u[17]=bearing();u[19]=clampAlt(s.y)}
  s.mode=i;u[7]=i;setNav(0);setRtl(false);active('modes',i);keys.clear()
  bridge.setInputs(u);return
 }
 resetting=false
 keys.clear()
 setNav(0);s.mode=i;u[7]=i
 setRtl(false)
 ap.inert=false
 active('modes',i)
 if(i===4){
  const easKmh=state[16]*3.6,minimum=wingMin(),maxSpd=s.large?185:90
  const spd=s.g1>45&&easKmh<30?0:Math.round(Math.min(maxSpd,Math.max(minimum,easKmh)))
  u.set([spd,0,bearing()],15)
  u[19]=currentAlt()
  showTargets()
 }else{
  u.set([s.dwell?0:manualThrottle(),0,0,0,s.g1,s.g2])
  if(state[57]===5&&u[14]&768)u[5]=0
  u[8]=+(Math.abs(u[4]-u[5])<.01)
  target=u[8]?0:1
  active('link',target)
  ranges.forEach((r,j)=>r.value=u[4+j])
 }
 if(!defer)bridge.setInputs(u)
}
group('modes',selectMode)
function level(){
 if(s.done||u[14]&STANDBY||state[31]===11)return
 selectMode(4,true);keys.clear();setRtl(false);setNav(0)
 u[18]=0;glide.setAttribute('aria-pressed','false')
 const speed=s.v*3.6
 u[15]=speed>=wingMin()-.1?Math.max(wingMin(),Math.min(s.large?185:90,Math.round(speed))):0
 u[16]=0;u[17]=bearing();u[19]=currentAlt()
 showTargets();bridge.setInputs(u)
}
$('#lvl').onclick=level
$('#land').onclick=()=>{
 cancelLoop()
 if(s.done||s.dwell){display();return}
 selectMode(4,true);setRtl(false);setNav(3);showTargets();bridge.setInputs(u)
}
function selectTilt(i){
 target=i
 u[8]=+!i
 if(!i)u[5]=u[4]
 active('link',i)
}
group('link',selectTilt)
$('#speed').onclick=()=>{$('#speed').textContent=(rate=({1:2,2:4,4:8,8:32,32:128}[rate]||1))+'×'}
$('#reset').onclick=()=>reset(0)
$('#demo').onclick=()=>{
 rate=1;$('#speed').textContent='1×'
 reset(0,true)
}
$('#pause').onclick=()=>{
 if((s.done||s.dwell)&&!(u[14]&LOOP))return
 pause(!paused);u[10]=+paused;bridge.setInputs(u)
}
async function full(){
 if(document.fullscreenElement)await document.exitFullscreen()
 else if($('main').requestFullscreen)await $('main').requestFullscreen()
 else $('main').classList.toggle('expanded')
}
$('#full').onclick=full
ranges.forEach((r,i)=>r.oninput=()=>{
 if(s.mode!==3||u[13])return
 if(target===0)u[4]=u[5]=+r.value
 else {selectTilt(i+1);u[4+i]=+r.value}
})
const bindings={KeyW:translateUI('W 기수↓'),KeyS:translateUI('S 기수↑'),KeyA:translateUI('A 좌롤'),KeyD:translateUI('D 우롤'),KeyQ:translateUI('Q 좌회전'),KeyE:translateUI('E 우회전'),ArrowUp:translateUI('↑ 추력+'),ArrowDown:translateUI('↓ 추력−'),BracketLeft:translateUI('[ 틸트−'),BracketRight:translateUI('] 틸트+')}
for(const [code,name] of Object.entries(bindings)){
 const b=document.createElement('button');b.textContent=name
 $('#keys').append(b)
 b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);direct(code)}
 b.onlostpointercapture=b.onpointercancel=b.onpointerup=()=>keys.delete(code)
}
function direct(code){
 if(s.done||state[31]===11)return
 if(s.mode!==3)selectMode(3,true)
 if(u[13])setRtl(false)
 keys.add(code)
 controls(0)
}
function key(e,down){
 if($('#mapConfig').open||e.target.matches?.('input[type=password]'))return

 if(e.code==='KeyR'&&down&&!e.repeat)reset()
 const k=e.code.replace(/(Control|Shift)Right/,'$1Left')
 if(k==='KeyZ'&&down&&!e.repeat&&!e.ctrlKey&&!e.metaKey){
  if(canResumeRoute())selectMode(0)
  else if(cam===5)deck.command('disc')
  else apToggle.click()
 }
 if(k in bindings&&!e.metaKey&&!e.ctrlKey&&!e.altKey){
  e.preventDefault()
  if(down&&!e.repeat)direct(k)
  if(!down){keys.delete(k);controls(0)}
  return
 }
 if(k==='KeyC'&&down&&!e.repeat)selectCam(cam===5?0:5)
 if(k==='KeyT'&&down&&!e.repeat)takeoff.click()
 if(k==='KeyL'&&down&&!e.repeat)level()
 if(k==='KeyH'&&down&&!e.repeat)rtl.click()
 if(k==='KeyF'&&down&&!e.repeat)full()

 if(s.mode===3&&(k==='ControlLeft'||k==='ShiftLeft')){
  e.preventDefault();down?keys.add(k):keys.delete(k)
 }
}
window.onkeydown=e=>key(e,true)
window.onkeyup=e=>key(e,false)
window.onblur=()=>keys.clear()
canvas.onpointerdown=e=>{
 if(cam===3||cam===5){drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId)}
}
canvas.onpointermove=e=>{
 if(!drag)return
 if(cam===5){
  look.yaw=T.MathUtils.clamp(look.yaw+(e.clientX-drag[0])*.35,-115,115)
  look.pitch=T.MathUtils.clamp(look.pitch-(e.clientY-drag[1])*.3,-35,45)
 }else{az-=(e.clientX-drag[0])*.35;el=Math.max(-75,Math.min(87,el+(e.clientY-drag[1])*.3))}
 drag=[e.clientX,e.clientY]
}
canvas.onlostpointercapture=()=>drag=null
canvas.ondblclick=()=>{resize();if(cam===5)forward()}
canvas.onwheel=e=>{
 if(cam===5){e.preventDefault();look.fov=T.MathUtils.clamp(look.fov+e.deltaY*.04,38,75);return}
 if(cam!==3)return
 e.preventDefault();distance=Math.max(.38,Math.min(150,distance*Math.exp(e.deltaY*.001)))
}
let resetting=false

for(const name of ['M1FLO','M2FLI','M3FRI','M4FRO','M5RLO','M6RLI','M7RRI','M8RRO']){
 const cell=document.createElement('div')
 cell.innerHTML=name+'<canvas role="img"></canvas><progress max="1" aria-label="'+name+'"></progress><span></span>'
 cell.querySelector('canvas').setAttribute('aria-label',name+' · '+translateUI('최근 18초 RPM'))
 $('#motors').append(cell)
}
// One bounded history shared by the power and rotor traces, in simulation seconds.
const samples=[],powerCard=$('.power'),powerGraph=$('#powerGraph')
const charts=[powerGraph,...all('#motors canvas')]
const sizes=new WeakMap()
const graphResize=new ResizeObserver(entries=>{
 for(const {target,contentRect:{width,height}} of entries){
  if(!width||!height){sizes.delete(target);continue}
  const ratio=Math.max(2,window.devicePixelRatio||1)
  target.width=Math.round(width*ratio)
  target.height=Math.round(height*ratio)
  const ctx=target.getContext('2d')
  ctx.scale(target.width/width,target.height/height)
  sizes.set(target,{ctx,width,height})
 }
 paintGraphs()
})
charts.forEach(c=>graphResize.observe(c))
function clearGraphs(){
 samples.length=0
 for(const c of charts){
  const size=sizes.get(c)
  if(size)size.ctx.clearRect(0,0,size.width,size.height)
 }
 $('#powerPeak').textContent='0.00 kW'
}
function sampleGraphs(){
 const t=state[19],last=samples.at(-1)
 if(last&&t<last.t)clearGraphs()
 else if(last&&t-last.t<.08)return
 while(samples.length&&samples[0].t<t-25)samples.shift()
 samples.push({t,kw:state[27]/1000,rpm:state.slice(40,48)})
 paintGraphs()
}
function paintGraphs(){
 if(!samples.length)return
 const now=samples.at(-1).t
 let peak=samples[0],minKW=0,maxRPM=s.large?1000:4000
 for(const point of samples){
  if(point.kw>peak.kw)peak=point
  minKW=Math.min(minKW,point.kw)
  if(point.t>=now-18)for(const rpm of point.rpm)maxRPM=Math.max(maxRPM,rpm)
 }
 $('#powerPeak').textContent=peak.kw.toFixed(2)+' kW'
 const maxKW=Math.max(peak.kw,s.large?1:.01)
 drawGraph(powerGraph,now,25,-1,minKW,maxKW,peak)
 for(let i=0;i<8;i++)drawGraph(charts[i+1],now,18,i,0,maxRPM)
}
function drawGraph(canvas,now,windowSeconds,index,low,high,peak){
 const box=sizes.get(canvas)
 if(!box)return
 const {ctx:c,width:w,height:h}=box
 const color=getComputedStyle(canvas).color
 const x=t=>3+(w-6)*(1-(now-t)/windowSeconds)
 const y=v=>h-3-(h-6)*(v-low)/(high-low)
 c.clearRect(0,0,w,h)
 c.beginPath()
 for(let j=1;j<4;j++){c.moveTo(w*j/4,0);c.lineTo(w*j/4,h)}
 c.moveTo(0,h/2);c.lineTo(w,h/2)
 c.moveTo(0,y(0));c.lineTo(w,y(0))
 c.strokeStyle='rgba(163,202,229,.16)';c.lineWidth=.7;c.stroke()
 const path=new Path2D()
 let firstX,lastX,lastY
 for(const point of samples){
  if(now-point.t>windowSeconds)continue
  lastX=x(point.t);lastY=y(index<0?point.kw:point.rpm[index])
  if(firstX===undefined){firstX=lastX;path.moveTo(lastX,lastY)}
  else path.lineTo(lastX,lastY)
 }
 const area=new Path2D(path)
 area.lineTo(lastX,h);area.lineTo(firstX,h);area.closePath()
 const fill=c.createLinearGradient(0,0,0,h)
 fill.addColorStop(0,color);fill.addColorStop(1,'transparent')
 c.globalAlpha=.48;c.fillStyle=fill;c.fill(area);c.globalAlpha=1
 c.strokeStyle=color;c.lineWidth=peak?2:1.5;c.lineJoin='round';c.stroke(path)
 c.fillStyle=color;c.beginPath();c.arc(lastX,lastY,2,0,Math.PI*2);c.fill()
 if(peak&&peak.kw>0){
  c.fillStyle='#ffd18a';c.beginPath();c.arc(x(peak.t),y(peak.kw),2.7,0,Math.PI*2);c.fill()
 }
}

const compactPanel=matchMedia('(max-width: 740px), (max-height: 785px)')
function placeMotors(){
 const motors=$('#motors')
 if(touchLayout.matches&&$('#data').classList.contains('closed'))$('#data').append(powerCard)
 else $('#link').after(powerCard)
 if(compactPanel.matches&&(!touchLayout.matches||!$('#data').classList.contains('closed')))$('#instruments').append(motors)
 else $('#data').after(motors)
}
compactPanel.onchange=placeMotors;placeMotors()
const bars=all('progress'),aero=all('#aero b')
const deck=createDeck({view,look,camera,manualThrottle,
  projectTarget(trip){
   const y=trip.go?u[19]:trip.back?0:environment.spec.dest?.ground??0
   const p=new T.Vector3(trip.east,y,-trip.north).applyAxisAngle(axisY,-15*rad)
   return registered(p,siteId).sub(visual).project(camera)
  },reset,u,s,state,bridge,navMode,autoActive,routePlan,wingMin,compass,
  changeAlt,changeVs,currentAlt,clampAlt,captured,selectMode,selectTilt,setNav,setRtl,showTargets,controlLaw,launch,
  get spec(){return environment.spec},get home(){
   const [x,z]=homeXY(),p=toWorld(new T.Vector3(x,0,z));return [p.x,p.z]
  },
  route(mode){
   if(mode===0&&inFlight())return selectMode(0)
   if(s.mode===mode&&!u[13]&&!navMode())return
   setNav(0);s.mode=u[7]=mode;setRtl(false);active('modes',mode);keys.clear()
  },
  goto(x,z){
   selectMode(4,true);setRtl(false);u[20]=-z;u[21]=x;setNav(2)
   const d=environment.spec.dest
   if(d){diversion=plan(d,[state[0],state[2]],[x,z],s.large?350:160);u[19]=diversion.alt}
  }
})
selectCam(3)
if(touchLayout.matches)fold.click()
active('models',1)
await selectModel(1)
let firstFrame,loadingSince=performance.now()
window.addEventListener('pagehide',()=>{
 maps.destroy()
 bridge.destroy()
 environment.dispose()
 renderer.dispose()
 renderer.forceContextLoss()
},{once:true})
const scale=()=>s.large?SCALE:1,span=()=>1.52*scale()
const focus=new T.Vector3()
function aim(body){
 return focus.set(0,.163,-.105).multiplyScalar(scale()).applyQuaternion(body.quaternion)
}

const point=new T.Vector3(),detail=new T.PerspectiveCamera(38,1.8,.04,10000)
function inset(body){
 const p=aim(body)
 detail.position.set(.5,.44,-.87).normalize().applyAxisAngle(axisY,-s.h*rad)
 detail.position.multiplyScalar(1.14*span()).add(p);detail.lookAt(p)
 const w=306,h=170,y=height-88-h
 renderer.setScissorTest(true)
 renderer.setScissor(30,y,w,h);renderer.setViewport(30,y,w,h)
 illuminate(detail)
 renderer.render(scene,detail)
 renderer.setScissorTest(false);renderer.setViewport(0,0,width,height)
 ctx.strokeStyle='#e0faff';ctx.strokeRect(30,88,w,h)
 ctx.fillStyle='#071828eb';ctx.fillRect(30,88,112,21)
 ctx.fillStyle='#99f4ff';ctx.fillText(s.large?'LAMBDA V3-500':'LAMBDA V3',86,103)
}
const deg=v=>Math.round(v)+'°',bearing=()=>((Math.round(s.h))%360+360)%360
function frame(body){
 const p=aim(body),k=span(),aspect=width/height,pad=nearbyPad()
 camera.up.set(0,1,0)
 camera.aspect=width/height;camera.fov=47
 if(cam===5){
  model.eye(camera.position,s.large)
  camera.position.y+=s.large?.38:.7
  camera.quaternion.copy(body.quaternion)
  camera.rotateY(-look.yaw*rad)
  const drop=(pad?.tour||pad?.id===3)&&!s.returning&&s.mode===0&&state[57]>=6?
    (1-T.MathUtils.smoothstep(rangeTo(pad),4,100))*Math.atan2(Math.max(0,s.y+s.ground-pad.ground),Math.max(.01,rangeTo(pad)))/rad:0
  camera.rotateX((look.pitch-((width>height?8:12)-5*(1-T.MathUtils.smoothstep(s.y,0,12)))-drop*.88)*rad)
  camera.fov=look.fov

 }else if(cam===1){
  camera.position.set(0,.165,-.61).multiplyScalar(scale()).applyQuaternion(body.quaternion)
  camera.quaternion.copy(body.quaternion)
  camera.fov=70
 }else if(cam===2){
  camera.position.copy(local(pad?new T.Vector3(pad.x-27,pad.ground+8,pad.z+9):tower.clone()))
  camera.fov=Math.min(54,2*Math.atan(2.1*k/Math.min(900,p.distanceTo(camera.position)))/rad/Math.min(1,aspect))
  camera.lookAt(p)
 }else if(cam===4){
  if(routePlan()?.legs){
   const route=routePlan(),box=new T.Box3().expandByPoint(new T.Vector3())
   for(const w of route.legs){
    const [x,z]=w.p,r=Math.abs(w.r)
    for(const sign of [-1,1])box.expandByPoint(new T.Vector3(x+r*sign,0,z+r*sign))
   }
   box.expandByPoint(new T.Vector3(route.to[0],0,route.to[1]))
   const centre=box.getCenter(point).sub(visual),size=box.getSize(new T.Vector3())
   const zoom=Math.max(1350,size.x/aspect*2.03,size.z*1.72)
   camera.position.set(0,zoom,zoom*.6).add(centre)
   camera.lookAt(centre)
  }else if(environment.spec.start&&cityControl()&&!u[13]){
   const home=environment.spec.dest
   const centre=point.set(s.returning?home.e:0,s.returning?home.ground:0,s.returning?-home.n:0).lerp(origin,.55).sub(visual)
   const zoom=Math.max(1,1.6/aspect,centre.length()/540)
   camera.position.set(-520,730,-750).multiplyScalar(zoom).add(centre)
   camera.lookAt(centre)
  }else{
  const zoom=Math.max(1.04,1.6/aspect)
  const centre=pad?new T.Vector3(pad.x,pad.ground,pad.z):new T.Vector3(0,0,50)
  local(camera.position.set(525*zoom,590*zoom,330*zoom-50).add(centre))
  camera.lookAt(local(centre))
  }
 }else{
  const shonanOrbit=cam===3&&environment.spec.icao==='SHONAN'&&s.large
  // Keep the portrait camera in front of the houses behind the crossing.
  if(shonanOrbit)camera.fov=width<741?68:61
  const angle=rad*(cam===3?az:-146-s.h),e=rad*(cam===3?el:24+Math.max(0,Math.min(s.pitch,15))*.45)
  const compact=width<741&&height>width
  const d=(cam===3?distance:width>980&&!view.classList.contains('quiet')&&!$('#data').classList.contains('closed')?1.39:1.22)*k*Math.max(1,(shonanOrbit&&width<741?.82:compact?2.25:width<741?1.87:1.85)/aspect)
  point.set(Math.sin(angle)*Math.cos(e),Math.sin(e),Math.cos(angle)*Math.cos(e))
  camera.position.copy(p).addScaledVector(point,d)
  if(cam===0&&environment.spec.start&&pad===environment.spec.start){
   const weight=1-T.MathUtils.smoothstep(Math.max(rangeTo(pad),s.y),8,34)
   const range=s.large?16:3.95
   const heading=environment.spec.dest.heading-(compact?.18:.30)
   if(environment.spec.icao==='SHONAN'){
    point.set(-Math.sin(heading),compact?.59:.53,Math.cos(heading)).multiplyScalar((compact?14:18)/range/(compact?1.38:1))
   }
   else point.set(.16,.29,-.98)
   point.multiplyScalar(range*(compact?1.38:1))
   camera.position.lerp(point,weight)
  }else if(cam===0&&pad&&pad.id===3){
   const w=1-T.MathUtils.smoothstep(Math.max(rangeTo(pad),s.y),24,70)
   const approach=T.MathUtils.smoothstep(s.y,0,20)
   const range=(s.large?14:4.6)+approach*19
   point.set(-.75,.62+.62*approach,.66).multiplyScalar(range*(compact?1.35:1))
   camera.position.lerp(point,w)
   p.y-=Math.min(12,s.y*.54)*w
  }else if(cam===0&&pad&&width>=980&&s.large){
   const weight=1-T.MathUtils.smoothstep(Math.max(rangeTo(pad),s.y),12,40)
   const azimuth=(pad.id===1?170:-57)*rad
   point.set(24*Math.sin(azimuth),6,24*Math.cos(azimuth))
   camera.position.lerp(point,weight)
   p.y-=Math.min(5,s.y*.42)*weight
  }
  camera.position.y=Math.max(.045*k-s.y,camera.position.y)
  camera.lookAt(p)
  if(cam===0&&environment.spec.icao==='SHONAN'&&pad===environment.spec.start){
   const weight=1-T.MathUtils.smoothstep(Math.max(rangeTo(pad),s.y),8,34)
   camera.rotateX(weight*(compact?.15:.151))
  }
  if(width>980&&!view.classList.contains('quiet')){camera.rotateY($('#data').classList.contains('closed')?.043:.14)}
  if(width<741&&!view.classList.contains('quiet'))camera.rotateX($('#data').classList.contains('closed')?(view.classList.contains('noTelemetry')?-.05:-.165):environment.spec.start?-.15:-.245)
 }
 camera.updateProjectionMatrix()
 camera.updateMatrixWorld()
 illuminate(camera)
 environment.update(camera,s,origin,visual)
 updateGuide()
 maps.render(camera)
 // Start the tile traversal before drawing the opening view.
 if(!firstFrame && performance.now()-loadingSince<2200 &&
    (environment.stats.loaded<18 || !environment.stats.models))return false
 renderer.render(scene,camera)
 if(!hud.hidden)overlay(p)
 if(!hud.hidden&&cam===4&&width>=1150&&height>=620&&$('#data').classList.contains('closed'))inset(body)
}
// Depth-test the guide against the same PLATEAU scene as the aircraft.
const guide=new T.Line(new T.BufferGeometry(),new T.LineBasicMaterial({color:0xff77fa,fog:false,toneMapped:false}))
guide.visible=false
scene.add(guide)
let previewWorker,previewRoute,previewFlags,previewLines
function updateGuide(){
 guide.visible=false
 const route=environment.spec.dest
 if(cam!==4||hud.hidden||!routePlan()?.legs||!route?.tour)return
 const flags=u[14]&4095,key=[s.large,flags,u[19]].join('/')
 if(previewRoute!==route||previewFlags!==key){
  previewRoute=route;previewFlags=key;previewLines=null
  previewWorker?.terminate()
  const w=new Worker(new URL('./physics.worker.js',import.meta.url),{type:'module',name:'course-preview'})
  previewWorker=w
  w.onmessage=({data})=>{
   if(w!==previewWorker)return
   previewLines=data
   w.terminate();previewWorker=null
  }
  const controls=new Float64Array(23)
  controls.set([0,0,0,0,90,90,+s.large,0,1,1,0,0,0,0,flags&~64,s.large?140:75,0,345,0,u[19],0,0,route.id])
  w.postMessage({route,controls})
 }
 const path=previewLines?.[+s.returning]
 if(!path?.length)return
 if(guide.userData.path!==path){
  guide.userData.path=path
  guide.geometry.dispose()
  guide.geometry=new T.BufferGeometry()
  guide.geometry.setAttribute('position',new T.Float32BufferAttribute(path,3))
 }
 guide.position.copy(visual).negate()
 guide.visible=true
}
function overlay(p){
 const c=ctx
 c.setTransform(2,0,0,2,0,0);c.clearRect(0,0,width,height)
 c.font='bold 13px Consolas, monospace';c.textAlign='center'
 c.lineWidth=1.6;c.strokeStyle='#edffff';c.fillStyle='#ffffff'
 c.shadowBlur=4;c.shadowColor='#09233e'
 if(cam===4){
  function pin(pos,name,col){
   point.copy(pos).project(camera)
   const x=(point.x+1)*width/2,y=(1-point.y)*height/2
   const w=c.measureText(name).width+16
   c.fillStyle=col;c.beginPath();c.arc(x,y,4,0,7);c.fill()
   if(name==='V-PAD 2'){c.fillRect(x-1,y-49,2,49);c.translate(0,-27)}else c.fillRect(x-1,y-22,2,20)
   c.fillStyle='#071d32ee';c.beginPath();c.roundRect(x-w/2,y-43,w,22,5);c.fill()
   c.fillStyle=col;c.fillText(name,x,y-28);if(name==='V-PAD 2')c.translate(0,27)
  }
  const tour=routePlan()
  if(tour?.legs){
   const base=environment.spec.base
   for(const {p:[x,z],alt_m:h,name,aux} of tour.legs){
    if(!aux)pin(new T.Vector3(x,h-base,z).sub(visual),name,'#ffadfa')
   }
  }
  if(environment.spec.start&&cityControl()&&!u[13]&&flown.length){
   c.save();c.beginPath()
   for(const {pos} of flown){
    point.copy(pos).sub(visual).project(camera)
    c.lineTo((point.x+1)*width/2,(1-point.y)*height/2)
   }
   c.lineWidth=5;c.strokeStyle='#071828aa';c.stroke()
   c.lineWidth=2.6;c.strokeStyle='#54ffdc';c.stroke();c.restore()
  }
  const pad=nearbyPad()
  if(tour?.legs)pin(new T.Vector3().sub(visual),environment.spec.start.name,'#78ffda')
  else if(pad)pin(local(new T.Vector3(pad.x,pad.ground,pad.z)),pad.label,'#78ffda')

  if(p.distanceTo(camera.position)<2600&&s.y>65){
   pin(p,s.large?'LAMBDA V3-500':'LAMBDA V3','#60ffdf')
  }
  return
 }
 c.translate(width/2,height/2)
 if(width<741){c.translate(0,-height*.16);c.scale(.63,.63)}
 c.save()
 c.translate(0,-height*.19)
 c.beginPath();c.arc(0,85,85,-2.5,-.64);c.stroke()
 for(let i=-45;i<=45;i+=15){
  c.save();c.translate(0,85);c.rotate(i*rad);c.fillRect(-1,-86,2,8);c.restore()
 }
 c.translate(0,85);c.rotate(-s.roll*rad);c.fillStyle='#ffda55';c.fillRect(-3,-77,6,9)
 c.restore()
 c.save();c.rotate(-s.roll*rad)
 for(let i=-40;i<=40;i+=5){
  const y=Math.tan((s.pitch-i)*rad)*height/(2*Math.tan(35*rad))
  if(Math.abs(y)>height*.31)continue
  const w=i===0?143:i%10?46:78
  c.setLineDash(i<0?[7,5]:[])
  c.beginPath();c.moveTo(-w,y);c.lineTo(-15,y);c.moveTo(15,y);c.lineTo(w,y);c.stroke()
  if(i%10===0)c.fillText(i,-w-16,y+4)
 }
 c.restore()
 c.strokeStyle='#ffda55';c.lineWidth=3;c.beginPath()
 c.moveTo(-38,0);c.lineTo(-10,0);c.lineTo(0,9);c.lineTo(10,0);c.lineTo(38,0);c.stroke()
 c.font='bold 14px Consolas,monospace'
 const d=width<741?220:Math.min(width*.34,222)
 c.fillStyle='#041b30dd'
 for(const x of [-d,d])c.fillRect(x-55,-18,110,36)
 c.fillStyle='#80ffde'
 c.fillText(Math.round(s.v*3.6)+' km/h',-d,5)
 c.fillText(s.y.toFixed(1)+' m',d,5)
 c.fillText(s.vz.toFixed(1)+' m/s',d,38)
 c.fillStyle='#041b30d9';c.fillRect(-100,height*.14-15,200,22);c.fillStyle='#80ffde'
 c.fillText('α '+deg(state[17])+'   β '+deg(state[18])+'   '+state[25].toFixed(2)+' G',0,height*.14)
 if(s.stall){c.fillStyle='#ff6847';c.fillText(translateUI('STALL  실속'),0,height*.20)}
 c.translate(0,-height*.31);c.fillStyle='#08233bd9';c.fillRect(-126,-20,252,36)
 c.fillStyle='#fff'
 for(let i=-2;i<=2;i++)c.fillText(deg((compass(s.h)+i*10+360)%360),i*50,3)
 c.fillStyle='#72ffdc';c.fillRect(-19,9,38,2)
}
const m=$('#map').getContext('2d')
let radarScale=.108,radarX=0,radarZ=0
m.canvas.onclick=event=>{
 if(s.done||state[31]===11)return
 const rect=m.canvas.getBoundingClientRect()
 const x=((event.clientX-rect.left)*220/rect.width-110)/radarScale+radarX
 const z=((event.clientY-rect.top)*195/rect.height-92)/radarScale+radarZ
 const dest=toWorld(new T.Vector3(x,0,z))
 selectMode(4,true);setRtl(false)
 u[20]=-dest.z;u[21]=dest.x;setNav(2)
 const d=environment.spec.dest
 if(d){
  diversion=plan(d,[state[0],state[2]],[dest.x,dest.z],s.large?350:160)
  u[19]=diversion.alt;u[16]=0;u[15]=s.large?138:75
 }
 controlLaw()
 if(!u[15]&&u[14]&STANDBY)u[15]=s.large?138:75
 showTargets();bridge.setInputs(u)
}
function map(){
 m.setTransform(2,0,0,2,0,0);m.clearRect(0,0,220,195)
 m.strokeStyle='#ffffff12';m.lineWidth=.6;m.beginPath()
 for(let i=10;i<220;i+=20){m.moveTo(i,0);m.lineTo(i,195);m.moveTo(0,i);m.lineTo(220,i)}
 m.stroke()
 m.save();m.translate(110,92)
 const vc=s.large?138/3.6:20.86,r=vc*vc/(9.80665*.28)
 const north=s.large?1350:540,south=(s.mode===2?380:220)+north+1050
 const goal=navMode()===2?new T.Vector3(u[21],0,-u[20]).applyAxisAngle(axisY,-15*rad):null
 const pad=environment.spec.dest
 const planned=cityControl()&&!u[13]&&routePlan()?chart(routePlan(),state,s.returning):null
 const focus=planned&&!planned.legs&&state[57]===5&&(state[70]===1||state[70]===3)
 radarX=focus?s.x:0;radarZ=focus?s.z:0
 let fit=0
 if(planned?.legs){
  const box=new T.Box2().expandByPoint(new T.Vector2())
  for(const w of planned.legs){
   const p=new T.Vector2(...w.p).rotateAround(new T.Vector2(),15*rad)
   for(const k of [-1,1])box.expandByPoint(p.clone().addScalar(k*Math.abs(w.r)))
  }
  box.expandByPoint(new T.Vector2(pad.x,pad.z))
  const c=box.getCenter(new T.Vector2()),span=box.getSize(new T.Vector2())
  radarX=c.x;radarZ=c.y;fit=Math.min(152/Math.max(1,span.x),112/Math.max(1,span.y))
 }
 const scale=radarScale=fit|| (focus?76/(s.large?1050:380):Math.min(.108,81/Math.max(pad?Math.abs(pad.x)+60:0,Math.abs(s.x)+60,Math.abs(s.z)+60,goal?Math.max(Math.abs(goal.x),Math.abs(goal.z))+60:0,s.mode===0||s.mode===2?south+r:0)))
 m.scale(scale,scale);m.translate(-radarX,-radarZ)
 const {rwy,icao}=environment.spec
 if(rwy){
 m.fillStyle='#41736c';m.fillRect(-75,-455,340,910)
 m.fillStyle='#a6bbc9';m.fillRect(-17,-400,34,800);m.fillRect(80,-380,146,760)
 m.fillStyle='#264053';m.fillRect(-11,-394,22,788)
 m.strokeStyle='#abbacd';m.lineWidth=12;m.beginPath();m.moveTo(58,-390);m.lineTo(58,390);m.stroke()
 }
 for(const [x,z] of environment.spec.start?[[0,0]]:pads){
  m.fillStyle='#00ffe2';m.beginPath();m.arc(x,z,21,0,7);m.fill()
 }
 m.strokeStyle='#62eaff';m.lineWidth=1.35/scale;m.setLineDash([4/scale,3/scale])
 m.beginPath()
 if(s.mode===1){m.moveTo(108,162);m.lineTo(-27068,101584)}
 else if(planned){
  const point=([x,z])=>[x*Math.cos(15*rad)-z*Math.sin(15*rad),x*Math.sin(15*rad)+z*Math.cos(15*rad)]
  m.setLineDash([]);m.lineWidth=2/scale;m.strokeStyle='#ff65f8'
  for(const line of planned.lines)line.forEach((p,i)=>i?m.lineTo(...point(p)):m.moveTo(...point(p)))
  for(const [x,z,r] of planned.rings){
   const [px,pz]=point([x,z])
   m.moveTo(px+r,pz);m.arc(px,pz,r,0,2*Math.PI)
  }
  if(planned.labels){
   m.fillStyle='#fff';m.font='bold '+(11/scale)+'px system-ui';m.textAlign='center'
   for(const [i,w] of planned.legs.entries()){
    if(planned.legs.length>5&&i!==state[71]&&i!==1)continue
    const [x,z]=point(w.p)
    m.fillText(w.name,x,z+(i%2?-10:17)/scale,65/scale)
   }
   m.textAlign='start'
  }
  for(const p of planned.fixes){
   const [x,z]=point(p),r=2.7/scale
   m.moveTo(x,z-r);m.lineTo(x+r,z);m.lineTo(x,z+r);m.lineTo(x-r,z);m.closePath()
  }
 }
 else if(routePlan()){
  const path=routePlan()
  for(const [i,[east,south]] of [path.from,path.via,path.to].entries()){
   const v=new T.Vector3(east,0,south).applyAxisAngle(axisY,-15*rad)
   if(i)m.lineTo(v.x,v.z);else m.moveTo(v.x,v.z)
  }
 }
 else if(s.mode<3)m.roundRect((s.mode===2?0:108)-2*r,-north-r,2*r,north+south+2*r,r)
 m.stroke();m.setLineDash([])
 if(pad){
  for(const [x,z] of [homeXY(),[pad.x,pad.z]]){
   m.strokeStyle='#61ffca';m.lineWidth=2/scale;m.beginPath();m.arc(x,z,6/scale,0,Math.PI*2);m.stroke()
  }
 }
 if(goal){
  m.strokeStyle='#00faff';m.lineWidth=2/scale;m.setLineDash([6/scale,4/scale])
  m.beginPath();m.moveTo(s.x,s.z);m.lineTo(goal.x,goal.z);m.stroke();m.setLineDash([])
  m.beginPath();m.arc(goal.x,goal.z,6/scale,0,7);m.stroke()
  m.fillStyle='#00faff';m.beginPath();m.arc(goal.x,goal.z,2/scale,0,7);m.fill()
 }
 m.translate(s.x,s.z);m.rotate((s.h+15)*rad);m.scale(1/scale,1/scale)
 m.beginPath();m.moveTo(0,-10);m.lineTo(7,8);m.lineTo(0,5);m.lineTo(-7,8);m.closePath()
 m.strokeStyle='#072638';m.lineWidth=3;m.stroke();m.fillStyle='#ffbe54';m.fill()
 m.restore();m.font='bold 13px Arial';m.fillStyle='white'
 m.fillText('N',192,18);m.save();m.translate(192,34);m.rotate((15-offset())*rad)
 m.strokeStyle='white';m.beginPath();m.moveTo(0,8);m.lineTo(0,-8);m.lineTo(-4,-2);m.stroke();m.restore()
 if(scale>.08&&rwy){m.fillText(rwy.slice(0,2),102,88-400*scale);m.fillText(rwy.slice(-2),102,106+400*scale)}
 m.fillStyle='#8decff';m.fillText(icao,10,20)
 if(pad){
  const home=u[13]||s.returning||s.done&&rangeTo(pad)>1000
  if(!focus&&!pad.tour)m.fillText(pad.label,8,117+pad.z*scale,202)
  if(pad.tour)m.fillText(s.trip?.name||pad.name,8,184,194)

 }

}
function trip(){
 const d=environment.spec.dest,go=navMode()===2,back=!!u[13]||s.returning||s.done&&d&&rangeTo(d)>1000
 const active=(go||back||d&&s.mode===0)
 const hud=$('#hudTrip'),panel=$('#panelTrip')
 hud.hidden=panel.hidden=!active
 if(!active){s.trip=null;return}
 const [x,z]=homeXY(),start=toWorld(new T.Vector3(x,0,z))
 const legs=s.done||s.dwell?null:routePlan()?.legs
 const fix=legs?.slice(state[71]).find(w=>!w.aux)
 const north=fix?-fix.p[1]:go?u[20]:back?-start.z:d.n,east=fix?fix.p[0]:go?u[21]:back?start.x:d.e
 const name=fix?fix.name:go?translateUI('GOTO 지점'):back?environment.spec.start.name:d.name
 const arrived=!go&&(s.done||s.dwell&&!back)
 const dist=arrived?0:Math.hypot(state[0]-east,state[2]+north)
 const delta=state[1]-(fix?fix.alt_m-d.base:go?u[19]:back?0:d.ground)
 const text=dist>=1000?(dist/1000).toFixed(2)+' km':(dist<50?dist.toFixed(1):Math.round(dist))+' m'
 const speed=Math.hypot(state[3],state[5]),cruise=s.large?38.33:20.86
 const climb=routePlan()&&(state[57]<5||state[57]===5&&state[70]===1)?Math.max(0,u[19]-state[1]):0
 const descent=go?0:Math.max(0,delta+climb)
 const seconds=arrived?0:Math.ceil(climb/(s.large?5.5:2.3)+dist/(speed>3?speed:dist<100?Math.max(.6,speed):cruise)+descent/2)
 const ete=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
 s.trip={name,dist,ete,east,north,back,go,delta}
 const label=name+'　DTG '+text+'　ETE '+ete+'　ΔALT '+(delta>=.05?'+':'')+(Math.abs(delta)<.05?0:delta).toFixed(1)+' m'
 hud.textContent=panel.textContent=label
}
function display(){
 controlLaw();trip()
 if(routePlan())showTargets()
 if(s.mode===4&&!u[13]&&!routePlan()){
  if(u[16]&&!u[13]&&!u[18]&&!(u[14]&STANDBY)&&captured()){
   u[16]=0
   bridge.setInputs(u)
  }
  showTargets()
 }
 const num=Math.floor(s.time)
 $('time').textContent=[Math.floor(num/60),num%60].map(n=>String(n).padStart(2,'0')).join(':')
 const [x,z]=homeXY()
 const pad=environment.spec.dest
 const outbound=pad&&s.mode===0&&!s.returning&&!u[13]&&(!s.done||rangeTo(pad)<1000)
 const d=outbound?rangeTo(pad):Math.hypot(s.x-x,s.z-z)
 const crashed=state[31]===11
 const intervention=state[56]>>3&3
 $('#protect').hidden=!intervention||crashed||!!(u[14]&128)
 $('#protect').textContent=translateUI('실속 방어 개입 ')+intervention
 const arrived=navMode()===2&&!!(state[56]&32)
 $('#navLabel').textContent=u[13]?translateUI('RTL · 출발점'):arrived?translateUI('LOITER · 도착'):[translateUI('GOTO · 지도 클릭'),'LOITER','GOTO','LAND HERE'][navMode()]
 if(navMode()===2)active('nav',arrived?1:-1)
 if(!resetting)takeoff.disabled=!(u[14]&STANDBY||s.done||s.dwell||crashed)
 const captureHeight=(pad?.tour||pad?.id===3)&&cityControl()?30:20
 const landing=state[31]===6&&d<4&&s.y<=captureHeight+2
 $('.phase').classList.toggle('crash',crashed)
 $('#phase').textContent=crashed?s.phase:outbound&&s.done?translateUI('착륙 완료 · ')+pad.name:state[57]===10&&!s.done?translateUI('착륙 · 감속'):landing?translateUI('수직 착륙'):s.mode===4&&state[31]===1&&(s.y>41||s.time>16&&u[15]<wingMin())?translateUI('호버'):s.phase
 $('#guide').textContent=crashed?translateUI('로터 OFF · 자동이륙으로 재출발'):
  u[14]&STANDBY?environment.spec.start.name+translateUI(' · 수직 이륙 준비'):
  state[57]===10&&!s.done?translateUI('접지 · 로터 감속 중'):
  outbound?s.done?pad.label+' · 0 RPM · 0 N':landing?translateUI('수직 착륙 · 수평 오차 ')+d.toFixed(2)+' m':pad.name+' · '+(d<1000?d.toFixed(1)+' m':(d/1000).toFixed(2)+' km'):
  u[13]&&landing?translateUI('자동 복귀(RTL) · ')+captureHeight+translateUI(' m AGL 기준 수직 착륙 · 수평 오차 ')+d.toFixed(2)+' m':
  u[13]?translateUI('자동 복귀(RTL) · 출발점까지 ')+(d<1000?Math.round(d)+' m':(d/1000).toFixed(2)+' km'):
  navMode()===3?(s.done?translateUI('현위치 착륙 완료'):translateUI('현위치 착륙 · 20 m 접근')):
  navMode()===2&&!arrived?'GOTO · '+Math.round(Math.hypot(u[20]+state[2],u[21]-state[0]))+' m':
  navMode()===1||arrived?(u[15]<wingMin()?translateUI('위치 유지'):translateUI('선회대기 · LOITER')):
  s.done&&s.y<.05?translateUI('착륙 완료'):cam===3?translateUI('드래그 회전 · 휠 확대/축소'):''

 if(cam===5&&!crashed&&!u[13]&&!navMode())$('#guide').textContent=translateUI('드래그 시선 이동 · 휠 줌 · 더블클릭 정면')

 $('#throttle').textContent=translateUI('스로틀 ')+Math.round(100*u[0])+'%'
 if(landing&&Math.abs(s.y-captureHeight)<.3&&Math.abs(s.vz)<.3)$('#phase').textContent=captureHeight+translateUI(' m 호버 정렬')
 if(s.returning){
  $('#phase').textContent=s.done?translateUI('왕복 완료 · 0 RPM'):landing?translateUI('복귀 · 수직 착륙'):translateUI('왕복 · 출발지 복귀')
  $('#guide').textContent=environment.spec.start.name+(s.done?' · 0 RPM · 0 N':' · '+d.toFixed(1)+' m')
 }
 if(cityControl()&&!crashed&&state[57]===5)$('#phase').textContent=flightLabel(state)
 if(pad?.tour&&s.trip&&!s.done&&state[57]===5&&s.mode===0)$('#guide').textContent=s.trip.name+' · '+(s.trip.dist/1000).toFixed(2)+' km'
 const parked=s.dwell||s.done
 const waiting=parked&&!!(u[14]&LOOP)&&!(u[14]&HOLD)
 $('#phase').toggleAttribute('data-wait',waiting)
 if(waiting){
  const left=Math.ceil((7200-s.waitTicks)/240)
  $('#phase').textContent=translateUI('착륙 완료 · 재이륙')+' '+left+'s'
  $('#guide').textContent=paused?translateUI('운항 루프 일시정지'):(s.dwell?pad.name:environment.spec.start.name)+' · 0 RPM · 0 N'
 }else if(s.dwell){
  $('#phase').textContent=translateUI('착륙 정지')
  $('#guide').textContent=pad.name+' · 0 RPM · 0 N'
 }
 if(s.mode===3&&s.done){
  $('#phase').textContent=translateUI('착륙 완료 · 수동 조종')
  $('#guide').textContent=translateUI('0 RPM · 0 N · 수동 조종')
 }
 if(s.mode===3&&!u[13]&&performance.now()<manualNotice)$('#guide').textContent=(s.done?'0 RPM · 0 N · ':'')+translateUI('오토파일럿 해제 · 수동 조종')
 readouts[0].textContent=Math.round(s.v*3.6)
 readouts[1].textContent=s.y.toFixed(1)
 readouts[2].textContent=(Math.abs(s.vz)<.05?0:s.vz).toFixed(1)
 angles.forEach((b,i)=>b.textContent=deg([s.pitch,s.roll,compass(s.h)][i]))
 ranges.forEach((r,i)=>{if(!r.matches(':active'))r.value=s.mode===3&&!u[13]?u[4+i]:s['g'+(i+1)];out[i].textContent=deg(s['g'+(i+1)])})
 $('#powerValue').textContent=(state[27]/1000).toFixed(2)
 $('#thrustValue').textContent=Math.round(state[26])+' N'
 $('#energyValue').textContent=state[28].toFixed(1)+' Wh'
 const vals=[state[20].toFixed(3),state[21].toFixed(3),state[25].toFixed(2)+' g',Math.round(state[22])+' N / '+Math.round(state[24])+'%',deg(state[17])+' / '+deg(state[18])]
 aero.forEach((b,i)=>b.textContent=vals[i])
 const stage=state[57],owner=[translateUI('8축'),translateUI('G1 자세'),translateUI('G2 자세'),translateUI('8축 순항'),translateUI('8축 혼합')][state[56]&7]
 const action=[translateUI('수직 제어'),translateUI('자세 인수'),translateUI('G1 동기틸트'),translateUI('가속 유지'),translateUI('G2 동기틸트'),
  [state[40]+state[43]+state[44]+state[47]>0?translateUI('G1 내측 4축 순항 · G2 감속'):translateUI('G1 내측 4축 순항 · G2 정지'),translateUI('G1 자세 · G2 공통 추진'),translateUI('8축 전체 순항')][u[14]&3],translateUI('G2 회전 복귀'),translateUI('G1 동기 복귀'),translateUI('G2 동기 복귀'),outbound?translateUI('목적지 정렬'):translateUI('홈 포착'),translateUI('정지 감속')][stage]
 const flags=u[14]
 const conditions=[flags&4?translateUI('이상화 데모'):translateUI('FC 에뮬'),flags&16&&translateUI('횡풍'),flags&32&&translateUI('접지 완화')]
 const status=flags&STANDBY?translateUI('지상 대기 · 0 RPM'):crashed?translateUI('충돌·전도 / 로터 OFF'):s.dwell?translateUI('목적지 정차 · 0 RPM'):s.done?stage===10?translateUI('완료 · 0 RPM'):translateUI('완료'):u[18]?translateUI('비상 활공 · 발전제동 ')+Math.round(state[59])+' W':stage===5&&(flags&768)?translateUI('가상 플랩 ')+[0,20,40,65][flags>>8&3]+'°':state[31]===7?
  [translateUI('연동'),translateUI('G1 내측'),translateUI('G2 외측')][target]+translateUI(' 수동 틸트'):(state[56]&7)===4?translateUI('8축 혼합 틸트'):(stage===5?'':owner+' · ')+action
 $('#fc').textContent=conditions.filter(Boolean).join(' · ')+' / '+status
 bars.forEach((b,i)=>{
  const rpm=state[40+i],code=state[48+i],cell=b.parentNode
  b.value=Math.abs(state[32+i])
  cell.dataset.mode=code
  const status=[rpm>0?translateUI('감속'):translateUI('정지'),translateUI('추진'),translateUI('제동'),translateUI('풍차'),translateUI('동기')][code]
  cell.lastChild.textContent=Math.round(rpm)+' RPM · '+status
  cell.title=Math.round(rpm)+' RPM · '+status
 })
 sampleGraphs()
 $('#engine').title=translateUI('실속 표시는 |α| > 16.5° 기준으로 수직 이착륙 중에도 켜집니다.')
 $('#engine').textContent='240 Hz'+(s.pad&&s.mode===3?' · PAD':'')+(s.stall?' · STALL':'')
 $('#engine').classList.toggle('warn',s.stall)
 $('#summary').textContent=(s.large?'500':'7')+' kg   ·   '+((flags&STANDBY||s.done||s.dwell)?$('#cruise [aria-pressed=true]').textContent+' · 0 RPM · '+Math.round(state[26])+' N':bars.filter(b=>b.parentNode.dataset.mode==='1').length+'/8   ·   '+Math.round(s.v*3.6)+' km/h')+'   ·   '+Math.round(s.y)+' m AGL   ·   G1 '+deg(s.g1)+'  G2 '+deg(s.g2)

 map()
}
function controls(dt){
 const pad=navigator.getGamepads?.().find(Boolean)
 s.pad=!!pad
 const axis=(a,b)=>+keys.has(a)-keys.has(b)
 const stick=i=>{const x=pad?.axes[i]||0;return Math.sign(x)*Math.max(0,(Math.abs(x)-.09)/.91)}
 const btn=i=>+(!!pad?.buttons[i]?.pressed)
 if(s.mode===3&&!u[13]&&!paused){
  const adjust=axis('ArrowUp','ArrowDown')+axis('ShiftLeft','ControlLeft')-stick(3)
  u[0]=Math.min(1,Math.max(0,u[0]+dt*.44*adjust))
  if(u[14]&STANDBY&&u[0]>.02)launch()
  u[1]=axis('KeyS','KeyW')+stick(1)
  u[2]=axis('KeyD','KeyA')+stick(0)
  u[3]=axis('KeyE','KeyQ')+stick(2)
  const which=btn(5)||btn(7)?2:btn(4)||btn(6)?1:0
  if(which&&target!==which)selectTilt(which)
  for(let i=0;i<2;i++){
   const key=!target||target===i+1?axis('BracketRight','BracketLeft'):0
   u[i+4]=Math.min(90,Math.max(0,u[i+4]+dt*42*(key+btn(i+4)-btn(i+6))))
  }
 }
 if(u[14]&16384&&!paused&&s.mode!==3)
  u[0]=T.MathUtils.clamp(u[0]+dt*.44*axis('ShiftLeft','ControlLeft'),0,1)
 u[9]=rate;u[10]=+paused;bridge.setInputs(u)
}
let last=performance.now(),next=0
const phases=lang==='en'?['Ready','Takeoff','Runway','Transition','Cruise','Transition','Approach','Manual','—','Complete','Return','Impact']:lang==='ja'?['準備','離陸','滑走','転換','巡航','転換','進入','手動','—','完了','帰還','衝突']:[translateUI('출발 준비'),translateUI('수직 이륙'),'RWY 35 활주','비동기 정천이',translateUI('순항'),'비동기 역천이','착륙 접근',translateUI('수동 조종'),'—','미션 완료','자동 복귀','충돌 · 전도']
function animate(now){
 requestAnimationFrame(animate)
 const wallDt=Math.max(0,(now-last)/1000);controls(Math.min(.2,wallDt));last=now
 if(!bridge.readConsistentState(state,s))return
 origin.fromArray(state)
 const pos=point.copy(origin).applyAxisAngle(axisY,-15*rad)
 rotation.setFromQuaternion(new T.Quaternion().fromArray(state,6),'YXZ')
 const pad=environment.spec.dest
 const fromStart=pad?.tour?Math.hypot(origin.x,origin.z):Infinity
 const fromEnd=pad?.tour?Math.hypot(origin.x-pad.e,origin.z+pad.n):Infinity
 const near=Math.min(fromStart,fromEnd)
 const terrain=pad?.tour&&near>30?environment.sample(origin.x,origin.z):null
 const surface=pad?.tour?T.MathUtils.lerp(fromStart<=fromEnd?0:pad.ground,Number.isFinite(terrain)?terrain:-environment.spec.base,T.MathUtils.smoothstep(near,30,400)):null
 const ground=Number.isFinite(surface)?surface:pad?pad.ground*(pad.id===3||pad.tour?+(Math.hypot(pos.x-pad.x,pos.z-pad.z)<=5.5):1-T.MathUtils.smoothstep(Math.hypot(pos.x-pad.x,pos.z-pad.z),1000,2500)):0
 Object.assign(s,{x:pos.x,ground,y:Math.max(0,pos.y-ground),z:pos.z,v:state[16],vz:state[4],h:-rotation.y/rad,pitch:rotation.x/rad,roll:-rotation.z/rad,
 g1:state[29],g2:state[30],time:state[19],dwell:!!(state[56]&64),returning:!!(state[56]&128),done:state[31]===9&&!(state[56]&64),stall:state[57]!==9&&state[31]!==11&&state[57]!==10&&!(state[31]===9&&pos.y<.05)&&Math.abs(state[17])>16.5,
 phase:phases[state[31]]+(state[31]===7?' '+Math.round(100*u[0])+'%':'')})
 if(!s.dwell)u[14]&=~DEPART
 if(s.done&&!resetting&&!(u[14]&LOOP)){if(u[13])setRtl(false);if(!paused)pause(true)}
 if(resetting&&!s.done&&cam===3)az=28-(environment.spec.start?.hdg_deg??s.h)
 if(!s.done)resetting=false
 if((pad?.id===3||pad?.tour)&&cityControl()&&!resetting&&!u[13]){
  if(s.time<(flown.at(-1)?.time??0)||s.returning!==flown.at(-1)?.back)flown.length=0
  if(!flown.length||flown.at(-1).pos.distanceToSquared(origin)>16)
   flown.push({time:s.time,back:s.returning,pos:origin.clone()})
 }
 registered(visual.set(s.x,pos.y,s.z),siteId)
 if(cam===5){
  const nav=navMode(),home=homeXY()
  const dest=toWorld(point.set(home[0],0,home[1]))
  const brg=(x,z)=>Math.atan2(x-state[0],state[2]-z)/rad
  s.heading=compass(s.h);s.icao=environment.spec.icao
  s.course=compass(s.trip&&pad?.tour?brg(s.trip.east,-s.trip.north):u[13]||s.returning?brg(dest.x,dest.z):pad&&s.mode===0?brg(pad.e,-pad.n):nav===2?brg(u[21],-u[20]):u[17])
  s.modes=[s.stall&&'STALL',u[13]||s.returning?'RTL':pad&&s.mode===0?pad.label:u[18]?'GLIDE':nav===2&&(state[56]&32)?'LOITER':['','LOITER','GOTO','LAND'][nav],
   u[14]&768?'VFLAP':'',s.mode===4&&captured()?'ALT HOLD':''].filter(Boolean).join(' ')||['CIRCUIT','DEP','STOL','MANUAL','AP'][s.mode]
 }
 const body=model.update(s,cam===1||cam===5,paused||s.done?0:wallDt,false)
 if(frame(body)===false)return
 if(cam===5)deck.update(now)
 if(now>=next||paused&&cam!==5){display();next=now+70}
 if(!firstFrame){
  firstFrame={state:state.slice(),cam,standby:!!(u[14]&STANDBY),mass:s.large?500:7,allocation:u[14]&3,agl:s.y,roll:s.roll,pitch:s.pitch}
  $('main').inert=false
  $('#loading').remove()
  if(window.parent!==window)window.focus()
 }
}
export {maps,firstFrame,state,environment,scene,camera,renderer,look,s,cam}
requestAnimationFrame(animate)
