/*
 * Ailem 8.9 encrypted store-and-forward relay; backward compatible API v1.
 * Do not publish the client until registration and cross-device tests are complete.
 * Server holds only public signing keys, opaque routing IDs and ciphertext chunks.
 */
const ORIGIN = 'https://ceydavatansever-sudo.github.io';
const enc = new TextEncoder();
const decoder = new TextDecoder('utf-8', {fatal:true});
const MAX_BODY = 512 * 1024, CHUNK = 350000, MAX_PARTS = 48;
const slots = ['m0','m1','m2','m3','m4'];
const hex64 = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const b64url = x => typeof x === 'string' && /^[A-Za-z0-9_-]{43}$/.test(x);
const b64 = x => typeof x === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(x);
const slot = v => slots.includes(v);
const decode64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const same = (a,b) => {if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0};
const json = (obj,status=200,origin='') => new Response(JSON.stringify(obj),{status,headers:{
  'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',
  ...(Number.isInteger(obj.retryAfter)?{'retry-after':String(obj.retryAfter)}:{}),
  ...(origin===ORIGIN?{'access-control-allow-origin':ORIGIN,'vary':'Origin'}:{})
}});
// Fixed-size SQL state. Single-statement quota checks and accounting triggers
// are serialized by D1/SQLite; no read-then-write quota race. The migration
// runs once per database, in a batch transaction, without deleting messages.
const MIB=1024*1024, DEFAULT_ACTOR_BYTES=100*MIB, DEFAULT_FAMILY_BYTES=300*MIB;
const MAX_ACTOR_RECORDS=20000, MAX_FAMILY_RECORDS=60000;
const quotaInit=new WeakMap();
const QUOTA_SCHEMA=[
 "CREATE TABLE IF NOT EXISTS ailem_quota_meta (version INTEGER PRIMARY KEY CHECK(version=1))",
 "CREATE TABLE IF NOT EXISTS ailem_quota_actor (actor TEXT PRIMARY KEY, bytes INTEGER NOT NULL DEFAULT 0 CHECK(bytes>=0), chunks INTEGER NOT NULL DEFAULT 0 CHECK(chunks>=0), packets INTEGER NOT NULL DEFAULT 0 CHECK(packets>=0))",
 "CREATE TABLE IF NOT EXISTS ailem_quota_packet (packet_seq INTEGER PRIMARY KEY, actor TEXT NOT NULL, bytes INTEGER NOT NULL DEFAULT 0 CHECK(bytes>=0), chunks INTEGER NOT NULL DEFAULT 0 CHECK(chunks>=0))",
 "CREATE TABLE IF NOT EXISTS ailem_rate (k TEXT PRIMARY KEY, bucket INTEGER NOT NULL, hits INTEGER NOT NULL CHECK(hits>0))",
 "INSERT INTO ailem_quota_packet(packet_seq,actor,bytes,chunks) SELECT p.seq,p.actor,COALESCE(SUM(length(CAST(c.ciphertext AS BLOB))),0),COUNT(c.part) FROM packets p LEFT JOIN packet_chunks c ON c.packet_seq=p.seq WHERE NOT EXISTS(SELECT 1 FROM ailem_quota_meta WHERE version=1) GROUP BY p.seq",
 "INSERT INTO ailem_quota_actor(actor,bytes,chunks,packets) SELECT actor,SUM(bytes),SUM(chunks),COUNT(*) FROM ailem_quota_packet WHERE NOT EXISTS(SELECT 1 FROM ailem_quota_meta WHERE version=1) GROUP BY actor",
 "CREATE TRIGGER IF NOT EXISTS ailem_quota_packet_insert AFTER INSERT ON packets BEGIN INSERT INTO ailem_quota_packet(packet_seq,actor) VALUES(NEW.seq,NEW.actor); INSERT INTO ailem_quota_actor(actor,packets) VALUES(NEW.actor,1) ON CONFLICT(actor) DO UPDATE SET packets=packets+1; END",
 "CREATE TRIGGER IF NOT EXISTS ailem_quota_packet_delete AFTER DELETE ON packets BEGIN UPDATE ailem_quota_actor SET packets=packets-1 WHERE actor=OLD.actor; DELETE FROM ailem_quota_packet WHERE packet_seq=OLD.seq; END",
 "CREATE TRIGGER IF NOT EXISTS ailem_quota_chunk_insert AFTER INSERT ON packet_chunks BEGIN UPDATE ailem_quota_actor SET bytes=bytes+length(CAST(NEW.ciphertext AS BLOB)),chunks=chunks+1 WHERE actor=(SELECT actor FROM ailem_quota_packet WHERE packet_seq=NEW.packet_seq); UPDATE ailem_quota_packet SET bytes=bytes+length(CAST(NEW.ciphertext AS BLOB)),chunks=chunks+1 WHERE packet_seq=NEW.packet_seq; END",
 "CREATE TRIGGER IF NOT EXISTS ailem_quota_chunk_delete AFTER DELETE ON packet_chunks BEGIN UPDATE ailem_quota_actor SET bytes=bytes-length(CAST(OLD.ciphertext AS BLOB)),chunks=chunks-1 WHERE actor=(SELECT actor FROM ailem_quota_packet WHERE packet_seq=OLD.packet_seq); UPDATE ailem_quota_packet SET bytes=bytes-length(CAST(OLD.ciphertext AS BLOB)),chunks=chunks-1 WHERE packet_seq=OLD.packet_seq; END",
 "CREATE TRIGGER IF NOT EXISTS ailem_quota_chunk_update AFTER UPDATE OF ciphertext ON packet_chunks BEGIN UPDATE ailem_quota_actor SET bytes=bytes+length(CAST(NEW.ciphertext AS BLOB))-length(CAST(OLD.ciphertext AS BLOB)) WHERE actor=(SELECT actor FROM ailem_quota_packet WHERE packet_seq=NEW.packet_seq); UPDATE ailem_quota_packet SET bytes=bytes+length(CAST(NEW.ciphertext AS BLOB))-length(CAST(OLD.ciphertext AS BLOB)) WHERE packet_seq=NEW.packet_seq; END",
 "CREATE TRIGGER IF NOT EXISTS ailem_quota_actor_immutable BEFORE UPDATE OF actor ON packets WHEN NEW.actor<>OLD.actor BEGIN SELECT RAISE(ABORT,'immutable packet actor'); END",
 "CREATE TRIGGER IF NOT EXISTS ailem_quota_part_immutable BEFORE UPDATE OF packet_seq,part ON packet_chunks WHEN NEW.packet_seq<>OLD.packet_seq OR NEW.part<>OLD.part BEGIN SELECT RAISE(ABORT,'immutable packet part'); END",
 "INSERT OR IGNORE INTO ailem_quota_meta(version) VALUES(1)"
];
async function ensureSecurity(db){
 let task=quotaInit.get(db);if(task)return task;
 task=(async()=>{
  const table=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ailem_quota_meta'").first();
  if(table&&await db.prepare('SELECT version FROM ailem_quota_meta WHERE version=1').first())return;
  await db.batch(QUOTA_SCHEMA.map(sql=>db.prepare(sql)))
 })();quotaInit.set(db,task);
 try{await task}catch(e){quotaInit.delete(db);throw e}
}
function storageLimits(env){
 function limit(value,fallback){if(value===undefined||value==='')return fallback;const n=Number(value);if(!Number.isSafeInteger(n)||n<1||n>9*1024*MIB)throw Error('invalid-quota-config');return n}
 const family=limit(env.AILEM_FAMILY_STORAGE_BYTES,DEFAULT_FAMILY_BYTES),actor=Math.min(family,limit(env.AILEM_ACTOR_STORAGE_BYTES,DEFAULT_ACTOR_BYTES));
 return {actor,family};
}
function edgeBound(env){return typeof env.AILEM_EDGE_RATE?.limit==='function'}
async function edgeAllowed(env,key){
 // Optional edge binding protects before DB/crypto. Without it, the D1
 // sensitive-route counters and write quotas are still enforced; health
 // explicitly reports that broad traffic protection is not configured.
 if(!edgeBound(env))return true;
 const r=await env.AILEM_EDGE_RATE.limit({key});return r?.success===true
}
function edgeClient(req){const ip=req.headers.get('cf-connecting-ip')||'';return /^[0-9a-fA-F:.]{1,64}$/.test(ip)?ip:'unknown'}
const rateLimited=(seconds=60)=>[429,{error:'rate-limited',retryAfter:Math.max(1,Math.min(86400,seconds))}];
async function fixedRate(db,k,limit,period,now=Date.now()){
 const bucket=Math.floor(now/period),retry=Math.ceil(((bucket+1)*period-now)/1000);
 // One row per finite route/account key; rejected requests do not increment.
 const row=await db.prepare("INSERT INTO ailem_rate(k,bucket,hits) VALUES(?,?,1) ON CONFLICT(k) DO UPDATE SET bucket=excluded.bucket,hits=CASE WHEN ailem_rate.bucket=excluded.bucket THEN ailem_rate.hits+1 ELSE 1 END WHERE ailem_rate.bucket<excluded.bucket OR (ailem_rate.bucket=excluded.bucket AND ailem_rate.hits<?) RETURNING hits").bind(k,bucket,limit).first();
 return row?null:rateLimited(retry)
}
const storageFull=()=>[507,{error:'storage-quota',retryAfter:300}];
async function quotaInfo(db,actor,limits){
 const own=await db.prepare('SELECT bytes,chunks,packets FROM ailem_quota_actor WHERE actor=?').bind(actor).first();
 const all=await db.prepare('SELECT COALESCE(SUM(bytes),0) bytes,COALESCE(SUM(chunks),0) chunks,COALESCE(SUM(packets),0) packets FROM ailem_quota_actor').first();
 return [200,{actor:{bytes:own?.bytes||0,chunks:own?.chunks||0,packets:own?.packets||0,byteLimit:limits.actor,recordLimit:MAX_ACTOR_RECORDS},family:{...all,byteLimit:limits.family,recordLimit:MAX_FAMILY_RECORDS}}]
}
async function boundedText(req){
  if(Number(req.headers.get('content-length')||0)>MAX_BODY)throw new Error('too-large');
  if(!req.body)throw new Error('bad-body');
  const reader=req.body.getReader();let n=0,chunks=[];
  try{while(true){let r=await reader.read();if(r.done)break;n+=r.value.length;if(n>MAX_BODY){await reader.cancel();throw new Error('too-large')}chunks.push(r.value)}}finally{reader.releaseLock()}
  const all=new Uint8Array(n);let offset=0;for(const c of chunks){all.set(c,offset);offset+=c.length}return decoder.decode(all);
}
function publicJwk(v){
  return v && v.kty==='EC' && v.crv==='P-256' && b64url(v.x) && b64url(v.y) && !('d' in v)
    ? {kty:'EC',crv:'P-256',x:v.x,y:v.y,ext:true} : null;
}
async function rosterOf(value){
  if(!value||Object.keys(value).length!==slots.length)return null;
  const result={};const coordinates=new Set();
  for(const s of slots){const p=publicJwk(value[s]);if(!p)return null;const k=p.x+'.'+p.y;if(coordinates.has(k))return null;coordinates.add(k);await crypto.subtle.importKey('jwk',p,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);result[s]=p}return result;
}
async function authenticated(db, body, raw, path, sig){
  if(!hex64(body.family)||!slot(body.actor)||!Number.isSafeInteger(body.ts)||Math.abs(Date.now()-body.ts)>300000||!b64(sig)||sig.length>100)return false;
  const f=await db.prepare('SELECT roster_json FROM family WHERE singleton=1 AND family_id=?').bind(body.family).first();
  if(!f)return false;
  const pub=publicJwk(JSON.parse(f.roster_json)[body.actor]);if(!pub)return false;
  const key=await crypto.subtle.importKey('jwk',pub,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  let bytes;try{bytes=decode64(sig)}catch{return false}return bytes.length===64&&crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,bytes,enc.encode('AILEM-SERVER-1\n'+path+'\n'+raw));
}
async function register(db, env, body, req){
  const credential = req.headers.get('x-ailem-enrollment') || '';
  if(!env.ENROLLMENT_KEY||env.ENROLLMENT_KEY.length<32||!same(credential,env.ENROLLMENT_KEY))return [403,{error:'enrollment-denied'}];
  if(!hex64(body.family))return [400,{error:'invalid-family'}];
  let roster;try{roster=await rosterOf(body.roster)}catch{return [400,{error:'invalid-roster'}]}
  if(!roster)return [400,{error:'invalid-roster'}];
  const encoded=JSON.stringify(roster);
  await db.prepare('INSERT OR IGNORE INTO family(singleton,family_id,roster_json,created_at) VALUES(1,?,?,?)').bind(body.family,encoded,Date.now()).run();
  const f=await db.prepare('SELECT family_id,roster_json FROM family WHERE singleton=1').first();
  return f&&f.family_id===body.family&&f.roster_json===encoded?[200,{ok:true}]:[409,{error:'already-enrolled'}];
}
async function push(db,b,limits){
  if(!slot(b.recipient)||!hex64(b.id)||!Number.isInteger(b.part)||!Number.isInteger(b.parts)||b.parts<1||b.parts>MAX_PARTS||b.part<0||b.part>=b.parts||typeof b.chunk!=='string'||!b.chunk.length||b.chunk.length>CHUNK||!/^[A-Za-z0-9+/=]+$/.test(b.chunk))return [400,{error:'invalid-packet'}];
  // Immutable packet identity; duplicate requests are safe.
  await db.prepare('INSERT OR IGNORE INTO packets(actor,recipient,packet_id,total,created_at) SELECT ?,?,?,?,? WHERE COALESCE((SELECT packets FROM ailem_quota_actor WHERE actor=?),0)<? AND COALESCE((SELECT SUM(packets) FROM ailem_quota_actor),0)<?').bind(b.actor,b.recipient,b.id,b.parts,Date.now(),b.actor,MAX_ACTOR_RECORDS,MAX_FAMILY_RECORDS).run();
  const p=await db.prepare('SELECT seq,total,ready FROM packets WHERE actor=? AND recipient=? AND packet_id=?').bind(b.actor,b.recipient,b.id).first();
  if(!p)return storageFull();
  if(p.total!==b.parts)return [409,{error:'packet-conflict'}];
  const bytes=b.chunk.length; // Server accepted ASCII base64 only.
  await db.prepare('INSERT OR IGNORE INTO packet_chunks(packet_seq,part,ciphertext) SELECT ?,?,? WHERE COALESCE((SELECT bytes FROM ailem_quota_actor WHERE actor=?),0)+?<=? AND COALESCE((SELECT SUM(bytes) FROM ailem_quota_actor),0)+?<=? AND COALESCE((SELECT chunks FROM ailem_quota_actor WHERE actor=?),0)<? AND COALESCE((SELECT SUM(chunks) FROM ailem_quota_actor),0)<?').bind(p.seq,b.part,b.chunk,b.actor,bytes,limits.actor,bytes,limits.family,b.actor,MAX_ACTOR_RECORDS,MAX_FAMILY_RECORDS).run();
  const c=await db.prepare('SELECT ciphertext FROM packet_chunks WHERE packet_seq=? AND part=?').bind(p.seq,b.part).first();
  if(!c){
   // Discard only an unpublished empty placeholder; never completed messages
   // or partial uploads with existing ciphertext.
   await db.prepare('DELETE FROM packets WHERE seq=? AND ready=0 AND NOT EXISTS(SELECT 1 FROM packet_chunks WHERE packet_seq=?)').bind(p.seq,p.seq).run();
   return storageFull()
  }
  if(c.ciphertext!==b.chunk)return [409,{error:'chunk-conflict'}];
  await db.batch([
    db.prepare('UPDATE packets SET ready=1 WHERE seq=? AND ready=0 AND (SELECT COUNT(*) FROM packet_chunks WHERE packet_seq=?)=total').bind(p.seq,p.seq),
    db.prepare('INSERT OR IGNORE INTO inbox(recipient,packet_seq) SELECT recipient,seq FROM packets WHERE seq=? AND ready=1').bind(p.seq)
  ]);
  const published=await db.prepare('SELECT seq FROM inbox WHERE packet_seq=?').bind(p.seq).first();
  return [200,{ok:true,complete:!!published}];
}
async function list(db,b){
  if(!Number.isSafeInteger(b.after)||b.after<0)return [400,{error:'invalid-cursor'}];
  const {results}=await db.prepare('SELECT i.seq,p.actor,p.packet_id,p.total FROM inbox i JOIN packets p ON i.packet_seq=p.seq WHERE i.recipient=? AND i.seq>? ORDER BY i.seq LIMIT 30').bind(b.actor,b.after).all();
  return [200,{packets:results.map(p=>({seq:p.seq,actor:p.actor,id:p.packet_id,parts:p.total}))}];
}
async function part(db,b){
  if(!Number.isSafeInteger(b.seq)||b.seq<1||!Number.isInteger(b.part)||b.part<0||b.part>=MAX_PARTS)return [400,{error:'invalid-part'}];
  const row=await db.prepare('SELECT c.ciphertext FROM inbox i JOIN packet_chunks c ON i.packet_seq=c.packet_seq WHERE i.recipient=? AND i.seq=? AND c.part=?').bind(b.actor,b.seq,b.part).first();
  return row?[200,{chunk:row.ciphertext}]:[404,{error:'packet-not-found'}];
}
// Password-only onboarding: only an authenticated enrolled member may initialize
// the write-once encrypted family-key bundle. The server stores a hash of a
// password-derived download token, not the password or plaintext private keys.
const JOIN_SCHEMA = `CREATE TABLE IF NOT EXISTS join_bundle (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 family_id TEXT NOT NULL,
 salt TEXT NOT NULL,
 proof_hash TEXT NOT NULL,
 iv TEXT NOT NULL,
 ciphertext TEXT NOT NULL,
 created_at INTEGER NOT NULL
)`;
const hashHex=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
const fixedB64=(s,n)=>{try{return typeof s==='string'&&b64(s)&&decode64(s).length===n}catch{return false}};
async function getJoin(db){
 const table=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='join_bundle'").first();
 if(!table)return null;
 return await db.prepare('SELECT family_id,salt,proof_hash,iv,ciphertext FROM join_bundle WHERE singleton=1').first();
}
async function joinSetup(db,b){
 if(!fixedB64(b.salt,16)||!hex64(b.proofHash)||!fixedB64(b.iv,12)||typeof b.ct!=='string'||b.ct.length<64||b.ct.length>40000||!b64(b.ct))return [400,{error:'invalid-join-bundle'}];
 await db.prepare(JOIN_SCHEMA).run();
 await db.prepare('INSERT OR IGNORE INTO join_bundle(singleton,family_id,salt,proof_hash,iv,ciphertext,created_at) VALUES(1,?,?,?,?,?,?)').bind(b.family,b.salt,b.proofHash,b.iv,b.ct,Date.now()).run();
 const row=await getJoin(db);
 return row&&row.family_id===b.family&&row.salt===b.salt&&row.proof_hash===b.proofHash&&row.iv===b.iv&&row.ciphertext===b.ct?[200,{ok:true}]:[409,{error:'join-already-configured'}];
}
async function joinInfo(db){
 const row=await getJoin(db);
 return [200,row?{ready:true,family:row.family_id,salt:row.salt,kdf:600000}:{ready:false}];
}
async function joinDownload(db,b){
 if(!hex64(b.family)||!hex64(b.proof))return [403,{error:'join-denied'}];
 const row=await getJoin(db);
 if(!row||b.family!==row.family_id||!same(await hashHex(b.proof),row.proof_hash))return [403,{error:'join-denied'}];
 return [200,{family:row.family_id,salt:row.salt,iv:row.iv,ct:row.ciphertext}];
}

// Isolated, short-lived call signalling; no SDP or media is stored in clear text.
// Old message and onboarding endpoints are unchanged.
const CALL_TTL=180000,CALL_LIMIT=65536;
const CALL_SCHEMA=[
 "CREATE TABLE IF NOT EXISTS call_signals (seq INTEGER PRIMARY KEY AUTOINCREMENT, family TEXT NOT NULL, actor TEXT NOT NULL, recipient TEXT NOT NULL, packet_id TEXT NOT NULL, ciphertext TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(family,actor,recipient,packet_id))",
 "CREATE INDEX IF NOT EXISTS call_signals_inbox ON call_signals(family,recipient,seq)",
 "CREATE INDEX IF NOT EXISTS call_signals_expiry ON call_signals(created_at)"
];
async function callTable(db){
 for(const sql of CALL_SCHEMA)await db.prepare(sql).run();
 await db.prepare('DELETE FROM call_signals WHERE created_at<?').bind(Date.now()-CALL_TTL).run();
}
async function callSend(db,b){
 if(!slot(b.recipient)||b.recipient===b.actor||!hex64(b.id)||!b64(b.chunk)||b.chunk.length>CALL_LIMIT)return [400,{error:'invalid-call-signal'}];
 await callTable(db);
 const old=await db.prepare('SELECT ciphertext FROM call_signals WHERE family=? AND actor=? AND recipient=? AND packet_id=?').bind(b.family,b.actor,b.recipient,b.id).first();
 if(old)return old.ciphertext===b.chunk?[200,{ok:true}]:[409,{error:'call-conflict'}];
 await db.prepare('INSERT OR IGNORE INTO call_signals(family,actor,recipient,packet_id,ciphertext,created_at) SELECT ?,?,?,?,?,? WHERE (SELECT count(*) FROM call_signals WHERE family=? AND actor=?)<80').bind(b.family,b.actor,b.recipient,b.id,b.chunk,Date.now(),b.family,b.actor).run();
 const row=await db.prepare('SELECT ciphertext FROM call_signals WHERE family=? AND actor=? AND recipient=? AND packet_id=?').bind(b.family,b.actor,b.recipient,b.id).first();
 return !row?[429,{error:'call-rate-limit',retryAfter:60}]:row.ciphertext===b.chunk?[200,{ok:true}]:[409,{error:'call-conflict'}];
}
async function callList(db,b){
 if(!Number.isSafeInteger(b.after)||b.after<0)return [400,{error:'invalid-cursor'}];
 await callTable(db);
 const {results}=await db.prepare('SELECT seq,actor,packet_id id,ciphertext chunk FROM call_signals WHERE family=? AND recipient=? AND seq>? ORDER BY seq LIMIT 30').bind(b.family,b.actor,b.after).all();
 return [200,{signals:results}];
}

export default {
  async fetch(req,env){
    const origin=req.headers.get('origin')||'',path=new URL(req.url).pathname;
    if(origin&&origin!==ORIGIN)return json({error:'origin-denied'},403);
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{'access-control-allow-origin':ORIGIN,'access-control-allow-methods':'POST, GET, OPTIONS','access-control-allow-headers':'content-type,x-ailem-signature,x-ailem-enrollment','access-control-max-age':'600','vary':'Origin'}});
    if(path==='/health'&&req.method==='GET'){
      if(!env.DB)return json({service:'ailem-relay',protocol:1,joinProtocol:1,callProtocol:1,ready:false},200,origin);
      try{await ensureSecurity(env.DB);storageLimits(env);return json({service:'ailem-relay',protocol:1,joinProtocol:1,callProtocol:1,securityProtocol:1,ready:true,security:{storageQuota:true,sensitiveRateLimit:true,edgeRateLimit:edgeBound(env)}},200,origin)}
      catch{return json({service:'ailem-relay',protocol:1,joinProtocol:1,callProtocol:1,ready:false,error:'security-migration-required'},503,origin)}
    }
    const isInfo=path==='/join-info'&&req.method==='GET';
    if(!isInfo&&(req.method!=='POST'||!['/register','/push','/list','/part','/join-setup','/join','/call-send','/call-list','/quota'].includes(path)))return json({error:'not-found'},404,origin);
    if(!env.DB)return json({error:'database-unbound'},503,origin);
    const db=env.DB;
    const respond=r=>json(r[1],r[0],origin);
    try{
      if(!await edgeAllowed(env,'ip:'+edgeClient(req)))return respond(rateLimited());
      await ensureSecurity(db);
      // Strict global, bounded sensitive-route counters: untrusted request
      // fields never create counter keys. Existing signed traffic is separate.
      let denied=null;
      if(isInfo)denied=await fixedRate(db,'join-info',120,60000);
      else if(path==='/join')denied=await fixedRate(db,'join',30,60000);
      else if(path==='/register')denied=await fixedRate(db,'register',15,60000);
      if(denied)return respond(denied);
      if(isInfo)return respond(await joinInfo(db));
      let raw,body;
      try{raw=await boundedText(req);body=JSON.parse(raw);if(!body||typeof body!=='object'||Array.isArray(body))throw Error('bad-body')}catch(e){return json({error:'invalid-body'},e.message==='too-large'?413:400,origin)}
      let result;
      if(path==='/register')result=await register(db,env,body,req);
      else if(path==='/join')result=await joinDownload(db,body);
      else{
        if(!await authenticated(db,body,raw,path,req.headers.get('x-ailem-signature')||''))return json({error:'unauthorized'},401,origin);
        if(!await edgeAllowed(env,'actor:'+body.actor))return respond(rateLimited());
        if(path==='/push'){
          denied=await fixedRate(db,'push:'+body.actor,600,60000)||await fixedRate(db,'push-day:'+body.actor,5000,86400000);
          if(denied)return respond(denied);
          result=await push(db,body,storageLimits(env))
        }else if(path==='/join-setup'){
          denied=await fixedRate(db,'join-setup:'+body.actor,6,60000);if(denied)return respond(denied);
          result=await joinSetup(db,body)
        }else if(path==='/call-send'){
          denied=await fixedRate(db,'call-send:'+body.actor,90,60000);if(denied)return respond(denied);
          result=await callSend(db,body)
        }else if(path==='/quota')result=await quotaInfo(db,body.actor,storageLimits(env));
        else result=path==='/call-list'?await callList(db,body):path==='/list'?await list(db,body):await part(db,body)
      }
      return respond(result);
    }catch{return json({error:'server-unavailable'},503,origin)}
  },
  // Only unfinished uploads expire. Successfully published packets remain available.
  async scheduled(_controller,env){
    if(env.DB){await ensureSecurity(env.DB);await env.DB.prepare('DELETE FROM packets WHERE ready=0 AND created_at<?').bind(Date.now()-86400000).run();await callTable(env.DB);}
  }
};
