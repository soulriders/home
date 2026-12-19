import {translateUI} from './strings.js'
const lang = new URLSearchParams(location.search).get('lang')
document.documentElement.lang = ['en','ja'].includes(lang) ? lang : 'ko'
document.querySelector('#loop').textContent=translateUI('운항 루프')
window.addEventListener('keydown',e=>{
 if(e.key==='Escape' && !document.querySelector('#mapConfig').open && window.parent!==window){
  e.preventDefault()
  window.parent.postMessage({ type: 'rcv-sim-close' }, window.location.origin)
 }
},true)
if(lang==='en'||lang==='ja'){
 const en=lang==='en'
 const labels=(query,words)=>document.querySelectorAll(query).forEach((el,i)=>el.textContent=words[i])
 labels('#scene option',en?['Shonan Coast · Ofuna','Tokyo Midtown · Disneyland']:['湘南海岸・大船','東京ミッドタウン・ディズニーランド'])
 labels('#demo',[en?'Fly from start':'最初から自動飛行'])
 labels('#source option:nth-child(-n+2)',['Esri '+(en?'Satellite':'衛星')+' + PLATEAU 3D','GSI '+(en?'Imagery':'航空写真')+' + PLATEAU 3D'])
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

const mapStrings={
 attribution:['출처','Attribution','出典'],providers:['데이터 제공','Data provided by','データ提供'],
 key:['API 키','API Key','APIキー'],
 title:['3D 지도 설정','3D map settings','3D マップ設定'],
 info:['사용할 서비스의 키를 입력하세요. 이 브라우저에 저장되므로 공용 기기에서는 사용 후 삭제하세요. 서비스 이용료가 발생할 수 있습니다.',
  'Enter a credential for one service. It stays in this browser. On shared devices, delete it after use. Provider charges may apply.',
  '利用するサービスの認証情報を入力してください。このブラウザに保存されます。共用端末では使用後に削除してください。利用料が発生する場合があります。'],
 ion:['Cesium ion 토큰','Cesium ion token','Cesium ion トークン'],
 google:['Google Map Tiles API 키','Google Map Tiles API key','Google Map Tiles API キー'],
 link:['토큰 관리 ↗','Manage tokens ↗','トークン管理 ↗'],
 remove:['삭제','Delete','削除'],apply:['적용','Apply','適用'],cancel:['닫기','Close','閉じる'],
 saved:['저장됨 · 다시 입력하면 교체','Saved · enter a new value to replace','保存済み・再入力で変更'],
 missing:['먼저 값을 입력하세요.','Enter a value first.','認証情報を入力してください。'],
 deleted:['삭제했습니다.','Deleted.','削除しました。'],
 storage:['브라우저 저장소를 사용할 수 없습니다.','Browser storage is unavailable.','ブラウザの保存領域を利用できません。'],
 loading:['3D 지도를 불러오는 중…','Loading 3D map…','3D マップを読み込み中…'],
 active:['서버 자동 연동 중','Server active','サーバー連携中'],
 limited:['서버 사용 중지 · 개인 토큰 사용 가능','Server inactive · Personal tokens available','サーバー利用停止中・個人トークンは利用可能'],
 stored:['브라우저에 저장됨','Saved in this browser','ブラウザに保存済み'],
 tokenError:['토큰 인증 실패','Token authentication failed','トークン認証失敗'],
 keyError:['API 키 인증 실패','API key authentication failed','API キー認証失敗'],
 timeout:['3D 지도 연결 시간 초과','3D map connection timed out','3D マップへの接続がタイムアウトしました'],
 error:['3D 지도 연결 실패','3D map connection failed','3D マップに接続できません'],
 restored:['이전 지도로 복귀','Previous map restored','元の地図に戻りました']
}
export const mapText=k=>mapStrings[k][lang==='en'?1:lang==='ja'?2:0]
for(const node of document.querySelectorAll('[data-map]'))node.textContent=mapText(node.dataset.map)
