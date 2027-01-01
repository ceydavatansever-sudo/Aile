// Kur'an-ı Kerim: Uthmani edition served verbatim by Al Quran Cloud.
// Reader state is account-local, encrypted in the existing vault; no P2P or AI transmission.
const QURAN_NAMES='Fâtiha|Bakara|Âl-i İmrân|Nisâ|Mâide|En‘âm|A‘râf|Enfâl|Tevbe|Yûnus|Hûd|Yûsuf|Ra‘d|İbrâhîm|Hicr|Nahl|İsrâ|Kehf|Meryem|Tâhâ|Enbiyâ|Hac|Mü’minûn|Nûr|Furkân|Şuarâ|Neml|Kasas|Ankebût|Rûm|Lokmân|Secde|Ahzâb|Sebe’|Fâtır|Yâsîn|Sâffât|Sâd|Zümer|Mü’min (Gâfir)|Fussilet|Şûrâ|Zuhruf|Duhân|Câsiye|Ahkâf|Muhammed|Fetih|Hucurât|Kâf|Zâriyât|Tûr|Necm|Kamer|Rahmân|Vâkıa|Hadîd|Mücâdele|Haşr|Mümtehine|Saf|Cum‘a|Münâfikûn|Teğâbün|Talâk|Tahrîm|Mülk|Kalem|Hâkka|Meâric|Nûh|Cin|Müzzemmil|Müddessir|Kıyâme|İnsân|Mürselât|Nebe’|Nâziât|Abese|Tekvîr|İnfitâr|Mutaffifîn|İnşikâk|Bürûc|Târık|A‘lâ|Gâşiye|Fecr|Beled|Şems|Leyl|Duha|İnşirâh|Tîn|Alak|Kadir|Beyyine|Zilzâl|Âdiyât|Kâria|Tekâsür|Asr|Hümeze|Fîl|Kureyş|Mâûn|Kevser|Kâfirûn|Nasr|Tebbet (Mesed)|İhlâs|Felak|Nâs'.split('|');
const QURAN_COUNTS=[7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];
const QURAN_ENDPOINTS=['https://api.alquran.cloud/v1/surah/','https://alquran.api.islamic.network/v1/surah/'];
const quranCache=new Map();let quranPending=null;
function cancelQuranRequest(){if(quranPending){try{quranPending.abort()}catch(e){}quranPending=null}}
function validSurah(n){return Number.isInteger(n)&&n>=1&&n<=114}
function quranBookmark(owner){const b=vaultConfig?.quranBookmarks?.[owner];return b&&validSurah(b.surah)&&Number.isInteger(b.ayah)&&b.ayah>=1&&b.ayah<=QURAN_COUNTS[b.surah-1]?{surah:b.surah,ayah:b.ayah}:null}
function quranSearchKey(s){return String(s).toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f‘’'\s-]/g,'').replace(/ı/g,'i')}
function verifiedQuranResponse(payload,n){
 const d=payload?.data;
 if(payload?.code!==200||!d||d.number!==n||d.edition?.identifier!=='quran-uthmani'||!Array.isArray(d.ayahs)||d.ayahs.length!==QURAN_COUNTS[n-1])throw Error('Sure metni doğrulanamadı.');
 const result=d.ayahs.map((a,i)=>{
  if(a?.numberInSurah!==i+1||typeof a.text!=='string'||!a.text.trim()||a.text.length>12000||!/[\u0600-\u06ff]/.test(a.text))throw Error('Ayet dizilimi doğrulanamadı.');
  return {number:a.numberInSurah,text:a.text}
 });return result
}
async function loadQuranSurah(n,signal){
 if(!validSurah(n))throw Error('Geçersiz sure.');
 if(quranCache.has(n))return quranCache.get(n);
 for(const base of QURAN_ENDPOINTS){
  if(signal.aborted)throw Error('İşlem durduruldu.');
  const controller=new AbortController(),abort=()=>controller.abort(),timeout=setTimeout(abort,10000);signal.addEventListener('abort',abort,{once:true});
  try{
   const r=await fetch(base+n+'/quran-uthmani',{method:'GET',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:controller.signal});
   if(!r.ok)throw Error('Kaynak yanıt veremedi.');
   const verses=verifiedQuranResponse(await r.json(),n);
   if(signal.aborted)throw Error('İşlem durduruldu.');
   if(quranCache.size>=12)quranCache.delete(quranCache.keys().next().value);
   quranCache.set(n,verses);return verses
  }catch(e){if(signal.aborted)throw e}
  finally{clearTimeout(timeout);signal.removeEventListener('abort',abort)}
 }
 throw Error('Kur’an metnine şu anda ulaşılamıyor. İnternet bağlantını kontrol edip tekrar dene veya Diyanet’in Kur’an sitesini aç.')
}
function quranPanel(){
 if(!user||!vaultKey)return login();
 cancelQuranRequest();view='quran';header();const owner=user,config=vaultConfig,panel=el('div',undefined,'family-section quran-section'),status=el('p','','panel-status'),area=el('div',undefined,'quran-ayahs');
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 panel.append(sectionTop('📖','Kur’an-ı Kerim'));
 const control=el('div',undefined,'quran-controls'),search=el('input'),picker=el('select'),jump=el('input'),book=el('p','','quran-bookmark'),heading=el('h3','','quran-title');
 search.type='search';search.placeholder='Sure ara (örn. Yâsîn)';search.setAttribute('aria-label','Sure ara');
 picker.setAttribute('aria-label','Sure seç');jump.type='number';jump.min='1';jump.step='1';jump.setAttribute('aria-label','Ayet numarası');jump.placeholder='Ayet no';
 let n=quranBookmark(owner)?.surah||1,currentAyah=quranBookmark(owner)?.ayah||1,loaded=false,font=32,rows=[];
 const size=el('span','32 px'),prev=tinyButton('← Önceki sure',()=>{search.value='';choose(n-1)}),next=tinyButton('Sonraki sure →',()=>{search.value='';choose(n+1)}),go=tinyButton('Ayete git',()=>scrollToAyah(Number(jump.value))),retry=tinyButton('Tekrar dene',()=>choose(n,currentAyah));retry.hidden=true;
 const small=tinyButton('A−',()=>{font=Math.max(24,font-4);area.style.setProperty('--quran-font',font+'px');size.textContent=font+' px'}),large=tinyButton('A+',()=>{font=Math.min(52,font+4);area.style.setProperty('--quran-font',font+'px');size.textContent=font+' px'});
 const resume=tinyButton('Kaldığım yer',()=>{const b=quranBookmark(owner);if(b){search.value='';choose(b.surah,b.ayah)}});
 function updateBookmark(){const b=quranBookmark(owner);book.textContent=b?'Ayraç: '+QURAN_NAMES[b.surah-1]+' · '+b.ayah+'. ayet':'Henüz ayraç yok.';resume.disabled=!b}
 function options(){
  const q=quranSearchKey(search.value.trim());const hits=QURAN_NAMES.map((name,i)=>({name,num:i+1})).filter(x=>!q||quranSearchKey(x.name).includes(q)||String(x.num)===q);
  picker.replaceChildren();
  if(!hits.length){const empty=el('option','Sure bulunamadı');empty.value='';empty.disabled=true;picker.append(empty);picker.disabled=true;return}
  picker.disabled=false;
  for(const x of hits){const o=el('option',x.num+'. '+x.name+' · '+QURAN_COUNTS[x.num-1]+' ayet');o.value=String(x.num);picker.append(o)}
  if(hits.some(x=>x.num===n))picker.value=String(n);else{const prompt=el('option','Sure seç');prompt.value='';prompt.disabled=true;picker.prepend(prompt);picker.value=''}
 }
 function scrollToAyah(a){if(!loaded||!Number.isInteger(a)||a<1||a>rows.length){status.textContent='1 ile '+QURAN_COUNTS[n-1]+' arasında bir ayet numarası gir.';return}currentAyah=a;jump.value=String(a);rows[a-1].scrollIntoView({behavior:'smooth',block:'center'});rows[a-1].focus({preventScroll:true});status.textContent=a+'. ayet gösteriliyor.'}
 function render(verses,target){
  area.replaceChildren();rows=[];loaded=true;
  for(const v of verses){const row=el('article',undefined,'quran-ayah');row.tabIndex=-1;const head=el('div',undefined,'quran-ayah-head'),number=el('span',n+':'+v.number,'quran-number'),mark=tinyButton('Ayraç koy',async()=>{
   if(!vaultKey||locking||user!==owner||vaultConfig!==config||view!=='quran')return;mark.disabled=true;const surah=n,all=config.quranBookmarks||(config.quranBookmarks=dict()),old=all[owner];all[owner]={surah,ayah:v.number};if(!await save()){all[owner]=old;status.textContent='Ayraç kaydedilemedi.'}else if(view==='quran'&&user===owner){updateBookmark();status.textContent=QURAN_NAMES[surah-1]+' '+v.number+'. ayet kaydedildi.'}mark.disabled=false
  });mark.setAttribute('aria-label',v.number+'. ayeti kaldığım yer olarak kaydet');head.append(number,mark);const ar=el('p',v.text,'quran-arabic');ar.dir='rtl';ar.lang='ar';row.append(head,ar);area.append(row);rows.push(row)}
  status.textContent=QURAN_NAMES[n-1]+' suresi · '+verses.length+' ayet';jump.disabled=go.disabled=false;if(target>1)scrollToAyah(target)
 }
 async function choose(num,target=1){
  if(!validSurah(num)||!vaultKey||user!==owner||view!=='quran')return;cancelQuranRequest();const controller=new AbortController();quranPending=controller;
  n=num;currentAyah=target;loaded=false;rows=[];heading.textContent=num+'. '+QURAN_NAMES[num-1]+' Suresi';jump.value=String(target);jump.max=String(QURAN_COUNTS[n-1]);jump.disabled=go.disabled=true;prev.disabled=n===1;next.disabled=n===114;retry.hidden=true;options();area.replaceChildren(el('p','Sure yükleniyor…','quran-loading'));status.textContent='Kur’an metni yükleniyor.';
  try{const verses=await loadQuranSurah(num,controller.signal);if(quranPending!==controller||user!==owner||view!=='quran'||!vaultKey)return;render(verses,target)}
  catch(e){if(quranPending!==controller||user!==owner||view!=='quran')return;area.replaceChildren(el('p','Sure yüklenemedi.','quran-loading'));status.textContent=e.message;retry.hidden=false}
  finally{if(quranPending===controller)quranPending=null}
 }
 search.oninput=options;picker.onchange=()=>{const num=Number(picker.value);if(validSurah(num))choose(num)};jump.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();scrollToAyah(Number(jump.value))}};
 const nav=el('div',undefined,'quran-nav');nav.append(prev,next);const tools=el('div',undefined,'quran-tools');tools.append(jump,go,small,size,large);const bRow=el('div',undefined,'quran-book-row');bRow.append(book,resume);
 control.append(search,picker,nav,bRow,tools);panel.append(control,heading,status,retry,area,el('small','Arapça metin: Al Quran Cloud · Uthmani. Sure ve ayetler kaynakta sağlandığı biçimde gösterilir.','quran-source'),externalLink('Kur’an metin kaynağı','https://alquran.cloud/'),externalLink('Tanzil metin projesi','https://tanzil.net/'),externalLink('Diyanet Kur’an Platformu (meal ve tefsir)','https://kuran.diyanet.gov.tr/'));
 app.append(panel);footer();updateBookmark();choose(n,currentAyah)
}

// Utilities: selected city only, no automatic GPS collection; no family data sent to public services.
const DEFAULT_PANEL_PLACE={name:'İstanbul, Türkiye',latitude:41.0082,longitude:28.9784,timezone:'Europe/Istanbul'};
const UTILITY_VIEWS=['weather','prayer','qibla'];let utilityPending=null,compassCleanup=null;
function cancelUtility(){if(utilityPending){utilityPending.abort();utilityPending=null}if(compassCleanup){compassCleanup();compassCleanup=null}}
function validPlace(p){if(!p||typeof p.name!=='string'||!p.name.trim()||p.name.length>150||!Number.isFinite(p.latitude)||Math.abs(p.latitude)>90||!Number.isFinite(p.longitude)||Math.abs(p.longitude)>180||typeof p.timezone!=='string')return false;try{new Intl.DateTimeFormat('en',{timeZone:p.timezone});return true}catch(e){return false}}
function panelPlace(){const p=vaultConfig?.panelPlaces?.[user];return validPlace(p)?p:DEFAULT_PANEL_PLACE}
function cityDate(place){const parts=new Intl.DateTimeFormat('en-GB',{timeZone:place.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),v=t=>parts.find(p=>p.type===t)?.value;return {key:v('year')+'-'+v('month')+'-'+v('day'),api:v('day')+'-'+v('month')+'-'+v('year')}}
async function utilityJson(url,signal){
 const ctl=new AbortController(),abort=()=>ctl.abort(),timer=setTimeout(abort,12000);signal.addEventListener('abort',abort,{once:true});
 try{if(signal.aborted)throw Error('İşlem iptal edildi.');const r=await fetch(url,{method:'GET',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:ctl.signal});if(!r.ok)throw Error('Veri kaynağı yanıt vermedi (HTTP '+r.status+').');return await r.json()}
 finally{clearTimeout(timer);signal.removeEventListener('abort',abort)}
}
function utilityURL(base,params){const url=new URL(base);for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v));return url.href}
const WEATHER_CODES={0:'Açık',1:'Az bulutlu',2:'Parçalı bulutlu',3:'Kapalı',45:'Sisli',48:'Kırağı sisi',51:'Hafif çisenti',53:'Çisenti',55:'Yoğun çisenti',56:'Hafif donan çisenti',57:'Yoğun donan çisenti',61:'Hafif yağmur',63:'Yağmurlu',65:'Kuvvetli yağmur',66:'Hafif donan yağmur',67:'Kuvvetli donan yağmur',71:'Hafif kar',73:'Kar yağışlı',75:'Yoğun kar',77:'Kar taneleri',80:'Hafif sağanak',81:'Sağanak',82:'Kuvvetli sağanak',85:'Hafif kar sağanağı',86:'Kuvvetli kar sağanağı',95:'Gök gürültülü sağanak',96:'Dolu ve gök gürültüsü',99:'Kuvvetli dolu'};
function weatherIcon(code){return code===0?'☀️':code<=3?'⛅':code<=48?'🌫️':code>=95?'⛈️':code>=71&&code<=77||code>=85&&code<=86?'❄️':'🌧️'}
function weatherSummary(x){return WEATHER_CODES[x]||'Hava durumu'}
function fmtTemp(v){return Number.isFinite(v)?Math.round(v)+'°':'—'}
const PRAYERS=[['Fajr','İmsak'],['Sunrise','Güneş'],['Dhuhr','Öğle'],['Asr','İkindi'],['Maghrib','Akşam'],['Isha','Yatsı']];
function normalizePrayer(t){return typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d(?:\s|$)/.test(t)?t.slice(0,5):''}
function cityClock(p){return new Intl.DateTimeFormat('en-GB',{timeZone:p.timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date())}
function qiblaBearing(lat,lon){const rad=Math.PI/180,a=lat*rad,b=21.422487*rad,d=(39.826206-lon)*rad;return (Math.atan2(Math.sin(d),Math.cos(a)*Math.tan(b)-Math.sin(a)*Math.cos(d))/rad+360)%360}
function directionTR(deg){return ['Kuzey','Kuzeydoğu','Doğu','Güneydoğu','Güney','Güneybatı','Batı','Kuzeybatı'][Math.round(deg/45)%8]}
function utilityPanel(kind){
 if(!user||!vaultKey)return login();if(!UTILITY_VIEWS.includes(kind))return dashboard();
 cancelUtility();view=kind;header();const owner=user,config=vaultConfig,meta={weather:['🌤️','Hava durumu'],prayer:['🕌','Namaz vakitleri'],qibla:['🧭','Kıble pusulası']}[kind],panel=el('div',undefined,'family-section utility-section'),title=sectionTop(...meta),status=el('p','','panel-status'),content=el('div',undefined,'utility-content');
 status.setAttribute('role','status');let place=panelPlace();const chosen=el('strong',place.name),placeBox=el('div',undefined,'utility-location'),details=el('details'),search=el('input'),results=el('div',undefined,'place-results'),find=el('button','Şehir ara'),refresh=tinyButton('Yenile',()=>load());find.type='button';search.type='search';search.placeholder='Şehir veya ilçe (örn. Ankara)';search.maxLength=70;search.setAttribute('aria-label','Şehir veya ilçe ara');details.append(el('summary','Şehir değiştir'),el('p','Sadece seçtiğin şehrin genel konumu kullanılır. GPS konumun istenmez.','utility-note'),search,find,results);const placeTitle=el('div',undefined,'utility-place-title');placeTitle.append(chosen,refresh);placeBox.append(placeTitle,details);
 panel.append(title,placeBox,status,content);
 if(kind==='weather')panel.append(externalLink('Hava durumu verileri: Open-Meteo','https://open-meteo.com/'));
 if(kind==='prayer')panel.append(el('small','AlAdhan, Diyanet hesaplama yöntemini (13) kullanır. Saatler resmi Diyanet vakitlerinden farklılık gösterebilir. İbadet öncesinde resmi vakitleri doğrula.','utility-note'),externalLink('Diyanet resmî namaz vakitleri','https://namazvakitleri.diyanet.gov.tr/'));
 if(kind==='qibla')panel.append(el('small','Kıble açısı seçilen şehrin merkezinden gerçek kuzeye göre hesaplanır. Telefon pusulası sensöre, kalibrasyona ve çevredeki metallere bağlı olarak sapabilir.','utility-note'));
 app.append(panel);footer();
 function active(){return !!vaultKey&&!locking&&view===kind&&user===owner&&vaultConfig===config}
 function request(){cancelUtility();const ctl=new AbortController();utilityPending=ctl;return ctl}
 async function setPlace(p){if(!active()||!validPlace(p))return;const all=config.panelPlaces||(config.panelPlaces=dict()),old=all[owner];all[owner]=p;if(!await save()){all[owner]=old;status.textContent='Şehir kaydedilemedi.';return}if(!active())return;place=p;chosen.textContent=p.name;details.open=false;results.replaceChildren();load()}
 async function findPlace(){
  const q=search.value.trim();if(q.length<2){results.textContent='En az iki harf yaz.';return}const ctl=request();find.disabled=true;results.textContent='Şehirler aranıyor…';
  try{const r=await utilityJson(utilityURL('https://geocoding-api.open-meteo.com/v1/search',{name:q,count:8,language:'tr',format:'json'}),ctl.signal);if(!active()||utilityPending!==ctl)return;const rows=(Array.isArray(r.results)?r.results:[]).map(x=>({name:[x.name,x.admin1&&x.admin1!==x.name?x.admin1:'',x.country].filter(Boolean).join(', '),latitude:x.latitude,longitude:x.longitude,timezone:x.timezone})).filter(validPlace);
   results.replaceChildren(...(rows.length?rows.map(p=>tinyButton(p.name,()=>setPlace(p))):[el('small','Şehir bulunamadı.')]))
  }catch(e){if(active()&&utilityPending===ctl)results.textContent='Şehir araması başarısız. Tekrar dene.'}
  finally{if(utilityPending===ctl)utilityPending=null;find.disabled=false}
 }
 find.onclick=findPlace;search.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();findPlace()}};
 function drawWeather(payload){
  const c=payload?.current,d=payload?.daily;if(!c||!Number.isFinite(c.temperature_2m)||!Number.isInteger(c.weather_code)||!d||!Array.isArray(d.time)||!Array.isArray(d.temperature_2m_min)||!Array.isArray(d.temperature_2m_max)||!Array.isArray(d.weather_code))throw Error('Hava durumu verisi eksik.');
  const hero=el('div',undefined,'weather-hero'),heroText=el('div');heroText.append(el('div',weatherSummary(c.weather_code)),el('strong',fmtTemp(c.temperature_2m),'weather-temp'),el('small','Hissedilen '+fmtTemp(c.apparent_temperature)));hero.append(el('span',weatherIcon(c.weather_code),'weather-big-icon'),heroText);
  const stats=el('div',undefined,'weather-stats');for(const [a,b] of [['Nem',Number.isFinite(c.relative_humidity_2m)?c.relative_humidity_2m+'%':'—'],['Rüzgâr',Number.isFinite(c.wind_speed_10m)?Math.round(c.wind_speed_10m)+' km/sa':'—']]){const cell=el('div');cell.append(el('small',a),el('strong',b));stats.append(cell)}
  const list=el('div',undefined,'utility-list');for(let i=0;i<Math.min(5,d.time.length);i++){if(!validDateKey(d.time[i])||!d.time[i]||!Number.isFinite(d.temperature_2m_min[i])||!Number.isFinite(d.temperature_2m_max[i])||!Number.isInteger(d.weather_code[i]))continue;const row=el('div',undefined,'utility-row');row.append(el('span',trDate(d.time[i])),el('span',weatherIcon(d.weather_code[i])+' '+weatherSummary(d.weather_code[i])),el('strong',fmtTemp(d.temperature_2m_min[i])+' / '+fmtTemp(d.temperature_2m_max[i])));list.append(row)}
  content.replaceChildren(hero,stats,el('h3','5 günlük tahmin'),list);status.textContent='Son veri: '+(typeof c.time==='string'?c.time.replace('T',' '):cityDate(place).key)+' · yerel saat'
 }
 function drawPrayer(payload){
  const t=payload?.data?.timings,g=payload?.data?.date?.gregorian?.date;if(payload?.code!==200||!t||g!==cityDate(place).api)throw Error('Namaz vakti tarihi veya verisi geçersiz.');
  const times=PRAYERS.map(([id,label])=>({id,label,time:normalizePrayer(t[id])}));if(times.some(x=>!x.time))throw Error('Namaz vakti verisi eksik.');
  const now=cityClock(place),next=times.find(x=>x.time>now),card=el('div',undefined,'prayer-hero');card.append(el('small',next?'Sonraki vakit':'Bugünkü vakitler tamamlandı'),el('strong',next?next.label+' · '+next.time:'Yarın imsak'));const list=el('div',undefined,'utility-list');for(const x of times){const row=el('div',undefined,'utility-row'+(next?.id===x.id?' utility-next':''));row.append(el('span',x.label),el('strong',x.time));list.append(row)}content.replaceChildren(card,list);status.textContent=trDate(cityDate(place).key)+' · '+now+' (yerel saat)'
 }
 function drawQibla(){
  const deg=qiblaBearing(place.latitude,place.longitude),dial=el('div',undefined,'qibla-dial'),needle=el('span','⬆','qibla-needle'),needleBox=el('div',undefined,'qibla-needle-box'),reading=el('strong',Math.round(deg)+'° · '+directionTR(deg),'qibla-reading'),note=el('p','Kuzeyi bul, ardından oku takip et.','utility-note');needleBox.append(needle);needleBox.style.transform='rotate('+deg+'deg)';dial.append(el('span','K','qibla-n'),el('span','D','qibla-e'),el('span','G','qibla-s'),el('span','B','qibla-w'),needleBox,el('span','●','qibla-hub'));
  const compass=tinyButton('Telefon pusulasını etkinleştir',async()=>{
   if(!active())return;const Orientation=window.DeviceOrientationEvent;if(!Orientation){note.textContent='Bu cihazda pusula sensörü yok. Sabit yönü kullan.';return}
   try{
    if(typeof Orientation.requestPermission==='function'&&await Orientation.requestPermission()!=='granted'){note.textContent='Pusula izni verilmedi. Sabit yönü kullan.';return}
    if(!active())return;
    if(compassCleanup)compassCleanup();compass.disabled=true;note.textContent='Telefonu yatay ve dikey ekran yönünde tut. Sensör bekleniyor…';let got=false;
    const listener=e=>{if(!active())return;let heading=Number.isFinite(e.webkitCompassHeading)&&e.webkitCompassHeading>=0?e.webkitCompassHeading:e.absolute&&Number.isFinite(e.alpha)?(360-e.alpha)%360:null;if(heading===null)return;got=true;const angle=(deg-heading+360)%360;needleBox.style.transform='rotate('+angle+'deg)';const delta=Math.min(angle,360-angle);reading.textContent=delta<8?'Kıbleye yaklaştın':Math.round(delta)+'° '+(angle<=180?'sağa':'sola')+' dön';note.textContent='Cihaz pusulası yaklaşık yön gösterir; kalibrasyonu kontrol et.'};
    window.addEventListener('deviceorientationabsolute',listener);window.addEventListener('deviceorientation',listener);
    const timer=setTimeout(()=>{if(!got&&active()){note.textContent='Mutlak pusula verisi alınamadı. Gerçek kuzeye göre '+Math.round(deg)+'° yönü kullan.';if(compassCleanup)compassCleanup();compassCleanup=null;compass.disabled=false}},3000);
    compassCleanup=()=>{clearTimeout(timer);window.removeEventListener('deviceorientationabsolute',listener);window.removeEventListener('deviceorientation',listener)};
   }catch(e){note.textContent='Pusula kullanılamadı. Sabit yönü kullan.';compass.disabled=false}
  });
  const reset=tinyButton('Sabit yönü göster',()=>{if(compassCleanup)compassCleanup();compassCleanup=null;needleBox.style.transform='rotate('+deg+'deg)';reading.textContent=Math.round(deg)+'° · '+directionTR(deg);note.textContent='Kuzeyi bul, ardından oku takip et.';compass.disabled=false});
  content.replaceChildren(dial,reading,note,compass,reset);status.textContent='Seçilen şehirden Kâbe yönü · gerçek kuzeye göre saat yönünde '+Math.round(deg)+'°';
 }
 async function load(){
  if(!active())return;const ctl=request();refresh.disabled=true;content.replaceChildren(el('p','Yükleniyor…','utility-note'));status.textContent='';
  try{
   if(kind==='qibla'){drawQibla();return}
   const url=kind==='weather'?utilityURL('https://api.open-meteo.com/v1/forecast',{latitude:place.latitude,longitude:place.longitude,current:'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m',daily:'weather_code,temperature_2m_max,temperature_2m_min',timezone:place.timezone,forecast_days:5}):utilityURL('https://api.aladhan.com/v1/timings/'+cityDate(place).api,{latitude:place.latitude,longitude:place.longitude,method:13,school:0,timezonestring:place.timezone});
   const result=await utilityJson(url,ctl.signal);if(!active()||utilityPending!==ctl)return;kind==='weather'?drawWeather(result):drawPrayer(result)
  }catch(e){if(active()&&utilityPending===ctl){content.replaceChildren(el('p','Veriler şu anda alınamadı.','utility-note'));status.textContent=(e.message||'Bağlantı hatası')+' Yenile ile tekrar dene.'}}
  finally{if(utilityPending===ctl)utilityPending=null;refresh.disabled=false}
 }
 load()
}
// Annual birthdays use month/day only (year 2000 is a leap-year placeholder, not the person's birth year).
function birthdayCountdown(key,now=new Date()){
 if(!validDateKey(key)||!key)return Infinity;const [,m,d]=key.split('-').map(Number),year=now.getFullYear(),today=Date.UTC(year,now.getMonth(),now.getDate());
 const next=y=>Date.UTC(y,m-1,Math.min(d,new Date(y,m,0).getDate()));let event=next(year);if(event<today)event=next(year+1);return Math.round((event-today)/86400000)
}
function birthdayLabel(key){const [,m,d]=key.split('-').map(Number);return new Date(2000,m-1,d).toLocaleDateString('tr-TR',{day:'numeric',month:'long'})}
function birthdayWhen(key){const days=birthdayCountdown(key);return days===0?'Bugün!':days===1?'Yarın':days+' gün kaldı'}

// Ailem 8.3: optional family games and reading list; per-account appearance and counter.
const SKINS={forest:{label:'Orman yeşili',sample:'#176b53'},ocean:{label:'Okyanus mavisi',sample:'#205f9b'},lavender:{label:'Lavanta',sample:'#7455a6'},terracotta:{label:'Kiremit',sample:'#a65039'}};
function themePrefs(owner=user){const x=vaultConfig?.themes?.[owner];return {palette:own(SKINS,x?.palette)?x.palette:'forest',dark:x?.dark===true}}
function applyTheme(){const t=vaultKey&&user?themePrefs():{palette:'forest',dark:false};document.body.dataset.palette=t.palette;document.body.dataset.mode=t.dark?'dark':'light'}
function themePanel(){
 if(!vaultKey||!user)return login();view='theme';header();const owner=user,config=vaultConfig,panel=el('div',undefined,'family-section'),grid=el('div',undefined,'theme-grid'),status=el('p','','panel-status'),toggle=el('input'),label=el('label',undefined,'theme-toggle');
 status.setAttribute('role','status');toggle.type='checkbox';const themeIcon=fxThemeIcon(themePrefs(owner).dark);label.append(toggle,themeIcon,el('span','Karanlık mod'));panel.append(sectionTop('🎨','Görünüm'),label,el('h3','Renk teması'),grid,status);
 let working=false;
 function render(){const t=themePrefs(owner);toggle.checked=t.dark;themeIcon.dataset.mode=t.dark?'dark':'light';toggle.disabled=working;grid.replaceChildren();for(const [key,skin] of Object.entries(SKINS)){const b=el('button',undefined,'theme-choice'+(t.palette===key?' theme-selected':'')),dots=el('span',undefined,'theme-sample');dots.style.background=skin.sample; b.type='button';b.disabled=working;b.setAttribute('aria-pressed',String(t.palette===key));b.append(dots,el('strong',skin.label));if(t.palette===key)b.append(el('small','Seçili'));b.onclick=()=>change({palette:key,dark:t.dark});grid.append(b)}}
 async function change(next){if(working||!vaultKey||locking||user!==owner||view!=='theme'||vaultConfig!==config)return;working=true;const all=config.themes||(config.themes=dict()),old=all[owner];all[owner]=next;applyTheme();render();status.textContent='Kaydediliyor…';if(!await save()){all[owner]=old;status.textContent='Tema kaydedilemedi.'}else status.textContent='Görünüm kaydedildi.';working=false;if(vaultKey&&user===owner&&view==='theme'){applyTheme();render()}}
 toggle.onchange=()=>change({palette:themePrefs(owner).palette,dark:toggle.checked});app.append(panel);footer();render()
}
const DHIKR_LABELS=['Sübhanallah','Elhamdülillah','Allahu ekber','Lâ ilâhe illallah','Diğer'];
let dhikrTimer=null,dhikrStatus=null;
function dhikrPrefs(owner){const s=vaultConfig?.dhikr?.[owner];return {label:DHIKR_LABELS.includes(s?.label)?s.label:DHIKR_LABELS[0],target:Number.isInteger(s?.target)&&s.target>=1&&s.target<=99999?s.target:33,count:Number.isInteger(s?.count)&&s.count>=0&&s.count<=999999?s.count:0}}
function flushDhikr(){
 if(dhikrTimer===null)return Promise.resolve(true);
 clearTimeout(dhikrTimer);dhikrTimer=null;
 const status=dhikrStatus,conf=vaultConfig,owner=user;
 if(!vaultKey||!conf)return Promise.resolve(false);
 return save().then(ok=>{if(status&&vaultConfig===conf&&user===owner&&view==='dhikr'&&dhikrTimer===null)status.textContent=ok?'Kaydedildi.':'Sayaç kaydedilemedi. Tekrar dene.';return ok})
}
function queueDhikr(status){if(dhikrTimer!==null)clearTimeout(dhikrTimer);dhikrStatus=status;status.textContent='Kaydediliyor…';dhikrTimer=setTimeout(()=>flushDhikr(),260)}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flushDhikr()});window.addEventListener('pagehide',()=>flushDhikr());
function dhikrPanel(){
 if(!vaultKey||!user)return login();view='dhikr';header();const owner=user,config=vaultConfig,panel=el('div',undefined,'family-section'),form=el('div',undefined,'dhikr-settings'),pick=el('select'),target=el('input'),counter=el('button',undefined,'dhikr-counter'),number=el('span','','dhikr-number'),progress=el('div',undefined,'dhikr-progress'),fill=el('div'),status=el('p','','panel-status'),caption=el('p','','dhikr-caption');
 status.setAttribute('role','status');counter.type='button';counter.setAttribute('aria-label','Sayacı bir artır');counter.append(number,el('small','Saymak için dokun'));progress.append(fill);progress.setAttribute('role','progressbar');progress.setAttribute('aria-label','Zikir sayacı hedefi');
 for(const label of DHIKR_LABELS){const o=el('option',label);o.value=label;pick.append(o)}
 target.type='number';target.min='1';target.max='99999';target.required=true;target.setAttribute('aria-label','Zikir hedefi');const prefs=dhikrPrefs(owner);pick.value=prefs.label;target.value=String(prefs.target);field(form,'Zikir',pick);field(form,'Hedef',target);
 const row=el('div',undefined,'dhikr-buttons'),minus=tinyButton('−1',()=>update({count:Math.max(0,dhikrPrefs(owner).count-1)})),reset=tinyButton('Sıfırla',()=>{if(confirm('Sayaç sıfırlansın mı?'))update({count:0})}),saveNow=tinyButton('Kaydet',async()=>{if(dhikrTimer!==null)await flushDhikr();else{status.textContent=await save()?'Kaydedildi.':'Sayaç kaydedilemedi.'}});row.append(minus,reset,saveNow);
 function render(){const t=dhikrPrefs(owner);number.textContent=String(t.count);caption.textContent=t.label+' · hedef '+t.target+(t.count>=t.target?' · Hedef tamamlandı!':' · '+(t.target-t.count)+' kaldı');fill.style.width=Math.min(100,100*t.count/t.target)+'%';progress.setAttribute('aria-valuemin','0');progress.setAttribute('aria-valuemax',String(t.target));progress.setAttribute('aria-valuenow',String(Math.min(t.target,t.count)));minus.disabled=t.count===0;counter.disabled=t.count>=999999}
 function update(patch){if(!vaultKey||locking||user!==owner||view!=='dhikr'||vaultConfig!==config)return;const all=config.dhikr||(config.dhikr=dict());all[owner]={...dhikrPrefs(owner),...patch};render();if(Object.prototype.hasOwnProperty.call(patch,'count'))fxRestartClass(number,'fx-number-pop',400);queueDhikr(status)}
 counter.onclick=()=>update({count:Math.min(999999,dhikrPrefs(owner).count+1)});
 pick.onchange=()=>{if(DHIKR_LABELS.includes(pick.value))update({label:pick.value})};
 target.onchange=()=>{const v=Number(target.value);if(!Number.isInteger(v)||v<1||v>99999){target.value=String(dhikrPrefs(owner).target);status.textContent='1–99999 arasında hedef seç.';return}update({target:v})};
 panel.append(sectionTop('📿','Zikirmatik'),form,caption,progress,counter,row,status);app.append(panel);footer();render()
}
const GAME_LINES=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
function gameBoard(moves){const board=Array(9).fill('');moves.forEach((pos,i)=>board[pos]=i%2?'O':'X');return board}
function gameOutcome(moves){const b=gameBoard(moves);for(const line of GAME_LINES){const [a,c,d]=line;if(b[a]&&b[a]===b[c]&&b[a]===b[d])return b[a]}return moves.length===9?'draw':''}
function gameMoves(x){try{const moves=JSON.parse(x.text);if(!Array.isArray(moves)||moves.length>9||moves.some(a=>!Number.isInteger(a)||a<0||a>8)||new Set(moves).size!==moves.length)return null;for(let i=1;i<moves.length;i++)if(gameOutcome(moves.slice(0,i)))return null;return moves}catch(e){return null}}
function validGame(x){if(x.title!=='3×3'||!member(x.assigned)||x.assigned===x.author||x.date!==''||x.time!=='')return false;const m=gameMoves(x);if(!m||x.done!==!!gameOutcome(m))return false;return x.editor===(m.length?(m.length%2?x.author:x.assigned):x.author)}
function gameTurn(item,moves){return moves.length%2?item.assigned:item.author}
function gameDesc(item,moves){const out=gameOutcome(moves);return out==='draw'?'Berabere':out?((out==='X'?item.author:item.assigned)+' kazandı!'):'Sıra: '+gameTurn(item,moves)}
function gamesPanel(){
 if(!vaultKey||!user)return login();view='games';header();const owner=user,config=vaultConfig,panel=el('div',undefined,'family-section'),status=el('p','','panel-status'),list=el('div',undefined,'game-list'),other=el('select'),bar=el('div',undefined,'game-actions'),newGame=el('button','Oyun oluştur');status.setAttribute('role','status');newGame.type='button';other.setAttribute('aria-label','Oyun arkadaşını seç');
 for(const n of names.filter(n=>n!==owner)){const o=el('option',n);o.value=n;other.append(o)}bar.append(other,newGame);let busy=false;
 function active(){return !!vaultKey&&!locking&&user===owner&&view==='games'&&vaultConfig===config}
 async function create(){if(busy||!active()||!member(other.value)||other.value===owner)return;if(sharedItems('game').filter(x=>!x.done&&(x.author===owner||x.assigned===owner)).length>=8){status.textContent='Yeni oyun için açık oyunlardan birini bitir veya sil.';return}busy=true;render();try{if(!await commitPanel(makePanelItem('game',{title:'3×3',text:'[]',assigned:other.value})))throw Error('Oyun oluşturulamadı.');status.textContent='Oyun oluşturuldu. İlk hamle senin.'}catch(e){status.textContent=e.message}finally{busy=false;if(active())render()}}
 newGame.onclick=create;
 async function move(id,pos){if(busy||!active())return;const item=data.familyItems[id],m=item&&!item.deleted?gameMoves(item):null;if(!m||gameOutcome(m)||m.includes(pos)||gameTurn(item,m)!==owner)return;busy=true;render();try{const next=[...m,pos];if(!await commitPanel(makePanelItem('game',{text:JSON.stringify(next),done:!!gameOutcome(next)},item)))throw Error('Hamle kaydedilemedi.');status.textContent='Hamle kaydedildi. Bağlı aile cihazlarına iletilir.'}catch(e){status.textContent=e.message}finally{busy=false;if(active())render()}}
 async function remove(id){if(busy||!active()||!confirm('Bu oyun aile panelinden kaldırılsın mı?'))return;const item=data.familyItems[id];if(!item||item.deleted||![item.author,item.assigned].includes(owner))return;busy=true;render();try{if(!await commitPanel(deletePanelItem(item)))throw Error('Oyun silinemedi.');status.textContent='Oyun kaldırıldı.'}catch(e){status.textContent=e.message}finally{busy=false;if(active())render()}}
 function render(){newGame.disabled=busy;const cards=[];for(const item of sharedItems('game').filter(x=>[x.author,x.assigned].includes(owner)).sort((a,b)=>Number(a.done)-Number(b.done)||b.updated-a.updated)){const m=gameMoves(item);if(!m)continue;const board=gameBoard(m),card=el('article',undefined,'game-card'),title=el('strong',item.author+' (X) · '+item.assigned+' (O)'),state=el('p',gameDesc(item,m),'game-state'),grid=el('div',undefined,'game-board');for(let i=0;i<9;i++){const cell=el('button',board[i]||'·','game-cell'+(board[i]?' game-'+board[i]:''));cell.type='button';cell.setAttribute('aria-label',(i+1)+'. kare '+(board[i]||'boş'));cell.disabled=busy||!!board[i]||!!gameOutcome(m)||gameTurn(item,m)!==owner;cell.onclick=()=>move(item.id,i);grid.append(cell)}card.append(title,state,grid,tinyButton('Oyunu kaldır',()=>remove(item.id)));cards.push(card);const out=gameOutcome(m);fxGameResult(card,item.id,out,out==='X'?item.author:out==='O'?item.assigned:null,owner)}list.replaceChildren(...(cards.length?cards:[el('p','Henüz oyun yok. Bir aile üyesini seçip yeni oyun oluştur.','empty-state')]))}
 panel.append(sectionTop('🎮','Aile oyunları'),el('h3','3×3 sıra oyunu'),el('p','Üç işareti aynı sırada, sütunda veya çaprazda birleştir. Aile üyen kendi hesabından hamle yapar; bağlı cihazlar eşitlenir.','panel-help'),bar,status,list,el('h3','Diğer çok oyunculu oyun'),tinyButton('🔴 4’lü sıra oyunu',fourPanel),el('h3','Tek kişilik oyun'),tinyButton('🧮 Hızlı matematik',mathPanel));app.append(panel);footer();setPanelRefresh(render);render()
}
function mathPanel(){
 if(!vaultKey||!user)return login();view='math';header();const owner=user,config=vaultConfig,panel=el('div',undefined,'family-section'),box=el('div',undefined,'math-card'),question=el('strong','','math-question'),answer=el('input'),form=el('form',undefined,'math-form'),submit=el('button','Cevapla'),score=el('p','','math-score'),status=el('p','','panel-status'),restart=tinyButton('Yeni tur',()=>start());answer.type='number';answer.required=true;answer.setAttribute('aria-label','Cevap');submit.type='submit';form.append(answer,submit);status.setAttribute('role','status');
 let correct=0,index=0,expected=0,finished=false;function best(){const x=config.mathBest?.[owner];return Number.isInteger(x)&&x>=0&&x<=10?x:0}
 function next(){const a=1+Math.floor(Math.random()*12),b=1+Math.floor(Math.random()*12),op=Math.floor(Math.random()*3);if(op===0){expected=a+b;question.textContent=a+' + '+b+' = ?'}else if(op===1){expected=Math.abs(a-b);question.textContent=Math.max(a,b)+' − '+Math.min(a,b)+' = ?'}else{expected=a*b;question.textContent=a+' × '+b+' = ?'}score.textContent=(index+1)+'/10 · Doğru '+correct+' · Rekor '+best();answer.value='';answer.focus()}
 function start(){correct=0;index=0;finished=false;form.hidden=false;restart.hidden=true;status.textContent='';next()}
 form.onsubmit=async e=>{e.preventDefault();if(finished||!vaultKey||locking||user!==owner||view!=='math'||vaultConfig!==config||answer.value.trim()==='')return;const hit=Number(answer.value)===expected;if(hit)correct++;status.textContent=hit?'Doğru!':'Doğru cevap '+expected;index++;if(index<10){next();return}finished=true;form.hidden=true;restart.hidden=false;question.textContent=correct+' / 10';score.textContent='Tur tamamlandı.';if(correct===10)fxVictory(box);if(correct>best()){const all=config.mathBest||(config.mathBest=dict()),old=all[owner];all[owner]=correct;if(await save()){status.textContent='Yeni rekor: '+correct+'!'}else{all[owner]=old;status.textContent='Rekor kaydedilemedi.'}}else status.textContent='Rekorun: '+best()}
 box.append(score,question,form,status,restart);panel.append(sectionTop('🧮','Hızlı matematik'),box,tinyButton('Aile oyunlarına dön',gamesPanel));app.append(panel);footer();start()
}

const PANEL_LABELS={
 book:{icon:'📖',name:'Aile kitaplığı',sub:'Kitaplar, okuma notları ve okundu durumu',add:'Kitap ekle',empty:'Henüz kitap eklenmedi.'},
 birthday:{icon:'🎂',name:'Doğum günleri',sub:'Aile doğum günleri ve hatırlatmalar',add:'Doğum günü ekle',empty:'Henüz doğum günü eklenmedi.'},
 homework:{icon:'📚',name:'Ders ve ödev takibi',sub:'Ödevler, son tarihler ve tamamlananlar',add:'Ödev veya çalışma ekle',empty:'Henüz ödev eklenmedi.'},
 calendar:{icon:'📅',name:'Aile takvimi',sub:'Etkinlikler ve randevular',add:'Etkinlik ekle',empty:'Henüz etkinlik yok.'},
 shopping:{icon:'🛒',name:'Alışveriş listesi',sub:'Ortak ihtiyaçlar',add:'Listeye ekle',empty:'Alışveriş listeniz boş.'},
 tasks:{icon:'✅',name:'Görevler',sub:'Ev işleri ve sorumluluklar',add:'Görev ekle',empty:'Henüz görev yok.'},
 announcements:{icon:'📢',name:'Duyurular',sub:'Önemli aile haberleri',add:'Duyuru ekle',empty:'Henüz duyuru yok.'},
 notes:{icon:'📝',name:'Ortak notlar',sub:'Hatırlatmalarınız',add:'Not ekle',empty:'Henüz not yok.'},
 album:{icon:'🖼️',name:'Aile albümü',sub:'Fotoğraflar ve videolar',add:'Albüm öğesi ekle',empty:'Henüz fotoğraf veya video yok.'}
};

const DASH_SEARCH_ALIASES={permissions:'izin izinler kamera mikrofon ses video arama görüntülü erişim ayarları uyumluluk cihaz kontrolü',security:'güvenlik gizlilik kasa kilitle şifre hesap koruma',
 chat:'mesaj mesajlar sohbet iletişim grup özel konuşma ses kaydı emoji fotoğraf video mesaj arama aile oylamaları anket oy',assistant:'gemini ai aile asistanı yapay zeka komut takvim alışveriş görev oylama',websites:'web site internet adres link tarayıcı google youtube bağlantılar',quran:'kuran kuranikerim kuranı kerim quran sure ayet mushaf meal tefsir okuma',prayer:'namaz vakit saat ezan imsak güneş öğle ikindi akşam yatsı',weather:'hava durum tahmin sıcaklık yağmur kar rüzgar meteoroloji',qibla:'kıble pusula kabe yön mekke',birthday:'doğum günü yaş gün kutlama hatırlatıcı',homework:'ders ödev okul çalışma öğrenci eğitim',book:'kitap kitaplık kütüphane okuma yazar sayfa',games:'oyun aile oyunları xox 3x3 matematik eğlence',dhikr:'zikir zikirmatik tesbih tespih sayaç sayma',theme:'görünüm tema renk karanlık mod gece aydınlık koyu dark',calendar:'takvim tarih etkinlik randevu program',album:'albüm resim fotoğraf video galeri medya',shopping:'alışveriş market liste alışveriş listesi',tasks:'görev yapılacak iş sorumluluk liste',announcements:'duyuru ilan haber',notes:'not notlar hatırlatma',members:'aile üyeleri profil kişi hesap fotoğraf takma ad',password:'şifre parola kasa güvenlik',pair:'bağlantı p2p eşleştirme davet yeni cihaz aile bağlantısı',backup:'yedek yedekleme geri yükle dışa aktar'
};
function dashboardSearchKey(value){return String(value||'').toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i').replace(/[’‘']/g,'').replace(/[^a-z0-9]+/g,' ').trim()}
function dashboardMatches(query,haystack){const q=dashboardSearchKey(query);if(!q)return true;const text=dashboardSearchKey(haystack),compact=text.replace(/ /g,'');return q.split(/ +/).every(term=>text.includes(term)||compact.includes(term))}

function dashboard(){
 if(!user){login();return}
 view='home';header();const main=el('div',undefined,'dashboard'),hp=homePrefs();main.dataset.homeStyle=hp.background;main.dataset.compact=String(hp.compact);
 const hero=el('div',undefined,'dash-hero'),intro=el('div');
 const welcome=el('h2','Merhaba, '+user+'!'),date=el('p',new Date().toLocaleDateString('tr-TR',{weekday:'long',day:'numeric',month:'long',year:'numeric'}));
 intro.append(welcome,date);hero.append(intro,avatar(user));main.append(hero);
 const strip=el('div',undefined,'family-strip');
 function renderStrip(){
  const chips=[];
  for(const n of names){
   const chip=el('div',undefined,'family-chip'),av=avatar(n),caption=el('div',undefined,'family-chip-text');caption.append(el('strong',n===user?'Sen':display(n)));
   if(n===user)caption.append(el('small','Bu cihaz'));
   else{const presence=el('small','');presence.dataset.presence=n;caption.append(presence)}
   chip.append(av,caption);chips.push(chip);fxBirthday(chip,n);
  }
  strip.replaceChildren(...chips);renderPresence();
 }
 main.append(strip);
 const label=el('h3','Aile paneli');main.append(label);
 const grid=el('div',undefined,'dashboard-grid'),tiles=[],searchItems=[];
 const searchForm=el('form',undefined,'dash-search'),search=el('input'),searchBtn=el('button','Ara'),clearSearch=el('button','Temizle','secondary dash-clear'),searchStatus=el('p','','dash-search-status'),noMatch=el('p','Aramana uygun bölüm bulunamadı. Başka bir kelime dene.','dash-search-empty');
 search.type='search';search.placeholder='Panelde ara (örn. Kur’an, oyun, tema)';search.maxLength=100;search.autocomplete='off';search.setAttribute('aria-label','Aile panelinde ara');searchBtn.type='submit';clearSearch.type='button';clearSearch.hidden=true;searchStatus.setAttribute('role','status');searchStatus.setAttribute('aria-live','polite');searchStatus.hidden=true;noMatch.hidden=true;
 const glass=el('span','🔎','dash-search-icon');glass.setAttribute('aria-hidden','true');searchForm.append(glass,search,searchBtn,clearSearch);main.append(searchForm,searchStatus,noMatch);
 const defs=[
  {id:'chat',icon:'💬',name:'Mesajlaşma',sub:'Grup, özel sohbetler, arama ve aile oylamaları',act:()=>{room='group';mediaDraft=null;chat()}},
  {id:'permissions',icon:'🔐',name:'İzinler',sub:'Kamera, mikrofon ve cihaz uyumluluğu',act:permissionsPanel},
  {id:'security',icon:'🛡️',name:'Güvenlik',sub:'Otomatik kilit ve hesap koruması',act:securityPanel},
  {id:'notifications',icon:'🔔',name:'Bildirimler',sub:'Okunmamış mesajlar ve bildirim ayarı',act:notificationsPanel},
  {id:'assistant',icon:'✦',name:'Ailem Asistanı',sub:'Gemini ile görev, takvim, alışveriş, oylama',act:assistantPanel},
  {id:'websites',icon:'🌐',name:nativeBrowserAvailable()?'Ailem Browser':'Web siteleri',sub:nativeBrowserAvailable()?'İnternette gezin':'Favori bağlantıların',act:websitesPanel},
  {id:'quran',icon:'📖',name:'Kur’an-ı Kerim',sub:'Sureleri oku ve kaldığın yeri kaydet',act:quranPanel},
  {id:'prayer',icon:'🕌',name:'Namaz vakitleri',sub:'Günlük namaz saatleri',act:()=>utilityPanel('prayer')},
  {id:'weather',icon:'🌤️',name:'Hava durumu',sub:'Şu an ve 5 günlük tahmin',act:()=>utilityPanel('weather')},
  {id:'qibla',icon:'🧭',name:'Kıble pusulası',sub:'Kâbe yönünü bul',act:()=>utilityPanel('qibla')},
  ...['birthday','homework','book'].map(id=>({id,...PANEL_LABELS[id],act:()=>familySection(id)})),
  {id:'games',icon:'🎮',name:'Aile oyunları',sub:'3×3, 4’lü sıra ve hızlı matematik',act:gamesPanel},
  {id:'dhikr',icon:'📿',name:'Zikirmatik',sub:'Kişisel zikir sayacın',act:dhikrPanel},
  {id:'theme',icon:'🎨',name:'Görünüm / tema',sub:'Karanlık mod ve renkler',act:themePanel},
  ...['calendar','album','shopping','tasks','announcements','notes'].map(id=>({id,...PANEL_LABELS[id],act:()=>familySection(id)})),
  {id:'members',icon:'👨‍👩‍👦',name:'Aile üyeleri',sub:'Profiller ve bağlantılar',act:membersPanel}
 ];
 label.after(tinyButton('⚙ Ana ekranı kişiselleştir',()=>customizeHome(defs)));
 const ordered=[...defs].sort((a,b)=>Number(hp.pins.includes(b.id))-Number(hp.pins.includes(a.id)));
 for(const d of ordered){
  const button=el('button',undefined,'dash-tile');button.type='button';const icon=el('span',d.icon,'tile-icon');icon.setAttribute('aria-hidden','true');
  const details=el('div',undefined,'tile-details');details.append(el('strong',d.name),el('small',d.sub));const stat=el('span','','tile-stat');
  button.append(icon,details,stat);button.onclick=d.act;grid.append(button);tiles.push([d.id,stat]);searchItems.push({button,text:[d.name,d.sub,DASH_SEARCH_ALIASES[d.id]||''].join(' '),group:'tile'});
 }
 main.append(grid);const birthdayNotice=el('div',undefined,'birthday-alert');birthdayNotice.hidden=true;main.insertBefore(birthdayNotice,grid);
 const controls=el('div',undefined,'dashboard-actions');for(const [id,label,act] of [['password','🔐 Şifre değiştir',passwordPanel],['pair','Yeni cihaz bağla',pairPanel],['backup','Mesaj ve panel yedeği',backupPanel]]){const b=tinyButton(label,act);controls.append(b);searchItems.push({button:b,text:label+' '+DASH_SEARCH_ALIASES[id],group:'action'})}main.append(controls);
 function filterDashboard(){const query=search.value.trim(),matching=[];let tileCount=0,actionCount=0;for(const entry of searchItems){const hit=dashboardMatches(query,entry.text);entry.button.hidden=!hit;if(hit){matching.push(entry);if(entry.group==='tile')tileCount++;else actionCount++}}grid.hidden=!tileCount;controls.hidden=!actionCount;clearSearch.hidden=!query;searchStatus.hidden=!query;searchStatus.textContent=query?matching.length+' bölüm bulundu.':'';noMatch.hidden=!query||matching.length>0;birthdayNotice.hidden=!!query||!birthdayNotice.textContent;return matching}
 search.oninput=filterDashboard;clearSearch.onclick=()=>{search.value='';filterDashboard();search.focus()};search.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();clearSearch.onclick()}};
 searchForm.onsubmit=e=>{e.preventDefault();const matches=filterDashboard();if(search.value.trim()&&matches.length===1)matches[0].button.click();else search.focus()};
 app.append(main);footer();
 function update(){
  const all=sharedItems(),byKind=new Map(),counts=unreadRoomCounts(data,user),unread=[...counts.values()].reduce((sum,n)=>sum+n,0);
  for(const item of all){if(!byKind.has(item.kind))byKind.set(item.kind,[]);byKind.get(item.kind).push(item)}
  const itemsFor=kind=>byKind.get(kind)||[];
  const soon=itemsFor('birthday').filter(x=>birthdayCountdown(x.date)<=7).sort((a,b)=>birthdayCountdown(a.date)-birthdayCountdown(b.date));birthdayNotice.hidden=!soon.length||!!search.value.trim();birthdayNotice.textContent=soon.length?'🎂 '+soon.map(x=>x.title+' · '+birthdayWhen(x.date)).join(' | '):'';
  for(const [id,stat] of tiles){
   if(id==='chat'){stat.textContent=unread?unread+' okunmamış':'Sohbetleri aç';continue}
   if(id==='permissions'){stat.textContent='İzinleri aç';continue}
   if(id==='security'){stat.textContent=securityPrefs().minutes+' dk otomatik kilit';continue}
   if(id==='members'){stat.textContent=names.length+' kişi';continue}
   if(id==='assistant'){stat.textContent=relaySettings()?'Bağlantı kayıtlı':'Bağlantıyı ayarla';continue}
   if(id==='websites'){stat.textContent=nativeBrowserAvailable()?'Tarayıcıyı aç':'Siteleri aç';continue}
   if(id==='quran'){const b=quranBookmark(user);stat.textContent=b?QURAN_NAMES[b.surah-1]+' '+b.ayah:'114 sure';continue}
   if(UTILITY_VIEWS.includes(id)){stat.textContent=panelPlace().name.split(',')[0];continue}
   if(id==='games'){stat.textContent=all.filter(x=>['game','connect4'].includes(x.kind)&&!x.done&&[x.author,x.assigned].includes(user)).length+' açık oyun';continue}
   if(id==='notifications'){stat.textContent=unread+' okunmamış';continue}
   if(id==='dhikr'){const d=dhikrPrefs(user);stat.textContent=d.count+'/'+d.target;continue}
   if(id==='theme'){stat.textContent=themePrefs(user).dark?'Karanlık':'Aydınlık';continue}
   if(id==='book'){stat.textContent=itemsFor('book').filter(x=>!x.done).length+' okunacak';continue}
   if(id==='birthday'){const items=itemsFor(id);stat.textContent=items.length?birthdayWhen(items.reduce((a,b)=>birthdayCountdown(a.date)<=birthdayCountdown(b.date)?a:b).date):'Tarih ekle';continue}
   const items=itemsFor(id);
   if(id==='tasks'||id==='shopping'||id==='homework'){const open=items.filter(x=>!x.done).length;stat.textContent=open+' bekleyen';}
   else if(id==='calendar'){stat.textContent=items.filter(x=>x.date>=dateKey()).length+' yaklaşan'}
   else stat.textContent=items.length+' '+(id==='album'?'medya':id==='notes'?'not':'duyuru');
  }
  renderStrip();
 }
 setPanelRefresh(update);update();filterDashboard();
}
function membersPanel(){
 if(!user){login();return}
 view='members';header();const panel=el('div',undefined,'family-section'),list=el('div',undefined,'members-list');
 panel.append(sectionTop('👥','Aile üyeleri'),list);
 function render(){
  const cards=names.map(n=>{
   const card=el('div',undefined,'member-card'),text=el('div',undefined,'member-details');text.append(el('strong',n===user?n+' (Sen)':display(n)));
   if(n===user)text.append(el('small','Bu cihaz'));
   else{const status=el('small','');status.dataset.presence=n;text.append(status)}
   card.append(avatar(n),text);
   if(n===user)card.append(tinyButton('Profil',profile),tinyButton('Şifre',passwordPanel));
   else card.append(tinyButton('Mesaj',()=>{room=n;mediaDraft=null;chat()}));
   return card;
  });
  list.replaceChildren(...cards);renderPresence();
 }
 panel.append(tinyButton('Aile bağlantıları',pairPanel));app.append(panel);footer();setPanelRefresh(render);render();
}
function sectionTop(icon,name,backAction=dashboard,backLabel='← Ana panel'){
 const row=el('div',undefined,'section-top'),h=el('h2',icon+' '+name),back=tinyButton(backLabel,backAction);
 row.append(h,back);return row;
}
function field(form,label,control){
 const wrap=el('div',undefined,'field'),lab=el('label',label);const id='panel-field-'+Math.random().toString(36).slice(2,11);control.id=id;lab.htmlFor=id;wrap.append(lab,control);form.append(wrap);return control;
}
function inputField(form,label,type,max,required=false){
 const x=el('input');x.type=type;if(max)x.maxLength=max;x.required=required;return field(form,label,x);
}
function textareaField(form,label,required=false){
 const x=el('textarea');x.rows=3;x.maxLength=5000;x.required=required;return field(form,label,x);
}
function familySection(kind){
 if(!user||!PANEL_KINDS.includes(kind)){dashboard();return}
 view='panel-'+kind;header();const owner=user,meta=PANEL_LABELS[kind],panel=el('div',undefined,'family-section');
 panel.append(sectionTop(meta.icon,meta.name),el('p','Aile üyeleri bağlı olduğunda değişiklikler otomatik eşitlenir.','panel-help'));
 if(kind==='album'){albumSection(panel);app.append(panel);footer();refreshFamilyPanel();return}
 const form=el('form',undefined,'panel-form'),formTitle=el('h3',meta.add);form.append(formTitle);
 const title=inputField(form,kind==='shopping'?'Ürün':kind==='calendar'?'Etkinlik adı':kind==='birthday'?'Kimin doğum günü?':kind==='homework'?'Ders / ödev adı':kind==='book'?'Kitap adı':'Başlık','text',160,true);
 const note=textareaField(form,kind==='shopping'?'Miktar veya not':kind==='book'?'Yazar, okuma sayfası veya not':'Açıklama',false);
 let due=null,time=null,assigned=null,bMonth=null,bDay=null;
 if(kind==='birthday'){const box=el('div',undefined,'birthday-fields');bMonth=el('select');for(let m=1;m<=12;m++){const o=el('option',new Date(2000,m-1,1).toLocaleDateString('tr-TR',{month:'long'}));o.value=String(m);bMonth.append(o)}bDay=el('input');bDay.type='number';bDay.min='1';bDay.max='31';bDay.step='1';bDay.required=true;bMonth.value=String(new Date().getMonth()+1);bDay.value=String(new Date().getDate());field(box,'Ay',bMonth);field(box,'Gün',bDay);form.append(box,el('small','Doğum yılı gerekmez; hatırlatma her yıl tekrarlanır.'));}
 if(kind==='calendar'||kind==='tasks'||kind==='homework'){due=inputField(form,kind==='calendar'?'Tarih':'Son tarih','date',null,kind==='calendar');if(kind==='calendar')due.value=dateKey();if(kind==='calendar'||kind==='tasks')time=inputField(form,'Saat (isteğe bağlı)','time',null)}
 if(kind==='tasks'||kind==='homework'||kind==='book'){assigned=el('select');const unlabeled=el('option','Herkes');unlabeled.value='';assigned.append(unlabeled);for(const n of names){const option=el('option',n);option.value=n;assigned.append(option)}field(form,kind==='homework'?'Ödevi yapacak kişi':kind==='book'?'Kim okuyor?':'Kim yapacak?',assigned)}
 const row=el('div',undefined,'line'),submit=el('button','Ekle'),cancel=tinyButton('Vazgeç',()=>resetForm());cancel.hidden=true;submit.type='submit';row.append(submit,cancel);form.append(row);
 const status=el('p','','panel-status');status.setAttribute('role','status');form.append(status);
 let editing=null,working=false,selectedDate=dateKey(),filterDate=kind==='calendar'?dateKey():'',month=new Date(new Date().getFullYear(),new Date().getMonth(),1);
 const listing=el('div',undefined,'panel-list'),heading=el('h3',meta.name);
 let calendar=null,calendarTitle=null,calendarDays=null;
 if(kind==='calendar'){
  calendar=el('div',undefined,'calendar-box');const toolbar=el('div',undefined,'calendar-toolbar'),prev=tinyButton('‹',()=>{month.setMonth(month.getMonth()-1);render()}),next=tinyButton('›',()=>{month.setMonth(month.getMonth()+1);render()});prev.setAttribute('aria-label','Önceki ay');next.setAttribute('aria-label','Sonraki ay');calendarTitle=el('strong','');toolbar.append(prev,calendarTitle,next);
  calendarDays=el('div',undefined,'calendar-grid');
  const all=tinyButton('Tüm etkinlikler',()=>{filterDate='';render()});
  calendar.append(toolbar,calendarDays,all);panel.append(calendar);
 }
 panel.append(form,heading,listing);
 function resetForm(){
  editing=null;form.reset();if(bMonth){bMonth.value=String(new Date().getMonth()+1);bDay.value=String(new Date().getDate())}if(due&&kind==='calendar')due.value=selectedDate;formTitle.textContent=meta.add;submit.textContent='Ekle';cancel.hidden=true;status.textContent='';
 }
 function edit(item){
  editing=item.id;title.value=item.title;note.value=item.text;if(due)due.value=item.date;if(time)time.value=item.time;if(assigned)assigned.value=item.assigned;if(bMonth){bMonth.value=String(Number(item.date.slice(5,7)));bDay.value=String(Number(item.date.slice(8,10)))}
  formTitle.textContent='Düzenle';submit.textContent='Kaydet';cancel.hidden=false;status.textContent='';title.focus();form.scrollIntoView?.({behavior:'smooth',block:'nearest'});
 }
 async function remove(item){
  if(!confirm('Bu kayıt aile panelinden silinsin mi?'))return;const existing=data.familyItems[item.id];if(!existing||existing.deleted)return;
  if(!await commitPanel(deletePanelItem(existing)))status.textContent='Kayıt silinemedi. Tekrar dene.';
 }
 async function toggle(item){
  const existing=data.familyItems[item.id];if(!existing||existing.deleted)return;
  if(!await commitPanel(makePanelItem(kind,{done:!existing.done},existing)))status.textContent='Değişiklik kaydedilemedi.';
 }
 form.onsubmit=async e=>{
  e.preventDefault();if(working||user!==owner||!title.value.trim())return;
  const old=editing?data.familyItems[editing]:null;if(editing&&(!old||old.deleted)){status.textContent='Bu kayıt başka bir cihazda silinmiş.';return}
  const fields={title:title.value.trim(),text:note.value.trim(),date:due?.value||'',time:time?.value||'',assigned:assigned?.value||''};
  if(kind==='calendar'&&!fields.date){status.textContent='Bir tarih seç.';return}
  if(kind==='birthday'){fields.date='2000-'+String(Number(bMonth.value)).padStart(2,'0')+'-'+String(Number(bDay.value)).padStart(2,'0');if(!validDateKey(fields.date)){status.textContent='Geçerli bir ay ve gün seç.';return}}
  const item=makePanelItem(kind,fields,old);
  working=true;submit.disabled=true;cancel.disabled=true;status.textContent='Kaydediliyor…';
  try{if(await commitPanel(item)){if(view==='panel-'+kind&&user===owner){resetForm();status.textContent='Kaydedildi.';if(kind==='calendar'){selectedDate=item.date;filterDate=item.date;due.value=item.date;const [y,m]=item.date.split('-').map(Number);month=new Date(y,m-1,1);render()}}}else status.textContent='Kayıt yapılamadı. Depolamayı ve bağlantıyı kontrol et.'}
  finally{working=false;submit.disabled=false;cancel.disabled=false}
 };
 function renderCalendar(items){
  if(!calendar)return;
  calendarTitle.textContent=month.toLocaleDateString('tr-TR',{month:'long',year:'numeric'});
  const year=month.getFullYear(),m=month.getMonth(),first=(new Date(year,m,1).getDay()+6)%7,days=new Date(year,m+1,0).getDate(),cells=[];
  for(const d of ['Pt','Sa','Ça','Pe','Cu','Ct','Pa'])cells.push(el('span',d,'calendar-weekday'));
  for(let i=0;i<first;i++)cells.push(el('span','','calendar-blank'));
  const counts=new Map();for(const e of items)counts.set(e.date,(counts.get(e.date)||0)+1);
  for(let day=1;day<=days;day++){
   const key=dateKey(new Date(year,m,day));const btn=el('button',String(day),'calendar-day');btn.type='button';
   if(key===filterDate)btn.classList.add('selected');if(key===dateKey())btn.classList.add('today');
   if(counts.has(key))btn.append(el('span',String(counts.get(key)),'calendar-count'));btn.setAttribute('aria-label',trDate(key)+(counts.has(key)?', '+counts.get(key)+' etkinlik':''));
   btn.onclick=()=>{selectedDate=key;filterDate=key;if(!editing)due.value=key;render()};cells.push(btn);
  }
  calendarDays.replaceChildren(...cells);
 }
 function render(){
  let items=sharedItems(kind);
  if(kind==='calendar'){renderCalendar(items);heading.textContent=filterDate?trDate(filterDate):'Tüm etkinlikler';items=items.filter(x=>!filterDate||x.date===filterDate).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time)||b.updated-a.updated)}
  else if(kind==='birthday')items=items.sort((a,b)=>birthdayCountdown(a.date)-birthdayCountdown(b.date));
  else if(kind==='tasks'||kind==='shopping'||kind==='homework'||kind==='book')items=items.sort((a,b)=>Number(a.done)-Number(b.done)||b.updated-a.updated);
  const cards=[];
  for(const item of items){
   const card=el('article',undefined,'panel-item'+(item.done?' item-done':'')),top=el('div',undefined,'panel-item-top');
   if(kind==='shopping'||kind==='tasks'||kind==='homework'||kind==='book'){const check=el('input');check.type='checkbox';check.checked=item.done;check.setAttribute('aria-label',item.title+(kind==='book'?' okundu':' tamamlandı'));check.onchange=()=>toggle(item);top.append(check)}
   const details=el('div',undefined,'panel-item-details');details.append(el('strong',item.title));
   if(item.text)details.append(el('p',item.text,'item-text'));
   const bits=[item.date?(kind==='birthday'?birthdayLabel(item.date)+' · '+birthdayWhen(item.date):trDate(item.date)):'',item.time,item.assigned?(kind==='homework'?'Öğrenci: ':kind==='book'?'Okuyan: ':'Görevli: ')+item.assigned:'',kind==='homework'&&!item.done&&item.date&&item.date<dateKey()?'Süresi geçti':'',item.author].filter(Boolean);details.append(el('small',bits.join(' · ')));
   top.append(details);card.append(top);const actions=el('div',undefined,'panel-item-actions');actions.append(tinyButton('Düzenle',()=>edit(item)),tinyButton('Sil',()=>remove(item)));card.append(actions);cards.push(card);
  }
  listing.replaceChildren(...(cards.length?cards:[el('p',meta.empty,'empty-state')]));
 }
 setPanelRefresh(render);app.append(panel);footer();render();
}
function albumSection(panel){
 const owner=user,form=el('form',undefined,'panel-form');form.append(el('h3','Albüm öğesi ekle'));
 const title=inputField(form,'Açıklama (isteğe bağlı)','text',160),picker=el('input');picker.type='file';picker.accept='image/*,video/*';field(form,'Fotoğraf veya video',picker);
 const info=el('small','Video en fazla 8 MB olabilir.');
 const submit=el('button','Albüme ekle');submit.type='submit';
 const status=el('p','','panel-status');status.setAttribute('role','status');form.append(info,submit,status);
 const gallery=el('div',undefined,'album-grid'),paging=el('div',undefined,'history-controls');panel.append(form,paging,gallery);
 let albumPage=0,albumSignature='';
 form.onsubmit=async e=>{
  e.preventDefault();if(submit.disabled||user!==owner)return;const file=picker.files?.[0];if(!file){status.textContent='Önce bir fotoğraf veya video seç.';return}
  submit.disabled=true;status.textContent='Dosya hazırlanıyor…';
  try{
   const ext=(file.name.split('.').pop()||'').toLowerCase();const kind=file.type.startsWith('video/')||['mp4','webm','mov','m4v','ogv'].includes(ext)?'video':'image';
   const media=await prepareMedia(file,kind);if(user!==owner||view!=='panel-album')return;
   const item=makePanelItem('album',{title:title.value.trim()|| (kind==='video'?'Aile videosu':'Aile fotoğrafı'),media});
   if(!await commitPanel(item))throw Error('Albüm öğesi kaydedilemedi.');
   form.reset();albumPage=0;render();status.textContent='Albüme eklendi.';
  }catch(err){status.textContent=err.message||'Dosya eklenemedi.'}
  finally{submit.disabled=false}
 };
 function render(){
  const items=sharedItems('album'),cards=[],pages=Math.max(1,Math.ceil(items.length/24));
  albumPage=Math.max(0,Math.min(albumPage,pages-1));
  const visible=items.slice(albumPage*24,(albumPage+1)*24),signature=JSON.stringify([albumPage,items.length,...visible.map(x=>[x.id,panelTag(x)])]);
  if(signature===albumSignature)return;albumSignature=signature;
  const prev=tinyButton('← Yeni fotoğraflar',()=>{albumPage--;render()}),next=tinyButton('Daha eski →',()=>{albumPage++;render()});
  prev.disabled=albumPage===0;next.disabled=albumPage>=pages-1;paging.hidden=pages===1;
  paging.replaceChildren(prev,el('small',(albumPage+1)+' / '+pages+' · '+items.length+' öğe'),next);
  for(const item of visible){
   const card=el('article',undefined,'album-card');
   const mediaBox=el('div',undefined,'album-media');
   if(item.media.kind==='image'){const img=el('img');img.src=item.media.url;img.alt=item.title;img.loading='lazy';img.decoding='async';mediaBox.append(img)}
   else{const v=el('video');v.src=item.media.url;v.controls=true;v.playsInline=true;v.preload='none';mediaBox.append(v)}
   const details=el('div',undefined,'album-details');details.append(el('strong',item.title),el('small',item.author+' · '+new Date(item.updated).toLocaleDateString('tr-TR')));
   const actions=el('div',undefined,'panel-item-actions'),download=el('a','İndir','media-download');download.href=item.media.url;download.download=safeFilename(item.media.name,item.media.kind);actions.append(download,tinyButton('Sil',async()=>{if(confirm('Albüm öğesi silinsin mi?')){const latest=data.familyItems[item.id];if(latest&&!latest.deleted&&!await commitPanel(deletePanelItem(latest)))status.textContent='Silinemedi.'}}));
   details.append(actions);card.append(mediaBox,details);cards.push(card);
  }
  gallery.replaceChildren(...(cards.length?cards:[el('p',PANEL_LABELS.album.empty,'empty-state')]));
 }
 setPanelRefresh(render);
}

function unreadRoomCounts(src,owner){
 const counts=new Map(),seenByRoom=new Map();
 for(const m of src.messages){
  if(m.from===owner||(src.receipts[m.id]?.[owner]||0)>=2||!visibleTo(m,owner))continue;
  let seen=seenByRoom.get(m.room);if(!seen){seen=new Set(src.seen[owner+'@'+m.room]||[]);seenByRoom.set(m.room,seen)}
  if(!seen.has(m.id))counts.set(m.room,(counts.get(m.room)||0)+1)
 }
 return counts
}
function unseen(n){return unreadRoomCounts(data,user).get(key(n))||0}
function connectedTo(n){return activePeers(n).length>0}
function renderPresence(){const live=fxLiveMembers();for(const x of document.querySelectorAll('[data-presence]')){const text=live.has(x.dataset.presence)?'Bağlı':'Sunucu üzerinden';if(x.textContent!==text)x.textContent=text;if(x.className!=='presence')x.className='presence'}for(const a of document.querySelectorAll('[data-fx-member]'))a.classList.toggle('fx-online',live.has(a.dataset.fxMember))}
function updateReceipts(){
 const nodes=document.querySelectorAll('[data-receipt]');if(!nodes.length||!data)return;
 const pending=new Map();for(const x of nodes){const id=x.dataset.receipt;if(!pending.has(id))pending.set(id,[]);pending.get(id).push(x)}
 // Scan newest-first and stop as soon as the currently rendered receipts are found.
 // No full-history message Map when the dashboard or another screen is open.
 for(let i=data.messages.length-1;i>=0&&pending.size;i--){
  const m=data.messages[i],targets=pending.get(m.id);if(!targets)continue;
  const r=receiptText(m);for(const x of targets)fxRenderReceipt(x,m.id,r);pending.delete(m.id)
 }
}
function selectRoom(n){if(room!==n){room=n;mediaDraft=null}chat()}
function appendMedia(b,m){
 if(m.audio){const a=el('audio');a.controls=true;a.preload='none';a.src=m.audio;b.append(el('small','🎙️ Sesli mesaj'),a);return}
 if(!m.media){b.append(el('div',m.body));return}
 const media=m.media,download=el('a','Dosyayı indir','media-download');download.href=media.url;download.download=safeFilename(media.name,media.kind);
 if(media.kind==='image'){
  const img=el('img',undefined,'chat-photo');img.alt='Gönderilen fotoğraf';img.loading='lazy';img.decoding='async';img.src=media.url;
  const link=el('a');link.href=media.url;link.download=download.download;link.append(img);b.append(link,download);
 }else{
  const v=el('video',undefined,'chat-video');v.controls=true;v.playsInline=true;v.preload='none';v.src=media.url;
  const label=el('small','Video açılmazsa dosyayı indirip oynat.');
  v.onerror=()=>{label.textContent='Bu tarayıcı bu video biçimini oynatamıyor. Dosyayı indir.'};
  b.append(v,label,download);
 }
}
let mediaDraft=null;
function safeFilename(name,kind){
 return String(name|| (kind==='image'?'ailem-fotograf.jpg':'ailem-video.mp4')).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,150)||'ailem-dosya';
}
async function commitMessage(m){
 if(user!==m.from||!validMessage(m))return false;
 const fxSource=fxRect(document.querySelector('.compose'));
 data.messages.push(m);
 if(!await save()){
  data.messages=data.messages.filter(v=>v.id!==m.id);await save();refreshStatus();return false;
 }
 fxRememberMessage(m,fxSource);syncAll();return true;
}
const CHAT_PAGE_SIZE=80;
let chatHistory=null;
function chatMessagePage(messages,options={}){
 const reactions=fxReactionIndex(messages),visible=reactions.linked.size?messages.filter(m=>!reactions.linked.has(m.id)):messages;
 let end=visible.length,targetId=options.targetId||null;
 if(targetId&&reactions.linked.has(targetId))targetId=messages.find(m=>m.id===targetId)?.reactionTo||targetId;
 if(targetId){const index=visible.findIndex(m=>m.id===targetId);if(index>=0)end=Math.min(visible.length,index+1+Math.floor(CHAT_PAGE_SIZE/2));else targetId=null}
 else if(options.endId){const index=visible.findIndex(m=>m.id===options.endId);end=index>=0?index+1:Math.min(visible.length,Math.max(1,options.fallbackEnd||visible.length))}
 const start=Math.max(0,end-CHAT_PAGE_SIZE);
 return {items:visible.slice(start,end),reactions,total:visible.length,start,end,targetId,
  endId:end<visible.length?visible[end-1]?.id:null,
  older:start>0?visible[start-1].id:null,
  newer:end<visible.length?visible[Math.min(visible.length,end+CHAT_PAGE_SIZE)-1].id:null,
  newerIsLatest:end+CHAT_PAGE_SIZE>=visible.length}
}
function captureChatAnchor(area){
 if(!area)return null;
 const top=area.getBoundingClientRect().top;
 for(const node of area.querySelectorAll('[data-message-id]')){const rect=node.getBoundingClientRect();if(rect.bottom>top)return {id:node.dataset.messageId,offset:rect.top-top}}
 return null
}
function findChatBubble(area,id){return id?[...area.querySelectorAll('[data-message-id]')].find(x=>x.dataset.messageId===id):null}
function chat(opt={}){
 if(!user){login();return}
 const oldInput=document.querySelector('.compose input'),oldArea=document.querySelector('.messages');
 const oldDraft=opt.preserve?oldInput?.value||'':'';
 const wasFocused=opt.preserve&&document.activeElement===oldInput;
 const prevScroll=oldArea?.scrollTop||0,nearBottom=!oldArea||oldArea.scrollHeight-oldArea.scrollTop-oldArea.clientHeight<100;
 const anchor=opt.preserve&&!opt.pageMove&&!nearBottom?captureChatAnchor(oldArea):null,oldSelection=wasFocused?[oldInput.selectionStart,oldInput.selectionEnd]:null;
 const continuing=opt.preserve&&view==='chat'&&chatHistory?.owner===user&&chatHistory?.room===key(room);
 view='chat';const k=key(room);const changed=markRead(k);if(changed)save().then(ok=>{if(ok)syncAll()});
 header();
 const layout=el('div',undefined,'layout'),nav=el('nav'),sec=el('section'),counts=unreadRoomCounts(data,user);
 for(const n of ['group',...names.filter(n=>n!==user)]){
  const count=counts.get(key(n))||0,b=el('button',undefined,n===room?'active':''),details=el('div',undefined,'nav-name');
  details.append(el('span',(n==='group'?'Aile grubu':display(n))+(count?' ('+count+')':'')));
  if(n!=='group'){const p=el('small','');p.dataset.presence=n;details.append(p)}
  b.append(avatar(n),details);b.onclick=()=>selectRoom(n);nav.append(b);
 }
 const h=el('div',undefined,'heading');
 h.append(el('strong',room==='group'?'Aile grubu':display(room)));
 const messagingTools=el('div',undefined,'messaging-tools');
 messagingTools.setAttribute('aria-label','Mesajlaşma araçları');
 function openMessagingTool(act){if(hasUnsentDraft()&&!confirm('Gönderilmemiş taslağı bırakıp devam edilsin mi?'))return;mediaDraft=null;act()}
 messagingTools.append(tinyButton('🔎 Mesajlarda ara',()=>openMessagingTool(messageSearchPanel)),tinyButton('🗳️ Aile oylamaları',()=>openMessagingTool(pollsPanel)),tinyButton('🔔 Bildirimler',()=>openMessagingTool(notificationsPanel)));
 if(room!=='group'){messagingTools.prepend(tinyButton('📞 Sesli ara',()=>startCall(room,'audio')),tinyButton('📹 Görüntülü ara',()=>startCall(room,'video')));}
 if(room==='group')h.append(el('div',names.length+' aile üyesi','meta'));
 else {const p=el('div','');p.dataset.presence=room;h.append(p)}
 const area=el('div',undefined,'messages'),msgs=data.messages.filter(m=>m.room===k&&visibleTo(m,user));
 const page=chatMessagePage(msgs,{targetId:opt.targetId,endId:opt.latest?null:opt.pageMove?opt.endId:continuing?chatHistory.endId:null,fallbackEnd:continuing?chatHistory.end:undefined}),reactions=page.reactions;
 chatHistory={owner:user,room:k,endId:page.endId,end:page.end};
 const history=el('div',undefined,'history-controls'),owner=user;
 function go(endId,latest=false){if(user===owner&&view==='chat'&&key(room)===k&&!recording)chat({preserve:true,pageMove:true,endId,latest})}
 if(page.older||page.newer){
  const older=tinyButton('← Eski mesajlar',()=>go(page.older)),newer=tinyButton('Yeni mesajlar →',()=>go(page.newer,page.newerIsLatest));older.disabled=!page.older;newer.disabled=!page.newer;
  history.append(older,el('small',(page.start+1)+'–'+page.end+' / '+page.total),newer);if(page.newer)history.append(tinyButton('En yeniye git',()=>go(null,true)));history.setAttribute('aria-label','Mesaj geçmişi')
 }
 if(!page.total)area.append(el('small','Henüz mesaj yok. İlk mesajı gönder!'));
 for(const m of page.items){
  const b=el('div',undefined,'bubble'+(m.from===user?' mine':'')),sender=el('div',undefined,'sender');
  b.dataset.messageId=m.id;sender.append(avatar(m.from),el('strong',m.from===user?'Sen':display(m.from)));b.append(sender);appendMedia(b,m);
  const meta=el('div',m.time,'meta');
  if(m.from===user){
   const receipt=el('span','');receipt.dataset.receipt=m.id;meta.append(receipt);
   const del=el('button','Sil');del.type='button';
   del.onclick=()=>{
    del.hidden=true;const prompt=el('span',' Mesaj silinsin mi? '),yes=el('button','Evet, sil'),no=el('button','Vazgeç');yes.type=no.type='button';
    yes.onclick=async()=>{yes.disabled=true;const owner=user,rect=fxRect(b);data.deleted[m.id]={from:user,room:m.room};data.messages=data.messages.filter(x=>x.id!==m.id);delete data.receipts[m.id];const ok=await save();syncAll();if(user===owner&&view==='chat'&&key(room)===k){chat({preserve:true});if(ok)fxDelete(rect)}};
    no.onclick=()=>{prompt.remove();yes.remove();no.remove();del.hidden=false};meta.append(prompt,yes,no);
   };meta.append(del);
  }
  if(!m.reactionTo)meta.append(fxReactionButton(m,reactions.byParent.get(m.id)||[],k));
  b.append(meta);area.append(b);
 }
 const f=el('form',undefined,'compose'),inp=el('input');inp.placeholder='Mesaj yaz…';inp.maxLength=20000;inp.value=oldDraft;
 const send=el('button','Gönder');send.type='submit';const sendStatus=el('small','','send-status');sendStatus.setAttribute('role','status');
 let sending=false;f.onsubmit=async e=>{
  e.preventDefault();const body=inp.value.trim();if(!body||sending)return;sending=true;send.disabled=true;
  const m=makeMessage(body,k);const ok=await commitMessage(m);sending=false;
  if(user!==m.from||key(room)!==k)return;
  if(ok){const current=document.querySelector('.compose input');if(current?.value===body||current?.value.trim()===body)current.value='';chat({preserve:true,latest:true});document.querySelector('.compose input')?.focus()}
  else{send.disabled=false;sendStatus.textContent='Mesaj kaydedilemedi. Depolama alanını kontrol et.'}
 };
 f.append(inp,send);const typing=fxTypingIndicator(inp);
 const tools=el('div',undefined,'voice-tools'),emoji=el('button','😀 Emoji','secondary'),mic=el('button','🎙️ Ses kaydet','secondary'),stop=el('button','Kaydı gönder'),cancel=el('button','İptal','secondary'),status=el('small',''),palette=el('div',undefined,'emoji-panel');
 const photo=el('button','📷 Fotoğraf','secondary'),video=el('button','🎬 Video','secondary'),picker=el('input');picker.type='file';picker.hidden=true;
 let mediaBusy=false;
 photo.onclick=()=>{picker.accept='image/*';picker.dataset.kind='image';picker.value='';picker.click()};
 video.onclick=()=>{picker.accept='video/*';picker.dataset.kind='video';picker.value='';picker.click()};
 picker.onchange=async()=>{
  const file=picker.files?.[0];if(!file||mediaBusy)return;const owner=user,kind=picker.dataset.kind;
  mediaBusy=true;status.textContent='Dosya hazırlanıyor…';photo.disabled=video.disabled=true;
  try{const media=await prepareMedia(file,kind);if(user!==owner||key(room)!==k||view!=='chat')return;mediaDraft={owner,k,media};chat({preserve:true})}
  catch(e){if(user===owner&&key(room)===k){const x=document.querySelector('.voice-tools small');if(x)x.textContent=e.message||'Dosya hazırlanamadı.'}}
  finally{mediaBusy=false;photo.disabled=video.disabled=false;picker.value=''}
 };
 palette.hidden=true;stop.hidden=cancel.hidden=true;
 for(const symbol of ['😀','😂','🥰','😍','😊','😎','😭','😡','😱','🤔','👍','👎','❤️','💚','🎉','🔥','🙏','👋','🤩','😴','🤣','😇','💯','⚽','🍅','🤗','😜','💩']){
  const b=el('button',symbol,'secondary');b.onclick=()=>{const start=inp.selectionStart??inp.value.length,end=inp.selectionEnd??start;inp.setRangeText(symbol,start,end,'end');inp.focus();inp.dispatchEvent(new Event('input'))};palette.append(b);
 }
 emoji.onclick=()=>palette.hidden=!palette.hidden;mic.onclick=()=>startRecording(k,{mic,stop,cancel,status});stop.onclick=finishRecording;
 cancel.onclick=()=>{cancelRecording();mic.disabled=false;stop.hidden=cancel.hidden=true;status.textContent='Kayıt iptal edildi.'};
 tools.append(emoji,mic,photo,video,stop,cancel,picker,status);
 sec.append(h,messagingTools);if(history.childNodes.length)sec.append(history);sec.append(area,f,typing,sendStatus,tools,palette);
 if(mediaDraft?.owner===user&&mediaDraft.k===k){
  const panel=el('div',undefined,'attachment-preview'),media=mediaDraft.media;
  panel.append(el('strong',media.kind==='image'?'Fotoğraf göndermeye hazır':'Video göndermeye hazır'),el('small',media.name));
  if(media.kind==='image'){const thumb=el('img',undefined,'attachment-thumb');thumb.src=media.url;thumb.alt='Fotoğraf önizlemesi';panel.append(thumb)}
  const buttons=el('div',undefined,'line'),yes=el('button','Gönder'),no=el('button','Vazgeç','secondary'),hint=el('small','');
  yes.onclick=async()=>{yes.disabled=no.disabled=true;const owner=user,m=makeMessage(media.kind==='image'?'Fotoğraf':'Video',k,{media});const ok=await commitMessage(m);if(user!==owner||key(room)!==k)return;if(ok){mediaDraft=null;chat({preserve:true,latest:true})}else{hint.textContent='Dosya kaydedilemedi. Depolama alanını kontrol et.';yes.disabled=no.disabled=false}};
  no.onclick=()=>{mediaDraft=null;chat({preserve:true})};buttons.append(yes,no);panel.append(buttons,hint);sec.append(panel);
 }
 layout.append(nav,sec);app.append(layout);footer();renderPresence();updateReceipts();
 const ownArrival=[...fxPendingMessages.values()].some(x=>x.owner===user&&x.room===k&&!x.incoming&&!x.started&&Date.now()-x.at<5000);
 const hit=findChatBubble(area,page.targetId);
 if(hit){hit.scrollIntoView({block:'center'});hit.classList.add('v7-highlight')}
 else if(opt.pageMove){area.scrollTop=opt.latest?area.scrollHeight:0}
 else if(opt.preserve&&!nearBottom&&!ownArrival&&!opt.latest){
  area.scrollTop=prevScroll;const first=anchor&&findChatBubble(area,anchor.id);if(first)area.scrollTop+=first.getBoundingClientRect().top-area.getBoundingClientRect().top-anchor.offset
 }else area.scrollTop=area.scrollHeight;
 if(wasFocused){inp.focus();if(oldSelection)try{inp.setSelectionRange(...oldSelection)}catch{}}
 fxMessageBubbles(area);
}
function readDataURL(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Dosya okunamadı.'));reader.readAsDataURL(file)})}
async function prepareMedia(file,kind){
 if(kind==='image'){
  if(file.size>25*1024*1024)throw Error('Fotoğraf en fazla 25 MB olabilir.');
  const url=URL.createObjectURL(file);
  try{
   const img=await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('Fotoğraf açılamadı. JPG veya PNG biçiminde yeniden dene.'));i.src=url});
   let max=1280,canvas=el('canvas'),result='';
   for(let step=0;step<5;step++){
    const scale=Math.min(1,max/Math.max(img.naturalWidth||img.width,img.naturalHeight||img.height));
    canvas.width=Math.max(1,Math.round((img.naturalWidth||img.width)*scale));canvas.height=Math.max(1,Math.round((img.naturalHeight||img.height)*scale));
    const c=canvas.getContext('2d');if(!c)throw Error('Fotoğraf hazırlama desteklenmiyor.');c.fillStyle='#ffffff';c.fillRect(0,0,canvas.width,canvas.height);c.drawImage(img,0,0,canvas.width,canvas.height);result=canvas.toDataURL('image/jpeg',.82-step*.1);
    if(mediaURL(result,'image',MAX_IMAGE))break;max=Math.round(max*.74);
   }
   if(!mediaURL(result,'image',MAX_IMAGE))throw Error('Fotoğraf küçültülemedi.');
   return {kind:'image',name:safeFilename(file.name.replace(/\.[^.]+$/,'')+'.jpg','image'),url:result};
  }finally{URL.revokeObjectURL(url)}
 }
 if(file.size>MAX_VIDEO)throw Error('Video en fazla 8 MB olabilir. Daha kısa veya küçük bir video seç.');
 const extension=(file.name.split('.').pop()||'').toLowerCase();
 const byExt={mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime',m4v:'video/x-m4v',ogv:'video/ogg'};
 const mime=/^video\/(mp4|webm|quicktime|ogg|x-m4v)$/.test(file.type)?file.type:byExt[extension];
 if(!mime)throw Error('MP4, WebM veya MOV video seç.');
 const blob=new Blob([file],{type:mime}),url=await readDataURL(blob);
 if(!mediaURL(url,'video',MAX_VIDEO))throw Error('Video hazırlanamadı.');
 return {kind:'video',name:safeFilename(file.name,'video'),url};
}
function cancelRecording(){
 const r=recording;recording=null;if(!r)return;r.cancelled=true;clearTimeout(r.timer);fxStopMeter(r);
 try{if(r.rec&&r.rec.state!=='inactive')r.rec.stop()}catch(e){}
 if(r.stream)r.stream.getTracks().forEach(t=>t.stop());
}
function finishRecording(){const r=recording;if(r?.rec?.state==='recording'){clearTimeout(r.timer);fxStopMeter(r);r.rec.stop();r.ui.status.textContent='Ses kaydı hazırlanıyor…';r.ui.stop.disabled=true}}
async function startRecording(k,ui){
 if(recording)return;
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){ui.status.textContent='Bu tarayıcıda mikrofon kaydı desteklenmiyor. Tarayıcı uyumluluk testini aç.';return}
 const r={owner:user,k,ui,chunks:[]};recording=r;ui.mic.disabled=true;ui.cancel.hidden=false;ui.status.textContent='Mikrofon izni bekleniyor…';
 try{
  const stream=await navigator.mediaDevices.getUserMedia({audio:true});if(recording!==r){stream.getTracks().forEach(t=>t.stop());return}
  r.stream=stream;
  const formats=['audio/mp4;codecs=mp4a.40.2','audio/webm;codecs=opus','audio/mp4','audio/webm','audio/ogg;codecs=opus'];
  const mime=formats.find(f=>typeof MediaRecorder.isTypeSupported==='function'&&MediaRecorder.isTypeSupported(f));
  try{r.rec=mime?new MediaRecorder(stream,{mimeType:mime}):new MediaRecorder(stream)}catch(e){r.rec=new MediaRecorder(stream)}
  r.rec.ondataavailable=e=>{if(e.data.size)r.chunks.push(e.data)};
  r.rec.onstop=async()=>{
   fxStopMeter(r);stream.getTracks().forEach(t=>t.stop());if(recording!==r||r.cancelled)return;
   try{
    const blob=new Blob(r.chunks,{type:r.rec.mimeType||r.chunks[0]?.type||'audio/webm'});
    if(!blob.size||blob.size>MAX_AUDIO)throw Error('Ses kaydı çok büyük veya boş.');
    const audio=await readDataURL(blob);if(recording!==r)return;
    const m=makeMessage('Sesli mesaj',r.k,{audio});recording=null;
    if(await commitMessage(m)){if(user===r.owner&&key(room)===r.k)chat({preserve:true,latest:true})}
    else throw Error('Ses kaydı kaydedilemedi.');
   }catch(e){recording=null;ui.mic.disabled=false;ui.stop.hidden=ui.cancel.hidden=true;ui.stop.disabled=false;ui.status.textContent=e.message||'Ses kaydı gönderilemedi.'}
  };
  r.rec.start();try{fxStartMeter(r)}catch{}ui.stop.hidden=false;ui.stop.disabled=false;ui.status.textContent='🔴 Kayıt yapılıyor (en fazla 30 saniye)';r.timer=setTimeout(finishRecording,30000);
 }catch(e){if(recording!==r)return;cancelRecording();ui.mic.disabled=false;ui.stop.hidden=ui.cancel.hidden=true;ui.status.textContent='Mikrofon açılamadı. Tarayıcı izinlerini kontrol et.'}
}

const peers=dict(),targets=dict(),nextTry=dict();
let pairing=false,node=null,timer=null,restartTimer=null,device=null,links=dict(),networkStatus='',familyKey=null,slot=-1,epoch=0,nodeOpenedAt=0,lastReconnect=0,starting=false,slotIDs=[],slotOrder=[],slotIndex=0;
