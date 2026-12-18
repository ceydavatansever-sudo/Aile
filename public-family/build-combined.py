from pathlib import Path
import json
root=Path(__file__).resolve().parent.parent
old=(root/'server/worker-8-1.mjs').read_text()
public=(root/'public-family/worker.mjs').read_text()
assert old.count('export default {')==1 and public.count('export default {')==1
# Scope independent implementations to prevent accidental name collisions.
old=old.replace('export default {','return {',1)
public=public.replace('export default {','return {',1)
ddl=(root/'public-family/schema.sql').read_text()
ddl='\n'.join(line for line in ddl.splitlines() if not line.startswith('--') and not line.startswith('PRAGMA'))
statements=[s.strip() for s in ddl.split(';') if s.strip()]
statements.append("CREATE TABLE IF NOT EXISTS public_schema_version (version INTEGER PRIMARY KEY)")
statements.append("INSERT OR IGNORE INTO public_schema_version(version) VALUES(1)")
header='''// Ailem combined Worker: private 8.1 mounted at /, multi-family pilot at /public/.
// Bind DB to the EXISTING private database, PUBLIC_DB to a NEW separate database.
// Never publish public signups broadly until live testing, abuse controls and review.
const privateWorker=(()=>{
'''+old+'''
})();
const publicWorker=(()=>{
'''+public+'''
})();
const PUBLIC_DDL='''+json.dumps(statements,ensure_ascii=False,indent=2)+''';
let initialization=null,initializedBinding=null;
async function initPublic(db){
 if(!db)throw Error('public-database-unbound');
 if(initializedBinding===db&&initialization)return initialization;
 initializedBinding=db;
 initialization=(async()=>{
  // Check every new binding before running DDL. Private data must never be used
  // as a public database, even if the wrong database is accidentally selected.
  const privateTable=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='family'").first();
  if(privateTable)throw Error('public-database-is-private');
  const sentinel=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='public_schema_version'").first();
  if(sentinel){const ver=await db.prepare('SELECT version FROM public_schema_version WHERE version=1').first();if(ver)return}
  // Refuse unknown pre-existing tables rather than modifying unrelated data.
  const existing=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all();
  if(existing.results.length)throw Error('public-database-not-empty');
  await db.batch(PUBLIC_DDL.map(sql=>db.prepare(sql)));
 })();
 try{await initialization}catch(e){if(initializedBinding===db){initialization=null;initializedBinding=null}throw e}
}
function publicError(req,error){
 const origin=req.headers.get('origin')||'';
 const code=['public-database-unbound','public-database-is-private','public-database-not-empty'].includes(error.message)?error.message:'public-setup-failed';
 return new Response(JSON.stringify({service:'ailem-public-pilot',protocol:1,ready:false,error:code}),{status:503,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...(origin==='https://ceydavatansever-sudo.github.io'?{'access-control-allow-origin':origin,'vary':'Origin'}:{})}})
}
export default {
 async fetch(req,env){
  const url=new URL(req.url);
  if(!url.pathname.startsWith('/public/'))return privateWorker.fetch(req,env);
  const origin=req.headers.get('origin')||'';
  if(origin&&origin!=='https://ceydavatansever-sudo.github.io')return new Response('Origin denied',{status:403});
  url.pathname=url.pathname.slice('/public'.length);
  const forwarded=new Request(url.toString(),req);
  if(req.method==='OPTIONS')return publicWorker.fetch(forwarded,{DB:env.PUBLIC_DB});
  try{await initPublic(env.PUBLIC_DB)}catch(e){return publicError(req,e)}
  return publicWorker.fetch(forwarded,{DB:env.PUBLIC_DB})
 },
 async scheduled(event,env){
  await privateWorker.scheduled(event,env);
  if(env.PUBLIC_DB){try{await initPublic(env.PUBLIC_DB);await publicWorker.scheduled(event,{DB:env.PUBLIC_DB})}catch{}}
 }
};
'''
(root/'public-family/combined-worker.mjs').write_text(header)
