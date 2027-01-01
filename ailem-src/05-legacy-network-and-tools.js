const SLOT_COUNT=3;
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const bytes=s=>new TextEncoder().encode(s);
async function mac(s,key=familyKey){return hex(await crypto.subtle.sign('HMAC',key,bytes(s)))}
function activePeers(n){return Object.values(peers).filter(p=>p.name===n&&p.dc?.open&&p.auth&&p.started)}
function hasTarget(n){return Object.values(targets).some(t=>t===n)}
function pendingFor(n){return Object.values(peers).some(p=>p.name===n&&!p.started)}
function ownDeviceCount(){return user?1+activePeers(user).length:0}
function connectedMembers(){return names.filter(n=>n!==user&&activePeers(n).length)}
function refreshStatus(){
 const msg=!storageOK?'Depolama sorunu: '+(storageError||'alanı kontrol et.'):(networkStatus||'Sunucu oturumu bekleniyor');
 const connected=storageOK&&msg.startsWith('Sunucu bağlı ·'),changed=connected&&!fxConnected;fxConnected=connected;
 for(const id of ['#footerstatus','#netstatus']){const item=document.querySelector(id);if(item){item.textContent=msg;fxNetwork(item,connected,changed)}}
 const slotEl=document.querySelector('#device-slot');if(slotEl)slotEl.textContent='Aile daveti ile doğrulanan hesap · cihazlar eşitlenir.';
 renderPresence();
}
function dropPeer(p,delay=8000){
 if(peers[p.id]===p){delete peers[p.id];nextTry[p.id]=Date.now()+delay}
 clearTimeout(p.handshakeTimer);clearTimeout(p.connectTimer);
 p.queue.length=0;p.partial=null;p.queueBytes=0;
 try{p.dc.close()}catch(e){}
 refreshStatus();
}
function closeNode(){
 const old=node;node=null;
 for(const p of Object.values(peers))dropPeer(p);
 for(const id of Object.keys(nextTry))delete nextTry[id];
 if(old)try{old.destroy()}catch(e){}
}
function closePeers(){
 relayStop();++epoch;starting=false;clearInterval(timer);clearTimeout(restartTimer);timer=restartTimer=null;
 closeNode();pairing=false;device=null;links=dict();familyKey=null;identitySigning=null;identityPublic=dict();slot=-1;slotIDs=[];slotOrder=[];
 for(const id of Object.keys(targets))delete targets[id];
 networkStatus='';refreshStatus();
}
function mayShare(p,m){
 if(!visibleTo(m,user))return false;
 if(p.name===user)return !!familyKey;
 return m.from===user&&(m.room==='group'||m.room===key(p.name));
}
function isRelevant(p,m){
 return visibleTo(m,user)&&(p.name===user?!!familyKey:(m.room==='group'||m.room===key(p.name)));
}
function mayReceive(p,m){
 if(!visibleTo(m,user))return false;
 if(p.name===user)return !!familyKey;
 return m.from===p.name&&(m.room==='group'||m.room===key(p.name));
}
function packetId(){return Math.random().toString(36).slice(2)+Date.now().toString(36)}
async function pump(p){
 if(p.pumping)return;p.pumping=true;
 try{
  while(peers[p.id]===p&&p.started&&p.dc.open&&p.queue.length){
   const q=p.queue[0];let steps=0;
   while(q.at<q.raw.length&&peers[p.id]===p&&p.dc.open){
    if((p.dc.dataChannel?.bufferedAmount||0)>512000||(p.dc.bufferSize||0)>32){await new Promise(r=>setTimeout(r,40));continue}
    const part=q.raw.slice(q.at,q.at+4000),end=q.at+part.length>=q.raw.length;
    await sendSecureChunk(p,{id:q.id,part,end,index:q.index++});q.at+=part.length;
    if(++steps%16===0)await new Promise(r=>setTimeout(r,0));
   }
   if(peers[p.id]!==p||!p.dc.open)break;
   p.queue.shift();p.queueBytes-=q.raw.length;
   // Add the next unsent item as space becomes available.
   sync(p);
  }
 }catch(e){if(peers[p.id]===p)dropPeer(p)}
 finally{p.pumping=false}
}
function sendPacket(p,obj){
 if(peers[p.id]!==p||!p.dc.open||!p.started)return false;
 let raw;try{raw=JSON.stringify(obj)}catch(e){return false}
 if(raw.length>MAX_PACKET||p.queueBytes+raw.length>MAX_PACKET*2)return false;
 p.queue.push({raw,id:packetId(),at:0,index:0});p.queueBytes+=raw.length;
 // Defer until after the caller has updated its sent sets.
 Promise.resolve().then(()=>pump(p));return true;
}
function sendInventory(p){
 const ids=data.messages.filter(m=>isRelevant(p,m)).map(m=>m.id);
 if(ids.length>100000)ids.splice(0,ids.length-100000);
 const deleted=Object.entries(data.deleted).filter(([,m])=>isRelevant(p,m)).map(([id])=>id);
 if(deleted.length>100000)deleted.splice(0,deleted.length-100000);
 const panel=Object.values(data.familyItems).slice(0,25000).map(item=>[item.id,panelTag(item)]);
 const ok=sendPacket(p,{kind:'inventory',ids,deleted,panelVersion:1,panelV7:true,panel});if(ok)p.lastInventory=Date.now();return ok;
}
function sync(p){
 if(!user||!p.started||!p.inventory||peers[p.id]!==p)return;
 // Deletions are exchanged before messages, keeping deleted items from returning.
 for(const [id,m] of Object.entries(data.deleted)){
  if(!mayShare(p,m)||p.remoteDeleted.has(id)||p.sentDeleted.has(id))continue;
  if(!sendPacket(p,{kind:'delete',id,m}))return;p.sentDeleted.add(id);
 }
 for(const m of data.messages){
  if(!mayShare(p,m)||p.remoteHas.has(m.id)||p.sent.has(m.id))continue;
  if(!sendPacket(p,{kind:'message',m}))return;p.sent.add(m.id);
 }
 for(const m of data.messages){
  if(!isRelevant(p,m))continue;const r=data.receipts[m.id]||{};
  for(const n of names){
   if(!r[n]||n===m.from||!roomMembers(m.room).includes(n))continue;
   if(p.name!==user&&(m.from!==p.name||n!==user))continue;
   const tag=m.id+'|'+n;if((p.receiptSent.get(tag)||0)>=r[n])continue;
   if(!sendPacket(p,{kind:'receipt',id:m.id,by:n,state:r[n]}))return;
   p.receiptSent.set(tag,r[n]);
  }
 }
 if(p.panelCapable){
  const items=Object.values(data.familyItems).sort((a,b)=>Number(b.deleted)-Number(a.deleted)||Number(a.kind==='album')-Number(b.kind==='album'));
  for(const item of items){
   if(['poll','vote','connect4'].includes(item.kind)&&!p.panelV7)continue;
   const tag=panelTag(item);if(p.panelRemote.get(item.id)===tag||p.panelSent.get(item.id)===tag)continue;
   if(!sendPacket(p,{kind:'familyItem',item}))return;p.panelSent.set(item.id,tag);
  }
 }
 const profileNames=p.name===user?names:[user];
 for(const n of profileNames){
  const at=data.photoTimes[n]||0,photo=data.photos[n]||'';
  // Legacy photos with no timestamp have version zero; new removals have a timestamp.
  if(!at&&!photo)continue;
  const signature=at+':'+photo.length;
  if(p.profileSent.get(n)===signature)continue;
  if(!sendPacket(p,{kind:'photo',name:n,photo,at}))return;p.profileSent.set(n,signature);
 }
}
function syncAll(){if(user&&data){updateReceipts();refreshStatus();relayTick()}}
function reconcileReceipts(){
 let change=false;const seenByRoom=new Map();
 for(const m of data.messages)if(m.from!==user&&visibleTo(m,user)){
  // Existing read receipts never regress; no need to revisit acknowledged reads.
  if(data.receipts[m.id]?.[user]===2)continue;
  let seen=seenByRoom.get(m.room);if(!seen){seen=new Set(data.seen[user+'@'+m.room]||[]);seenByRoom.set(m.room,seen)}
  if(markReceipt(m.id,user,seen.has(m.id)?2:1))change=true;
 }
 return change;
}
async function receive(p,o){
 if(!user||peers[p.id]!==p||!p.started||!o||typeof o!=='object')return;
 const owner=user;
 if(o.kind==='inventory'){
  if(!Array.isArray(o.ids)||!Array.isArray(o.deleted)||o.ids.length>100000||o.deleted.length>100000)return;
  p.remoteHas=new Set(o.ids.filter(idValid));p.remoteDeleted=new Set(o.deleted.filter(idValid));p.panelCapable=o.panelVersion===1;p.panelV7=o.panelV7===true;p.panelRemote=new Map(p.panelCapable&&Array.isArray(o.panel)&&o.panel.length<=25000?o.panel.filter(x=>Array.isArray(x)&&idValid(x[0])&&typeof x[1]==='string'&&x[1].length<=100):[]);p.inventory=true;if(Date.now()-(p.lastInventory||0)>2000)sendInventory(p);sync(p);return;
 }
 if(o.kind==='familyItem'){
  const item=o.item;if(!p.panelCapable||!panelValid(item))return;
  p.panelRemote.set(item.id,panelTag(item));
  const previous=data.familyItems[item.id];if(!newerPanel(item,previous)){sync(p);return}
  data.familyItems[item.id]=cleanPanelItem(item);
  const ok=await save();if(user!==owner)return;
  if(!ok){if(data.familyItems[item.id]&&panelTag(data.familyItems[item.id])===panelTag(item)){if(previous)data.familyItems[item.id]=previous;else delete data.familyItems[item.id]}refreshStatus();if(peers[p.id]===p)dropPeer(p,15000);return}
  refreshFamilyPanel();syncAll();return;
 }
 let changed=false,redraw=false,receiptOnly=false,received=null;
 if(o.kind==='message'){
  const m=o.m;if(!validMessage(m)||!mayReceive(p,m))return;
  p.remoteHas.add(m.id);
  if(own(data.deleted,m.id)){sync(p);return}
  if(!data.messages.some(x=>x.id===m.id)){data.messages.push(m);changed=redraw=true;received=m}
  if(m.from!==user){const read=readAllowed()&&m.room===key(room);if(markReceipt(m.id,user,read?2:1))changed=true}
 }else if(o.kind==='delete'){
  if(!idValid(o.id)||!validTombstone(o.m)||!mayReceive(p,o.m))return;
  p.remoteDeleted.add(o.id);const current=data.messages.find(m=>m.id===o.id);
  if(current&&(current.from!==o.m.from||current.room!==o.m.room))return;
  if(!own(data.deleted,o.id)){data.deleted[o.id]={from:o.m.from,room:o.m.room};data.messages=data.messages.filter(m=>m.id!==o.id);delete data.receipts[o.id];changed=redraw=true}
 }else if(o.kind==='receipt'){
  if(!idValid(o.id)||!member(o.by)||![1,2].includes(o.state))return;
  const m=data.messages.find(m=>m.id===o.id);
  if(!m||!visibleTo(m,user)||o.by===m.from||!roomMembers(m.room).includes(o.by))return;
  if(p.name!==user&&(o.by!==p.name||m.from!==user))return;
  if(markReceipt(o.id,o.by,o.state)){changed=true;receiptOnly=true;if(p.name===user&&o.by===user&&o.state===2)redraw=true}
 }else if(o.kind==='photo'){
  const n=o.name,at=o.at,photo=o.photo;
  if(!member(n)||(p.name!==user&&n!==p.name)||!Number.isFinite(at)||at<0||(photo!==''&&!mediaURL(photo,'image',MAX_IMAGE)))return;
  const last=data.photoTimes[n]||0;
  if(at>last||(!last&&!data.photos[n]&&photo)){if(photo)data.photos[n]=photo;else delete data.photos[n];if(at)data.photoTimes[n]=at;changed=redraw=true}
 }else return;
 if(!changed){sync(p);return}
 const stored=await save();
 if(user!==owner)return;
 if(!stored){
  // Do not claim delivery for unsaved messages. Reset the session so the peer can retry.
  if(received){data.messages=data.messages.filter(m=>m.id!==received.id);delete data.receipts[received.id]}
  refreshStatus();if(peers[p.id]===p)dropPeer(p,15000);return;
 }
 if(received){fxRememberMessage(received,null,true);notifyMessage(received)}
 if(redraw&&view==='chat'&&!recording&&!document.querySelector('#compat-dialog'))chat({preserve:true});
 else if(receiptOnly)updateReceipts();
 refreshFamilyPanel();syncAll();
}
function beginSync(p){
 if(p.started||!p.auth||!p.remoteReady||!p.dc.open||peers[p.id]!==p)return;
 clearTimeout(p.handshakeTimer);p.started=true;refreshStatus();sendInventory(p);
}
// Signed ephemeral ECDH, and AES-GCM authentication of each chunk, independent of signaling.
let identitySigning=null,identityPublic=dict();
async function importNetworkIdentity(owner){const config=vaultConfig;const priv=config?.identities?.[owner];if(!priv)throw Error('Kişisel davet gerekli.');const sig=await crypto.subtle.importKey('jwk',priv,{name:'ECDSA',namedCurve:'P-256'},false,['sign']),pub=dict();for(const n of names)pub[n]=await crypto.subtle.importKey('jwk',config.roster[n],{name:'ECDSA',namedCurve:'P-256'},false,['verify']);return {sig,pub}}
async function generateEphemeral(){const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);return {privateKey:pair.privateKey,publicHex:hex(await crypto.subtle.exportKey('raw',pair.publicKey))}}
function transcript(p,remote=false){const a=[device,p.challenge,p.eph.publicHex],b=[p.id,p.remoteHello,p.remotePub];return ENC.encode(JSON.stringify(['ailem-61-auth',...(remote?b.concat(a):a.concat(b))]))}
async function peerSessionKey(p){const remote=await crypto.subtle.importKey('raw',Uint8Array.from(p.remotePub.match(/../g),x=>parseInt(x,16)),{name:'ECDH',namedCurve:'P-256'},false,[]);const bits=await crypto.subtle.deriveBits({name:'ECDH',public:remote},p.eph.privateKey,256),base=await crypto.subtle.importKey('raw',bits,'HKDF',false,['deriveKey']);const ordered=device<p.id?transcript(p):transcript(p,true);const salt=await crypto.subtle.digest('SHA-256',ordered);return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:ENC.encode('ailem61-data')},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
async function sendSecureChunk(p,v){const seq=p.txSeq++,iv=random(12),aad=ENC.encode(JSON.stringify(['ailem61-packet',device,p.id,seq]));const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},p.channelKey,ENC.encode(JSON.stringify(v)));if(peers[p.id]===p&&p.dc.open)p.dc.send(JSON.stringify({seq,iv:b64(iv),ct:b64(ct)}))}
async function receiveSecureChunk(p,v){if(!p.started||!p.channelKey||v.seq!==p.rxSeq||typeof v.ct!=='string'||v.ct.length>36000||typeof v.iv!=='string')throw Error('Geçersiz paket');const iv=unb64(v.iv);if(iv.length!==12)throw Error('Geçersiz paket');const aad=ENC.encode(JSON.stringify(['ailem61-packet',p.id,device,v.seq]));const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad},p.channelKey,unb64(v.ct));p.rxSeq++;return JSON.parse(DEC.decode(raw))}
function attachConnection(name,dc){
 const id=dc.peer;
 if(!familyKey||!identitySigning||!identityPublic[name]||!hasTarget(name)||targets[id]!==name||id===device||peers[id]){try{dc.close()}catch(e){}return}
 const p={id,name,dc,auth:false,remoteReady:false,started:false,challenge:hex(random(24)),inventory:false,remoteHas:new Set(),remoteDeleted:new Set(),sent:new Set(),sentDeleted:new Set(),receiptSent:new Map(),profileSent:new Map(),panelCapable:false,panelRemote:new Map(),panelSent:new Map(),queue:[],queueBytes:0,pumping:false,partial:null,txSeq:0,rxSeq:0};
 peers[id]=p;const signing=identitySigning,verifyKey=identityPublic[name];p.ephemeral=generateEphemeral();
 p.connectTimer=setTimeout(()=>{if(peers[id]===p&&!dc.open)dropPeer(p,12000)},16000);
 const onOpen=async()=>{if(peers[id]!==p||p.helloSent)return;p.helloSent=true;clearTimeout(p.connectTimer);p.handshakeTimer=setTimeout(()=>{if(peers[id]===p&&!p.started)dropPeer(p,12000)},20000);try{p.eph=await p.ephemeral;if(peers[id]===p)dc.send(JSON.stringify({hello:p.challenge,ephemeral:p.eph.publicHex}))}catch(e){dropPeer(p)}};
 dc.on('open',onOpen);dc.on('close',()=>{if(peers[id]===p)dropPeer(p)});dc.on('error',()=>{if(peers[id]===p)dropPeer(p,12000)});
 let chain=Promise.resolve();dc.on('data',raw=>{chain=chain.then(async()=>{
 if(peers[id]!==p||typeof raw!=='string'||raw.length>40000)return;
 let v=JSON.parse(raw);
 if(!p.started){
 if(typeof v.hello==='string'&&!p.remoteHello&&/^[a-f0-9]{48}$/.test(v.hello)&&/^04[a-f0-9]{128}$/.test(v.ephemeral||'')){
 p.remoteHello=v.hello;p.remotePub=v.ephemeral;p.eph=await p.ephemeral;p.channelKey=await peerSessionKey(p);const proof=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},signing,transcript(p));if(peers[id]===p)dc.send(JSON.stringify({proof:b64(proof)}));return}
 if(typeof v.proof==='string'&&!p.auth&&p.remoteHello&&p.channelKey){const ok=await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},verifyKey,unb64(v.proof),transcript(p,true));if(peers[id]!==p)return;if(!ok){dropPeer(p);return}p.auth=true;dc.send(JSON.stringify({ready:true}));beginSync(p);return}
 if(v.ready===true){p.remoteReady=true;beginSync(p);return}return
 }
 v=await receiveSecureChunk(p,v);if(peers[id]!==p)return;
 if(typeof v.id!=='string'||v.id.length>60||typeof v.part!=='string'||v.part.length>8000||!Number.isInteger(v.index)||v.index<0)return;
 if(v.index===0)p.partial={id:v.id,parts:[],size:0,next:0};const c=p.partial;if(!c||c.id!==v.id||c.next!==v.index)return;
 c.next++;c.size+=v.part.length;if(c.size>MAX_PACKET){p.partial=null;dropPeer(p);return}c.parts.push(v.part);if(v.end===true){p.partial=null;await receive(p,JSON.parse(c.parts.join('')))}
 }).catch(()=>{if(peers[id]===p)dropPeer(p)})});
 if(dc.open)onOpen();refreshStatus();
}

function scheduleRestart(e,delay=4500){
 clearTimeout(restartTimer);
 restartTimer=setTimeout(()=>{restartTimer=null;if(epoch===e&&user){if(familyKey)openSlot(e,0);else openNode(e,device)}},delay);
}
function openSlot(e,index){
 if(e!==epoch||!user)return;
 if(index>=slotOrder.length){networkStatus='Bu hesap için üç cihaz yeri dolu. Bir cihazdan çıkış yap veya biraz bekle.';slot=-1;device=null;refreshStatus();scheduleRestart(e,18000);return}
 slotIndex=index;slot=slotOrder[index];device=slotIDs[slot];openNode(e,device);
}
function openNode(e,id){
 if(e!==epoch||!user||!id)return;
 closeNode();device=id;
 if(typeof Peer!=='function'){networkStatus='PeerJS yüklenemedi. İnternet bağlantısını kontrol edip sayfayı yenile.';refreshStatus();return}
 networkStatus='Bağlantı hizmeti açılıyor…';nodeOpenedAt=Date.now();
 let current;
 try{current=new Peer(id);node=current}catch(err){networkStatus='Bağlantı başlatılamadı.';refreshStatus();scheduleRestart(e);return}
 const live=()=>e===epoch&&node===current;
 current.on('open',()=>{
  if(!live())return;
  networkStatus='Bağlantı hizmeti hazır';
  
  refreshStatus();reconnect();
 });
 current.on('connection',dc=>{
  if(!live()||!targets[dc.peer]||dc.peer===device||device<dc.peer){try{dc.close()}catch(err){}return}
  attachConnection(targets[dc.peer],dc);
 });
 current.on('error',err=>{
  if(!live())return;
  const type=err?.type||'unknown';
  if(type==='unavailable-id'){
   closeNode();if(familyKey){openSlot(e,slotIndex+1);return}
   networkStatus='Bu manuel cihaz kimliği başka bir oturumda kullanılıyor.';scheduleRestart(e,12000);
  }else if(type==='peer-unavailable'){
   // Unoccupied device slots are expected. Their individual attempts will expire.
   if(current.open)networkStatus='Bağlantı hizmeti hazır';
  }else{networkStatus='Bağlantı sorunu: '+type;if(current.destroyed){node=null;scheduleRestart(e)}}
  refreshStatus();
 });
 current.on('disconnected',()=>{if(live()){networkStatus='Bağlantı kesildi; yeniden deneniyor…';refreshStatus()}});
 current.on('close',()=>{if(live()){node=null;networkStatus='Bağlantı kapandı; yeniden deneniyor…';refreshStatus();scheduleRestart(e)}});
 refreshStatus();
}
async function legacyStartPeer(){
 closePeers();const e=epoch,owner=user;if(!owner||!vaultKey||!vaultConfig)return;starting=true;
 try{
  const secret=vaultConfig.secret,ident=await importNetworkIdentity(owner);
  if(e!==epoch||user!==owner||!vaultKey)return;reconcileReceipts();if(!await save())throw Error('Kasa kaydedilemedi.');if(e!==epoch||user!==owner)return;
  const k=await crypto.subtle.importKey('raw',bytes(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const ids=await Promise.all(names.map(async n=>[n,await Promise.all(Array.from({length:SLOT_COUNT},async(_,i)=>'ailem61-'+(await mac('v61:device:'+n+':'+i,k)).slice(0,48)))]));
  if(e!==epoch||user!==owner)return;familyKey=k;identitySigning=ident.sig;identityPublic=ident.pub;
  for(const [n,list] of ids){for(const id of list)targets[id]=n;if(n!==owner)links[n]=list[0];else slotIDs=list}
  slotOrder=[0,1,2];openSlot(e,0);timer=setInterval(reconnect,3000);
 }catch(err){if(e===epoch){networkStatus=err.message||'Bağlantı başlatılamadı.';refreshStatus()}}
 finally{if(e===epoch)starting=false}
}
function reconnect(){
 if(!user||starting||navigator.onLine===false)return;
 if(!node){if(!restartTimer&&device)scheduleRestart(epoch);return}
 if(node.destroyed){node=null;scheduleRestart(epoch);return}
 const now=Date.now();
 if(node.disconnected){if(now-lastReconnect>4000){lastReconnect=now;try{node.reconnect()}catch(e){closeNode();scheduleRestart(epoch)}}return}
 if(!node.open){if(now-nodeOpenedAt>22000){closeNode();scheduleRestart(epoch)}return}
 let pending=Object.values(peers).filter(p=>!p.started).length;
 for(const [id,n] of Object.entries(targets)){
  if(pending>=6)break;
  if(id===device||device>=id||peers[id]||(nextTry[id]||0)>now)continue;
  try{nextTry[id]=now+15000+Math.random()*3000;const dc=node.connect(id,{reliable:true,serialization:'json'});attachConnection(n,dc);pending++}catch(e){nextTry[id]=now+10000}
 }
 for(const p of Object.values(peers))if(p.started&&!p.inventory&&now-(p.lastInventory||0)>4000)sendInventory(p);
 syncAll();
}
function reconnectNow(){if(!user)return;if(relaySession)relayTick();else startPeer()}
window.addEventListener('online',reconnectNow);
window.addEventListener('offline',()=>{networkStatus='İnternet bağlantısı kesildi';refreshStatus();if(relaySession)refreshRelaySyncDetail(relaySession)});
window.addEventListener('pageshow',()=>{if(shouldAutoLock()){void lockVault();return}if(user)reconnectNow()});
document.addEventListener('visibilitychange',()=>{
 if(document.visibilityState==='visible'&&user){
  reconnectNow();if(view==='chat'&&markRead(key(room)))save().then(ok=>{if(ok)syncAll()});
 }
});

function pairPanel(){
 if(!user||!vaultKey)return login();
 view='pair';pairing=true;header();
 const panel=el('div',undefined,'profile'),status=el('p',networkStatus,'connection-status');status.id='netstatus';
 panel.append(el('h2','Sunucu ve cihaz bağlantısı'),joinSetupPanel(),relayPanel(),status,tinyButton('Bağlantıyı yeniden dene',reconnectNow),tinyButton('Ana panele dön',dashboard));
 app.append(panel);footer();refreshStatus()
}

function backupData(owner){
 const out=freshData();
 out.messages=data.messages.filter(m=>visibleTo(m,owner));
 out.familyItems=Object.assign(dict(),data.familyItems);
 for(const [id,m] of Object.entries(data.deleted))if(visibleTo(m,owner))out.deleted[id]=m;
 const ids=new Set(out.messages.map(m=>m.id));
 for(const id of ids)if(data.receipts[id])out.receipts[id]=data.receipts[id];
 for(const [k,v] of Object.entries(data.seen))if(k.startsWith(owner+'@'))out.seen[k]=v;
 for(const n of names){if(data.photos[n])out.photos[n]=data.photos[n];if(data.photoTimes[n])out.photoTimes[n]=data.photoTimes[n]}
 if(data.nicknames[owner])out.nicknames[owner]=data.nicknames[owner];
 if(data.nicknameTimes[owner])out.nicknameTimes[owner]=data.nicknameTimes[owner];
 return {format:'ailem-backup',version:1,account:owner,exportedAt:new Date().toISOString(),data:out};
}
function safeBackup(payload,owner){
 if(!payload||payload.format!=='ailem-backup'||payload.version!==1||payload.account!==owner||!payload.data||!Array.isArray(payload.data.messages))throw Error('Bu dosya bu hesaba ait bir Ailem yedeği değil.');
 const clean=normalizeData(payload.data);
 clean.messages=clean.messages.filter(m=>visibleTo(m,owner));
 for(const [id,m] of Object.entries(clean.deleted))if(!visibleTo(m,owner))delete clean.deleted[id];
 const ids=new Set(clean.messages.map(m=>m.id));
 for(const id of Object.keys(clean.receipts))if(!ids.has(id))delete clean.receipts[id];
 for(const k of Object.keys(clean.seen))if(!k.startsWith(owner+'@'))delete clean.seen[k];
 for(const n of names.filter(n=>n!==owner)){delete clean.nicknames[n];delete clean.nicknameTimes[n]}
 return clean;
}
function backupPanel(){
 view='backup';header();const panel=el('div',undefined,'profile'),owner=user;
 const count=data.messages.filter(m=>visibleTo(m,owner)).length;
 const info=el('p',count+' mesaj bu hesap için cihazda saklanıyor.');
 const pass=el('input');pass.type='password';pass.placeholder='Yedek şifresi (en az 12 karakter)';pass.maxLength=128;const download=el('button','Şifreli yedeği indir'),upload=el('input');upload.type='file';upload.accept='.json,application/json';upload.hidden=true;
 const restore=el('button','Yedekten geri yükle','secondary'),status=el('p','','connection-status');status.setAttribute('role','status');
 download.onclick=async()=>{
  if(user!==owner)return;download.disabled=true;
  try{
   if(!strongPassword(pass.value))throw Error('En az 12 karakterli ayrı bir yedek şifresi belirle.');const salt=random(16),k=await deriveVault(pass.value,salt),payload=backupData(owner),sealed=await seal(k,payload,'ailem-backup-61');if(user!==owner)return;
   const blob=new Blob([JSON.stringify({format:'ailem-encrypted-backup',version:1,salt:b64(salt),...sealed})],{type:'application/json'}),url=URL.createObjectURL(blob),a=el('a');
   a.href=url;a.download='Ailem_'+safeFilename(owner,'')+'_'+new Date().toISOString().slice(0,10)+'.json';document.body.append(a);a.click();a.remove();
   setTimeout(()=>URL.revokeObjectURL(url),60000);status.textContent='Şifreli yedek hazırlandı. Şifreni unutma.';pass.value='';
  }catch(e){status.textContent=e.message||'Yedek hazırlanamadı.'}finally{download.disabled=false}
 };
 restore.onclick=()=>{upload.value='';upload.click()};
 upload.onchange=async()=>{
  const file=upload.files?.[0];if(!file)return;restore.disabled=true;status.textContent='Yedek kontrol ediliyor…';
  try{
   if(file.size>150*1024*1024)throw Error('Yedek dosyası 150 MB sınırını aşıyor.');
   const raw=typeof file.text==='function'?await file.text():await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsText(file)});
   let payload=JSON.parse(raw);if(payload.format==='ailem-encrypted-backup'){if(payload.version!==1||!pass.value)throw Error('Yedek şifresini yaz.');const salt=unb64(payload.salt);if(salt.length!==16)throw Error('Geçersiz yedek.');payload=await unseal(await deriveVault(pass.value,salt),payload,'ailem-backup-61')}else if(!confirm('Bu eski şifresiz yedeği içe aktarmak istediğine emin misin?'))return;const cleaned=safeBackup(payload,owner);
   if(user!==owner||view!=='backup')return;
   if(!confirm('Bu hesaba ait '+cleaned.messages.length+' mesaj mevcut geçmişle birleştirilsin mi?')){status.textContent='Geri yükleme iptal edildi.';return}
   data=mergeData(data,cleaned);if(!await save())throw Error('Yedek kaydedilemedi. Depolama alanını kontrol et.');
   status.textContent='Yedek birleştirildi. Yinelenen mesajlar eklenmedi.';info.textContent=data.messages.filter(m=>visibleTo(m,owner)).length+' mesaj bu hesap için cihazda saklanıyor.';syncAll();
  }catch(e){status.textContent=e.message||'Yedek okunamadı.'}
  finally{restore.disabled=false;upload.value=''}
 };
 const back=el('button','Ana panele dön','secondary');back.onclick=dashboard;
 panel.append(el('h2','Mesaj yedekleme'),info,el('p','Yedek AES-256-GCM ile şifrelenir. Yedek şifresi olmadan geri yüklenemez. Kişisel davet anahtarları yedeğe dahil edilmez.'),pass,download,restore,upload,status,back);app.append(panel);footer();
}

/* Browser compatibility diagnostics: no messages, family codes or credentials are sent. */
function browserDescription(){
  const ua=navigator.userAgent||'';
  let b='Tarayıcı';
  if(/GSA\//i.test(ua))b='Google uygulaması (uygulama içi tarayıcı)';
  else if(/MiuiBrowser|MiBrowser/i.test(ua))b='Mi Browser';
  else if(/SamsungBrowser/i.test(ua))b='Samsung Internet';
  else if(/Edg(?:A|iOS)?\//i.test(ua))b='Microsoft Edge';
  else if(/FxiOS|Firefox/i.test(ua))b='Firefox';
  else if(/; wv\)|\bwv\b/i.test(ua))b='Android uygulama içi tarayıcı';
  else if(/CriOS|Chrome|Chromium/i.test(ua))b='Chrome / Chromium';
  else if(/Safari/i.test(ua)&&/Version\//i.test(ua))b='Safari';
  else if(/AppleWebKit/i.test(ua))b='WebKit / uygulama içi tarayıcı';
  const os=/iPhone|iPad|iPod/i.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)?'iPhone / iPad':/Android/i.test(ua)?'Android':/Windows/i.test(ua)?'Windows':/Macintosh|Mac OS X/i.test(ua)?'macOS':/Linux/i.test(ua)?'Linux':'Cihaz';
  return b+' · '+os;
}
async function testLocalRTC(){
  const RTC=window.RTCPeerConnection||window.webkitRTCPeerConnection;
  if(!RTC)return {state:'bad',detail:'WebRTC özelliği bu tarayıcıda bulunamadı.'};
  let a,b,channel,reply,timer,closed=false;
  try {
    a=new RTC({iceServers:[]});b=new RTC({iceServers:[]});
    const queueA=[],queueB=[];
    const forward=(target,queue,candidate)=>{
      if(!candidate||closed)return;
      if(target.remoteDescription)target.addIceCandidate(candidate).catch(()=>{});
      else queue.push(candidate);
    };
    a.onicecandidate=e=>forward(b,queueB,e.candidate);
    b.onicecandidate=e=>forward(a,queueA,e.candidate);
    const token='ailem-test-'+Math.random().toString(36).slice(2);
    const success=new Promise(resolve=>{
      b.ondatachannel=e=>{
        reply=e.channel;
        reply.onmessage=m=>{if(m.data===token&&reply.readyState==='open')reply.send(token)};
      };
      channel=a.createDataChannel('ailem-local-test');
      channel.onmessage=e=>{if(e.data===token)resolve({state:'ok',detail:'Aynı tarayıcıda iki WebRTC kanalı arasında test mesajı gönderildi ve geri alındı.'})};
      channel.onopen=()=>{try{channel.send(token)}catch(e){}};
    });
    const setup=(async()=>{
      await a.setLocalDescription(await a.createOffer());
      await b.setRemoteDescription(a.localDescription);
      for(const c of queueB.splice(0))await b.addIceCandidate(c).catch(()=>{});
      await b.setLocalDescription(await b.createAnswer());
      await a.setRemoteDescription(b.localDescription);
      for(const c of queueA.splice(0))await a.addIceCandidate(c).catch(()=>{});
      return success;
    })();
    const timeout=new Promise(resolve=>{timer=setTimeout(()=>resolve({state:'warn',detail:'Yerel test 8 saniyede tamamlanamadı. Bu, karşı cihazın durumunu kesin olarak göstermez.'}),8000)});
    return await Promise.race([setup,timeout]);
  }catch(e){
    return {state:'warn',detail:'WebRTC var ancak yerel bağlantı kurulamadı ('+(e.name||'hata')+').'};
  }finally{
    closed=true;clearTimeout(timer);
    for(const item of [channel,reply,a,b])try{item?.close()}catch(e){}
  }
}
async function openCompatibilityTest(){
  if(document.querySelector('#compat-dialog'))return;
  const previous=document.activeElement;
  const overlay=el('div',undefined,'compat-overlay');
  overlay.id='compat-dialog';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby','compat-title');
  const box=el('div',undefined,'compat-box');
  const heading=el('div',undefined,'compat-heading');
  const title=el('h2','Tarayıcı uyumluluk testi');title.id='compat-title';
  const close=el('button','Kapat','secondary');close.type='button';
  heading.append(title,close);box.append(heading,el('p',browserDescription(),'compat-device'));
  const note=el('p','Tarayıcı adı yaklaşık olarak algılanır. Yerel test başka bir aile cihazıyla bağlantıyı garanti etmez.','compat-note');
  box.append(note);
  const list=el('div',undefined,'compat-list');list.setAttribute('aria-live','polite');box.append(list);
  const resultRows={};
  const add=(key,label)=>{
    const row=el('div',undefined,'compat-row'),top=el('div',undefined,'compat-row-top');
    const badge=el('span','Bekleniyor','compat-badge compat-pending'),detail=el('small','');
    top.append(el('strong',label),badge);row.append(top,detail);list.append(row);
    resultRows[key]={badge,detail};
  };
  const set=(key,state,detail)=>{
    const row=resultRows[key];
    row.badge.className='compat-badge compat-'+state;
    row.badge.textContent={ok:'Uygun',bad:'Sorun var',warn:'Kontrol et',pending:'Test ediliyor',info:'Bilgi'}[state];
    row.detail.textContent=detail;
  };
  add('secure','Güvenli bağlantı');add('network','İnternet durumu');add('storage','Mesaj depolama');add('crypto','Eşleştirme kodu desteği');add('rtc','WebRTC / P2P');add('library','P2P bağlantı kütüphanesi');add('loop','Yerel P2P mesaj testi');add('audio','Ses kaydı ve oynatma');add('microphone','Mikrofon izni');
  const microphone=el('button','Mikrofonu kontrol et','secondary');microphone.type='button';
  let micBusy=false,active=true,generation=0;
  microphone.onclick=async()=>{
    if(micBusy)return;
    if(!navigator.mediaDevices?.getUserMedia){set('microphone','bad','Mikrofon erişimi bu ortamda kullanılamıyor. Siteyi doğrudan tarayıcıda HTTPS ile aç.');return}
    micBusy=true;microphone.disabled=true;set('microphone','pending','Mikrofon izni bekleniyor…');
    let stream;
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      const available=stream.getAudioTracks().some(t=>t.readyState==='live');
      if(active)set('microphone',available?'ok':'warn',available?'Mikrofon erişimi başarılı. Ses kaydedilmedi veya gönderilmedi.':'Etkin mikrofon bulunamadı.');
    }catch(e){
      if(active)set('microphone','warn',e.name==='NotAllowedError'?'Mikrofon izni verilmedi veya erişim engellendi. Site izinlerini kontrol et.':e.name==='NotFoundError'?'Mikrofon bulunamadı.':e.name==='NotReadableError'?'Mikrofon şu anda kullanılamıyor.':'Mikrofon testi başarısız ('+(e.name||'hata')+').');
    }finally{
      stream?.getTracks().forEach(t=>t.stop());micBusy=false;microphone.disabled=false;
    }
  };
  box.append(microphone);
  const peersTitle=el('h3','Aile bağlantıları'),peerStatus=el('p',''),peerList=el('div',undefined,'compat-list');
  box.append(peersTitle,peerStatus,peerList);
  const info=el('small','Karşı cihazlar aynı aileye özel davetle katılmış ve uygulama açık olmalıdır. Bazı ağlarda doğrudan P2P bağlantısı engellenebilir.','compat-note');
  box.append(info);
  const actions=el('div',undefined,'compat-actions');
  const retry=el('button','Testi yenile');retry.type='button';
  const done=el('button','Tamam','secondary');done.type='button';
  actions.append(retry,done);box.append(actions);overlay.append(box);document.body.append(overlay);
  function updatePeers(){
    if(!active)return;
    if(!user){
      peerStatus.textContent='Aile bağlantılarını görmek için hesabına giriş yap.';peerList.replaceChildren();return;
    }
    const summary=!node?'Bağlantı hizmeti başlatılmadı.':node.destroyed?'Bağlantı hizmeti durdu.':node.disconnected?'Bağlantı hizmeti kesildi.':node.open?'Bağlantı hizmeti hazır.':'Bağlantı hizmeti açılıyor…';
    peerStatus.textContent=summary+(networkStatus&&networkStatus!==summary.replace(/\.$/,'')?' · '+networkStatus:'')+(familyKey?' · Bu hesap: '+ownDeviceCount()+' cihaz':'');
    const rows=[];
    for(const n of names.filter(n=>n!==user)){
      const count=activePeers(n).length,connected=count>0;
      const state=connected?'ok':!hasTarget(n)?'info':'warn';
      const label=connected?'Bağlı ('+count+')':!hasTarget(n)?'Eşleştirilmemiş':pendingFor(n)?'Bağlanıyor / doğrulanıyor':'Karşı cihaz bekleniyor';
      const row=el('div',undefined,'compat-row-top');row.append(el('strong',n),el('span',label,'compat-badge compat-'+state));rows.push(row);
    }
    peerList.replaceChildren(...rows);
  }
  function networkCheck(){
    if(!active)return;
    set('network',navigator.onLine===false?'bad':'info',navigator.onLine===false?'Tarayıcı çevrimdışı görünüyor.':'Tarayıcı çevrimiçi görünüyor. Bu tek başına P2P bağlantısını doğrulamaz.');
  }
  async function run(){
    const attempt=++generation;retry.disabled=true;
    set('secure',window.isSecureContext?'ok':'bad',window.isSecureContext?(location.protocol==='https:'?'HTTPS etkin.':'Güvenli yerel ortam etkin. GitHub Pages adresini kullanman önerilir.'):'Güvenli bağlantı yok. GitHub Pages HTTPS adresini kullan.');
    networkCheck();
    let storage=false,temp='ailem-compat-test-'+Date.now()+'-'+Math.random();
    try{localStorage.setItem(temp,'ok');storage=localStorage.getItem(temp)==='ok'}catch(e){}finally{try{localStorage.removeItem(temp)}catch(e){}}
    set('storage',storage&&storageOK?'ok':'warn',storage&&storageOK?'Mesaj depolaması: '+storageMode+'. Geçici ayar testi başarılı. Geçmişe dokunulmadı.':'Mesaj veya ayar depolaması engellenmiş olabilir. Boş alan ve izinleri kontrol et.');
    const rtc=window.RTCPeerConnection||window.webkitRTCPeerConnection;
    set('rtc',rtc?'ok':'bad',rtc?'WebRTC arayüzü mevcut. Yerel mesaj testi ayrıca yapılıyor.':'WebRTC bulunamadı. Siteyi Safari, Chrome veya Edge gibi güncel bir tarayıcıda aç.');
    set('library',typeof Peer==='function'?'ok':'bad',typeof Peer==='function'?'PeerJS yüklendi.':'PeerJS yüklenemedi. İnternet bağlantısını kontrol edip sayfayı yeniden aç.');
    const canMic=!!navigator.mediaDevices?.getUserMedia;
    const canRecord=typeof window.MediaRecorder==='function';
    const audio=el('audio');
    const formats=[['WebM / Opus','audio/webm;codecs=opus'],['MP4 / AAC','audio/mp4;codecs=mp4a.40.2'],['Ogg / Opus','audio/ogg;codecs=opus']];
    const recordable=formats.filter(f=>{try{return canRecord&&typeof MediaRecorder.isTypeSupported==='function'&&MediaRecorder.isTypeSupported(f[1])}catch(e){return false}}).map(f=>f[0]);
    const playable=formats.filter(f=>{try{return !!audio.canPlayType(f[1])}catch(e){return false}}).map(f=>f[0]);
    set('audio',canMic&&canRecord?'info':'warn',(canMic&&canRecord?'Kayıt arayüzü mevcut.':'Ses kaydı arayüzü eksik.')+' Kayıt formatları: '+(recordable.join(', ')||'belirlenemedi')+'. Oynatma formatları: '+(playable.join(', ')||'belirlenemedi')+'.');
    if(!micBusy)set('microphone',canMic?'info':'warn',canMic?'İzni sınamak için Mikrofonu kontrol et düğmesine bas.':'Mikrofon erişim arayüzü yok.');
    microphone.disabled=!canMic||micBusy;
    set('crypto','pending','Yerel şifreleme işlemi sınanıyor…');
    set('loop','pending','Yerel veri kanalı açılıyor…');
    const cryptoCheck=(async()=>{
      try{
        const testKey=await crypto.subtle.importKey('raw',new Uint8Array(32),{name:'HMAC',hash:'SHA-256'},false,['sign']);
        const signature=await crypto.subtle.sign('HMAC',testKey,new TextEncoder().encode('ailem-test'));
        if(active&&attempt===generation)set('crypto',signature.byteLength===32?'ok':'warn','Eşleştirme için kullanılan yerel HMAC işlemi '+(signature.byteLength===32?'başarılı.':'beklenen sonucu vermedi.'));
      }catch(e){if(active&&attempt===generation)set('crypto','bad','Eşleştirme için gereken kriptografi çalışmıyor. Güvenli HTTPS adresini kullan.')}
    })();
    const loopCheck=testLocalRTC().then(r=>{if(active&&attempt===generation)set('loop',r.state,r.detail)});
    updatePeers();
    await Promise.all([cryptoCheck,loopCheck]);
    if(active&&attempt===generation)retry.disabled=false;
  }
  const interval=setInterval(()=>{updatePeers();networkCheck()},2000);
  function dismiss(){
    if(!active)return;active=false;generation++;clearInterval(interval);
    document.removeEventListener('keydown',onKey);
    if('inert' in app)app.inert=false;
    overlay.remove();
    if(previous?.isConnected)previous.focus();
    else document.querySelector('#compat-open')?.focus();
    if(view==='chat'&&user)chat({preserve:true});else refreshFamilyPanel();
  }
  function onKey(e){
    if(e.key==='Escape'){e.preventDefault();dismiss();return}
    if(e.key!=='Tab')return;
    const buttons=[...box.querySelectorAll('button:not(:disabled)')];
    if(!buttons.length)return;
    if(e.shiftKey&&(document.activeElement===buttons[0]||!box.contains(document.activeElement))){e.preventDefault();buttons[buttons.length-1].focus()}
    else if(!e.shiftKey&&(document.activeElement===buttons[buttons.length-1]||!box.contains(document.activeElement))){e.preventDefault();buttons[0].focus()}
  }
  close.onclick=done.onclick=dismiss;retry.onclick=run;
  overlay.onclick=e=>{if(e.target===overlay)dismiss()};
  document.addEventListener('keydown',onKey);
  if('inert' in app)app.inert=true;
  close.focus();await run();
}


window.addEventListener('hashchange',()=>{
 const hash=location.hash;if(!/^#aile(?:61|65)=/.test(hash))return;
 window.ailemPendingInvite=hash;try{history.replaceState(history.state,'',location.pathname+location.search)}catch(e){}
 if(vaultKey&&!locking){if(isSharedInvite(hash)){if(acceptSwitch())lockVault()}else if(user)switchAccount();else if(view==='login')login()}
 else if(!locking)showVaultScreen()
});
// Ailem 7: shared polls and independent votes use the existing encrypted panel sync.
function pollOptions(item){try{const a=JSON.parse(item.text);return Array.isArray(a)&&a.length>=2&&a.length<=6&&a.every(v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=80)&&new Set(a.map(v=>v.toLocaleLowerCase('tr-TR'))).size===a.length?a:null}catch{return null}}
function voteData(item){try{const a=JSON.parse(item.text);return a&&idValid(a.poll)&&Number.isInteger(a.choice)&&a.choice>=0&&a.choice<6&&item.id===a.poll+'-v'+names.indexOf(item.author)&&item.editor===item.author?a:null}catch{return null}}
function validPollItem(x){
 if(x.date||x.time||x.assigned||x.media||x.editor!==x.author)return false;
 if(x.kind==='poll')return !!pollOptions(x);
 return x.title==='Oy'&&!x.done&&!!voteData(x);
}
function pollsPanel(){
 if(!vaultKey||!user)return login();view='polls';header();const owner=user,config=vaultConfig,panel=el('div',undefined,'family-section'),form=el('form',undefined,'panel-form'),question=inputField(form,'Soru','text',160,true),opt=textareaField(form,'Seçenekler (her satıra bir seçenek, 2–6)',true),submit=el('button','Oylamayı başlat'),status=el('p','','panel-status'),list=el('div',undefined,'v7-list');opt.maxLength=500;opt.placeholder='Evde film izleyelim\nDışarı çıkalım';submit.type='submit';form.append(submit);status.setAttribute('role','status');let busy=false;
 const active=()=>!!vaultKey&&!locking&&user===owner&&vaultConfig===config&&view==='polls';
 async function action(fn){if(busy||!active())return;busy=true;render();try{if(!await fn())throw Error('Kaydedilemedi.');if(active())status.textContent='Kaydedildi; bağlı aile cihazlarıyla eşitlenir.'}catch(e){if(active())status.textContent=e.message}finally{busy=false;if(active())render()}}
 form.onsubmit=async e=>{e.preventDefault();const options=opt.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean),q=question.value.trim();if(!q||!pollOptions({text:JSON.stringify(options)})){status.textContent='Bir soru ve 2–6 farklı, en çok 80 karakterli seçenek yaz.';return}if(sharedItems('poll').filter(x=>!x.done).length>=30){status.textContent='Önce açık bir oylamayı kapat.';return}await action(async()=>{const ok=await commitPanel(makePanelItem('poll',{title:q,text:JSON.stringify(options)}));if(ok){question.value='';opt.value=''}return ok})};
 function vote(id,i,rect){return action(async()=>{const item=data.familyItems[id];if(!item||item.deleted||item.done||!pollOptions(item)?.[i])return false;const vid=id+'-v'+names.indexOf(owner),old=data.familyItems[vid];const base=old||{...makePanelItem('vote'),id:vid,version:0};const ok=await commitPanel(makePanelItem('vote',{title:'Oy',text:JSON.stringify({poll:id,choice:i}),deleted:false},base));if(ok&&active())fxBurst(rect);return ok})}
 function render(){submit.disabled=busy;const cards=[];for(const p of sharedItems('poll').sort((a,b)=>Number(a.done)-Number(b.done)||b.updated-a.updated)){const options=pollOptions(p);if(!options)continue;const votes=sharedItems('vote').map(v=>({v,d:voteData(v)})).filter(x=>x.d?.poll===p.id&&x.d.choice<options.length);const selected=votes.find(x=>x.v.author===owner)?.d.choice;const card=el('article',undefined,'v7-card');card.append(el('strong',p.title),el('small',p.author+' · '+(p.done?'Kapalı':'Açık')+' · '+votes.length+'/'+names.length+' oy'));
 for(let i=0;i<options.length;i++){const count=votes.filter(x=>x.d.choice===i).length,b=tinyButton(options[i]+' — '+count+' oy'+(selected===i?' ✓':''),()=>vote(p.id,i,fxRect(b)),'secondary v7-vote');b.disabled=busy||p.done;b.setAttribute('aria-pressed',String(selected===i));const meter=el('progress');meter.max=names.length;meter.value=count;meter.setAttribute('aria-label',options[i]+' oy sayısı');card.append(b,meter)}
 if(p.author===owner&&!p.done){const close=tinyButton('Oylamayı kapat',()=>{if(confirm('Oylama kapatılsın mı?'))action(()=>commitPanel(makePanelItem('poll',{done:true},data.familyItems[p.id]))) });close.disabled=busy;card.append(close)}cards.push(card)}
 list.replaceChildren(...(cards.length?cards:[el('p','Henüz oylama yok.','empty-state')]))}
 panel.append(sectionTop('🗳️','Aile oylamaları',()=>chat(),'← Mesajlaşma'),el('p','Her aile üyesi bir oy kullanabilir; açık oylamada oyunu değiştirebilir. Bağlı cihazlar eşitlenir. Oylama kapanmadan verilmiş çevrim dışı oylar sonradan gelebilir.','panel-help'),form,status,list);app.append(panel);footer();setPanelRefresh(render);render()
}
// Search stays local. Count all matches but retain at most one page of results.
function searchVisibleMessages(src,owner,query,roomKey,displayName,limit=100){
 const norm=v=>String(v||'').toLocaleLowerCase('tr-TR').normalize('NFC'),terms=norm(query.trim()).split(/\s+/);
 const hits=[];let count=0;
 if(!query.trim())return {hits,count};
 for(let i=src.messages.length-1;i>=0;i--){
  const m=src.messages[i];if(roomKey&&m.room!==roomKey||own(src.deleted,m.id)||!visibleTo(m,owner))continue;
  const text=norm([m.body,m.from,displayName(m.from),m.time,m.media?.name].filter(Boolean).join(' '));
  if(terms.every(t=>text.includes(t))){count++;if(hits.length<limit)hits.push(m)}
 }
 return {hits,count}
}
function messageSearchPanel(){
 if(!user)return login();view='messageSearch';header();const owner=user,panel=el('div',undefined,'family-section'),query=el('input'),scope=el('select'),list=el('div',undefined,'v7-list'),status=el('p','','panel-status');query.type='search';query.placeholder='Mesajlarda kelime, kişi veya tarih ara';query.maxLength=300;query.setAttribute('aria-label','Mesajlarda ara');status.setAttribute('role','status');
 for(const n of ['all','group',...names.filter(n=>n!==owner)]){const o=el('option',n==='all'?'Tüm sohbetler':n==='group'?'Aile grubu':display(n));o.value=n;scope.append(o)}scope.setAttribute('aria-label','Sohbet filtresi');
 let searchTimer=null;
 function render(){
  clearTimeout(searchTimer);searchTimer=null;if(user!==owner||view!=='messageSearch'||!panel.isConnected)return;
  const q=query.value.trim();if(!q){status.textContent='Aramak için bir kelime yaz.';list.replaceChildren();return}
  const {hits,count}=searchVisibleMessages(data,owner,q,scope.value==='all'?null:key(scope.value),display);
  status.textContent=count+' sonuç'+(count>100?' (ilk 100 gösteriliyor)':'');
  list.replaceChildren(...hits.map(m=>{const target=m.room==='group'?'group':roomMembers(m.room).find(n=>n!==owner),b=el('button',undefined,'secondary v7-search-result');
   b.append(el('strong',m.from+' · '+(target==='group'?'Aile grubu':display(target))),el('span',(m.body||m.media?.name||'Ses kaydı').slice(0,350)),el('small',m.time));
   b.onclick=()=>{if(user!==owner||view!=='messageSearch')return;room=target;mediaDraft=null;chat({targetId:m.id})};return b
  }))
 }
 query.oninput=()=>{clearTimeout(searchTimer);status.textContent='Aranıyor…';searchTimer=setTimeout(render,140)};scope.onchange=render;
 panel.append(sectionTop('🔎','Mesajlarda ara',()=>chat(),'← Mesajlaşma'),query,scope,status,list);app.append(panel);footer();setPanelRefresh(render);render();query.focus()
}
// Notifications never expose message content outside the unlocked application.
let v7ToastTimer=null;
function notificationPrefs(owner=user){return vaultConfig?.notificationPrefs?.[owner]||{desktop:false,toast:true}}
function clearV7Toast(){clearTimeout(v7ToastTimer);document.querySelector('#v7-toast')?.remove()}
function notifyMessage(m){if(!user||!vaultKey||locking||m.from===user||!visibleTo(m,user)||readAllowed()&&m.room===key(room))return;const prefs=notificationPrefs(),owner=user;
 if(prefs.toast!==false&&!document.hidden){clearV7Toast();const toast=el('button',undefined,'v7-toast');toast.append(el('span','🔔','fx-notification-bell'),el('span',' '+display(m.from)+' yeni mesaj gönderdi'));fxRestartClass(document.querySelector('.fx-notification-button'),'fx-notification-ring',900);toast.id='v7-toast';toast.type='button';toast.setAttribute('role','status');toast.onclick=()=>{if(user!==owner)return;clearV7Toast();room=m.room==='group'?'group':roomMembers(m.room).find(n=>n!==owner);chat()};document.body.append(toast);v7ToastTimer=setTimeout(clearV7Toast,5500)}
 if(prefs.desktop===true&&document.hidden&&'Notification' in window&&Notification.permission==='granted'){try{new Notification('Ailem',{body:'Yeni bir aile mesajın var.',tag:'ailem-message'})}catch{}}
}
function notificationsPanel(){
 if(!user)return login();view='notifications';header();const owner=user,config=vaultConfig,panel=el('div',undefined,'family-section'),status=el('p','','panel-status'),list=el('div',undefined,'v7-list'),desktop=tinyButton('Cihaz bildirimlerini etkinleştir',async()=>{if(!('Notification' in window)){status.textContent='Bu tarayıcı cihaz bildirimi desteklemiyor.';return}try{const permission=await Notification.requestPermission();if(user!==owner||vaultConfig!==config||view!=='notifications')return;if(permission!=='granted'){status.textContent='Bildirim izni verilmedi.';return}await change({desktop:true});status.textContent='Cihaz bildirimleri etkin.'}catch{status.textContent='Bu tarayıcıda cihaz bildirimi açılamadı.'}}),toast=el('input'),toastLabel=el('label',undefined,'theme-toggle'),disable=tinyButton('Cihaz bildirimlerini kapat',()=>change({desktop:false}));toast.type='checkbox';toast.checked=notificationPrefs(owner).toast!==false;toastLabel.append(toast,el('span','Uygulama içi yeni mesaj bildirimi'));toast.onchange=()=>change({toast:toast.checked});
 async function change(patch){if(user!==owner||vaultConfig!==config)return;const all=config.notificationPrefs||(config.notificationPrefs=dict()),old=all[owner];all[owner]={...notificationPrefs(owner),...patch};if(!await save()){all[owner]=old;status.textContent='Tercih kaydedilemedi.'}else status.textContent='Tercih kaydedildi.';if(user===owner&&view==='notifications')render()}
 function render(){const prefs=notificationPrefs(owner);toast.checked=prefs.toast!==false;desktop.hidden=prefs.desktop===true&&'Notification' in window&&Notification.permission==='granted';disable.hidden=!prefs.desktop;const counts=unreadRoomCounts(data,owner);const rows=['group',...names.filter(n=>n!==owner)].filter(n=>counts.get(key(n))>0).map(n=>tinyButton((n==='group'?'Aile grubu':display(n))+' · '+counts.get(key(n))+' okunmamış',()=>{room=n;chat()}));list.replaceChildren(...(rows.length?rows:[el('p','Okunmamış mesaj yok.','empty-state')]))}
 panel.append(sectionTop('🔔','Bildirimler',()=>chat(),'← Mesajlaşma'),el('p','Bildirimler Ailem açıkken gelir. Uygulama kapalıyken mesajlar sunucuda bekler; uygulamayı açınca eşitlenir. Kapalı uygulama için sistem bildirimi henüz yok.','panel-help'),toastLabel,desktop,disable,status,el('h3','Okunmamış mesajlar'),list);app.append(panel);footer();setPanelRefresh(render);render()
}
const HOME_STYLES={classic:'Klasik',waves:'Dalgalı',dots:'Noktalı',minimal:'Sade'};
function homePrefs(owner=user){const p=vaultConfig?.homePrefs?.[owner];return {background:own(HOME_STYLES,p?.background)?p.background:'classic',compact:p?.compact===true,pins:Array.isArray(p?.pins)?p.pins.filter(x=>typeof x==='string').slice(0,20):[]}}
function customizeHome(defs){const owner=user,config=vaultConfig;view='homeCustomize';header();const panel=el('div',undefined,'family-section'),status=el('p','','panel-status'),form=el('form',undefined,'panel-form'),background=el('select'),compact=el('input'),compactLabel=el('label',undefined,'theme-toggle'),prefs=homePrefs(owner),list=el('div',undefined,'v7-list');for(const [id,label] of Object.entries(HOME_STYLES)){const o=el('option',label);o.value=id;background.append(o)}background.value=prefs.background;field(form,'Ana ekran arka planı',background);compact.type='checkbox';compact.checked=prefs.compact;compactLabel.append(compact,el('span','Sıkı kart düzeni'));form.append(compactLabel,el('h3','Favorileri en üste taşı'),el('p','Seçtiğin kartlar ana panelde önce görünür. Diğer kartlar kaybolmaz.','panel-help'),list);
 const fields=[];for(const d of defs){const c=el('input'),l=el('label',undefined,'theme-toggle');c.type='checkbox';c.checked=prefs.pins.includes(d.id);l.append(c,el('span',d.icon+' '+d.name));fields.push([d.id,c]);list.append(l)}const submit=el('button','Kaydet ve ana panele dön');submit.type='submit';form.append(submit);form.onsubmit=async e=>{e.preventDefault();if(user!==owner||vaultConfig!==config)return;submit.disabled=true;const all=config.homePrefs||(config.homePrefs=dict()),old=all[owner];all[owner]={background:background.value,compact:compact.checked,pins:fields.filter(([,c])=>c.checked).map(([id])=>id)};if(await save()){if(user===owner&&view==='homeCustomize')dashboard()}else{all[owner]=old;status.textContent='Kaydedilemedi.';submit.disabled=false}};panel.append(sectionTop('🏠','Ana ekranı kişiselleştir'),form,tinyButton('🎨 Tema ve renkleri değiştir',themePanel),status);app.append(panel);footer()
}
// Four-in-a-row uses independent synchronized game records, leaving old 3×3 games untouched.
function fourBoard(moves){const b=Array(42).fill('');for(let i=0;i<moves.length;i++){const c=moves[i];let r=5;while(r>=0&&b[r*7+c])r--;if(r<0)return null;b[r*7+c]=i%2?'O':'X'}return b}
function fourOutcome(moves){const b=fourBoard(moves);if(!b)return 'invalid';for(let r=0;r<6;r++)for(let c=0;c<7;c++){const v=b[r*7+c];if(!v)continue;for(const [dr,dc] of [[0,1],[1,0],[1,1],[1,-1]]){const rr=r+3*dr,cc=c+3*dc;if(rr>=0&&rr<6&&cc>=0&&cc<7&&[1,2,3].every(i=>b[(r+i*dr)*7+c+i*dc]===v))return v}}return moves.length===42?'draw':''}
function fourMoves(x){try{const m=JSON.parse(x.text);if(!Array.isArray(m)||m.length>42||m.some(v=>!Number.isInteger(v)||v<0||v>6)||!fourBoard(m))return null;for(let i=1;i<m.length;i++)if(fourOutcome(m.slice(0,i)))return null;return m}catch{return null}}
function validFour(x){const m=fourMoves(x);return x.title==='4’lü sıra'&&member(x.assigned)&&x.assigned!==x.author&&!x.date&&!x.time&&m!==null&&x.done===!!fourOutcome(m)&&x.editor===(m.length?(m.length%2?x.author:x.assigned):x.author)}
function fourPanel(){
 if(!vaultKey||!user)return login();view='four';header();const owner=user,config=vaultConfig,panel=el('div',undefined,'family-section'),other=el('select'),create=el('button','4’lü oyun oluştur'),bar=el('div',undefined,'game-actions'),status=el('p','','panel-status'),list=el('div',undefined,'game-list');other.setAttribute('aria-label','Oyun arkadaşını seç');for(const n of names.filter(n=>n!==owner)){const o=el('option',n);o.value=n;other.append(o)}bar.append(other,create);let busy=false;
 const active=()=>vaultKey&&!locking&&user===owner&&vaultConfig===config&&view==='four';
 async function action(fn){if(busy||!active())return;busy=true;render();try{if(!await fn())throw Error('Kaydedilemedi.');status.textContent='Kaydedildi; bağlı cihazlarla eşitlenir.'}catch(e){status.textContent=e.message}finally{busy=false;if(active())render()}}
 create.onclick=()=>action(()=>{if(sharedItems('connect4').filter(x=>!x.done&&[x.author,x.assigned].includes(owner)).length>=8)throw Error('Önce açık oyunlardan birini bitir veya kaldır.');return commitPanel(makePanelItem('connect4',{title:'4’lü sıra',text:'[]',assigned:other.value}))});
 function move(id,col){return action(()=>{const item=data.familyItems[id],m=item&&!item.deleted?fourMoves(item):null;if(!m||fourOutcome(m)||gameTurn(item,m)!==owner||!fourBoard([...m,col]))return false;const next=[...m,col];return commitPanel(makePanelItem('connect4',{text:JSON.stringify(next),done:!!fourOutcome(next)},item))})}
 function remove(id){if(confirm('Oyun kaldırılsın mı?'))action(()=>{const x=data.familyItems[id];return x&&!x.deleted&&[x.author,x.assigned].includes(owner)&&commitPanel(deletePanelItem(x))})}
 function render(){create.disabled=busy;const cards=[];for(const item of sharedItems('connect4').filter(x=>[x.author,x.assigned].includes(owner)).sort((a,b)=>Number(a.done)-Number(b.done)||b.updated-a.updated)){const m=fourMoves(item);if(!m)continue;const b=fourBoard(m),out=fourOutcome(m),card=el('article',undefined,'game-card'),grid=el('div',undefined,'game-board v7-game-board'),columns=el('div',undefined,'v7-game-columns');card.append(el('strong',item.author+' (🔴) · '+item.assigned+' (🔵)'),el('p',out==='draw'?'Berabere':out?(out==='X'?item.author:item.assigned)+' kazandı!':'Sıra: '+gameTurn(item,m),'game-state'));for(let c=0;c<7;c++){const btn=tinyButton('↓ '+(c+1),()=>move(item.id,c));btn.disabled=busy||!!out||!!b[c]||gameTurn(item,m)!==owner;btn.setAttribute('aria-label',(c+1)+'. sütuna bırak');columns.append(btn)}for(let i=0;i<42;i++){const cell=el('div',b[i]==='X'?'🔴':b[i]==='O'?'🔵':'·','game-cell');grid.append(cell)}card.append(columns,grid,tinyButton('Oyunu kaldır',()=>remove(item.id)));cards.push(card);fxGameResult(card,item.id,out,out==='X'?item.author:out==='O'?item.assigned:null,owner)}list.replaceChildren(...(cards.length?cards:[el('p','Henüz 4’lü sıra oyunu yok.','empty-state')]))}
 panel.append(sectionTop('🔴','4’lü sıra oyunu'),el('p','Aile üyenle sırayla bir sütun seç. Yatay, dikey veya çapraz dört taş yapan kazanır.','panel-help'),bar,status,list,tinyButton('← Aile oyunları',gamesPanel));app.append(panel);footer();setPanelRefresh(render);render()
}


