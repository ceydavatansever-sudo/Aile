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
 if(intent==='smalltalk')return styled('Ben Ailem AI 1.2. Ailem için eğitilmiş, cihazda çalışan küçük bir komut modeliyim. Aile işlerinde yardımcı olabilirim.');
 if(intent==='joke')return answer(persona.joke);
 if(intent==='help'||localAIQuestionFold(raw)==='yardim')return styled('Alışveriş, bugünkü takvim ve görevleri gösterebilirim. Onayından sonra yeni kayıt, not veya oylama ekleyebilirim. Basit hesaplamalar yapabilirim. Örnek: “'+LOCAL_AI_EXAMPLES.add_shopping+'”.');
 if(ASSISTANT_READS.has(intent)){
  // Read requests are limited to the account's existing family-panel access.
  const cue=intent==='list_today'?/\b(bugun|bugunku|takvim|etkinlik|program)\b/:intent==='list_shopping'?/\b(alisveris|market|alinacak|alinacaklari|liste)\w*/:/\b(gorev|gorevler|is|isler|yapilacak)\w*/;
  if(cue.test(fold))return {type:'action',plan:assistantValidateAction(intent,{})}
 }
 if(own(LOCAL_AI_EXAMPLES,intent)){const cue={add_shopping:/\b(?:alisveris|market)\w*/,create_task:/\b(?:gorev|hatirlatma)\w*/,create_calendar:/\b(?:takvim|etkinlik|randevu)\w*/,add_note:/\bnot\w*/,create_poll:/\b(?:oylama|anket)\w*/}[intent];if(cue.test(fold))return styled('Bunu onaylanabilir bir kayda dönüştürmek için şöyle yaz: “'+LOCAL_AI_EXAMPLES[intent]+'”.');}
 return {...styled('Bu isteği henüz anlayamadım. Ben küçük bir yerel modelim; aile paneli komutlarını ve basit hesapları destekliyorum. Ne yapabileceğimi görmek için “yardım” yazabilirsin.'),needsOnline:true}
}

// Ailem AI 1.1: bounded natural-language understanding and a session-local dialogue state.
// Retrieval is from original, curated educational explanations, not an open-ended LLM.
const LOCAL_AI_KNOWLEDGE=[
 ['fotosentez',['fotosentez','bitkiler besin uretir','bitkiler nasil beslenir'],'Bitkiler ışık enerjisini kullanarak su ve karbondioksitten şeker üretir. Bu süreçte oksijen açığa çıkar.','Yapraklar küçük birer güneş enerjili besin fabrikası gibi çalışır.','Bir fasulye bitkisinin yaprakları güneş ışığında fotosentez yapar.'],
 ['yerçekimi',['yercekimi','kutle cekimi','gravite'],'Yerçekimi, kütlesi olan cisimlerin birbirini çekmesidir. Dünya bu nedenle cisimleri merkezine doğru çeker.','Dünya bizi ve eşyaları kendine doğru çeker.','Topu bıraktığında yere düşmesi yerçekimine örnektir.'],
 ['hücre',['hucre','hucreler'],'Hücre canlıların temel yapı birimidir. Hücre zarı iç ortamı ayırır; hücrenin yapısı ve işlevleri canlıya göre değişir.','Hücre, canlıları oluşturan çok küçük bir yapı taşıdır.','Soğan zarını mikroskopla inceleyince çok sayıda hücre görülebilir.'],
 ['atom',['atom','atomlar'],'Atom maddenin kimyasal özelliklerini taşıyan temel birimlerdendir. Çekirdeğinde protonlar ve çoğu atomda nötronlar, çevresinde elektronlar bulunur.','Maddeler çok küçük atomlardan oluşur.','Bir su molekülünde iki hidrojen ve bir oksijen atomu bulunur.'],
 ['su döngüsü',['su dongusu','yagmur nasil olusur','buharlasma'],'Su döngüsünde su buharlaşır, atmosferde yoğunlaşır ve yağış olarak yeryüzüne dönerek dolaşımını sürdürür.','Su ısınınca buhar olur, bulutları oluşturabilir ve yağmur olarak geri döner.','Denizden buharlaşan su bulutlardan yağmur olarak yağabilir.'],
 ['elektrik',['elektrik','elektrik akimi'],'Elektrik, elektrik yükleri ve bunların etkileşimleriyle ilgili olayları kapsar. Akım, yüklerin düzenli hareketidir.','Elektrik akımı, yüklerin bir iletken boyunca hareket etmesidir.','Pil, kablo ve ampulden oluşan kapalı devrede ampul yanabilir.'],
 ['gezegen',['gezegen','gezegenler'],'Gezegen, bir yıldız çevresinde dolanan büyük gök cismidir. Güneş Sistemi sekiz gezegen içerir.','Dünya da Güneş çevresinde dolanan bir gezegendir.','Merkür, Venüs, Dünya ve Mars Güneş Sistemi iç gezegenleridir.'],
 ['Dünya’nın hareketi',['dunya nasil doner','dunyanin hareketi','gece gunduz'],'Dünya kendi ekseni çevresinde döner ve Güneş çevresinde dolanır. Dönüşü gece ve gündüz oluşmasını sağlar.','Dünya döndükçe bir tarafı Güneş’e, öbür tarafı karanlığa yönelir.','Bir küreyi lambanın karşısında döndürerek gece ve gündüzü canlandırabilirsin.'],
 ['volkan',['volkan','yanardag','volkanlar'],'Magma yeryüzüne ulaşabildiğinde lav, gaz ve kül püskürten volkanik etkinlikler oluşabilir.','Yer altındaki sıcak erimiş kaya bazen yüzeye çıkar.','Lav soğuyup katılaşarak yeni kayaçlar oluşturabilir.'],
 ['Güneş',['gunes','gunes sistemi yildizi'],'Güneş, Güneş Sistemi’nin merkezindeki yıldızdır. Enerjisinin büyük kısmı çekirdeğindeki nükleer füzyondan gelir.','Güneş çok sıcak, ışık ve enerji veren bir yıldızdır.','Güneş ışığı bitkilerin fotosentez yapmasına yardımcı olur.'],
 ['Ay',['ay tutulmasi','ay uydusu','ay nasil parlar'],'Ay Dünya’nın doğal uydusudur. Güneş’ten gelen ışığı yansıtır; bize görünen aydınlık kısmı zamanla değişebilir.','Ay kendi ışığını üretmez; Güneş ışığını yansıtır.','Dolunay ve hilal Ay’ın farklı görünen aydınlık evreleridir.'],
 ['kesir',['kesir','kesirler','pay payda'],'Kesir bir bütünün parçalarını gösterir. Pay kaç parçayı aldığımızı, payda bütünün kaç eşit parçaya bölündüğünü gösterir.','Bir bütünün eşit parçalarından bazılarını kesirle yazarız.','Bir pizzanın 8 eşit diliminden 3’ü, 3/8 olarak gösterilir.'],
 ['asal sayı',['asal sayi','asal sayilar'],'Asal sayı, 1’den büyük olup yalnızca 1’e ve kendisine tam bölünebilen doğal sayıdır.','Asal sayının tam olarak iki pozitif böleni vardır.','2, 3, 5, 7 ve 11 asal sayılardır; 1 asal değildir.'],
 ['yüzde',['yuzde','yuzdelik'],'Yüzde, bir miktarın yüz eşit parçaya göre oranını ifade eder. Bir sayının yüzde p’si, sayının p ile çarpılıp 100’e bölünmesiyle bulunur.','Yüzde, yüz üzerinden pay demektir.','200’ün yüzde 25’i: 200 × 25 / 100 = 50.'],
 ['dik üçgen',['dik ucgen','pisagor'],'Dik üçgenin bir açısı 90 derecedir. Pisagor bağıntısına göre dik kenarların kareleri toplamı hipotenüsün karesine eşittir.','Dik üçgenin bir köşesi tam dik açıdır.','Dik kenarları 3 ve 4 olan üçgenin hipotenüsü 5’tir.'],
 ['çevre ve alan',['cevre ve alan','alan nasil bulunur','dikdortgen alan'],'Çevre bir şeklin sınırının uzunluğudur. Alan, iki boyutlu bir bölgenin kapladığı yüzeyi ölçer.','Çevre kenarları, alan şeklin içini ölçer.','Kenarları 3 m ve 5 m olan dikdörtgenin çevresi 16 m, alanı 15 m²’dir.'],
 ['algoritma',['algoritma','algoritmalar'],'Algoritma, bir işi çözmek için belirlenmiş adımlar dizisidir. Bilgisayar programları algoritmaları kod olarak uygular.','Algoritma, bir işi adım adım yapma tarifidir.','İki sayıyı okuyup topladıktan sonra sonucu gösterme bir algoritmadır.'],
 ['internet',['internet','internet nasil calisir'],'İnternet, birbirine bağlı ağlar üzerinden cihazların veri alışverişini sağlayan küresel sistemdir.','İnternet, farklı bilgisayarların birbiriyle veri paylaşmasına yardım eder.','Bir web sayfasını açtığında tarayıcı sunucuya bir istek gönderir.'],
 ['RAM',['ram','bellek ram'],'RAM, cihazın o anda çalıştırdığı programların kullandığı hızlı, geçici bellektir. Çoğu RAM, güç kesildiğinde içeriğini kaybeder.','RAM bilgisayarın açık işleri için kullandığı geçici çalışma alanıdır.','Birçok uygulama açıldığında RAM kullanımı artabilir.'],
 ['işlemci',['islemci','cpu'],'İşlemci (CPU), program komutlarını yürütür ve hesaplamaları gerçekleştirir. Hızı tek bir frekans değerine bağlı değildir.','İşlemci bilgisayarın komutları işleyen bölümüdür.','Bir hesap makinesi uygulamasının işlemleri işlemci tarafından yürütülür.'],
 ['yapay zekâ',['yapay zeka','makine ogrenmesi','ai nedir'],'Yapay zekâ, örüntüleri öğrenme, tahmin, dil işleme veya karar desteği gibi görevleri gerçekleştiren sistemlerin genel adıdır.','Yapay zekâ, bilgisayarın bazı görevlerde örnekleri kullanarak sonuç çıkarmasını sağlar.','Ailem AI, Türkçe cümlelerden öğrenilmiş kelime örüntüleriyle istek türünü tahmin eder.'],
 ['şifreleme',['sifreleme','kriptografi'],'Şifreleme, okunabilir veriyi bir anahtar yardımıyla okunması zor bir biçime dönüştürür. Doğru anahtar ve yöntemle yetkili taraf veriyi okuyabilir.','Şifreleme, bilgiyi bir anahtarla kilitlemeye benzer.','Şifreli bir dosyayı açmak için doğru anahtar gerekir.'],
 ['isim',['isim nedir','isim sozcuk','ad sozcuk'],'İsim (ad), varlıkları, kavramları, durumları veya duyguları karşılayan sözcük türüdür.','İsimler insanları, nesneleri veya kavramları adlandırır.','Kitap, İstanbul ve sevinç birer isimdir.'],
 ['fiil',['fiil','eylem sozcuk'],'Fiil, iş, oluş veya durum bildiren sözcük türüdür. Türkçede zaman ve kişi ekleriyle çekimlenebilir.','Fiiller yapılan işleri veya durumları anlatır.','Koşmak, büyümek ve uyumak fiildir.'],
 ['sıfat',['sifat','on ad'],'Sıfat, bir ismin niteliğini belirten veya onu işaret, sayı gibi özelliklerle belirleyen sözcüktür.','Sıfat bir varlığın nasıl olduğunu veya hangisi olduğunu anlatır.','Kırmızı kalem ifadesindeki kırmızı, kalemi niteleyen sıfattır.'],
 ['ses',['ses nasil yayilir','ses dalgasi'],'Ses, bir ortamda mekanik titreşimler olarak yayılır. Boşlukta sesin yayılması için gerekli madde ortamı yoktur.','Ses, titreşimlerin havada veya başka bir maddede ilerlemesidir.','Bir gitar teli titreştiğinde çevredeki hava da titreşir.'],
 ['ışık',['isik nedir','isik nasil yayilir'],'Işık elektromanyetik ışınımdır; görülebilir ışık bunun gözümüzün algıladığı bölümüdür. Boşlukta yayılabilir.','Işık, görmemizi sağlayan bir enerji türüdür.','Güneş ışığının Dünya’ya ulaşması ışığın boşlukta yayılmasına örnektir.'],
 ['başkentler',['turkiyenin baskenti','turkiye baskenti'],'Türkiye’nin başkenti Ankara’dır.','Türkiye’nin başkenti Ankara.','Ankara başkent, İstanbul ise Türkiye’nin en büyük şehirlerinden biridir.']
];
const LOCAL_AI_WORDS=[['merhaba','hello'],['selam','hi'],['günaydın','good morning'],['iyi geceler','good night'],['iyi akşamlar','good evening'],['teşekkürler','thank you'],['lütfen','please'],['su','water'],['ekmek','bread'],['kitap','book'],['okul','school'],['kalem','pen'],['kedi','cat'],['köpek','dog'],['aile','family'],['arkadaş','friend'],['elma','apple'],['süt','milk'],['ev','home'],['bilgisayar','computer'],['güneş','sun'],['ay','moon'],['dünya','earth'],['mutlu','happy'],['üzgün','sad']];
const LOCAL_AI_QUIZ=[
 ['Türkiye’nin başkenti neresidir?','Ankara','ankara'],['8 × 7 kaç eder?','56','56'],['Su kaç hidrojen atomu içerir? Bir su molekülünü düşün.','2','2|iki'],['Bir haftada kaç gün vardır?','7','7|yedi'],['12 + 19 kaç eder?','31','31'],['Dünya’nın doğal uydusu nedir?','Ay','ay'],['1 metre kaç santimetredir?','100','100|yuz'],['Bir dik açı kaç derecedir?','90','90|doksan'],['Güneş Sistemi’nde kaç gezegen vardır?','8','8|sekiz'],['15 - 9 kaç eder?','6','6|alti']
];
function localAIState(){return {draft:null,topic:null,math:null,quiz:null,quizIndex:0}}
function localAIQuestionFold(v){return localAIFold(v).replace(/[’']/g,'').replace(/[!?.,]+$/,'').replace(/\s+/g,' ').trim()}
function localAIBlocked(raw){
 // Refuse ambiguous, negated, hypothetical and destructive mutations.
 const f=localAIQuestionFold(raw),lead=f.split(':')[0];
 return /\b(?:ekleme|eklemeyelim|eklemeyin|eklemem|olusturma|olusturmayalim|olusturmayin|yazma|yazmayalim|yazmayin|koyma|acma|sil|silme|silebilir misin|silip|iptal et|gonderme|yapma|istemiyorum|istemiyoruz|istemem|sakın|sakin|vazgec)\b/.test(lead)||(/\b(?:diyelim|varsay|ornegin|mesela|degil)\b/.test(lead)&&/\b(?:alisveris|takvim\w*|gorev\w*|oylama\w*|anket\w*|not)\b/.test(lead)&&/\b(?:ekle\w*|yaz\w*|olustur\w*|kaydet\w*|ac\w*)\b/.test(lead))
}
// Token alignment plus small Turkish suffix and typo handling; no external embeddings.
function localAITokenScore(word,alias){
 if(word===alias)return 4;
 if(alias.length>=4&&word.startsWith(alias)&&/^(?:i|u|a|e|yi|yu|ya|ye|si|su|ni|nu|in|un|nin|nun|leri|lari|ler|lar|den|dan|de|da|dir|dur|tir|tur|ini|unu|sini|sunu|inde|unda|nin|nun|nin|ni|nin|imiz|umuz|imizden)$/.test(word.slice(alias.length)))return 3;
 if(alias.length<6||word.length<5||Math.abs(word.length-alias.length)>1)return 0;
 // Bounded one-character edit distance.
 let i=0,j=0,errors=0;
 while(i<word.length&&j<alias.length){if(word[i]===alias[j]){i++;j++;continue}if(++errors>1)return 0;if(word.length===alias.length){i++;j++}else if(word.length>alias.length)i++;else j++}
 return errors+(word.length-i)+(alias.length-j)<=1?2:0
}
function localAIKnowledge(raw){
 const f=localAIQuestionFold(raw),question=/\b(?:nedir|ne demek|ne ise yara\w*|anlat\w*|acikla\w*|bilgi ver\w*|hakkinda|nasil (?:calis\w*|olus\w*|yayil\w*|don\w*|parla\w*)|baskenti)\b/.test(f),words=f.match(/[a-z0-9]+/g)||[];
 const scored=LOCAL_AI_KNOWLEDGE.map((entry,i)=>({entry,i,score:Math.max(...entry[1].map(a=>{
  if(f===a)return 100;
  if(!question)return 0;
  const tokens=a.split(' ');let best=0;
  for(let start=0;start<=words.length-tokens.length;start++){
   const matches=tokens.map((token,k)=>localAITokenScore(words[start+k],token));
   if(matches.every(Boolean))best=Math.max(best,matches.reduce((x,y)=>x+y,0)+tokens.length*5+a.length*.1);
  }
  return best
 }))})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
 return scored.length&&(!scored[1]||scored[0].score-scored[1].score>=.8)?scored[0]:null
}
function localAIExpression(raw,prior){
 let f=localAIQuestionFold(raw);
 if(/^\d{4}-\d{2}-\d{2}$/.test(f))return null;
 // Support common Turkish operator words, a bounded chained expression, and percentages.
 if(prior!==null&&/^(?:sonucu |bunu |onu )(?:\d+(?:[.,]\d+)?)(?: ile)? (?:carp|bol|topla|cikar)$/.test(f)){
  const m=/(\d+(?:[.,]\d+)?)(?: ile)? (carp|bol|topla|cikar)$/.exec(f);f=String(prior)+({carp:'*',bol:'/',topla:'+',cikar:'-'})[m[2]]+m[1]
 }
 const binary=/^(\d+(?:[.,]\d+)?) ile (\d+(?:[.,]\d+)?) (carp|bol|topla|cikar)(?: kac eder)?$/.exec(f);if(binary)f=binary[1]+({carp:'*',bol:'/',topla:'+',cikar:'-'})[binary[3]]+binary[2];
 const percent=/^(\d+(?:[.,]\d+)?)(?:'?[a-z]+)? yuzde (\d+(?:[.,]\d+)?)(?: ?(?:si|sini|i|ini|kac|kac eder|hesapla))*$/.exec(f);
 if(percent)return Number(percent[1].replace(',','.'))*Number(percent[2].replace(',','.'))/100;
 f=f.replace(/^(?:hesapla|kac eder)\s+/,'').replace(/\s*(?:kac eder|kac|nedir|hesapla|sonucu ne|=)$/,'').replace(/\b(?:arti|topla)\b/g,'+').replace(/\b(?:eksi|cikar)\b/g,'-').replace(/\b(?:carpi|kere|carp)\b/g,'*').replace(/\b(?:bolu|bol)\b/g,'/').replace(/×/g,'*').replace(/÷/g,'/').replace(/−/g,'-').replace(/,/g,'.').replace(/\s+/g,'');
 if(!/^[0-9+*/().-]{1,100}$/.test(f)||!/[+*/-]/.test(f))return null;
 const tokens=f.match(/\d+(?:\.\d+)?|[+*/()-]/g)||[];
 if(tokens.join('')!==f||tokens.length>50)return null;
 let i=0,depth=0;
 function factor(){if(++depth>15)throw Error('derin');let t=tokens[i++],value;if(t==='('){value=sum();if(tokens[i++]!==')')throw Error('parantez')}else if(t==='-'||t==='+')value=(t==='-'?-1:1)*factor();else if(t&&/^\d/.test(t))value=Number(t);else throw Error('sayi');depth--;return value}
 function product(){let v=factor();while(tokens[i]==='*'||tokens[i]==='/'){const op=tokens[i++],x=factor();v=op==='*'?v*x:x===0?NaN:v/x}return v}
 function sum(){let v=product();while(tokens[i]==='+'||tokens[i]==='-'){const op=tokens[i++],x=product();v=op==='+'?v+x:v-x}return v}
 try{const n=sum();return i===tokens.length?n:null}catch{return null}
}
function localAIConvert(raw){
 const unit={mm:['uzunluk',.001,'mm'],milimetre:['uzunluk',.001,'mm'],cm:['uzunluk',.01,'cm'],santimetre:['uzunluk',.01,'cm'],m:['uzunluk',1,'m'],metre:['uzunluk',1,'m'],km:['uzunluk',1000,'km'],kilometre:['uzunluk',1000,'km'],mg:['kutle',.001,'mg'],miligram:['kutle',.001,'mg'],g:['kutle',1,'g'],gram:['kutle',1,'g'],kg:['kutle',1000,'kg'],kilogram:['kutle',1000,'kg'],ml:['hacim',.001,'ml'],mililitre:['hacim',.001,'ml'],l:['hacim',1,'L'],litre:['hacim',1,'L'],saniye:['zaman',1,'saniye'],dakika:['zaman',60,'dakika'],saat:['zaman',3600,'saat'],gun:['zaman',86400,'gün'],hafta:['zaman',604800,'hafta']};
 const m=/^(\d+(?:[.,]\d+)?)\s*([a-z]+)\s+(?:kac|olarak)\s+([a-z]+)(?: eder|dir| ol)??$/.exec(localAIQuestionFold(raw));
 if(!m||!own(unit,m[2])||!own(unit,m[3]))return null;
 const a=unit[m[2]],b=unit[m[3]];if(a[0]!==b[0])return 'Bu iki birim farklı türde ölçüleri gösteriyor; birbirine doğrudan çevrilemez.';
 const value=Number(m[1].replace(',','.'))*a[1]/b[1];return Number.isFinite(value)?m[1]+' '+a[2]+' = '+Number(value.toPrecision(12)).toLocaleString('tr-TR',{maximumFractionDigits:10})+' '+b[2]:'Sayı çok büyük.';
}
function localAIDayPhrase(raw,today){
 const f=localAIQuestionFold(raw),m=/(?:^|\s)(bugun|yarin|obur gun|\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{4})(?=\s|$)/.exec(f);
 if(!m)return null;const date=localAIDate(m[1],today);
 return validDateKey(date)?date:null
}
function localAIExtractTime(raw){const f=localAIQuestionFold(raw),m=/\b(?:saat\s*)?(\d{1,2})[.:](\d{2})(?:da|de|te|ta)?\b|\bsaat\s+(\d{1,2})(?:da|de|te|ta)?\b/.exec(f);if(!m)return '';const time=m[3]?m[3].padStart(2,'0')+':00':m[1].padStart(2,'0')+':'+m[2];return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)?time:null}
function localAIFormat(n){return Number(n.toPrecision(12)).toLocaleString('tr-TR',{maximumFractionDigits:10})}
function localAIIntentDraft(raw,today){
 // Parse explicit natural-language requests; the trained classifier is used when
 // a domain is clear but fields are missing. Never infer arbitrary write intent.
 const txt=raw.replace(/[!?]+$/,'').trim(),f=localAIFold(txt);
 if(f.length!==txt.length||/[;\n|]/.test(txt))return null;
 const polite='(?: lütfen| lutfen)?',verb='(?:ekle|yaz|koy|ekler misin|yazar misin|koyar misin|ekleyebilir misin|yazabilir misin|kaydet|kaydeder misin|eklensin)';
 for(const re of [new RegExp('^(?:lutfen )?(?:alisveris listesine|alisverise|market listesine) (.+?) '+verb+polite+'$'),new RegExp('^(?:lutfen )?(.+?) (?:de |da )?(?:alisveris listesine|alisverise|market listesine) '+verb+polite+'$')]){
  const m=re.exec(f);if(m&&!/\b(?:ekle|sil|gonder|olustur|istiyorum|mi|mu|veya)\b/.test(m[1])){const start=f.indexOf(m[1]);return {action:'add_shopping',args:{title:txt.slice(start,start+m[1].length),text:''}}}
 }
 const intent=localAIClassify(txt).intent,write=/\b(?:ekle\w*|olustur\w*|kaydet\w*|yaz\w*|ac\w*|not et|gorev ver|planla\w*|yapalim)\b/.test(f);
 if(!write)return null;
 const date=localAIDayPhrase(txt,today),time=localAIExtractTime(txt);
 if(time===null)return {error:'Saat geçersiz görünüyor. Örneğin 18:30 yazabilirsin.'};
 if(/\b(?:takvim\w*|etkinlik\w*|randevu\w*)\b/.test(f)&&(intent==='create_calendar'||/\btakvime\b/.test(f))){
  let title='';
  // With a sentence such as “Yarın saat 18'de aile yemeği var, takvime yaz.”
  const m=/^(?:(?:bugun|yarin|obur gun|\d{4}-\d{2}-\d{2}) )?(?:saat \d{1,2}(?:[.:]\d{2})?(?:['’]?(?:da|de|ta|te))? )?(.+?) (?:var,? )?(?:takvime (?:yaz|ekle|kaydet)(?:r misin)?|etkinligi olustur)(?: lutfen)?$/.exec(f);
  if(m&&!/\b(?:takvim|etkinlik|randevu|saat|yarin|bugun)\b/.test(m[1])){const start=f.indexOf(m[1]);title=txt.slice(start,start+m[1].length).trim()}
  return {action:'create_calendar',args:{title,date:date||'',time:time||'',text:''}}
 }
 if(/\b(?:gorev\w*|hatirlatma\w*)\b/.test(f)&&intent==='create_task'){
  let title='',assigned='';
  let rest=txt;
  for(const name of names){const nf=localAIFold(name),re=new RegExp('^'+nf+"(?:['’]?(?:e|a|ye|ya)| icin)\\s+");const match=re.exec(localAIFold(rest));if(match){assigned=name;rest=rest.slice(match[0].length);break}}
  const m=/^(?:(?:bugun|yarin|obur gun|\d{4}-\d{2}-\d{2}) )?(?:saat \d{1,2}(?:[.:]\d{2})?(?:['’]?(?:da|de|ta|te))? )?(.+?) (?:gorevi (?:ver|olustur|ekle|kaydet)|icin gorev olustur|gorevlere yaz)(?: lutfen)?$/.exec(localAIFold(rest));
  if(m&&!/\b(?:gorev\w*|hatirlatma\w*|saat|bugun|yarin)\b/.test(m[1])){const start=localAIFold(rest).indexOf(m[1]);title=rest.slice(start,start+m[1].length)}
  return {action:'create_task',args:{title,date:date||'',time:time||'',assigned,text:''}}
 }
 if(/\bnot\w*\b/.test(f)&&intent==='add_note'){
  const m=/^(?:sunu |bunu )?not et[: ]+(.+)$/.exec(f);
  if(m)return {action:'add_note',args:{title:'Not',text:txt.slice(f.indexOf(m[1]))}};
  return {action:'add_note',args:{title:'',text:''}}
 }
 if(/\b(?:oylama\w*|anket\w*)\b/.test(f)&&intent==='create_poll')return {action:'create_poll',args:{title:'',options:[]}};
 if(/\b(?:alisveris|market listesi)\b/.test(f)&&intent==='add_shopping')return {action:'add_shopping',args:{title:'',text:''}};
 return null
}
function localAIDraftNext(state,draft,styled){
 const a=draft.args,action=draft.action;
 let need='',q='';
 if(!a.title){need='title';q=action==='add_shopping'?'Listeye hangi ürünü ekleyelim?':action==='create_task'?'Görevin adı ne olsun?':action==='create_calendar'?'Etkinliğin adı ne olsun?':action==='create_poll'?'Oylamanın sorusu ne olsun?':'Notun başlığı ne olsun?'}
 else if((action==='create_calendar'||(action==='create_task'&&a.time))&&!a.date){need='date';q='Hangi gün olsun? Örneğin yarın veya 2027-01-10.'}
 else if(action==='add_note'&&!a.text){need='text';q='Notun içeriği ne olsun?'}
 else if(action==='create_poll'&&a.options.length<2){need='options';q='İki ile altı seçenek yaz. Örneğin Pizza | Makarna.'}
 if(need){state.draft={action,args:a,need};return styled(q+' İptal etmek için “vazgeç” yazabilirsin.')}
 state.draft=null;
 try{return {type:'action',plan:assistantValidateAction(action,a)}}catch(e){return styled('Bilgileri doğrulayamadım: '+String(e.message||'Tekrar dene.').replace(/Gemini/g,'Ailem AI'))}
}
function localAIDialogue(owner,text,banter,today,state,now=new Date()){
 const persona=localAIPersona(owner),raw=String(text||'').trim().normalize('NFC'),f=localAIQuestionFold(raw),styled=msg=>({type:'answer',text:persona.prefix+msg});
 if(!raw||raw.length>1600)return styled('Kısa bir istek yazabilir misin?');
 if(/^(?:vazgec|iptal|iptal et|bos ver|bosver|yeni konu)$/.test(f)){state.draft=null;state.quiz=null;return styled('Tamam, bekleyen isteği iptal ettim.')}
 if(state.draft){
  if(localAIBlocked(raw)){state.draft=null;return styled('Bekleyen isteği iptal ettim. Hiçbir kayıt oluşturulmadı.')}
  // A new complete question is not mistaken for a missing slot.
  if(/\b(?:nedir|ne demek|nasil|kac eder|goster|olustur|ekle|sil|soyle)\b/.test(f)){state.draft=null}
  else{
   const d=state.draft,a=d.args;
   if(d.need==='date'){const date=localAIDayPhrase(raw,today),time=localAIExtractTime(raw);if(!date||time===null||!/^((?:bugun|yarin|obur gun|\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{4})(?: (?:saat )?\d{1,2}(?:[.:]\d{2})?(?:da|de|ta|te)?)?)$/.test(f))return styled('Tarihi anlayamadım. Örneğin “yarın saat 18:00” yaz.');a.date=date;if(time)a.time=time}
   else if(d.need==='options'){const options=raw.split(/[|,]/).map(x=>x.trim()).filter(Boolean);if(options.length<2||options.length>6)return styled('Seçenekleri | işaretiyle ayır: Pizza | Makarna.');a.options=options}
   else {if((/[?]/.test(raw)&&!(d.action==='create_poll'&&d.need==='title'))||raw.length>(d.need==='title'?160:3000))return styled('Lütfen sadece eksik bilgiyi yaz veya “vazgeç” de.');a[d.need]=raw}
   return localAIDraftNext(state,d,styled)
  }
 }
 const explicit=localAIBlocked(raw)?null:(()=>{try{return localAIExplicitPlan(raw,today)}catch{return null}})();
 if(explicit){state.quiz=null;return explicit}
 if(localAIBlocked(raw))return styled('Bu isteği kayıt işlemi olarak uygulamıyorum. Yeni ve açık bir istek yazabilirsin.');
 const conversion=localAIConvert(raw);if(conversion){state.quiz=null;return styled(conversion)}
 const math=localAIExpression(raw,state.math);
 if(math!==null){state.quiz=null;if(!Number.isFinite(math))return styled('Bu işlemin sonucu tanımlı değil veya çok büyük. Sıfıra bölme yapılamaz.');state.math=math;return styled('Sonuç: '+localAIFormat(math))}
 if(/\b(?:saat kac|su an saat|tarih ne|tarihi soyle|hangi gun|ayin kaci|gunlerden ne|hangi gundeyiz|kacinci ay)\b/.test(f)&&!f.includes('takvim')){
  const [y,m,d]=today.split('-').map(Number),dt=new Date(y,m-1,d+(f.includes('yarin')?1:0));
  return styled(f.includes('saat')?'Cihazındaki saat '+now.toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'})+'.':dt.toLocaleDateString('tr-TR',{weekday:'long',year:'numeric',month:'long',day:'numeric'}))
 }
 const knowledge=localAIKnowledge(raw);
 if(knowledge){state.quiz=null;state.topic=knowledge.i;return styled(knowledge.entry[2]+' İstersen bir örnek de verebilirim.')}
 if(state.topic!==null&&/^(?:daha basit anlat|anlamadim(?: tekrar anlat)?|kisa(?:ca)? anlat|biraz daha anlat|bunu aciklar misin|onu tekrar soyle|tekrar anlat|ornek (?:ver|verir misin)|bir ornek ver|baska ornek|devam et|neden boyle)$/.test(f)){
  const entry=LOCAL_AI_KNOWLEDGE[state.topic];if(entry)return styled(f.includes('ornek')||f==='devam et'?entry[4]:entry[3])
 }
 if(/\b(?:ingilizce\w*|turkce\w*|ceviri\w*)\b/.test(f)){
  const toEnglish=/\bingilizce\w*\b/.test(f),idx=toEnglish?0:1,query=f.replace(/\b(?:ingilizce\w*|turkce\w*|nasil|denir|ne|demek|nedir|cevir|soyle|soylenir|anlami)\b/g,'').replace(/\s+/g,' ').trim();
  const pair=LOCAL_AI_WORDS.find(p=>localAIFold(p[idx])===query);return pair?styled('“'+pair[idx]+'” → “'+pair[1-idx]+'”'):{...styled('Yerel sözlüğüm şu an sınırlı. Bu kelimeyi bulamadım; Gemini desteğini ayrıca kullanabilirsin.'),needsOnline:true}
 }
 if(/\b(?:bilgi yarismasi|quiz|test sorusu|soru sor|matematik sorusu|genel kulturden sina)\b/.test(f)){
  const i=state.quizIndex++%LOCAL_AI_QUIZ.length;state.quiz=i;return styled(LOCAL_AI_QUIZ[i][0]+' Cevabını yaz.')
 }
 if(state.quiz!==null){
  const q=LOCAL_AI_QUIZ[state.quiz];state.quiz=null;
  if(f.split(' ').length<=4&&!/[?]/.test(raw)){return styled(q[2].split('|').includes(f)?'Doğru cevap! 🎉 Yeni soru için “bana soru sor” yaz.':'Cevap: '+q[1]+'. Bir sonraki soruyu ister misin?')}
 }
 const draft=localAIIntentDraft(raw,today);if(draft){state.topic=null;if(draft.error)return styled(draft.error);return localAIDraftNext(state,draft,styled)}
 const intent=localAIClassify(raw).intent;
 if(intent==='mood'&&/\b(?:uzgunum|moralsizim|yoruldum|sikiliyor|keyfim|moralim|stresliyim|yorgun|mutluyum|heyecanliyim|mutlu|harika)\b/.test(f))return styled(/\b(?:mutlu|mutluyum|harika|heyecanliyim)\b/.test(f)?'Güzel! İstersen bugün seni mutlu eden şeyi anlat.':'Üzgün veya yorgun hissetmek zor olabilir. İstersen ne olduğunu anlat; dinleyebilirim.')
 if(intent==='help'||f==='yardim')return styled('Doğal cümlelerle aile işleri, hesaplama, birim çevirisi, tarih-saat, temel fen ve matematik bilgisi, küçük İngilizce sözlük ve bilgi yarışması isteyebilirsin. Örnek: “Ekmeği alışveriş listesine yazar mısın?”, “Fotosentez nedir?”, “(8+4)*3 kaç eder?”. Eksik kayıt bilgilerini sorarım; hiçbir kayıt onaysız eklenmez.')
 if(intent==='smalltalk'&&/\b(?:nasilsin|naber|kimsin|adin|modelsin|yapiyorsun|keyfin|gidiyor|hissediyorsun|haber)\b/.test(f))return styled('Ben Ailem AI 1.2. Cümlelerdeki amacı ve ayrıntıları tahmin eden, kısa süreli sohbet bağlamıyla çalışan yerel bir modelim. Ne konuşmak istersin?')
 if(['knowledge','clock','math','conversion','mood','quiz','translation','followup'].includes(intent))return {...styled('Ne istediğini tam çözemedim veya bu konu henüz yerel bilgimde yok. Başka şekilde sorabilir veya Gemini desteğini kullanabilirsin.'),needsOnline:true}
 if(/\b(?:kimdir|nedir|ne demek|neden|nasil|hangi|kac|anlat\w*|acikla\w*|bilgi ver)\b/.test(f)&&!['list_today','list_shopping','list_tasks','add_shopping','create_task','create_calendar','add_note','create_poll','help'].includes(intent))return {...styled('Bu soruya yerel bilgilerimle güvenilir bir yanıt veremedim.'),needsOnline:true};
 return localAIAnswer(owner,raw,banter,today)
}
