// Ailem combined Worker: private 8.1 mounted at /, multi-family pilot at /public/.
// Bind DB to the EXISTING private database, PUBLIC_DB to a NEW separate database.
// Never publish public signups broadly until live testing, abuse controls and review.
const privateWorker=(()=>{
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

return {
  async fetch(req,env){
    const origin=req.headers.get('origin')||'',path=new URL(req.url).pathname;
    if(origin&&origin!==ORIGIN)return json({error:'origin-denied'},403);
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{'access-control-allow-origin':ORIGIN,'access-control-allow-methods':'POST, GET, OPTIONS','access-control-allow-headers':'content-type,x-ailem-signature,x-ailem-enrollment','access-control-max-age':'600','vary':'Origin'}});
    if(path==='/health'&&req.method==='GET')return json({service:'ailem-relay',protocol:1,joinProtocol:1,ready:!!env.DB},200,origin);
    if(path==='/join-info'&&req.method==='GET'){
      if(!env.DB)return json({error:'database-unbound'},503,origin);
      try{const [status,result]=await joinInfo(env.DB);return json(result,status,origin)}catch{return json({error:'server-unavailable'},503,origin)}
    }
    if(req.method!=='POST'||!['/register','/push','/list','/part','/join-setup','/join'].includes(path))return json({error:'not-found'},404,origin);
    if(!env.DB)return json({error:'database-unbound'},503,origin);
    let raw,body;
    try{raw=await boundedText(req);body=JSON.parse(raw);if(!body||typeof body!=='object'||Array.isArray(body))throw Error('bad-body')}catch(e){return json({error:'invalid-body'},e.message==='too-large'?413:400,origin)}
    try{
      let result;
      if(path==='/register')result=await register(env.DB,env,body,req);
      else if(path==='/join')result=await joinDownload(env.DB,body);
      else{
        if(!await authenticated(env.DB,body,raw,path,req.headers.get('x-ailem-signature')||''))return json({error:'unauthorized'},401,origin);
        result=path==='/join-setup'?await joinSetup(env.DB,body):path==='/push'?await push(env.DB,body):path==='/list'?await list(env.DB,body):await part(env.DB,body);
      }
      return json(result[1],result[0],origin);
    }catch{return json({error:'server-unavailable'},503,origin)}
  },
  // Only unfinished uploads expire. Successfully published packets remain available.
  async scheduled(_controller,env){
    if(env.DB)await env.DB.prepare('DELETE FROM packets WHERE ready=0 AND created_at<?').bind(Date.now()-86400000).run();
  }
};

})();
const publicWorker=(()=>{
// Ailem multi-family pilot. Use a separate D1 database. Do not overwrite the private family relay.
const ORIGIN='https://ceydavatansever-sudo.github.io';
const ENC=new TextEncoder(),DEC=new TextDecoder('utf-8',{fatal:true});
const CHUNK=350000,MAX_PARTS=48,MAX_BODY=512*1024,MAX_MEMBERS=30,MAX_ACCOUNTS=1000;
const hex64=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const actorOK=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9_-]{2,31}$/.test(s)&&!['__proto__','constructor','prototype','group'].includes(s);
const displayOK=s=>typeof s==='string'&&s===s.trim()&&s.length>=1&&s.length<=40&&/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(s)&&!['group','constructor','prototype','__proto__'].includes(s.toLowerCase());
const b64=s=>typeof s==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(s);
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const size=(s,n)=>{try{return b64(s)&&decode(s).length===n}catch{return false}};
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',ENC.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const same=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0};
const packetOK=b=>size(b.iv,12)&&typeof b.ct==='string'&&b.ct.length>=64&&b.ct.length<=40000&&b64(b.ct);
function publicJwk(x){return x?.kty==='EC'&&x.crv==='P-256'&&!('d'in x)&&typeof x.x==='string'&&typeof x.y==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x.x)&&/^[A-Za-z0-9_-]{43}$/.test(x.y)?{kty:'EC',crv:'P-256',x:x.x,y:x.y,ext:true}:null}
const json=(o,status,origin)=>new Response(JSON.stringify(o),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...(origin===ORIGIN?{'access-control-allow-origin':ORIGIN,'vary':'Origin'}:{})}});
async function read(req){
 if(Number(req.headers.get('content-length')||0)>MAX_BODY||!req.body)throw Error('bad-body');
 const rd=req.body.getReader(),cs=[];let n=0;
 try{for(;;){const r=await rd.read();if(r.done)break;n+=r.value.length;if(n>MAX_BODY){await rd.cancel();throw Error('bad-body')}cs.push(r.value)}}finally{rd.releaseLock()}
 const out=new Uint8Array(n);let p=0;for(const c of cs){out.set(c,p);p+=c.length}const raw=DEC.decode(out),body=JSON.parse(raw);if(!body||typeof body!=='object'||Array.isArray(body))throw Error('bad-body');return {raw,body}
}
async function verify(jwk,b,raw,path,signature){
 if(!actorOK(b.actor)||!Number.isSafeInteger(b.ts)||Math.abs(Date.now()-b.ts)>300000||!size(signature,64))return false;
 const pub=publicJwk(jwk);if(!pub)return false;
 try{const key=await crypto.subtle.importKey('jwk',pub,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);return crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,decode(signature),ENC.encode('AILEM-PUBLIC-1\n'+path+'\n'+raw))}catch{return false}
}
const account=(db,actor)=>db.prepare('SELECT * FROM accounts WHERE actor=?').bind(actor).first();
const familyOf=(db,id)=>db.prepare('SELECT family_id,title,owner,created_at FROM families WHERE family_id=?').bind(id).first();
function err(code){return {error:code}}
async function rate(db,req,limit,window,kind,subject=''){
 // IP is not stored in plaintext. Daily/hourly buckets are short-lived.
 const ip=req.headers.get('cf-connecting-ip')||'unknown';
 const bucket=await hash(kind+'|'+Math.floor(Date.now()/window)+'|'+ip+'|'+subject);
 await db.prepare('DELETE FROM signup_limits WHERE expires_at<?').bind(Date.now()).run();
 await db.prepare('INSERT INTO signup_limits(bucket,count,expires_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 WHERE count<?').bind(bucket,Date.now()+window,limit+1).run();
 const row=await db.prepare('SELECT count FROM signup_limits WHERE bucket=?').bind(bucket).first();return row.count<=limit
}
async function signup(db,b,raw,path,sig,req){
 const pub=publicJwk(b.publicKey);
 if(!pub||!actorOK(b.actor)||!displayOK(b.name)||!size(b.salt,16)||!hex64(b.proofHash)||!packetOK(b)||!await verify(pub,b,raw,path,sig))return [400,err('invalid-account')];
 if(!await rate(db,req,8,3600000,'signup'))return [429,err('try-later')];
 await db.prepare('INSERT OR IGNORE INTO accounts(actor,display_name,public_jwk,salt,proof_hash,iv,ciphertext,created_at) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM accounts)<?').bind(b.actor,b.name,JSON.stringify(pub),b.salt,b.proofHash,b.iv,b.ct,Date.now(),MAX_ACCOUNTS).run();
 const a=await account(db,b.actor);
 return a&&a.public_jwk===JSON.stringify(pub)&&a.salt===b.salt&&a.proof_hash===b.proofHash&&a.iv===b.iv&&a.ciphertext===b.ct?[200,{ok:true}]:[409,err('account-unavailable')]
}
async function info(db,b){
 if(!actorOK(b.actor))return [400,err('invalid-account')];
 const a=await account(db,b.actor);
 // Deterministic fake salt for unknown accounts avoids a separate response shape.
 const salt=a?.salt||btoa(String.fromCharCode(...Uint8Array.from((await hash('unknown-account:'+b.actor)).slice(0,32).match(/../g),x=>parseInt(x,16))));
 return [200,{salt,kdf:600000}]
}
async function unlock(db,b,req){
 if(!actorOK(b.actor)||!hex64(b.proof))return [403,err('login-denied')];
 if(!await rate(db,req,40,900000,'login'))return [429,err('try-later')];
 const a=await account(db,b.actor);
 if(!a||!same(await hash(b.proof),a.proof_hash))return [403,err('login-denied')];
 return [200,{actor:a.actor,name:a.display_name,salt:a.salt,iv:a.iv,ct:a.ciphertext,family:a.family_id?await familyOf(db,a.family_id):null}]
}
async function createFamily(db,a,b){
 if(!hex64(b.newFamily)||typeof b.title!=='string'||b.title.trim()!==b.title||b.title.length<2||b.title.length>80||!packetOK(b))return [400,err('invalid-family')];
 if(a.family_id&&a.family_id!==b.newFamily)return [409,err('already-in-family')];
 const now=Date.now();
 await db.batch([
  db.prepare('INSERT OR IGNORE INTO families(family_id,title,owner,created_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM accounts WHERE actor=? AND family_id IS NULL)').bind(b.newFamily,b.title,a.actor,now,a.actor),
  db.prepare('UPDATE accounts SET family_id=?,joined_at=?,iv=?,ciphertext=? WHERE actor=? AND family_id IS NULL AND EXISTS(SELECT 1 FROM families WHERE family_id=? AND owner=?)').bind(b.newFamily,now,b.iv,b.ct,a.actor,b.newFamily,a.actor)
 ]);
 const actual=await account(db,a.actor);
 return actual?.family_id===b.newFamily&&actual.iv===b.iv&&actual.ciphertext===b.ct?[200,{ok:true,family:await familyOf(db,b.newFamily)}]:[409,err('family-conflict')]
}
async function createInvite(db,a,b){
 if(!a.family_id||!hex64(b.tokenHash))return [400,err('invalid-invite')];
 const f=await familyOf(db,a.family_id);
 if(f?.owner!==a.actor)return [403,err('owner-only')];
 const now=Date.now();
 await db.prepare('DELETE FROM invites WHERE expires_at<?').bind(now).run();
 await db.prepare('INSERT OR IGNORE INTO invites(token_hash,family_id,created_by,expires_at,created_at) SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM invites WHERE family_id=?)<20').bind(b.tokenHash,a.family_id,a.actor,now+7*86400000,now,a.family_id).run();
 const row=await db.prepare('SELECT family_id,expires_at FROM invites WHERE token_hash=?').bind(b.tokenHash).first();
 return row?.family_id===a.family_id?[200,{ok:true,expiresAt:row.expires_at}]:[409,err('invite-limit')]
}
async function joinFamily(db,a,b){
 if(!hex64(b.newFamily)||!hex64(b.token)||!packetOK(b))return [400,err('invalid-invite')];
 if(a.family_id===b.newFamily)return a.iv===b.iv&&a.ciphertext===b.ct?[200,{ok:true,family:await familyOf(db,b.newFamily)}]:[409,err('already-in-family')];
 if(a.family_id)return [409,err('already-in-family')];
 const tokenHash=await hash(b.token),now=Date.now();
 const invite=await db.prepare('SELECT family_id FROM invites WHERE token_hash=? AND expires_at>?').bind(tokenHash,now).first();
 if(invite?.family_id!==b.newFamily)return [403,err('invite-denied')];
 // Check invite validity, family-size cap and membership atomically.
 await db.prepare('UPDATE OR IGNORE accounts SET family_id=?,joined_at=?,iv=?,ciphertext=? WHERE actor=? AND family_id IS NULL AND EXISTS(SELECT 1 FROM invites WHERE token_hash=? AND family_id=? AND expires_at>?) AND (SELECT COUNT(*) FROM accounts WHERE family_id=?)<?').bind(b.newFamily,now,b.iv,b.ct,a.actor,tokenHash,b.newFamily,now,b.newFamily,MAX_MEMBERS).run();
 const actual=await account(db,a.actor);
 return actual?.family_id===b.newFamily&&actual.iv===b.iv&&actual.ciphertext===b.ct?[200,{ok:true,family:await familyOf(db,b.newFamily)}]:[409,err('family-full-or-name-in-use')]
}
async function members(db,a){
 if(!a.family_id)return [403,err('no-family')];
 const {results}=await db.prepare('SELECT actor,display_name,public_jwk,joined_at FROM accounts WHERE family_id=? ORDER BY joined_at,actor').bind(a.family_id).all();
 return [200,{family:await familyOf(db,a.family_id),members:results.map(r=>({actor:r.actor,name:r.display_name,publicKey:JSON.parse(r.public_jwk),joinedAt:r.joined_at}))}]
}
async function push(db,a,b){
 if(!actorOK(b.recipient)||!hex64(b.id)||!Number.isInteger(b.part)||!Number.isInteger(b.parts)||b.parts<1||b.parts>MAX_PARTS||b.part<0||b.part>=b.parts||typeof b.chunk!=='string'||!b.chunk.length||b.chunk.length>CHUNK||!/^[A-Za-z0-9+/=]+$/.test(b.chunk))return [400,err('invalid-packet')];
 const recipient=await account(db,b.recipient);if(!recipient||recipient.family_id!==a.family_id)return [403,err('recipient-denied')];
 await db.prepare('INSERT OR IGNORE INTO packets(family_id,actor,recipient,packet_id,total,created_at) VALUES(?,?,?,?,?,?)').bind(a.family_id,a.actor,b.recipient,b.id,b.parts,Date.now()).run();
 const p=await db.prepare('SELECT seq,total FROM packets WHERE family_id=? AND actor=? AND recipient=? AND packet_id=?').bind(a.family_id,a.actor,b.recipient,b.id).first();
 if(!p||p.total!==b.parts)return [409,err('packet-conflict')];
 await db.prepare('INSERT OR IGNORE INTO packet_chunks(packet_seq,part,ciphertext) VALUES(?,?,?)').bind(p.seq,b.part,b.chunk).run();
 const c=await db.prepare('SELECT ciphertext FROM packet_chunks WHERE packet_seq=? AND part=?').bind(p.seq,b.part).first();
 if(c?.ciphertext!==b.chunk)return [409,err('chunk-conflict')];
 await db.batch([
  db.prepare('UPDATE packets SET ready=1 WHERE seq=? AND ready=0 AND (SELECT COUNT(*) FROM packet_chunks WHERE packet_seq=?)=total').bind(p.seq,p.seq),
  db.prepare('INSERT OR IGNORE INTO inbox(family_id,recipient,packet_seq) SELECT family_id,recipient,seq FROM packets WHERE seq=? AND ready=1').bind(p.seq)
 ]);
 return [200,{ok:true,complete:!!await db.prepare('SELECT seq FROM inbox WHERE packet_seq=?').bind(p.seq).first()}]
}
async function list(db,a,b){
 if(!Number.isSafeInteger(b.after)||b.after<0)return [400,err('invalid-cursor')];
 const {results}=await db.prepare('SELECT i.seq,p.actor,p.packet_id,p.total FROM inbox i JOIN packets p ON i.packet_seq=p.seq WHERE i.family_id=? AND i.recipient=? AND i.seq>? ORDER BY i.seq LIMIT 30').bind(a.family_id,a.actor,b.after).all();
 return [200,{packets:results.map(p=>({seq:p.seq,actor:p.actor,id:p.packet_id,parts:p.total}))}]
}
async function part(db,a,b){
 if(!Number.isSafeInteger(b.seq)||b.seq<1||!Number.isInteger(b.part)||b.part<0||b.part>=MAX_PARTS)return [400,err('invalid-part')];
 const row=await db.prepare('SELECT c.ciphertext FROM inbox i JOIN packet_chunks c ON i.packet_seq=c.packet_seq WHERE i.family_id=? AND i.recipient=? AND i.seq=? AND c.part=?').bind(a.family_id,a.actor,b.seq,b.part).first();
 return row?[200,{chunk:row.ciphertext}]:[404,err('packet-not-found')]
}
const routes=['/account/create','/account/info','/account/unlock','/family/create','/family/invite','/family/join','/family/members','/push','/list','/part'];
return {
 async fetch(req,env){
  const origin=req.headers.get('origin')||'',path=new URL(req.url).pathname,resp=(x,s=200)=>json(x,s,origin);
  if(origin&&origin!==ORIGIN)return resp(err('origin-denied'),403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{'access-control-allow-origin':ORIGIN,'access-control-allow-methods':'POST, GET, OPTIONS','access-control-allow-headers':'content-type,x-ailem-signature','access-control-max-age':'600','vary':'Origin'}});
  if(req.method==='GET'&&path==='/health')return resp({service:'ailem-public-pilot',protocol:1,ready:!!env.DB});
  if(req.method!=='POST'||!routes.includes(path))return resp(err('not-found'),404);
  if(!env.DB)return resp(err('database-unbound'),503);
  let raw,b;try{const r=await read(req);raw=r.raw;b=r.body}catch{return resp(err('invalid-body'),400)}
  const db=env.DB,sig=req.headers.get('x-ailem-signature')||'';
  try{
   let r;
   if(path==='/account/create')r=await signup(db,b,raw,path,sig,req);
   else if(path==='/account/info')r=await info(db,b);
   else if(path==='/account/unlock')r=await unlock(db,b,req);
   else{
    const a=actorOK(b.actor)?await account(db,b.actor):null;
    if(!a||!await verify(JSON.parse(a.public_jwk),b,raw,path,sig))return resp(err('unauthorized'),401);
    if(path==='/family/create')r=await createFamily(db,a,b);
    else if(path==='/family/join')r=await joinFamily(db,a,b);
    else if(!a.family_id||b.family!==a.family_id)return resp(err('family-denied'),403);
    else if(path==='/family/invite')r=await createInvite(db,a,b);
    else if(path==='/family/members')r=await members(db,a);
    else if(path==='/push')r=await push(db,a,b);
    else if(path==='/list')r=await list(db,a,b);
    else r=await part(db,a,b)
   }
   return resp(r[1],r[0])
  }catch{return resp(err('server-unavailable'),503)}
 },
 async scheduled(_event,env){if(env.DB)await env.DB.batch([env.DB.prepare('DELETE FROM packets WHERE ready=0 AND created_at<?').bind(Date.now()-86400000),env.DB.prepare('DELETE FROM invites WHERE expires_at<?').bind(Date.now()),env.DB.prepare('DELETE FROM signup_limits WHERE expires_at<?').bind(Date.now())])}
};

})();
const PUBLIC_DDL=[
  "CREATE TABLE IF NOT EXISTS families (\n family_id TEXT PRIMARY KEY,\n title TEXT NOT NULL,\n owner TEXT NOT NULL,\n created_at INTEGER NOT NULL\n)",
  "CREATE TABLE IF NOT EXISTS accounts (\n actor TEXT PRIMARY KEY,\n display_name TEXT NOT NULL,\n public_jwk TEXT NOT NULL,\n salt TEXT NOT NULL,\n proof_hash TEXT NOT NULL,\n iv TEXT NOT NULL,\n ciphertext TEXT NOT NULL,\n family_id TEXT REFERENCES families(family_id),\n joined_at INTEGER,\n created_at INTEGER NOT NULL,\n UNIQUE(family_id, display_name)\n)",
  "CREATE INDEX IF NOT EXISTS accounts_family ON accounts(family_id)",
  "CREATE TABLE IF NOT EXISTS invites (\n token_hash TEXT PRIMARY KEY,\n family_id TEXT NOT NULL REFERENCES families(family_id),\n created_by TEXT NOT NULL REFERENCES accounts(actor),\n expires_at INTEGER NOT NULL,\n created_at INTEGER NOT NULL\n)",
  "CREATE INDEX IF NOT EXISTS invites_family ON invites(family_id)",
  "CREATE TABLE IF NOT EXISTS packets (\n seq INTEGER PRIMARY KEY AUTOINCREMENT,\n family_id TEXT NOT NULL REFERENCES families(family_id),\n actor TEXT NOT NULL REFERENCES accounts(actor),\n recipient TEXT NOT NULL REFERENCES accounts(actor),\n packet_id TEXT NOT NULL,\n total INTEGER NOT NULL CHECK(total BETWEEN 1 AND 48),\n created_at INTEGER NOT NULL,\n ready INTEGER NOT NULL DEFAULT 0 CHECK(ready IN (0,1)),\n UNIQUE(family_id, actor, recipient, packet_id)\n)",
  "CREATE TABLE IF NOT EXISTS packet_chunks(\n packet_seq INTEGER NOT NULL REFERENCES packets(seq) ON DELETE CASCADE,\n part INTEGER NOT NULL CHECK(part BETWEEN 0 AND 47),\n ciphertext TEXT NOT NULL,\n PRIMARY KEY(packet_seq,part)\n)",
  "CREATE TABLE IF NOT EXISTS inbox(\n seq INTEGER PRIMARY KEY AUTOINCREMENT,\n family_id TEXT NOT NULL REFERENCES families(family_id),\n recipient TEXT NOT NULL REFERENCES accounts(actor),\n packet_seq INTEGER NOT NULL UNIQUE REFERENCES packets(seq) ON DELETE CASCADE\n)",
  "CREATE INDEX IF NOT EXISTS inbox_mailbox ON inbox(family_id,recipient,seq)",
  "CREATE TABLE IF NOT EXISTS signup_limits(\n bucket TEXT PRIMARY KEY,\n count INTEGER NOT NULL,\n expires_at INTEGER NOT NULL\n)",
  "CREATE TABLE IF NOT EXISTS public_schema_version (version INTEGER PRIMARY KEY)",
  "INSERT OR IGNORE INTO public_schema_version(version) VALUES(1)"
];
let initialization=null,initializedBinding=null;
async function initPublic(db){
 if(!db)throw Error('public-database-unbound');
 if(initializedBinding===db&&initialization)return initialization;
 initializedBinding=db;
 initialization=(async()=>{
  // Check every new binding before running DDL. Private data must never be used
  // as a public database, even if the wrong database is accidentally selected.
  const privateTable=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='family'").first();
  if(privateTable)throw Error('public-database-is-private');
  const sentinel=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='public_schema_version'").first();
  if(sentinel){const ver=await db.prepare('SELECT version FROM public_schema_version WHERE version=1').first();if(ver)return}
  // Refuse unknown pre-existing tables rather than modifying unrelated data.
  const existing=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all();
  if(existing.results.length)throw Error('public-database-not-empty');
  await db.batch(PUBLIC_DDL.map(sql=>db.prepare(sql)));
 })();
 try{await initialization}catch(e){if(initializedBinding===db){initialization=null;initializedBinding=null}throw e}
}
function publicError(req,error){
 const origin=req.headers.get('origin')||'';
 const code=['public-database-unbound','public-database-is-private','public-database-not-empty'].includes(error.message)?error.message:'public-setup-failed';
 return new Response(JSON.stringify({service:'ailem-public-pilot',protocol:1,ready:false,error:code}),{status:503,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...(origin==='https://ceydavatansever-sudo.github.io'?{'access-control-allow-origin':origin,'vary':'Origin'}:{})}})
}
export default {
 async fetch(req,env){
  const url=new URL(req.url);
  if(!url.pathname.startsWith('/public/'))return privateWorker.fetch(req,env);
  const origin=req.headers.get('origin')||'';
  if(origin&&origin!=='https://ceydavatansever-sudo.github.io')return new Response('Origin denied',{status:403});
  url.pathname=url.pathname.slice('/public'.length);
  const forwarded=new Request(url.toString(),req);
  if(req.method==='OPTIONS')return publicWorker.fetch(forwarded,{DB:env.PUBLIC_DB});
  try{await initPublic(env.PUBLIC_DB)}catch(e){return publicError(req,e)}
  return publicWorker.fetch(forwarded,{DB:env.PUBLIC_DB})
 },
 async scheduled(event,env){
  await privateWorker.scheduled(event,env);
  if(env.PUBLIC_DB){try{await initPublic(env.PUBLIC_DB);await publicWorker.scheduled(event,{DB:env.PUBLIC_DB})}catch{}}
 }
};
