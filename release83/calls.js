// Ailem 8.3: authenticated, short-lived, encrypted signalling; media is WebRTC.
// Calls require both devices to remain open and the updated Worker. No TURN yet.
const CALL_LIFETIME=75000, CALL_WAIT=50000;
let callState=null,callPollTimer=null,callPollEpoch=0,callCursor=0,callAvailable=null,callInstance='';
function callID(){return hex(random(16))}
function callLive(c){return callState===c&&relayLive(c.s)&&!c.closed}
function callDialog(){
 let x=document.querySelector('#ailem-call-box');
 if(!x){x=el('section',undefined,'ailem-call-box');x.id='ailem-call-box';x.setAttribute('role','dialog');x.setAttribute('aria-label','Aile araması');document.body.append(x)}
 return x
}
function callNotice(text){const x=callDialog();x.replaceChildren(el('strong',text),tinyButton('Kapat',()=>x.remove()));}
function renderCall(c,status){
 if(!callLive(c))return;
 const x=callDialog();x.replaceChildren();
 x.append(el('strong',(c.mode==='video'?'📹 Görüntülü arama':'📞 Sesli arama')+' · '+display(c.peer)),el('p',status));
 if(c.phase==='incoming'){
   x.append(tinyButton('Kabul et',()=>acceptCall(c)),tinyButton('Reddet',()=>endCall(c,true,'Arama reddedildi.')));
 }else{
   if(c.remote){x.append(c.remote);x.append(tinyButton('Sesi / görüntüyü başlat',()=>c.remote.play().catch(()=>{})))}
   if(c.local&&c.mode==='video')x.append(c.local);
   if(c.stream)x.append(tinyButton(c.muted?'Mikrofonu aç':'Mikrofonu kapat',()=>{c.muted=!c.muted;c.stream.getAudioTracks().forEach(t=>t.enabled=!c.muted);renderCall(c,c.status)}));
   x.append(tinyButton('Aramayı bitir',()=>endCall(c,true,'Arama sonlandırıldı.')));
 }
 c.status=status;
}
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
 if(callState===c){callState=null;document.querySelector('#ailem-call-box')?.remove()}
}
function endCall(c,send=false,label='Arama sonlandırıldı.'){
 if(callState!==c)return;
 if(send&&relayLive(c.s))callSend(c,'end').catch(()=>{});
 releaseCall(c);if(user&&vaultKey)callNotice(label)
}
function stopCallLoop(){
 ++callPollEpoch;clearTimeout(callPollTimer);callPollTimer=null;callAvailable=null;callCursor=0;
 if(callState)releaseCall(callState);
 document.querySelector('#ailem-call-box')?.remove()
}
function startCallLoop(s){
 stopCallLoop();callInstance=callID();const epoch=callPollEpoch;
 const poll=async()=>{
   if(epoch!==callPollEpoch||!relayLive(s))return;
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
   }catch(e){if(epoch!==callPollEpoch)return;if(e.status===404){callAvailable=false;return}}
   if(epoch===callPollEpoch&&relayLive(s))callPollTimer=setTimeout(poll,document.hidden?12000:3500)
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
 return {s,peer,mode,id,remoteDevice:'',phase:'preparing',closed:false,pc:null,stream:null,local:null,remote:null,muted:false,status:''}
}
async function makeCallPeer(c){
 if(!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection)throw Error('Bu cihazda mikrofon veya WebRTC desteklenmiyor.');
 const stream=await navigator.mediaDevices.getUserMedia({audio:true,video:c.mode==='video'?{width:{ideal:640},height:{ideal:480}}:false});
 if(!callLive(c)){stream.getTracks().forEach(t=>t.stop());throw Error('Arama kapandı.')}
 c.stream=stream;
 const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});c.pc=pc;
 stream.getTracks().forEach(t=>pc.addTrack(t,stream));
 const local=el('video');local.autoplay=true;local.muted=true;local.playsInline=true;local.srcObject=stream;c.local=local;
 const remote=el(c.mode==='video'?'video':'audio');remote.autoplay=true;remote.playsInline=true;remote.controls=true;c.remote=remote;
 pc.ontrack=e=>{if(callLive(c)){remote.srcObject=e.streams[0]||new MediaStream([e.track]);remote.play().catch(()=>{})}};
 pc.onconnectionstatechange=()=>{
   if(!callLive(c))return;
   if(pc.connectionState==='connected'){clearTimeout(c.timeout);clearTimeout(c.disconnect);renderCall(c,'Bağlandı');}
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
 if(callState){callNotice('Önce mevcut aramayı bitir.');renderCall(callState,callState.status);return}
 if(!member(peer)||peer===user)return;
 const c=createCall(s,peer,mode);callState=c;renderCall(c,'Mikrofon ve kamera izni bekleniyor…');
 c.timeout=setTimeout(()=>{if(callLive(c))endCall(c,true,'Arama zaman aşımına uğradı.')},CALL_WAIT);
 try{
  const pc=await makeCallPeer(c);
  if(!callLive(c))return;
  await pc.setLocalDescription(await pc.createOffer());await waitICE(pc);if(!callLive(c))return;
  c.phase='outgoing';await callSend(c,'offer',pc.localDescription.sdp,'');
  if(callLive(c)&&c.phase==='outgoing')renderCall(c,'Karşı tarafın yanıtı bekleniyor…');
 }catch{if(callLive(c))endCall(c,true,'Arama başlatılamadı. İzinleri ve bağlantıyı kontrol et.')}
}
async function acceptCall(c){
 if(!callLive(c)||c.phase!=='incoming')return;
 c.phase='accepting';clearTimeout(c.timeout);c.timeout=setTimeout(()=>{if(callLive(c))endCall(c,true,'Arama zaman aşımına uğradı.')},CALL_WAIT);
 renderCall(c,'Bağlantı hazırlanıyor…');
 try{
  const pc=await makeCallPeer(c);if(!callLive(c))return;
  await pc.setRemoteDescription({type:'offer',sdp:c.offer});await pc.setLocalDescription(await pc.createAnswer());await waitICE(pc);
  if(!callLive(c))return;c.phase='connecting';await callSend(c,'answer',pc.localDescription.sdp);
  if(callLive(c)&&pc.connectionState!=='connected')renderCall(c,'Bağlanıyor…');
 }catch{if(callLive(c))endCall(c,true,'Arama kabul edilemedi. İzinleri ve bağlantıyı kontrol et.')}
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
