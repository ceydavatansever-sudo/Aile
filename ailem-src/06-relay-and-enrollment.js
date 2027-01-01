// Ailem 8.0 server preview. Enrollment credential is supplied only in the local UI.
// One packet per immutable event/recipient. HKDF derives a different AES-GCM key
// for each keyed content ID; retries of identical content produce identical bytes.
const RELAY_URL='https://plain-base-bca7ailem-mesaj-sunucusu.ceydavatansever.workers.dev';
const RELAY_CHUNK=350000,RELAY_MAX_PARTS=48,RELAY_POLL=12000;
let relaySession=null,relayTimer=null;
const relaySlot=n=>'m'+names.indexOf(n);
const relayName=s=>typeof s==='string'&&/^m[0-4]$/.test(s)?names[Number(s[1])]:null;
const relayHex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const relayLive=s=>relaySession===s&&vaultConfig===s.config&&vaultKey&&user===s.owner&&!locking&&!s.abort.signal.aborted;
function relayStop(){stopCallLoop();clearTimeout(relayTimer);relayTimer=null;if(relaySession)relaySession.abort.abort();relaySession=null}
function relaySyncDetail(s){
 if(!s||!relayLive(s))return 'Sunucu oturumu hazırlanıyor.';
 const last=s.lastSyncAt?'Son tamamlanan eşitleme: '+new Date(s.lastSyncAt).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'}):'Bu oturumda henüz eşitleme tamamlanmadı.';
 return last+(navigator.onLine===false?' · Çevrimdışı':s.busy?' · Eşitleniyor…':'')
}
function refreshRelaySyncDetail(s){if(relayLive(s)){const item=document.querySelector('#relay-sync-detail');if(item)item.textContent=relaySyncDetail(s)}}
function relayStatus(s,msg){if(relayLive(s)){networkStatus=msg;refreshStatus();refreshRelaySyncDetail(s)}}
async function relayManualSync(){
 const s=relaySession;
 if(!s||!relayLive(s)||!s.config.relay8?.enabled)return 'Sunucu oturumu hazır değil.';
 if(navigator.onLine===false)return 'İnternet bağlantısı yok. Mesajlar cihazda bekliyor.';
 if(s.busy)return 'Eşitleme zaten devam ediyor.';
 if(s.manualSyncAt&&Date.now()-s.manualSyncAt<3000)return 'Biraz sonra tekrar deneyebilirsin.';
 s.manualSyncAt=Date.now();await relayTick(s);
 return relayLive(s)?networkStatus:'Oturum değişti.'
}
async function relayContext(config,owner){
 const base=await crypto.subtle.importKey('raw',Uint8Array.from(config.secret.match(/../g),x=>parseInt(x,16)),'HKDF',false,['deriveKey','deriveBits']);
 const salt=ENC.encode('Ailem-8 relay v1');
 const hmac=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:ENC.encode('packet-ID')},base,{name:'HMAC',hash:'SHA-256',length:256},false,['sign']);
 const family=hex(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info:ENC.encode('family routing ID')},base,256));
 const sig=await crypto.subtle.importKey('jwk',config.identities[owner],{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const roster=Object.fromEntries(names.map(n=>{const j=config.roster[n];return [relaySlot(n),{kty:'EC',crv:'P-256',x:j.x,y:j.y,ext:true}]}));
 return {base,hmac,family,sig,roster,owner,actor:relaySlot(owner),config,abort:new AbortController(),busy:false}
}
function relayRetrySeconds(status,value){
 return Number.isSafeInteger(value)&&value>=1&&value<=86400?value:status===507?300:60
}
function relayHttpError(status,result){
 const message=status===429?'Sunucu istek sınırı · biraz sonra tekrar dene.':status===507?'Sunucu depolama kotası dolu · mesajlar cihazda bekliyor.':result?.error||'HTTP '+status;
 const e=Error(message);e.status=status;
 if(status===429||status===507)e.retryAfter=relayRetrySeconds(status,result?.retryAfter);
 return e
}
async function relayRequest(s,path,extra,credential){
 if(s.abort.signal.aborted)throw Error('Oturum kapandı.');
 const raw=JSON.stringify(path==='/register'?extra:{family:s.family,actor:s.actor,ts:Date.now(),...extra});
 const headers={'content-type':'application/json'};
 if(path==='/register')headers['x-ailem-enrollment']=credential;
 else headers['x-ailem-signature']=b64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},s.sig,ENC.encode('AILEM-SERVER-1\n'+path+'\n'+raw)));
 const control=new AbortController(),stop=()=>control.abort();
 s.abort.signal.addEventListener('abort',stop,{once:true});const timeout=setTimeout(stop,25000);
 if(s.abort.signal.aborted)stop();
 try{
  const response=await fetch(RELAY_URL+path,{method:'POST',headers,body:raw,signal:control.signal,cache:'no-store',credentials:'omit',redirect:'error'});
  const result=await response.json();
  if(!response.ok)throw relayHttpError(response.status,result)
  return result
 }finally{clearTimeout(timeout);s.abort.signal.removeEventListener('abort',stop)}
}
const relayAAD=(s,actor,recipient,id)=>ENC.encode(JSON.stringify(['Ailem-8',s.family,actor,recipient,id]));
async function relayPacketId(s,actor,recipient,raw){return hex(await crypto.subtle.sign('HMAC',s.hmac,ENC.encode(JSON.stringify([actor,recipient,raw]))))}
async function relayPacketKey(s,actor,recipient,id){
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:ENC.encode(id),info:relayAAD(s,actor,recipient,id)},s.base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
async function relayEncrypt(s,recipient,obj){
 const raw=JSON.stringify(obj),id=await relayPacketId(s,s.actor,recipient,raw),k=await relayPacketKey(s,s.actor,recipient,id);
 const chunk=b64(await crypto.subtle.encrypt({name:'AES-GCM',iv:new Uint8Array(12),additionalData:relayAAD(s,s.actor,recipient,id)},k,ENC.encode(raw)));
 if(chunk.length>RELAY_CHUNK*RELAY_MAX_PARTS)throw Error('Dosya sunucu sınırını aşıyor.');
 return {id,parts:chunk.match(new RegExp('.{1,'+RELAY_CHUNK+'}','g'))}
}
// Only authenticated-content/format failures are permanent. Network, database,
 // key derivation and unexpected runtime failures must be retried.
class RelayInvalidPacket extends Error {}
async function relayDecrypt(s,actor,id,chunk){
 const k=await relayPacketKey(s,actor,s.actor,id);
 let bytes;
 try{bytes=unb64(chunk)}catch(e){if(e.message==='Geçersiz veri'||e.name==='InvalidCharacterError')throw new RelayInvalidPacket('Geçersiz şifreli paket.');throw e}
 let plain;
 try{plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(12),additionalData:relayAAD(s,actor,s.actor,id)},k,bytes)}
 catch(e){if(e.name==='OperationError')throw new RelayInvalidPacket('Paket şifresi doğrulanamadı.');throw e}
 let raw;
 try{raw=DEC.decode(plain)}catch(e){if(e.name==='TypeError')throw new RelayInvalidPacket('Paket metni geçersiz.');throw e}
 if(await relayPacketId(s,actor,s.actor,raw)!==id)throw new RelayInvalidPacket('Paket kimliği doğrulanamadı.');
 try{return JSON.parse(raw)}catch(e){if(e.name==='SyntaxError')throw new RelayInvalidPacket('Paket biçimi geçersiz.');throw e}
}
function relayAccount(s){
 const cfg=s.config.relay8||(s.config.relay8={enabled:false,accounts:{}});
 const a=cfg.accounts[s.owner]||(cfg.accounts[s.owner]={cursor:0,sent:{}});
 if(!Number.isSafeInteger(a.cursor)||a.cursor<0)a.cursor=0;
 if(!a.sent||typeof a.sent!=='object')a.sent={};
 return a
}
// Own outgoing messages, deletions, read receipts, last-edited panel records,
// and own profile. Self mailbox is written before other recipients for recovery.
function* relayOutgoing(owner,src,sent={}){
 const pending=(ns,type,tag)=>[owner,...ns.filter(n=>n!==owner)].filter(n=>sent[relaySlot(n)+'|'+type]!==tag);
 for(const [id,m] of Object.entries(src.deleted))if(m.from===owner){
  const type='d:'+id,tag='1',targets=pending(roomMembers(m.room),type,tag);
  if(targets.length&&validTombstone(m))for(const n of targets)yield [n,type,tag,{kind:'delete',id,m}]
 }
 for(const m of src.messages)if(m.from===owner){
  const type='m:'+m.id,tag='1',targets=pending(roomMembers(m.room),type,tag);
  // Complete immutable deliveries are skipped before validating large base64 media.
  if(targets.length&&validMessage(m))for(const n of targets)yield [n,type,tag,{kind:'message',m}]
 }
 for(const m of src.messages)if(m.from!==owner&&visibleTo(m,owner)){
  const state=src.receipts[m.id]?.[owner],type='r:'+m.id,tag=String(state);
  if(state===1||state===2)for(const n of pending([m.from],type,tag))yield [n,type,tag,{kind:'receipt',id:m.id,by:owner,state,from:m.from,room:m.room}]
 }
 for(const item of Object.values(src.familyItems))if(item.editor===owner){
  const type='p:'+item.id,tag=panelTag(item),targets=pending(names,type,tag);
  if(targets.length&&panelValid(item))for(const n of targets)yield [n,type,tag,{kind:'familyItem',item}]
 }
 const photo=src.photos[owner]||'',at=src.photoTimes[owner]||0,tag=at+':'+photo.length;
 if(at||photo)for(const n of pending(names,'photo',tag))yield [n,'photo',tag,{kind:'photo',name:owner,photo,at}]
}
function relayAccept(src,owner,actor,o,readRoom=readAllowed()&&owner===user?key(room):null){
 if(!member(actor)||!o||typeof o!=='object')throw new RelayInvalidPacket('Geçersiz sunucu paketi.');
 let received=null,changed=false,chatChanged=false;
 if(o.kind==='message'){
  const m=o.m;if(!validMessage(m)||m.from!==actor||!visibleTo(m,owner))throw new RelayInvalidPacket('Mesaj yetkisi doğrulanamadı.');
  if(!own(src.deleted,m.id)&&!src.messages.some(x=>x.id===m.id)){src.messages.push(m);changed=chatChanged=true;received=m}
  if(!own(src.deleted,m.id)&&m.from!==owner){
   const rec=src.receipts[m.id]||(src.receipts[m.id]=dict()),read=readRoom===m.room;
   if((rec[owner]||0)<(read?2:1)){rec[owner]=read?2:1;changed=true}
   if(read){const k=owner+'@'+m.room,seen=src.seen[k]||(src.seen[k]=[]);if(!seen.includes(m.id)){seen.push(m.id);changed=true}}
  }
 }else if(o.kind==='delete'){
  const m=o.m;if(!idValid(o.id)||!validTombstone(m)||m.from!==actor||!visibleTo(m,owner))throw new RelayInvalidPacket('Silme yetkisi doğrulanamadı.');
  const prev=src.messages.find(x=>x.id===o.id);
  if(prev&&(prev.from!==m.from||prev.room!==m.room))throw new RelayInvalidPacket('Silme kaydı uyuşmuyor.');
  if(!own(src.deleted,o.id)){src.deleted[o.id]={from:m.from,room:m.room};src.messages=src.messages.filter(x=>x.id!==o.id);delete src.receipts[o.id];changed=chatChanged=true}
 }else if(o.kind==='receipt'){
  if(!idValid(o.id)||o.by!==actor||![1,2].includes(o.state)||!member(o.from)||actor===o.from||!roomMembers(o.room).includes(actor)||!roomMembers(o.room).includes(o.from)||![actor,o.from].includes(owner))throw new RelayInvalidPacket('Teslim bilgisi yetkisiz.');
  const m=src.messages.find(x=>x.id===o.id);
  if(m&&m.from===o.from&&m.room===o.room&&!own(src.deleted,o.id)){
   const r=src.receipts[o.id]||(src.receipts[o.id]=dict());
   if((r[actor]||0)<o.state){r[actor]=o.state;changed=true;if(actor===owner&&o.state===2)chatChanged=true}
   if(actor===owner&&o.state===2){const k=owner+'@'+m.room,seen=src.seen[k]||(src.seen[k]=[]);if(!seen.includes(m.id)){seen.push(m.id);changed=true}}
  }
 }else if(o.kind==='familyItem'){
  const item=o.item;if(!panelValid(item)||item.editor!==actor)throw new RelayInvalidPacket('Aile kaydı doğrulanamadı.');
  if(newerPanel(item,src.familyItems[item.id])){src.familyItems[item.id]=cleanPanelItem(item);changed=true}
 }else if(o.kind==='photo'){
  if(o.name!==actor||!Number.isSafeInteger(o.at)||o.at<0||(o.photo!==''&&!mediaURL(o.photo,'image',MAX_IMAGE)))throw new RelayInvalidPacket('Profil kaydı geçersiz.');
  const last=src.photoTimes[actor]||0;
  if(o.at>last||(!last&&!src.photos[actor]&&o.photo)){if(o.photo)src.photos[actor]=o.photo;else delete src.photos[actor];if(o.at)src.photoTimes[actor]=o.at;changed=chatChanged=true}
 }else throw new RelayInvalidPacket('Bilinmeyen sunucu paketi.');
 return {received,changed,chatChanged}
}
const RELAY_QUARANTINE_LIMIT=100;
function relayQuarantine(a){
 const q=a.quarantine;
 return Array.isArray(q)?q.filter(x=>x&&Number.isSafeInteger(x.seq)&&x.seq>0&&relayHex(x.id)&&typeof x.reason==='string').slice(0,RELAY_QUARANTINE_LIMIT):[]
}
function relayQuarantineOverflow(a){
 const o=a.quarantineOverflow;
 return o&&Number.isSafeInteger(o.count)&&o.count>0&&Number.isSafeInteger(o.firstSeq)&&o.firstSeq>0&&Number.isSafeInteger(o.lastSeq)&&o.lastSeq>=o.firstSeq?{count:o.count,firstSeq:o.firstSeq,lastSeq:o.lastSeq}:{count:0,firstSeq:0,lastSeq:0}
}
function relayQuarantineReplay(a){
 const r=a.quarantineReplay;
 return r&&Number.isSafeInteger(r.from)&&r.from>=0&&Number.isSafeInteger(r.through)&&r.through>r.from&&Number.isSafeInteger(r.previousCount)&&r.previousCount>0?{from:r.from,through:r.through,previousCount:r.previousCount}:null
}
function relayQuarantineInfo(a){
 const detail=relayQuarantine(a),overflow=relayQuarantineOverflow(a),replay=relayQuarantineReplay(a);
 const seqs=detail.map(x=>x.seq);if(overflow.count)seqs.push(overflow.firstSeq,overflow.lastSeq);
 return {detail,overflow,replay,count:Math.min(Number.MAX_SAFE_INTEGER,detail.length+overflow.count),first:seqs.length?Math.min(...seqs):0,last:seqs.length?Math.max(...seqs):0}
}
function relayWithAccount(s,a,fields){
 const cfg=s.config.relay8;
 return {...s.config,relay8:{...cfg,accounts:{...cfg.accounts,[s.owner]:{...a,...fields}}}}
}
// A retry rebuilds the bounded details and exact forward-scan count, not just
// the retained sample. The durable replay marker survives restart and makes
// incomplete revalidation visible. No server packet is deleted.
function relayRetryQuarantine(s,a){
 const task=saving.catch(()=>{}).then(async()=>{
  if(!relayLive(s))return false;
  const info=relayQuarantineInfo(a);if(!info.count||info.replay)return false;
  const from=Math.min(a.cursor,info.first-1),through=Math.max(a.cursor,info.last);
  const fields={cursor:from,quarantine:[],quarantineOverflow:{count:0,firstSeq:0,lastSeq:0},quarantineReplay:{from,through,previousCount:info.count}};
  try{await persistCurrent(vaultKey,vaultSalt,false,{data,config:relayWithAccount(s,a,fields)});storageOK=true;storageError=''}
  catch(e){storageOK=false;storageError=e.message||'Şifreli kayıt hatası.';throw e}
  Object.assign(a,fields);s.badPart=null;return true
 });
 saving=task.catch(()=>{});return task
}
// A successful response containing an explicitly corrupt chunk or the exact
// immutable-part-not-found response must recur three times for this part.
// Unexpected response shapes and generic HTTP/network failures never qualify.
function relayPartFailure(s,tag,kind,message,retryError=null){
 const last=s.badPart;
 s.badPart={tag,kind,count:last?.tag===tag&&last.kind===kind?last.count+1:1};
 if(s.badPart.count>=3){s.badPart=null;throw new RelayInvalidPacket(message+' (üç doğrulama).')}
 throw retryError||Error(message+' · yeniden denenecek.')
}
function relayPartClear(s,tag){if(s.badPart?.tag===tag)s.badPart=null}
// Build and persist a separate snapshot in the existing serialized save queue.
// The cursor and quarantine are stored in the SAME encrypted record as messages.
// No cursor advances, notifications, or in-memory incoming changes on write failure.
function relayCommitDownload(s,a,entries,oldCursor){
 if(!entries.length)return Promise.resolve({changed:false,received:[]});
 const task=saving.catch(()=>{}).then(async()=>{
  if(!relayLive(s)||a.cursor!==oldCursor)return null;
  const snapshot=mergeData(freshData(),data),q=relayQuarantine(a),overflow=relayQuarantineOverflow(a),replay=relayQuarantineReplay(a),valid=[];
  let cursor=oldCursor,changed=false,chatChanged=false;
  for(const entry of entries){
   let reason=entry.reason;
   if(!reason){
    try{const readRoom=readAllowed()&&s.owner===user?key(room):null,r=relayAccept(snapshot,s.owner,entry.actor,entry.obj,readRoom);changed=changed||r.changed;chatChanged=chatChanged||r.chatChanged;valid.push({...entry,readRoom})}
    catch(e){if(!(e instanceof RelayInvalidPacket))throw e;reason=e.message}
   }
   if(reason){
    if(!q.some(x=>x.seq===entry.seq&&x.id===entry.id)){
     if(q.length<RELAY_QUARANTINE_LIMIT)q.push({seq:entry.seq,id:entry.id,reason:reason.slice(0,100)});
     else{
      // Forward cursor is strictly increasing: one count per new quarantine
      // record. Explicit retry starts a fresh count from the earliest record.
      overflow.count=Math.min(Number.MAX_SAFE_INTEGER,overflow.count+1);
      if(!overflow.firstSeq)overflow.firstSeq=entry.seq;
      overflow.lastSeq=entry.seq
     }
    }
   }else{
    const index=q.findIndex(x=>x.seq===entry.seq&&x.id===entry.id);if(index>=0)q.splice(index,1)
   }
   cursor=entry.seq
  }
  if(cursor===oldCursor)return {changed:false,received:[]};
  const fields={cursor,quarantine:q,quarantineOverflow:overflow,quarantineReplay:replay&&cursor<replay.through?replay:null},config=relayWithAccount(s,a,fields);
  try{await persistCurrent(vaultKey,vaultSalt,false,{data:snapshot,config});storageOK=true;storageError=''}
  catch(e){storageOK=false;storageError=e.message||'Şifreli kayıt hatası.';throw e}
  // Other UI actions can queue writes while encryption is underway; merge only
  // incoming events back into the CURRENT live state, never replace local edits.
  const received=[];
  for(const entry of valid){
   try{const r=relayAccept(data,s.owner,entry.actor,entry.obj,entry.readRoom);if(r.received)received.push(r.received);changed=changed||r.changed;chatChanged=chatChanged||r.chatChanged}
   catch(e){ // Unexpected concurrent conflict: retain old cursor for safe replay.
    throw Error('Eşitleme çakışması · yeniden denenecek.')
   }
  }
  Object.assign(a,fields);
  return {changed,received,chatChanged}
 });
 saving=task.catch(()=>{});return task
}
async function relayDownload(s,a){
 const oldCursor=a.cursor,result=await relayRequest(s,'/list',{after:oldCursor});
 if(!Array.isArray(result.packets)||result.packets.length>30)throw Error('Sunucu yanıtı geçersiz.');
 const entries=[];let last=oldCursor,temporary=null;
 // Validate sequence/order before trusting the list cursor. An invalid list is
 // not a proven corrupt packet and must not cause data to be skipped.
 for(const p of result.packets.slice(0,5)){
  const actor=relayName(p?.actor);
  if(!actor||!relayHex(p.id)||!Number.isSafeInteger(p.seq)||p.seq<=last||!Number.isInteger(p.parts)||p.parts<1||p.parts>RELAY_MAX_PARTS)throw Error('Geçersiz paket listesi.');
  last=p.seq
 }
 for(const p of result.packets.slice(0,5)){
  if(!relayLive(s))return false;
  const actor=relayName(p.actor),chunks=[];
  try{
   for(let i=0;i<p.parts;i++){
    const tag=p.seq+':'+p.id+':'+i;let part;
    try{part=await relayRequest(s,'/part',{seq:p.seq,part:i})}
    catch(e){
     if(e.status===404&&e.message==='packet-not-found')relayPartFailure(s,tag,'missing','Sunucu paket parçası bulunamadı',e);
     // Any other transport error resets a previous confirmation attempt.
     s.badPart=null;throw e
    }
    if(!part||typeof part!=='object'||!own(part,'chunk')){s.badPart=null;throw Error('Geçersiz sunucu paket yanıtı.')}
    const chunk=part.chunk;
    if(typeof chunk!=='string')relayPartFailure(s,tag,'type','Sunucu paket parçası veri türü geçersiz');
    if(!chunk.length)relayPartFailure(s,tag,'empty','Sunucu paket parçası boş');
    if(chunk.length>RELAY_CHUNK)relayPartFailure(s,tag,'size','Sunucu paket parçası boyutu geçersiz');
    if(!/^[A-Za-z0-9+/=]+$/.test(chunk))relayPartFailure(s,tag,'format','Sunucu paket parçası biçimi geçersiz');
    relayPartClear(s,tag);chunks.push(chunk)
   }
   const obj=await relayDecrypt(s,p.actor,p.id,chunks.join(''));
   entries.push({seq:p.seq,id:p.id,actor,obj})
  }catch(e){
   if(e instanceof RelayInvalidPacket)entries.push({seq:p.seq,id:p.id,reason:e.message});
   else{temporary=e;break}
  }
 }
 if(!relayLive(s))return false;
 const committed=await relayCommitDownload(s,a,entries,oldCursor);
 if(!relayLive(s)||!committed)return false;
 for(const m of committed.received){fxRememberMessage(m,null,true);notifyMessage(m)}
 if(committed.chatChanged&&view==='chat'&&!recording&&!document.querySelector('#compat-dialog'))chat({preserve:true});
 if(committed.changed){refreshFamilyPanel();updateReceipts()}
 if(temporary)throw temporary;
 return result.packets.length>entries.length
}
async function relayUpload(s,a){
 const acknowledged=new Map();let more=false,failure=null;
 try{
  for(const [recipient,type,tag,obj] of relayOutgoing(s.owner,data,a.sent)){
   if(!relayLive(s))return false;
   const marker=relaySlot(recipient)+'|'+type;
   if(a.sent[marker]===tag||acknowledged.get(marker)===tag)continue;
   const p=await relayEncrypt(s,relaySlot(recipient),obj);let result;
   for(let i=0;i<p.parts.length;i++)result=await relayRequest(s,'/push',{recipient:relaySlot(recipient),id:p.id,part:i,parts:p.parts.length,chunk:p.parts[i]});
   if(!result?.complete)throw Error('Sunucu paketi tamamlamadı.');
   if(!relayLive(s))return false;
   acknowledged.set(marker,tag);
   if(acknowledged.size>=8){more=true;break}
  }
 }catch(e){failure=e}
 // Persist only acknowledged immutable uploads, in one encrypted write per batch.
 // Partial success survives a network error; a failed write can be retried idempotently.
 if(!relayLive(s))return false;
 if(acknowledged.size){
  const before=new Map();for(const [marker,tag] of acknowledged){before.set(marker,a.sent[marker]);a.sent[marker]=tag}
  let saved=false,writeError=null;try{saved=await save()}catch(e){writeError=e}
  if(!saved){
   for(const [marker,tag] of acknowledged)if(a.sent[marker]===tag){const old=before.get(marker);if(old===undefined)delete a.sent[marker];else a.sent[marker]=old}
   if(failure?.status===429||failure?.status===507)throw failure;
   throw writeError||Error(storageError||'Gönderim kaydı saklanamadı.')
  }
 }
 if(failure)throw failure;
 return more
}
function relaySchedule(s,delay=RELAY_POLL){clearTimeout(relayTimer);if(relayLive(s))relayTimer=setTimeout(()=>relayTick(s),delay)}
async function relayTick(s=relaySession){
 if(!s||!relayLive(s)||s.busy)return;
 if(!s.config.relay8?.enabled)return;
 if(navigator.onLine===false){relayStatus(s,'Çevrimdışı · mesajlar cihazda bekliyor');relaySchedule(s,RELAY_POLL);return}
 clearTimeout(relayTimer);relayTimer=null;s.busy=true;refreshRelaySyncDetail(s);let delay=RELAY_POLL;
 try{
  const a=relayAccount(s);
  let more=false,outgoing=false,downloadError=null,uploadError=null;
  if(!(s.downloadAfter>Date.now())){
   try{more=await relayDownload(s,a);s.downloadAfter=0}catch(e){downloadError=e;if(e.status===429)s.downloadAfter=Date.now()+relayRetrySeconds(e.status,e.retryAfter)*1000}
  }
  if(!relayLive(s))return;
  // A stalled download must not prevent already-saved outgoing messages.
  if(!(s.uploadAfter>Date.now())){
   try{outgoing=await relayUpload(s,a);s.uploadAfter=0;s.uploadPause=''}catch(e){
    uploadError=e;
    if(e.status===429||e.status===507){s.uploadAfter=Date.now()+relayRetrySeconds(e.status,e.retryAfter)*1000;s.uploadPause=e.status===507?'depolama kotası':'istek sınırı'}
   }
  }
  if(!relayLive(s))return;
  if(downloadError||uploadError)throw downloadError||uploadError;
  const info=relayQuarantineInfo(a),paused=s.uploadAfter>Date.now()||s.downloadAfter>Date.now();
  if(!more&&!outgoing&&!paused)s.lastSyncAt=Date.now();
  relayStatus(s,'Sunucu bağlı · şifreli eşitleme'+(more||outgoing||paused?' sürüyor':' tamamlandı')+(info.count?' · '+info.count+' paket karantinada':'')+(info.replay?' · geçmiş doğrulanıyor':'')+(s.downloadAfter>Date.now()?' · indirme istek sınırı nedeniyle bekliyor':'')+(s.uploadAfter>Date.now()?' · gönderim '+s.uploadPause+' nedeniyle bekliyor':''));
  if(more||outgoing)delay=1000
 }catch(e){
  if(relayLive(s)){relayStatus(s,e.status===401?'Aile kaydı gerekli · Bağlantı bölümünü aç':e.message==='Failed to fetch'?'Sunucuya ulaşılamadı · yeniden denenecek':'Eşitleme bekliyor · '+e.message);delay=e.status===401?30000:RELAY_POLL}
 }finally{s.busy=false;if(relayLive(s)){refreshRelaySyncDetail(s);relaySchedule(s,document.visibilityState==='hidden'?Math.max(delay,30000):delay)}}
}
async function relayStart(){
 closePeers();const e=epoch,owner=user,config=vaultConfig;if(!owner||!config||!vaultKey)return;
 networkStatus='Sunucu bağlantısı hazırlanıyor…';refreshStatus();
 try{
  const s=await relayContext(config,owner);
  if(e!==epoch||user!==owner||!vaultKey||vaultConfig!==config){s.abort.abort();return}
  relaySession=s;
  if(config.relay8?.enabled){reconcileReceipts();if(!await save())throw Error('Kasa kaydedilemedi.');relayTick(s);startCallLoop(s)}
  else relayStatus(s,'Sunucu kapalı · Bağlantı bölümünden etkinleştir')
 }catch(err){if(epoch===e&&user===owner){networkStatus='Sunucu hazırlanamadı. Bağlantı bölümünden tekrar dene.';refreshStatus()}}
}
function relayPanel(){
 const box=el('section',undefined,'shared-invite-panel'),status=el('p','','panel-status');status.setAttribute('role','status');
 const enable=el('button','Sunucuyu etkinleştir'),pass=el('input'),register=el('button','Aileyi ilk kez kaydet','secondary');
 pass.type='password';pass.placeholder='İlk kurulum anahtarı (ENROLLMENT_KEY)';pass.autocomplete='off';pass.maxLength=256;enable.type=register.type='button';
 box.append(el('h3','Mesaj sunucusu'),el('p','Karşı cihaz kapalı olsa da şifreli mesajlar sunucuda bekler.'));
 if(vaultConfig?.relay8?.enabled){
  const detail=el('small',relaySyncDetail(relaySession),'panel-help');detail.id='relay-sync-detail';detail.setAttribute('role','status');
  const sync=tinyButton('Şimdi eşitle',async()=>{sync.disabled=true;status.textContent='Eşitleme kontrol ediliyor…';try{status.textContent=await relayManualSync()}catch{status.textContent='Eşitleme başlatılamadı.'}finally{sync.disabled=false}});
  box.append(el('small','Bu cihazda sunucu eşitlemesi etkin.'),detail,sync,status);
  const security=el('small','Sunucu güvenlik durumu kontrol ediliyor…','panel-help');box.append(security);
  joinFetch('/health').then(async info=>{
   if(info.securityProtocol===1&&info.ready===true&&info.security?.storageQuota===true&&info.security?.sensitiveRateLimit===true){
    security.textContent='8.9 sunucu kotaları ve giriş koruması etkin.'+(info.security.edgeRateLimit===true?' Trafik sınırlaması etkin.':' Genel trafik sınırlaması henüz yapılandırılmadı.');
    const s=relaySession;if(!s||!relayLive(s))return;
    try{
     const q=await relayRequest(s,'/quota',{});if(!relayLive(s))return;
     const valid=v=>Number.isSafeInteger(v?.bytes)&&v.bytes>=0&&Number.isSafeInteger(v?.byteLimit)&&v.byteLimit>0;
     const mib=n=>(n/(1024*1024)).toLocaleString('tr-TR',{maximumFractionDigits:2});
     if(valid(q.actor)&&valid(q.family))box.append(el('p','Şifreli sunucu verisi: hesabın '+mib(q.actor.bytes)+' / '+mib(q.actor.byteLimit)+' MiB · aile '+mib(q.family.bytes)+' / '+mib(q.family.byteLimit)+' MiB.','panel-help'))
    }catch{} // No quota estimate is shown without an authenticated response.
   }else security.textContent='8.9 sunucu güvenlik güncellemesi henüz etkin değil.';
  }).catch(()=>{security.textContent='Sunucu güvenlik durumu doğrulanamadı.'});
  const session=relaySession,account=session&&relayLive(session)?relayAccount(session):vaultConfig.relay8.accounts?.[user],info=account?relayQuarantineInfo(account):null;
  if(info&&(info.count||info.replay)){
   if(info.replay)box.append(el('p','Geçmiş paketlerin yeniden doğrulaması sürüyor; önceki tespit: '+info.replay.previousCount+'. Kesinti olursa kaldığı yerden devam eder.','panel-help'));
   if(info.count)box.append(el('p',info.count+' doğrulanamayan paket karantinada. '+info.detail.length+' ayrıntılı kayıt tutuluyor'+(info.overflow.count?', kalan '+info.overflow.count+' paket özet olarak sayıldı':'')+'. Sunucudaki kayıtlar silinmedi. Diğer geçerli mesajlar işlenebilir.','panel-help'));
   const retry=el('button',info.replay?'Geçmiş doğrulaması sürüyor':'Karantinadaki paketleri tekrar dene','secondary');retry.type='button';retry.disabled=!!info.replay;
   retry.onclick=async()=>{
    const s=relaySession;if(!s||!relayLive(s)||s.busy){status.textContent='Eşitleme devam ediyor. Biraz sonra tekrar dene.';return}
    const a=relayAccount(s),pending=relayQuarantineInfo(a);if(!pending.count||pending.replay)return;
    if(!confirm('Karantinadaki en eski kayıttan itibaren sunucu geçmişi tekrar doğrulansın mı? Mevcut mesajlar silinmez.'))return;
    s.busy=true;retry.disabled=true;
    try{if(await relayRetryQuarantine(s,a))status.textContent='Yeniden doğrulama başlatıldı; geçersiz kalan paketler tekrar sayılacak.'}
    catch(e){status.textContent=e.message}
    finally{s.busy=false;retry.disabled=!!relayQuarantineReplay(a);if(relayLive(s))relaySchedule(s,100)}
   };box.append(retry)
  }return box
 }
 box.append(el('small','Etkinleştirme, bu hesaba ait mevcut gönderileri ve son düzenlediğin aile kayıtlarını sunucuya aktarır.'),enable,pass,register,status);
 let busy=false;
 async function activate(first){
  if(busy||!user||!vaultKey||locking)return;
  const s=relaySession;if(!s||!relayLive(s)){status.textContent='Bağlantı hazırlanıyor; birkaç saniye sonra tekrar dene.';return}
  if(first&&pass.value.length<32){status.textContent='Kurulum anahtarını gir.';return}
  if(!confirm(first?'Bu cihazdaki mevcut ailenin kimliklerini sunucuya kaydet ve şifreli eşitlemeyi başlat?':'Bu cihazdaki mevcut aileyle şifreli eşitlemeyi başlat?'))return;
  busy=true;enable.disabled=register.disabled=true;status.textContent='Bağlantı doğrulanıyor…';
  try{
   if(first)await relayRequest(s,'/register',{family:s.family,roster:s.roster},pass.value);
   pass.value='';
   await relayRequest(s,'/list',{after:0});
   if(!relayLive(s))return;
   const cfg=s.config.relay8||(s.config.relay8={enabled:false,accounts:{}}),prev=cfg.enabled;cfg.enabled=true;
   if(!await save()){cfg.enabled=prev;throw Error('Cihaz ayarı kaydedilemedi.');}
   status.textContent='Başarılı! Sunucu etkin; mesajlar eşitleniyor.';relayTick(s);startCallLoop(s)
  }catch(e){pass.value='';status.textContent=e.status===401?'Aile henüz kayıtlı değil veya bu cihaz farklı aileye bağlı.':e.status===403?'Kurulum anahtarı yanlış veya eksik.':e.status===409?'Sunucu başka bir aileye kayıtlı. Mevcut kayıt korunuyor.':e.message}
  finally{busy=false;enable.disabled=register.disabled=false}
 }
 enable.onclick=()=>activate(false);register.onclick=()=>activate(true);
 return box
}

function startPeer(){return relayStart()}

// Password-only new-device access for Ailem 8.3.
// The family passphrase is never included in network requests. Independent
// HKDF outputs produce an AES-GCM wrapping key and a download authorization token.
const JOIN_SALT_INFO=ENC.encode('Ailem-8.1 bootstrap v1');
async function joinMaterial(password,salt){
 if(!strongPassword(password)||salt.length!==16)throw Error('Aile şifresi geçersiz.');
 const pw=await crypto.subtle.importKey('raw',ENC.encode(password),'PBKDF2',false,['deriveBits']);
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:KDF_ROUNDS},pw,256);
 const base=await crypto.subtle.importKey('raw',bits,'HKDF',false,['deriveBits','deriveKey']);
 new Uint8Array(bits).fill(0);
 const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:JOIN_SALT_INFO,info:ENC.encode('family bundle encryption')},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const proof=hex(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt:JOIN_SALT_INFO,info:ENC.encode('download authorization')},base,256));
 const proofHash=hex(await crypto.subtle.digest('SHA-256',ENC.encode(proof)));
 return {key,proof,proofHash}
}
const joinAAD=(family,salt)=>JSON.stringify(['ailem-81-bootstrap',family,salt]);
async function joinFetch(path,body){
 const control=new AbortController(),timeout=setTimeout(()=>control.abort(),25000);
 try{
  const options={method:body?'POST':'GET',signal:control.signal,cache:'no-store',credentials:'omit',redirect:'error'};
  if(body){options.headers={'content-type':'application/json'};options.body=JSON.stringify(body)}
  const r=await fetch(RELAY_URL+path,options);
  const result=await r.json();
  if(!r.ok){if(r.status===429||r.status===507)throw relayHttpError(r.status,result);const e=Error(r.status===403?'Ortak aile şifresi yanlış.':r.status===404?'Sunucu henüz 8.1’e güncellenmedi.':'Sunucu bağlantısı kurulamadı.');e.status=r.status;throw e}
  return result
 }finally{clearTimeout(timeout)}
}
async function joinBundleFor(config,owner,password){
 const keys=allKeys(config);if(!keys)throw Error('Tüm aile hesaplarının kayıtlı olduğu cihaz gerekli.');
 const s=await relayContext(config,owner);
 try{
  const salt=b64(random(16)),mat=await joinMaterial(password,unb64(salt));
  const packet=await seal(mat.key,{v:81,secret:config.secret,roster:config.roster,keys},joinAAD(s.family,salt));
  return {family:s.family,salt,proofHash:mat.proofHash,...packet}
 }finally{s.abort.abort()}
}
async function joinDownloadConfig(password,info=null){
 info=info||await joinFetch('/join-info');
 if(info.ready!==true)throw Error('Yeni cihaz girişi henüz etkin değil. Ailenin mevcut 8.1 cihazında Bağlantı bölümünden bir kez etkinleştir.');
 if(!relayHex(info.family)||typeof info.salt!=='string'||info.kdf!==KDF_ROUNDS)throw Error('Aile kaydı geçersiz.');
 const material=await joinMaterial(password,unb64(info.salt));
 const packet=await joinFetch('/join',{family:info.family,proof:material.proof});
 if(packet.family!==info.family||packet.salt!==info.salt||typeof packet.ct!=='string'||packet.ct.length>40000)throw Error('Aile paketi geçersiz.');
 const payload=await unseal(material.key,packet,joinAAD(info.family,info.salt));
 if(payload?.v!==81||!/^[a-f0-9]{32}$/.test(payload.secret)||!payload.roster||!payload.keys)throw Error('Aile kimliği geçersiz.');
 const roster=dict(),identities=dict();
 for(const n of names){
  const j=payload.roster[n],k=payload.keys[n];
  if(!j||j.d||j.kty!=='EC'||j.crv!=='P-256'||!k?.d)throw Error('Aile kimliği geçersiz.');
  const pub=await crypto.subtle.importKey('jwk',j,{name:'ECDSA',namedCurve:'P-256'},false,['verify']),priv=await crypto.subtle.importKey('jwk',k,{name:'ECDSA',namedCurve:'P-256'},false,['sign']),challenge=random(32);
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},pub,await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},priv,challenge),challenge))throw Error('Aile kimliği doğrulanamadı.');
  roster[n]=j;identities[n]=k
 }
 const config={secret:payload.secret,roster,identities,relay8:{enabled:true,accounts:{}}};
 const ctx=await relayContext(config,names[0]);
 try{if(ctx.family!==info.family)throw Error('Aile kaydı uyuşmuyor.');await relayRequest(ctx,'/list',{after:0})}finally{ctx.abort.abort()}
 return config
}
async function joinNewDevice(password){
 const config=await joinDownloadConfig(password);
 data=freshData();vaultConfig=config;vaultRev=0;
 try{
  const mat=await makeVaultMaterial(password);await commitMaterial(mat,0);
  readyUnlocked();return mat.code
 }catch(e){resetUnlockedState();throw e}
}
let joinRecoveryCode='';
function joinRecoveryPanel(){
 const code=joinRecoveryCode;joinRecoveryCode='';if(!code)return null;
 const details=el('details'),copy=tinyButton('Kurtarma kodunu kopyala',async()=>{try{await navigator.clipboard.writeText(code);copy.textContent='Kopyalandı'}catch{value.hidden=false;value.select()}}),value=el('input');value.readOnly=true;value.type='text';value.value=code;value.hidden=true;
 details.append(el('summary','İsteğe bağlı: cihaz kurtarma kodu'),el('p','Kodunu güvenli bir yerde saklayabilirsin. Atlarsan daha sonra Profil > Şifre değiştir bölümünden yeni kod oluşturabilirsin.'),copy,value);return details
}
function joinSetupPanel(){
 const box=el('section',undefined,'shared-invite-panel'),status=el('p','','panel-status'),pass=el('input'),btn=el('button','Yeni cihazlarda şifreyle girişi aç');
 status.setAttribute('role','status');pass.type='password';pass.placeholder='Mevcut ortak aile şifresi';pass.autocomplete='current-password';pass.maxLength=128;btn.type='button';
 box.append(el('h3','Davet olmadan giriş'),el('p','Bir kez etkinleştir. Bundan sonra yeni cihazda Ailem adresini açan aile üyesi ortak şifreyi yazıp hesabını seçer.'),el('small','Ortak şifre tüm hesapları açar. Cihaz şifresini yerelde değiştirmek sunucudaki ortak giriş şifresini değiştirmez.'),pass,btn,status);
 if(!allKeys(vaultConfig)){pass.disabled=btn.disabled=true;status.textContent='Etkinleştirme için tüm aile hesaplarının kayıtlı olduğu ilk cihazı kullan.'}
 const owner=user,config=vaultConfig;let busy=false;
 const active=()=>user===owner&&vaultConfig===config&&vaultKey&&!locking;
 joinFetch('/join-info').then(info=>{if(active()&&info.ready===true)status.textContent='Şifreyle giriş sunucuda etkin.'}).catch(e=>{if(active())status.textContent=e.message});
 btn.onclick=async()=>{
  if(busy||!active())return;const s=relaySession,password=pass.value;
  if(!s||!relayLive(s)){status.textContent='Sunucu oturumu hazır değil; yeniden dene.';return}
  if(!strongPassword(password)){status.textContent='Ortak aile şifreni yaz.';return}
  if(!confirm('Bu şifreyi bilen aile üyeleri yeni cihazda beş hesabı da açabilir. Şifreli giriş paketi sunucuya kaydedilsin mi?'))return;
  busy=true;btn.disabled=true;status.textContent='Giriş paketi hazırlanıyor…';
  try{
   const rec=await getRecord(VAULT_ID),verified=await readVault(rec,password);if(verified.master)verified.master.fill(0);
   if(!active())return;
   const info=await joinFetch('/join-info');
   if(info.ready){
    const check=await joinDownloadConfig(password,info);
    if(check.secret!==config.secret||!sameRoster(check.roster,config.roster))throw Error('Sunucu başka bir aileye bağlı.');
   }else{
    const packet=await joinBundleFor(config,owner,password);
    if(!active())return;
    await relayRequest(s,'/join-setup',{salt:packet.salt,proofHash:packet.proofHash,iv:packet.iv,ct:packet.ct});
    const check=await joinDownloadConfig(password);
    if(check.secret!==config.secret||!sameRoster(check.roster,config.roster))throw Error('Giriş paketi doğrulanamadı.')
   }
   if(!active())return;pass.value='';status.textContent='Hazır! Artık başka cihazda yalnızca aile şifresiyle giriş yapılabilir.'
  }catch(e){if(active())status.textContent=e.message||'Giriş etkinleştirilemedi.'}
  finally{pass.value='';btn.disabled=false;busy=false}
 };
 return box
}


