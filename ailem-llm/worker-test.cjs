const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const catalog=JSON.parse(fs.readFileSync(__dirname+'/models.json','utf8'));
const calls=[],events=[],handlers={};let cached=false,expectDownload=false,deleted=null;
class FakeCache{async put(){return undefined}async add(){throw Error('unchecked native add')}async addAll(){throw Error('unchecked native addAll')}}
const self={Cache:FakeCache,location:{href:'https://example.test/Aile/ailem-llm/worker.js'},postMessage:x=>events.push(x),addEventListener:(t,fn)=>handlers[t]=fn,fetch:async(input,opts)=>{calls.push([String(input),opts]);return {ok:true}}};
const navigator={gpu:{requestAdapter:async()=>({})},storage:{estimate:async()=>({quota:10e9,usage:1e9})}};
const prebuiltAppConfig={model_list:catalog.models.map(m=>({model_id:m.id,model_lib:'test/'+m.wasm,model:'https://huggingface.co/mlc-ai/'+m.id}))};
class MLCEngine{
 constructor(opts){this.opts=opts;this.chat={completions:{create:async({messages})=>{
  await assert.rejects(self.fetch('https://unrelated.example/prompt'),/kapalı/);
  assert.equal(messages.at(-1).role,'user');
  return (async function*(){yield {choices:[{delta:{content:'Yerel '}}]};yield {choices:[{delta:{content:'cevap'},finish_reason:'stop'}]}})()
 }}}}
 async reload(id){
  this.opts.initProgressCallback({progress:.5,text:'test'});
  if(expectDownload){const record=this.opts.appConfig.model_list.find(m=>m.model_id===id);await self.fetch(record.model+'mlc-chat-config.json');await self.fetch(record.model_lib);await assert.rejects(self.fetch('https://unrelated.example/'),/engellendi/);await assert.rejects(self.fetch(record.model+'prompt',{method:'POST',body:'chat'}),/engellendi/)}
  else {await assert.rejects(self.fetch('https://huggingface.co/model'),/kapalı/);await assert.rejects(new self.Cache().add('https://huggingface.co/model'),/kapalı/);await assert.rejects(new self.Cache().addAll(['https://huggingface.co/model']),/kapalı/)}
  cached=true
 }
 async unload(){}
 interruptGenerate(){}
}
const source=fs.readFileSync(__dirname+'/network-guard.js','utf8').replace(/^export /gm,'')+'\n'+fs.readFileSync(__dirname+'/worker-entry.js','utf8').replace(/^import .*;\n/gm,'');
vm.runInNewContext(source,{self,navigator,URL,Request,Map,Number,String,Error,Date,Array,catalog,MLCEngine,prebuiltAppConfig,hasModelInCache:async()=>cached,deleteModelAllInfoInCache:async id=>{deleted=id}});
const request=async q=>{await handlers.message({data:q});return events.filter(x=>x.id===q.id).at(-1)};
(async()=>{
 assert.equal((await request({id:1,action:'probe',model:'light'})).cached,false);
 assert.equal(calls.length,0);
 expectDownload=true;
 assert.equal((await request({id:2,action:'load',model:'light',download:true})).ready,true);
 assert.equal(calls.length,2);assert(calls[0][0].includes(catalog.models[0].revision));
 assert.equal(calls[0][1].credentials,'omit');
 expectDownload=false;
 assert.equal((await request({id:3,action:'load',model:'light',download:false})).ready,true);
 const answer=await request({id:4,action:'generate',model:'light',messages:[{role:'system',content:'Turkish'},{role:'user',content:'Merhaba'}]});
 assert.equal(answer.text,'Yerel cevap');assert.equal(calls.length,2);
 assert.equal((await request({id:5,action:'generate',model:'strong',messages:[]})).type,'error');
 assert.equal((await request({id:6,action:'generate',model:'light',messages:[{role:'user',content:'wrong'}]})).type,'error');
 assert.equal((await request({id:7,action:'delete',model:'light'})).deleted,true);
 assert.equal(deleted,catalog.models[0].id);assert.equal(calls.length,2);
 console.log('PASS: worker route, pinned model-only downloads, cache-only launch and generation deny network, stream and targeted model removal (mock runtime).');
})().catch(e=>{console.error(e);process.exitCode=1});
