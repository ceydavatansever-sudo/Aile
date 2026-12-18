// Ailem 9.0 personal accounts and multi-family onboarding interface.
const PUBLIC_PAGE='https://ceydavatansever-sudo.github.io/Aile/Ailem_9_0.html';
const publicClient=new PublicAPI.AilemPublicClient(RELAY_URL);
let publicPending=window.ailemPublicInvite||'',publicAuthBusy=false;
const publicErrorText=e=>({
 'login-denied':'Kullanıcı adı veya şifre yanlış.',
 'account-unavailable':'Bu kullanıcı adı kullanılıyor veya kayıt sınırına ulaşıldı.',
 'invalid-account':'Kullanıcı adı, görünen isim veya şifre geçersiz.',
 'try-later':'Çok fazla deneme yapıldı. Bir süre sonra tekrar dene.',
 'invite-denied':'Davet geçersiz veya süresi dolmuş.',
 'family-full-or-name-in-use':'Aile dolu veya bu isim ailede kullanılıyor.',
 'already-in-family':'Bu hesap zaten bir aileye bağlı.',
 'public-database-unbound':'Genel aile sunucusunun kurulumu henüz tamamlanmadı.',
 'public-setup-failed':'Genel aile veritabanı henüz hazır değil.',
 'public-database-is-private':'Genel veritabanı yanlış bağlanmış.',
 'public-database-not-empty':'Genel veritabanı başka veriler içeriyor.'
})[e.message]||e.message||'İşlem tamamlanamadı.';
function publicRoster(rows,session){
 if(!Array.isArray(rows)||!rows.length||rows.length>30)throw Error('Aile üye listesi geçersiz.');
 const routes=dict(),roster=dict(),joined=dict(),actors=new Set();
 for(const r of rows){
  if(typeof r.name!=='string'||!r.name.trim()||r.name.length>40||r.name.includes('|')||r.name==='group'||typeof r.actor!=='string'||!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(r.actor)||actors.has(r.actor)||own(routes,r.name)||r.publicKey?.kty!=='EC'||r.publicKey?.crv!=='P-256'||r.publicKey?.d||!Number.isSafeInteger(r.joinedAt))throw Error('Aile üye listesi geçersiz.');
  routes[r.name]=r.actor;roster[r.name]=r.publicKey;joined[r.name]=r.joinedAt;actors.add(r.actor)
 }
 if(routes[session.name]!==session.actor)throw Error('Hesap aile listesinde bulunamadı.');
 return {routes,roster,joined,names:Object.keys(routes)}
}
function publicSetNames(list){names.splice(0,names.length,...list)}
async function publicEnter(password){
 const s=publicClient.require();if(!s.family||!s.secret)throw Error('Önce aileye katıl.');
 const info=publicRoster(await publicClient.members(),s);
 publicSetNames(info.names);
 const config={secret:s.secret,roster:info.roster,identities:{[s.name]:s.privateJwk},routes:info.routes,joined:info.joined,publicFamily:s.family,publicActor:s.actor,relay8:{enabled:true,accounts:{}}};
 VAULT_ID='ailem-public-v9:'+s.actor;
 if(!db)db=await openDatabase();
 const rec=await getRecord(VAULT_ID);
 try{
  if(rec){
   const unlocked=await readVault(rec,password);
   if(unlocked.config.secret!==config.secret||unlocked.config.publicFamily?.family_id!==s.family.family_id||unlocked.config.publicActor!==s.actor){
    if(unlocked.master)unlocked.master.fill(0);throw Error('Bu cihazdaki kayıt başka bir aileye ait; mevcut kayıt değiştirilmedi.')
   }
   const relay8=unlocked.config.relay8||config.relay8;
   adoptUnlocked(unlocked,rec);vaultConfig={...unlocked.config,...config,relay8};vaultConfig.relay8.enabled=true;
   if(!await save())throw Error(storageError||'Kasa kaydedilemedi.')
  }else{
   data=freshData();vaultConfig=config;vaultRev=0;const mat=await makeVaultMaterial(password);await commitMaterial(mat,0)
  }
  readyUnlocked();publicPending='';user=s.name;room='group';dashboard();startPeer();
 }catch(e){resetUnlockedState();throw e}
}
async function publicRefreshRoster(s){
 const current=publicClient.require(),rows=await publicClient.members();
 if(!relayLive(s))return false;
 const next=publicRoster(rows,current),before=JSON.stringify(s.config.routes);
 if(JSON.stringify(next.routes)===before)return false;
 // Existing identities may not disappear or be replaced silently in this pilot.
 for(const [n,a] of Object.entries(s.config.routes))if(next.routes[n]!==a||next.roster[n].x!==s.config.roster[n].x||next.roster[n].y!==s.config.roster[n].y)throw Error('Aile üye kimliği değişti.');
 publicSetNames(next.names);s.config.routes=next.routes;s.config.roster=next.roster;s.config.joined=next.joined;
 if(!await save())throw Error(storageError||'Üye listesi kaydedilemedi.');
 if(view==='chat'&&!recording&&!document.querySelector('#compat-dialog'))chat({preserve:true});
 if(view==='pair')pairPanel();
 return true
}
function publicFamilyScreen(password,message=''){
 view='setup';user='';header();
 const s=publicClient.require(),form=el('form',undefined,'login'),title=el('input'),status=el('p',message,'error'),create=el('button','Aile oluştur'),invite=el('input'),join=el('button','Davetten katıl'),back=tinyButton('Çıkış yap',()=>{password='';publicClient.logout();showVaultScreen()});
 title.placeholder='Örn. Yılmaz Ailesi';title.maxLength=80;title.required=true;
 invite.placeholder='Davet bağlantısı';invite.type='password';invite.value=publicPending;join.type='button';create.type='submit';
 status.setAttribute('role','status');
 form.append(el('h2','Hoş geldin, '+s.name),el('p','Yeni bir aile oluştur veya sana gönderilen davetle katıl.'),el('label','Aile adı'),title,create,el('label','Mevcut aileye katıl'),invite,join,back,status);app.append(form);
 let busy=false;
 async function action(fn){
  if(busy)return;busy=true;create.disabled=join.disabled=back.disabled=true;status.textContent='İşlem yapılıyor…';
  try{await fn();await publicEnter(password);password=''}
  catch(e){status.textContent=publicErrorText(e)}
  finally{busy=false;create.disabled=join.disabled=back.disabled=false}
 }
 form.onsubmit=e=>{e.preventDefault();action(()=>publicClient.createFamily(title.value.trim()))};
 join.onclick=()=>action(()=>publicClient.join(invite.value.trim()));
}
function publicAccountScreen(message=''){
 view='vault';user='';publicSetNames([]);header();
 const panel=el('form',undefined,'login'),head=el('h2','Hesap oluştur'),hint=el('p',publicPending?'Aile davetin hazır. Hesap oluştur ya da mevcut hesabına giriş yap; otomatik katılacaksın.':'Ailem’e hoş geldin. Kendi hesabınla giriş yap veya yeni bir hesap oluştur.');
 const row=el('div',undefined,'line'),signup=el('button','Hesap oluştur','secondary'),signin=el('button','Giriş yap','secondary');signup.type=signin.type='button';
 const name=el('input');name.placeholder='Adın';name.maxLength=40;name.autocomplete='name';
 const nameLabel=el('label','Görünen ad');const actor=el('input');actor.placeholder='ornek_kullanici';actor.autocomplete='username';actor.required=true;actor.maxLength=32;
 const pass=el('input');pass.type='password';pass.required=true;pass.placeholder='En az 12 karakter';pass.maxLength=128;pass.autocomplete='new-password';
 const show=el('button','Şifreyi göster','secondary');show.type='button';show.onclick=()=>{pass.type=pass.type==='password'?'text':'password';show.textContent=pass.type==='password'?'Şifreyi göster':'Şifreyi gizle'};
 const submit=el('button','Hesabımı oluştur'),status=el('p',message,'error'),note=el('small','Şifreni sakla. Bu pilot sürümde çevrimiçi şifre kurtarma henüz yok.');
 submit.type='submit';status.setAttribute('role','status');let mode='signup';
 function select(m){if(publicAuthBusy)return;mode=m;const create=m==='signup';head.textContent=create?'Hesap oluştur':'Giriş yap';name.hidden=nameLabel.hidden=!create;name.required=create;pass.autocomplete=create?'new-password':'current-password';submit.textContent=create?'Hesabımı oluştur':'Giriş yap';status.textContent='';signup.className=create?'':'secondary';signin.className=create?'secondary':''}
 signup.onclick=()=>select('signup');signin.onclick=()=>select('signin');row.append(signup,signin);
 const oldLink=el('a','Önceki özel Ailem 8.1 sürümü');oldLink.href='https://ceydavatansever-sudo.github.io/Aile/Ailem_8_1.html';
 panel.append(head,hint,row,nameLabel,name,el('label','Kullanıcı adı'),actor,el('label','Kişisel şifre'),pass,show,submit,status,note,oldLink);app.append(panel);
 panel.onsubmit=async e=>{
  e.preventDefault();if(publicAuthBusy)return;
  const password=pass.value;publicAuthBusy=true;submit.disabled=signup.disabled=signin.disabled=true;status.textContent='Hesap doğrulanıyor…';
  try{
   if(mode==='signup')await publicClient.signup(actor.value.trim().toLowerCase(),name.value.trim(),password);
   else await publicClient.login(actor.value.trim().toLowerCase(),password);
   pass.value='';
   if(publicPending){
    try{await publicClient.join(publicPending);publicPending=''}catch(err){
     if(!publicClient.session.family){publicFamilyScreen(password,publicErrorText(err));return}
     throw err
    }
   }
   if(publicClient.session.family)await publicEnter(password);else publicFamilyScreen(password);
  }catch(e){publicClient.logout();status.textContent=publicErrorText(e);pass.value=''}
  finally{publicAuthBusy=false;submit.disabled=signup.disabled=signin.disabled=false}
 };
 select('signup');if(message)status.textContent=message
}
function publicConnectionPanel(){
 if(!user||!vaultKey)return showVaultScreen();
 view='pair';header();
 const s=publicClient.require(),panel=el('div',undefined,'profile'),info=el('p',networkStatus,'connection-status');info.id='netstatus';
 const family=el('div',undefined,'shared-invite-panel');
 family.append(el('h2',s.family.title),el('p',names.length+' aile üyesi'),el('p',names.join(' · ')),info);
 if(s.family.owner===s.actor){
  const share=el('button','Aileni paylaş'),status=el('p','','panel-status'),copy=el('button','Davet bağlantısını kopyala','secondary'),show=el('input');
  show.type='password';show.readOnly=true;show.hidden=true;copy.hidden=true;status.setAttribute('role','status');let link='';
  copy.onclick=async()=>{if(!link)return;try{await navigator.clipboard.writeText(link);status.textContent='Bağlantı kopyalandı.'}catch{show.hidden=false;show.type='text';show.select();status.textContent='Bağlantıyı elle kopyala.'}};
  share.onclick=async()=>{if(share.disabled)return;share.disabled=true;status.textContent='Davet hazırlanıyor…';
   try{const invite=await publicClient.invite(PUBLIC_PAGE);link=invite.url;show.value=link;copy.hidden=false;
    if(navigator.share){try{await navigator.share({title:'Ailem daveti',url:link});status.textContent='Davet paylaşım ekranı açıldı.'}catch(e){if(e.name!=='AbortError')await copy.onclick();else status.textContent='Bağlantı hazır.'}}
    else await copy.onclick()
   }catch(e){status.textContent=publicErrorText(e)}finally{share.disabled=false}};
  family.append(el('small','Davet 7 gün geçerlidir. Bağlantıyı açıp hesabını oluşturan kişi doğrudan bu aileye katılır. Yalnızca ailenle özel olarak paylaş.'),share,copy,show,status)
 }else family.append(el('small','Yeni üye davetini aileyi kuran hesap oluşturabilir.'));
 panel.append(family,tinyButton('Bağlantıyı yenile',reconnectNow),tinyButton('Ana panele dön',dashboard));app.append(panel);footer();refreshStatus()
}
