import worker from './worker.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const sqlite=new DatabaseSync(':memory:');
sqlite.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
class Statement{constructor(sql,args=[]){this.sql=sql;this.args=args}bind(...args){return new Statement(this.sql,args)}async run(){return sqlite.prepare(this.sql).run(...this.args)}async first(){return sqlite.prepare(this.sql).get(...this.args)}async all(){return{results:sqlite.prepare(this.sql).all(...this.args)}}}
const DB={prepare:s=>new Statement(s),async batch(ss){sqlite.exec('BEGIN');try{const out=[];for(const s of ss)out.push(await s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
const enc=new TextEncoder(),b64=x=>Buffer.from(x).toString('base64'),hex=x=>Buffer.from(x).toString('hex');
const digest=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
const random=n=>crypto.getRandomValues(new Uint8Array(n));
const origin='https://ceydavatansever-sudo.github.io';
async function request(path,b,identity=null){
 const body=identity?{actor:identity.actor,ts:Date.now(),...b}:b,raw=JSON.stringify(body);
 const headers={'content-type':'application/json',origin,'cf-connecting-ip':'192.0.2.5'};
 if(identity)headers['x-ailem-signature']=b64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},identity.keys.privateKey,enc.encode('AILEM-PUBLIC-1\n'+path+'\n'+raw)));
 const r=await worker.fetch(new Request('https://relay.invalid'+path,{method:'POST',headers,body:raw}),{DB});return {status:r.status,body:await r.json()}
}
async function wrap(identity,secret){
 const iv=random(12),ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},identity.encKey,enc.encode(JSON.stringify({privateKey:await crypto.subtle.exportKey('jwk',identity.keys.privateKey),secret})));
 return {iv:b64(iv),ct:b64(ct)}
}
async function newAccount(actor,name){
 const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']),salt=random(16),password='local-test-password-'+actor+'!';
 const base=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
 const derived=await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},base,256);
 const hk=await crypto.subtle.importKey('raw',derived,'HKDF',false,['deriveKey','deriveBits']);
 const d={name:'HKDF',hash:'SHA-256',salt:enc.encode('ailem-public-1'),info:enc.encode('wrap')};
 const encKey=await crypto.subtle.deriveKey(d,hk,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const proof=hex(await crypto.subtle.deriveBits({...d,info:enc.encode('proof')},hk,256));
 const a={actor,keys,encKey,proof,salt:b64(salt)};
 const r=await request('/account/create',{name,publicKey:await crypto.subtle.exportKey('jwk',keys.publicKey),salt:a.salt,proofHash:await digest(proof),...await wrap(a,null)},a);
 assert.equal(r.status,200,JSON.stringify(r));return a
}
async function createFamily(a,title){
 const s=hex(random(16)),family=await digest('family:'+s);
 const r=await request('/family/create',{newFamily:family,title,...await wrap(a,s)},a);assert.equal(r.status,200,JSON.stringify(r));return {secret:s,family}
}
const a=await newAccount('owner_one','Deniz'),b=await newAccount('member_one','Ece'),c=await newAccount('owner_two','Deniz');
const F=await createFamily(a,'Birinci aile'),G=await createFamily(c,'İkinci aile');
assert.notEqual(F.family,G.family);
const token=hex(random(32)),proof=await digest(token);
assert.equal((await request('/family/invite',{family:F.family,tokenHash:proof},a)).status,200);
assert.equal((await request('/family/join',{newFamily:F.family,token:'0'.repeat(64),...await wrap(b,F.secret)},b)).status,403);
assert.equal((await request('/family/join',{newFamily:F.family,token,...await wrap(b,F.secret)},b)).status,200);
const roster=(await request('/family/members',{family:F.family},a)).body.members;
assert.deepEqual(roster.map(x=>x.actor).sort(),['member_one','owner_one']);
assert.equal((await request('/family/members',{family:F.family},c)).status,403);
assert.equal((await request('/family/invite',{family:F.family,tokenHash:await digest('invalid')},b)).status,403);
assert.equal((await request('/family/join',{newFamily:F.family,token,...await wrap(c,F.secret)},c)).status,409);
const messageId=await digest('id'),packet={family:F.family,recipient:b.actor,id:messageId,part:0,parts:1,chunk:'QUFBQQ=='};
assert.equal((await request('/push',{...packet,recipient:c.actor},a)).status,403);
assert.equal((await request('/push',packet,a)).body.complete,true);
assert.equal((await request('/push',packet,a)).body.complete,true);
const inbox=(await request('/list',{family:F.family,after:0},b)).body.packets;
assert.equal(inbox.length,1);
assert.equal((await request('/part',{family:F.family,seq:inbox[0].seq,part:0},b)).body.chunk,packet.chunk);
assert.equal((await request('/part',{family:G.family,seq:inbox[0].seq,part:0},c)).status,404);
assert.equal((await request('/part',{family:F.family,seq:inbox[0].seq,part:0},a)).status,404);
assert.equal((await request('/account/unlock',{actor:b.actor,proof:'0'.repeat(64)})).status,403);
const login=(await request('/account/unlock',{actor:b.actor,proof:b.proof})).body;
assert.equal(login.family.family_id,F.family);
const bundle=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:Buffer.from(login.iv,'base64')},b.encKey,Buffer.from(login.ct,'base64'))));
assert.equal(bundle.secret,F.secret);
assert.equal(sqlite.prepare('SELECT count(*) n FROM accounts WHERE ciphertext LIKE ?').get('%'+F.secret+'%').n,0);
assert.equal((await request('/account/info',{actor:b.actor})).body.salt,b.salt);
assert.equal((await request('/family/members',{family:F.family,actor:b.actor},a)).status,401);
sqlite.prepare('UPDATE invites SET expires_at=0 WHERE token_hash=?').run(proof);
const d=await newAccount('late_member','Selin');
assert.equal((await request('/family/join',{newFamily:F.family,token,...await wrap(d,F.secret)},d)).status,403);
console.log('PASS: personal accounts, separate families, authorized invite, wrong/expired invitation denied, cross-family member and message isolation, mailbox recipient authorization, protected encrypted account login, signed requests, idempotent retries');
const {AilemPublicClient,parseInvite}=await import('./client.mjs');
const api=(url,opts)=>worker.fetch(new Request(url,{...opts,headers:{...opts.headers,origin,'cf-connecting-ip':'192.0.2.6'}}),{DB});
const founder=new AilemPublicClient('https://relay.invalid',api),guest=new AilemPublicClient('https://relay.invalid',api),newPhone=new AilemPublicClient('https://relay.invalid',api);
const pw1='private-test-founders-passphrase!',pw2='private-test-guest-passphrase!';
await founder.signup('client_founder','Ayşe',pw1);
await founder.createFamily('Üçüncü aile');
const link=await founder.invite('https://ceydavatansever-sudo.github.io/Aile/public.html');
const inv=await parseInvite(link.url);
await guest.signup('client_guest','Zeynep',pw2);await guest.join(inv);
assert.equal(guest.session.family.family_id,founder.session.family.family_id);
assert.equal((await founder.members()).length,2);
await newPhone.login('client_guest',pw2);
assert.equal(newPhone.session.secret,guest.session.secret);
await assert.rejects(newPhone.login('client_guest','incorrect-guest-password!'));
await assert.rejects(guest.join({...inv,secret:'0'.repeat(32)}));
console.log('PASS: browser-compatible onboarding client creates personal account, creates family, shares invite, automatically joins, signs in on another device');
