from pathlib import Path
import re, hashlib, base64
root=Path(__file__).resolve().parent.parent
baseline=root/'Ailem_7_0_1.html'
if not baseline.exists(): baseline=root/'index.html'
original=baseline.read_text()
inline=re.findall(r'<script>(.*?)</script>',original,re.S)
source=root/'v701.js'
js=source.read_text() if source.exists() else max(inline,key=len)
old=js
adapter=(root/'server/relay-client.js').read_text()
def change(old,new):
 global js
 assert old in js,old
 js=js.replace(old,new,1)
change("Ailem 7.0.1","Ailem 8.0 Test")
# recovery wording and other display references
js=js.replace('Ailem 7.0.1','Ailem 8.0 Test')
change("https://ceydavatansever-sudo.github.io/Aile/Ailem_6_9_6.html","https://ceydavatansever-sudo.github.io/Aile/Ailem_8_0_test.html")
change("function closePeers(){\n ++epoch;", "function closePeers(){\n relayStop();++epoch;")
change("function syncAll(){for(const p of Object.values(peers))try{sync(p)}catch(e){console.warn(e)}updateReceipts();refreshStatus()}", "function syncAll(){if(user&&data){updateReceipts();refreshStatus();relayTick()}}")
# keep original implementation available as inert legacy code but never start P2P in preview
change('async function startPeer(){','async function legacyStartPeer(){')
change('function reconnectNow(){\n if(!user)return;\n for(const k of Object.keys(nextTry))nextTry[k]=0;\n if(!node&&!starting){clearTimeout(restartTimer);restartTimer=null;startPeer()}else reconnect();\n}', 'function reconnectNow(){if(!user)return;if(relaySession)relayTick();else startPeer()}')
change("const diagnostics=el('button','Tarayıcı uyumluluk testi','secondary');diagnostics.id='compat-open';diagnostics.type='button';diagnostics.onclick=openCompatibilityTest;", "const diagnostics=el('button','Sunucu bağlantısı','secondary');diagnostics.id='compat-open';diagnostics.type='button';diagnostics.onclick=()=>user?pairPanel():showVaultScreen();")
change("function renderPresence(){\n for(const x of document.querySelectorAll('[data-presence]')){\n  const n=x.dataset.presence,c=connectedTo(n);x.textContent=c?'Bağlı':'Bağlı değil';x.className='presence '+(c?'online':'offline');\n }\n}", "function renderPresence(){for(const x of document.querySelectorAll('[data-presence]')){x.textContent='Sunucu üzerinden';x.className='presence'}}")
start=js.index('function refreshStatus(){')
end=js.index('function dropPeer(',start)
js=js[:start]+"""function refreshStatus(){
 const msg=!storageOK?'Depolama sorunu: '+(storageError||'alanı kontrol et.'):(networkStatus||'Sunucu oturumu bekleniyor');
 for(const id of ['#footerstatus','#netstatus']){const item=document.querySelector(id);if(item)item.textContent=msg}
 const slotEl=document.querySelector('#device-slot');if(slotEl)slotEl.textContent='Aile daveti ile doğrulanan hesap · cihazlar eşitlenir.';
 renderPresence();
}
"""+js[end:]
change("panel.append(el('h2','Yeni cihaz bağla'),sharedInvitePanel()", "panel.append(el('h2','Sunucu ve yeni cihaz'),relayPanel(),sharedInvitePanel()")
js=js.replace('İlk bağlantı farklı cihazlarda gereklidir. Sunucusuz sistemde kimlikler kendiliğinden başka cihaza aktarılamaz.', 'Yeni cihazlarda mevcut aile daveti gerekir. Sunucuda yalnızca şifreli paketler ve açık kimlik anahtarları tutulur.')
js=js.replace('Bildirimler, Ailem açık ve bağlantı kurulmuşken gelir. Uygulama tamamen kapalıyken P2P mesaj alamaz; bazı telefon tarayıcıları cihaz bildirimini desteklemez.', 'Bildirimler Ailem açıkken gelir. Uygulama kapalıyken mesajlar sunucuda bekler; uygulamayı açınca eşitlenir. Kapalı uygulama için sistem bildirimi henüz yok.')
change('showVaultScreen();\n','showVaultScreen();\n') # final insertion below
assert js.rstrip().endswith('showVaultScreen();')
js=js.rstrip()[:-len('showVaultScreen();')]+'\n'+adapter+'\nfunction startPeer(){return relayStart()}\nshowVaultScreen();\n'
# replace exact original inline JS; preserve all preceding inline scripts
assert old in original
html=original.replace(old,js,1).replace('<title>Ailem 7.0.1</title>','<title>Ailem 8.0 Test</title>')
# update script hash, remove unused third-party PeerJS script from preview
oldhash=base64.b64encode(hashlib.sha256(old.encode()).digest()).decode()
newhash=base64.b64encode(hashlib.sha256(js.encode()).digest()).decode()
assert oldhash in html
html=html.replace(oldhash,newhash,1)
html,n=re.subn(r'<script\b[^>]*src="[^"]*peerjs[^"]*"[^>]*></script>','',html,flags=re.I)
print('Removed PeerJS script:',n)
(root/'v800-preview.js').write_text(js)
(root/'Ailem_8_0_test.html').write_text(html)
print('Built:',len(html),len(html.encode()),'script SHA256:',newhash)
