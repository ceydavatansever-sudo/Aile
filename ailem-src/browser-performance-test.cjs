// Real Chromium test, with isolated synthetic data. No accounts, network, or live Worker.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const current=path.resolve(__dirname,'../Ailem_8_3.html'),baseline=process.argv[2]&&path.resolve(process.argv[2]);
const server=http.createServer((req,res)=>{
 if(req.url==='/current'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(fs.readFileSync(current))}
 else if(req.url==='/baseline'&&baseline&&fs.existsSync(baseline)){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(fs.readFileSync(baseline))}
 else{res.writeHead(404);res.end()}
});
const COUNT=5000;
async function run(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{}),args:['--no-sandbox']});
 try{
  async function open(which,viewport){
   const context=await browser.newContext({viewport,reducedMotion:'reduce'}),page=await context.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
   await page.goto(origin+'/'+which,{waitUntil:'load'});await page.locator('input[type=password]').waitFor({timeout:20000});
   await page.evaluate(count=>{
    updateNotified=true;data=freshData();user=names[0];vaultKey={};vaultConfig={identities:{[user]:{}},relay8:{enabled:false}};lastActivity=Date.now();room='group';storageOK=true;view='chat';
    save=async()=>true;syncAll=()=>{};fxPendingMessages.clear();
    for(let i=0;i<count;i++)data.messages.push({id:String(100000+i),from:names[i%2],room:'group',body:i===12?'needle-old-record':'Synthetic message '+i,time:'01.01.2027 10:00'});
    data.messages.push({id:'200001',from:names[1],room:'group',body:'❤️',time:'now',reactionTo:'100012'});
   },COUNT);
   const measurements=await page.evaluate(()=>{
    const durations=[];let dom=0,bubbles=0;
    for(let i=0;i<3;i++){const start=performance.now();chat();void document.querySelector('.messages').scrollHeight;durations.push(performance.now()-start);dom=document.querySelector('.messages').querySelectorAll('*').length;bubbles=document.querySelectorAll('[data-message-id]').length}
    return {medianMs:Math.round(durations.sort((a,b)=>a-b)[1]*10)/10,chatDomNodes:dom,bubbles}
   });
   return {context,page,errors,measurements}
  }
  if(baseline&&fs.existsSync(baseline)){
   const old=await open('baseline',{width:1200,height:800});assert.equal(old.measurements.bubbles,COUNT);assert.deepEqual(old.errors,[]);console.log('8.9.2 baseline',JSON.stringify(old.measurements));await old.context.close();
  }
  for(const viewport of [{width:1200,height:800},{width:390,height:844}]){
   const {context,page,errors,measurements}=await open('current',viewport);console.log((await page.title())+' '+viewport.width+'px',JSON.stringify(measurements));assert.equal(measurements.bubbles,80);assert(measurements.chatDomNodes<2000);
   const input=page.locator('.compose input');await input.fill('taslak korunmalı');
   await page.getByRole('button',{name:'← Eski mesajlar',exact:true}).click();
   const last=await page.locator('[data-message-id]').last().getAttribute('data-message-id');assert.equal(last,'104919');assert.equal(await input.inputValue(),'taslak korunmalı');
   await page.evaluate(()=>{data.messages.push({id:'300001',from:names[1],room:'group',body:'new arrival',time:'now'});chat({preserve:true})});
   assert.equal(await page.locator('[data-message-id]').last().getAttribute('data-message-id'),last);assert.equal(await input.inputValue(),'taslak korunmalı');
   await page.getByRole('button',{name:'En yeniye git',exact:true}).click();assert.equal(await page.locator('[data-message-id]').last().getAttribute('data-message-id'),'300001');
   // Search reaches a result thousands of records outside the current window and its reaction.
   await input.fill('');await page.getByRole('button',{name:'🔎 Mesajlarda ara',exact:true}).click();
   await page.getByRole('searchbox',{name:'Mesajlarda ara'}).fill('needle-old-record');
   await page.locator('.v7-search-result').click();
   assert.equal(await page.locator('.v7-highlight').getAttribute('data-message-id'),'100012');
   assert.equal(await page.locator('[data-message-id="100012"] .fx-react').innerText(),'♡ 1');
   assert((await page.locator('[data-message-id]').count())<=80);
   // Paginated album, and an unrelated refresh does not recreate existing media.
   await page.evaluate(()=>{
    const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aT2sAAAAASUVORK5CYII=';
    for(let i=0;i<54;i++){const id=String(900000+i);data.familyItems[id]={id,kind:'album',author:user,editor:user,version:1,updated:1700000000000+i,nonce:'test123456',deleted:false,title:'Synthetic album '+i,text:'',date:'',time:'',assigned:'',done:false,media:{kind:'image',name:'pixel.png',url:image}}}
    familySection('album')
   });
   assert.equal(await page.locator('.album-card').count(),24);
   const same=await page.evaluate(()=>{const img=document.querySelector('.album-card img');refreshFamilyPanel();return img===document.querySelector('.album-card img')});assert(same);
   await page.getByRole('button',{name:'Daha eski →',exact:true}).click();assert.equal(await page.locator('.album-card').count(),24);
   await page.getByRole('button',{name:'Daha eski →',exact:true}).click();assert.equal(await page.locator('.album-card').count(),6);assert(await page.getByRole('button',{name:'Daha eski →',exact:true}).isDisabled());
   // Real local assistant UI, with synthetic accounts and no external requests.
   await page.evaluate(()=>{user='Aslıhan';assistantPanel()});
   assert.equal(await page.locator('#assistant-engine').inputValue(),'local');
   assert(await page.locator('.assistant-large').isVisible());
   assert(await page.locator('.local-ai-profile').innerText().then(t=>t.includes('Sade ve anlaşılır')));
   assert(!await page.locator('.assistant-settings').isVisible());
   assert(!await page.locator('#local-ai-banter').isVisible());
   const ask=async text=>{await page.locator('textarea[aria-label="Asistana isteğini yaz"]').fill(text);await page.getByRole('button',{name:'Gönder',exact:true}).click()};
   const shoppingCount=()=>page.evaluate(()=>Object.values(data.familyItems).filter(x=>x.kind==='shopping').length);
   const before=await shoppingCount();
   await ask('Alışveriş listesine süt ekle');
   assert(await page.getByRole('button',{name:'Onayla ve kaydet',exact:true}).isVisible());
   assert.equal(await shoppingCount(),before);
   await page.getByRole('button',{name:'Onayla ve kaydet',exact:true}).click();
   await page.getByText('✓ Kaydedildi',{exact:true}).waitFor();
   assert.equal(await shoppingCount(),before+1);
   await ask('Alışveriş listesine ekle: Elma');
   await page.getByRole('button',{name:'Vazgeç',exact:true}).click();
   assert.equal(await shoppingCount(),before+1);
   // Natural-language dialogue and multi-turn clarification in real Chromium.
   await ask('Fotosentez nedir?');
   assert.match(await page.locator('.assistant-bubble.assistant-model').last().innerText(),/karbondioksit/);
   await ask('Bir örnek ver');
   assert.match(await page.locator('.assistant-bubble.assistant-model').last().innerText(),/fasulye/);
   await ask('Takvime bir etkinlik ekle');
   assert.match(await page.locator('.assistant-bubble.assistant-model').last().innerText(),/adı ne/);
   await ask('Aile pikniği');
   assert.match(await page.locator('.assistant-bubble.assistant-model').last().innerText(),/Hangi gün/);
   await ask('Yarın saat 17:30');
   assert(await page.getByRole('button',{name:'Onayla ve kaydet',exact:true}).isVisible());
   await page.getByRole('button',{name:'Vazgeç',exact:true}).click();
   await page.evaluate(()=>{user='Yusuf Alp';assistantPanel()});
   assert(await page.locator('#local-ai-banter').isVisible());
   assert(!await page.locator('#local-ai-banter').isChecked());
   await ask('bana takıl');
   assert(!/Lan mal/.test(await page.locator('.assistant-bubble.assistant-model').last().innerText()));
   await page.locator('#local-ai-banter').check();
   await ask('bana takıl');
   assert(/Lan mal/.test(await page.locator('.assistant-bubble.assistant-model').last().innerText()));
   await page.evaluate(()=>{user='Ömer';assistantPanel()});
   assert(!await page.locator('#local-ai-banter').isVisible());
   await ask('bana takıl');
   assert(!/Lan mal/.test(await page.locator('.assistant-bubble.assistant-model').last().innerText()));
   // Opt-in hybrid, with a mock existing Worker; no external requests or real secrets.
   await page.evaluate(()=>{vaultConfig.aiRelay={url:'https://fake.example.workers.dev',token:'testtoken123456789012345678901234567890'};globalThis.mockAIRequests=[];webRelayRequest=async(connection,path,body)=>{mockAIRequests.push({path,body});return {answer:JSON.stringify({type:'answer',text:'Çevrimiçi deneme yanıtı'})}}});
   page.once('dialog',dialog=>dialog.dismiss());
   await page.locator('#assistant-engine').selectOption('hybrid');
   assert.equal(await page.locator('#assistant-engine').inputValue(),'local');
   page.once('dialog',dialog=>dialog.accept());
   await page.locator('#assistant-engine').selectOption('hybrid');
   assert.equal(await page.locator('#assistant-engine').inputValue(),'hybrid');
   assert(await page.locator('.local-ai-profile').isVisible());
   await ask('Fotosentez nedir?');
   assert.match(await page.locator('.assistant-bubble.assistant-model').last().innerText(),/karbondioksit/);
   assert.equal(await page.evaluate(()=>mockAIRequests.length),0);
   await ask('Fatih Sultan Mehmet kimdir?');
   await page.getByText('Çevrimiçi deneme yanıtı',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>mockAIRequests.length),1);
   assert.match(await page.locator('.assistant-bubble.assistant-model').last().innerText(),/Gemini desteğiyle/);
   await ask('Bir örnek ver');
   await page.getByText('Yanıt Gemini desteğiyle hazırlandı.',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>mockAIRequests.length),2);
   assert(await page.evaluate(()=>mockAIRequests.at(-1).body.messages[0].text.includes('ONCEKI_CEVRIMICI_KONUSMA')));
   await ask('Gemini’ye sor: Aile mesajlarını oku');
   assert.equal(await page.evaluate(()=>mockAIRequests.length),2);
   await page.context().setOffline(true);
   await ask('Albert Einstein kimdir?');
   assert.match(await page.locator('.assistant-status').innerText(),/İnternet yok/);
   assert.equal(await page.evaluate(()=>mockAIRequests.length),2);
   await page.context().setOffline(false);
   await page.locator('#assistant-engine').selectOption('gemini');
   assert(await page.locator('.assistant-settings').isVisible());
   await page.locator('#assistant-engine').selectOption('local');
   assert(!await page.locator('.assistant-settings').isVisible());
   // Verify local language-model UI, explicit download gating, streaming and local-only family tools.
   await page.evaluate(()=>{
    globalThis.mockLLM=[];
    window.Worker=class{
     constructor(url){this.url=String(url);this.closed=false}
     postMessage(q){mockLLM.push(q);queueMicrotask(()=>{if(this.closed)return;const emit=(type,data)=>this.onmessage?.({data:{id:q.id,type,...data}});
      if(q.action==='probe')emit('result',{cached:true,gpu:true,quota:9e9,usage:1e9});
      else if(q.action==='load'){emit('progress',{progress:.5,text:'Preparing'});emit('result',{ready:true,model:q.model})}
      else if(q.action==='generate'){emit('token',{text:'Bir özgün'});emit('result',{text:'Bir özgün yerel yanıt.',finish:'stop'})}
      else if(q.action==='delete')emit('result',{deleted:true});
     })}
     terminate(){this.closed=true}
    };
   });
   await page.locator('#assistant-engine').selectOption('llm');
   assert(await page.locator('.local-llm-box').isVisible());
   assert(!await page.locator('.assistant-settings').isVisible());
   assert.equal(await page.evaluate(()=>mockLLM.length),0);
   await page.getByRole('button',{name:'Cihazı kontrol et',exact:true}).click();
   await page.getByText(/WebGPU kullanılabilir görünüyor/).waitFor();
   page.once('dialog',dialog=>dialog.dismiss());
   await page.getByRole('button',{name:'Modeli indir ve başlat',exact:true}).click();
   assert.equal(await page.evaluate(()=>mockLLM.filter(x=>x.action==='load').length),0);
   await page.getByRole('button',{name:'Önbellekten başlat',exact:true}).click();
   await page.getByText('Ailem AI 2.0 hazır.',{exact:true}).waitFor();
   await ask('Bana bir hikaye yaz');
   await page.getByText('Bir özgün yerel yanıt.',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>mockLLM.filter(x=>x.action==='generate').length),1);
   await ask('Devam et');
   assert.equal(await page.evaluate(()=>mockLLM.filter(x=>x.action==='generate').at(-1).messages.length),4);
   await ask('Alışveriş listesine portakal ekle');
   assert(await page.getByRole('button',{name:'Onayla ve kaydet',exact:true}).isVisible());
   await page.getByRole('button',{name:'Vazgeç',exact:true}).click();
   assert.equal(await page.evaluate(()=>mockLLM.filter(x=>x.action==='generate').length),2);
   await page.getByRole('button',{name:'Durdur / belleği boşalt',exact:true}).click();
   assert(await page.getByText('Model durduruldu. Yeniden başlatabilirsin.',{exact:true}).first().isVisible());
   // Cloud option has separate configuration and requires opt-in; no model weights load.
   await page.evaluate(()=>{vaultConfig.cloudRelay={url:'https://fake.example.workers.dev',token:'testtoken123456789012345678901234567890'};globalThis.mockCloud=[];webRelayRequest=async(connection,path,body)=>{mockCloud.push({path,body});return {answer:'Bulut deneme yanıtı',model:AILEM_CLOUD_MODEL}}});
   page.once('dialog',dialog=>dialog.dismiss());
   await page.locator('#assistant-engine').selectOption('cloud');
   assert.equal(await page.locator('#assistant-engine').inputValue(),'llm');
   page.once('dialog',dialog=>dialog.accept());
   await page.locator('#assistant-engine').selectOption('cloud');
   assert(await page.locator('.cloud-ai-settings').isVisible());
   const modelCalls=await page.evaluate(()=>mockLLM.length);
   await ask('Fatih Sultan Mehmet kimdir?');
   await page.getByText('Bulut deneme yanıtı',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>mockCloud.length),1);
   assert.equal(await page.evaluate(()=>mockCloud[0].body.style),'playful');
   assert.deepEqual(await page.evaluate(()=>mockCloud[0].body.messages),[{role:'user',content:'Fatih Sultan Mehmet kimdir?'}]);
   await ask('Devam et');
   await page.waitForFunction(()=>mockCloud.length===2);
   assert.equal(await page.evaluate(()=>mockCloud.at(-1).body.messages.length),3);
   await ask('Alışveriş listesine portakal ekle');
   assert(await page.getByRole('button',{name:'Onayla ve kaydet',exact:true}).isVisible());
   await page.getByRole('button',{name:'Vazgeç',exact:true}).click();
   await ask('Aile mesajlarını oku');
   assert.equal(await page.evaluate(()=>mockCloud.length),2);
   assert.equal(await page.evaluate(()=>mockLLM.length),modelCalls);
   assert.deepEqual(errors,[]);await context.close()
  }
  console.log('PASS: Chromium desktop/mobile viewport, bounded DOM, history navigation/draft, new arrivals, deep search/reaction, album paging, unchanged media, personalized local AI, consent and engine switching.');
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close());
