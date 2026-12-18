// Password-only new-device access for Ailem 8.1.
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
  if(!r.ok){const e=Error(r.status===403?'Ortak aile şifresi yanlış.':r.status===404?'Sunucu henüz 8.1’e güncellenmedi.':'Sunucu bağlantısı kurulamadı.');e.status=r.status;throw e}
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
