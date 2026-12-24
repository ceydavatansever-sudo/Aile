const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),{webcrypto}=require('node:crypto');
const folder=__dirname,src=fs.readFileSync(folder+'/02-security-and-account.js','utf8'),main=fs.readFileSync(folder+'/01-vault.js','utf8'),device=fs.readFileSync(folder+'/07-calls-and-device.js','utf8');
const security=src.slice(src.indexOf('const SECURITY_RETRY_KEY'),src.indexOf('let switchingAccount'));
const sw=src.slice(src.indexOf('let switchingAccount'),src.indexOf('function quickAccountBar'));
const capability=device.slice(device.indexOf('function deviceCapabilities'),device.indexOf('function deviceCapabilityPanel'));
const sharedStorage=new Map(),now=Date.now();
function makeContext(){
 const config={secret:'existing-family',identities:{A:{},B:{}}},state={console,Date,crypto:webcrypto,localStorage:{getItem:k=>sharedStorage.get(k)||null,setItem:(k,v)=>sharedStorage.set(k,v),removeItem:k=>sharedStorage.delete(k)},document:{hidden:false,querySelector:()=>null},vaultKey:{},vaultConfig:config,unlockFails:0,unlockAfter:0,locking:false,view:'security',user:'A',lastActivity:now,callState:null,recording:null,mediaDraft:null,mediaPermissionProbe:null,confirm:()=>true,VAULT_ID:'vault',getRecord:async()=>({}),readVault:async(_,p)=>{if(p!=='test-secret')throw Error('invalid');return {master:new Uint8Array([1,2,3])}},save:async()=>true,lockVault:async()=>{state.lockCalls++;state.vaultKey=null;state.user=''},lockCalls:0,own:(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k),member:n=>['A','B'].includes(n)};
 vm.createContext(state);vm.runInContext(security+'\n'+sw+'\n'+capability+'\nthis.api={readUnlockRetry,unlockDelay,failedUnlock,clearUnlockRetry,securityPrefs,shouldAutoLock,handleSecurityVisibility,changeDeviceSecurity,switchSafely,deviceCapabilities}',state);return state
}
(async()=>{
 let c=makeContext(),a=c.api;
 assert.equal(a.securityPrefs().minutes,10);assert.equal(a.securityPrefs({deviceSecurity:{minutes:'1',switchLock:'true'}}).switchLock,false);
 a.failedUnlock(now);assert.equal(a.unlockDelay(now),2000);
 c=makeContext();a=c.api;assert(a.unlockDelay(now)>0,'cooldown survives reload');
 a.clearUnlockRetry();assert.equal(a.unlockDelay(now),0);
 c.localStorage={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')},removeItem(){throw Error('blocked')}};
 a.failedUnlock(now);assert.equal(a.unlockDelay(now),2000);a.clearUnlockRetry();
 c=makeContext();a=c.api;let config=c.vaultConfig;
 await assert.rejects(a.changeDeviceSecurity({minutes:2},'wrong',config,'A'));assert(!config.deviceSecurity);
 a.clearUnlockRetry();
 assert(await a.changeDeviceSecurity({minutes:2,switchLock:true,backgroundLock:true},'test-secret',config,'A'));
 assert.equal(config.deviceSecurity.minutes,2);assert(!JSON.stringify(config).includes('test-secret'));
 assert(!a.shouldAutoLock(c.lastActivity+119000));assert(a.shouldAutoLock(c.lastActivity+120000));
 c.callState={};assert(a.shouldAutoLock(c.lastActivity+120000),'baseline idle limit is not weakened');c.callState=null;
 vm.runInContext('securityHiddenAt=Date.now()-31000',c);assert(a.shouldAutoLock(Date.now(),false));c.mediaPermissionProbe={};assert(!a.shouldAutoLock(Date.now(),false));c.mediaPermissionProbe=null;assert(!a.shouldAutoLock(Date.now(),true));
 c.save=async()=>false;
 await assert.rejects(a.changeDeviceSecurity({minutes:1,switchLock:false},'test-secret',config,'A'));assert.equal(config.deviceSecurity.minutes,2);assert.equal(config.deviceSecurity.switchLock,true);c.save=async()=>true;
 // Verification finishing after account change cannot apply the setting.
 c.readVault=async()=>{c.user='B';return {master:new Uint8Array([1])}};
 await assert.rejects(a.changeDeviceSecurity({minutes:1},'test-secret',config,'A'));assert.equal(config.deviceSecurity.minutes,2);c.user='A';
 await a.switchSafely('B');assert.equal(c.lockCalls,1);assert.equal(c.user,'');assert(!c.vaultKey);
 const caps=a.deviceCapabilities({isSecureContext:true,indexedDB:{},crypto:{subtle:{}},RTCPeerConnection:function(){}},{mediaDevices:{getUserMedia(){}},clipboard:{}});
 assert(caps.secure&&caps.crypto&&caps.cameraMic&&caps.rtc);assert(!caps.clipboard&&!caps.record);
 // Actual WebCrypto legacy vault functions, unchanged encoding/layout.
 const start=main.indexOf('const VAULT_ID='),end=main.indexOf('async function loadLegacy');
 const cr=vm.createContext({crypto:webcrypto,TextEncoder,TextDecoder,btoa,atob,console,Date,dict:()=>({}),names:['A'],member:n=>n==='A',normalizeData:d=>d,hex:a=>Buffer.from(a).toString('hex')});
 vm.runInContext(main.slice(start,end)+'\nthis.api={deriveVault,seal,b64,readVault,makeVaultMaterial,checkVaultSize};',cr);
 const cv=cr.api;
 assert.doesNotThrow(()=>cv.checkVaultSize(32,64));assert.throws(()=>cv.checkVaultSize(33,64),/boyut sınırı/);
 // Exercise the real seal/write guards at a small deterministic boundary.
 const small=vm.createContext({crypto:webcrypto,TextEncoder,TextDecoder,btoa,atob,console,Date,db:{transaction(){throw Error('DB must not be opened for an oversized record')}}});
 vm.runInContext(main.slice(start,end).replace('VAULT_CT_LIMIT=230*1024*1024','VAULT_CT_LIMIT=64')+'\nthis.api={seal,masterKey,writeRecord};',small);
 const smallKey=await small.api.masterKey(new Uint8Array(32));
 const exact=await small.api.seal(smallKey,'x'.repeat(30),'test');assert.equal(exact.ct.length,64);
 await assert.rejects(small.api.seal(smallKey,'x'.repeat(31),'test'),/boyut sınırı/);
 assert.throws(()=>small.api.writeRecord({ct:'a'.repeat(68)},0),/boyut sınırı/);
 console.log('PASS: AES-GCM + base64 byte boundary; oversized record rejected before opening database.');
 const oldConfig={secret:'a'.repeat(32),roster:{A:{kty:'EC',crv:'P-256'}},identities:{A:{}}},data={messages:[{id:'test-message',text:'test payload'}]};
 const salt=webcrypto.getRandomValues(new Uint8Array(16)),encoded=cv.b64(salt),k=await cv.deriveVault('unit-test-password',salt),r={v:1,rev:1,salt:encoded,...await cv.seal(k,{config:oldConfig,data},'ailem-vault-61:1:'+encoded)};
 const opened=await cv.readVault(r,'unit-test-password');assert.equal(opened.data.messages[0].id,'test-message');await assert.rejects(cv.readVault(r,'wrong-password'));
 // Version 2 vault metadata and recovery wrapping still works; optional setting survives encryption and readback.
 const mat=await cv.makeVaultMaterial('unit-test-password'),d2={...oldConfig,deviceSecurity:{minutes:2,backgroundLock:true}},r2={v:2,rev:2,...mat.meta,...await cv.seal(mat.key,{config:d2,data},'ailem-vault-62:payload:'+mat.meta.id+':2')},opened2=await cv.readVault(r2,'unit-test-password');
 assert.equal(opened2.data.messages[0].text,'test payload');assert.equal(opened2.config.deviceSecurity.minutes,2);opened2.master.fill(0);mat.master.fill(0);
 console.log('PASS: existing v1/v2 vault encryption, device settings, failed-auth reload throttle, storage fallback, idle/background rules, account switching, rollback, stale-session guard, capability detection.');
})().catch(e=>{console.error(e);process.exitCode=1})
