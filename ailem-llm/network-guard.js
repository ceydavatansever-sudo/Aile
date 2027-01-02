// Must evaluate BEFORE WebLLM and its dependencies, which may capture fetch at
// import time. Guard both the Web Fetch API and XHR. Installation permits only
// fixed, public model assets. No network is available during chat or cache-only mode.
let networkPhase='idle',modelPrefix='',modelWasm='';
export function setLLMNetwork(phase,prefix='',wasm=''){networkPhase=phase;modelPrefix=prefix;modelWasm=wasm}
function permitted(input,method='GET',body=null){
 let url;try{url=new URL(typeof input==='string'||input instanceof URL?input:input.url,self.location.href)}catch{return false}
 if(!['GET','HEAD'].includes(String(method).toUpperCase())||body||url.username||url.password)return false;
 if(['data:','blob:'].includes(url.protocol))return true;
 return networkPhase==='download'&&(url.href===modelWasm||modelPrefix&&url.href.startsWith(modelPrefix));
}
const nativeLLMFetch=self.fetch.bind(self);
const guardedLLMFetch=(input,init={})=>{
 const method=init.method||(typeof Request!=='undefined'&&input instanceof Request?input.method:'GET');
 if(!permitted(input,method,init.body))return Promise.reject(Error(networkPhase==='download'?'Ailem AI: model dışı ağ isteği engellendi':'Ailem AI: ağ kullanımı bu aşamada kapalı'));
 return nativeLLMFetch(input,{...init,credentials:'omit',referrerPolicy:'no-referrer'});
};
Object.defineProperty(self,'fetch',{value:guardedLLMFetch,writable:false,configurable:false});
if(typeof self.XMLHttpRequest==='function'){
 const originalOpen=self.XMLHttpRequest.prototype.open,originalSend=self.XMLHttpRequest.prototype.send,xhrRequests=new WeakMap();
 self.XMLHttpRequest.prototype.open=function(method,url,...rest){
  if(!permitted(url,method))throw Error('Ailem AI: izin verilmeyen model isteği');
  xhrRequests.set(this,{url,method});return originalOpen.call(this,method,url,...rest)
 };
 self.XMLHttpRequest.prototype.send=function(body=null){const r=xhrRequests.get(this);if(!r||!permitted(r.url,r.method,body)||this.withCredentials)throw Error('Ailem AI: izin verilmeyen model isteği');return originalSend.call(this,body)};
}
