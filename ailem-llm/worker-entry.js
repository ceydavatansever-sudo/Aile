// Dedicated local inference worker. It receives only explicit chat text and style;
// no application vault access, API token, tools, or arbitrary URLs are passed.
import {MLCEngine,prebuiltAppConfig,hasModelInCache,deleteModelAllInfoInCache} from '@mlc-ai/web-llm';
import catalog from './models.json';
const entries=new Map(catalog.models.map(m=>[m.key,m]));
const modelRoot=m=>'https://huggingface.co/mlc-ai/'+m.id+'/resolve/'+m.revision+'/';
const wasmURL=m=>new URL('models/'+m.wasm,self.location.href).href;
const config={...prebuiltAppConfig,cacheBackend:'cache',model_list:catalog.models.map(m=>{
 const original=prebuiltAppConfig.model_list.find(x=>x.model_id===m.id);
 if(!original)throw Error('Model/runtime mismatch');
 return {...original,model:modelRoot(m),model_lib:wasmURL(m),overrides:{...original.overrides,context_window_size:3072}};
})};
let engine=null,loaded=null,phase='idle',allowed=null,busy=false;
const nativeFetch=self.fetch.bind(self);
// Allow only fixed model GETs during an explicitly authorized installation.
// During probing, cache-only start and text generation, no network fetch occurs.
self.fetch=(input,init={})=>{
 let url,method;
 try{url=new URL(typeof input==='string'||input instanceof URL?input:input.url,self.location.href);method=String(init.method||(input instanceof Request?input.method:'GET')).toUpperCase()}catch{return Promise.reject(Error('Invalid asset URL'))}
 // In-memory WASM/tokenizer assets are not network transfers.
 if(['data:','blob:'].includes(url.protocol)&&['GET','HEAD'].includes(method)&&!init.body)return nativeFetch(input,init);
 if(phase!=='download'||!allowed||!['GET','HEAD'].includes(method)||init.body||url.username||url.password)return Promise.reject(Error('Ailem AI: ağ kullanımı bu aşamada kapalı'));
 const href=url.href;
 if(href!==wasmURL(allowed)&&!href.startsWith(modelRoot(allowed)))return Promise.reject(Error('Ailem AI: model dışı ağ isteği engellendi'));
 return nativeFetch(input,{...init,credentials:'omit',referrerPolicy:'no-referrer'});
};
function send(id,type,fields={}){self.postMessage({id,type,...fields})}
function validID(v){return Number.isSafeInteger(v)&&v>0}
function checkMessages(messages){
 if(!Array.isArray(messages)||messages.length<2||messages.length>8||messages[0]?.role!=='system'||messages.at(-1)?.role!=='user')throw Error('Invalid message sequence');
 let total=0;for(let i=0;i<messages.length;i++){const m=messages[i],role=i===0?'system':i%2?'user':'assistant';if(!m||m.role!==role||typeof m.content!=='string'||m.content.length>3600||!m.content.trim())throw Error('Invalid message');total+=m.content.length}
 if(total>6500)throw Error('Conversation too long');return messages.map(({role,content})=>({role,content}));
}
async function unload(){if(engine){try{await engine.unload()}catch{}engine=null;loaded=null}}
self.addEventListener('message',async event=>{
 const q=event.data;if(!q||!validID(q.id))return;const {id,action}=q;
 if(busy){send(id,'error',{message:'AI başka bir işlem yürütüyor.'});return}
 if(!entries.has(q.model)&&action!=='generate'){send(id,'error',{message:'Bilinmeyen model.'});return}
 busy=true;
 try{
  const m=entries.get(q.model);
  if(action==='probe'){
   let cached=false,quota=null,usage=null,gpu=false;
   try{cached=await hasModelInCache(m.id,config)}catch{}
   try{const est=await navigator.storage.estimate();quota=Number.isFinite(est.quota)?est.quota:null;usage=Number.isFinite(est.usage)?est.usage:null}catch{}
   try{gpu=!!navigator.gpu&&!!await navigator.gpu.requestAdapter()}catch{}
   send(id,'result',{cached,gpu,quota,usage});return
  }
  if(action==='delete'){
   await unload();await deleteModelAllInfoInCache(m.id,config);send(id,'result',{deleted:true});return
  }
  if(action==='load'){
   if(!navigator.gpu)throw Error('Bu tarayıcı WebGPU desteği sunmuyor.');
   await unload();phase=q.download===true?'download':'cache';allowed=m;
   const progress=report=>send(id,'progress',{progress:Math.max(0,Math.min(1,Number(report.progress)||0)),text:String(report.text||'Model hazırlanıyor…').slice(0,180)});
   engine=new MLCEngine({appConfig:config,initProgressCallback:progress,logLevel:'ERROR'});
   try{await engine.reload(m.id,{context_window_size:3072})}catch(e){await unload();throw e}
   phase='idle';allowed=null;loaded=m.key;send(id,'result',{ready:true,model:m.key});return
  }
  if(action==='generate'){
   if(!engine||!loaded||q.model!==loaded)throw Error('Önce modeli başlat.');
   phase='generate';allowed=null;const messages=checkMessages(q.messages);
   const chunks=await engine.chat.completions.create({messages,stream:true,temperature:0.65,top_p:0.9,max_tokens:512});
   let text='',last=0,finish=null;
   for await(const chunk of chunks){
    const choice=chunk.choices?.[0];if(typeof choice?.delta?.content==='string')text+=choice.delta.content;if(choice?.finish_reason)finish=choice.finish_reason;
    if(text.length>8000){text=text.slice(0,8000);engine.interruptGenerate();break}
    const now=Date.now();if(now-last>=80){send(id,'token',{text});last=now}
   }
   if(!text.trim())throw Error('Model boş yanıt verdi.');
   send(id,'result',{text,finish:finish||'stop'});return
  }
  throw Error('Bilinmeyen işlem.');
 }catch(e){send(id,'error',{message:String(e?.message||e||'Model hatası').slice(0,320)})}
 finally{phase='idle';allowed=null;busy=false}
});
self.postMessage({type:'hello',runtime:'2.0'});
