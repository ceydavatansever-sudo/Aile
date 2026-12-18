// Reusable browser-side account/family onboarding API for the multi-family edition.
// The server URL is passed by the build; it must point to the separate public Worker.
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const rand=n=>crypto.getRandomValues(new Uint8Array(n));
const hex=x=>Array.from(new Uint8Array(x),b=>b.toString(16).padStart(2,'0')).join('');
const b64=x=>{let s='',a=new Uint8Array(x);for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s)};
const unb64=x=>Uint8Array.from(atob(x),c=>c.charCodeAt(0));
const url64=x=>b64(x).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unurl64=x=>unb64(x.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-x.length%4)%4));
const digest=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
const actorOK=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9_-]{2,31}$/.test(s)&&!['__proto__','constructor','prototype','group'].includes(s);
const hex64=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const passwordOK=s=>typeof s==='string'&&s.length>=12&&s.length<=128&&!/^(.)\1+$/.test(s);
const familyID=secret=>digest('family:'+secret);
const aad=actor=>enc.encode('ailem-public-account-v1:'+actor);
async function material(password,salt){
 if(!passwordOK(password)||salt.length!==16)throw Error('En az 12 karakterli şifre gerekli.');
 const base=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},base,256);
 const hk=await crypto.subtle.importKey('raw',bits,'HKDF',false,['deriveKey','deriveBits']);new Uint8Array(bits).fill(0);
 const d={name:'HKDF',hash:'SHA-256',salt:enc.encode('ailem-public-1'),info:enc.encode('wrap')};
 const key=await crypto.subtle.deriveKey(d,hk,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const proof=hex(await crypto.subtle.deriveBits({...d,info:enc.encode('proof')},hk,256));return {key,proof,proofHash:await digest(proof)}
}
async function seal(s,secret){
 const iv=rand(12),ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(s.actor)},s.wrapKey,enc.encode(JSON.stringify({v:1,actor:s.actor,privateKey:s.privateJwk,secret})));
 return {iv:b64(iv),ct:b64(ct)}
}
async function unseal(actor,key,record){
 const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(record.iv),additionalData:aad(actor)},key,unb64(record.ct)),x=JSON.parse(dec.decode(raw));
 if(x.v!==1||x.actor!==actor||!x.privateKey?.d||!(x.secret===null||/^[a-f0-9]{32}$/.test(x.secret)))throw Error('Hesap kimliği geçersiz.');return x
}
export async function parseInvite(url){
 const m=/#ailem9=([A-Za-z0-9_-]{40,1000})$/.exec(url);if(!m)throw Error('Geçerli Ailem davet bağlantısı gerekli.');
 const x=JSON.parse(dec.decode(unurl64(m[1])));
 if(x.v!==1||!hex64(x.family)||!hex64(x.token)||!/^[a-f0-9]{32}$/.test(x.secret)||await familyID(x.secret)!==x.family)throw Error('Davet geçersiz.');
 return x
}
export class AilemPublicClient{
 constructor(url,fetcher=fetch){
  const u=new URL(url);if(u.protocol!=='https:'||!['/','/public','/public/'].includes(u.pathname)||u.username||u.password||u.search||u.hash)throw Error('Sunucu adresi geçersiz.');
  this.url=u.origin+(u.pathname==='/'?'':'/public');this.fetcher=fetcher;this.session=null
 }
 async request(path,extra,s=null){
  const b=s?{actor:s.actor,ts:Date.now(),...extra}:extra,body=JSON.stringify(b),headers={'content-type':'application/json'};
  if(s)headers['x-ailem-signature']=b64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},s.signing,enc.encode('AILEM-PUBLIC-1\n'+path+'\n'+body)));
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),25000);
  try{const r=await this.fetcher(this.url+path,{method:'POST',headers,body,cache:'no-store',credentials:'omit',redirect:'error',signal:ctrl.signal});const result=await r.json();if(!r.ok){const e=Error(result.error||'Sunucu hatası');e.status=r.status;throw e}return result}finally{clearTimeout(timer)}
 }
 async signup(actor,name,password){
  if(!actorOK(actor)||!passwordOK(password))throw Error('Kullanıcı adı 3–32 küçük harf/rakam; şifre en az 12 karakter olmalı.');
  const salt=rand(16),m=await material(password,salt),pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const privateJwk=await crypto.subtle.exportKey('jwk',pair.privateKey),publicKey=await crypto.subtle.exportKey('jwk',pair.publicKey);
  const s={actor,name,wrapKey:m.key,signing:pair.privateKey,privateJwk,secret:null,family:null};
  await this.request('/account/create',{name,publicKey,salt:b64(salt),proofHash:m.proofHash,...await seal(s,null)},s);
  this.session=s;return s
 }
 async login(actor,password){
  if(!actorOK(actor)||!passwordOK(password))throw Error('Kullanıcı adı veya şifre geçersiz.');
  const info=await this.request('/account/info',{actor});
  if(info.kdf!==600000)throw Error('Hesap protokolü uyuşmuyor.');
  const m=await material(password,unb64(info.salt)),r=await this.request('/account/unlock',{actor,proof:m.proof});
  if(r.actor!==actor||r.salt!==info.salt)throw Error('Hesap yanıtı uyuşmuyor.');
  const x=await unseal(actor,m.key,r);
  if(r.family&&(!x.secret||await familyID(x.secret)!==r.family.family_id)||(!r.family&&x.secret!==null))throw Error('Aile kimliği uyuşmuyor.');
  const signing=await crypto.subtle.importKey('jwk',x.privateKey,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  this.session={actor,name:r.name,wrapKey:m.key,signing,privateJwk:x.privateKey,secret:x.secret,family:r.family};return this.session
 }
 require(){if(!this.session)throw Error('Önce giriş yap.');return this.session}
 async createFamily(title){
  const s=this.require();if(s.family)throw Error('Zaten bir aileye üyesin.');
  const secret=hex(rand(16)),family=await familyID(secret),packet=await seal(s,secret);
  const r=await this.request('/family/create',{newFamily:family,title,...packet},s);
  if(r.family?.family_id!==family)throw Error('Aile oluşturma doğrulanamadı.');
  s.secret=secret;s.family=r.family;return s.family
 }
 async join(invite){
  const s=this.require(),x=typeof invite==='string'?await parseInvite(invite):invite;
  if(!x||!hex64(x.token)||!hex64(x.family)||!/^[a-f0-9]{32}$/.test(x.secret)||await familyID(x.secret)!==x.family)throw Error('Davet geçersiz.');
  if(s.family){if(s.family.family_id===x.family&&s.secret===x.secret)return s.family;throw Error('Bu hesap başka bir ailede. Mevcut aile değiştirilmedi.')}
  const packet=await seal(s,x.secret),r=await this.request('/family/join',{newFamily:x.family,token:x.token,...packet},s);
  if(r.family?.family_id!==x.family)throw Error('Katılım doğrulanamadı.');
  s.secret=x.secret;s.family=r.family;return s.family
 }
 async invite(appUrl){
  const s=this.require();if(!s.family||s.family.owner!==s.actor)throw Error('Aile davetini yalnızca aileyi kuran hesap oluşturabilir.');
  const token=hex(rand(32)),r=await this.request('/family/invite',{family:s.family.family_id,tokenHash:await digest(token)},s);
  const u=new URL(appUrl);if(u.protocol!=='https:')throw Error('Uygulama adresi geçersiz.');
  u.hash='ailem9='+url64(enc.encode(JSON.stringify({v:1,family:s.family.family_id,token,secret:s.secret})));
  return {url:u.href,expiresAt:r.expiresAt}
 }
 async members(){
  const s=this.require();if(!s.family)throw Error('Önce aile oluştur veya davetle katıl.');
  const r=await this.request('/family/members',{family:s.family.family_id},s);
  if(r.family?.family_id!==s.family.family_id||!Array.isArray(r.members))throw Error('Aile listesi geçersiz.');
  return r.members
 }
 logout(){this.session=null}
}
