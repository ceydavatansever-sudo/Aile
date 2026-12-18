import worker from './worker.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const sqlite=new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON;'+readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
class Statement{constructor(sql,args=[]){this.sql=sql;this.args=args}bind(...args){return new Statement(this.sql,args)}async run(){return sqlite.prepare(this.sql).run(...this.args)}async first(){return sqlite.prepare(this.sql).get(...this.args)}async all(){return {results:sqlite.prepare(this.sql).all(...this.args)}}}
const DB={prepare:sql=>new Statement(sql),async batch(ss){sqlite.exec('BEGIN');try{const out=[];for(const s of ss)out.push(await s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
const ENV={DB,ENROLLMENT_KEY:'unit-test-only-012345678901234567890123'};
const keys={},roster={};
for(let i=0;i<5;i++){const n='m'+i;keys[n]=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);roster[n]=await crypto.subtle.exportKey('jwk',keys[n].publicKey)}
const family='a'.repeat(64),enc=new TextEncoder();
async function send(path,body,actor,opts={}){
 let raw=JSON.stringify(body),signature='';
 if(actor)signature=Buffer.from(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},keys[actor].privateKey,enc.encode('AILEM-SERVER-1\n'+path+'\n'+raw))).toString('base64');
 if(opts.tamper)raw=raw.replace('m1','m2');
 const r=await worker.fetch(new Request('https://relay.invalid'+path,{method:'POST',headers:{'Content-Type':'application/json','x-ailem-signature':signature,'x-ailem-enrollment':opts.enrollment||''},body:raw}),ENV);
 return {status:r.status,body:await r.json()}
}
const req=(actor,extra)=>({family,actor,ts:Date.now(),...extra});
assert.equal((await send('/register',{family,roster},null)).status,403);
assert.equal((await send('/register',{family,roster},null,{enrollment:ENV.ENROLLMENT_KEY})).status,200);
assert.equal((await send('/register',{family:'b'.repeat(64),roster},null,{enrollment:ENV.ENROLLMENT_KEY})).status,409);
const id='c'.repeat(64),id2='d'.repeat(64);
let p=await send('/push',req('m0',{recipient:'m1',id,parts:2,part:0,chunk:'AAAA'}),'m0');assert.equal(p.status,200);assert.equal(p.body.complete,false);
p=await send('/push',req('m0',{recipient:'m1',id:id2,parts:1,part:0,chunk:'CCCC'}),'m0');assert.equal(p.body.complete,true);
let list=await send('/list',req('m1',{after:0}),'m1');assert.equal(list.body.packets.length,1);assert.equal(list.body.packets[0].id,id2);const cursor=list.body.packets[0].seq;
assert.equal((await send('/push',req('m0',{recipient:'m1',id,parts:2,part:0,chunk:'BBBB'}),'m0')).status,409);
assert.equal((await send('/push',req('m0',{recipient:'m1',id,parts:2,part:1,chunk:'BBBB'}),'m0')).body.complete,true);
list=await send('/list',req('m1',{after:cursor}),'m1');assert.equal(list.body.packets.length,1);assert.equal(list.body.packets[0].id,id);const seq=list.body.packets[0].seq;
assert.equal((await send('/part',req('m1',{seq,part:0}),'m1')).body.chunk,'AAAA');
assert.equal((await send('/part',req('m2',{seq,part:0}),'m2')).status,404);
assert.equal((await send('/list',req('m2',{after:0}),'m2')).body.packets.length,0);
assert.equal((await send('/list',req('m1',{after:0}),'m0')).status,401);
assert.equal((await send('/list',req('m1',{after:0}),'m1',{tamper:true})).status,401);
assert.equal((await send('/push',req('m0',{recipient:'m1',id,parts:2,part:1,chunk:'BBBB'}),'m0')).body.complete,true);
assert.equal((await send('/list',req('m1',{after:seq}),'m1')).body.packets.length,0);
console.log('PASS: one-family enrollment, signature enforcement, private mailbox isolation, out-of-order completion, chunk retries, tampering, persistence cursor.');
