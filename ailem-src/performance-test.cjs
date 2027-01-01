const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{performance}=require('node:perf_hooks');
const files=fs.readdirSync(__dirname).filter(n=>/^\d\d-.*\.js$/.test(n)).sort();
const source=files.map(n=>fs.readFileSync(__dirname+'/'+n,'utf8')).join('').replace(/showVaultScreen\(\);fxOnReload\(\);setTimeout\(\(\)=>checkUpdates\(true\),2500\);\s*$/,'');
const root={replaceChildren(){},append(){},classList:{add(){}}};
const ctx=vm.createContext({console,document:{querySelector:s=>s==='#app'?root:null,querySelectorAll:()=>[],addEventListener(){},visibilityState:'visible'},window:{addEventListener(){}},location:{hash:''},navigator:{onLine:true},TextEncoder,TextDecoder,structuredClone,crypto,AbortController,fetch,btoa,atob,URL,URLSearchParams,setTimeout:()=>1,clearTimeout(){},setInterval:()=>1});
vm.runInContext(source,ctx);const run=code=>vm.runInContext(code,ctx);
run("user=names[0];data=freshData();vaultKey={};vaultConfig={relay8:{enabled:true,accounts:{}}};room='group';view='chat';save=async()=>true;refreshStatus=()=>{};refreshFamilyPanel=()=>{}");
run(`globalThis.sample=Array.from({length:10000},(_,i)=>({id:String(100000+i),from:names[i%2],room:'group',body:'Test message '+i,time:'01.01.2027'}));data.messages=sample.slice();`);
let p=run('chatMessagePage(sample)');assert.equal(p.items.length,80);assert.equal(p.items[0].id,'109920');assert.equal(p.items.at(-1).id,'109999');assert.equal(p.endId,null);assert.equal(p.older,'109919');
ctx.older=p.older;p=run('chatMessagePage(sample,{endId:older})');assert.equal(p.items.length,80);assert.equal(p.items.at(-1).id,'109919');assert(p.newerIsLatest);assert.equal(p.newer,'109999');
let visited=new Set();let pages=0,end=null;
do{
 ctx.end=end;p=run('chatMessagePage(sample,{endId:end})');
 for(const m of p.items){assert(!visited.has(m.id));visited.add(m.id)}
 end=p.older;pages++
}while(end);
assert.equal(visited.size,10000);assert.equal(pages,125);
run("sample.push({id:'200001',from:names[1],room:'group',body:'❤️',time:'now',reactionTo:'100003'})");
p=run("chatMessagePage(sample,{targetId:'200001'})");assert.equal(p.targetId,'100003');assert(p.items.some(m=>m.id==='100003'));assert(p.reactions.linked.has('200001'));assert.equal(p.reactions.byParent.get('100003').length,1);
run("sample.push({id:'200002',from:names[1],room:'group',body:'❤️',time:'now',reactionTo:'999999'})");
assert(run("chatMessagePage(sample).items.some(m=>m.id==='200002')"),'Unlinked reaction remains visible');
assert.equal(run("chatMessagePage(sample,{endId:'missing',fallbackEnd:50}).end"),50);
// Bounded, private search results preserve exact newest-first behavior and total counts.
run("data.messages=[...sample,{id:'300001',from:names[2],room:[names[2],names[3]].sort().join('|'),body:'Test message secret',time:'now'}];data.deleted['100021']={from:names[1],room:'group'}");
let search=run("searchVisibleMessages(data,user,'test message',null,n=>n)");
assert.equal(search.count,9999);assert.equal(search.hits.length,100);assert.equal(search.hits[0].id,'109999');assert(!search.hits.some(m=>m.id==='300001'));
assert.equal(run("searchVisibleMessages(data,user,'secret',null,n=>n).count"),0);
assert.equal(run("searchVisibleMessages(data,user,'test message','group',n=>n).count"),9999);
run("data.messages=sample.slice(0,10000);data.deleted=dict();data.seen[user+'@group']=['100001','100003'];data.receipts['100005']={[user]:2}");
assert.equal(run("unreadRoomCounts(data,user).get('group')"),4997);
assert.equal(run("unreadRoomCounts(data,user).get('group')"),run("data.messages.filter(m=>m.from!==user&&visibleTo(m,user)&&!(data.seen[user+'@'+m.room]||[]).includes(m.id)&&(data.receipts[m.id]?.[user]||0)<2).length"));
run("reconcileReceipts()");assert.equal(run("data.receipts['100001'][user]"),2);assert.equal(run("data.receipts['100003'][user]"),2);assert.equal(run("data.receipts['100005'][user]"),2);assert.equal(run("data.receipts['100007'][user]"),1);
// No whole-history receipt lookup when there are no receipt nodes.
run("globalThis.oldData=data; data={get messages(){throw Error('Idle UI must not scan messages')}};updateReceipts();data=oldData");
// Base64 compatibility, malformed data, both legacy and current media sizes.
for(const size of [0,1,2,3,8191,8192,8193,350000,4*1024*1024]){
 const bytes=Buffer.allocUnsafe(size);for(let i=0;i<size;i++)bytes[i]=(i*31+19)&255;
 ctx.testBytes=bytes;ctx.encoded=bytes.toString('base64');assert.equal(run('b64(testBytes)'),ctx.encoded);
 assert.deepEqual(Buffer.from(run('unb64(encoded)')),bytes);
}
for(const invalid of ['a','a===','a b','AAAA#','AAAA=','AAAA==']){ctx.bad=invalid;assert.throws(()=>run('unb64(bad)'))}
// Ensure the previously acknowledged large media never reaches the validation function again.
run(`data=freshData();globalThis.originalValid=validMessage;globalThis.validations=0;validMessage=m=>{validations++;return originalValid(m)};
globalThis.sent=dict();for(let i=0;i<300;i++){const m={id:String(700000+i),from:user,room:'group',body:'photo',time:'now',media:{kind:'image',name:'photo.png',url:'data:image/png;base64,'+'A'.repeat(160000)}};data.messages.push(m);for(const n of names)sent[relaySlot(n)+'|m:'+m.id]='1'}
`);
assert.equal(run('[...relayOutgoing(user,data,sent)].length'),0);assert.equal(run('validations'),0);
run("delete sent['m1|m:700299']");assert.equal(run('[...relayOutgoing(user,data,sent)].length'),1);assert.equal(run('validations'),1);
run("validMessage=originalValid");
// Batch acknowledgements: complete, partial network failure, storage failure, retry, logout.
run(`data=freshData();data.messages=Array.from({length:3},(_,i)=>({id:String(800000+i),from:user,room:'group',body:'q',time:'now'}));
globalThis.s={config:vaultConfig,owner:user,abort:new AbortController(),busy:false};relaySession=s;
globalThis.a={sent:{}};globalThis.writes=0;globalThis.requests=0;globalThis.failAt=0;globalThis.saveFail=false;globalThis.stopAt=0;
relayEncrypt=async()=>({id:'test',parts:['test']});relayRequest=async()=>{requests++;if(stopAt===requests){s.abort.abort();return {complete:true}}if(failAt===requests)throw Error('network');return {complete:true}};save=async()=>{writes++;return !saveFail};`);
(async()=>{
 assert.equal(await run('relayUpload(s,a)'),true);assert.equal(run('writes'),1);assert.equal(run('requests'),8);assert.equal(run('Object.keys(a.sent).length'),8);
 assert.equal(await run('relayUpload(s,a)'),false);assert.equal(run('writes'),2);assert.equal(run('requests'),15);assert.equal(run('Object.keys(a.sent).length'),15);
 assert.equal(await run('relayUpload(s,a)'),false);assert.equal(run('writes'),2);assert.equal(run('requests'),15);
 run('a.sent={};writes=requests=0;failAt=4');await assert.rejects(run('relayUpload(s,a)'),/network/);assert.equal(run('writes'),1);assert.equal(run('Object.keys(a.sent).length'),3);
 run('requests=0;failAt=0;saveFail=true');await assert.rejects(run('relayUpload(s,a)'),/saklanamadı/);assert.equal(run('Object.keys(a.sent).length'),3);
 run('saveFail=false;requests=0;stopAt=2;writes=0');assert.equal(await run('relayUpload(s,a)'),false);assert.equal(run('writes'),0);assert.equal(run('Object.keys(a.sent).length'),3);
 console.log('PASS: 10,000-message paging (all accessible), reactions and search jump, private search, unread/receipts, byte compatibility, skip acknowledged media, batch marker persistence and failures');
 // Comparative microbenchmarks (timings are observational, not CI thresholds).
 const bytes=Buffer.alloc(4*1024*1024,137);ctx.encoded=bytes.toString('base64');const old=vm.runInContext("(s)=>{if(!/^[A-Za-z0-9+/]*={0,2}$/.test(s))throw Error('invalid');return Uint8Array.from(atob(s),c=>c.charCodeAt(0))}",ctx),modern=vm.runInContext('unb64',ctx);
 const median=xs=>xs.sort((a,b)=>a-b)[Math.floor(xs.length/2)];
 const time=fn=>{const xs=[];fn();for(let i=0;i<5;i++){const t=performance.now();fn();xs.push(performance.now()-t)}return median(xs)};
 const before=time(()=>old(ctx.encoded)),after=time(()=>modern(ctx.encoded));
 console.log(JSON.stringify({benchmark:'4 MiB base64 decode (median of 5, Node VM; old includes original regex)',beforeMs:+before.toFixed(2),afterMs:+after.toFixed(2),note:'synthetic; not physical device latency',messageDomLimit:80,uploadMaxWritesBefore:8,uploadMaxWritesAfter:1}));
})().catch(e=>{console.error(e);process.exitCode=1});
