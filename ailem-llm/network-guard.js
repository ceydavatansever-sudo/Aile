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
// Cache.add/addAll perform fetch internally in the browser; overriding window.fetch
// alone does not intercept them. Preserve cache reads and writes but force all
// cache population through the same checked fetch and no-referrer credentials policy.
if(typeof self.Cache==='function'){
 const put=self.Cache.prototype.put;
 async function prepareEntry(input){
  const request=input instanceof Request?input:new Request(input);
  if(!permitted(request,request.method))throw Error('Ailem AI: önbellek doldurma işlemi için ağ kapalı');
  const response=await guardedLLMFetch(request);
  if(!response.ok||response.status===206)throw Error('Ailem AI: model dosyası indirilemedi');
  return [request,response]
 }
 self.Cache.prototype.add=async function(input){const [request,response]=await prepareEntry(input);return put.call(this,request,response)};
 self.Cache.prototype.addAll=async function(inputs){
  const list=Array.from(inputs);for(const input of list){const request=input instanceof Request?input:new Request(input);if(!permitted(request,request.method))throw Error('Ailem AI: önbellek doldurma işlemi için ağ kapalı')}
  const entries=await Promise.all(list.map(prepareEntry));for(const [request,response] of entries)await put.call(this,request,response)
 }
}
