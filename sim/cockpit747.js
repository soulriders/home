import {translateUI} from './strings.js'
import grid from './heightmap.js'
import {project,chart,flightLabel} from './planner.js'
const R=Math.PI/180,W='#f4f8ff',G='#59ff9d',M='#ff64fc',C='#65e7ff',A='#ffb742',RED='#ff4842',B='#03070b',Y='#ffdb47'
const clamp=(n,l,h)=>Math.max(l,Math.min(h,n)),round=Math.round,abs=Math.abs
const deg=n=>String((round(n)%360+360)%360).padStart(3,'0')
const delta=n=>(n+900)%360-180
const ranges=[.5,1,2,5,10,20]
const ids=['M1FLO','M2FLI','M3FRI','M4FRO','M5RLO','M6RLI','M7RRI','M8RRO']
const inner=[1,2,5,6]
const button=(id,label)=>'<button type="button" data-key="'+id+'">'+label+'</button>'

function dial(id,label,action){
 const step=id==='alt'? '50':'', key=step?id+'+':id
 return '<div class="dial" data-dial="'+id+'">'+button(id+(step?'--':'-'),'−'+step)+
 button(action,'<b>'+label+'</b> <output></output>')+button(key+'+','+'+step)+'</div>'
}
const screen=(key,title)=>'<canvas data-crt="'+key+'" aria-label="'+title+'"></canvas>'
export function createDeck(api){
 const {s,u,state:f,view,bridge}=api
 const node=document.createElement('div')
 node.id='deck747'
 node.innerHTML=`
 <div class="canopy"></div><canvas class="combiner" aria-label="${translateUI('전방 비행 정보 HUD')}"></canvas>
 <section class="deckBase" aria-label="${translateUI('LAMBDA 비행 계기판')}">
  <div class="mcp">
   <div class="lamps">${button('warning','WARN')+button('caution','CAUT')}</div>
   ${button('fd','FD')+button('cmd','CMD')+button('lnav','LNAV')+button('vnav','VNAV')}
   <div class="targets">
    ${dial('hdg','HDG','sel')+dial('alt','ALT','hold')+dial('vs','VS','flch')+dial('spd','SPD','at')}
    ${button('app','APP')+button('rtl','RTL')}
   </div>
   ${button('moreAP',translateUI('설정'))+button('toga','TO/GA')+button('disc','AP OFF (Z)')+button('hud','HUD')+button('fold',translateUI('패널 접기'))}
  </div>
  <div class="crtTabs">${['PFD','ND','SYS'].map((v,i)=>button('tab'+i,v)).join('')}</div>
  <div class="screens">
   <div class="pfd">${screen('pfd',translateUI('자세 · 속도 · 고도'))}</div>
   <div class="nd">${screen('nd',translateUI('항로 및 장애물'))}
    <div class="efis">${button('less','−')+button('range','2 KM')+button('more','+')+button('terr','TERR')}</div>
   </div>
   <div class="sys">${screen('eicas',translateUI('추력 및 기체 상태'))}
    <div class="quadrant">${['THR','G1','G2'].map((v,i)=>'<label>'+v+'<input type="range" aria-label="'+v+'" min="0" max="'+(i?90:100)+'" step="0.1"><span></span></label>').join('')}</div>
   </div>
  </div>
 </section>
 ${button('expand',translateUI('계기판 펼치기'))}`
 view.append(node)
 const keys=Object.fromEntries([...node.querySelectorAll('button')].map(b=>[b.dataset.key,b]))
 const displays=Object.fromEntries([...node.querySelectorAll('[data-crt]')].map(c=>[c.dataset.crt,c]))
 const compact=matchMedia('(max-width:640px)')
 const extra=document.createElement('div')
 extra.className='extra'
 const group=[node.querySelector('.lamps'),keys.fd,keys.lnav,keys.vnav]
 function arrange(){
  if(compact.matches){extra.append(...group);node.querySelector('.targets').prepend(extra)}
  else{
   keys.cmd.before(group[0],keys.fd);keys.cmd.after(keys.lnav,keys.vnav);extra.remove()
  }
 }
 compact.addEventListener('change',arrange);arrange()
 const combiner=node.querySelector('.combiner'),base=node.querySelector('.deckBase')
 let hud=true,folded=false
 for(const [k,label] of Object.entries({sel:translateUI('HDG SEL · 선택 방위'),hold:translateUI('ALT HOLD · 현재 고도 유지 / 휠 10 m'),at:translateUI('A/T ARM · 자동 추력'),flch:translateUI('FLCH · 고도 변경'),cmd:translateUI('CMD · 자동조종 결합'),disc:translateUI('자동조종 해제 (Z)'),moreAP:translateUI('자동조종 설정'),less:translateUI('표시 거리 감소'),more:translateUI('표시 거리 증가')}))keys[k].title=label
 for(const b of node.querySelectorAll('.dial button')){
  if(!b.title)b.setAttribute('aria-label',b.parentElement.dataset.dial.toUpperCase()+' '+b.textContent)
 }
 let fd=true,terr=true,zoom=2,flch=false,disc=false,prior=false,cleared=new Set(),msgs=[],resume=null,tab=0
 let taps=new Set()
 function reset(){
  disc=flch=prior=false;cleared.clear();resume=null;msgs=[];taps.clear()
 }
 function lamp(key,on){
  const b=keys[key]
  if(b.getAttribute('aria-pressed')!==String(!!on))b.setAttribute('aria-pressed',!!on)
 }
 function sync(){api.controlLaw();api.showTargets();bridge.setInputs(u)}
 function selected(){
  if(s.mode===4&&!u[13]&&!api.navMode())return
  const old=u.slice(15,20)
  api.selectMode(4,true)
  if(taps.has('spd'))u[15]=old[0]
  if(taps.has('hdg')||u[14]&64)u[17]=old[2]
  if(taps.has('vs'))u[16]=old[1]
  if(taps.has('alt')||u[14]&64)u[19]=old[4]
 }
 function remember(){
  if(u[13])resume={rtl:true}
  else if(api.navMode()===2)resume={go:[u[21],-u[20]]}
  else if(s.mode<3)resume={mode:s.mode,rtl:s.returning}
 }
 function disconnect(){
  remember();u[18]=0;document.querySelector('#glide').setAttribute('aria-pressed','false')
  if(f[31]===11)api.route(3)
  else api.selectMode(3,true)
  api.setNav(0);api.setRtl(false)
  u[14]&=~49152;disc=true;flch=false;cleared.delete('AUTOPILOT DISC')
 }
 function follow(vertical){
  if(!u[13]&&api.navMode()!==2&&s.mode>=3){
   if(resume?.rtl)api.setRtl(true)
   else if(resume?.go)api.goto(...resume.go)
   else api.route(resume?.mode??0)
  }
  if(vertical||!taps.has('alt')||u[19]===api.currentAlt())u[19]=api.routePlan()?.alt??api.spec.dest?.alt??u[19]
  u[16]=0;flch=false
 }
 function command(k){
  if(k==='hud'){hud=!hud;combiner.hidden=!hud;lamp('hud',hud);return}
  if(k==='moreAP'){keys.moreAP.setAttribute('aria-expanded',node.classList.toggle('settings'));return}
  if(k==='fold'||k==='expand'){
   folded=k==='fold';node.classList.toggle('folded',folded);base.inert=folded
   node.classList.remove('settings');keys.moreAP.setAttribute('aria-expanded','false')
   ;(folded?keys.expand:keys.fold).focus({preventScroll:true})
   return
  }
  if(k.startsWith('tab')){tab=+k.at(-1);node.dataset.tab=tab;return}
  if(k==='warning'||k==='caution'){
   for(const [msg,color] of msgs)if(color===(k==='warning'?RED:A))cleared.add(msg)
   if(k==='warning')disc=false
   return
  }
  if(k==='fd'){fd=!fd;return}
  if(k==='terr'){terr=!terr;return}
  if(['less','more','range'].includes(k)){zoom=k==='range'?(zoom+1)%6:clamp(zoom+(k==='less'?-1:1),0,5);return}

  remember()
  if(k==='disc')disconnect()
  if(k==='cmd'&&!api.autoActive())selected()
  if(k==='at'){
   if(!api.autoActive()){selected();u[14]&=~16384}
   else {u[14]^=16384;if(u[14]&16384)u[0]=u[14]&64?0:api.manualThrottle()}
  }
  if(k==='lnav'||k==='vnav')follow(k==='vnav')
  if(k==='sel'||k==='hold'||k==='flch'){
   const heading=u[17],alt=u[19];selected()
   if(k==='sel')u[17]=heading
   else{
    flch=k==='flch'
    u[19]=flch?alt||api.currentAlt():api.currentAlt()
    u[16]=flch?Math.sign(u[19]-s.y)*5:0
   }
  }
  if(k==='rtl'&&!u[13])document.querySelector('#rtl').click()
  if(k==='app'){
   const pad=api.spec.dest
   if(pad&&Math.hypot(f[0]-pad.e,f[2]+pad.n)<500&&!s.returning){
    if(u[13]||s.mode!==0)api.route(0)
    u[19]=pad.alt;u[16]=0
   }else document.querySelector('#land').click()
  }
  if(k==='toga'){
   if(s.done||f[31]===11)api.reset(0)
   if(u[14]&64){if(!api.autoActive())api.route(0);u[14]&=~16384;api.launch()}
   else{selected();u[19]=api.clampAlt(s.y+50);u[16]=5;flch=true}
  }
  if(k.endsWith('+')||k.endsWith('-')){
   const dir=k.endsWith('+')?1:-1,id=k.replace(/[+-]/g,'')
   if(id==='spd'){u[15]=clamp(u[15]+dir*5,0,s.large?185:90);u[14]|=32768}
   if(id==='hdg')u[17]=(u[17]+dir+360)%360
   if(id==='alt'){if(!u[19])u[19]=api.currentAlt();api.changeAlt(dir*(k.length===5?50:10))}
   if(id==='vs'){selected();flch=false;api.changeVs(dir*.5)}
   taps.add(id)
  }
  sync()
 }
 for(const [key,b] of Object.entries(keys))b.onclick=()=>command(key)
 const dials=[...node.querySelectorAll('.dial')]
 for(const d of dials){
  const id=d.dataset.dial
  d.onwheel=e=>{e.preventDefault();command(id+(e.deltaY<0?'+':'-').repeat(e.shiftKey&&id==='alt'?2:1))}
 }
 const levers=[...node.querySelectorAll('input')]
 levers.forEach((v,i)=>v.oninput=()=>{

  if(i||!(u[14]&16384)){
   if(api.autoActive())disconnect()
  }
  if(i){api.selectTilt(i);u[3+i]=+v.value}
  else {u[0]=v.value/100;if(u[0]>.02&&u[14]&64)api.launch()}
  sync()
 })
 node.dataset.tab=0
 function update(now){
  const ap=api.autoActive(),nav=api.navMode(),path=api.routePlan()
  const lnav=ap&&!!(path||u[13]||nav===2||s.mode<3),vnav=lnav&&!!path
  if(prior&&!ap&&!s.done){disc=true;cleared.delete('AUTOPILOT DISC')}
  if(ap){disc=false;remember()}
  prior=ap
  if(api.captured()||!u[16])flch=false
  const standby=!!(u[14]&64),at=ap&&!(u[14]&16384)&&!u[18]
  const alt=f[1]+api.spec.base,agl=s.y,stall=api.wingMin(),speed=s.v*3.6
  const gs=Math.hypot(f[3],f[5]),track=gs>.45?Math.atan2(f[3],-f[5])/R:s.h
  const warn=f[31]===11,protect=f[56]>>3&3
  const [east,south]=path?project(api.spec.dest,[f[0],f[2]]):[0,0]
  const cellX=Math.floor((east-grid.x0)/grid.cell),cellZ=Math.floor((south-grid.z0)/grid.cell)
  const peak=cellX>=0&&cellX<grid.cols&&cellZ>=0&&cellZ<grid.rows?grid.data[cellZ*grid.cols+cellX]:-1
  const low=path&&(u[19]+api.spec.base-path.peak<40||f[57]===5&&peak>0&&alt-peak<15)
  const roof=api.spec.dest?.id===3&&s.mode===0&&!s.returning&&!u[13]&&f[57]>=6
  const landing=ap&&(nav===3||roof||f[31]===6)
  msgs=[]
  if(disc)msgs.push(['AUTOPILOT DISC',RED])
  if(warn)msgs.push(['IMPACT  •  ROTORS OFF',RED])
  if(!warn&&!standby&&(protect||s.stall&&s.g1<45))msgs.push(['STALL PROTECT',RED])
  else if(!standby&&s.g1<20&&speed<stall*1.07&&!landing)msgs.push(['LOW AIRSPEED',A])
  if(low)msgs.push(['BLDG CLEARANCE',A])
  if(!at&&ap)msgs.push(['AUTOTHROTTLE OFF',A])
  if(roof)msgs.push(['ROOFTOP CAPTURE',C])
  if(lnav&&s.returning)msgs.push(['ROUND-TRIP LEG 2',C])
  if(u[18]||f[59]>0)msgs.push(['WINDMILL REGEN',C])
  if(standby||s.done||s.dwell)msgs.push([standby?'READY FOR TAKEOFF':s.dwell?'PAD DWELL':'LANDED',W])
  if(!ap)msgs.push(['AP OFF   /   MANUAL',W])
  if(!msgs.length)msgs.push([u[13]?'RETURN TO LAUNCH':landing?'LANDING':lnav?'ON ROUTE':'HEADING SELECT',C])
  cleared=new Set([...cleared].filter(k=>msgs.some(m=>m[0]===k)))
  const alarm=c=>msgs.some(([k,v])=>v===c&&!cleared.has(k))
  for(const [key,on] of Object.entries({warning:alarm(RED),caution:alarm(A),cmd:ap,fd,at,lnav,vnav,sel:ap&&!lnav&&!nav,app:landing,rtl:u[13],toga:ap&&f[31]===1&&!standby,hold:ap&&!lnav&&api.captured(),terr,flch}))lamp(key,on)
  lamp("hud",hud)
  for(let i=0;i<3;i++)lamp('tab'+i,i===tab)
  const range=ranges[zoom]
  if(keys.range.textContent!==range+' KM')keys.range.textContent=range+' KM'
  const hdg=api.compass(u[17])
  const values=[deg(u[15]),deg(hdg),(u[16]<0?'-':'+')+abs(u[16]).toFixed(1),String(u[19]?round(u[19]+(api.spec.dest&&(s.mode===0||u[13])?api.spec.base:0)):0).padStart(4,'0')]
  const selectedValues={spd:values[0],hdg:values[1]+'°',vs:values[2],alt:values[3]}
  for(const d of dials){
   const output=d.querySelector('output'),value=selectedValues[d.dataset.dial]
   if(output.value!==value)output.value=value
  }
  levers.forEach((input,i)=>{
   const n=i?(ap?s['g'+i]:u[3+i]):(at?(standby||s.done||s.dwell?0:api.manualThrottle()):u[0])*100
   if(!input.matches(':active')&&abs(input.value-n)>.05)input.value=n
   const value=round(n)+(i?'°':'%')
   if(input.nextSibling.textContent!==value)input.nextSibling.textContent=value
  })
  const mode=ap?'CMD':fd?'FD':'MAN'
  const lateral=!ap?'MAN':lnav?'LNAV':nav===1?'HOLD':nav===3?'APP':'HDG SEL'
  const vertical=!ap?'MAN':landing?'APP':vnav&&s.mode===0&&f[57]===5?flightLabel(f):vnav?'VNAV PTH':flch?'FLCH':u[16]?'V/S':'ALT'
  const data={api,s,f,u,ap,fd,at,mode,lateral,vertical,lnav,path,alt,agl,stall,speed,gs,track,hdg,range,terr,msgs,
   targetAlt:ap&&u[19]?u[19]+api.spec.base+(path?0:s.ground):null}
  const {yaw,pitch}=api.look
  if(node.dataset.look!==yaw+','+pitch){
   node.dataset.look=yaw+','+pitch
   node.style.setProperty('--dx',-yaw*.075+'px')
   node.style.setProperty('--dy',pitch*.08+'px')
  }
  if(hud)draw(combiner,0,0,projectHud,data)
  if(folded)return
  draw(displays.pfd,420,190,pfd,data)
  draw(displays.nd,418,190,nd,data)
  draw(displays.eicas,400,190,eicas,data)
 }
 return {update,reset,command}
}

let c
function draw(canvas,w,h,fn,data){
 const width=canvas.clientWidth,height=canvas.clientHeight
 if(!width||!height)return
 const overlay=!w,ratio=clamp(devicePixelRatio,overlay?1:1.5,2)
 const x=round(width*ratio),y=round(height*ratio)
 if(canvas.width!==x||canvas.height!==y){canvas.width=x;canvas.height=y}
 c=canvas.getContext('2d',{alpha:overlay})
 c.setTransform(x/(w||width),0,0,y/(h||height),0,0)
 if(overlay)c.clearRect(0,0,width,height)
 else box(0,0,w,h,'#07121d')
 c.save();fn(data,width,height);c.restore()
}
function box(x,y,w,h,color,edge){
 if(color){c.fillStyle=color;c.fillRect(x,y,w,h)}
 if(edge){c.strokeStyle=edge;c.lineWidth=1.35;c.strokeRect(x,y,w,h)}
}
function line(color,width,...pts){
 c.beginPath();c.moveTo(pts[0],pts[1])
 for(let i=2;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1])
 c.lineWidth=width;c.strokeStyle=color;c.stroke()
}
function arc(x,y,r,a,b,color,width=1.5){
 c.beginPath();c.arc(x,y,r,a*R,b*R);c.lineWidth=width;c.strokeStyle=color;c.stroke()
}
function txt(v,x,y,size=14,color=W,align='center'){
 c.fillStyle=color;c.font='bold '+size+'px "Consolas",monospace';c.textAlign=align;c.textBaseline='middle';c.fillText(v,x,y)
}
function clip(x,y,w,h){c.save();c.beginPath();c.rect(x,y,w,h);c.clip()}
const muted='#99b5c9',rule='#2a4358'
const distanceText=d=>d>=1000?(d/1000).toFixed(2)+' KM':round(d)+' M'
function flightPath(x,y,r,color){
 arc(x,y,r,0,360,color,2)
 for(const i of [-1,1])line(color,2,x+i*r,y,x+i*r*2.4,y)
 line(color,2,x,y-r,x,y-2*r)
}
function projectHud({api,s,f,alt,speed,agl,gs},w,h){
 const {camera,look}=api,mobile=w<760,k=mobile?.76:1
 const lens=h/2/Math.tan(camera.fov*R/2),mat=camera.matrixWorld.elements
 const top=w<=960?122:91,cx=w/2-look.yaw*.055,cy=h*(mobile?.36:.4)+look.pitch*.07
 const lime='#66ffa6',ink='#05271cb8',spread=Math.min(252,w*.344)
 c.lineJoin='round'
 c.shadowColor='#00190f';c.shadowBlur=2.6;c.shadowOffsetY=1
 const heading=Math.atan2(-mat[8],mat[10])/R
 const hdg=api.compass(heading)
 const step=mobile?4.6:7
 for(let i=-4;i<=4;i++){
  const a=5*(Math.round(hdg/5)+i),x=cx+step*(a-hdg)
  line(lime,1.5,x,top,x,top+(a%10?5:10))
  if(!(a%10)&&abs(x-cx)>40)txt(deg(a),x,top-10,mobile?12:14,lime)
 }
 box(cx-24,top-20,48,23,ink,lime);txt(deg(hdg)+'°',cx,top-8,16,lime)
 line(lime,1.6,cx-4,top+5,cx,top+10,cx+4,top+5)
 for(const i of [-1,1]){
  const x=cx+spread*i,b=mobile?27:35
  box(x-b,cy-15,2*b,30,ink,lime)
  txt(round(i<0?speed:alt),x,cy+1,mobile?19:22,lime)
  txt(i<0?'KM/H':'MSL M',x,cy-27,mobile?12:14,lime)
  if(i>0)txt('RA '+(agl<10?agl.toFixed(1):round(agl)),x,cy+29,mobile?12:14,lime)
  for(let j=-4;j<=4;j++){
   if(abs(j)<2)continue
   const a=x-i*(b+7)
   line(lime,1.5,a,cy+j*17,a-i*(j%2?5:10),cy+j*17)
  }
 }
 const pitch=Math.asin(clamp(-mat[9],-1,1))/R
 const roll=Math.atan2(mat[1],mat[5])
 const py=h/2+lens*Math.tan(pitch*R)
 c.save();c.translate(w/2,h/2);c.rotate(roll)
 for(let a=-85;a<=85;a+=5){
  if(abs(pitch-a)>24)continue
  const y=lens*Math.tan((pitch-a)*R)
  if(abs(h/2+y-cy)>(mobile?104:135))continue
  const len=(a===0?91:a%10?44:66)*k
  for(const i of [-1,1]){
   if(a<0)c.setLineDash([6,4])
   line(lime,a?1.5:2,i*22*k,y,i*len,y,i*len,y+Math.sign(a)*5)
   c.setLineDash([])
   if(a&&!(a%10))txt(a,i*(len+15),y,mobile?11:14,lime)
  }
 }
 c.restore()
 const dot=i=>mat[i]*f[3]+mat[i+1]*f[4]+mat[i+2]*f[5]
 const depth=-dot(8)
 let x=w/2,y=h/2
 if(gs>.5&&depth>.15){
  x+=clamp(lens*dot(0)/depth,-spread*.53,spread*.53)
  y=clamp(y-lens*dot(4)/depth,cy-113,cy+125)
 }else if(abs(s.vz)>.4)y=cy-Math.sign(s.vz)*90
 else y=clamp(py,cy-110,cy+110)
 flightPath(x,y,10*k,lime)
 const trip=s.trip
 if(!trip)return
 const target=api.projectTarget(trip),behind=target.z>1
 const px=(1+(behind?-target.x:target.x))*w/2,sy=(1-target.y)*h/2
 const tx=behind?(px<w/2?32:w-32):clamp(px,32,w-32)
 const ty=behind?cy+80:clamp(sy,top+52,h*(mobile?.56:.66))
 const r=mobile?10:13
 line(lime,2,tx-r,ty,tx,ty-r,tx+r,ty,tx,ty+r,tx-r,ty)
 if(behind||tx!==px||ty!==sy){
  c.save();c.translate(tx,ty);c.rotate(behind?(px<w/2?Math.PI:0):Math.atan2(sy-ty,px-tx))
  line(lime,2,r+4,-5,r+10,0,r+4,5);c.restore()
 }
 const label='DTG '+distanceText(trip.dist)
 const lx=clamp(tx,70,w-70),ly=mobile&&(tx<90||tx>w-90)&&abs(ty-cy)<95?cy-121:ty+(ty<cy&&ty>top+70?-27:27)
 box(lx-51,ly-10,102,20,ink);txt(label,lx,ly+1,mobile?12:14,lime)
}
function pfd({s,f,u,mode,ap,fd,at,lateral,vertical,hdg,alt,speed,track,gs,targetAlt,agl,api}){
 box(0,0,420,21,'#112334')
 ;[at?(s.g1>45?'THR':'SPD'):'MAN',lateral,vertical].forEach((v,i)=>txt(v,70+i*140,11,v.length>8?11:14,G))
 for(const x of [140,280])line(rule,1,x,2,x,18)
 const x=191,y=91
 clip(62,22,258,136)
 c.translate(x,y);c.rotate(-s.roll*R);c.translate(0,s.pitch*3)
 const gradient=c.createLinearGradient(0,-96,0,96)
 ;[[0,'#09549c'],[.498,'#65beeb'],[.502,'#866648'],[1,'#382f29']].forEach(([n,col])=>gradient.addColorStop(n,col))
 box(-400,-500,800,1000,gradient)
 line(W,1.5,-300,0,300,0)
 for(let a=-90;a<=90;a+=2.5){
  if(!a||abs(a-s.pitch)>36)continue
  const l=a%5?5:a%10?13:28
  line(W,1,-l,-a*3,l,-a*3)
  if(!(a%10)&&abs(a-s.pitch)<15)for(const i of [-1,1])txt(abs(a),i*41,-a*3,11)
 }
 c.restore()
 c.save();c.translate(x,y)
 for(let i=-60;i<=60;i+=10){
  c.save();c.rotate(i*R);line(W,1.5,0,-66,0,i%30?-61:-56);c.restore()
 }
 c.save();c.rotate(-s.roll*R);line(W,2,-4,-50,0,-56,4,-50,-4,-50);c.restore()
 for(const i of [-1,1]){
  const wing=[i*76,0,i*36,0,i*36,7]
  line(B,6,...wing);line(Y,3,...wing)
 }
 if(fd){
  const dx=clamp(f[68]*1.6,-55,55),dy=-clamp(f[69]*3,-38,38)
  line(M,3,dx,-36,dx,36);line(M,3,-55,dy,55,dy)
 }
 flightPath(clamp(delta(track-s.h)*3,-90,90),clamp((s.pitch-Math.atan2(s.vz,Math.max(.1,gs))/R)*3,-41,42),6,G)
 c.restore()
 for(const [left,value,step,target] of [[0,speed,10,ap?u[15]:null],[321,alt,20,targetAlt]]){
  clip(left,22,61,136)
  box(left,22,61,136,'#172b40')
  for(let i=-3;i<=3;i++){
   const n=(Math.round(value/step)+i)*step,z=y+(value-n)*25/step
   if((!left&&n<0)||z<46||z>134||abs(z-y)<20)continue
   txt(n,left+30,z,13)
   const edge=left||61
   line(W,1,edge,z,edge+(left?7:-7),z)
  }
  box(left,22,61,17,B);txt(target===null?'—':round(target),left+30,31,14,M)
  box(left+1,y-13,59,26,B,W);txt(round(value),left+31,y+1,20)
  box(left,141,61,17,B);txt(left?'MSL M':'KM/H',left+30,150,12,C)
  c.restore()
 }
 txt(mode,93,34,13,ap?G:W)
 box(146,137,90,20,'#071522eb');txt('RA '+(agl<10?agl.toFixed(1):round(agl)),191,148,14,agl<15?Y:W)
 for(let i=-5;i<=5;i++){
  const z=y-i*9
  line(muted,1,384,z,389,z)
  if(i%2)txt(abs(i),401,z,11)
 }
 line(G,2,418,y,385,y-clamp(s.vz*9,-48,48))
 txt(s.vz.toFixed(1),401,32,12,G);txt('M/S',401,150,11,muted)
 const h=api.compass(s.h)
 clip(85,159,212,31)
 for(let i=-6;i<=6;i++){
  const a=5*(Math.round(h/5)+i),dx=(a-h)*4,z=161+dx*dx/1400
  line(W,1,x+dx,z,x+dx,z+5)
  if(!(a%10)&&abs(dx)>35&&abs(dx)<93)txt(deg(a),x+dx,z+15,12)
 }
 box(x-21,163,42,24,B,W);txt(deg(h),x,176,17)
 c.restore()
 txt('GS '+round(gs*3.6),9,175,13,W,'left');txt('HDG '+deg(hdg),410,175,13,M,'right')
}
function nd({s,u,f,api,range,track,lnav,gs,path,terr,alt}){
 const d=api.spec.dest,trip=s.trip,x=209,y=165,r=133,k=r/(range*1000)
 const north=track*R,co=Math.cos(north),si=Math.sin(north)
 const point=([a,b])=>[x+k*((a-f[0])*co+(b-f[2])*si),y+k*((b-f[2])*co-(a-f[0])*si)]
 const map=d
 const [X,Z]=map?project(d||{},[f[0],f[2]]):[0,0]
 const q=d?.id===3?.002321:1.79207*R
 const cg=Math.cos(north-q),sg=Math.sin(north-q)
 clip(0,28,418,162)
 if(terr&&map){
  const {x0,z0,cell,cols,rows,data}=grid,n=Math.ceil(range*15)
  const cx=Math.floor((X-x0)/cell),cz=Math.floor((Z-z0)/cell),size=clamp(cell*k*.64,1.5,9)
  for(let j=Math.max(0,cz-n);j<Math.min(rows,cz+n+1);j++)for(let i=Math.max(0,cx-n);i<Math.min(cols,cx+n+1);i++){
   const h=data[i+j*cols]
   if(h<=0)continue
   const a=x0+(i+.5)*cell-X,b=z0+(j+.5)*cell-Z
   const px=x+k*(a*cg+b*sg),py=y+k*(b*cg-a*sg)
   if(px<0||px>418||py<28||py>190||Math.hypot(px-x,py-y)>r-8)continue
   const color=h>=alt?'#fa6358':h>=alt-60?'#ffac29':h>=alt-160?'#36bf68':'#146340'
   const sub=clamp(Math.floor(cell*k/6),1,5),step=cell*k/sub,sz=sub>1?step*.63:size
   for(let a=0;a<sub;a++)for(let b=0;b<sub;b++){
    const da=(a-(sub-1)*.5)*step,db=(b-(sub-1)*.5)*step
    box(px+da*cg+db*sg-sz/2,py+db*cg-da*sg-sz/2,sz,sz,color)
   }
  }
 }
 for(let i=1;i<=4;i++){
  c.setLineDash(i===4?[]:[5,4]);arc(x,y,r*i/4,180,360,i===4?W:'#a6bcc7',1)
 }
 c.setLineDash([])
 for(let i=-18;i<=18;i++){
  const h=api.compass(track),v=Math.floor(h/5)*5+i*5
  c.save();c.translate(x,y);c.rotate((v-h)*R)
  line(W,1.5,0,-r,0,-r+(v%10?5:10))
  if(!(v%20)){box(-11,-r+12,22,12,'#07121de6');txt(deg(v),0,-r+18,11)}
  c.restore()
 }
 line('#cccccc',1,x,y,x,32)
 const star=([px,py])=>{
  const pts=[]
  for(let i=0;i<=8;i++){const a=i*Math.PI/4,z=i%2?3:10;pts.push(px+Math.sin(a)*z,py-Math.cos(a)*z)}
  line(M,2,...pts)
 }
 if(lnav&&path&&s.mode===0&&!u[13]){
  const route=chart(path,f,s.returning)
  for(const pts of route.lines)line(M,2.8,...pts.map(point).flat())
  for(const [a,b,radius] of route.rings){
   c.strokeStyle=M;c.lineWidth=3;c.beginPath()
   c.arc(...point([a,b]),k*radius,0,2*Math.PI);c.stroke()
  }
  route.fixes.map(point).forEach(star)
  for(const [x,z,name] of route.labels||[]){
   const [px,py]=point([x,z])
   txt(name,px,py+16,12,W)
  }
 }else if(lnav&&trip){
  const points=(path?[path.from,path.via,path.to]:[[f[0],f[2]],[trip.east,-trip.north]]).map(point)
  line(M,3,...points.flat());points.forEach(star)
 }else{
  const dir=delta(u[17]-track)*R
  c.setLineDash([7,5]);line(M,2,x,y,x+r*Math.sin(dir),y-r*Math.cos(dir));c.setLineDash([])
 }
 line(B,6,x-9,y+8,x,y-15,x+9,y+8,x-9,y+8)
 line(W,2.6,x-9,y+8,x,y-15,x+9,y+8,x-9,y+8)
 c.restore()
 const name=trip?.name||api.spec.icao
 box(0,0,418,25,'#112334')
 txt(name,9,13,14,trip?M:C,'left')
 txt('TRK '+deg(api.compass(track))+'°',209,13,14,G)
 txt('GS '+round(gs*3.6)+' KM/H',409,13,13,W,'right')
 txt('DTG',8,42,11,muted,'left');txt(trip?distanceText(trip.dist):'—',8,58,14,W,'left')
 txt('ETE',8,81,11,muted,'left');txt(trip?.ete||'—',8,97,14,W,'left')
 txt('ΔALT',410,42,11,muted,'right')
 txt(trip?(trip.delta>0?'+':'')+round(trip.delta)+' M':'—',410,58,14,W,'right')
 txt(terr?map?'PLATEAU':'NO DATA':'TERR OFF',410,81,12,terr&&map?G:A,'right')
 if(terr&&map)txt('2025',410,97,12,muted,'right')
 if(path?.directFlight)txt('DIRECT',8,177,12,M,'left')
 if(path?.legs&&path.unknown)txt('NO GRID',410,177,12,A,'right')
 else if(path)txt('MAX '+path.peak+' M',410,177,12,path.peak>alt?A:C,'right')
}
function eicas({s,u,f,msgs}){
 const rpmMax=s.large?389/(.3302*5.2)*60/(2*Math.PI):8360
 box(0,0,400,22,'#112334')
 txt(s.large?'V3-500  500 KG':'LAMBDA V3  7 KG',8,12,14,C,'left')
 txt('RPM %   /   N',264,12,12,muted,'right')
 for(let i=0;i<8;i++){
  const x=36+i%4*67,y=33+53*(i>>2),rpm=f[40+i],mode=f[48+i],power=rpm/rpmMax
  const status=[rpm>1?'DECEL':'STOP','THR','REGEN','WIND','SYNC'][mode]
  const col=mode===1||mode===4?G:mode?A:muted
  txt(ids[i],x,y,12,inner.includes(i)?C:W)
  box(x-27,y+8,54,4,rule);box(x-27,y+8,54*clamp(power,0,1),4,col)
  txt(round(power*100)+'%',x-15,y+21,12,col)
  txt(status,x+13,y+21,10,col)
  txt(f[60+i].toFixed(1)+' N',x,y+35,12)
 }
 line(rule,1,271,4,271,159)
 txt('SYSTEMS',335,12,13,C)
 const thrust=f[26]
 ;[['THR',abs(thrust)>=1000?(thrust/1000).toFixed(2)+' kN':thrust.toFixed(1)+' N'],['PWR',(f[27]/1000).toFixed(2)+' kW'],['USE',f[28].toFixed(1)+' Wh'],['FLAP',[0,20,40,65][u[14]>>8&3]+'°']].forEach(([label,value],i)=>{
  txt(label,279,36+i*22,12,muted,'left');txt(value,394,36+i*22,13,W,'right')
 })
 txt('GEAR  3-GRN',336,126,13,G)
 for(const x of [306,336,366])box(x-8,140,16,6,G)
 for(let i=0;i<2;i++){
  const x=9+i*133,value=i?s.g2:s.g1
  txt(i?'G2 OUT':'G1 IN',x,140,13,i?W:C,'left');txt(value.toFixed(1)+'°',x+118,140,14,G,'right')
  box(x,151,118,4,rule);box(x,151,118*clamp(value/90,0,1),4,G)
  for(let j=0;j<=4;j++)box(x+29*j,150,1,7,W)
 }
 box(0,163,400,27,'#112334');txt('EICAS',9,177,12,muted,'left')
 msgs.slice(0,2).forEach(([v,col],i)=>txt(v,62+i*170,177,12,col,'left'))
}

