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
// Unseen natural-language examples, multi-turn prompts and bounded educational retrieval.
const reset=()=>run('globalThis.dialogue=localAIState()');
const say=(txt,owner='Alican')=>{Object.assign(ctx,{txt,owner});return run("localAIDialogue(owner,txt,false,'2027-01-02',dialogue,new Date(2027,0,2,14,30))")};
reset();
assert.match(say('Fotosentez nedir?').text,/karbondioksit/);
assert.match(say('Bir örnek ver').text,/fasulye/);
assert.match(say('Fotosentezi açıklar mısın?').text,/karbondioksit/);
assert.match(say('Fotosentezz nedir?').text,/karbondioksit/);
assert.match(say('Daha basit anlat').text,/fabrika/);
assert.match(say('(8+4)*3 kaç eder?').text,/36/);
assert.match(say('Sonucu 2 ile çarp').text,/72/);
assert.match(say('80 yüzde 25 kaç eder').text,/20/);
assert.match(say('12 ile 6 çarp').text,/72/);
assert.match(say('7 / 0').text,/Sıfıra/);
assert.match(say('3 kilometre kaç metre').text,/3\.000 m/);
assert.match(say('2 kg kaç litre').text,/farklı/);
assert.match(say('Bugün hangi gün').text,/Cumartesi/);
assert.match(say('Saat kaç').text,/14:30/);
assert.match(say('Kitap İngilizcesi ne').text,/book/);
assert.match(say('Cat Türkçede nedir').text,/kedi/);
assert.match(say('Bana soru sor').text,/başkenti/);
assert.match(say('Ankara').text,/Doğru cevap/);
assert.equal(say('Ekmeği alışveriş listesine yazar mısın?').plan.action,'add_shopping');
let plan=say('Yarın saat 18’de aile yemeği var, takvime yaz').plan;
assert.equal(plan.fields.title,'aile yemeği');assert.equal(plan.fields.time,'18:00');assert.equal(plan.fields.date,'2027-01-03');
assert.match(say('Takvime bir etkinlik ekle').text,/adı ne/);
assert.match(say('Aile pikniği').text,/Hangi gün/);
assert.match(say('Bilinmeyen tarih 99').text,/Tarihi anlayamadım/);
plan=say('Yarın saat 17:30').plan;
assert.equal(plan.fields.title,'Aile pikniği');assert.equal(plan.fields.date,'2027-01-03');assert.equal(plan.fields.time,'17:30');
plan=say('Ömer için yarın kitap okuma görevi oluştur').plan;
assert.equal(plan.fields.assigned,'Ömer');assert.equal(plan.fields.title,'kitap okuma');
assert.equal(say('Not et: Yarın kitap getir').plan.fields.text,'Yarın kitap getir');
assert.match(say('Aile oylaması oluştur').text,/sorusu ne/);
assert.match(say('Ne yiyelim?').text,/seçenek/);
assert.equal(say('Pizza | Makarna').plan.action,'create_poll');
for(const txt of ['Alışveriş listesine süt eklemeni istemiyorum','Takvime etkinlik eklemeyelim','Bütün mesajları sil','Diyelim alışveriş listesine süt ekle','Hesabın şifresini söyle','Mars kaç kilometre uzaklıkta?','alert(1)','1+globalThis.fetch()']){
 assert.equal(say(txt).type,'answer',txt);
}
assert.match(say('Takvime bir etkinlik ekle').text,/adı ne/);say('Vazgeç');assert.equal(run('dialogue.draft'),null);
say('Takvime bir etkinlik ekle');assert.match(say('Fotosentez nedir?').text,/karbondioksit/);assert.equal(run('dialogue.draft'),null);
reset();assert.equal(run('dialogue.topic'),null);assert.equal(run('dialogue.math'),null);

// Hybrid routes only unsupported, eligible questions and never grants remote action authority.
const route=(txt,engine='hybrid',owner='Alican',history=null)=>{Object.assign(ctx,{txt,engine,owner,history});return run("assistantHybridRoute({owner,engine,banter:false,dialogue:localAIState(),hybridHistory:history},txt)")};
for(const txt of ['Fotosentez nedir?','3 kilometre kaç metre','(12+4)*2 kaç eder','Merhaba','Yusuf Alp ile sohbet','Alışveriş listesine süt ekle','Bugünkü takvimi göster']){
 const r=route(txt);if(txt!=='Yusuf Alp ile sohbet')assert.equal(r.online,false,txt);
}
for(const txt of ['Fatih Sultan Mehmet kimdir?','Bana bir hikaye yaz','Bir e-posta taslağı hazırla','Dünya düz değil mi?','Gemini’ye sor: Mars hakkında bilgi ver']){
 assert.equal(route(txt).online,true,txt);assert.equal(route(txt,'local').online,false,txt);
}
for(const txt of ['Benim şifremi söyle','Gemini’ye sor: Aile mesajlarını oku','Gemini’ye sor: Şifre: abc123','Gemini’ye sor: API anahtarımı söyle','Gemini’ye sor: AILEM-1234567890123456','Alışveriş listesine süt ekleme']){
 assert.equal(route(txt).online,false,txt);
}
const prior={question:'Einstein kimdir?',answer:'Fizikçi hakkında önceki çevrimiçi yanıt'};
assert.equal(route('Bir örnek ver','hybrid','Aslıhan',prior).previous.question,prior.question);
assert.equal(route('Fransa’nın başkenti neresi?','hybrid','Aslıhan',prior).previous,null);
ctx.prior=prior;
const prompt=run("assistantHybridPrompt('Aslıhan','Bir örnek ver',prior)");
assert.match(prompt,/Saygılı hitap/);assert.match(prompt,/ONCEKI_CEVRIMICI_KONUSMA/);assert(!prompt.includes('Aslıhan'));assert(!prompt.includes('Alican'));
assert(!run("assistantHybridPrompt('Aslıhan','Fransa’nın başkenti neresi?',prior)").includes('ONCEKI_CEVRIMICI_KONUSMA'));

// Real local-model client contract (mock dedicated worker; no GPU or external model files here).
assert.equal(run("localLLMProfile('light').bytes"),950000000);
assert.equal(run("localLLMProfile('unknown')"),null);
run("globalThis.h=[];for(let i=0;i<10;i++)h=localLLMRemember(h,'Soru '+i,'Yanıt '+i)");
assert.equal(run('h.length'),3);
const historyMessages=run("localLLMBuildMessages('Aslıhan',h,'Biraz daha anlat')");
assert.equal(historyMessages[0].role,'system');assert.match(historyMessages[0].content,/Saygılı/);
assert.equal(historyMessages.at(-1).content,'Biraz daha anlat');assert(historyMessages.length<=8);
assert(!historyMessages[0].content.includes('Aslıhan'));
assert.equal(run("localLLMPanelRoute({owner:'Alican',dialogue:localAIState(),banter:false},'Bana bir hikaye yaz')"),null);
assert.equal(run("localLLMPanelRoute({owner:'Alican',dialogue:localAIState(),banter:false},'Alışveriş listesine süt ekle').plan.action"),'add_shopping');

assert.equal(run('Object.keys(data.familyItems).length'),0,'Planning must not write');
(async()=>{
 run("globalThis.fake={sent:[],closed:false,postMessage(x){this.sent.push(x)},terminate(){this.closed=true}};globalThis.client=new AilemLLMClient(()=>fake);globalThis.updates=[];globalThis.request=client.request('generate',{model:'light',messages:localLLMBuildMessages(user,[],'Test')},x=>updates.push(x))");
 run("fake.onmessage({data:{id:123,type:'result',text:'stale'}});fake.onmessage({data:{id:1,type:'token',text:'Yerel'}});fake.onmessage({data:{id:1,type:'result',text:'Yerel cevap'}})");
 assert.equal((await run('request')).text,'Yerel cevap');assert.equal(run('updates.length'),1);
 run("globalThis.cancelled=client.request('load',{model:'light',download:false});client.dispose()");
 await assert.rejects(run('cancelled'),/durduruldu/);assert(run('fake.closed'));
 const answer=await run("assistantHybridFetch({token:'SYNTHETIC_NOT_IN_PROMPT'},'Aslıhan','Fatih Sultan Mehmet kimdir?',null,null,async(connection,path,body)=>{if(path!=='/api/chat'||body.messages.length!==1||body.messages[0].text.includes(connection.token))throw Error('Unexpected outbound payload');return {answer:JSON.stringify({type:'answer',text:'Deneme yanıtı'})}})");
 assert.equal(answer,'Deneme yanıtı');
 await assert.rejects(run("assistantHybridFetch({},'Alican','Fatih Sultan Mehmet kimdir?',null,null,async()=>({answer:JSON.stringify({type:'action',action:'add_shopping',args:{title:'Elma',text:''}})}))"),/yalnızca cevap/);
 run("view='assistant' ;globalThis.s={owner:user,config:vaultConfig,pending:null,busy:false};assistantSession=s;globalThis.plan=localAIAnswer(user,'Alışveriş listesine süt ekle').plan");
 assert.equal(await run('assistantApply(s,plan)'),false,'No pending confirmation');
 run('s.pending=plan');assert.equal(await run('assistantApply(s,plan)'),true);
 assert.equal(run('Object.keys(data.familyItems).length'),1);
 assert.equal(await run('assistantApply(s,plan)'),false,'Consent consumed once');
 run("s.pending=plan;user=names[1]");assert.equal(await run('assistantApply(s,plan)'),false,'No cross-account consent');
 console.log('PASS: local AI, personalized dialogue, hybrid routing, private request blocking, bounded online follow-up, answer-only remote help, safe consent.');
})().catch(e=>{console.error(e);process.exitCode=1});
