import worker from './combined-worker.mjs';
import {AilemPublicClient} from './client.mjs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
function dbOf(sql=''){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON;'+sql);
 class Statement{constructor(s,args=[]){this.s=s;this.args=args}bind(...args){return new Statement(this.s,args)}async run(){return sqlite.prepare(this.s).run(...this.args)}async first(){return sqlite.prepare(this.s).get(...this.args)}async all(){return{results:sqlite.prepare(this.s).all(...this.args)}}}
 const adapter={prepare:s=>new Statement(s),async batch(ss){sqlite.exec('BEGIN');try{const out=[];for(const s of ss)out.push(await s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
 return {sqlite,adapter}
}
const old=dbOf(readFileSync(new URL('../server/schema.sql',import.meta.url),'utf8')),fresh=dbOf();
const privateEnv={DB:old.adapter,ENROLLMENT_KEY:'test-only-012345678901234567890123456789'};
const fullEnv={...privateEnv,PUBLIC_DB:fresh.adapter};
const origin='https://ceydavatansever-sudo.github.io';
const health=(path,env)=>worker.fetch(new Request('https://app.invalid'+path),env).then(r=>r.json());
assert.equal((await health('/health',privateEnv)).ready,true);
assert.equal((await health('/health',privateEnv)).joinProtocol,1);
assert.deepEqual(await health('/join-info',privateEnv),{ready:false});
assert.equal((await health('/public/health',privateEnv)).error,'public-database-unbound');
assert.equal((await health('/public/health',{...privateEnv,PUBLIC_DB:old.adapter})).error,'public-database-is-private');
assert.equal(old.sqlite.prepare("SELECT count(*) n FROM sqlite_master WHERE name='accounts'").get().n,0);
assert.equal((await health('/public/health',fullEnv)).ready,true);
assert.equal(fresh.sqlite.prepare('SELECT version FROM public_schema_version').get().version,1);
const fetcher=(url,opts)=>worker.fetch(new Request(url,{...opts,headers:{...opts.headers,origin,'cf-connecting-ip':'192.0.2.11'}}),fullEnv);
const owner=new AilemPublicClient('https://app.invalid/public',fetcher),member=new AilemPublicClient('https://app.invalid/public',fetcher);
await owner.signup('founder','Test founder','test-only-founder-password!');await owner.createFamily('Pilot');
await member.signup('member','Test member','test-only-member-password!');
await member.join((await owner.invite('https://ceydavatansever-sudo.github.io/Aile/Ailem_9_0.html')).url);
assert.equal((await owner.members()).length,2);
assert.equal(old.sqlite.prepare("SELECT count(*) n FROM sqlite_master WHERE name='accounts'").get().n,0);
assert.equal(old.sqlite.prepare('SELECT count(*) n FROM family').get().n,0);
assert.equal((await health('/health',fullEnv)).ready,true);
assert.equal((await health('/public/health',fullEnv)).ready,true);
assert.equal(fresh.sqlite.prepare('SELECT count(*) n FROM accounts').get().n,2);
console.log('PASS: old 8.1 routes unchanged, missing public binding handled, private DB misbinding refused, public auto-schema, namespaced signup + family invite, database isolation');
