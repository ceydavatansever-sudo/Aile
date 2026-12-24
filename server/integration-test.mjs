import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const {default:worker}=await import(process.argv.includes('--worker-89')?'./worker-8-9.mjs':'./worker-8-3.mjs');
const sqlite=new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON;'+readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
class Statement{constructor(sql,args=[]){this.sql=sql;this.args=args}bind(...args){return new Statement(this.sql,args)}async run(){return sqlite.prepare(this.sql).run(...this.args)}async first(){return sqlite.prepare(this.sql).get(...this.args)}async all(){return {results:sqlite.prepare(this.sql).all(...this.args)}}}
const DB={prepare:sql=>new Statement(sql),async batch(ss){sqlite.exec('BEGIN');try{const out=[];for(const s of ss)out.push(await s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
const enrollment='test-only-credential-not-for-deployment-1234';
const api=(url,opts)=>worker.fetch(new Request(url,{...opts,headers:{...opts.headers,origin:'https://ceydavatansever-sudo.github.io'}}),{DB,ENROLLMENT_KEY:enrollment});
const root={replaceChildren(){},append(){},classList:{add(){}}};
const doc={querySelector:s=>s==='#app'?root:null,querySelectorAll:()=>[],addEventListener(){},visibilityState:'visible'};
const folder=new URL('../ailem-src/',import.meta.url);
const src=readdirSync(folder).filter(x=>/^\d\d-.*\.js$/.test(x)).sort().map(x=>readFileSync(new URL(x,folder),'utf8')).join('').replace(/showVaultScreen\(\);fxOnReload\(\);setTimeout\(\(\)=>checkUpdates\(true\),2500\);\s*$/,'');
function context(){
 const ctx=vm.createContext({console,document:doc,window:{addEventListener(){}},location:{hash:''},navigator:{onLine:true},TextEncoder,TextDecoder,structuredClone,crypto,AbortController,fetch:api,btoa,atob,URL,URLSearchParams,setTimeout:()=>1,clearTimeout(){},setInterval:()=>1});
 vm.runInContext(src,ctx);ctx.run=x=>vm.runInContext(x,ctx);return ctx
}
const alice=context(),bob=context(),other=context();
const family=await alice.run("newFamily('Alican')");
const config=structuredClone(family);config.identities={...config.admin};config.relay8={enabled:true,accounts:{}};
for(const [ctx,owner] of [[alice,'Alican'],[bob,'Ceyda'],[other,'Ömer']]){
 ctx.imported=structuredClone(config);
 await ctx.run(`user=${JSON.stringify(owner)};data=freshData();vaultKey={};vaultConfig=imported;save=async()=>true;persistCurrent=async(k,s,c,payload)=>{globalThis.savedPayload=structuredClone(payload)};refreshStatus=()=>{};refreshFamilyPanel=()=>{};updateReceipts=()=>{};notifyMessage=()=>{};fxRememberMessage=()=>{};relaySession=awaitable=undefined`.replace('relaySession=awaitable=undefined','relaySession=null'));
 await ctx.run('relayContext(vaultConfig,user).then(s=>{relaySession=s})')
}
alice.secret=enrollment;
await alice.run("relayRequest(relaySession,'/register',{family:relaySession.family,roster:relaySession.roster},secret)");
assert.equal(await bob.run("relaySession.family"),await alice.run("relaySession.family"));
alice.run("var m=makeMessage('Offline delivery test',key('Ceyda'));data.messages.push(m)");
const packet1=await alice.run("relayEncrypt(relaySession,'m1',{kind:'message',m})");
const packet2=await alice.run("relayEncrypt(relaySession,'m1',{kind:'message',m})");
assert.deepEqual(packet1,packet2);
await alice.run('relayUpload(relaySession,relayAccount(relaySession))');
assert.equal(sqlite.prepare('SELECT count(*) n FROM inbox').get().n,2);
assert.equal(sqlite.prepare("SELECT count(*) n FROM packet_chunks WHERE ciphertext LIKE '%Offline delivery test%'").get().n,0);
assert.equal(bob.run('data.messages.length'),0);
await bob.run('relayDownload(relaySession,relayAccount(relaySession))');
assert.equal(bob.run('data.messages[0].body'),'Offline delivery test');
assert.equal(bob.run('data.receipts[data.messages[0].id].Ceyda'),1);
await other.run('relayDownload(relaySession,relayAccount(relaySession))');
assert.equal(other.run('data.messages.length'),0);
await bob.run('relayUpload(relaySession,relayAccount(relaySession))');
for(let i=0;i<4;i++)await alice.run('relayDownload(relaySession,relayAccount(relaySession))');
assert.equal(alice.run('data.receipts[m.id].Ceyda'),1);
alice.run("data.deleted[m.id]={from:user,room:m.room};data.messages=[];var poll=makePanelItem('poll',{title:'Test poll',text:'[\"A\",\"B\"]'});data.familyItems[poll.id]=poll");
await alice.run('relayUpload(relaySession,relayAccount(relaySession))');
await bob.run('relayDownload(relaySession,relayAccount(relaySession))');
assert.equal(bob.run('data.messages.length'),0);
assert.equal(bob.run("Object.values(data.familyItems)[0].title"),'Test poll');
await other.run('relayDownload(relaySession,relayAccount(relaySession))');
assert.equal(other.run("Object.values(data.familyItems)[0].title"),'Test poll');
alice.run("m=makeMessage('retry',key('Ceyda'));data.messages.push(m)");
await alice.run('relayUpload(relaySession,relayAccount(relaySession))');
const cursor=bob.run('relayAccount(relaySession).cursor');
bob.run('var persistOk=persistCurrent;persistCurrent=async()=>{throw Error("test storage failure")}');
await assert.rejects(bob.run('relayDownload(relaySession,relayAccount(relaySession))'));
assert.equal(bob.run('relayAccount(relaySession).cursor'),cursor);
assert.equal(bob.run("data.messages.some(m=>m.body==='retry')"),false,'failed write cannot expose staged incoming data');
bob.run('persistCurrent=persistOk');
await bob.run('relayDownload(relaySession,relayAccount(relaySession))');
assert.equal(bob.run("data.messages.filter(m=>m.body==='retry').length"),1);
console.log('PASS: client + Worker: enrollment, deterministic retry, encrypted stored data, offline delivery, private room isolation, delivery receipt, deletion, polls, cursor persistence failure/retry');

const common='Test-family-password-only-2026!';
alice.password=common;
const pending=await alice.run("joinFetch('/join-info')");
assert.equal(pending.ready,false);
const bundle=await alice.run("joinBundleFor(vaultConfig,user,password)");
assert.equal(bundle.family,alice.run("relaySession.family"));
assert.equal((await api('https://relay.invalid/join-setup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(bundle)})).status,401);
alice.bundle=bundle;
await alice.run("relayRequest(relaySession,'/join-setup',{salt:bundle.salt,proofHash:bundle.proofHash,iv:bundle.iv,ct:bundle.ct})");
const info=await alice.run("joinFetch('/join-info')");
assert.equal(info.ready,true);assert.equal(info.ct,undefined);assert.equal(info.proofHash,undefined);
assert.equal(sqlite.prepare('SELECT count(*) n FROM join_bundle').get().n,1);
assert.equal(sqlite.prepare("SELECT count(*) n FROM join_bundle WHERE ciphertext LIKE '%privateKey%' OR ciphertext LIKE '%Test-family-password%'").get().n,0);
const fresh=context();fresh.password=common;
await assert.rejects(fresh.run("joinDownloadConfig('incorrect-test-family-password')"),/Ortak aile şifresi yanlış/);
const joined=await fresh.run("joinDownloadConfig(password)");
assert.equal(joined.secret,config.secret);
assert.equal(Object.keys(joined.identities).length,5);
assert.equal(joined.relay8.enabled,true);
fresh.run("writeRecord=async(record,rev)=>{globalThis.savedRecord=record;globalThis.savedRev=rev}");
await fresh.run("joinNewDevice(password)");
assert.equal(fresh.run("Object.keys(vaultConfig.identities).length"),5);
assert.equal(fresh.run("savedRecord.v"),2);
assert.equal(fresh.run("savedRecord.ct.includes(password)"),false);
assert.equal(fresh.run("data.messages.length"),0);
await fresh.run("user='Ceyda';notifyMessage=()=>{};refreshStatus=()=>{};refreshFamilyPanel=()=>{};updateReceipts=()=>{};fxRememberMessage=()=>{};relayContext(vaultConfig,user).then(s=>{relaySession=s})");
for(let i=0;i<8;i++)await fresh.run('relayDownload(relaySession,relayAccount(relaySession))');
assert.equal(fresh.run("data.messages.some(m=>m.body==='retry')"),true);
assert.equal(fresh.run("data.messages.some(m=>m.body==='Offline delivery test')"),false);
assert.equal(fresh.run("Object.values(data.familyItems)[0].title"),'Test poll');
assert.equal(fresh.run("Object.keys(vaultConfig.identities).length"),5);
// A previously configured family bundle cannot be overwritten.
const replacement=await alice.run("joinBundleFor(vaultConfig,user,'other-password-not-for-use-2026')");
alice.replacement=replacement;
await assert.rejects(alice.run("relayRequest(relaySession,'/join-setup',{salt:replacement.salt,proofHash:replacement.proofHash,iv:replacement.iv,ct:replacement.ct})"),/join-already-configured/);
assert.equal((await fresh.run("joinDownloadConfig(password)")).secret,config.secret);
console.log('PASS: 8.1 password-only onboarding, authenticated write-once setup, wrong-password rejection, fresh encrypted vault, all accounts, history/receipt/delete/poll sync, previous relay compatibility');

// Isolated calling channel: encrypted, addressed, replay-safe, expiring.
const signal={kind:'call-v1',id:'a'.repeat(32),type:'offer',mode:'audio',device:'b'.repeat(32),target:'',sdp:'v=0\r\ntest-only-call-sdp',at:Date.now()};
alice.signal=signal;
const cp=await alice.run("relayEncrypt(relaySession,'m1',signal)");
alice.cp=cp;
await alice.run("relayRequest(relaySession,'/call-send',{recipient:'m1',id:cp.id,chunk:cp.parts[0]})");
await alice.run("relayRequest(relaySession,'/call-send',{recipient:'m1',id:cp.id,chunk:cp.parts[0]})");
assert.equal(sqlite.prepare('SELECT count(*) n FROM call_signals').get().n,1);
const incoming=await bob.run("relayRequest(relaySession,'/call-list',{after:0})");
assert.equal(incoming.signals.length,1);
bob.sig=incoming.signals[0];
const decoded=await bob.run("relayDecrypt(relaySession,sig.actor,sig.id,sig.chunk)");
assert.equal(JSON.stringify(decoded),JSON.stringify(signal));
assert.equal((await other.run("relayRequest(relaySession,'/call-list',{after:0})")).signals.length,0);
assert.equal(sqlite.prepare("SELECT count(*) n FROM call_signals WHERE ciphertext LIKE '%test-only-call-sdp%'").get().n,0);
assert.equal((await api('https://relay.invalid/call-list',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({family:alice.run('relaySession.family'),actor:'m1',ts:Date.now(),after:0})})).status,401);
const prior=sqlite.prepare('SELECT count(*) n FROM inbox').get().n;
sqlite.prepare('UPDATE call_signals SET created_at=?').run(Date.now()-190000);
assert.equal((await bob.run("relayRequest(relaySession,'/call-list',{after:0})")).signals.length,0);
assert.equal(sqlite.prepare('SELECT count(*) n FROM call_signals').get().n,0);
assert.equal(sqlite.prepare('SELECT count(*) n FROM inbox').get().n,prior);
console.log('PASS: encrypted private call signalling, idempotent retry, expiry, authentication and isolated message inbox');

// Corrupt encrypted packet is isolated without blocking a later good message.
const poison=await alice.run("relayRequest(relaySession,'/push',{recipient:'m1',id:'d'.repeat(64),part:0,parts:1,chunk:'AAAA'})");
assert(poison.complete);
alice.run("m=makeMessage('after corrupt packet',key('Ceyda'));data.messages.push(m)");
await alice.run('relayUpload(relaySession,relayAccount(relaySession))');
for(let i=0;i<3;i++)await bob.run('relayDownload(relaySession,relayAccount(relaySession))');
assert.equal(bob.run("data.messages.some(m=>m.body==='after corrupt packet')"),true);
assert.equal(bob.run('relayAccount(relaySession).quarantine.length'),1);
assert.equal(bob.run('savedPayload.config.relay8.accounts[user].cursor'),bob.run('relayAccount(relaySession).cursor'));
assert.equal(bob.run('savedPayload.config.relay8.accounts[user].quarantine.length'),1);
// Temporary transport failure must not skip a packet and must not block upload.
alice.run("m=makeMessage('after connection failure',key('Ceyda'));data.messages.push(m)");
await alice.run('relayUpload(relaySession,relayAccount(relaySession))');
const beforeNetwork=bob.run('relayAccount(relaySession).cursor');
bob.run("var realRequest=relayRequest; relayRequest=async(s,path,x)=>{if(path==='/part')throw Error('temporary network failure'); return realRequest(s,path,x)}");
await assert.rejects(bob.run('relayDownload(relaySession,relayAccount(relaySession))'),/temporary network failure/);
assert.equal(bob.run('relayAccount(relaySession).cursor'),beforeNetwork);
bob.run("data.messages.push(makeMessage('send during network failure',key('Alican')))");
await bob.run('relayTick(relaySession)');
for(let i=0;i<4;i++)await alice.run('relayDownload(relaySession,relayAccount(relaySession))');
assert.equal(alice.run("data.messages.some(m=>m.body==='send during network failure')"),true);
bob.run('relayRequest=realRequest');
for(let i=0;i<3;i++)await bob.run('relayDownload(relaySession,relayAccount(relaySession))');
assert.equal(bob.run("data.messages.filter(m=>m.body==='after connection failure').length"),1);
console.log('PASS: corrupt ciphertext quarantine + later delivery, durable cursor/quarantine, no data exposure on failed persistence, temporary error retry, independent outgoing messages.');
// Explicit missing immutable part: retry twice, then quarantine and continue.
// A generic 404 or 5xx never qualifies for permanent quarantine.
alice.run("m=makeMessage('missing-part record',key('Ceyda'));data.messages.push(m)");
await alice.run('relayUpload(relaySession,relayAccount(relaySession))');
const missing=sqlite.prepare("SELECT i.seq,p.seq packet_seq FROM inbox i JOIN packets p ON i.packet_seq=p.seq WHERE i.recipient='m1' ORDER BY i.seq DESC LIMIT 1").get();
sqlite.prepare('DELETE FROM packet_chunks WHERE packet_seq=? AND part=0').run(missing.packet_seq);
alice.run("m=makeMessage('after missing part',key('Ceyda'));data.messages.push(m)");
await alice.run('relayUpload(relaySession,relayAccount(relaySession))');
let priorCursor=bob.run('relayAccount(relaySession).cursor');
for(let i=0;i<2;i++){await assert.rejects(bob.run('relayDownload(relaySession,relayAccount(relaySession))'),/packet-not-found/);const now=bob.run('relayAccount(relaySession).cursor');assert(now<missing.seq,'missing record must not be skipped during retries');if(i===1)assert.equal(now,priorCursor);priorCursor=now}
await bob.run('relayDownload(relaySession,relayAccount(relaySession))');
assert.equal(bob.run("data.messages.some(m=>m.body==='after missing part')"),true);
assert.equal(bob.run('relayAccount(relaySession).quarantine.length'),2);
console.log('PASS: explicit missing immutable part is retried before quarantine; subsequent records still delivered.');

// 8.8.1: independent test fixtures in the in-memory database only.
// Use real encrypted recovery records at the first and overflow positions.
let fixtureId=0;
function fixturePacket(slot,chunk,id=('f'+(++fixtureId).toString(16).padStart(63,'0'))){
 const row=sqlite.prepare('INSERT INTO packets(actor,recipient,packet_id,total,created_at,ready) VALUES(?,?,?,?,?,1)').run('m0',slot,id,1,Date.now());
 const p=Number(row.lastInsertRowid);
 sqlite.prepare('INSERT INTO packet_chunks(packet_seq,part,ciphertext) VALUES(?,0,?)').run(p,chunk);
 const i=sqlite.prepare('INSERT INTO inbox(recipient,packet_seq) VALUES(?,?)').run(slot,p);
 return {packet:p,seq:Number(i.lastInsertRowid)}
}
async function fixtureGood(owner,body){
 alice.testOwner=owner;alice.testBody=body;
 const packet=await alice.run("relayEncrypt(relaySession,relaySlot(testOwner),{kind:'message',m:makeMessage(testBody,key(testOwner))})");
 assert.equal(packet.parts.length,1);return {id:packet.id,chunk:packet.parts[0]}
}
async function newReceiver(owner){
 const ctx=context();ctx.imported=structuredClone(config);ctx.testOwner=owner;
 await ctx.run("user=testOwner;data=freshData();vaultKey={};vaultConfig=imported;save=async()=>true;persistCurrent=async(k,s,c,payload)=>{globalThis.savedPayload=structuredClone(payload)};refreshStatus=()=>{};refreshFamilyPanel=()=>{};updateReceipts=()=>{};notifyMessage=()=>{};fxRememberMessage=()=>{};relayContext(vaultConfig,user).then(s=>{relaySession=s})");
 return ctx
}
async function drain(ctx,max=500){
 for(let i=0;i<max;i++)if(!await ctx.run('relayDownload(relaySession,relayAccount(relaySession))'))return;
 throw Error('Synthetic mailbox did not drain')
}
async function floodTest(receiver,slot,owner,count){
 await drain(receiver);
 assert.equal(receiver.run('relayQuarantineInfo(relayAccount(relaySession)).count'),0);
 const firstGood=await fixtureGood(owner,'recovered first '+count),lastGood=await fixtureGood(owner,'recovered overflow '+count),after=await fixtureGood(owner,'healthy after '+count);
 const first=fixturePacket(slot,'AAAA',firstGood.id);
 for(let i=1;i<count-1;i++)fixturePacket(slot,'AAAA');
 const last=fixturePacket(slot,'AAAA',lastGood.id),post=fixturePacket(slot,after.chunk,after.id);
 const stats=()=>receiver.run('relayQuarantineInfo(relayAccount(relaySession))');
 // Fail the first write that would extend the overflow counter; the prior
 // cursor, full detail sample and any later good message must stay unchanged.
 for(let i=0;i<20;i++)await receiver.run('relayDownload(relaySession,relayAccount(relaySession))');
 assert.equal(stats().count,100);assert.equal(stats().overflow.count,0);
 const beforeOverflow=receiver.run('relayAccount(relaySession).cursor');
 receiver.run("var persistBeforeOverflow=persistCurrent;persistCurrent=async()=>{throw Error('overflow write failed')}");
 await assert.rejects(receiver.run('relayDownload(relaySession,relayAccount(relaySession))'),/overflow write failed/);
 assert.equal(receiver.run('relayAccount(relaySession).cursor'),beforeOverflow);assert.equal(stats().count,100);
 receiver.testCount=count;assert.equal(receiver.run("data.messages.some(m=>m.body==='healthy after '+testCount)"),false);
 receiver.run('persistCurrent=persistBeforeOverflow');
 await drain(receiver);
 assert.equal(stats().count,count);assert.equal(stats().detail.length,100);assert.equal(stats().overflow.count,count-100);assert.equal(stats().first,first.seq);
 assert.equal(receiver.run('relayAccount(relaySession).cursor'),post.seq);
 assert.equal(receiver.run('savedPayload.config.relay8.accounts[user].quarantineOverflow.count'),count-100);
 receiver.testCount=count;
 assert.equal(receiver.run("data.messages.filter(m=>m.body==='healthy after '+testCount).length"),1);
 // Starting replay must itself be durable, and must not reset on a failed write.
 receiver.run("var persistBeforeReplay=persistCurrent;persistCurrent=async()=>{throw Error('retry write failed')}");
 await assert.rejects(receiver.run('relayRetryQuarantine(relaySession,relayAccount(relaySession))'),/retry write failed/);
 assert.equal(stats().count,count);assert.equal(receiver.run('relayAccount(relaySession).cursor'),post.seq);assert.equal(stats().replay,null);
 receiver.run('persistCurrent=persistBeforeReplay');
 // Repair the first bad packet and one beyond the retained details.
 sqlite.prepare('UPDATE packet_chunks SET ciphertext=? WHERE packet_seq=?').run(firstGood.chunk,first.packet);
 sqlite.prepare('UPDATE packet_chunks SET ciphertext=? WHERE packet_seq=?').run(lastGood.chunk,last.packet);
 assert.equal(await receiver.run('relayRetryQuarantine(relaySession,relayAccount(relaySession))'),true);
 assert.equal(stats().replay.previousCount,count);
 assert.equal(receiver.run('relayAccount(relaySession).cursor'),first.seq-1);
 // Mid-replay restart: resume from the saved payload, no count inflation.
 await receiver.run('relayDownload(relaySession,relayAccount(relaySession))');
 assert(stats().replay);
 await receiver.run("data=savedPayload.data;vaultConfig=savedPayload.config;relaySession.abort.abort();relayContext(vaultConfig,user).then(s=>{relaySession=s})");
 await drain(receiver);
 assert.equal(stats().count,count-2);
 assert.equal(stats().detail.length,Math.min(count-2,100));assert.equal(stats().overflow.count,Math.max(0,count-102));
 assert.equal(stats().replay,null);assert.equal(receiver.run('relayAccount(relaySession).cursor'),post.seq);
 assert.equal(receiver.run("data.messages.filter(m=>m.body==='recovered first '+testCount).length"),1);
 assert.equal(receiver.run("data.messages.filter(m=>m.body==='recovered overflow '+testCount).length"),1);
 assert.equal(receiver.run("data.messages.filter(m=>m.body==='healthy after '+testCount).length"),1);
 // A second full replay with no repairs must not inflate the total.
 assert.equal(await receiver.run('relayRetryQuarantine(relaySession,relayAccount(relaySession))'),true);
 await drain(receiver);assert.equal(stats().count,count-2);assert.equal(stats().replay,null);
 console.log('PASS: '+count+' corrupt packets, bounded detail/overflow, later valid message, failed rewind rollback, persisted restart, repaired overflow and unchanged replay count.');
}
await floodTest(other,'m3','Ömer',101);
const largeReceiver=await newReceiver('Yusuf Alp');
await floodTest(largeReceiver,'m2','Yusuf Alp',1000);

// Distinguish corrupt stored payload from generic temporary responses.
await drain(bob);
const countBefore=bob.run('relayQuarantineInfo(relayAccount(relaySession)).count');
for(const badChunk of ['', 'not base64!', 'A'.repeat(350001)]){
 const bad=fixturePacket('m1',badChunk);
 const good=await fixtureGood('Ceyda','healthy after invalid chunk '+bad.seq);
 const next=fixturePacket('m1',good.chunk,good.id);
 const prev=bob.run('relayAccount(relaySession).cursor');
 for(let i=0;i<2;i++){await assert.rejects(bob.run('relayDownload(relaySession,relayAccount(relaySession))'),/Sunucu paket parçası/);assert.equal(bob.run('relayAccount(relaySession).cursor'),prev)}
 await drain(bob);
 assert.equal(bob.run('relayAccount(relaySession).cursor'),next.seq);
 bob.expected='healthy after invalid chunk '+bad.seq;
 assert.equal(bob.run('data.messages.some(m=>m.body===expected)'),true)
}
assert.equal(bob.run('relayQuarantineInfo(relayAccount(relaySession)).count'),countBefore+3);
console.log('PASS: empty, invalid-character and oversized stored chunks quarantined after three confirmations; following valid packets delivered.');

const retryGood=await fixtureGood('Ceyda','healthy after transient responses'),retryRow=fixturePacket('m1',retryGood.chunk,retryGood.id);
const savedCursor=bob.run('relayAccount(relaySession).cursor'),savedCount=bob.run('relayQuarantineInfo(relayAccount(relaySession)).count');
bob.retrySeq=retryRow.seq;
bob.run("var realPartRequest=relayRequest;relayRequest=async(s,path,x)=>{if(path==='/part'&&x.seq===retrySeq){if(failure==='shape')return {error:'unexpected response'};if(failure==='empty')return {chunk:''};const e=Error(failure==='timeout'?'timeout':failure==='503'?'server-unavailable':'not-found');if(failure!=='timeout')e.status=Number(failure);throw e}return realPartRequest(s,path,x)}");
for(const failure of ['404','503','timeout','shape','empty','503','empty','empty']){
 bob.failure=failure;await assert.rejects(bob.run('relayDownload(relaySession,relayAccount(relaySession))'));
 assert.equal(bob.run('relayAccount(relaySession).cursor'),savedCursor);assert.equal(bob.run('relayQuarantineInfo(relayAccount(relaySession)).count'),savedCount)
}
bob.run('relayRequest=realPartRequest');
await drain(bob);
assert.equal(bob.run('relayAccount(relaySession).cursor'),retryRow.seq);
assert.equal(bob.run("data.messages.filter(m=>m.body==='healthy after transient responses').length"),1);
assert.equal(bob.run('relayQuarantineInfo(relayAccount(relaySession)).count'),savedCount);
console.log('PASS: generic 404/503, timeout, malformed response and intermittent empty response cannot falsely quarantine a valid packet.');

// 8.9 client: a quota/rate response pauses only the affected direction,
// incoming messages and existing encrypted records remain untouched.
bob.run("var realDownload89=relayDownload,realUpload89=relayUpload;globalThis.downCalls=0;globalThis.upCalls=0;relayDownload=async()=>{downCalls++;return false};relayUpload=async()=>{upCalls++;throw relayHttpError(507,{error:'storage-quota',retryAfter:300})};relaySession.uploadAfter=0;relaySession.downloadAfter=0");
const messageCount=bob.run('data.messages.length');
await bob.run('relayTick(relaySession)');assert.equal(bob.run('upCalls'),1);assert.equal(bob.run('downCalls'),1);
assert(bob.run('relaySession.uploadAfter>Date.now()+290000'));
await bob.run('relayTick(relaySession)');assert.equal(bob.run('upCalls'),1);assert.equal(bob.run('downCalls'),2);
bob.run("relaySession.uploadAfter=Date.now()-1;relayUpload=async()=>{upCalls++;return false};relayDownload=async()=>{downCalls++;throw relayHttpError(429,{retryAfter:60})}");
await bob.run('relayTick(relaySession)');assert.equal(bob.run('upCalls'),2);assert.equal(bob.run('downCalls'),3);
await bob.run('relayTick(relaySession)');assert.equal(bob.run('upCalls'),3);assert.equal(bob.run('downCalls'),3);
assert.equal(bob.run('data.messages.length'),messageCount);
bob.run("relayDownload=realDownload89;relayUpload=realUpload89;relaySession.downloadAfter=0;relaySession.uploadAfter=0");
console.log('PASS: client respects quota and Retry-After without blocking independent sync or deleting local data.');
