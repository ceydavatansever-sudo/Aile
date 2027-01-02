// Ailem AI 2.0. Real open-weight language-model client, separate from the small
// learned intent model. The worker is a locally hosted, pinned WebLLM bundle.
const AILEM_LLM_PROFILES=Object.freeze({
 light:Object.freeze({label:'Hafif · Qwen2.5 1.5B',download:'yaklaşık 880 MB',gpu:'yaklaşık 1,9 GB GPU belleği',bytes:950000000}),
 strong:Object.freeze({label:'Güçlü · Qwen2.5 7B',download:'yaklaşık 4,3 GB',gpu:'yaklaşık 5,9 GB GPU belleği',bytes:4400000000})
});
function localLLMProfile(key){return own(AILEM_LLM_PROFILES,key)?AILEM_LLM_PROFILES[key]:null}
class AilemLLMClient{
 constructor(makeWorker=()=>new Worker(new URL('ailem-llm/worker.js',location.href),{name:'Ailem-local-language-model'})){
  this.worker=makeWorker();this.serial=0;this.waiting=null;this.closed=false;
  this.worker.onmessage=e=>{
   const d=e.data,p=this.waiting;if(!p||!d||d.id!==p.id)return;
   if(d.type==='progress'){try{p.update?.({type:'progress',progress:Math.max(0,Math.min(1,Number(d.progress)||0)),text:String(d.text||'').slice(0,180)})}catch{};return}
   if(d.type==='token'){try{if(typeof d.text==='string'&&d.text.length<=8000)p.update?.({type:'token',text:d.text})}catch{};return}
   if(d.type!=='result'&&d.type!=='error')return;
   this.waiting=null;clearTimeout(p.timer);
   if(d.type==='error')p.reject(Error(String(d.message||'Model hatası').slice(0,350)));else p.resolve(d);
  };
  this.worker.onerror=()=>this.dispose('Dil modeli çalışma motoru yüklenemedi. Tarayıcıyı veya model kurulumunu kontrol et.');
  this.worker.onmessageerror=()=>this.dispose('Model ile bağlantı kesildi.');
 }
 request(action,args={},update=null,timeout=60000){
  if(this.closed)return Promise.reject(Error('Model kapatıldı.'));
  if(this.waiting)return Promise.reject(Error('Model başka bir işlem yürütüyor.'));
  const id=++this.serial;
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>this.dispose('İşlem zaman aşımına uğradı. Modeli yeniden başlatabilirsin.'),timeout);
   this.waiting={id,resolve,reject,timer,update};
   try{this.worker.postMessage({id,action,...args})}catch(e){this.dispose(String(e?.message||'Model başlatılamadı.'))}
  })
 }
 dispose(message='Model durduruldu.'){
  if(this.closed)return;this.closed=true;this.worker.terminate();const p=this.waiting;this.waiting=null;
  if(p){clearTimeout(p.timer);p.reject(Error(message))}
 }
}
function localLLMBuildMessages(owner,history,text){
 const raw=String(text||'').trim();
 if(!raw||raw.length>1600)throw Error('1–1600 karakterlik istek gerekli.');
 const system='Sen Ailem AI 2.0 içinde cihazda çalışan bir dil modelisin. Türkçe ve anlaşılır konuş. '+assistantHybridStyle(owner)+' Bilmediğin konularda kesin konuşma veya uydurma. Gerçek zamanlı internet erişimin yok. Aile paneline, mesajlara, parolalara, kişilere veya cihaz sensörlerine eriştiğini iddia etme. Hiçbir kayıt oluşturduğunu ya da işlem yaptığını söyleme. Yanıtın sadece metindir. Kullanıcıya saygılı, yaşa uygun ve güvenli yardımcı ol.';
 const pairs=[];let total=system.length+raw.length;
 for(const p of (Array.isArray(history)?history:[]).slice(-3).reverse()){
  if(typeof p?.question!=='string'||typeof p?.answer!=='string')continue;
  const q=p.question.slice(0,1000),a=p.answer.slice(0,1200);
  if(!q||!a||total+q.length+a.length>5500)break;
  pairs.unshift([{role:'user',content:q},{role:'assistant',content:a}]);total+=q.length+a.length;
 }
 return [{role:'system',content:system},...pairs.flat(),{role:'user',content:raw}]
}
function localLLMRemember(history,question,answer){
 return [...history.slice(-2),{question:String(question).slice(0,1600),answer:String(answer).slice(0,2000)}]
}
function localLLMPanelRoute(s,text){
 // Only the existing deterministic panel tools are allowed to generate proposals.
 // The actual language model never emits executable operations.
 const f=localAIQuestionFold(text);
 const panel=/\b(?:alisveris\w*|market listesi|takvim\w*|gorev\w*|hatirlatma\w*|aile not\w*|not et|not ekle|not yaz|oylama\w*|anket\w*)\b/.test(f);
 const command=/\b(?:ekle\w*|yaz\w*|koy\w*|olustur\w*|kaydet\w*|goster\w*|listele\w*|ac\w*|kalan|var mi|ne var|neler var|gorev ver|not et|vazgec)\b/.test(f);
 const banter=/^(?:bana takil|beni roastla|roast me|bana laf at|beni hafif roastla)$/.test(f);
 if(s.dialogue.draft||banter||panel&&command||/^(?:vazgec|iptal|iptal et)$/.test(f))return localAIDialogue(s.owner,text,s.banter,dateKey(),s.dialogue);
 return null
}
function localLLMClose(s){
 if(!s)return;s.llmOp=(s.llmOp||0)+1;s.llmClient?.dispose();s.llmClient=null;s.llmReady=false;s.llmHistory=[];
}

// Independent cloud service: no local weights, account names or vault data in a request.
const AILEM_CLOUD_MODEL='@cf/qwen/qwen3.8-27b';
const DEFAULT_CLOUD_WORKER='https://ailem-ai-cloud.ceydavatansever.workers.dev';
function cloudRelaySettings(){const x=vaultConfig?.cloudRelay;return x&&relayBase(x.url)&&validRelayToken(x.token)?{url:relayBase(x.url),token:x.token}:null}
function cloudLLMRequestBody(owner,history,text){
 const raw=String(text||'').trim();
 if(!assistantHybridEligible(raw))throw Error('Bu istek cihazında kalmalı. Gizli bilgi ve aile kayıtları buluta gönderilmez.');
 const style=({Alican:'analytic',Ceyda:'warm',Aslıhan:'simple',Ömer:'playful','Yusuf Alp':'energetic'})[owner]||'clear';
 let total=raw.length;const pairs=[];
 for(const p of (Array.isArray(history)?history:[]).slice(-3).reverse()){
  if(typeof p?.question!=='string'||typeof p?.answer!=='string'||!assistantHybridEligible(p.question))break;
  const q=p.question.slice(0,1000),a=p.answer.slice(0,1200);
  if(!a.trim()||total+q.length+a.length>5500)break;
  pairs.unshift([{role:'user',content:q},{role:'assistant',content:a}]);total+=q.length+a.length;
 }
 return {style,messages:[...pairs.flat(),{role:'user',content:raw}]}
}
async function cloudLLMFetch(connection,owner,history,text,signal,request=webRelayRequest){
 const body=cloudLLMRequestBody(owner,history,text);
 const result=await request(connection,'/api/cloud-chat',body,signal);
 if(result?.model!==AILEM_CLOUD_MODEL||typeof result.answer!=='string'||!result.answer.trim()||result.answer.length>8000||/<\/?think\b/i.test(result.answer))throw Error('Bulut modeli beklenen yanıtı vermedi.');
 return {text:result.answer,limited:result.limited===true};
}
