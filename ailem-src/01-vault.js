
const names=['Alican','Ceyda','Yusuf Alp','Ömer','Aslıhan'], app=document.querySelector('#app');
const MAX_VIDEO=8*1024*1024,MAX_IMAGE=1536*1024,MAX_AUDIO=4*1024*1024,MAX_PACKET=13500000;
let user='',room='group',data,storageOK=true,db=null,storageMode='localStorage',saving=Promise.resolve(),storageError='';
let view='login',recording=null;
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);
const dict=()=>Object.create(null);
const timestamp=()=>Date.now();
function freshData(){return {messages:[],seen:dict(),photos:dict(),photoTimes:dict(),nicknames:dict(),nicknameTimes:dict(),deleted:dict(),receipts:dict(),familyItems:dict()}}
// Shared family-panel records. Versions and tombstones make reconnect/merge idempotent.
const PANEL_KINDS=['calendar','shopping','tasks','announcements','notes','album','birthday','homework','book','game','poll','vote','connect4'];
function dateKey(d=new Date()){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function validDateKey(s){if(s==='')return true;if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const [y,m,d]=s.split('-').map(Number);const date=new Date(y,m-1,d);return date.getFullYear()===y&&date.getMonth()===m-1&&date.getDate()===d}
function panelValid(x){
 if(!x||!idValid(x.id)||!PANEL_KINDS.includes(x.kind)||!member(x.author)||!member(x.editor)||!Number.isSafeInteger(x.version)||x.version<1||x.version>1e9||!Number.isSafeInteger(x.updated)||x.updated<1||typeof x.nonce!=='string'||!/^[a-z0-9]{8,40}$/.test(x.nonce)||typeof x.deleted!=='boolean')return false;
 if(typeof x.title!=='string'||x.title.length>160||typeof x.text!=='string'||x.text.length>5000||typeof x.done!=='boolean'||!validDateKey(x.date)||typeof x.time!=='string'||(x.time!==''&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(x.time))||!(x.assigned===''||member(x.assigned)))return false;
 if(x.deleted)return !x.media;
 if(!x.title.trim())return false;
 if(x.kind==='calendar'&&!x.date)return false;
 if(x.kind==='birthday'&&(!/^2000-\d{2}-\d{2}$/.test(x.date)||x.assigned||x.done))return false;
 if(x.kind==='game'&&!validGame(x))return false;
 if(['poll','vote'].includes(x.kind)&&!validPollItem(x))return false;
 if(x.kind==='connect4'&&!validFour(x))return false;
 if(x.kind==='album')return !!x.media&&['image','video'].includes(x.media.kind)&&typeof x.media.name==='string'&&x.media.name.length<=200&&mediaURL(x.media.url,x.media.kind,x.media.kind==='video'?MAX_VIDEO:MAX_IMAGE);
 return !x.media;
}
function cleanPanelItem(x){
 return {id:x.id,kind:x.kind,author:x.author,editor:x.editor,version:x.version,updated:x.updated,nonce:x.nonce,deleted:x.deleted,title:x.title,text:x.text,date:x.date,time:x.time,assigned:x.assigned,done:x.done,media:x.media?{kind:x.media.kind,name:x.media.name,url:x.media.url}:null};
}
function panelTag(x){return x.version+'|'+(x.deleted?1:0)+'|'+x.updated+'|'+x.nonce}
function newerPanel(a,b){
 if(!b)return true;
 if(a.kind!==b.kind||a.author!==b.author)return false;
 if(a.version!==b.version)return a.version>b.version;
 if(a.deleted!==b.deleted)return a.deleted;
 if(a.updated!==b.updated)return a.updated>b.updated;
 return a.nonce>b.nonce;
}
function sharedItems(kind){
 return Object.values(data.familyItems||{}).filter(x=>!x.deleted&&(!kind||x.kind===kind)).sort((a,b)=>b.updated-a.updated||b.id.localeCompare(a.id));
}
function makePanelItem(kind,fields={},old=null){
 const now=Date.now();
 const base=old||{id:messageID(),kind,author:user,version:0,title:'',text:'',date:'',time:'',assigned:'',done:false,media:null,deleted:false};
 return cleanPanelItem({...base,...fields,id:base.id,kind:base.kind,author:base.author,editor:user,version:base.version+1,updated:now,nonce:Math.random().toString(36).slice(2).padEnd(10,'0')+Math.random().toString(36).slice(2,10)});
}
async function commitPanel(item){
 if(!panelValid(item)||item.editor!==user)return false;
 const old=data.familyItems[item.id];
 if(!newerPanel(item,old))return false;
 data.familyItems[item.id]=item;
 if(!await save()){
  if(data.familyItems[item.id]&&panelTag(data.familyItems[item.id])===panelTag(item)){if(old)data.familyItems[item.id]=old;else delete data.familyItems[item.id]}
  refreshStatus();return false;
 }
 syncAll();refreshFamilyPanel();return true;
}
function deletePanelItem(item){
 return makePanelItem(item.kind,{deleted:true,media:null,title:'',text:'',date:'',time:'',assigned:'',done:false},item);
}

function idValid(id){return typeof id==='string'&&id.length<=120&&/^(initial|[0-9][0-9a-z.\-_:]*)$/i.test(id)}
function member(n){return typeof n==='string'&&names.includes(n)}
function roomMembers(k){
 if(k==='group')return names;
 if(typeof k!=='string')return [];
 const parts=k.split('|');
 return parts.length===2&&parts[0]!==parts[1]&&parts.every(member)&&parts.slice().sort().join('|')===k?parts:[];
}
function visibleTo(m,n){if(!m||!member(m.from))return false;const members=roomMembers(m.room);return members.includes(m.from)&&members.includes(n)}
function mediaURL(value,type,max){
 if(typeof value!=='string'||value.length>Math.ceil(max/3)*4+256)return false;
 const split=value.indexOf(',');
 if(split<0||split>160)return false;
 const head=value.slice(0,split).toLowerCase(),payload=value.slice(split+1);
 const types=type==='image'?/^data:image\/(jpeg|png|webp|gif);base64$/:type==='video'?/^data:video\/(mp4|webm|quicktime|ogg|x-m4v)(?:;[a-z0-9 =.",_-]+)*;base64$/:/^data:audio\/[a-z0-9.+-]+(?:;[a-z0-9 =.",_-]+)*;base64$/;
 return types.test(head)&&payload.length>0&&payload.length<=Math.ceil(max/3)*4&&/^[A-Za-z0-9+/]*={0,2}$/.test(payload);
}
function validMessage(m){
 if(!m||!idValid(m.id)||!member(m.from)||!visibleTo(m,m.from)||typeof m.body!=='string'||m.body.length>120000||typeof m.time!=='string'||m.time.length>100)return false;
 if(m.reactionTo!==undefined&&(!idValid(m.reactionTo)||m.reactionTo===m.id||m.body!=='❤️'||m.audio||m.media))return false;
 if(m.audio&&!mediaURL(m.audio,'audio',MAX_AUDIO))return false;
 if(m.media){if(!['image','video'].includes(m.media.kind)||typeof m.media.name!=='string'||m.media.name.length>200||!mediaURL(m.media.url,m.media.kind,m.media.kind==='video'?MAX_VIDEO:MAX_IMAGE))return false}
 return true;
}
function validTombstone(m){return !!m&&member(m.from)&&visibleTo(m,m.from)}
function safeIdMap(obj){let x=dict();if(obj&&typeof obj==='object')for(const [k,v] of Object.entries(obj))if(idValid(k))x[k]=v;return x}
function normalizeData(input){
 const out=freshData();
 if(!input||typeof input!=='object')return out;
 if(Array.isArray(input.messages))out.messages=input.messages.filter(validMessage);
 for(const [id,m] of Object.entries(safeIdMap(input.deleted)))if(validTombstone(m))out.deleted[id]={from:m.from,room:m.room};
 for(const [k,ids] of Object.entries(input.seen||{}))if(typeof k==='string'&&k.length<100&&Array.isArray(ids))out.seen[k]=[...new Set(ids.filter(idValid))];
 for(const n of names){
  if(mediaURL(input.photos?.[n],'image',MAX_IMAGE))out.photos[n]=input.photos[n];
  if(Number.isFinite(input.photoTimes?.[n])&&input.photoTimes[n]>0)out.photoTimes[n]=input.photoTimes[n];
  if(Number.isFinite(input.nicknameTimes?.[n])&&input.nicknameTimes[n]>0)out.nicknameTimes[n]=input.nicknameTimes[n];
  if(input.nicknames?.[n]&&typeof input.nicknames[n]==='object'){
   const x=dict();for(const p of names)if(typeof input.nicknames[n][p]==='string')x[p]=input.nicknames[n][p].slice(0,40);out.nicknames[n]=x;
  }
 }
 for(const [id,recs] of Object.entries(safeIdMap(input.receipts))){
  if(!recs||typeof recs!=='object')continue;
  const r=dict();for(const n of names)if(recs[n]===1||recs[n]===2)r[n]=recs[n];if(Object.keys(r).length)out.receipts[id]=r;
 }
 for(const [id,item] of Object.entries(safeIdMap(input.familyItems)))if(id===item?.id&&panelValid(item))out.familyItems[id]=cleanPanelItem(item);
 return mergeData(freshData(),out);
}
function mergeData(a,b){
 const out=freshData(),messages=new Map();
 for(const src of [a,b]){
  for(const [id,item] of Object.entries(src.familyItems||{}))if(newerPanel(item,out.familyItems[id]))out.familyItems[id]=item;
  for(const [id,m] of Object.entries(src.deleted||{}))if(!own(out.deleted,id))out.deleted[id]=m;
  for(const m of src.messages||[])if(!messages.has(m.id))messages.set(m.id,m);
  for(const [k,read] of Object.entries(src.seen||{})){if(!Array.isArray(read))continue;out.seen[k]=[...new Set([...(out.seen[k]||[]),...read])]}
  for(const [id,rec] of Object.entries(src.receipts||{})){const r=out.receipts[id]||(out.receipts[id]=dict());for(const n of names)if(rec[n]===1||rec[n]===2)r[n]=Math.max(r[n]||0,rec[n])}
  for(const n of names){
   const t=src.photoTimes?.[n]||0,prev=out.photoTimes[n]||0;
   if(t>prev||(!prev&&!own(out.photos,n)&&own(src.photos,n))){if(own(src.photos,n))out.photos[n]=src.photos[n];else delete out.photos[n];if(t)out.photoTimes[n]=t}
   const nt=src.nicknameTimes?.[n]||0,np=out.nicknameTimes[n]||0;
   if(nt>np||(!np&&!own(out.nicknames,n)&&own(src.nicknames,n))){if(src.nicknames[n])out.nicknames[n]=src.nicknames[n];else delete out.nicknames[n];if(nt)out.nicknameTimes[n]=nt}
  }
 }
 out.messages=[...messages.values()].filter(m=>!own(out.deleted,m.id)).sort((x,y)=>(x.id==='initial'?-1:y.id==='initial'?1:(Number.parseInt(x.id,10)||0)-(Number.parseInt(y.id,10)||0))||x.id.localeCompare(y.id));
 for(const id of Object.keys(out.receipts))if(own(out.deleted,id))delete out.receipts[id];
 return out;
}
function openDatabase(){
 return new Promise((resolve,reject)=>{
  if(!window.indexedDB){reject(Error('IndexedDB desteklenmiyor'));return}
  const req=indexedDB.open('ailem-db',1);
  let done=false;const timeout=setTimeout(()=>{done=true;reject(Error('Depolama açılmadı'))},3500);
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('state'))req.result.createObjectStore('state')};
  req.onsuccess=()=>{if(done){req.result.close();return}done=true;clearTimeout(timeout);resolve(req.result)};
  req.onerror=()=>{if(done)return;done=true;clearTimeout(timeout);reject(req.error||Error('Depolama hatası'))};
 });
}
// Security 6.1: vault password never leaves this browser, and is not embedded in the site.
const VAULT_ID='ailem-secure-v61', KDF_ROUNDS=600000, LOCK_TIME=10*60*1000;
const ENC=new TextEncoder(), DEC=new TextDecoder('utf-8',{fatal:true});
let vaultKey=null,vaultSalt='',vaultRev=0,vaultConfig=null,locking=false,lastActivity=Date.now(),unlockFails=0,unlockAfter=0;
const random=n=>crypto.getRandomValues(new Uint8Array(n));
function b64(a){const v=new Uint8Array(a);if(typeof v.toBase64==='function')return v.toBase64();let s='';for(let i=0;i<v.length;i+=8192)s+=String.fromCharCode(...v.subarray(i,i+8192));return btoa(s)}
function unb64(s){if(typeof s!=='string'||!(/^[A-Za-z0-9+/]*={0,2}$/).test(s))throw Error('Geçersiz veri');const raw=atob(s),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return bytes}
function url64(a){return b64(a).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function fromURL64(s){if(!/^[A-Za-z0-9_-]+$/.test(s))throw Error('Davet geçersiz.');return unb64(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4))}
function strongPassword(s){return typeof s==='string'&&s.length>=12&&s.length<=128&&!names.some(n=>n.toLocaleLowerCase('tr-TR')===s.toLocaleLowerCase('tr-TR'))&&!/^(.)\1+$/.test(s)}
async function deriveVault(password,salt){const base=await crypto.subtle.importKey('raw',ENC.encode(password),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:KDF_ROUNDS,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
const VAULT_CT_LIMIT=230*1024*1024;
function checkVaultSize(bytes,limit=VAULT_CT_LIMIT){
 // AES-GCM appends a 16-byte tag; base64 includes padding.
 if(!Number.isSafeInteger(bytes)||bytes<0||4*Math.ceil((bytes+16)/3)>limit)throw Error('Şifreli kasa boyut sınırına ulaştı. Önce yedek al; büyük medya kayıtlarını azalt. Önceki kayıt korunuyor.');
}
function checkVaultCiphertext(record){
 if(!record||typeof record.ct!=='string'||record.ct.length>VAULT_CT_LIMIT)throw Error('Şifreli kasa boyut sınırı aşıldı. Önceki kayıt korunuyor.');
}
async function seal(key,obj,aad){
 const plain=ENC.encode(JSON.stringify(obj));checkVaultSize(plain.length);
 const iv=random(12),ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:ENC.encode(aad)},key,plain);
 const sealed={iv:b64(iv),ct:b64(ct)};checkVaultCiphertext(sealed);return sealed
}
async function unseal(key,obj,aad){if(!obj||typeof obj.ct!=='string'||obj.ct.length>VAULT_CT_LIMIT)throw Error('Şifreli veri geçersiz.');const iv=unb64(obj.iv);if(iv.length!==12)throw Error('Şifreli veri geçersiz.');return JSON.parse(DEC.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:ENC.encode(aad)},key,unb64(obj.ct))))}
function getRecord(id){return new Promise((resolve,reject)=>{const t=db.transaction('state','readonly'),r=t.objectStore('state').get(id);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);t.onabort=()=>reject(t.error)})}
function writeRecord(record,expected,cleanup=false){checkVaultCiphertext(record);return new Promise((resolve,reject)=>{const t=db.transaction('state','readwrite'),store=t.objectStore('state'),r=store.get(VAULT_ID);let problem;
r.onsuccess=()=>{try{if((r.result?.rev||0)!==expected)throw Error('Başka sekmede değişiklik var. Bu sekmeyi kapatıp yeniden aç.');store.put(record,VAULT_ID);if(cleanup)store.delete('ailem')}catch(e){problem=e;try{t.abort()}catch(_){}}};r.onerror=()=>{problem=r.error};t.oncomplete=resolve;t.onabort=t.onerror=()=>reject(problem||t.error||Error('Kasa kaydedilemedi.'))})}
function configOK(c){return !!c&&typeof c==='object'&&typeof c.secret==='string'&&/^[a-f0-9]{32}$/.test(c.secret)&&c.roster&&c.identities&&names.every(n=>c.roster[n]?.kty==='EC'&&c.roster[n]?.crv==='P-256')&&Object.keys(c.identities).some(member)}
// v2 envelope: a random data key is wrapped independently by password and recovery code.
let vaultMaster=null,vaultMeta=null;
const RECOVERY_PREFIX='AILEM-';
async function masterKey(raw){if(raw.length!==32)throw Error('Kasa anahtarı geçersiz.');return crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt'])}
function recoveryBytes(code){const s=code.trim().replace(/\s/g,'');if(!/^AILEM-[A-Za-z0-9_-]{43}$/.test(s))throw Error('Kurtarma kodu geçersiz.');return fromURL64(s.slice(RECOVERY_PREFIX.length))}
function metaOf(r){
 if(r.v!==2||!Number.isSafeInteger(r.rev)||r.rev<1||typeof r.id!=='string'||!(/^[a-f0-9]{32}$/).test(r.id)||unb64(r.salt).length!==16||!r.passwordWrap||!r.recoveryWrap)throw Error('Kasa biçimi geçersiz.');
 return {id:r.id,salt:r.salt,passwordWrap:r.passwordWrap,recoveryWrap:r.recoveryWrap}
}
const payloadAAD=(m,rev)=>'ailem-vault-62:payload:'+m.id+':'+rev;
const passwordAAD=m=>'ailem-vault-62:password:'+m.id+':'+m.salt;
const recoveryAAD=m=>'ailem-vault-62:recovery:'+m.id;
async function wrapPassword(raw,password,id){const salt=b64(random(16)),m={id,salt};return {salt,passwordWrap:await seal(await deriveVault(password,unb64(salt)),{master:b64(raw)},passwordAAD(m))}}
async function makeVaultMaterial(password){
 const master=random(32),id=hex(random(16)),code=RECOVERY_PREFIX+url64(random(32));
 const meta={id,...await wrapPassword(master,password,id)};
 meta.recoveryWrap=await seal(await masterKey(recoveryBytes(code)),{master:b64(master)},recoveryAAD(meta));
 return {master,key:await masterKey(master),meta,code}
}
async function decodeV2(record,wrapperKey,mode){const meta=metaOf(record),wrapped=await unseal(wrapperKey,mode==='recovery'?meta.recoveryWrap:meta.passwordWrap,mode==='recovery'?recoveryAAD(meta):passwordAAD(meta)),master=unb64(wrapped.master),key=await masterKey(master);try{const payload=await unseal(key,record,payloadAAD(meta,record.rev));if(!configOK(payload.config)||!payload.data)throw Error('Kasa içeriği geçersiz.');return {key,master,meta,config:payload.config,data:normalizeData(payload.data)}}catch(e){master.fill(0);throw e}}
function wipeMaster(){if(vaultMaster)vaultMaster.fill(0);vaultMaster=null;vaultMeta=null}
function acceptMaterial(mat){if(vaultMaster&&vaultMaster!==mat.master)vaultMaster.fill(0);vaultMaster=mat.master;vaultMeta=mat.meta;vaultKey=mat.key;vaultSalt=mat.meta.salt}
async function commitMaterial(mat,expected,cleanup=false){
 const rev=expected+1,record={v:2,rev,...mat.meta,...await seal(mat.key,{data,config:vaultConfig},payloadAAD(mat.meta,rev))};
 await writeRecord(record,expected,cleanup);acceptMaterial(mat);vaultRev=rev
}
async function persistCurrent(key=vaultKey,salt=vaultSalt,cleanup=false,payload={data,config:vaultConfig}){
 if(!key||!vaultConfig)throw Error('Kasa kilitli.');const rev=vaultRev+1;
 const record=vaultMeta?{v:2,rev,...vaultMeta,...await seal(key,payload,payloadAAD(vaultMeta,rev))}:{v:1,rev,salt,...await seal(key,payload,'ailem-vault-61:'+rev+':'+salt)};
 await writeRecord(record,vaultRev,cleanup);vaultRev=rev
}
function save(){const task=saving.catch(()=>{}).then(async()=>{if(!vaultKey||!vaultConfig)return false;try{await persistCurrent();storageOK=true;storageError='';return true}catch(e){storageOK=false;storageError=e.message||'Şifreli kayıt hatası.';return false}});saving=task;return task}
async function readVault(record,password){
 if(record?.v===2){const m=metaOf(record);return decodeV2(record,await deriveVault(password,unb64(m.salt)),'password')}
 if(!record||record.v!==1||!Number.isSafeInteger(record.rev)||record.rev<1)throw Error('Kasa biçimi geçersiz.');
 const salt=unb64(record.salt);if(salt.length!==16)throw Error('Kasa biçimi geçersiz.');const k=await deriveVault(password,salt),payload=await unseal(k,record,'ailem-vault-61:'+record.rev+':'+record.salt);
 if(!configOK(payload.config)||!payload.data)throw Error('Kasa içeriği geçersiz.');return {key:k,config:payload.config,data:normalizeData(payload.data)}
}
function adoptUnlocked(r,rec){wipeMaster();vaultKey=r.key;vaultSalt=rec.salt;vaultConfig=r.config;data=r.data;vaultRev=rec.rev;if(r.meta){vaultMeta=r.meta;vaultMaster=r.master}}
async function recoverWithCode(rec,code,newPassword){
 if(!strongPassword(newPassword))throw Error('En az 12 karakterli güçlü şifre belirle.');
 const r=await decodeV2(rec,await masterKey(recoveryBytes(code)),'recovery');adoptUnlocked(r,rec);
 try{const mat=await makeVaultMaterial(newPassword);await commitMaterial(mat,rec.rev);return mat.code}catch(e){vaultKey=null;vaultConfig=null;data=null;vaultSalt='';vaultRev=0;wipeMaster();throw e}
}

async function loadLegacy(){let d=freshData();const stored=await getRecord('ailem');if(stored)d=mergeData(d,normalizeData(stored));const raw=localStorage.getItem('ailem-v1');if(raw)d=mergeData(d,normalizeData(JSON.parse(raw)));return d}
function cleanupLegacy(){try{for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i);if(k==='ailem-v1'||k==='ailem-family-code'||/^ailem-(device|links|slot|device-password-v1:)-?/.test(k||''))localStorage.removeItem(k)}return true}catch(e){return false}}
async function newFamily(owner){const roster=dict(),admin=dict();for(const n of names){const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);roster[n]=await crypto.subtle.exportKey('jwk',pair.publicKey);admin[n]=await crypto.subtle.exportKey('jwk',pair.privateKey)}return {secret:hex(random(16)),roster,identities:{[owner]:admin[owner]},admin,owner}}
function sameRoster(a,b){return names.every(n=>a?.[n]?.x===b?.[n]?.x&&a?.[n]?.y===b?.[n]?.y)}
async function parseInvite(value){const match=/(?:^|#)aile61=([A-Za-z0-9_-]{80,16000})$/.exec(value.trim());if(!match)throw Error('Kişisel davet bağlantısı geçersiz.');const x=JSON.parse(DEC.decode(fromURL64(match[1])));if(x.v!==61||!member(x.member)||!/^[a-f0-9]{32}$/.test(x.secret)||!x.roster||!x.privateKey)throw Error('Davet geçersiz.');
const roster=dict();for(const n of names){const j=x.roster[n];if(j?.kty!=='EC'||j?.crv!=='P-256'||j.d||!j.x||!j.y)throw Error('Davet kimlikleri geçersiz.');await crypto.subtle.importKey('jwk',j,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);roster[n]=j}
const priv=await crypto.subtle.importKey('jwk',x.privateKey,{name:'ECDSA',namedCurve:'P-256'},false,['sign']),pub=await crypto.subtle.importKey('jwk',roster[x.member],{name:'ECDSA',namedCurve:'P-256'},false,['verify']),test=random(32);
if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},pub,await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},priv,test),test))throw Error('Davet kimliği doğrulanamadı.');return {...x,roster}}
const AILEM_INVITE_PAGE='https://ceydavatansever-sudo.github.io/Aile/Ailem_8_3.html';
function invitationFor(n){const key=vaultConfig?.admin?.[n]||vaultConfig?.identities?.[n];if(!key)return '';return AILEM_INVITE_PAGE+'#aile61='+url64(ENC.encode(JSON.stringify({v:61,member:n,secret:vaultConfig.secret,roster:vaultConfig.roster,privateKey:key})))}
// Encrypted, opt-in shared enrollment. No family password or private key is embedded in HTML.
const SHARED_AAD='ailem65-family-invitation';
function isSharedInvite(value){return /(?:^|#)aile65=/.test(String(value||''))}
function allKeys(config){const keys=dict();for(const n of names){const k=config?.admin?.[n]||config?.identities?.[n];if(!k)return null;keys[n]=k}return keys}
async function sharedInviteFor(password){
 const config=vaultConfig,keys=allKeys(config);if(!vaultKey||locking||!keys)throw Error('Tüm hesapların yetkisi olan bir cihaz gerekli.');
 // Require current device password so the invitation and local vault use the chosen common password.
 const rec=await getRecord(VAULT_ID),verified=await readVault(rec,password);if(verified.master)verified.master.fill(0);
 if(!vaultKey||vaultConfig!==config||locking)throw Error('Kasa kilitlendi.');
 const salt=random(16),key=await deriveVault(password,salt),payload={v:65,secret:config.secret,roster:config.roster,keys};
 const packet={v:65,salt:b64(salt),...await seal(key,payload,SHARED_AAD)};
 return AILEM_INVITE_PAGE+'#aile65='+url64(ENC.encode(JSON.stringify(packet)))
}
async function decodeSharedInvite(value,password){
 const match=/(?:^|#)aile65=([A-Za-z0-9_-]{80,50000})$/.exec(String(value||'').trim());if(!match)throw Error('Ortak aile bağlantısı geçersiz.');
 const p=JSON.parse(DEC.decode(fromURL64(match[1])));if(p.v!==65||unb64(p.salt).length!==16)throw Error('Ortak aile bağlantısı geçersiz.');
 const x=await unseal(await deriveVault(password,unb64(p.salt)),p,SHARED_AAD);
 if(x?.v!==65||!/^[a-f0-9]{32}$/.test(x.secret)||!x.roster||!x.keys)throw Error('Ortak aile bağlantısı doğrulanamadı.');
 const roster=dict(),identities=dict();
 for(const n of names){
  const j=x.roster[n],k=x.keys[n];if(!j||j.d||j.kty!=='EC'||j.crv!=='P-256'||!k?.d)throw Error('Aile kimliği geçersiz.');
  const pub=await crypto.subtle.importKey('jwk',j,{name:'ECDSA',namedCurve:'P-256'},false,['verify']),priv=await crypto.subtle.importKey('jwk',k,{name:'ECDSA',namedCurve:'P-256'},false,['sign']),test=random(32);
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},pub,await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},priv,test),test))throw Error('Aile kimliği doğrulanamadı.');
  roster[n]=j;identities[n]=k
 }
 return {secret:x.secret,roster,identities}
}
async function importSharedConfig(config){
 if(!vaultKey||locking||!vaultConfig)throw Error('Kasa kilitli.');
 if(config.secret!==vaultConfig.secret||!sameRoster(config.roster,vaultConfig.roster))throw Error('Bu davet farklı bir aileye ait. Kasa değiştirilmedi.');
 const target=vaultConfig,old=target.identities;target.identities={...old,...config.identities};
 if(!await save()){target.identities=old;throw Error('Hesaplar kaydedilemedi.')}
 return vaultConfig===target&&!locking
}
function sharedInvitePanel(){
 const box=el('div',undefined,'shared-invite-panel');
 box.append(el('h3','Tüm aile için tek bağlantı'),el('p','Yeni cihazda bu bağlantıyı bir kez açın, ortak kasa şifresini yazın ve aile üyesini seçin.'));
 if(!allKeys(vaultConfig)){box.append(el('small','Bu bağlantıyı aile yöneticisi veya tüm hesaplar yetkilendirilmiş bir cihaz oluşturabilir.'));return box}
 const pass=el('input');pass.type='password';pass.placeholder='Ortak kasa şifresi';pass.autocomplete='current-password';pass.maxLength=128;
 const make=el('button','Ortak aile bağlantısını oluştur'),out=el('input'),copy=el('button','Bağlantıyı kopyala','secondary'),share=el('button','Paylaş','secondary'),status=el('p','','panel-status');
 make.type=copy.type=share.type='button';out.type='password';out.readOnly=true;out.hidden=true;out.autocomplete='off';copy.hidden=share.hidden=true;status.setAttribute('role','status');let link='';
 make.onclick=async()=>{if(make.disabled)return;if(!confirm('Bu şifre ve bağlantı birlikte tüm aile hesaplarını açar. Yalnızca güvendiğin aile üyelerine özel olarak gönder. Oluşturulsun mu?'))return;make.disabled=true;link='';out.value='';out.hidden=copy.hidden=share.hidden=true;status.textContent='Şifreli davet hazırlanıyor…';
 try{const v=await sharedInviteFor(pass.value);if(!vaultKey||locking||view!=='pair')return;link=v;pass.value='';copy.hidden=false;share.hidden=typeof navigator.share!=='function';status.textContent='Hazır. Bağlantıyı aile grubuna özel olarak gönder. Şifreyi bağlantıdan ayrı paylaş.'}catch(e){status.textContent='Bağlantı oluşturulamadı. Cihazın ortak kasa şifresini kontrol et.'}finally{make.disabled=false}};
 copy.onclick=async()=>{if(!link||!vaultKey)return;try{await navigator.clipboard.writeText(link);status.textContent='Bağlantı kopyalandı.'}catch(e){out.value=link;out.hidden=false;out.type='text';out.select();status.textContent='Bağlantıyı elle kopyala.'}};
 share.onclick=async()=>{if(!link||!vaultKey)return;try{await navigator.share({title:'Ailem – ortak aile daveti',url:link});status.textContent='Paylaşım tamamlandı.'}catch(e){if(e.name!=='AbortError'){out.value=link;out.hidden=false;out.type='text';out.select();status.textContent='Bağlantıyı elle kopyala.'}}};
 box.append(el('label','Bu cihazın ortak kasa şifresi'),pass,make,copy,share,out,status,el('small','Bağlantı şifrelenmiştir ancak şifreyle birlikte herkese tüm hesapların yetkisini verir. Herkese açık yerde paylaşmayın.'));return box
}

function inviteBanner(){return el('p','🔒 Şifreli cihaz kasası · Sunucu bağlantısı','invite-banner invite-ready')}
async function importToVault(value){const x=await parseInvite(value);if(x.secret!==vaultConfig.secret||!sameRoster(x.roster,vaultConfig.roster))throw Error('Bu davet farklı bir aileye ait. Mevcut kasaya eklenemez.');if(!confirm(x.member+' hesabı bu cihazın kasasına eklensin mi?'))return false;const previous=vaultConfig.identities[x.member];vaultConfig.identities[x.member]=x.privateKey;if(!await save()){if(previous)vaultConfig.identities[x.member]=previous;else delete vaultConfig.identities[x.member];throw Error(storageError)}return true}
function addPassword(form,label,placeholder,autocomplete){const x=el('input');x.type='password';x.placeholder=placeholder;x.required=true;x.maxLength=128;x.autocomplete=autocomplete;form.append(el('label',label),x);return x}
