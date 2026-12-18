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
export default {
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
