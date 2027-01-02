// Real built WebLLM worker, not the fake UI worker. No neural weights are downloaded.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=__dirname,manifest=JSON.parse(fs.readFileSync(path.join(root,'build-manifest.json'),'utf8'));
for(const [name,meta] of Object.entries(manifest.files)){
 const f=path.join(root,name==='worker.js'?name:'models/'+name),bytes=fs.readFileSync(f);
 assert.equal(bytes.length,meta.bytes);assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),meta.sha256);
}
const server=http.createServer((req,res)=>{
 if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':"default-src 'none'; worker-src 'self'; script-src 'none'; connect-src 'self'"});res.end('<!doctype html><title>Ailem worker smoke</title>')}
 else if(req.url==='/ailem-llm/worker.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(fs.readFileSync(path.join(root,'worker.js')))}
 else {res.writeHead(404);res.end()}
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{}),args:['--no-sandbox']});
 try{const context=await browser.newContext(),external=[];
  await context.route('**/*',route=>{if(route.request().url().startsWith(origin+'/'))return route.continue();external.push(route.request().url());return route.abort()});
  const page=await context.newPage();await page.goto(origin+'/');
  const result=await page.evaluate(async()=>{
   const worker=new Worker('/ailem-llm/worker.js'),messages=[];
   worker.onmessage=e=>messages.push(e.data);
   let error=null;worker.onerror=e=>{error=e.message||'Worker startup error'};
   const poll=async test=>{for(let i=0;i<300;i++){if(error)throw Error(error);const r=messages.find(test);if(r)return r;await new Promise(r=>setTimeout(r,100))}throw Error('Worker response timed out')};
   try{
    const hello=await poll(x=>x.type==='hello');
    worker.postMessage({id:1,action:'probe',model:'light'});
    const probe=await poll(x=>x.id===1&&(x.type==='result'||x.type==='error'));
    worker.postMessage({id:2,action:'generate',model:'light',messages:[{role:'system',content:'Speak Turkish'},{role:'user',content:'Test'}]});
    const unloaded=await poll(x=>x.id===2&&x.type==='error');
    worker.postMessage({id:3,action:'load',model:'light',download:false});
    const cold=await poll(x=>x.id===3&&(x.type==='error'||x.type==='result'));
    return {hello,probe,unloaded,cold}
   }finally{worker.terminate()}
  });
  assert.equal(result.hello.runtime,'2.0');assert.equal(result.probe.type,'result');assert.equal(result.probe.cached,false);
  assert.equal(result.unloaded.type,'error');assert.equal(result.cold.type,'error');assert.deepEqual(external,[]);
  console.log('PASS: real production WebLLM bundle boots under worker CSP; cache/device probe, unloaded inference and cold cache-only load reject correctly without model download:',JSON.stringify({gpu:result.probe.gpu,cold:result.cold.message}));
  await context.close()
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close());
