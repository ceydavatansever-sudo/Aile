// Ailem AI Cloud 9.1.0. Separate Worker: never touches the messaging database.
const ORIGIN='https://ceydavatansever-sudo.github.io';
const MODEL='@cf/qwen/qwen3.8-27b';
const MAX_BODY=24000, MAX_CONTEXT=5500;
const BASE='Ailem AI için Türkçe, saygılı ve yaşa uygun bir sohbet yardımcısısın. Yalnızca metin yanıtı ver. İnternet araması, aile kayıtları, cihaz sensörleri veya kullanıcının hesabına erişimin yok; işlem yaptığını iddia etme. Bilmediğinde açıkça belirt. Kişisel veya gizli bilgi isteme. ';
const STYLES={clear:'Kısa, anlaşılır anlat.',analytic:'Analitik ve düzenli cevap ver.',warm:'Samimi ve pratik anlat.',simple:'Sade, kısa cümlelerle adım adım anlat.',playful:'Neşeli, kırıcı olmayan ve yaşa uygun anlat.',energetic:'Enerjik, samimi ve yaşa uygun anlat.'};
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Access-Control-Allow-Origin':ORIGIN,'Vary':'Origin'};
const json=(data,status=200,more={})=>new Response(JSON.stringify(data),{status,headers:{...headers,...more}});
function same(a,b){
 if(typeof a!=='string'||typeof b!=='string'||!(/^[A-Za-z0-9_-]{32,128}$/).test(b)||a.length!==b.length)return false;
 let diff=0;for(let i=0;i<b.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;
}
async function readBody(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))throw Error('body');
 if(Number(req.headers.get('content-length')||0)>MAX_BODY||!req.body)throw Error('body');
 const reader=req.body.getReader(),parts=[];let length=0;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX_BODY){await reader.cancel();throw Error('body')}parts.push(value)}
 }finally{reader.releaseLock()}
 const bytes=new Uint8Array(length);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length}
 const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 if(!body||typeof body!=='object'||Array.isArray(body))throw Error('body');return body;
}
function messagesFor(body){
 if(!Object.keys(body).every(k=>k==='messages'||k==='style')||!Object.hasOwn(STYLES,body.style))throw Error('body');
 const list=body.messages;
 if(!Array.isArray(list)||list.length<1||list.length>7||list.length%2!==1)throw Error('body');
 let total=0;const messages=list.map((m,i)=>{
  const role=i%2===0?'user':'assistant',max=role==='user'?1600:1200;
  if(!m||typeof m!=='object'||Array.isArray(m)||Object.keys(m).length!==2||m.role!==role||typeof m.content!=='string'||!m.content.trim()||m.content.length>max)throw Error('body');
  total+=m.content.length;if(total>MAX_CONTEXT)throw Error('body');
  return {role,content:m.content};
 });
 return [{role:'system',content:BASE+STYLES[body.style]},...messages];
}
function answerFrom(raw){
 const value=raw?.choices?.[0]?.message?.content??raw?.response;
 if(typeof value!=='string')throw Error('empty');
 // Never send separate provider reasoning fields or tagged reasoning.
 const answer=value.replace(/<think\b[^>]*>[\s\S]*?<\/think\s*>/gi,'').replace(/<think\b[^>]*>[\s\S]*$/i,'').trim();
 if(!answer||/<\/?think\b/i.test(answer)||answer.length>12000)throw Error('empty');
 return answer.slice(0,8000);
}
export default {async fetch(req,env){
 const origin=req.headers.get('Origin');
 if(origin!==ORIGIN)return new Response('Forbidden',{status:403,headers:{'Cache-Control':'no-store'}});
 const path=new URL(req.url).pathname;
 if(!['/api/cloud-status','/api/cloud-chat'].includes(path))return json({error:'Yol bulunamadı.'},404);
 if(req.method==='OPTIONS'){
  if(req.headers.get('Access-Control-Request-Method')!=='POST')return json({error:'Yöntem desteklenmiyor.'},405);
  return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Max-Age':'600'}});
 }
 if(req.method!=='POST')return json({error:'Yöntem desteklenmiyor.'},405);
 if(!same((req.headers.get('Authorization')||'').replace(/^Bearer /,''),env.AILEM_ACCESS_TOKEN)||!/^Bearer /.test(req.headers.get('Authorization')||''))return json({error:'Bağlantı anahtarı geçersiz.'},401);
 if(!env.AI||typeof env.AI.run!=='function')return json({error:'Cloudflare AI bağlantısı kurulmamış.'},503);
 let body;try{body=await readBody(req)}catch{return json({error:'İstek geçersiz veya çok büyük.'},400)}
 if(path==='/api/cloud-status')return Object.keys(body).length?json({error:'İstek geçersiz.'},400):json({ok:true,model:MODEL});
 let messages;try{messages=messagesFor(body)}catch{return json({error:'Sohbet isteği geçersiz veya çok uzun.'},400)}
 // Configure Cloudflare's optional native rate-limit binding for a shared family key.
 if(env.CLOUD_RATE_LIMIT){
  try{if(!(await env.CLOUD_RATE_LIMIT.limit({key:'ailem-cloud-family'})).success)return json({error:'Çok fazla istek; biraz bekleyip tekrar dene.'},429,{'Retry-After':'60'})}
  catch{return json({error:'Hız sınırı kontrolü kullanılamıyor.'},503)}
 }
 try{
  const response=await env.AI.run(MODEL,{messages,max_completion_tokens:1000,stream:false});
  return json({answer:answerFrom(response),model:MODEL,limited:response?.choices?.[0]?.finish_reason==='length'});
 }catch{return json({error:'Bulut modeli şu anda yanıt veremedi. Ücretsiz günlük kota dolmuş olabilir; daha sonra yeniden dene.'},503)}
}};
