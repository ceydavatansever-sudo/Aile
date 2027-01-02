import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MLCEngine,prebuiltAppConfig,hasModelInCache,deleteModelAllInfoInCache} from '@mlc-ai/web-llm';
const cfg=JSON.parse(readFileSync(new URL('./models.json',import.meta.url)));
assert.equal(typeof MLCEngine,'function');
assert.equal(typeof hasModelInCache,'function');
assert.equal(typeof deleteModelAllInfoInCache,'function');
for(const m of cfg.models){
 const found=prebuiltAppConfig.model_list.find(x=>x.model_id===m.id);
 assert(found,'Pinned runtime supports '+m.id);
 assert(found.model_lib.endsWith('/'+m.wasm),'WASM name agrees with runtime');
 assert(found.model.includes('/'+m.id),'Model agrees with runtime');
 assert(/^[a-f0-9]{40}$/.test(m.revision));
}
console.log('PASS: official pinned WebLLM exports and both exact model records');
