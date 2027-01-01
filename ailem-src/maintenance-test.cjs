const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const update=fs.readFileSync(__dirname+'/08-updates.js','utf8');
const relay=fs.readFileSync(__dirname+'/06-relay-and-enrollment.js','utf8');
const currentVersion=update.match(/const AILEM_WEB_VERSION='([^']+)'/)[1];
const manifest={schema:1,webVersion:currentVersion,packages:{windows:{version:'8.9.1',url:'https://github.com/ceydavatansever-sudo/Aile/releases/download/ailem-v8.9.1-pilot/Ailem_8_9_1_Windows_Pilot.exe'}}};
const json=()=>new Response(JSON.stringify(manifest));
let panel=null;
function node(tag,text){return {tag,textContent:text||'',children:[],isConnected:false,append(...children){this.children.push(...children)},setAttribute(){},remove(){this.isConnected=false;if(panel===this)panel=null}}}
const ctx={console,Date,URL,AbortController,TextDecoder,TextEncoder,Response,window:{__ailemNative:{platform:'windows',version:'8.3.0'},addEventListener(){}},navigator:{onLine:true},setTimeout,clearTimeout,fetch:async()=>json(),document:{querySelector:()=>panel,body:{append(box){panel=box;box.isConnected=true}}},el:node,tinyButton:(label,fn)=>({...node('button',label),onclick:fn})};
vm.createContext(ctx);vm.runInContext(update+'\nthis.api={getUpdate,interpretUpdate,checkUpdates,readUpdateManifest}',ctx);
const a=ctx.api;
(async()=>{
 assert.equal(a.interpretUpdate(manifest,ctx.window.__ailemNative).nativeNewer,true);
 assert.equal(a.interpretUpdate(manifest,{platform:'windows',version:'8.9.1'}).newer,false);
 assert.equal(a.interpretUpdate(manifest,null).newer,false);
 assert.equal(a.interpretUpdate({...manifest,packages:{windows:{version:'8.9.1',url:'https://example.com/file.exe'}}},ctx.window.__ailemNative).nativeNewer,false);
 let requests=0;ctx.fetch=async()=>{requests++;return json()};
 const two=await Promise.all([a.getUpdate(),a.getUpdate()]);assert.equal(requests,1);assert.equal(two[0].checkedAt,two[1].checkedAt);
 ctx.navigator.onLine=false;await assert.rejects(a.getUpdate(),/offline/);assert.equal(requests,1);ctx.navigator.onLine=true;
 await assert.rejects(a.readUpdateManifest(new Response('x'.repeat(12001))),/manifest-size/);
 await assert.rejects(a.readUpdateManifest(new Response('{}',{headers:{'content-length':'12001'}})),/manifest-size/);
 await assert.rejects(a.readUpdateManifest(new Response('{')),SyntaxError.name);
 ctx.setTimeout=(f)=>{queueMicrotask(f);return 1};ctx.clearTimeout=()=>{};
 ctx.fetch=(_u,{signal})=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted'))));
 await assert.rejects(a.getUpdate(),/timeout/);
 ctx.setTimeout=setTimeout;ctx.clearTimeout=clearTimeout;ctx.fetch=async()=>json();assert.equal((await a.getUpdate()).web,currentVersion);
 // Closing or superseding a loading panel must not reopen it with stale results.
 let resolve;ctx.fetch=()=>new Promise(r=>{resolve=r});
 let pending=a.checkUpdates();assert(panel);panel.remove();resolve(json());await pending;assert.equal(panel,null);
 ctx.fetch=()=>new Promise(r=>{resolve=r});pending=a.checkUpdates();const second=a.checkUpdates();resolve(json());await Promise.all([pending,second]);assert(panel.children.some(x=>x.textContent.startsWith('Son kontrol:')));const old=panel;
 ctx.fetch=async()=>{throw Error('failed')};await a.checkUpdates();assert.notEqual(panel,old);assert(panel.children.some(x=>x.textContent==='Tekrar dene'));
 ctx.fetch=async()=>json();await a.checkUpdates();assert(panel.children.some(x=>x.textContent==='Cihaz paketini indir'));
 console.log('PASS: update allowlist, shared request, offline, response size, timeout, retry, closed/superseded panel');
 // Exercise actual sync lifecycle with isolated mocks (no family data or live server).
 const relayCtx=vm.createContext({Date,AbortController,navigator:{onLine:true},document:{querySelector:()=>null,visibilityState:'visible'},setTimeout:()=>1,clearTimeout(){},refreshStatus(){},networkStatus:'',vaultConfig:{relay8:{enabled:true}},vaultKey:{},user:'A',locking:false});
 vm.runInContext(relay.slice(0,relay.indexOf('async function relayContext'))+'\n'+relay.slice(relay.indexOf('function relaySchedule'),relay.indexOf('async function relayStart'))+'\nthis.api={relayManualSync,relayTick,relaySyncDetail};this.setSession=s=>relaySession=s;',relayCtx);
 const s={config:relayCtx.vaultConfig,owner:'A',abort:new AbortController(),busy:false};relayCtx.setSession(s);
 let downloads=0,uploads=0;relayCtx.relayAccount=()=>({});relayCtx.relayQuarantineInfo=()=>({count:0,replay:false});relayCtx.relayDownload=async()=>{downloads++;return false};relayCtx.relayUpload=async()=>{uploads++;return false};
 let r=await relayCtx.api.relayManualSync();assert(r.includes('tamamlandı'));assert(s.lastSyncAt>0);assert.equal(downloads,1);assert.equal(uploads,1);
 await relayCtx.api.relayManualSync();assert.equal(downloads,1);
 s.manualSyncAt=0;relayCtx.navigator.onLine=false;assert.match(await relayCtx.api.relayManualSync(),/İnternet/);assert.equal(downloads,1);relayCtx.navigator.onLine=true;
 s.busy=true;assert.match(await relayCtx.api.relayManualSync(),/zaten/);s.busy=false;
 const stamp=s.lastSyncAt;s.downloadAfter=Date.now()+60000;s.uploadAfter=Date.now()+60000;s.uploadPause='istek sınırı';await relayCtx.api.relayManualSync();assert.equal(downloads,1);assert.equal(uploads,1);assert.equal(s.lastSyncAt,stamp);
 s.manualSyncAt=0;s.downloadAfter=0;s.uploadAfter=0;relayCtx.relayDownload=async()=>{throw Error('network')};await relayCtx.api.relayManualSync();assert.equal(uploads,2);assert.equal(s.lastSyncAt,stamp);
 s.abort.abort();assert.match(await relayCtx.api.relayManualSync(),/hazır değil/);
 console.log('PASS: manual sync cooldown, busy/offline guard, server backoff, independent upload, accurate last success, closed session');
})().catch(e=>{console.error(e);process.exitCode=1});
