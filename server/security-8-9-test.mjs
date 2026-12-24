import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import legacy from './worker-8-3.mjs';
import worker from './worker-8-9.mjs';
const sql=new DatabaseSync(':memory:');
sql.exec('PRAGMA foreign_keys=ON;'+readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
class Statement{
 constructor(q,args=[]){this.q=q;this.args=args}
 bind(...args){return new Statement(this.q,args)}
 async first(){return sql.prepare(this.q).get(...this.args)}
 async all(){return {results:sql.prepare(this.q).all(...this.args)}}
 async run(){return sql.prepare(this.q).run(...this.args)}
}
const DB={prepare:q=>new Statement(q),async batch(ss){sql.exec('BEGIN');try{const rows=ss.map(s=>sql.prepare(s.q).run(...s.args));sql.exec('COMMIT');return rows}catch(e){sql.exec('ROLLBACK');throw e}}};
const now=Date.now;let clock=Date.UTC(2026,11,24,12,0,0);Date.now=()=>clock;
const b64=x=>Buffer.from(x).toString('base64'),utf=x=>new TextEncoder().encode(x),family='a'.repeat(64),roster={},keys={};
for(let i=0;i<5;i++){const n='m'+i,k=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);keys[n]=k.privateKey;roster[n]=await crypto.subtle.exportKey('jwk',k.publicKey)}
const env={DB,ENROLLMENT_KEY:'test-only-enrollment-not-for-production-89',AILEM_ACTOR_STORAGE_BYTES:'20',AILEM_FAMILY_STORAGE_BYTES:'28'};
async function request(w,path,body=null,actor=null,extras={}){
 const data=actor?{family,actor,ts:Date.now(),...body}:body;
 const raw=body===null?undefined:JSON.stringify(data),headers={'origin':'https://ceydavatansever-sudo.github.io','content-type':'application/json','cf-connecting-ip':'192.0.2.1',...extras};
 if(actor)headers['x-ailem-signature']=b64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},keys[actor],utf('AILEM-SERVER-1\n'+path+'\n'+raw)));
 const r=await w.fetch(new Request('https://example.invalid'+path,{method:body===null?'GET':'POST',headers,body:raw}),env);
 return {status:r.status,body:await r.json(),retry:r.headers.get('retry-after')}
}
let seq=1;
function part(slot,chunk,extra={}){return {recipient:slot,id:(seq++).toString(16).padStart(64,'0'),part:0,parts:1,chunk,...extra}}
const push=(w,body,actor='m0')=>request(w,'/push',body,actor);
const ledger=()=>sql.prepare('SELECT actor,bytes,chunks,packets FROM ailem_quota_actor ORDER BY actor').all().map(x=>({...x}));
function assertLedger(){
 const want=sql.prepare('SELECT p.actor,COALESCE(SUM(length(CAST(c.ciphertext AS BLOB))),0) bytes,COUNT(c.part) chunks,COUNT(DISTINCT p.seq) packets FROM packets p LEFT JOIN packet_chunks c ON c.packet_seq=p.seq GROUP BY p.actor ORDER BY p.actor').all().map(x=>({...x}));
 assert.deepEqual(ledger().filter(x=>x.packets||x.chunks||x.bytes),want);
 const bad=sql.prepare('SELECT COUNT(*) n FROM ailem_quota_packet q LEFT JOIN packets p ON p.seq=q.packet_seq WHERE p.seq IS NULL').get().n;assert.equal(bad,0)
}
try{
 // Migrate real v1-shaped old records, without altering ciphertext or inbox IDs.
 assert.equal((await request(legacy,'/register',{family,roster},null,{'x-ailem-enrollment':env.ENROLLMENT_KEY})).status,200);
 const oldA=part('m1','AAAA'),oldB=part('m1','BBBBBBBB'),oldC=part('m0','CCCC');
 assert.equal((await push(legacy,oldA)).status,200);assert.equal((await push(legacy,oldB)).status,200);assert.equal((await push(legacy,oldC,'m1')).status,200);
 const oldRows=sql.prepare('SELECT * FROM inbox ORDER BY seq').all();
 const health=await request(worker,'/health');assert.equal(health.status,200);assert.equal(health.body.securityProtocol,1);assert.equal(health.body.security.edgeRateLimit,false);assertLedger();
 assert.deepEqual(sql.prepare('SELECT * FROM inbox ORDER BY seq').all(),oldRows);
 const freshIsolate=(await import('./worker-8-9.mjs?second-isolate')).default;assert.equal((await request(freshIsolate,'/health')).body.ready,true);assertLedger();
 const listed=await request(worker,'/list',{after:0},'m1');assert.equal(listed.body.packets.length,2);
 // Each sender max 20 bytes and family max 28 bytes (tiny test limits).
 const atActorCap=part('m1','DDDDDDDD');assert.equal((await push(worker,atActorCap)).status,200);
 assert.equal((await push(worker,part('m1','EEEE'))).status,507);
 const familyCap=part('m0','FFFF');assert.equal((await push(worker,familyCap,'m1')).status,200);
 const blocked=await push(worker,part('m0','GGGG'),'m1');assert.equal(blocked.status,507);assert.equal(blocked.retry,'300');
 assert.equal((await push(worker,atActorCap)).body.complete,true,'idempotent retry at quota still works');
 assert.equal((await push(worker,{...atActorCap,chunk:'XXXXXXXX'})).status,409);
 assert.equal((await request(worker,'/list',{after:0},'m1')).status,200,'downloads remain available at quota');
 assert.equal(sql.prepare('SELECT count(*) n FROM packets WHERE ready=0').get().n,0,'empty rejected placeholders not retained');
 assertLedger();assert.equal(ledger().reduce((a,b)=>a+b.bytes,0),28);
 assert.equal((await request(worker,'/quota',{})).status,401);const usage=await request(worker,'/quota',{},'m0');assert.equal(usage.body.actor.bytes,20);assert.equal(usage.body.family.bytes,28);assert.equal(usage.body.family.byteLimit,28);
 // Concurrent actors racing for the last four bytes: only one succeeds.
 env.AILEM_ACTOR_STORAGE_BYTES='40';env.AILEM_FAMILY_STORAGE_BYTES='32';
 const race=await Promise.all([push(worker,part('m0','HHHH'),'m1'),push(worker,part('m0','IIII'),'m2')]);
 assert.deepEqual(race.map(x=>x.status).sort(),[200,507]);assertLedger();assert.equal(ledger().reduce((a,b)=>a+b.bytes,0),32);
 // Legacy rollback and manual ciphertext repair keep the same accounting.
 env.AILEM_FAMILY_STORAGE_BYTES='1000';
 const incomplete=part('m1','JJJJ',{parts:2});
 assert.equal((await push(legacy,incomplete,'m3')).body.complete,false);assertLedger();
 sql.prepare('UPDATE packet_chunks SET ciphertext=? WHERE packet_seq=(SELECT seq FROM packets WHERE packet_id=?)').run('KKKKKKKK',incomplete.id);assertLedger();
 sql.prepare('UPDATE packets SET created_at=? WHERE packet_id=?').run(clock-90000000,incomplete.id);
 const readyBefore=sql.prepare('SELECT COUNT(*) n FROM inbox').get().n;await worker.scheduled(null,env);assertLedger();
 assert.equal(sql.prepare('SELECT count(*) n FROM packets WHERE packet_id=?').get(incomplete.id).n,0);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM inbox').get().n,readyBefore);
 console.log('PASS: migration and idempotence, per-actor/family byte quota, concurrent writes, duplicate at limit, downloads preserved, rollback and expiry accounting.');

 // Strict global login counter before body authentication; fixed window resets.
 for(let i=0;i<30;i++)assert.equal((await request(worker,'/join',{family,proof:'0'.repeat(64)})).status,403);
 const limited=await request(worker,'/join',{family,proof:'0'.repeat(64)});assert.equal(limited.status,429);assert(Number(limited.retry)>0);
 assert.equal((await request(worker,'/list',{after:0},'m0')).status,200,'login flood cannot block signed reads');
 clock+=60000;assert.equal((await request(worker,'/join',{family,proof:'0'.repeat(64)})).status,403);
 // Count invalid registration, malformed credentials, and rate limit authenticated pushes per slot.
 for(let i=0;i<15;i++)assert.equal((await request(worker,'/register',{family,roster})).status,403);
 assert.equal((await request(worker,'/register',{family,roster})).status,429);
 const day=Math.floor(clock/86400000),minute=Math.floor(clock/60000);
 const setRate=(k,bucket,hits)=>sql.prepare('INSERT INTO ailem_rate(k,bucket,hits) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET bucket=excluded.bucket,hits=excluded.hits').run(k,bucket,hits);
 setRate('push:m0',minute,599);assert.equal((await push(worker,part('m1','LLLL'))).status,200);
 assert.equal((await push(worker,part('m1','MMMM'))).status,429);
 assert.equal((await push(worker,part('m0','NNNN'),'m1')).status,200);
 setRate('push-day:m0',day,5000);clock+=60000;
 const dayLimit=await push(worker,part('m1','OOOO'));assert.equal(dayLimit.status,429);assert(dayLimit.body.retryAfter>60);
 assert.equal((await request(worker,'/list',{after:0},'m0')).status,200);
 clock=(day+1)*86400000+1000;assert.equal((await push(worker,part('m1','PPPP'))).status,200);
 assertLedger();console.log('PASS: login/register brute-force counters, per-actor minute/day upload limits, reset and independent downloads.');

 // General edge limit before parsing/authentication, actor limit after auth.
 let seen=[],reject='ip:192.0.2.1';env.AILEM_EDGE_RATE={async limit({key}){seen.push(key);return {success:key!==reject}}};
 const counts=sql.prepare('SELECT COUNT(*) n FROM ailem_rate').get().n;
 assert.equal((await request(worker,'/join',{family,proof:'x'})).status,429);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM ailem_rate').get().n,counts);
 reject='actor:m0';seen=[];
 assert.equal((await request(worker,'/list',{after:0})).status,401);assert.deepEqual(seen,['ip:192.0.2.1']);
 seen=[];assert.equal((await request(worker,'/list',{after:0},'m0')).status,429);assert.deepEqual(seen,['ip:192.0.2.1','actor:m0']);
 assert.equal((await request(worker,'/list',{after:0},'m1')).status,200);
 assert.equal((await request(worker,'/health')).body.security.edgeRateLimit,true);
 delete env.AILEM_EDGE_RATE;
 console.log('PASS: edge rejection before database, actor limit only after valid signature, explicit health status.');

 // Active call record cap is an atomic guarded insert.
 await request(worker,'/call-list',{after:0},'m0');
 const signal=sql.prepare('INSERT INTO call_signals(family,actor,recipient,packet_id,ciphertext,created_at) VALUES(?,?,?,?,?,?)');
 for(let i=0;i<79;i++)signal.run(family,'m0','m1',(10000+i).toString(16).padStart(64,'0'),'AAAA',clock);
 const calls=await Promise.all([request(worker,'/call-send',{recipient:'m1',id:'1'.repeat(64),chunk:'AAAA'},'m0'),request(worker,'/call-send',{recipient:'m1',id:'2'.repeat(64),chunk:'AAAA'},'m0')]);
 assert.deepEqual(calls.map(x=>x.status).sort(),[200,429]);assert.equal(sql.prepare('SELECT COUNT(*) n FROM call_signals WHERE actor=?').get('m0').n,80);
 console.log('PASS: simultaneous call signals obey the active-record cap.');

 // Empty/very small packet spam is bounded even if byte storage is ample.
 env.AILEM_ACTOR_STORAGE_BYTES='1000000';env.AILEM_FAMILY_STORAGE_BYTES='1000000';
 const fill=sql.prepare('INSERT INTO packets(actor,recipient,packet_id,total,created_at) VALUES(?,?,?,?,?)');
 sql.exec('BEGIN');for(let i=0;i<20000;i++)fill.run('m4','m0',(20000+i).toString(16).padStart(64,'0'),1,clock);sql.exec('COMMIT');
 assert.equal((await push(worker,part('m0','QQQQ'),'m4')).status,507);assertLedger();
 console.log('PASS: small/empty record spam cannot bypass packet count quota.');
}finally{Date.now=now;sql.close()}
