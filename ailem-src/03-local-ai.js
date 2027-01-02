// Ailem AI 1.0. The classifier is trained on synthetic Turkish phrases; it runs on-device.
// The typed request is classified, never executed as code. All writes use assistantValidateAction
// and the existing explicit-confirmation flow. The classifier is not a general generative LLM.
const LOCAL_AI_PERSONAS=Object.freeze({
 'Alican':Object.freeze({label:'Analitik',intro:'Doğrudan, düzenli ve kısa yanıtlar.',greeting:'Merhaba Alican. Hangi konuda yardımcı olayım?',thanks:'Rica ederim. Başka bir işlem varsa hazırım.',prefix:'Özet: ',joke:'Plan kusursuzdu. Sonra bir toplantı daha eklendi.'}),
 'Ceyda':Object.freeze({label:'Sıcak ve pratik',intro:'Samimi, düzenli ve günlük işlere odaklanan yanıtlar.',greeting:'Merhaba Ceyda! Bugün işleri birlikte kolaylaştıralım.',thanks:'Rica ederim! İşlerini biraz olsun kolaylaştırabildiysem ne güzel.',prefix:'Tabii, birlikte hallederiz. ',joke:'Alışveriş listesini hazırladım; listenin alışveriş listesi de lazım olacak galiba! 😄'}),
 'Aslıhan':Object.freeze({label:'Sade ve anlaşılır',intro:'Daha büyük yazılar, kısa cümleler ve adım adım anlatım.',greeting:'Merhaba Aslıhan. Size nasıl yardımcı olabilirim?',thanks:'Rica ederim. Yardım etmekten memnun oldum.',prefix:'Elbette. ',joke:'Takvim bana bugün çok iş olduğunu söyledi. Ben de önce bir çay molası önerdim. 😊'}),
 'Ömer':Object.freeze({label:'Neşeli ve hafif şakacı',intro:'Eğlenceli, tatlı takılmalar; kırıcı sözler yok.',greeting:'Selam Ömer! Küçük patron bugün hangi görevi veriyor? 😄',thanks:'İşte bu! Bir görev daha tamamlandı. ⭐',prefix:'Hop, mini patron! ',joke:'Senin hızına yetişmek için yapay zekânın bile spor yapması lazım! 😄'}),
 'Yusuf Alp':Object.freeze({label:'Enerjik',intro:'Samimi ve eğlenceli. İstersen şaka modunu açabilirsin.',greeting:'Selam Yusuf Alp! Hazırım kanka, ne yapıyoruz?',thanks:'Eyvallah kanka! Başka görev varsa gönder.',prefix:'Tamam kanka, ',joke:'Kanka, bir yapay zekâyı bile mesaiye bıraktın. Bu yetenek başka seviye! 😄'})
});
const LOCAL_AI_DEFAULT=Object.freeze({label:'Dengeli',intro:'Kısa ve anlaşılır yanıtlar.',greeting:'Merhaba! Nasıl yardımcı olayım?',thanks:'Rica ederim.',prefix:'',joke:'Yapay zekânın takvimi bile bazen fazla dolu! 😄'});
function localAIPersona(owner){return own(LOCAL_AI_PERSONAS,owner)?LOCAL_AI_PERSONAS[owner]:LOCAL_AI_DEFAULT}
function localAIFold(s){return String(s||'').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i')}
function localAIFeatures(text){
 const words=localAIFold(text).match(/[a-z0-9]+/g)||[],features=new Set();
 for(let i=0;i<words.length;i++){const w=words[i];features.add('w:'+w);if(w.length>=4)features.add('p:'+w.slice(0,3));if(i)features.add('b:'+words[i-1]+' '+w)}
 return features
}
function localAIClassify(text,model=LOCAL_AI_MODEL){
 const features=localAIFeatures(text),known=[...features].filter(f=>own(model.vocabulary,f));
 if(!known.length)return {intent:'unsupported',margin:0,known:0};
 const size=Object.keys(model.vocabulary).length,total=model.examples.reduce((a,b)=>a+b,0);
 const scores=model.labels.map((label,i)=>{
  let score=Math.log(model.examples[i]/total);
  const denom=Math.log(model.totals[i]+size);
  for(const f of known)score+=Math.log(model.vocabulary[f][i]+1)-denom;
  return {label,score}
 }).sort((a,b)=>b.score-a.score);
 const margin=scores[0].score-scores[1].score;
 // Explicit uncertainty is returned rather than inventing a conversational answer.
 return {intent:known.length<2&&margin<1.1||margin<0.65?'unsupported':scores[0].label,margin,known:known.length}
}
function localAIDate(raw,today){
 const text=localAIFold(raw).trim();
 const offsets={'bugun':0,'yarin':1,'obur gun':2};
 if(own(offsets,text)){
  const [y,m,d]=today.split('-').map(Number),date=new Date(y,m-1,d+offsets[text]);
  return dateKey(date)
 }
 const tr=/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(text);
 if(tr)return tr[3]+'-'+tr[2].padStart(2,'0')+'-'+tr[1].padStart(2,'0');
 return text
}
function localAITime(raw){return String(raw||'').trim().replace('.',':').replace(/^(\d):/,'0$1:')}
const LOCAL_AI_EXAMPLES=Object.freeze({
 add_shopping:'Alışveriş listesine süt ekle',
 create_task:'Görev oluştur: Kitap oku | yarın | 18:00',
 create_calendar:'Takvime ekle: Aile yemeği | yarın | 19:00',
 add_note:'Not ekle: Tatil | Piknik hazırlığı yap',
 create_poll:'Oylama oluştur: Ne yiyelim? | Pizza | Makarna'
});
function localAIExplicitPlan(raw,today){
 const text=raw.normalize('NFC').trim(),fold=localAIFold(text),colon=text.indexOf(':');
 let action=null,args=null;
 // Exact structured commands: title | optional fields. Preserve Turkish original text.
 if(colon>=0){
  const lead=localAIFold(text.slice(0,colon)).trim(),parts=text.slice(colon+1).split('|').map(x=>x.trim());
  if(/^(alisveris(?: listesine|e)? (?:ekle|yaz)|alisverise (?:ekle|yaz))$/.test(lead)&&parts.length<=2){action='add_shopping';args={title:parts[0],text:parts[1]||''}}
  else if(/^(gorev|hatirlatma) (?:olustur|ekle|yaz)$/.test(lead)&&parts.length<=4){action='create_task';args={title:parts[0],date:localAIDate(parts[1]||'',today),time:localAITime(parts[2]),assigned:parts[3]||'',text:''}}
  else if(/^(takvime ekle|takvim etkinligi (?:olustur|ekle)|etkinlik olustur)$/.test(lead)&&parts.length<=3){action='create_calendar';args={title:parts[0],date:localAIDate(parts[1]||'',today),time:localAITime(parts[2]),text:''}}
  else if(/^(?:aile )?not (?:ekle|olustur|yaz)$/.test(lead)&&parts.length===2){action='add_note';args={title:parts[0],text:parts[1]}}
  else if(/^(?:aile )?(?:oylama|anket) (?:olustur|ac|ekle|baslat)$/.test(lead)&&parts.length>=3&&parts.length<=7){action='create_poll';args={title:parts[0],options:parts.slice(1)}}
 }
 // Natural phrases supported only when their delimiters are unambiguous.
 if(!action&&fold.length===text.length&&!/[;\n|]/.test(text)){
  const shopping=/^(?:alisveris listesine|alisverise) (.+) (?:ekle|yaz|koy)$/.exec(fold);
  if(shopping&&!/\b(?:ekle|olustur|sil|gonder|iptal et)\b/.test(shopping[1])){
   const start=fold.indexOf(shopping[1]);action='add_shopping';args={title:text.slice(start,start+shopping[1].length),text:''}
  }
  const calendar=/^(bugun|yarin|obur gun|\d{4}-\d{2}-\d{2})(?: (\d{1,2}[.:]\d{2}))? icin (.+) etkinligi olustur$/.exec(fold);
  if(!action&&calendar){const titleStart=fold.indexOf(' icin ')+6;action='create_calendar';args={title:text.slice(titleStart,titleStart+calendar[3].length),date:localAIDate(calendar[1],today),time:localAITime(calendar[2]),text:''}}
 }
 if(!action)return null;
 return {type:'action',plan:assistantValidateAction(action,args)}
}
function localAIAnswer(owner,text,banter=false,today=dateKey()){
 const persona=localAIPersona(owner),raw=String(text||'').trim().normalize('NFC'),fold=localAIFold(raw);
 const answer=message=>({type:'answer',text:message}),styled=message=>answer(persona.prefix+message);
 if(!raw||raw.length>1600)return answer('Kısa bir istek yazabilir misin?');
 // Mild banter is explicitly requested AND opted in for Yusuf Alp only, never for normal tasks.
 if(/^(?:bana takil|beni roastla|roast me|bana laf at|beni hafif roastla)[!? .]*$/.test(fold)){
  if(owner==='Yusuf Alp'&&banter===true)return answer('Lan mal 😄 Şaka modu açık, alınmak yok! Haydi, sıradaki komutu gönder.');
  return answer(persona.joke)
 }
 // Negated or destructive requests never turn into write proposals.
 const normalized=fold.replace(/[!?.,]+$/,'');
 if(/(?:^|\s)(?:ekleme|olusturma|yazma|koyma|acma|sil|silebilir misin|iptal et|gonderme|yapma)(?:\s|$)/.test(normalized)&&!raw.includes(':'))return styled('Bu isteği işlem olarak uygulamıyorum. Ne yapmak istediğini tekrar açıkça yazabilirsin.');
 try{const explicit=localAIExplicitPlan(raw,today);if(explicit)return explicit}
 catch(e){return styled('Bir alan eksik veya geçersiz. '+String(e.message||'Komutu yeniden yaz.').replace(/Gemini/g,'Ailem AI'))}
 const math=/^(-?\d{1,12}(?:[.,]\d{1,8})?)\s*([+*×/÷−-])\s*(-?\d{1,12}(?:[.,]\d{1,8})?)\s*(?:=|kac(?: eder)?|nedir)?[? ]*$/.exec(fold);
 if(math){
  const x=Number(math[1].replace(',','.')),y=Number(math[3].replace(',','.')),operator=math[2],value=operator==='+'?x+y:operator==='-'||operator==='−'?x-y:operator==='*'||operator==='×'?x*y:y!==0?x/y:NaN;
  return Number.isFinite(value)?styled('Sonuç: '+Number(value.toPrecision(12)).toLocaleString('tr-TR',{maximumFractionDigits:10})):answer('Sıfıra bölme yapılamaz.')
 }
 const {intent}=localAIClassify(raw);
 if(intent==='greeting')return answer(persona.greeting);
 if(intent==='thanks')return answer(persona.thanks);
 if(intent==='smalltalk')return styled('Ben Ailem AI 1.0. Ailem için eğitilmiş, cihazda çalışan küçük bir komut modeliyim. Aile işlerinde yardımcı olabilirim.');
 if(intent==='joke')return answer(persona.joke);
 if(intent==='help')return styled('Alışveriş, bugünkü takvim ve görevleri gösterebilirim. Onayından sonra yeni kayıt, not veya oylama ekleyebilirim. Basit hesaplamalar yapabilirim. Örnek: “'+LOCAL_AI_EXAMPLES.add_shopping+'”.');
 if(ASSISTANT_READS.has(intent)){
  // Read requests are limited to the account's existing family-panel access.
  const cue=intent==='list_today'?/\b(bugun|bugunku|takvim|etkinlik|program)\b/:intent==='list_shopping'?/\b(alisveris|market|alinacak|alinacaklari|liste)\w*/:/\b(gorev|gorevler|is|isler|yapilacak)\w*/;
  if(cue.test(fold))return {type:'action',plan:assistantValidateAction(intent,{})}
 }
 if(own(LOCAL_AI_EXAMPLES,intent))return styled('Bunu onaylanabilir bir kayda dönüştürmek için şöyle yaz: “'+LOCAL_AI_EXAMPLES[intent]+'”.');
 return styled('Bu isteği henüz anlayamadım. Ben küçük bir yerel modelim; aile paneli komutlarını ve basit hesapları destekliyorum. Ne yapabileceğimi görmek için “yardım” yazabilirsin.')
}
