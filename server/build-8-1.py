from pathlib import Path
import hashlib,base64
root=Path(__file__).resolve().parent.parent
page=(root/'Ailem_8_0_test.html').read_text()
old=(root/'v800-preview.js').read_text()
js=old
def change(a,b):
 global js
 assert a in js,a
 js=js.replace(a,b,1)
js=js.replace('Ailem 8.0 Test','Ailem 8.1').replace('Ailem_8_0_test.html','Ailem_8_1.html')
js=js.replace('Ailem 8.0 · Sunucu test sürümü','Mesaj sunucusu')
js=js.replace('🔒 Şifreli cihaz kasası · Kişisel davetle doğrulanan bağlantı','🔒 Şifreli cihaz kasası · Sunucu bağlantısı')
# remove manual invitation step from new-device login; do not create a new family accidentally
start=js.index("   const prepared=isSharedInvite(pending)?")
end=js.index("\n  }",start)
js=js[:start]+"""   status.textContent='Aile kaydı doğrulanıyor…';
   joinRecoveryCode=await joinNewDevice(password);
   pw.value='';window.ailemPendingInvite='';login();return"""+js[end:]
change("rec?'Şifreni yaz, sonra hangi aile üyesi olduğunu seç.':window.ailemPendingInvite?'Özel aile daveti hazır. Aile şifreni gir.':'İlk adım aile şifresi. Bu cihaz ilk kez bağlanıyorsa sonraki ekranda özel aile daveti gerekir.'","'Ortak aile şifreni yaz, ardından hesabını seç. Yeni cihazlarda davet bağlantısına gerek yok.'")
change("rec?'current-password':'new-password'","'current-password'")
# Existing single-account devices can acquire the other authorized family accounts
# only after proving knowledge of the same common password. Never replace another family.
start=js.index('  if(isSharedInvite(pending)){',js.index('async function showVaultScreen'))
end=js.index('  try{await activateAdminForSharedDevice()',start)
js=js[:start]+"""  window.ailemPendingInvite='';
  if(!allKeys(vaultConfig)){
   try{const joined=await joinDownloadConfig(password);await importSharedConfig(joined)}catch(e){message='Kasa açıldı. Diğer aile hesaplarını sunucudan almak için ortak aile şifreni kullan.'}
  }
"""+js[end:]
change("status.textContent=rec?'Kasa açılamadı. Şifreni kontrol et.':isSharedInvite(window.ailemPendingInvite)?'Ortak aile bağlantısı açılamadı. Şifreyi kontrol et.':e.message||'Şifreyi kontrol et.'","status.textContent=rec?'Kasa açılamadı. Şifreni kontrol et.':e.message||'Şifreyi kontrol et.'")
# Existing account selector: remove invitation UI; show optional recovery code without extra step.
start=js.index(' // A direct invite link is already captured')
end=js.index('\n}',start)
js=js[:start]+""" const recovery=joinRecoveryPanel();if(recovery)panel.append(recovery);
 panel.append(status,tinyButton('Kasayı kilitle',lockVault));app.append(panel);footer();"""+js[end:]
js=js.replace('Bu cihazda yalnızca yetkilendirilmiş hesaplar açılır. Başka bir hesabı eklemek için aile yöneticisinin kişisel davetini bir kez aç.','Bu cihazda kayıtlı aile hesaplarını seçebilirsin.')
js=js.replace('Başka bir hesabı eklemek için aile yöneticisinin kişisel daveti gerekli.','Diğer hesaplar ortak aile şifresiyle sunucudan alınır.')
js=js.replace("const add=tinyButton('+ Hesap ekle',switchAccount,'quick-account quick-add');row.append(add)","const add=tinyButton('+ Diğer hesaplar',lockVault,'quick-account quick-add');row.append(add)")
start=js.index('function pairPanel(){')
end=js.index('function backupData(',start)
js=js[:start]+"""function pairPanel(){
 if(!user||!vaultKey)return login();
 view='pair';pairing=true;header();
 const panel=el('div',undefined,'profile'),status=el('p',networkStatus,'connection-status');status.id='netstatus';
 panel.append(el('h2','Sunucu ve cihaz bağlantısı'),joinSetupPanel(),relayPanel(),status,tinyButton('Bağlantıyı yeniden dene',reconnectNow),tinyButton('Ana panele dön',dashboard));
 app.append(panel);footer();refreshStatus()
}

"""+js[end:]
# Existing family registration controls are needed only for a new installation
# that still has an existing local vault and hasn't enabled its relay.
change("box.append(el('h3','Mesaj sunucusu'),el('p','Karşı cihaz kapalı olsa da şifreli mesajlar sunucuda bekleyebilir. Önce mevcut aileyi bir kez kaydet; diğer cihazlarda yalnızca etkinleştir.'),el('small','Etkinleştirme, bu hesaba ait mevcut gönderileri ve son düzenlediğin aile kayıtlarını da sunucuya aktarır. Silinen mesajların şifreli eski paketleri sunucuda şimdilik saklanır.'),enable,pass,register,status);","""box.append(el('h3','Mesaj sunucusu'),el('p','Karşı cihaz kapalı olsa da şifreli mesajlar sunucuda bekler.'));
 if(vaultConfig?.relay8?.enabled){box.append(el('small','Bu cihazda sunucu eşitlemesi etkin.'),status);return box}
 box.append(el('small','Etkinleştirme, bu hesaba ait mevcut gönderileri ve son düzenlediğin aile kayıtlarını sunucuya aktarır.'),enable,pass,register,status);""")
change("Yalnızca bu tarayıcının şifreli kasasını etkiler; aile kimliğin değişmez.","Bu tarayıcının şifreli kasasını etkiler; sunucudaki ortak aile giriş şifresini değiştirmez.")
# Keep the previous invitation parsing helpers in source only for compatibility;
# no new-device or account selection screen exposes them.
assert js.rstrip().endswith('showVaultScreen();')
js=js.rstrip()[:-len('showVaultScreen();')]+'\n'+(root/'server/join-client.js').read_text()+'\nshowVaultScreen();\n'
assert old in page
oldh=base64.b64encode(hashlib.sha256(old.encode()).digest()).decode()
newh=base64.b64encode(hashlib.sha256(js.encode()).digest()).decode()
assert oldh in page
page=page.replace(old,js,1).replace(oldh,newh,1).replace('<title>Ailem 8.0 Test</title>','<title>Ailem 8.1</title>')
(root/'v810.js').write_text(js)
(root/'Ailem_8_1.html').write_text(page)
print('Built 8.1',len(page),len(page.encode()),newh)
