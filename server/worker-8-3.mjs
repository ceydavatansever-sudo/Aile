/*
 * Ailem encrypted store-and-forward prototype.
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
  ...(origin===ORIGIN?{'access-control-allow-origin':ORIGIN,'vary':'Origin'}:{})
}});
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
  const bytes=decode64(sig);return bytes.length===64&&crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,bytes,enc.encode('AILEM-SERVER-1\n'+path+'\n'+raw));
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
async function push(db,b){
  if(!slot(b.recipient)||!hex64(b.id)||!Number.isInteger(b.part)||!Number.isInteger(b.parts)||b.parts<1||b.parts>MAX_PARTS||b.part<0||b.part>=b.parts||typeof b.chunk!=='string'||!b.chunk.length||b.chunk.length>CHUNK||!/^[A-Za-z0-9+/=]+$/.test(b.chunk))return [400,{error:'invalid-packet'}];
  // Immutable packet identity; duplicate requests are safe.
  await db.prepare('INSERT OR IGNORE INTO packets(actor,recipient,packet_id,total,created_at) VALUES(?,?,?,?,?)').bind(b.actor,b.recipient,b.id,b.parts,Date.now()).run();
  const p=await db.prepare('SELECT seq,total,ready FROM packets WHERE actor=? AND recipient=? AND packet_id=?').bind(b.actor,b.recipient,b.id).first();
  if(!p||p.total!==b.parts)return [409,{error:'packet-conflict'}];
  await db.prepare('INSERT OR IGNORE INTO packet_chunks(packet_seq,part,ciphertext) VALUES(?,?,?)').bind(p.seq,b.part,b.chunk).run();
  const c=await db.prepare('SELECT ciphertext FROM packet_chunks WHERE packet_seq=? AND part=?').bind(p.seq,b.part).first();
  if(!c||c.ciphertext!==b.chunk)return [409,{error:'chunk-conflict'}];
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
 const count=await db.prepare('SELECT count(*) n FROM call_signals WHERE family=? AND actor=?').bind(b.family,b.actor).first();
 if(count.n>=80)return [429,{error:'call-rate-limit'}];
 await db.prepare('INSERT OR IGNORE INTO call_signals(family,actor,recipient,packet_id,ciphertext,created_at) VALUES(?,?,?,?,?,?)').bind(b.family,b.actor,b.recipient,b.id,b.chunk,Date.now()).run();
 const row=await db.prepare('SELECT ciphertext FROM call_signals WHERE family=? AND actor=? AND recipient=? AND packet_id=?').bind(b.family,b.actor,b.recipient,b.id).first();
 return row?.ciphertext===b.chunk?[200,{ok:true}]:[409,{error:'call-conflict'}];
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
    if(path==='/health'&&req.method==='GET')return json({service:'ailem-relay',protocol:1,joinProtocol:1,callProtocol:1,ready:!!env.DB},200,origin);
    if(path==='/join-info'&&req.method==='GET'){
      if(!env.DB)return json({error:'database-unbound'},503,origin);
      try{const [status,result]=await joinInfo(env.DB);return json(result,status,origin)}catch{return json({error:'server-unavailable'},503,origin)}
    }
    if(req.method!=='POST'||!['/register','/push','/list','/part','/join-setup','/join','/call-send','/call-list'].includes(path))return json({error:'not-found'},404,origin);
    if(!env.DB)return json({error:'database-unbound'},503,origin);
    let raw,body;
    try{raw=await boundedText(req);body=JSON.parse(raw);if(!body||typeof body!=='object'||Array.isArray(body))throw Error('bad-body')}catch(e){return json({error:'invalid-body'},e.message==='too-large'?413:400,origin)}
    try{
      let result;
      if(path==='/register')result=await register(env.DB,env,body,req);
      else if(path==='/join')result=await joinDownload(env.DB,body);
      else{
        if(!await authenticated(env.DB,body,raw,path,req.headers.get('x-ailem-signature')||''))return json({error:'unauthorized'},401,origin);
        result=path==='/call-send'?await callSend(env.DB,body):path==='/call-list'?await callList(env.DB,body):path==='/join-setup'?await joinSetup(env.DB,body):path==='/push'?await push(env.DB,body):path==='/list'?await list(env.DB,body):await part(env.DB,body);
      }
      return json(result[1],result[0],origin);
    }catch{return json({error:'server-unavailable'},503,origin)}
  },
  // Only unfinished uploads expire. Successfully published packets remain available.
  async scheduled(_controller,env){
    if(env.DB){await env.DB.prepare('DELETE FROM packets WHERE ready=0 AND created_at<?').bind(Date.now()-86400000).run();await callTable(env.DB);}
  }
};
