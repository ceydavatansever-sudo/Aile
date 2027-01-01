// Device-local privacy controls. These are not per-user cryptographic isolation.
const SECURITY_RETRY_KEY='ailem.security.retry.v1';
function readUnlockRetry(now=Date.now()){
 try{
  const value=JSON.parse(localStorage.getItem(SECURITY_RETRY_KEY)||'null');
  if(value&&Number.isInteger(value.fails)&&value.fails>=1&&value.fails<=10&&Number.isFinite(value.until)&&value.until>now&&value.until<=now+60000)return value
 }catch{}
 return {fails:0,until:0}
}
function unlockDelay(now=Date.now()){
 const stored=readUnlockRetry(now);
 return Math.max(0,Math.min(60000,Math.max(unlockAfter,stored.until)-now))
}
function failedUnlock(now=Date.now()){
 const stored=readUnlockRetry(now);
 unlockFails=Math.min(10,Math.max(unlockFails,stored.fails)+1);
 unlockAfter=now+Math.min(60000,1000*2**unlockFails);
 try{localStorage.setItem(SECURITY_RETRY_KEY,JSON.stringify({fails:unlockFails,until:unlockAfter}))}catch{}
}
function clearUnlockRetry(){
 unlockFails=0;unlockAfter=0;
 try{localStorage.removeItem(SECURITY_RETRY_KEY)}catch{}
}
function securityPrefs(config=vaultConfig){
 const p=config?.deviceSecurity;
 return {minutes:[1,2,5,10].includes(p?.minutes)?p.minutes:10,switchLock:p?.switchLock===true,backgroundLock:p?.backgroundLock===true}
}
let securityHiddenAt=0;
function shouldAutoLock(now=Date.now(),hidden=document.hidden){
 if(!vaultKey||locking)return false;
 // Permission prompts and a live capture should not be aborted just because the OS backgrounded the app.
 const p=securityPrefs();
 if(now-lastActivity>=p.minutes*60000)return true;
 if(callState||recording||mediaPermissionProbe)return false;
 return !hidden&&p.backgroundLock&&securityHiddenAt>0&&now-securityHiddenAt>=30000
}
function handleSecurityVisibility(){
 if(document.hidden){securityHiddenAt=Date.now();return}
 const needsLock=shouldAutoLock();securityHiddenAt=0;
 if(needsLock)void lockVault()
}
async function changeDeviceSecurity(candidate,password,config,owner){
 if(!vaultKey||locking||vaultConfig!==config||user!==owner||view!=='security')throw Error('Güvenlik ekranını yeniden aç.');
 const delay=unlockDelay();if(delay>0)throw Error(Math.ceil(delay/1000)+' saniye sonra tekrar dene.');
 if(typeof password!=='string'||!password||password.length>128)throw Error('Mevcut cihaz şifreni gir.');
 let check;
 try{
  const rec=await getRecord(VAULT_ID);check=await readVault(rec,password)
 }catch{if(vaultConfig===config&&!locking)failedUnlock();throw Error('Cihaz kasa şifresi doğrulanamadı.')}
 finally{if(check?.master)check.master.fill(0)}
 if(!vaultKey||locking||vaultConfig!==config||user!==owner||view!=='security')throw Error('Oturum değişti. Ayar kaydedilmedi.');
 clearUnlockRetry();
 const old=config.deviceSecurity;
 config.deviceSecurity=securityPrefs({deviceSecurity:candidate});
 if(!await save()){if(old===undefined)delete config.deviceSecurity;else config.deviceSecurity=old;throw Error('Güvenlik ayarı kaydedilemedi.')}
 if(vaultConfig!==config||locking)return false;
 lastActivity=Date.now();securityHiddenAt=0;
 return true
}
function securityPanel(){
 if(!user||!vaultKey||locking)return login();
 view='security';header();
 const owner=user,config=vaultConfig,p=securityPrefs(),panel=el('div',undefined,'family-section security-panel'),form=el('form',undefined,'panel-form'),minutes=el('select');
 panel.append(sectionTop('🛡️','Güvenlik ve gizlilik'),el('p','Bu cihazın kasa ve oturum koruması. Ayarlar diğer aile cihazlarını değiştirmez.','panel-help'));
 minutes.id='security-minutes';
 for(const n of [1,2,5,10]){const option=el('option',n+' dakika');option.value=String(n);minutes.append(option)}
 minutes.value=String(p.minutes);const minuteLabel=el('label','Hareketsizlikte kasayı kilitle');minuteLabel.htmlFor=minutes.id;form.append(minuteLabel,minutes);
 function checkbox(id,label,detail,value){
  const row=el('label',undefined,'security-option'),input=el('input');input.type='checkbox';input.id=id;input.checked=value;
  const copy=el('span');copy.append(el('strong',label),el('small',detail));row.append(input,copy);form.append(row);return input
 }
 const sw=checkbox('security-switch','Hesap değiştirirken tekrar şifre iste','Hesap değiştirme düğmesi önce kasayı kilitler. Yeniden giriş yaptıktan sonra hesabını seç.',p.switchLock);
 const bg=checkbox('security-background','Arka plandan dönünce kilitle','Ailem arka planda 30 saniye kaldığında dönüşte kilitlenir. Etkin görüşme veya izin testi sırasında bu ek kural uygulanmaz.',p.backgroundLock);
 const pass=addPassword(form,'Mevcut cihaz kasa şifresi','Şifreni yaz','current-password'),status=el('p','','panel-status'),submit=el('button','Güvenlik ayarlarını kaydet');submit.type='submit';status.setAttribute('role','status');form.append(submit,status);
 form.onsubmit=async e=>{
  e.preventDefault();if(submit.disabled)return;submit.disabled=true;status.textContent='Şifre doğrulanıyor…';
  try{if(await changeDeviceSecurity({minutes:Number(minutes.value),switchLock:sw.checked,backgroundLock:bg.checked},pass.value,config,owner))status.textContent='Güvenlik ayarları kaydedildi.'}
  catch(e){status.textContent=e.message||'Ayar kaydedilemedi.'}
  finally{pass.value='';submit.disabled=false}
 };
 panel.append(form,el('p','Önemli: Ortak aile şifresini bilenler hâlâ yetkili aile hesaplarına erişebilir. Bu ayarlar kişisel hesapların birbirinden kriptografik olarak ayrıldığı anlamına gelmez.','invite-banner invite-warning'),tinyButton('Şifreyi değiştir',passwordPanel),tinyButton('Kasayı şimdi kilitle',lockVault));
 app.append(panel);footer()
}

let switchingAccount=false;
function hasUnsentDraft(){return !!(recording||mediaDraft||document.querySelector('.compose input')?.value.trim())}
function acceptSwitch(){return !user||!hasUnsentDraft()||confirm('Gönderilmemiş mesajın veya kaydın var. Hesap değiştirirsen taslak silinecek. Devam et?')}
async function switchSafely(next=null,checked=false){
 if(!vaultKey||locking||switchingAccount||next===user)return false;
 if(next&&!own(vaultConfig.identities,next))return false;
 if(!checked&&!acceptSwitch())return false;
 if(user&&securityPrefs().switchLock){await lockVault();return false}
 switchingAccount=true;clearV7Toast();
 const previousUser=user,config=vaultConfig,wasView=view;
 assistantCancel();flushDhikr();cancelWebSearch();cancelQuranRequest();cancelUtility();closePeers();cancelRecording();mediaDraft=null;panelRefresh=null;user='';
 app.inert=true;
 try{
  await saving.catch(()=>{});
  if(locking||!vaultKey||vaultConfig!==config)return false;
  if(next){user=next;vaultConfig.lastAccount=next;lastActivity=Date.now();room='group';dashboard();startPeer()}
  else login();
  return true
 }catch(e){
  if(vaultKey&&!locking&&vaultConfig===config&&previousUser&&own(config.identities,previousUser)){user=previousUser;room='group';dashboard();startPeer()}
  return false
 }finally{switchingAccount=false;if(!locking)app.inert=false}
}
function switchAccount(){return switchSafely()}
function enterAccount(n){
 if(!vaultKey||locking||switchingAccount||!member(n)||!own(vaultConfig.identities,n))return false;
 if(user)return switchSafely(n);
 user=n;vaultConfig.lastAccount=n;lastActivity=Date.now();room='group';dashboard();startPeer();return true
}
async function requestAccount(n){
 if(!vaultKey||locking||switchingAccount||!member(n))return false;
 if(n===user)return true;
 const config=vaultConfig;
 if(own(config.identities,n))return user?switchSafely(n):enterAccount(n);
 if(!own(config.admin,n))throw Error('Bu hesabı eklemek için aile yöneticisinin kişisel daveti gerekli.');
 if(!acceptSwitch())return false;
 if(!confirm(n+' hesabını bu cihazda bir kez etkinleştir? Cihaz kasa şifresini bilen herkes etkin hesaba erişebilir.'))return false;
 if(!await enableLocalAccounts([n])||vaultConfig!==config||locking)return false;
 return user?switchSafely(n,true):enterAccount(n)
}
function quickAccountBar(){
 const section=el('section',undefined,'quick-accounts');section.setAttribute('aria-label','Hızlı hesap değiştirme');
 const head=el('div',undefined,'quick-head'),caption=el('span','Hesaplar'),manage=tinyButton('Hesapları yönet',switchAccount);
 head.append(caption,manage);const row=el('div',undefined,'quick-row'),status=el('p','','quick-status');status.setAttribute('role','status');let busy=false;
 for(const n of names){
  const ready=own(vaultConfig.identities,n),canEnable=own(vaultConfig.admin,n),active=n===user;
  if(!ready&&!canEnable)continue;
  const b=el('button',undefined,'quick-account'+(active?' quick-active':'')+(!ready?' quick-enable':''));b.type='button';
  const textBox=el('span',undefined,'quick-text');textBox.append(el('strong',n),el('small',active?'Aktif hesap':ready?'Geçiş yap':'Etkinleştir'));
  b.append(avatar(n),textBox);b.setAttribute('aria-label',active?n+' (aktif hesap)':ready?n+' hesabına geç':n+' hesabını etkinleştir');b.setAttribute('aria-current',active?'true':'false');b.disabled=active;
  b.onclick=async()=>{if(busy||switchingAccount||locking)return;busy=true;status.textContent='';
    for(const item of row.querySelectorAll('button'))item.disabled=true;
    try{await requestAccount(n)}catch(e){status.textContent=e.message||'Hesap değiştirilmedi.'}
    finally{busy=false;for(const item of row.querySelectorAll('button'))item.disabled=item.getAttribute('aria-current')==='true'}
  };row.append(b)
 }
 if(!vaultConfig.admin&&names.some(n=>!own(vaultConfig.identities,n))){
  const add=tinyButton('+ Diğer hesaplar',lockVault,'quick-account quick-add');row.append(add)
 }
 section.append(head,row,status);return section
}
async function chooseAfterUnlock(){if(vaultKey&&!locking)login()}

async function enableLocalAccounts(selected){
 if(!vaultKey||locking||!vaultConfig?.admin)throw Error('Bu cihazda aile yöneticisi yetkisi yok.');
 const config=vaultConfig,added=[];
 for(const n of selected)if(member(n)&&!own(config.identities,n)&&own(config.admin,n)){
  config.identities[n]=config.admin[n];added.push(n)
 }
 if(!added.length)return true;
 if(!await save()){for(const n of added)delete config.identities[n];throw Error(storageError||'Hesaplar kaydedilemedi.')}
 return vaultConfig===config&&!locking
}
function login(message=''){
 if(!vaultKey){showVaultScreen();return}
 view='login';header();const panel=el('div',undefined,'account-screen');
 const admin=!!vaultConfig.admin,grid=el('div',undefined,'account-grid'),status=el('p',message,'error');status.setAttribute('role','status');
 panel.append(el('h2','Hangi aile üyesisin?'),el('p','Ortak kasa açıldı. Hesabını seç ve devam et.'),grid);
 let busy=false;const changeBusy=v=>{busy=v;for(const b of panel.querySelectorAll('button'))b.disabled=v};
 for(const n of names){
  const ready=own(vaultConfig.identities,n),canEnable=admin&&own(vaultConfig.admin,n);
  if(!ready&&!canEnable)continue;
  const b=el('button',undefined,'account-card'),info=el('div');b.type='button';
  info.append(el('strong',n),el('small',ready?(vaultConfig.lastAccount===n?'Son kullanılan · Girişe hazır':'Girişe hazır'):'Bu cihazda hesabı aç'));
  b.append(avatar(n),info,el('span','›','account-arrow'));
  b.onclick=async()=>{
   if(busy||!vaultKey||locking)return;
   changeBusy(true);status.textContent='';
   try{await requestAccount(n)}catch(e){status.textContent=e.message}finally{changeBusy(false)}
  };grid.append(b)
 }
 if(admin){
  panel.append(el('p','Aile yöneticisi bu cihazda diğer hesapları davet bağlantısı olmadan açabilir. Aynı kasa şifresini bilen kişiler etkin hesaplara erişebilir.','account-note'));
  if(names.some(n=>own(vaultConfig.admin,n)&&!own(vaultConfig.identities,n))){
   const all=tinyButton('Tüm aile hesaplarını bu cihazda aç',async()=>{
    if(busy||!confirm('Tüm aile hesapları bu cihazın ortak kasa şifresiyle açılacak. Yalnızca güvenilen ortak aile cihazlarında devam et. Emin misin?'))return;
    changeBusy(true);try{if(await enableLocalAccounts(names))login()}catch(e){status.textContent=e.message}finally{changeBusy(false)}
   });panel.append(all)
  }
 }else panel.append(el('p','Bu cihazda kayıtlı aile hesaplarını seçebilirsin.','account-note'));
 const recovery=joinRecoveryPanel();if(recovery)panel.append(recovery);
 panel.append(status,tinyButton('Kasayı kilitle',lockVault));app.append(panel);footer();
}
async function lockVault(){if(locking||!vaultKey)return;assistantCancel();locking=true;clearV7Toast();flushDhikr();cancelWebSearch();cancelQuranRequest();cancelUtility();closePeers();cancelRecording();user='';chatHistory=null;panelRefresh=null;mediaDraft=null;document.querySelector('#compat-dialog')?.remove();app.inert=false;app.replaceChildren(el('p','Kasa kilitleniyor…'));await saving.catch(()=>{});vaultKey=null;vaultConfig=null;data=null;vaultSalt='';vaultRev=0;wipeMaster();securityHiddenAt=0;mediaPermissionProbe=null;locking=false;showVaultScreen();fxLockOutro()}
// Password is always the first screen. Profile selection is only shown after a successful unlock.
function resetUnlockedState(){chatHistory=null;vaultKey=null;vaultConfig=null;data=null;vaultRev=0;vaultSalt='';wipeMaster()}
function readyUnlocked(){clearUnlockRetry();storageOK=true;storageMode='Şifreli kasa';lastActivity=Date.now()}
async function activateAdminForSharedDevice(){
 if(vaultConfig?.admin&&names.some(n=>!own(vaultConfig.identities,n)))await enableLocalAccounts(names)
}
function setupAfterPassword(password,pending,prepared=null){
 view='setup';user='';header();const form=el('form',undefined,'login');form.append(el('h2','Bu cihazı aileye bağla'));
 let mode=null,who=null,invite=null,again=null;
 if(prepared)form.append(el('p','Ortak aile daveti doğrulandı. Bu cihazda tüm aile üyeleri ortak şifrenle açılabilecek.','device-ready'));
 else {
  mode=el('select');for(const [v,t] of [['join','Mevcut aileme katılacağım'],['create','Aileyi ilk kez ben kuruyorum']]){const o=el('option',t);o.value=v;mode.append(o)}
  mode.hidden=!!pending;form.append(mode);
  const join=el('div',undefined,'field'),create=el('div',undefined,'field');invite=el('input');invite.type='password';invite.placeholder='Aile davet bağlantısı';invite.value=pending||'';invite.hidden=!!pending;
  join.append(el('p',pending?'Kişisel davet hazır.':'İlk bağlantı için aile yöneticisinin gönderdiği özel ortak aile bağlantısını aç veya buraya yapıştır.'),invite);
  who=el('select');for(const n of names)who.append(el('option',n));create.append(el('label','Aile yöneticisi hesabı'),who,el('small','Yalnızca daha önce aile ağı kurulmadıysa seç.'));
  form.append(join,create);const update=()=>{join.hidden=mode.value!=='join';create.hidden=!join.hidden};mode.onchange=update;update();
  again=addPassword(form,'Cihaz şifreni doğrula','Şifreyi tekrar yaz','new-password');
 }
 const consent=el('input');consent.type='checkbox';consent.id='vault-consent';const line=el('label',undefined,'vault-consent');line.htmlFor=consent.id;line.append(consent,el('span','Kasa koşullarını kabul ediyorum. Şifreyi ve kurtarma kodunu güvenli tutacağım. Ortak şifreyi bilenler etkin tüm hesaplara erişebilir. Önceki Ailem sekmelerini kapattım.'));form.append(line);
 const status=el('p','','error'),btn=el('button','Kurulumu tamamla'),back=tinyButton('Geri',()=>{password='';prepared=null;showVaultScreen()});btn.type='submit';status.setAttribute('role','status');form.append(btn,back,status);app.append(form);
 form.onsubmit=async e=>{e.preventDefault();if(btn.disabled)return;if(!consent.checked){status.textContent='Onay kutucuğunu işaretle.';return}if(again&&again.value!==password){status.textContent='Şifreler eşleşmiyor.';return}btn.disabled=back.disabled=true;status.textContent='Şifreli kasa hazırlanıyor…';
 try{let config=prepared;
  if(!config){if(mode.value==='create'){config=await newFamily(who.value);config.identities={...config.admin}}
   else if(isSharedInvite(invite.value))config=await decodeSharedInvite(invite.value,password);
   else{const x=await parseInvite(invite.value);config={secret:x.secret,roster:x.roster,identities:{[x.member]:x.privateKey}}}}
  data=await loadLegacy();vaultConfig=config;vaultRev=0;const mat=await makeVaultMaterial(password);await commitMaterial(mat,0,true);
  window.ailemPendingInvite='';password='';prepared=null;if(again)again.value='';if(invite)invite.value='';
  if(!cleanupLegacy())alert('Eski kayıtlar tamamen temizlenemedi.');readyUnlocked();showRecoveryKit(mat.code)
 }catch(e){resetUnlockedState();status.textContent=e.message||'Kurulum başarısız. Davet bağlantını ve şifreni kontrol et.'}finally{btn.disabled=back.disabled=false}};
}
async function showVaultScreen(message=''){
 view='vault';user='';app.replaceChildren(el('p','Güvenli kasa kontrol ediliyor…'));
 let rec;try{if(!window.isSecureContext||!crypto.subtle)throw Error('Güvenli HTTPS bağlantısı gerekli.');if(!db)db=await openDatabase();rec=await getRecord(VAULT_ID)}catch(e){app.replaceChildren(el('div',e.message||'IndexedDB açılamadı. Güvenli depolama olmadan giriş yapılamaz.','profile'));return}
 header();const form=el('form',undefined,'login');form.append(fxStaticLogo(),el('h2','Aile şifresini gir'));
 form.append(el('p','Ortak aile şifreni yaz, ardından hesabını seç. Yeni cihazlarda davet bağlantısına gerek yok.'));
 const pw=addPassword(form,'Ortak aile / cihaz kasa şifresi','Aile şifreni yaz','current-password'),show=el('button','Şifreyi göster','secondary');show.type='button';show.onclick=()=>{pw.type=pw.type==='password'?'text':'password';show.textContent=pw.type==='password'?'Şifreyi göster':'Şifreyi gizle'};
 const status=el('p',message,'error'),btn=el('button','Devam et');btn.type='submit';status.setAttribute('role','status');form.append(show,status,btn);
 if(rec){const forgot=el('button','Şifremi unuttum','secondary');forgot.type='button';forgot.onclick=()=>{if(!btn.disabled)showForgotPassword(rec)};form.append(forgot)}app.append(form);
 form.onsubmit=async e=>{e.preventDefault();if(btn.disabled)return;const wait=unlockDelay();if(wait>0){status.textContent=Math.ceil(wait/1000)+' saniye bekleyip tekrar dene.';return}btn.disabled=true;status.textContent='Şifre kontrol ediliyor…';
 try{
  const password=pw.value,pending=window.ailemPendingInvite||'';
  if(!rec){
   if(!strongPassword(password))throw Error('En az 12 karakterli aile şifresi gerekli.');
   status.textContent='Aile kaydı doğrulanıyor…';
   joinRecoveryCode=await joinNewDevice(password);
   pw.value='';window.ailemPendingInvite='';login();fxLoginSuccess();return
  }
  const r=await readVault(rec,password);adoptUnlocked(r,rec);
  let newCode='',message='';
  if(rec.v===1){try{const mat=await makeVaultMaterial(password);await commitMaterial(mat,rec.rev);newCode=mat.code}catch(e){message='Eski kasa korundu. Kurtarma kodunu daha sonra profilinden oluşturabilirsin.'}}
  window.ailemPendingInvite='';
  if(!allKeys(vaultConfig)){
   try{const joined=await joinDownloadConfig(password);await importSharedConfig(joined)}catch(e){message='Kasa açıldı. Diğer aile hesaplarını sunucudan almak için ortak aile şifreni kullan.'}
  }
  try{await activateAdminForSharedDevice()}catch(e){message='Kasa açıldı. Diğer hesapları Hesapları yönet bölümünden etkinleştirebilirsin.'}
  readyUnlocked();pw.value='';if(newCode)showRecoveryKit(newCode);else login(message);fxLoginSuccess()
 }catch(e){resetUnlockedState();failedUnlock();status.textContent=rec?'Kasa açılamadı. Şifreni kontrol et.':e.message||'Şifreyi kontrol et.';pw.value=''}finally{btn.disabled=false}};
}

function showRecoveryKit(code){
 if(!vaultKey)return showVaultScreen();closePeers();cancelRecording();mediaDraft=null;panelRefresh=null;user='';view='recovery-kit';header();
 const panel=el('div',undefined,'profile recovery-panel'),title=el('h2','🔑 Kurtarma kodunu kaydet'),intro=el('p','Şifreni unutursan bu kişisel kodla aynı tarayıcıdaki kasanı açabilir ve yeni şifre oluşturabilirsin. Bu kodu şimdi güvenli bir yere kaydet; uygulama daha sonra tekrar gösteremez.');
 const value=el('input');value.readOnly=true;value.value=code;value.autocomplete='off';value.className='recovery-value';value.setAttribute('aria-label','Gizli kurtarma kodu');
 const status=el('p','','panel-status');status.setAttribute('role','status');
 const copy=el('button','Kodu kopyala');copy.type='button';copy.onclick=async()=>{try{await navigator.clipboard.writeText(code);status.textContent='Kopyalandı. Parola yöneticine kaydet.'}catch(e){value.select();status.textContent='Kodu seçtim; elle kopyala.'}};
 const email=el('input');email.type='email';email.placeholder='ornek@eposta.com';email.autocomplete='email';email.maxLength=254;
 const mail=el('button','Kendi e-posta adresime taslak hazırla','secondary');mail.type='button';
 mail.onclick=()=>{const addr=email.value.trim();if(!/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(addr)||addr.length>254){status.textContent='Geçerli bir e-posta adresi yaz.';return}
 if(!confirm('Kurtarma kodu çok gizlidir. E-posta hesabına ve cihazın şifreli kasasına erişebilen biri bu kodla kasayı açabilir. Kodu e-posta taslağına eklemek istediğine emin misin?'))return;
 const subject='Ailem – kişisel kasa kurtarma kodu',body='Bu kod yalnızca kendi cihazımdaki Ailem kasasını kurtarmak içindir. Gizli tut.\n\n'+code+'\n\nŞifremi unutursam Ailem 8.3 > Şifremi unuttum bölümünde girerim.';
 const a=el('a');const [local,domain]=addr.split('@');a.href='mailto:'+encodeURIComponent(local)+'@'+encodeURIComponent(domain)+'?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body);a.rel='noreferrer';document.body.append(a);a.click();a.remove();status.textContent='E-posta taslağının açılması istendi. Açılan posta ekranından Gönder’e kendin bas. Taslak açılmazsa kodu kopyalayıp kendi e-postana gönderebilirsin.'};
 const consent=el('input');consent.type='checkbox';consent.id='recovery-saved';const row=el('label',undefined,'vault-consent');row.htmlFor=consent.id;row.append(consent,el('span','Kurtarma kodumu güvenli bir yere kaydettim.'));
 const finish=el('button','Devam et');finish.type='button';finish.disabled=true;consent.onchange=()=>{finish.disabled=!consent.checked};finish.onclick=()=>{if(!consent.checked)return;value.value='';email.value='';code='';login()};
 panel.append(title,intro,value,copy,el('label','Kendi e-posta adresin (isteğe bağlı)'),email,mail,el('small','Otomatik e-posta gönderilmez. Parola yöneticisi e-postadan daha güvenli bir saklama yöntemidir.'),row,finish,status);app.append(panel)
}
function showForgotPassword(rec){
 view='recovery';header();const form=el('form',undefined,'login');form.append(el('h2','Şifremi unuttum'));
 if(!rec||rec.v!==2){form.append(el('p','Bu cihazın eski kasasında henüz kurtarma kodu etkin değil. Mevcut şifrenle bir kez giriş yaparak kod oluşturabilirsin. Eski şifre veya yedek olmadan mesajları güvenli şekilde kurtarmak mümkün değil.'),tinyButton('Girişe dön',()=>showVaultScreen()));app.append(form);return}
 form.append(el('p','Kurulumda kaydettiğin veya kendi e-postana gönderdiğin kurtarma kodunu gir. E-posta adresi tek başına şifreyi sıfırlayamaz.'));
 const code=el('input');code.type='password';code.placeholder='AILEM-…';code.autocomplete='off';code.maxLength=100;code.required=true;form.append(el('label','Kurtarma kodun'),code);
 const next=addPassword(form,'Yeni kasa şifresi','En az 12 karakter','new-password'),again=addPassword(form,'Yeni şifre tekrar','Tekrar yaz','new-password');
 const show=el('button','Kodu ve şifreleri göster','secondary');show.type='button';show.onclick=()=>{const t=code.type==='password'?'text':'password';[code,next,again].forEach(x=>x.type=t);show.textContent=t==='text'?'Gizle':'Kodu ve şifreleri göster'};
 const status=el('p','','error');status.setAttribute('role','status');const btn=el('button','Şifreyi yenile');btn.type='submit';const back=tinyButton('Girişe dön',()=>showVaultScreen());form.append(show,btn,back,status);app.append(form);
 form.onsubmit=async e=>{e.preventDefault();if(btn.disabled)return;if(Date.now()<unlockAfter){status.textContent='Biraz bekleyip yeniden dene.';return}if(!strongPassword(next.value)||next.value!==again.value){status.textContent='En az 12 karakterli, eşleşen yeni şifre belirle.';return}btn.disabled=true;back.disabled=true;status.textContent='Kurtarma kodu doğrulanıyor…';
 try{const newCode=await recoverWithCode(rec,code.value,next.value);code.value=next.value=again.value='';clearUnlockRetry();lastActivity=Date.now();storageOK=true;storageMode='Şifreli kasa';showRecoveryKit(newCode)}
 catch(e){unlockFails++;unlockAfter=Date.now()+Math.min(60000,1000*2**unlockFails);status.textContent='Kurtarma başarısız. Kodunu veya cihazını kontrol et. Eski kasa değiştirilmedi.'}finally{btn.disabled=false;back.disabled=false}};
}

function passwordPanel(){if(!user||!vaultKey)return login();view='password';header();const panel=el('div',undefined,'profile'),form=el('form',undefined,'panel-form');panel.append(el('h2','Cihaz kasa şifresini değiştir'),el('p','Bu tarayıcının şifreli kasasını etkiler; sunucudaki ortak aile giriş şifresini değiştirmez.'));
 const old=addPassword(form,'Mevcut şifre','Mevcut şifre','current-password'),next=addPassword(form,'Yeni şifre','En az 12 karakter','new-password'),again=addPassword(form,'Yeni şifre tekrar','Tekrar','new-password'),btn=el('button','Güncelle'),status=el('p','','panel-status');btn.type='submit';form.append(btn,status);
 const rotate=el('button',vaultMeta?'Yeni kurtarma kodu oluştur':'Kurtarma kodunu etkinleştir','secondary');rotate.type='button';panel.append(form,el('small','Kurtarma kodunu yenilemek için mevcut şifreni yukarıya yaz. Eski kurtarma kodu artık geçersiz olur.'),rotate,tinyButton('Geri',dashboard));app.append(panel);footer();
 let busy=false;
 form.onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;btn.disabled=rotate.disabled=true;try{if(!strongPassword(next.value)||next.value!==again.value)throw Error('Yeni şifre 12 veya daha fazla karakterli ve eşleşiyor olmalı.');const rec=await getRecord(VAULT_ID),check=await readVault(rec,old.value);if(check.master)check.master.fill(0);
 const newPassword=next.value;let code='';const task=saving.catch(()=>{}).then(async()=>{if(!vaultKey)throw Error('Kasa kilitli.');if(vaultMeta){const wrapped=await wrapPassword(vaultMaster,newPassword,vaultMeta.id),mat={master:vaultMaster,key:vaultKey,meta:{...vaultMeta,...wrapped}};await commitMaterial(mat,vaultRev)}else{const mat=await makeVaultMaterial(newPassword);await commitMaterial(mat,vaultRev);code=mat.code}});saving=task;await task;old.value=next.value=again.value='';status.textContent='Kasa şifresi değiştirildi.';if(code)showRecoveryKit(code)}catch(e){status.textContent='Şifre güncellenemedi. Mevcut şifreni ve yeni şifreni kontrol et.'}finally{busy=false;btn.disabled=rotate.disabled=false}};
 rotate.onclick=async()=>{if(busy)return;if(!old.value){status.textContent='Mevcut kasa şifreni yaz.';return}if(!confirm('Yeni kurtarma kodu oluşturulsun mu? Eski kod geçersiz olacak.'))return;busy=true;rotate.disabled=btn.disabled=true;
 try{const rec=await getRecord(VAULT_ID),check=await readVault(rec,old.value);if(check.master)check.master.fill(0);const password=old.value;let code='';const task=saving.catch(()=>{}).then(async()=>{if(!vaultKey)throw Error('Kasa kilitli.');const mat=await makeVaultMaterial(password);await commitMaterial(mat,vaultRev);code=mat.code});saving=task;await task;old.value='';showRecoveryKit(code)}catch(e){status.textContent='Kurtarma kodu oluşturulamadı. Mevcut şifreni kontrol et.'}finally{busy=false;rotate.disabled=btn.disabled=false}};
}
for(const event of ['pointerdown','keydown','touchstart'])document.addEventListener(event,()=>{if(shouldAutoLock()){void lockVault();return}lastActivity=Date.now()},{passive:true,capture:true});
setInterval(()=>{if(shouldAutoLock())void lockVault()},3000);
document.addEventListener('visibilitychange',handleSecurityVisibility);

function el(t,s,c){let x=document.createElement(t);if(s!==undefined)x.textContent=s;if(c)x.className=c;return x}
function key(n){return n==='group'?'group':[user,n].sort().join('|')}
function display(n){return (data.nicknames[user]||{})[n]||n}
function avatar(n){let a;if(data.photos[n]){a=el('img',undefined,'avatar');a.src=data.photos[n];a.alt=n;a.decoding='async'}else a=el('span',n==='group'?'👥':n[0],'avatar');if(member(n))a.dataset.fxMember=n;return a}
function markReceipt(id,n,state){if(!member(n)||!idValid(id)||own(data.deleted,id))return false;const r=data.receipts[id]||(data.receipts[id]=dict());if((r[n]||0)>=state)return false;r[n]=state;return true}
function messageID(){return Date.now()+'-'+Math.random().toString(36).slice(2,14)}
function makeMessage(body,k,extra={}){return {id:messageID(),from:user,room:k,body,time:new Date().toLocaleString('tr-TR'),...extra}}
function readAllowed(){return user&&view==='chat'&&document.visibilityState!=='hidden'&&!document.querySelector('#compat-dialog')}
function markRead(k){
 if(!readAllowed())return false;
 const seen=new Set(data.seen[user+'@'+k]||[]);let changed=false;
 for(const m of data.messages)if(m.room===k&&visibleTo(m,user)){
  if(!seen.has(m.id)){seen.add(m.id);changed=true}
  if(m.from!==user&&markReceipt(m.id,user,2))changed=true;
 }
 if(changed)data.seen[user+'@'+k]=[...seen];return changed;
}
function receiptText(m){
 const recipients=roomMembers(m.room).filter(n=>n!==m.from);
 const rec=data.receipts[m.id]||{};
 const delivered=recipients.filter(n=>rec[n]>=1).length,read=recipients.filter(n=>rec[n]>=2).length;
 if(!recipients.length)return {text:'Kaydedildi',cls:'queued'};
 if(recipients.length===1)return read?{text:'✓✓ Okundu',cls:'read'}:delivered?{text:'✓✓ İletildi',cls:'delivered'}:{text:'⏳ İletim bekliyor',cls:'queued'};
 return {text:'✓ '+delivered+'/'+recipients.length+' iletildi · '+read+'/'+recipients.length+' okundu',cls:read===recipients.length?'read':delivered?'delivered':'queued'};
}

function profile(){view='profile';header();let panel=el('div',undefined,'profile');panel.append(el('h2','Profil ve takma adlar'),avatar(user));let file=el('input');file.type='file';file.accept='image/*';let status=el('small','');file.onchange=()=>{let f=file.files[0];if(!f)return;let owner=user,r=new FileReader();r.onerror=()=>status.textContent='Fotoğraf okunamadı.';r.onload=()=>{let im=new Image();im.onerror=()=>status.textContent='Geçerli bir fotoğraf seç.';im.onload=()=>{if(user!==owner)return;let box=el('div',undefined,'profile');let c=el('canvas');c.width=c.height=256;c.style.cssText='width:100%;max-width:320px;touch-action:none;border-radius:50%;align-self:center';let z=el('input');z.type='range';z.min=1;z.max=5;z.step=.01;z.value=1;let x=0.5,y=0.5;function draw(){let side=Math.min(im.width,im.height)/Number(z.value);c.getContext('2d').drawImage(im,(im.width-side)*x,(im.height-side)*y,side,side,0,0,256,256)}z.oninput=draw;let drag=null;c.onpointerdown=e=>{drag=[e.clientX,e.clientY,x,y];c.setPointerCapture(e.pointerId)};c.onpointermove=e=>{if(!drag)return;let side=Math.min(im.width,im.height)/Number(z.value),scale=side/c.getBoundingClientRect().width;let clamp=v=>Math.max(0,Math.min(1,v));x=clamp(drag[2]-(e.clientX-drag[0])*scale/Math.max(1,im.width-side));y=clamp(drag[3]-(e.clientY-drag[1])*scale/Math.max(1,im.height-side));draw()};c.onpointerup=c.onpointercancel=()=>drag=null;let ok=el('button','Kırp ve kaydet'),cancel=el('button','Vazgeç','secondary');ok.onclick=()=>{if(user!==owner)return;data.photos[owner]=c.toDataURL('image/jpeg',0.82);data.photoTimes[owner]=Date.now();save().then(ok=>{if(ok)syncAll()});profile()};cancel.onclick=()=>{box.remove();file.value=''};panel.querySelector('.crop-editor')?.remove();box.classList.add('crop-editor');box.append(el('h2','Fotoğrafı kırp'),el('small','Fotoğrafı sürükleyerek konumlandır, kaydırıcıyla yakınlaştır.'),c,el('label','Yakınlaştır'),z,ok,cancel);file.after(box);draw()};im.src=r.result};r.readAsDataURL(f)};let remove=el('button','Profil fotoğrafını kaldır','secondary');remove.onclick=()=>{delete data.photos[user];data.photoTimes[user]=Date.now();save().then(ok=>{if(ok)syncAll()});profile()};panel.append(el('label','Profil fotoğrafını değiştir'),file,remove,status,el('h2','Kişilere takma ad ver'),el('small','Bu adları yalnızca sen görürsün. Boş bırakırsan gerçek adı kullanılır.'));let fields=[];for(let n of names.filter(n=>n!==user)){let label=el('label',n),inp=el('input');inp.maxLength=40;inp.placeholder=n;inp.value=(data.nicknames[user]||{})[n]||'';panel.append(label,inp);fields.push([n,inp])}let done=el('button','Takma adları kaydet ve dön');done.onclick=()=>{data.nicknames[user]={};for(let [n,i] of fields)if(i.value.trim())data.nicknames[user][n]=i.value.trim();data.nicknameTimes[user]=Date.now();save();chat()};let back=el('button','Sohbete dön','secondary');back.onclick=chat;const passwordButton=el('button','Şifre değiştir','secondary');passwordButton.onclick=passwordPanel;panel.append(done,passwordButton,tinyButton('🛡️ Güvenlik ve gizlilik',securityPanel),back);app.append(panel);footer()}

function header(){
 if(view!=='assistant')assistantCancel();if(view!=='dhikr')flushDhikr();applyTheme();if(view!=='websites')cancelWebSearch();if(view!=='quran')cancelQuranRequest();if(!UTILITY_VIEWS.includes(view))cancelUtility();cancelRecording();app.replaceChildren();
 const h=el('header'),d=el('div');
 d.append(el('h1','🏡 Ailem '+AILEM_WEB_VERSION),el('div',user?'Merhaba, '+user:'Sadece ailemize özel'));h.append(d);
 if(user){
  const controls=el('div',undefined,'line'),home=el('button','Ana panel','secondary'),link=el('button','Bağlantı','secondary'),settings=el('button','Profil','secondary'),backup=el('button','Yedek','secondary'),exit=el('button','Kilitle','secondary');
  home.onclick=dashboard;link.onclick=pairPanel;settings.onclick=profile;backup.onclick=backupPanel;exit.onclick=lockVault;
  controls.append(avatar(user),home,tinyButton('🔐 İzinler',permissionsPanel),tinyButton('🔔',notificationsPanel,'secondary fx-notification-button'),link,settings,backup,exit);h.append(controls);
 }
 app.append(h);if(user&&vaultKey&&vaultConfig)app.append(quickAccountBar());refreshCallReturn();fxPageChange(view);
}
function footer(){
 const f=el('footer'),status=el('span','');status.id='footerstatus';
 const diagnostics=el('button','Sunucu bağlantısı','secondary');diagnostics.id='compat-open';diagnostics.type='button';diagnostics.onclick=()=>user?pairPanel():showVaultScreen();
 f.append(status,diagnostics,tinyButton('⬆ Güncellemeler',()=>checkUpdates()));app.append(f);refreshStatus();
}
let panelRefresh=null,panelRefreshView='';
function setPanelRefresh(fn){panelRefresh=fn;panelRefreshView=view}
function refreshFamilyPanel(){if(panelRefresh&&panelRefreshView===view&&!document.querySelector('#compat-dialog'))panelRefresh()}
function trDate(key){if(!key)return '';const [y,m,d]=key.split('-').map(Number);return new Date(y,m-1,d).toLocaleDateString('tr-TR',{day:'numeric',month:'long',year:'numeric'})}
function tinyButton(label,handler,cls='secondary'){const b=el('button',label,cls);b.type='button';b.onclick=handler;return b}
