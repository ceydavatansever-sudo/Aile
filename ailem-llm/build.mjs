import {build} from 'esbuild';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url));
const config=JSON.parse(readFileSync(path.join(root,'models.json'),'utf8'));
const files={};
for(const m of config.models){
 const data=readFileSync(path.join(root,'models',m.wasm));
 if(data.length<10000||data.length>30*1024*1024||data.subarray(0,4).toString('hex')!=='0061736d')throw Error('Invalid model WASM: '+m.wasm);
 files[m.wasm]={sha256:createHash('sha256').update(data).digest('hex'),bytes:data.length};
}
await build({entryPoints:[path.join(root,'worker-entry.js')],bundle:true,platform:'browser',format:'iife',target:'es2022',minify:true,legalComments:'external',outfile:path.join(root,'worker.js'),define:{'process.env.NODE_ENV':'"production"'}});
const worker=readFileSync(path.join(root,'worker.js'));
files['worker.js']={sha256:createHash('sha256').update(worker).digest('hex'),bytes:worker.length};
writeFileSync(path.join(root,'build-manifest.json'),JSON.stringify({runtime:config.runtime,binaryCommit:config.binaryCommit,files},null,2)+'\n');
console.log('Runtime bundle and pinned WASM verified:',JSON.stringify(files));
