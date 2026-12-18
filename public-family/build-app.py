from pathlib import Path
import hashlib,base64,re
root=Path(__file__).resolve().parent.parent
html=(root/'Ailem_8_1.html').read_text()
src=re.findall(r'<script>(.*?)</script>',html,re.S)[-1]
def rep(a,b):
 global src
 assert a in src,a[:100]
 src=src.replace(a,b)
def block(a,b,c):
 global src
 i=src.index(a);j=src.index(b,i+len(a));src=src[:i]+c+'\n'+src[j:]
rep("const names=['Alican','Ceyda','Yusuf Alp','Ömer','Aslıhan'], app=", "const names=[], app=")
rep("indexedDB.open('ailem-db',1)","indexedDB.open('ailem-public-v9-db',1)")
rep("const VAULT_ID='ailem-secure-v61', KDF_ROUNDS=600000, LOCK_TIME=10*60*1000;","let VAULT_ID='ailem-public-v9'; const KDF_ROUNDS=600000, LOCK_TIME=10*60*1000;")
block('function configOK(c){','// v2 envelope',"""function configOK(c){return !!c&&typeof c==='object'&&/^[a-f0-9]{32}$/.test(c.secret)&&/^[a-f0-9]{64}$/.test(c.publicFamily?.family_id)&&/^[a-z0-9][a-z0-9_-]{2,31}$/.test(c.publicActor)&&c.roster&&c.routes&&c.identities&&Object.keys(c.identities).length===1&&Object.keys(c.identities).some(n=>c.routes[n]===c.publicActor&&c.roster[n]?.kty==='EC'&&c.roster[n]?.crv==='P-256'&&c.identities[n]?.d)}""")
block('function quickAccountBar(){','async function chooseAfterUnlock',"""function quickAccountBar(){const section=el('section',undefined,'quick-accounts');section.append(el('strong',vaultConfig.publicFamily.title),el('small',' · '+user),tinyButton('Hesap değiştir',lockVault));return section}""")
rep('function switchAccount(){return switchSafely()}','function switchAccount(){return lockVault()}')
block("function login(message=''){",'async function lockVault',"""function login(message=''){if(vaultKey&&vaultConfig?.publicActor){const n=Object.keys(vaultConfig.identities)[0];if(!user&&n)return enterAccount(n);if(user)return dashboard()}return showVaultScreen(message)}""")
rep("wipeMaster();locking=false;showVaultScreen()}","wipeMaster();publicClient.logout();publicSetNames([]);locking=false;showVaultScreen()}")
block("async function showVaultScreen(message=''){",'function showRecoveryKit',"""async function showVaultScreen(message=''){return publicAccountScreen(message)}""")
block('function passwordPanel(){',"for(const event of ['pointerdown'", """function passwordPanel(){if(!user||!vaultKey)return login();view='password';header();const panel=el('div',undefined,'profile');panel.append(el('h2','Hesap güvenliği'),el('p','Kişisel şifreni sakla. Pilot sürümde çevrimiçi şifre değiştirme ve kurtarma henüz yok.'),tinyButton('Ana panel',dashboard));app.append(panel);footer()}""")
block('function pairPanel(){','function backupData(owner)',"function pairPanel(){return publicConnectionPanel()}")
rep("🏡 Ailem 8.1","🏡 Ailem 9.0 Pilot")
rep("'Sadece ailemize özel'","'Her aileye özel'")
rep("version:1,account:owner,exportedAt:", "version:1,account:owner,actor:vaultConfig.publicActor,family:vaultConfig.publicFamily.family_id,exportedAt:")
rep("payload.account!==owner||!payload.data","payload.account!==owner||payload.actor!==vaultConfig.publicActor||payload.family!==vaultConfig.publicFamily.family_id||!payload.data")
block("window.addEventListener('hashchange',()=>{","// Ailem 7:", """window.addEventListener('hashchange',()=>{const hash=location.hash;if(!/^#ailem9=/.test(hash))return;publicPending=hash;try{history.replaceState(history.state,'',location.pathname+location.search)}catch(e){}if(vaultKey&&user){if(confirm('Davetle devam etmek için mevcut hesabından çıkış yap?'))lockVault();else publicPending=''}else if(!locking&&!publicAuthBusy)showVaultScreen()});""")
rep("'-v'+names.indexOf(item.author)","'-v'+relaySlot(item.author)")
rep("'-v'+names.indexOf(owner)","'-v'+relaySlot(owner)")
rep("const RELAY_URL='https://plain-base-bca7ailem-mesaj-sunucusu.ceydavatansever.workers.dev';","const RELAY_URL='https://plain-base-bca7ailem-mesaj-sunucusu.ceydavatansever.workers.dev/public';")
rep("const relaySlot=n=>'m'+names.indexOf(n);","const relaySlot=n=>vaultConfig?.routes?.[n]||'';")
rep("const relayName=s=>/^m[0-4]$/.test(s)?names[Number(s[1])]:null;","const relayName=s=>names.find(n=>vaultConfig?.routes?.[n]===s)||null;")
rep("const family=hex(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info:ENC.encode('family routing ID')},base,256));","const family=config.publicFamily.family_id;")
rep("'AILEM-SERVER-1\\n'", "'AILEM-PUBLIC-1\\n'")
rep('  const a=relayAccount(s);\n  const more=', '   await publicRefreshRoster(s);if(!relayLive(s))return;\n  const a=relayAccount(s);\n  const more=')
rep("function* relayOutgoing(owner,src){","function publicEligible(m,n,owner){return n===owner||m.room!=='group'||Number.parseInt(m.id,10)>=(vaultConfig?.joined?.[n]||0)}\nfunction* relayOutgoing(owner,src){")
rep("targets(roomMembers(m.room)))yield [n,'d:'","targets(roomMembers(m.room)).filter(n=>publicEligible({...m,id},n,owner)))yield [n,'d:'")
rep("targets(roomMembers(m.room)))yield [n,'m:'","targets(roomMembers(m.room)).filter(n=>publicEligible(m,n,owner)))yield [n,'m:'")
rep("const recipients=roomMembers(m.room).filter(n=>n!==m.from);","const recipients=roomMembers(m.room).filter(n=>n!==m.from&&publicEligible(m,n,m.from));")
src=src[:src.index('// Password-only new-device access for Ailem 8.1.')]
client=(root/'public-family/client.mjs').read_text().replace('export async function','async function').replace('export class','class')
src+='\nconst PublicAPI=(()=>{\n'+client+'\nreturn {AilemPublicClient,parseInvite};\n})();\n'+(root/'public-family/ui.js').read_text()+'\nshowVaultScreen();\n'
scripts=re.findall(r'<script>(.*?)</script>',html,re.S)
assert len(scripts)==2
first="\n(function(){window.ailemPublicInvite=(/^#ailem9=/.test(location.hash))?location.hash:'';window.ailemPendingInvite='';if(window.ailemPublicInvite)try{history.replaceState(history.state,'',location.pathname+location.search)}catch(e){}})();\n"
for old,new in zip(scripts,[first,src]):
 h=lambda x:base64.b64encode(hashlib.sha256(x.encode()).digest()).decode()
 assert h(old) in html
 html=html.replace(h(old),h(new),1).replace('<script>'+old+'</script>','<script>'+new+'</script>',1)
html=html.replace('<title>Ailem 8.1</title>','<title>Ailem 9.0 Pilot</title>')
(root/'v900.js').write_text(src)
(root/'Ailem_9_0.html').write_text(html)
print('Built 9.0',len(html),'characters')
