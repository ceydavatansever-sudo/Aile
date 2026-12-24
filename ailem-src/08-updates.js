// Web interface revisions and native package revisions are independent.
const AILEM_WEB_VERSION='8.8.0';
const UPDATE_URL='https://ceydavatansever-sudo.github.io/Aile/ailem-updates.json';
const ALT_SOURCE='https://ceydavatansever-sudo.github.io/Aile/ailem-altstore.json';
const RELEASE_BASE='https://github.com/ceydavatansever-sudo/Aile/releases/download/';
let updateNotified=false,updateInFlight=null,webRefreshBusy=false;
function versionParts(v){if(typeof v!=='string'||!/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v))return null;return v.split('.').map(Number)}
function newerVersion(a,b){const x=versionParts(a),y=versionParts(b);if(!x||!y)return false;for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i];return false}
function nativeInfo(){
 const n=window.__ailemNative;
 return n&&['android','ios','windows'].includes(n.platform)&&versionParts(n.version)?n:null
}
function validUpdate(x,platform){
 if(!x||!versionParts(x.version)||typeof x.url!=='string')return false;
 const suffix={android:'.apk',ios:'.ipa',windows:'.exe'}[platform];
 return x.url===RELEASE_BASE+'ailem-v'+x.version+'-pilot/Ailem_'+x.version.split('.').join('_')+'_'+({android:'Android',ios:'iOS',windows:'Windows'}[platform])+'_Pilot'+suffix
}
function interpretUpdate(manifest,n){
 if(!manifest||manifest.schema!==1||!versionParts(manifest.webVersion))throw Error('Güncelleme bilgisi geçersiz.');
 const webNewer=newerVersion(manifest.webVersion,AILEM_WEB_VERSION),x=n?manifest.packages?.[n.platform]:null;
 const entry=n&&validUpdate(x,n.platform)?x:null;
 const nativeNewer=!!entry&&newerVersion(entry.version,n.version);
 return {native:n,web:manifest.webVersion,entry,webNewer,nativeNewer,newer:webNewer||nativeNewer}
}
async function getUpdate(){
 if(updateInFlight)return updateInFlight;
 updateInFlight=(async()=>{
  const url=new URL(UPDATE_URL);url.searchParams.set('_v',String(Date.now()));
  const response=await fetch(url.href,{cache:'no-store',credentials:'omit',redirect:'error'});
  if(!response.ok)throw Error('Güncelleme bilgisi alınamadı.');
  const text=await response.text();if(text.length>12000)throw Error('Güncelleme bilgisi geçersiz.');
  return interpretUpdate(JSON.parse(text),nativeInfo())
 })();
 try{return await updateInFlight}finally{updateInFlight=null}
}
async function refreshWebVersion(status,button){
 if(webRefreshBusy)return;
 if(callState||recording||mediaPermissionProbe||locking){status.textContent='Yenilemeden önce aramayı, ses kaydını veya izin testini bitir.';return}
 if(vaultKey&&!confirm('Web arayüzü yenilenecek. Kaydedilmiş mesajların silinmez; yeniden giriş gerekebilir ve kaydedilmemiş taslaklar kaybolabilir. Devam edilsin mi?'))return;
 webRefreshBusy=true;button.disabled=true;status.textContent='Web arayüzü yenileniyor…';
 try{
  if(vaultKey){flushDhikr();await saving;if(!storageOK)throw Error('Önce depolama sorununun düzeldiğini kontrol et.')}
  if(callState||recording||mediaPermissionProbe||locking)throw Error('Önce devam eden işlemi bitir.');
  await fxLogo('update');
  if(callState||recording||mediaPermissionProbe||locking)throw Error('Önce devam eden işlemi bitir.');
  if(vaultKey){flushDhikr();await saving;if(!storageOK)throw Error('Önce depolama sorununun düzeldiğini kontrol et.')}
  if(callState||recording||mediaPermissionProbe||locking)throw Error('Önce devam eden işlemi bitir.');
  const url=new URL(location.href),stamp=String(Date.now());url.searchParams.set('_ailem_refresh',stamp);url.searchParams.set('_ailem_update',stamp);location.replace(url.href);
 }catch(e){status.textContent=e.message||'Web arayüzü yenilenemedi.';webRefreshBusy=false;button.disabled=false}
}
function updateRefreshControl(box,webNewer){
 const status=el('p','','panel-status');status.setAttribute('role','status');
 const refresh=tinyButton(webNewer?'Web sürümünü güncelle':'Web arayüzünü yenile',()=>refreshWebVersion(status,refresh));
 box.append(refresh,status);
}
function showUpdates(result,automatic=false){
 if(automatic&&!result.newer)return;
 const old=document.querySelector('#ailem-update-box');old?.remove();
 const box=el('section',undefined,'ailem-update-box');box.id='ailem-update-box';box.setAttribute('role','dialog');box.setAttribute('aria-label','Güncellemeler');
 box.append(el('strong',result.newer?'⬆ Yeni güncelleme mevcut':'Güncellemeler'));
 const n=result.native,x=result.entry;
 box.append(el('p','Web arayüzü: '+AILEM_WEB_VERSION+' · Yayındaki: '+result.web));
 box.append(el('p',result.webNewer?'Yeni web sürümü hazır. APK, IPA veya EXE indirmen gerekmez.':'Web arayüzü güncel. Yeni özellikler web üzerinden gelir.'));
 updateRefreshControl(box,result.webNewer);
 if(n){
   box.append(el('p','Cihaz paketi: '+n.version+(x?' · Yayındaki: '+x.version:'')));
   if(result.nativeNewer){
     box.append(el('p','Yeni cihaz paketi: '+x.version));
     if(n.platform==='ios'){
       box.append(el('p','AltStore Classic → Sources bölümünden Ailem kaynağını ekle ve AltStore üzerinden güncelle.'));
     }else{
       if(n.platform==='android'&&x.installMode==='side-by-side')box.append(el('p','Mikrofon onarım paketi ayrı uygulama olarak kurulur. Eski Ailem’i silme; yeni uygulamada aile hesabına yeniden giriş yap.'));
       else if(n.platform==='android'&&x.signing!=='stable')box.append(el('p','Deneme APK’sı: imzalar farklıysa Android üzerine kuramaz. Eski uygulamayı silmeden önce yedeğini doğrula.'));
       box.append(el('p',n.platform==='windows'?'Yeni EXE’yi indirip mevcut uygulamayı kapat ve çalıştır.':'Yeni APK’yı indir ve Android kurulum ekranında onayla.'));
     }
     box.append(tinyButton('Cihaz paketini indir',()=>window.open(x.url,'_blank','noopener,noreferrer')));
   }else box.append(el('p',x?'Cihaz paketi güncel. Yeniden kurulum gerekmez.':'Bu cihaz için yeni paket bulunamadı.'));
   if(n.platform==='ios'){
     const source=el('input');source.value=ALT_SOURCE;source.readOnly=true;source.setAttribute('aria-label','Ailem AltStore kaynak adresi');
     box.append(el('p','AltStore Classic kaynak adresi:'),source,tinyButton('Kaynağı kopyala',async()=>{try{await navigator.clipboard.writeText(ALT_SOURCE)}catch{source.focus();source.select()}}))
   }
 }
 box.append(tinyButton(result.newer?'Daha sonra':'Kapat',()=>box.remove()));document.body.append(box)
}
async function checkUpdates(automatic=false){
 if(automatic&&updateNotified)return;
 if(automatic)updateNotified=true;
 try{showUpdates(await getUpdate(),automatic)}catch{
  if(!automatic){const box=el('section',undefined,'ailem-update-box');box.id='ailem-update-box';box.setAttribute('role','dialog');box.setAttribute('aria-label','Güncellemeler');box.append(el('p','Güncelleme bilgisi alınamadı. Web arayüzünü yine de yenileyebilirsin.'));updateRefreshControl(box,false);box.append(tinyButton('Kapat',()=>box.remove()));document.querySelector('#ailem-update-box')?.remove();document.body.append(box)}
 }
}

