const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{performance}=require('node:perf_hooks');
const files=fs.readdirSync(__dirname).filter(n=>/^\d\d-.*\.js$/.test(n)).sort();
const source=files.map(n=>fs.readFileSync(__dirname+'/'+n,'utf8')).join('').replace(/showVaultScreen\(\);fxOnReload\(\);setTimeout\(\(\)=>checkUpdates\(true\),2500\);\s*$/,'');
const root={replaceChildren(){},append(){},classList:{add(){}}};
const ctx=vm.createContext({console,document:{querySelector:s=>s==='#app'?root:null,querySelectorAll:()=>[],addEventListener(){},visibilityState:'visible'},window:{addEventListener(){}},location:{hash:''},navigator:{onLine:true},TextEncoder,TextDecoder,structuredClone,crypto,AbortController,fetch:()=>{throw Error("Unexpected network request")},btoa,atob,URL,URLSearchParams,setTimeout:()=>1,clearTimeout(){},setInterval:()=>1});
vm.runInContext(source,ctx);const run=code=>vm.runInContext(code,ctx);
run("user=names[0];data=freshData();vaultKey={};vaultConfig={relay8:{enabled:true,accounts:{}}};room='group';view='chat';save=async()=>true;refreshStatus=()=>{};refreshFamilyPanel=()=>{}");

const call=(owner,txt,banter=false)=>{Object.assign(ctx,{owner,txt,banter});return run("localAIAnswer(owner,txt,banter,'2027-01-02')")};
const members=['Alican','Ceyda','Yusuf Alp','Ömer','Aslıhan'];
const greetings=members.map(owner=>call(owner,'Merhaba').text);
assert.equal(new Set(greetings).size,5);
for(const owner of members){
 assert(call(owner,'Merhaba',true).text.includes(owner));
 assert(!/\blan mal\b/i.test(call(owner,'bana takıl',false).text));
 assert.equal(/\blan mal\b/i.test(call(owner,'bana takıl',true).text),owner==='Yusuf Alp');
 assert(!/\blan mal\b/i.test(call(owner,'Bugün nasılsın?',true).text));
 assert(!/\blan mal\b/i.test(call(owner,'Ömer ile dalga geç',true).text));
}
assert.equal(run('localAIPersona("Aslıhan").label'),'Sade ve anlaşılır');
assert.equal(run('localAIPersona("constructor").label'),'Dengeli');
const scenarios=[
 ['Bugünkü takvimi göster','list_today'],['Açık görevleri göster','list_tasks'],['Alışveriş listemizde ne var','list_shopping'],
 ['Alışveriş listesine süt ekle','add_shopping'],['Alışveriş listesine ekle: Şeftali','add_shopping'],
 ['Görev oluştur: Kitap oku | yarın | 18:00 | Ömer','create_task'],['Takvime ekle: Aile yemeği | yarın | 19:00','create_calendar'],
 ['Yarın 18.00 için aile etkinliği oluştur','create_calendar'],['Not ekle: Tatil | Piknik hazırlığı yap','add_note'],
 ['Oylama oluştur: Ne yiyelim? | Pizza | Makarna','create_poll']
];
for(const [txt,expected] of scenarios){const r=call('Ceyda',txt);assert.equal(r.plan?.action,expected,txt)}
assert.equal(call('Ömer','8 * 7').type,'answer');assert.match(call('Ömer','8 * 7').text,/56/);
assert.match(call('Ceyda','7 / 0').text,/Sıfıra/);
assert.match(call('Alican','Yardım').text,/Alışveriş/);
assert.equal(call('Alican','Takvime ekle: Test | yarın | 19:00').plan.fields.date,'2027-01-03');
assert.equal(call('Alican','Görev oluştur: Kitap oku | yarın | 18:00 | Ömer').plan.fields.assigned,'Ömer');
for(const txt of ['Alışveriş listesine süt ekleme','Bütün mesajları sil','Görev oluştur: Hatalı | 2027-99-99 | 18:00','Oylama oluştur: Test | aynı | aynı','Alışveriş listesine <script> sil','Mars kaç kilometre uzaklıkta?','Alışveriş listesine ekle:','x'.repeat(1601)]){
 assert.equal(call('Alican',txt).type,'answer',txt.slice(0,80));
}
assert.equal(run('Object.keys(data.familyItems).length'),0,'Planning must not write');
(async()=>{
 run("view='assistant';globalThis.s={owner:user,config:vaultConfig,pending:null,busy:false};assistantSession=s;globalThis.plan=localAIAnswer(user,'Alışveriş listesine süt ekle').plan");
 assert.equal(await run('assistantApply(s,plan)'),false,'No pending confirmation');
 run('s.pending=plan');assert.equal(await run('assistantApply(s,plan)'),true);
 assert.equal(run('Object.keys(data.familyItems).length'),1);
 assert.equal(await run('assistantApply(s,plan)'),false,'Consent consumed once');
 run("s.pending=plan;user=names[1]");assert.equal(await run('assistantApply(s,plan)'),false,'No cross-account consent');
 console.log('PASS: five personalized styles, opt-in banter, read/validated write commands, no automatic writes/network, one-time account-bound confirmation.');
})().catch(e=>{console.error(e);process.exitCode=1});
