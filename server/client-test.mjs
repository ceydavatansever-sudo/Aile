import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import worker from './worker.mjs';
const sqlite=new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON;'+readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
class Statement{constructor(sql,args=[]){this.sql=sql;this.args=args}bind(...args){return new Statement(this.sql,args)}async run(){return sqlite.prepare(this.sql).run(...this.args)}async first(){return sqlite.prepare(this.sql).get(...this.args)}async all(){return {results:sqlite.prepare(this.sql).all(...this.args)}}}
const DB={prepare:sql=>new Statement(sql),async batch(ss){sqlite.exec('BEGIN');try{const out=[];for(const s of ss)out.push(await s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
const enrollment='test-only-credential-not-for-deployment-1234';
const api=(url,opts)=>worker.fetch(new Request(url,{...opts,headers:{...opts.headers,origin:'https://ceydavatansever-sudo.github.io'}}),{DB,ENROLLMENT_KEY:enrollment});
const root={replaceChildren(){},append(){},classList:{add(){}}};
const doc={querySelector:s=>s==='#app'?root:null,querySelectorAll:()=>[],addEventListener(){},visibilityState:'visible'};
const src=readFileSync(new URL('../v800-preview.js',import.meta.url),'utf8').replace(/showVaultScreen\(\);\s*$/,'');
function context(){
 const ctx=vm.createContext({console,document:doc,window:{addEventListener(){}},location:{hash:''},navigator:{onLine:true},TextEncoder,TextDecoder,crypto,AbortController,fetch:api,btoa,atob,URL,URLSearchParams,setTimeout:()=>1,clearTimeout(){},setInterval:()=>1});
 vm.runInContext(src,ctx);ctx.run=x=>vm.runInContext(x,ctx);return ctx
}
const alice=context(),bob=context(),other=context();
const family=await alice.run("newFamily('Alican')");
const config=structuredClone(family);config.identities={...config.admin};config.relay8={enabled:true,accounts:{}};
for(const [ctx,owner] of [[alice,'Alican'],[bob,'Ceyda'],[other,'Ömer']]){
 ctx.imported=structuredClone(config);
 await ctx.run(`user=${JSON.stringify(owner)};data=freshData();vaultKey={};vaultConfig=imported;save=async()=>true;refreshStatus=()=>{};refreshFamilyPanel=()=>{};updateReceipts=()=>{};notifyMessage=()=>{};relaySession=awaitable=undefined`.replace('relaySession=awaitable=undefined','relaySession=null'));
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
await alice.run('relayDownload(relaySession,relayAccount(relaySession))');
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
bob.run('save=async()=>false');
await assert.rejects(bob.run('relayDownload(relaySession,relayAccount(relaySession))'));
assert.equal(bob.run('relayAccount(relaySession).cursor'),cursor);
bob.run('save=async()=>true');
await bob.run('relayDownload(relaySession,relayAccount(relaySession))');
assert.equal(bob.run("data.messages.filter(m=>m.body==='retry').length"),1);
console.log('PASS: client + Worker: enrollment, deterministic retry, encrypted stored data, offline delivery, private room isolation, delivery receipt, deletion, polls, cursor persistence failure/retry');
