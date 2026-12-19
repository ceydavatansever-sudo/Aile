// Native package updates are user initiated. The OS/AltStore handles installation.
// Web updates are delivered by the fixed HTTPS page; no executable code from manifest.
const AILEM_WEB_VERSION='8.3.0';
const UPDATE_URL='https://ceydavatansever-sudo.github.io/Aile/ailem-updates.json';
const ALT_SOURCE='https://ceydavatansever-sudo.github.io/Aile/ailem-altstore.json';
const RELEASE_BASE='https://github.com/ceydavatansever-sudo/Aile/releases/download/';
let updateNotified=false,updateInFlight=null;
function versionParts(v){if(typeof v!=='string'||!/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v))return null;return v.split('.').map(Number)}
function newerVersion(a,b){const x=versionParts(a),y=versionParts(b);if(!x||!y)return false;for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i];return false}
function nativeInfo(){
 const n=window.__ailemNative;
 return n&&['android','ios','windows'].includes(n.platform)&&versionParts(n.version)?n:null
}
function validUpdate(x,platform){
 if(!x||!versionParts(x.version)||typeof x.url!=='string')return false;
 const suffix={android:'.apk',ios:'.ipa',windows:'.exe'}[platform];
 return x.url===RELEASE_BASE+'ailem-v'+x.version+'-pilot/Ailem_'+x.version.replaceAll('.','_')+'_'+({android:'Android',ios:'iOS',windows:'Windows'}[platform])+'_Pilot'+suffix
}
async function getUpdate(){
 if(updateInFlight)return updateInFlight;
 updateInFlight=(async()=>{
  const response=await fetch(UPDATE_URL,{cache:'no-store',credentials:'omit',redirect:'error'});
  if(!response.ok)throw Error('Güncelleme bilgisi alınamadı.');
  const text=await response.text();if(text.length>12000)throw Error('Güncelleme bilgisi geçersiz.');
  const manifest=JSON.parse(text),n=nativeInfo();
  if(manifest.schema!==1||!versionParts(manifest.webVersion))throw Error('Güncelleme bilgisi geçersiz.');
  if(!n)return {native:null,web:manifest.webVersion,newer:newerVersion(manifest.webVersion,AILEM_WEB_VERSION)};
  const x=manifest.packages?.[n.platform];
  return {native:n,entry:validUpdate(x,n.platform)?x:null,newer:validUpdate(x,n.platform)&&newerVersion(x.version,n.version)}
 })();
 try{return await updateInFlight}finally{updateInFlight=null}
}
function showUpdates(result,automatic=false){
 if(automatic&&!result.newer)return;
 const old=document.querySelector('#ailem-update-box');old?.remove();
 const box=el('section',undefined,'ailem-update-box');box.id='ailem-update-box';box.setAttribute('role','dialog');box.setAttribute('aria-label','Güncellemeler');
 box.append(el('strong',result.newer?'⬆ Yeni güncelleme mevcut':'Güncellemeler'));
 const n=result.native,x=result.entry;
 box.append(el('p','Web sürümü: '+AILEM_WEB_VERSION+(n?' · Cihaz sürümü: '+n.version:'')));
 if(result.newer&&n){
   box.append(el('p','Yeni test paketi: '+x.version));
   if(n.platform==='ios'){
     box.append(el('p','AltStore Classic → Sources bölümüne Ailem kaynağını ekle; güncellemeyi AltStore üzerinden tamamla.'));
     const url=el('input');url.value=ALT_SOURCE;url.readOnly=true;url.setAttribute('aria-label','AltStore kaynak adresi');box.append(url,tinyButton('Kaynak adresini kopyala',async()=>{try{await navigator.clipboard.writeText(ALT_SOURCE)}catch{url.focus();url.select()}}))
   }else{
     if(n.platform==='android'&&x.signing!=='stable')box.append(el('p','Deneme APK’sı: imzalar farklıysa Android üzerine kuramaz. Eski uygulamayı silmeden önce yedeğini doğrula.'));
     box.append(el('p',n.platform==='windows'?'Yeni EXE’yi indirip eski uygulamayı kapattıktan sonra çalıştır.':'Yeni APK’yı indir ve Android kurulum ekranında onayla.'));
   }
   box.append(tinyButton('Yeni sürümü indir',()=>window.open(x.url,'_blank','noopener,noreferrer')));
 }else if(result.newer){box.append(tinyButton('Sayfayı yenile',()=>location.reload()))}
 else box.append(el('p',n&&!x?'Bu cihaz için yayınlanmış paket bulunamadı.':'Yeni sürüm görünmüyor.'));
 if(n?.platform==='ios'){
   const source=el('input');source.value=ALT_SOURCE;source.readOnly=true;source.setAttribute('aria-label','Ailem AltStore kaynak adresi');
   if(!result.newer)box.append(el('p','AltStore Classic kaynak adresi:'),source,tinyButton('Kaynağı kopyala',async()=>{try{await navigator.clipboard.writeText(ALT_SOURCE)}catch{source.focus();source.select()}}))
 }
 box.append(tinyButton(result.newer?'Daha sonra':'Kapat',()=>box.remove()));document.body.append(box)
}
async function checkUpdates(automatic=false){
 if(automatic&&updateNotified)return;
 if(automatic)updateNotified=true;
 try{showUpdates(await getUpdate(),automatic)}catch{if(!automatic){const box=el('section',undefined,'ailem-update-box');box.id='ailem-update-box';box.append(el('p','Güncelleme sunucusuna ulaşılamadı.'),tinyButton('Kapat',()=>box.remove()));document.querySelector('#ailem-update-box')?.remove();document.body.append(box)}}
}
