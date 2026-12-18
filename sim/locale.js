import {translateUI} from './strings.js'
const lang = new URLSearchParams(location.search).get('lang')
document.documentElement.lang = ['en','ja'].includes(lang) ? lang : 'ko'
const notices = {
 ko: '체험용 시뮬레이션입니다. 실제 비행이나 인증 성능을 나타내지 않습니다.',
 en: 'Simulation only. This demo does not represent real flight or certified performance.',
 ja: '体験用シミュレーションです。実際の飛行や認証性能を示すものではありません。'
}
document.querySelector('footer').textContent = notices[document.documentElement.lang]
window.addEventListener('keydown',e=>{
 if(e.key==='Escape' && window.parent!==window){
  e.preventDefault()
  window.parent.postMessage({ type: 'rcv-sim-close' }, window.location.origin)
 }
},true)
if(lang==='en'||lang==='ja'){
 const en=lang==='en'
 const labels=(query,words)=>document.querySelectorAll(query).forEach((el,i)=>el.textContent=words[i])
 labels('#scene option',en?['Shonan Coast · Ofuna','Tokyo Midtown · Disneyland']:['湘南海岸・大船','東京ミッドタウン・ディズニーランド'])
 labels('#demo',[en?'Fly from start':'最初から自動飛行'])
 labels('#source option',['Esri '+(en?'Satellite':'衛星')+' + PLATEAU 3D','GSI '+(en?'Imagery':'航空写真')+' + PLATEAU 3D'])
 labels('#cams button',en?['Follow','Cockpit','FPV','Tower','Orbit','Wide']:['追尾','操縦席','FPV','管制塔','旋回','全景'])
 labels('#cruise button',en?['4 rotors','Split','All 8 rotors']:['4軸','分割','全8軸'])
 labels('#modes button',en?['Auto','','','Manual','AP']:['自動','','','手動','AP'])
 labels('#actions button',en?['Takeoff','Return','Land','Level','Glide']:['離陸','帰還','着陸','水平','滑空'])
 labels('#hudControls button',en?['Instruments','Clean view']:['計器','画面整理'])
 const prefix=(q,values)=>document.querySelectorAll(q).forEach((el,i)=>el.firstChild.nodeValue=values[i]+' ')
 prefix('#gauges label',en?['Airspeed','Altitude','Vertical']:['対気速度','高度','昇降率'])
 prefix('.angles label',en?['Pitch','Roll','Heading']:['ピッチ','ロール','方位'])
 labels('.tilt label',en?['G1 Inner','G2 Outer']:['G1 内側','G2 外側'])
 labels('#link button',en?['Link','G1','G2']:['連動','G1','G2'])
 labels('#switches button',en?['FC','Tilt','Wind','Gear','Stall']:['FC','チルト','風','接地','失速'])
 prefix('.power span',en?['Thrust','Power']:['推力','電力'])
 labels('#fold,#keyToggle',en?['Panel','Keys']:['パネル','キー'])
 document.querySelector('#full').title=en?'Fullscreen (F)':'全画面 (F)'
}

if(lang==='en'||lang==='ja'){
 const nodes=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
 while(nodes.nextNode()){
  const node=nodes.currentNode
  if(/[가-힣]/.test(node.data))node.data=translateUI(node.data)
 }
 for(const el of document.querySelectorAll('[aria-label],[title]')){
  for(const attr of ['aria-label','title']){
   if(el.hasAttribute(attr))el.setAttribute(attr,translateUI(el.getAttribute(attr)))
  }
 }
}
