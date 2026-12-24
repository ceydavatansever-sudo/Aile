// Ailem 8.3: authenticated, short-lived, encrypted signalling; media is WebRTC.
// Calls require both devices to remain open and the updated Worker. No TURN yet.
const CALL_LIFETIME=75000, CALL_WAIT=50000;
let callState=null,callPollTimer=null,callPollEpoch=0,callCursor=0,callAvailable=null,callInstance='';
// Explicit, local permission checks. Never capture at page load or upload test media.
let mediaPermissionProbe=null;
let mediaPermissionSummary='';
const mediaPermissionResults={audio:null,video:null};
function mediaPermissionError(error){
 const n=error?.name;
 if(n==='NotAllowedError'||n==='PermissionDeniedError'||n==='SecurityError')return {state:'warn',label:'İzin verilmedi',detail:'İzin verilmedi veya sistem erişimi engelliyor. Tekrar izin iste. İzin penceresi hiç açılmıyorsa cihazın uygulama izinleri gerekir.'};
 if(n==='NotFoundError'||n==='DevicesNotFoundError')return {state:'bad',label:'Cihaz bulunamadı',detail:'Kamera veya mikrofon bulunamadı. Cihazının bunları desteklediğini kontrol et.'};
 if(n==='NotReadableError'||n==='TrackStartError'||n==='AbortError')return {state:'warn',label:'Açılamadı',detail:'Kamera veya mikrofon kullanılamıyor ('+n+'). Başka bir uygulama kullanıyor ya da sistem erişimi kapalı olabilir.'};
 if(n==='NotSupportedError')return {state:'bad',label:'Desteklenmiyor',detail:'Bu ortamda kamera/mikrofon erişimi desteklenmiyor. Uygulamayı güncel bir cihazda aç.'};
 if(n==='OverconstrainedError'||n==='ConstraintNotSatisfiedError')return {state:'warn',label:'Kamera ayarı uygun değil',detail:'İzinler bölümünde kamerayı ayrı test et. Görüntü kalitesini otomatik seç.'};
 return {state:'warn',label:'Test başarısız',detail:'Kamera veya mikrofon açılamadı. İzinleri yeniden kontrol et.'};
}
async function probeMediaPermission(kind){
 if(!['audio','video','both'].includes(kind)||!user||!vaultKey||locking)return;
 if(mediaPermissionProbe||callState||recording)return;
 const kinds=kind==='both'?['audio','video']:[kind];
 const probe={kind,owner:user,config:vaultConfig};mediaPermissionProbe=probe;mediaPermissionSummary='İzin penceresi bekleniyor… Açılırsa izin ver.';
 const refresh=()=>{if(view==='permissions')refreshFamilyPanel()};
 refresh();
 let stream;
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw Object.assign(new Error('Media unavailable'),{name:'NotSupportedError'});
  stream=await navigator.mediaDevices.getUserMedia({audio:kinds.includes('audio'),video:kinds.includes('video')});
  if(mediaPermissionProbe!==probe||user!==probe.owner||vaultConfig!==probe.config||locking)return;
  for(const k of kinds){
   const ready=stream.getTracks().some(t=>t.kind===k&&t.readyState==='live');
   mediaPermissionResults[k]=ready?{state:'ok',label:'Test başarılı',detail:'Erişim başarılı. Test bitti, cihaz kapatıldı.'}:{state:'warn',label:'Açılamadı',detail:'Etkin '+(k==='audio'?'mikrofon':'kamera')+' bulunamadı.'};
  }
  mediaPermissionSummary=kinds.every(k=>mediaPermissionResults[k].state==='ok')?'İzin testi başarılı. Artık aramayı deneyebilirsin.':'Bir cihaz kullanılamadı. Aşağıdaki sonuçları kontrol et.';
 }catch(error){
  if(mediaPermissionProbe!==probe||user!==probe.owner||vaultConfig!==probe.config||locking)return;
  const result=mediaPermissionError(error);
  // A combined failure does not prove that both individual permissions were denied.
  if(kinds.length===1)mediaPermissionResults[kind]=result;
  else for(const k of kinds)mediaPermissionResults[k]={state:'warn',label:'Ayrı test et',detail:'Birleşik test başarısız. Bu izni tek başına dene.'};
  mediaPermissionSummary=result.detail+(kinds.length===2?' Kamerayı ve mikrofonu ayrı ayrı dene.':'');
 }finally{
  // Always stop every returned track, even after navigation, lock or partial success.
  if(stream)for(const track of stream.getTracks())try{track.stop()}catch{}
  if(mediaPermissionProbe===probe){mediaPermissionProbe=null;if(user===probe.owner&&vaultConfig===probe.config&&!locking)refresh()}
 }
}
// Feature detection only. No credentials, no device fingerprint sent anywhere.
function deviceCapabilities(w=window,n=navigator){
 return {secure:w.isSecureContext===true,storage:!!w.indexedDB,crypto:!!w.crypto?.subtle,
  cameraMic:typeof n.mediaDevices?.getUserMedia==='function',rtc:typeof w.RTCPeerConnection==='function',
  record:typeof w.MediaRecorder==='function',share:typeof n.share==='function',clipboard:typeof n.clipboard?.writeText==='function'}
}
function deviceCapabilityPanel(){
 const cap=deviceCapabilities(),box=el('section',undefined,'device-capability-panel');
 box.append(el('h3','Cihaz uyumluluğu'),el('p','Bu kontrol izin istemez; sadece cihazın sunduğu tarayıcı özelliklerini gösterir.','panel-help'));
 const entries=[['secure','Güvenli bağlantı'],['storage','Yerel depolama API’si'],['crypto','Şifreleme API’si'],['cameraMic','Kamera ve mikrofon API’si'],['rtc','Sesli / görüntülü arama altyapısı'],['record','Ses kaydı API’si'],['share','Sistem paylaşımı'],['clipboard','Panoya kopyalama API’si']];
 for(const [k,label] of entries){const row=el('div',undefined,'device-capability-row');row.append(el('span',label),el('span',cap[k]?'Mevcut':'Yok','compat-badge '+(cap[k]?'compat-ok':'compat-warn')));box.append(row)}
 box.append(el('small','“Mevcut” görünmesi izin verildiği veya cihazın gerçekten çalıştığı anlamına gelmez. Kamera/mikrofon testini yukarıdaki düğmelerden yap.','panel-help'));
 return box
}

function permissionsPanel(){
 if(!user||!vaultKey)return login();
 view='permissions';header();
 const panel=el('div',undefined,'family-section permission-panel');
 panel.append(sectionTop('🔐','İzinler'),el('p','Sesli ve görüntülü arama için gerekli izinleri buradan açıp test edebilirsin.','panel-help'));
 const native=nativeInfo();if(native?.platform==='android'){if(newerVersion('8.4.3',native.version))panel.append(el('p','Android cihaz paketin '+native.version+'. Mikrofon açılamıyorsa 8.4.3 mikrofon onarım paketini dene. Eski Ailem’i silme.','invite-banner invite-warning'),tinyButton('Android mikrofon onarım paketini kontrol et',()=>checkUpdates()));else panel.append(el('small','Android '+native.version+': üstteki yerel Mikrofon düğmesinden Android iznini ve görüşme mikrofonunu da test edebilirsin.','panel-help'));}
 const both=tinyButton('Kamera ve mikrofona izin iste',()=>probeMediaPermission('both'),'permission-main');
 const status=el('p','','permission-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const cards=el('div',undefined,'permission-cards'),items={};
 for(const [key,icon,label,detail] of [['audio','🎙️','Mikrofon','Sesli ve görüntülü aramalar'],['video','📷','Kamera','Görüntülü aramalar']]){
  const card=el('article',undefined,'permission-card'),top=el('div',undefined,'permission-card-top'),name=el('strong',icon+' '+label),badge=el('span','','compat-badge'),info=el('p',detail,'permission-purpose'),result=el('small','','permission-result');
  const button=tinyButton(label+' izni iste / test et',()=>probeMediaPermission(key));
  top.append(name,badge);card.append(top,info,button,result);cards.append(card);items[key]={button,badge,result};
 }
 const help=el('details',undefined,'permission-help');help.append(el('summary','İzin penceresi açılmıyor mu?'),el('p','Android izinleri kalıcı olarak engellediyse uygulama bunu kendi başına değiştiremez. Yalnızca gerekirse Ayarlar → Uygulamalar → Ailem → İzinler bölümünden kamera ve mikrofonu aç. Cihazın kamera/mikrofon erişimi genel olarak kapalıysa onu da kontrol et.'),el('p','Diğer cihazlarda tarayıcının site izinlerini kontrol et. Virüs korumasını kapatman gerekmez.'));
 const rtc=el('small','','permission-result');rtc.textContent=window.RTCPeerConnection?'WebRTC: destekleniyor.':'WebRTC: bu ortamda kullanılamıyor.';
 panel.append(both,status,cards,rtc,deviceCapabilityPanel(),el('small','Test sırasında cihaz kısa süreli açılır; ses veya görüntü kaydedilmez, gönderilmez. İzinler cihaz ve işletim sistemi tarafından yönetilir.','panel-help'),help,tinyButton('Mesajlaşmaya dön',()=>{room='group';mediaDraft=null;chat()}));
 app.append(panel);footer();
 function render(){
  const pending=mediaPermissionProbe,blocked=!!callState||!!recording;
  both.disabled=!!pending||blocked;
  status.textContent=pending?'İzin penceresi bekleniyor…':blocked?'İzin testi için önce devam eden aramayı veya ses kaydını bitir.':mediaPermissionSummary||'Başlamak için yukarıdaki düğmeye dokun.';
  for(const [key,item] of Object.entries(items)){
   const checking=pending&&(pending.kind==='both'||pending.kind===key),r=checking?{state:'pending',label:'Bekleniyor',detail:'İzin penceresi bekleniyor…'}:mediaPermissionResults[key]||{state:'info',label:'Henüz test edilmedi',detail:'İzin iste seçeneğiyle kontrol et.'};
   item.button.disabled=!!pending||blocked;item.badge.className='compat-badge compat-'+r.state;item.badge.textContent=r.label;item.result.textContent=r.detail;
  }
 }
 setPanelRefresh(render);render();
}

function callID(){return hex(random(16))}
function callLive(c){return callState===c&&relayLive(c.s)&&!c.closed}
// The media elements stay attached when the call UI changes layout.
function callDialog(){
 let x=document.querySelector('#ailem-call-box');
 if(!x){x=el('section',undefined,'ailem-call-box');x.id='ailem-call-box';x.setAttribute('role','dialog');x.setAttribute('aria-label','Aile araması');document.body.append(x)}
 return x
}
function callButton(label,handler,cls='secondary'){
 const b=tinyButton(label,handler,cls);b.setAttribute('aria-label',label);return b
}
function refreshCallReturn(){
 const header=document.querySelector('#app header'),controls=header?.querySelector('.line');
 const old=document.querySelector('#ailem-call-return');
 const c=callState;
 if(!c||!callLive(c)||!controls||!['hidden','compact'].includes(c.layout)){old?.remove();return}
 if(old)return;
 const b=callButton('📞 Aramaya dön',()=>{if(callLive(c))setCallLayout(c,'panel')},'ailem-call-return');
 b.id='ailem-call-return';b.title='Arama devam ediyor';controls.prepend(b)
}
function callNotice(text,offerPermissions=false){
 if(callState&&callLive(callState)){callState.note=text;setCallLayout(callState,'panel');return}
 const x=callDialog();x.removeAttribute('data-layout');x.inert=false;x.removeAttribute('aria-hidden');
 x.replaceChildren(el('strong',text));if(offerPermissions)x.append(callButton('🔐 İzinleri aç',()=>{x.remove();permissionsPanel()}));x.append(callButton('Kapat',()=>x.remove()))
}
function placeCompact(c){
 if(!c.ui||c.layout!=='compact')return;
 const x=c.ui.box;
 if(!c.position){x.style.removeProperty('left');x.style.removeProperty('top');x.style.removeProperty('right');x.style.removeProperty('bottom');return}
 const rect=x.getBoundingClientRect(),maxX=Math.max(8,innerWidth-rect.width-8),maxY=Math.max(8,innerHeight-rect.height-8);
 c.position={x:Math.max(8,Math.min(maxX,c.position.x)),y:Math.max(8,Math.min(maxY,c.position.y))};
 x.style.left=c.position.x+'px';x.style.top=c.position.y+'px';x.style.right='auto';x.style.bottom='auto'
}
function setCallLayout(c,layout){
 if(!callLive(c)||!['panel','full','compact','hidden'].includes(layout)||c.phase==='incoming'&&layout!=='panel')return;
 const prev=c.layout,before=fxRect(c.ui?.box);c.layout=layout;
 renderCall(c,c.status);if(prev!==layout)fxCallLayout(c.ui?.box,before,layout);
 if(layout==='hidden'&&prev!=='hidden')document.querySelector('#ailem-call-return')?.focus()
}
function makeCallUI(c){
 const box=callDialog();box.replaceChildren();
 const bar=el('div',undefined,'call-topbar'),title=el('strong','', 'call-title'),status=el('p','','call-status');
 status.setAttribute('role','status');bar.append(title);
 const media=el('div',undefined,'call-media'),actions=el('div',undefined,'call-actions'),note=el('small','','call-note'),resolution=el('small','','call-resolution');
 note.setAttribute('role','status');
 const incoming=el('span','☎','fx-incoming');incoming.setAttribute('aria-hidden','true');incoming.hidden=true;
 box.append(bar,status,incoming,media,resolution,actions,note);
 let drag=null;
 bar.addEventListener('pointerdown',e=>{
  if(!callLive(c)||c.layout!=='compact'||e.button!==0)return;
  const rect=box.getBoundingClientRect();drag={id:e.pointerId,dx:e.clientX-rect.left,dy:e.clientY-rect.top};
  bar.setPointerCapture?.(e.pointerId);e.preventDefault()
 });
 bar.addEventListener('pointermove',e=>{
  if(!drag||drag.id!==e.pointerId||c.layout!=='compact')return;
  c.position={x:e.clientX-drag.dx,y:e.clientY-drag.dy};placeCompact(c)
 });
 function finish(e){if(!drag||e.pointerId!==drag.id)return;drag=null;
  if(c.layout!=='compact'||!c.position)return;
  const w=box.getBoundingClientRect().width;
  c.position.x=c.position.x+w/2<innerWidth/2?8:Math.max(8,innerWidth-w-8);placeCompact(c)
 }
 bar.addEventListener('pointerup',finish);bar.addEventListener('pointercancel',finish);
 c.ui={box,bar,title,status,media,actions,note,resolution,incoming};
 return c.ui
}
function updateCallResolution(c){
 if(!c.ui)return;
 const v=c.remote;
 c.ui.resolution.textContent=c.mode==='video'&&v?.videoWidth&&v.videoHeight?'Gelen görüntü: '+v.videoWidth+' × '+v.videoHeight+' px':''
}
function renderCall(c,status){
 if(!callLive(c))return;
 c.status=status;
 const ui=c.ui||makeCallUI(c),x=ui.box;
 x.dataset.layout=c.layout;
 x.dataset.mode=c.mode;ui.incoming.hidden=c.phase!=='incoming';
 if(c.layout!=='compact'){for(const k of ['left','top','right','bottom'])x.style.removeProperty(k)}
 x.inert=c.layout==='hidden';x.setAttribute('aria-hidden',c.layout==='hidden'?'true':'false');
 ui.title.textContent=(c.mode==='video'?'Görüntülü arama':'Sesli arama')+' · '+display(c.peer);
 ui.status.textContent=status||'';
 ui.note.textContent=c.note||'';
 ui.media.dataset.ready=String(!!(c.remote||c.local));
 // Never detach remote/local elements on a render or a layout change.
 if(c.remote&&c.remote.parentNode!==ui.media){c.remote.classList.add('call-remote');ui.media.append(c.remote)}
 if(c.local&&c.mode==='video'&&c.local.parentNode!==ui.media){c.local.classList.add('call-local');ui.media.append(c.local)}
 updateCallResolution(c);
 const a=ui.actions;a.replaceChildren();
 if(c.phase==='incoming'){
  a.append(callButton('Kabul et',()=>acceptCall(c),'call-accept'),callButton('Reddet',()=>endCall(c,true,'Arama reddedildi.'),'call-end'))
 }else{
  if(c.layout==='compact'){
   a.append(callButton('Büyüt',()=>setCallLayout(c,'panel')),callButton('Gizle',()=>setCallLayout(c,'hidden')),callButton('Bitir',()=>endCall(c,true,'Arama sonlandırıldı.'),'call-end'))
  }else{
   const layout=el('div',undefined,'call-action-row');
   layout.append(callButton('Küçült',()=>setCallLayout(c,'compact')),callButton(c.layout==='full'?'Normal boyut':'Tam ekran',()=>setCallLayout(c,c.layout==='full'?'panel':'full')),callButton('Gizle',()=>setCallLayout(c,'hidden')));
   a.append(layout);
   const mediaControls=el('div',undefined,'call-action-row');
   if(c.stream){
    mediaControls.append(callButton(c.muted?'Mikrofonu aç':'Mikrofonu kapat',()=>{c.muted=!c.muted;c.stream.getAudioTracks().forEach(t=>t.enabled=!c.muted);renderCall(c,c.status)}));
    if(c.mode==='video'){
     const camera=callButton(c.cameraOn?'Kamerayı kapat':'Kamerayı aç',()=>{c.cameraOn=!c.cameraOn;c.stream.getVideoTracks().forEach(t=>t.enabled=c.cameraOn);renderCall(c,c.status)});
     const flip=callButton('Kamerayı çevir',()=>switchCallCamera(c));flip.disabled=c.cameraBusy;
     mediaControls.append(camera,flip)
    }
   }
   if(c.remote)mediaControls.append(callButton('Sesi / görüntüyü başlat',()=>c.remote.play().catch(()=>{})));
   if(mediaControls.childElementCount)a.append(mediaControls);
   if(c.mode==='video'&&c.stream){
    const row=el('label',undefined,'call-quality'),select=el('select');
    row.append(el('span','Görüntü kalitesi'));
    for(const [value,label] of [['auto','Otomatik · HD hedefli'],['hd','HD · 720p hedefli'],['sd','Düşük · 480p']]){const opt=el('option',label);opt.value=value;select.append(opt)}
    select.value=c.quality;select.disabled=c.cameraBusy;select.onchange=()=>changeCallQuality(c,select.value);row.append(select);a.append(row)
   }
   a.append(callButton('Aramayı bitir',()=>endCall(c,true,'Arama sonlandırıldı.'),'call-end'))
  }
 }
 if(c.layout==='compact')placeCompact(c);
 refreshCallReturn();renderPresence()
}
function videoConstraints(quality){
 return quality==='sd'?{width:{ideal:640,max:640},height:{ideal:480,max:480},frameRate:{ideal:20,max:24}}:
 {width:{ideal:1280,max:1280},height:{ideal:720,max:720},frameRate:{ideal:quality==='hd'?30:24,max:30}}
}
async function tuneCallSender(c){
 const sender=c.videoSender;if(!sender?.getParameters||!sender?.setParameters)return;
 try{
  const p=sender.getParameters();if(!p.encodings?.length)return;
  p.degradationPreference=c.quality==='hd'?'maintain-resolution':'balanced';
  for(const e of p.encodings){if(c.quality==='sd')e.maxBitrate=500000;else delete e.maxBitrate}
  await sender.setParameters(p)
 }catch{} // optional across Safari and WebView implementations
}
async function changeCallQuality(c,quality){
 if(!callLive(c)||c.cameraBusy||!['auto','hd','sd'].includes(quality))return;
 const t=c.stream?.getVideoTracks()[0];if(!t)return;
 c.cameraBusy=true;renderCall(c,c.status);
 try{
  await t.applyConstraints(videoConstraints(quality));
  if(callLive(c)){c.quality=quality;c.note='';await tuneCallSender(c)}
 }catch{if(callLive(c))c.note='Kamera bu kaliteyi desteklemiyor. Mevcut kalite korundu.'}
 finally{c.cameraBusy=false;if(callLive(c))renderCall(c,c.status)}
}
async function switchCallCamera(c){
 if(!callLive(c)||c.cameraBusy||!c.videoSender||c.mode!=='video')return;
 const old=c.stream?.getVideoTracks()[0];if(!old)return;
 c.cameraBusy=true;c.note='Kamera değiştiriliyor…';renderCall(c,c.status);
 const settings=old.getSettings?.()||{},quality=videoConstraints(c.quality);
 let newTrack=null,stopped=false;
 const acquire=async constraints=>{
  const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:constraints});
  const t=stream.getVideoTracks()[0];stream.getTracks().filter(v=>v!==t).forEach(v=>v.stop());
  if(!t||!callLive(c)){t?.stop();throw Error('Arama kapandı.')}
  return t
 };
 const use=async t=>{
  if(!callLive(c)){t.stop();throw Error('Arama kapandı.')}
  t.enabled=c.cameraOn;await c.videoSender.replaceTrack(t);
  if(!callLive(c)){t.stop();throw Error('Arama kapandı.')}
  c.stream.removeTrack(old);c.stream.addTrack(t);old.stop();
  c.local.srcObject=c.stream;c.local.play().catch(()=>{});
 };
 try{
  const devices=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput');
  if(!callLive(c))return;
  const other=devices.find(d=>d.deviceId&&d.deviceId!==settings.deviceId);
  const facing=settings.facingMode==='environment'?'user':'environment';
  let target=settings.facingMode?{...quality,facingMode:{exact:facing}}:other?{...quality,deviceId:{exact:other.deviceId}}:null;
  if(!target&&/iPhone|iPad|Android/i.test(navigator.userAgent))target={...quality,facingMode:{exact:facing}};
  if(!target)throw Error('Bu cihazda başka kamera bulunamadı.');
  try{newTrack=await acquire(target)}
  catch(e){
   if(!callLive(c))return;
   if(!['NotReadableError','AbortError'].includes(e.name))throw e;
   old.stop();stopped=true;newTrack=await acquire(target)
  }
  await use(newTrack);newTrack=null;c.note=''
 }catch(e){
  newTrack?.stop();
  if(callLive(c)&&stopped){
   // Some mobile cameras are exclusive; recover the previous camera if switching fails.
   try{const recovery=settings.deviceId?{...quality,deviceId:{exact:settings.deviceId}}:{...quality,facingMode:{ideal:settings.facingMode||'user'}};
    newTrack=await acquire(recovery);await use(newTrack);newTrack=null
   }catch{newTrack?.stop();if(callLive(c))c.note='Kamera yeniden açılamadı; sesli bağlantı devam ediyor.'}
  }
  if(callLive(c)&&!c.note.startsWith('Kamera yeniden'))c.note=e.message==='Bu cihazda başka kamera bulunamadı.'?e.message:'Kamera değiştirilemedi. Arama devam ediyor.'
 }finally{c.cameraBusy=false;if(callLive(c))renderCall(c,c.status)}
}
window.addEventListener('resize',()=>{if(callState&&callLive(callState))placeCompact(callState)});

async function callSend(c,type,sdp='',target=c.remoteDevice||''){
 if(!relayLive(c.s))throw Error('Sunucu oturumu kapandı.');
 const packet=await relayEncrypt(c.s,relaySlot(c.peer),{kind:'call-v1',id:c.id,type,mode:c.mode,device:callInstance,target,sdp,at:Date.now()});
 if(packet.parts.length!==1||packet.parts[0].length>65536)throw Error('Arama sinyali çok büyük.');
 await relayRequest(c.s,'/call-send',{recipient:relaySlot(c.peer),id:packet.id,chunk:packet.parts[0]});
}
function releaseCall(c){
 c.closed=true;clearTimeout(c.timeout);clearTimeout(c.disconnect);
 if(c.pc){c.pc.onconnectionstatechange=null;c.pc.ontrack=null;try{c.pc.close()}catch{}}
 if(c.stream)c.stream.getTracks().forEach(t=>t.stop());
 for(const e of [c.local,c.remote])if(e){e.pause();e.srcObject=null}
 if(callState===c){callState=null;document.querySelector('#ailem-call-box')?.remove();refreshCallReturn();renderPresence()}
}
function endCall(c,send=false,label='Arama sonlandırıldı.',offerPermissions=false){
 if(callState!==c)return;
 if(send&&relayLive(c.s))callSend(c,'end').catch(()=>{});
 releaseCall(c);if(user&&vaultKey)callNotice(label,offerPermissions)
}
function stopCallLoop(){
 ++callPollEpoch;clearTimeout(callPollTimer);callPollTimer=null;callAvailable=null;callCursor=0;
 if(callState)releaseCall(callState);
 document.querySelector('#ailem-call-box')?.remove();refreshCallReturn()
}
function startCallLoop(s){
 stopCallLoop();callInstance=callID();const epoch=callPollEpoch;
 const poll=async()=>{
   if(epoch!==callPollEpoch||!relayLive(s))return;
   let nextDelay=document.hidden?12000:3500;
   try{
    const r=await relayRequest(s,'/call-list',{after:callCursor});
    if(epoch!==callPollEpoch||!relayLive(s))return;
    if(!Array.isArray(r.signals)||r.signals.length>30)throw Error('Arama sunucu yanıtı geçersiz.');
    callAvailable=true;
    for(const p of r.signals){
      if(epoch!==callPollEpoch||!relayLive(s))return;
      if(!Number.isSafeInteger(p.seq)||p.seq<=callCursor)continue;
      callCursor=p.seq;
      try{
       if(!relayHex(p.id)||!relayName(p.actor)||p.actor===s.actor||typeof p.chunk!=='string'||p.chunk.length>65536)continue;
       const o=await relayDecrypt(s,p.actor,p.id,p.chunk);
       if(epoch!==callPollEpoch||!relayLive(s))return;
       await handleCallSignal(s,relayName(p.actor),o);
      }catch{}
    }
   }catch(e){if(epoch!==callPollEpoch)return;if(e.status===404){callAvailable=false;return}if(e.status===429)nextDelay=Math.max(nextDelay,relayRetrySeconds(e.status,e.retryAfter)*1000)}
   if(epoch===callPollEpoch&&relayLive(s))callPollTimer=setTimeout(poll,nextDelay)
 };
 poll()
}
function validCallSignal(o){
 return o?.kind==='call-v1'&&/^[a-f0-9]{32}$/.test(o.id)&&/^[a-f0-9]{32}$/.test(o.device)&&
 (o.target===''||/^[a-f0-9]{32}$/.test(o.target))&&['offer','answer','end'].includes(o.type)&&['audio','video'].includes(o.mode)&&
 Number.isSafeInteger(o.at)&&Math.abs(Date.now()-o.at)<=CALL_LIFETIME&&typeof o.sdp==='string'&&
 (o.type==='end'?o.sdp==='':o.sdp.length>0&&o.sdp.length<=45000&&o.sdp.startsWith('v=0'))
}
function createCall(s,peer,mode,id=callID()){
 return {s,peer,mode,id,remoteDevice:'',phase:'preparing',closed:false,pc:null,stream:null,local:null,remote:null,muted:false,status:'',layout:'panel',quality:'auto',cameraOn:true,cameraBusy:false,videoSender:null,ui:null,position:null,note:''}
}
async function makeCallPeer(c){
 if(!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection){c.mediaFailure=Object.assign(new Error('Capture unsupported'),{name:'NotSupportedError'});throw c.mediaFailure}
 let stream;try{stream=await navigator.mediaDevices.getUserMedia({audio:true,video:c.mode==='video'?{...videoConstraints(c.quality),facingMode:{ideal:'user'}}:false})}catch(e){c.mediaFailure=e;throw e}
 if(!callLive(c)){stream.getTracks().forEach(t=>t.stop());throw Error('Arama kapandı.')}
 c.stream=stream;
 const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});c.pc=pc;
 stream.getTracks().forEach(t=>{const sender=pc.addTrack(t,stream);if(t.kind==='video')c.videoSender=sender});
 const local=el('video');local.autoplay=true;local.muted=true;local.playsInline=true;local.srcObject=stream;c.local=local;
 const remote=el(c.mode==='video'?'video':'audio');remote.autoplay=true;remote.playsInline=true;remote.controls=c.mode==='audio';c.remote=remote;
 remote.addEventListener('loadedmetadata',()=>updateCallResolution(c));remote.addEventListener('resize',()=>updateCallResolution(c));
 renderCall(c,c.status);
 pc.ontrack=e=>{if(callLive(c)){remote.srcObject=e.streams[0]||new MediaStream([e.track]);remote.play().catch(()=>{})}};
 pc.onconnectionstatechange=()=>{
   if(!callLive(c))return;
   if(pc.connectionState==='connected'){clearTimeout(c.timeout);clearTimeout(c.disconnect);renderCall(c,'Bağlandı');tuneCallSender(c);}
   else if(pc.connectionState==='failed'||pc.connectionState==='closed')endCall(c,true,'Bağlantı kurulamadı veya kesildi.');
   else if(pc.connectionState==='disconnected'){clearTimeout(c.disconnect);c.disconnect=setTimeout(()=>{if(callLive(c)&&pc.connectionState==='disconnected')endCall(c,true,'Bağlantı kesildi.')},10000)}
 };
 return pc
}
function waitICE(pc){return new Promise(resolve=>{
 if(pc.iceGatheringState==='complete'){resolve();return}
 let timer;const done=()=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',check);resolve()};
 const check=()=>{if(pc.iceGatheringState==='complete')done()};
 pc.addEventListener('icegatheringstatechange',check);timer=setTimeout(done,7000)
})}
async function startCall(peer,mode){
 const s=relaySession;
 if(!s||!relayLive(s)||!s.config.relay8?.enabled){callNotice('Önce mesaj sunucusunu etkinleştir.');return}
 if(callAvailable!==true){callNotice(callAvailable===false?'Aramalar için Cloudflare Worker 8.3 güncellemesi gerekiyor.':'Arama sunucusu kontrol ediliyor. Biraz sonra tekrar dene.');return}
 if(callState){callNotice('Önce mevcut aramayı bitir.');return}
 if(mediaPermissionProbe){callNotice('Önce izin testini tamamla.',true);return}
 if(!member(peer)||peer===user)return;
 const c=createCall(s,peer,mode);callState=c;renderCall(c,'Mikrofon ve kamera izni bekleniyor…');
 c.timeout=setTimeout(()=>{if(callLive(c))endCall(c,true,'Arama zaman aşımına uğradı.')},CALL_WAIT);
 try{
  const pc=await makeCallPeer(c);
  if(!callLive(c))return;
  await pc.setLocalDescription(await pc.createOffer());await waitICE(pc);if(!callLive(c))return;
  c.phase='outgoing';await callSend(c,'offer',pc.localDescription.sdp,'');
  if(callLive(c)&&c.phase==='outgoing')renderCall(c,'Karşı tarafın yanıtı bekleniyor…');
 }catch{if(callLive(c))endCall(c,true,c.mediaFailure?mediaPermissionError(c.mediaFailure).detail:'Arama başlatılamadı. İzinleri ve bağlantıyı kontrol et.',true)}
}
async function acceptCall(c){
 if(!callLive(c)||c.phase!=='incoming')return;
 if(mediaPermissionProbe){callNotice('Önce izin testini tamamla.');return}
 c.phase='accepting';clearTimeout(c.timeout);c.timeout=setTimeout(()=>{if(callLive(c))endCall(c,true,'Arama zaman aşımına uğradı.')},CALL_WAIT);
 renderCall(c,'Bağlantı hazırlanıyor…');
 try{
  const pc=await makeCallPeer(c);if(!callLive(c))return;
  await pc.setRemoteDescription({type:'offer',sdp:c.offer});await pc.setLocalDescription(await pc.createAnswer());await waitICE(pc);
  if(!callLive(c))return;c.phase='connecting';await callSend(c,'answer',pc.localDescription.sdp);
  if(callLive(c)&&pc.connectionState!=='connected')renderCall(c,'Bağlanıyor…');
 }catch{if(callLive(c))endCall(c,true,c.mediaFailure?mediaPermissionError(c.mediaFailure).detail:'Arama kabul edilemedi. İzinleri ve bağlantıyı kontrol et.',true)}
}
async function handleCallSignal(s,peer,o){
 if(!validCallSignal(o)||!relayLive(s)||!member(peer)||peer===user||o.target&&o.target!==callInstance)return;
 let c=callState;
 if(o.type==='offer'){
  if(c){return}
  c=createCall(s,peer,o.mode,o.id);c.remoteDevice=o.device;c.offer=o.sdp;c.phase='incoming';callState=c;
  c.timeout=setTimeout(()=>{if(callLive(c))endCall(c,false,'Yanıtlanmayan arama.')},Math.max(1000,CALL_WAIT-Math.max(0,Date.now()-o.at)));
  renderCall(c,display(peer)+' seni arıyor.');return
 }
 if(!c||c.id!==o.id||c.peer!==peer||c.mode!==o.mode||c.remoteDevice&&c.remoteDevice!==o.device)return;
 if(o.type==='end'){endCall(c,false,'Karşı taraf aramayı sonlandırdı.');return}
 if(o.type==='answer'&&c.phase==='outgoing'&&c.pc){
  c.remoteDevice=o.device;c.phase='connecting';
  try{await c.pc.setRemoteDescription({type:'answer',sdp:o.sdp});if(callLive(c)&&c.pc.connectionState!=='connected')renderCall(c,'Bağlanıyor…')}
  catch{if(callLive(c))endCall(c,true,'Arama bağlantısı doğrulanamadı.')}
 }
}

