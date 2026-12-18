import worker from './combined-worker.mjs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON;');
class Statement{constructor(s,args=[]){this.s=s;this.args=args}bind(...args){return new Statement(this.s,args)}async run(){return sqlite.prepare(this.s).run(...this.args)}async first(){return sqlite.prepare(this.s).get(...this.args)}async all(){return{results:sqlite.prepare(this.s).all(...this.args)}}}
const publicDb={prepare:s=>new Statement(s),async batch(ss){sqlite.exec('BEGIN');try{const out=[];for(const s of ss)out.push(await s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
const fetcher=(url,opts)=>worker.fetch(new Request(url,{...opts,headers:{...opts.headers,origin:'https://ceydavatansever-sudo.github.io','cf-connecting-ip':'192.0.2.11'}}),{PUBLIC_DB:publicDb});
class Node{constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.style={};this.classList={add(){},toggle(){},remove(){}};this.value='';this.textContent='';}append(...x){this.children.push(...x);for(const y of x)if(y&&typeof y==='object')y.parent=this}replaceChildren(...x){this.children=[];this.append(...x)}after(x){if(this.parent)this.parent.children.splice(this.parent.children.indexOf(this)+1,0,x)}insertBefore(x,y){this.children.splice(this.children.indexOf(y),0,x)}setAttribute(){}focus(){}querySelector(){return null}querySelectorAll(){return []}}
const src=Array.from(readFileSync(new URL('../Ailem_9_0.html',import.meta.url),'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)).at(-1)[1].replace(/showVaultScreen\(\);\s*$/,'');
function device(){
 const root=new Node('app'),body=new Node('body'),records=new Map();
 const document={body,hidden:false,visibilityState:'visible',querySelector:s=>s==='#app'?root:null,querySelectorAll:()=>[],createElement:t=>new Node(t),addEventListener(){}};
 const ctx=vm.createContext({console,document,window:{addEventListener(){}},navigator:{onLine:true},location:{hash:''},TextEncoder,TextDecoder,crypto,fetch:fetcher,setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,confirm:()=>true,alert:()=>{},URL,URLSearchParams,AbortController,btoa,atob,records});
 vm.runInContext(src,ctx);const run=s=>vm.runInContext(s,ctx);
 run("openDatabase=async()=>({});getRecord=async id=>records.get(id);writeRecord=async(r,expected)=>{if((records.get(VAULT_ID)?.rev||0)!==expected)throw Error('revision');records.set(VAULT_ID,r)};header=()=>app.replaceChildren();footer=()=>{};refreshStatus=()=>{};refreshFamilyPanel=()=>{};updateReceipts=()=>{};notifyMessage=()=>{};startPeer=()=>{};renderPresence=()=>{};");
 return {run,root}
}
const a=device(),b=device(),c=device();
await a.run("publicClient.signup('testa','Alex','test-only-A-password!')");
await a.run("publicClient.createFamily('Family Alpha')");
await a.run("publicEnter('test-only-A-password!')");
assert.equal(a.run("user"),'Alex');assert.equal(a.run("names.length"),1);
a.run("pairPanel()");assert(a.root.children.length>0);
const invite=await a.run("publicClient.invite(PUBLIC_PAGE)");
await b.run("publicClient.signup('testb','Blair','test-only-B-password!')");
await b.run("publicClient.join("+JSON.stringify(invite.url)+")");
await b.run("publicEnter('test-only-B-password!')");
await c.run("publicClient.signup('testc','Alex','test-only-C-password!')");
await c.run("publicClient.createFamily('Family Beta')");
await c.run("publicEnter('test-only-C-password!')");
assert.equal(c.run("names.length"),1);
for (const d of [a,b,c])await d.run("relayContext(vaultConfig,user).then(s=>relaySession=s)");
await a.run("publicRefreshRoster(relaySession)");assert.equal(a.run("names.length"),2);

a.run("var msg=makeMessage('alpha secret','group');data.messages.push(msg)");
assert.equal(a.run("validMessage(msg)"),true);
await a.run("relayUpload(relaySession,relayAccount(relaySession))");
await b.run("relayDownload(relaySession,relayAccount(relaySession))");
await c.run("relayDownload(relaySession,relayAccount(relaySession))");
assert.equal(b.run("data.messages[0].body"),'alpha secret');
assert.equal(c.run("data.messages.length"),0);
a.run("var dm=makeMessage('private to Blair',key('Blair'));data.messages.push(dm)");
await a.run("relayUpload(relaySession,relayAccount(relaySession))");
await b.run("relayDownload(relaySession,relayAccount(relaySession))");
assert.equal(b.run("data.messages.some(m=>m.body==='private to Blair')"),true);
const sameAccount=device();
await sameAccount.run("publicClient.login('testa','test-only-A-password!')");
await sameAccount.run("publicEnter('test-only-A-password!')");
await sameAccount.run("relayContext(vaultConfig,user).then(s=>relaySession=s)");
await sameAccount.run("relayDownload(relaySession,relayAccount(relaySession))");
assert.equal(sameAccount.run("data.messages.some(m=>m.body==='alpha secret')"),true);
assert.equal(sameAccount.run("data.messages.some(m=>m.body==='private to Blair')"),true);
await a.run("save()");
a.run("resetUnlockedState();publicClient.logout();user='';publicSetNames([])");
await a.run("publicClient.login('testa','test-only-A-password!')");
await a.run("publicEnter('test-only-A-password!')");
assert.equal(a.run("data.messages.some(m=>m.body==='alpha secret')"),true);
console.log('PASS: UI account setup, dynamic family roster, encrypted local vault re-login, group and direct message synchronization, new device self-mailbox recovery, separate-family isolation');
