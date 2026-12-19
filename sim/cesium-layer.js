import * as T from './vendor/three.module.min.js'
import {mapText} from './locale.js'

const base='https://cdn.jsdelivr.net/npm/cesium@1.124.0/Build/Cesium/'
const storage={cesium:'rcv.cesium.ion.token',google:'rcv.google.tiles.key'}
let library,firstIon=true
// TaskProcessor usually passes an existing blob. Only bridge direct CDN URLs.
function installWorkerBridge(){
 const NativeWorker=window.Worker
 class MapWorker extends NativeWorker{
  constructor(script,options){
   const url=new URL(script,document.baseURI).href
   if(!url.startsWith(base)){super(script,options);return}
   const path=JSON.stringify(url)
   const code=options?.type==='module'?'import '+path+';':'importScripts('+path+');'
   const blob=URL.createObjectURL(new Blob([code],{type:'application/javascript'}))
   try{super(blob,options)}finally{URL.revokeObjectURL(blob)}
  }
 }
 window.Worker=MapWorker
 return ()=>{if(window.Worker===MapWorker)window.Worker=NativeWorker}
}

function asset(tag,url){
 return new Promise((resolve,reject)=>{
  const el=document.createElement(tag)
  if(tag==='script'){
   el.crossOrigin='anonymous'
   el.integrity='sha384-5oazsHA45lZs9jgvxUv40qbMATfjwmtR/wQePfqDAeIDIhGmSK2V0gpRoCpZVBzJ'
   el.src=base+url
  }else{
   el.rel='stylesheet';el.href=base+url
  }
  el.onload=resolve
  el.onerror=()=>{el.remove();reject(new Error('Map library unavailable'))}
  document.head.append(el)
 })
}
function loadCesium(){
 window.CESIUM_BASE_URL=base
 return library??=Promise.all([asset('link','Widgets/widgets.css'),asset('script','Cesium.js')])
  .then(()=>window.Cesium).catch(err=>{library=null;throw err})
}
// Keep optional endpoint failures off the page console and parse root JSON off-thread.
function proxyJson(path){
 return new Promise((resolve,reject)=>{
  const js=`onmessage=async({data:url})=>{
   try{
    const r=await fetch(url,{mode:'same-origin',cache:'no-store',redirect:'error'})
    postMessage({statusCode:r.status,data:r.ok?await r.json():null})
   }catch{postMessage({statusCode:0})}
  }`
  const url=URL.createObjectURL(new Blob([js],{type:'application/javascript'}))
  let worker
  try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
  const timer=setTimeout(()=>finish({statusCode:408}),15000)
  function finish({statusCode,data}){
   clearTimeout(timer)
   worker.terminate()
   if(data)resolve(data)
   else reject({statusCode})
  }
  worker.onmessage=e=>finish(e.data)
  worker.onerror=e=>{e.preventDefault();finish({statusCode:0})}
  worker.postMessage(new URL(path,location.origin).href)
 })
}

function serverTiles(C){
 const root=new URL('/api/cesium-ion/root',location.origin).href
 // Cesium clones the root resource twice. Keep its URL for relative child requests.
 class ServerRoot extends C.Resource{
  clone(result){return super.clone(result??new ServerRoot({url:root}))}
  fetchJson(options){return this.url===root?proxyJson(root):super.fetchJson(options)}
 }
 return C.Cesium3DTileset.fromUrl(new ServerRoot({url:root}),{showCreditsOnScreen:true})
}

async function tiles(C,mode,value){
 if(mode==='cesium'&&!value)return serverTiles(C)
 if(mode==='google'){
  const url='https://tile.googleapis.com/v1/3dtiles/root.json?key='+encodeURIComponent(value)
  return C.Cesium3DTileset.fromUrl(url,{showCreditsOnScreen:false})
 }
 C.Ion.defaultAccessToken=value
 // In 1.124 the factory caches the ion endpoint by asset ID, even on rejection.
 // Subsequent activations must request the endpoint for the current credential.
 if(firstIon){
  firstIon=false
  return C.createGooglePhotorealistic3DTileset({onlyUsingWithGoogleGeocoder:true})
 }
 return C.Cesium3DTileset.fromIonAssetId(2275207,{accessToken:value,showCreditsOnScreen:true})
}

export function syncCamera(viewer,camera,env){
 const C=window.Cesium,cam=viewer.camera
 // frame is ECEF -> east/up/south. Keep both translations in double precision.
 const toEarth=env.frame.clone().invert().multiply(env.geo.matrixWorld.clone().invert())
 const pose=toEarth.multiply(camera.matrixWorld)
 const vector=v=>new C.Cartesian3(v.x,v.y,v.z)
 const position=new T.Vector3().setFromMatrixPosition(pose)
 const direction=new T.Vector3(0,0,-1).transformDirection(pose)
 const up=new T.Vector3(0,1,0).transformDirection(pose)
 const aspect=camera.aspect,vertical=camera.fov*Math.PI/180
 cam.frustum.aspectRatio=aspect
 cam.frustum.fov=aspect>=1?2*Math.atan(Math.tan(vertical/2)*aspect):vertical
 cam.frustum.near=camera.near
 cam.setView({destination:vector(position),orientation:{direction:vector(direction),up:vector(up)}})
}

export function createMapLayer({scene,renderer,sky,environment}){
 const $=id=>document.getElementById(id)
 const source=$('source'),container=$('cesium'),credit=$('credit'),notice=$('notice')
 const dialog=$('mapConfig'),status=$('mapStatus')
 const original={background:scene.background,fog:scene.fog,color:renderer.getClearColor(new T.Color()),alpha:renderer.getClearAlpha()}
 let raster='gsi',mode=raster,viewer,tileset,revision=0,timeout,noticeTimer
 let server='',uninstallWorker
 const ionOption=source.querySelector('[value="cesium"]')
 function updateServer(){
  ionOption.disabled=server==='limited'&&!saved('cesium')
  $('mapInfo').textContent=(server?mapText(server)+' · ':'')+mapText('info')
 }
 function limitReached(){
  server='limited'
  updateServer()
  raster='gsi'
  restore()
 }
 function message(text='',duration=0){
  clearTimeout(noticeTimer)
  notice.textContent=text
  if(duration)noticeTimer=setTimeout(()=>{if(notice.textContent===text)notice.textContent=''},duration)
 }
 function overlay(active){
  environment().worldGroup.visible=!active
  sky.visible=!active
  scene.fog=active?null:original.fog
  scene.background=active?null:original.background
  if(active)renderer.setClearColor(0x000000,0)
  else renderer.setClearColor(original.color,original.alpha)
 }
 function release(){
  clearTimeout(timeout)
  if(viewer&&!viewer.isDestroyed())viewer.destroy()
  uninstallWorker?.();uninstallWorker=null
  viewer=tileset=null
  if(window.Cesium)window.Cesium.Ion.defaultAccessToken=undefined
  container.replaceChildren();container.hidden=true
  credit.classList.remove('liveMap');credit.replaceChildren()
  overlay(false)
 }
 function restore(reason){
  if(reason)raster='gsi'
  ++revision
  release()
  source.value=mode=raster
  environment().setRaster(raster)
  message(reason?reason+' · '+mapText('restored'):'',6500)
 }
 function createViewer(C){
  const brand=document.createElement('span'),attribution=document.createElement('div')
  brand.id='mapBrand';brand.textContent='Google Maps'
  credit.replaceChildren(brand,attribution)
  credit.classList.add('liveMap')
  container.hidden=false
  const v=new C.Viewer(container,{
   globe:false,baseLayer:false,skyAtmosphere:new C.SkyAtmosphere(),
   animation:false,timeline:false,geocoder:false,baseLayerPicker:false,sceneModePicker:false,
   homeButton:false,helpButton:false,navigationHelpButton:false,navigationInstructionsInitiallyVisible:false,
   fullscreenButton:false,vrButton:false,infoBox:false,selectionIndicator:false,projectionPicker:false,
   useDefaultRenderLoop:false,showRenderLoopErrors:false,scene3DOnly:true,
   creditContainer:attribution,creditViewport:$('view')
  })
  attribution.querySelector('.cesium-credit-expand-link').textContent=mapText('attribution')
  $('view').querySelector('.cesium-credit-lightbox-title').textContent=mapText('providers')
  const s=v.scene
  s.screenSpaceCameraController.enableInputs=false
  s.backgroundColor=C.Color.fromCssColorString('#a8d6ee')
  s.fog.enabled=false
  return v
 }
 async function select(next,value,justSaved=false){
  const id=++revision
  release()
  source.value=mode=next
  const prefix=justSaved?mapText('stored')+' · ':''
  message(prefix+mapText('loading'))
  timeout=setTimeout(()=>{if(id===revision)restore(prefix+mapText('timeout'))},30000)
  try{
   const C=await loadCesium()
   if(id!==revision)return
   uninstallWorker=installWorkerBridge()
   viewer=createViewer(C)
   overlay(true)
   const set=await tiles(C,next,value)
   if(id!==revision){set.destroy();return}
   // Only the root request gates activation. Streaming LODs can fail independently.
   tileset=viewer.scene.primitives.add(set)
   // Without a listener Cesium logs the full resource URL, including query credentials.
   set.tileFailed.addEventListener(()=>{})
   clearTimeout(timeout)
   message(justSaved?mapText('stored'):'',3500)
  }catch(err){
   if(id!==revision)return
   const code=err?.statusCode
   if(next==='cesium'&&!value&&code===429){limitReached();return}
   const reason=code===401||code===403
    ?mapText(next==='cesium'?'tokenError':'keyError')
    :mapText(code===408||code===504?'timeout':'error')
   restore(prefix+reason+(Number.isInteger(code)&&code>0?' ('+code+')':''))
  }
 }
 function saved(key){
  try{return localStorage.getItem(storage[key])||''}catch{return ''}
 }
 function fields(section){
  const key=section.dataset.provider,input=section.querySelector('input')
  return {key,input}
 }
 function refresh(section){
  const {key,input}=fields(section)
  input.value=''
  input.placeholder=saved(key)?mapText('saved'):''
 }
 function configure(requested){
  status.textContent=''
  dialog.querySelectorAll('section').forEach(refresh)
  dialog.showModal()
  dialog.querySelector('[data-provider="'+requested+'"] input')?.focus()
 }
 for(const section of dialog.querySelectorAll('section')){
  const {key,input}=fields(section)
  const apply=section.querySelector('[data-apply]')
  apply.onclick=()=>{
   const value=input.value.trim()||saved(key)
   if(!value){status.textContent=mapText('missing');input.focus();return}
   try{localStorage.setItem(storage[key],value)}
   catch{status.textContent=mapText('storage');return}
   dialog.close()
   updateServer()
   select(key,value,true)
  }
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)apply.click()}
  section.querySelector('[data-delete]').onclick=()=>{
   const hadKey=!!saved(key)
   try{localStorage.removeItem(storage[key])}
   catch{status.textContent=mapText('storage');return}
   updateServer()
   if(mode===key&&hadKey)restore()
   refresh(section);status.textContent=mapText('deleted')
  }
 }
 dialog.onclose=()=>{
  dialog.querySelectorAll('input').forEach(el=>el.value='')
  source.value=mode
 }
 $('config').onclick=()=>configure(mode in storage?mode:'cesium')
 $('mapCancel').onclick=()=>dialog.close()
 source.value=raster
 const serverReady=proxyJson('/api/cesium-ion/status').then(data=>{
  if(data.configured!==true)return
  server=data.active===true&&data.remaining>0?'active':'limited'
  updateServer()
 },()=>{}) // An undeployed proxy leaves personal credentials and raster modes available.
 source.onchange=async()=>{
  const next=source.value
  if(next==='esri'||next==='gsi'){raster=next;restore();return}
  if(next==='cesium'){
   // Reuse the startup check even if the user selects ion before it finishes.
   const id=++revision
   await serverReady
   if(id!==revision)return
   if(server==='active'){select(next,'');return}
   if(ionOption.disabled){limitReached();return}
  }
  const value=saved(next)
  if(!value){
   if(viewer||mode!==raster)restore()
   configure(next)
  }else select(next,value)
 }
 return {
  get viewer(){return viewer},
  get tileset(){return tileset},
  siteChanged(){
   environment().setRaster(raster)
   overlay(!!viewer)
  },
  render(camera){
   if(!viewer)return
   try{
    viewer.resize()
    syncCamera(viewer,camera,environment())
    viewer.render()
   }catch{if(!tileset)restore(mapText('error'))}
  },
  destroy(){
   ++revision;clearTimeout(noticeTimer);release()
  }
 }
}
