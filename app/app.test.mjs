import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createApp} from './server.mjs';
const schema=JSON.parse(await readFile(new URL('./blueprint.json',import.meta.url),'utf8'));
test('SQLite constraints, CRUD, search and persistence',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'forge-sql-test-'));let server,root;
 async function boot(){server=await createApp(dir);await new Promise(r=>server.listen(0,'127.0.0.1',r));root='http://127.0.0.1:'+server.address().port}
 async function close(){if(server?.listening)await new Promise(r=>server.close(r))}
 const request=async(path,method='GET',body)=>{const r=await fetch(root+path,{method,...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});return {status:r.status,data:await r.json()}};
 const saved=new Map();
 try{
 await boot();
 const todo=[...schema.entities];
 while(todo.length){
 const e=todo.find(e=>e.fields.filter(f=>f.required&&f.reference).every(f=>saved.has(f.reference)));assert.ok(e);todo.splice(todo.indexOf(e),1);
 const path='/api/records/'+e.key;
 const values=Object.fromEntries(e.fields.map(f=>[f.key,e.workflow?.field===f.key?e.workflow.initial:f.type==='reference'?(saved.get(f.reference)?.id??null):f.type==='number'?(f.min??Math.min(12,f.max??12)):f.type==='boolean'?false:'Example'.slice(0,f.maxLength??2000)]));
 assert.equal((await request(path,'POST',{...values,unexpected:1})).status,400);
 for(const f of e.fields){
 if(f.type==='reference')assert.equal((await request(path,'POST',{...values,[f.key]:'00000000-0000-4000-8000-000000000000'})).status,400);
 if(f.type==='number'&&f.min!==undefined&&Number.isFinite(f.min-1)&&f.min-1<f.min)assert.equal((await request(path,'POST',{...values,[f.key]:f.min-1})).status,400);
 if(f.maxLength!==undefined)assert.equal((await request(path,'POST',{...values,[f.key]:'x'.repeat(f.maxLength+1)})).status,400);
 }
 if(e.workflow)assert.equal((await request(path,'POST',{...values,[e.workflow.field]:e.workflow.states.find(s=>s!==e.workflow.initial)})).status,400);
 if(e.computed?.length)assert.equal((await request(path,'POST',{...values,[e.computed[0].key]:123})).status,400);
 const created=await request(path,'POST',values);assert.equal(created.status,201,JSON.stringify(created));saved.set(e.key,created.data);
 for(const f of e.computed||[]){
  const l=values[f.left],r=values[f.right],expected=l===null||r===null?null:f.operation==='add'?l+r:f.operation==='subtract'?l-r:l*r;
  assert.equal(created.data[f.key],expected);
 }
 assert.deepEqual((await request(path)).data,[created.data]);
 const searchable=e.fields.find(f=>f.type==='text');
 if(searchable){assert.equal((await request(path+'?q='+encodeURIComponent(values[searchable.key]))).data.length,1);assert.equal((await request(path+'?q=~not-present~')).data.length,0)}
 if(e.fields.some(f=>f.unique&&values[f.key]!==null))assert.equal((await request(path,'POST',values)).status,400);
 assert.equal((await request(path+'/'+created.data.id,'PUT',values)).status,200);
 }
 for(const e of schema.entities)for(const f of e.fields.filter(f=>f.reference)){const target=saved.get(f.reference);if(saved.get(e.key)[f.key]===target.id)assert.equal((await request('/api/records/'+f.reference+'/'+target.id,'DELETE')).status,400)}
 await close();await boot();
 for(const [key,value] of saved)assert.deepEqual((await request('/api/records/'+key)).data,[value]);
 if(schema.entities.some(e=>e.computed?.length||e.workflow||e.metrics?.length)){
  const metrics=await request('/api/dashboard');assert.equal(metrics.status,200);
  assert.deepEqual(metrics.data.map(m=>m.value),schema.entities.flatMap(e=>(e.metrics||[]).map(m=>m.operation==='count'?1:saved.get(e.key)[m.field])));
 }
 for(const e of schema.entities.filter(e=>e.workflow)){
  const w=e.workflow,row=saved.get(e.key),values=Object.fromEntries(e.fields.map(f=>[f.key,row[f.key]])),path='/api/records/'+e.key+'/'+row.id;
  const invalid=w.states.find(s=>s!==w.initial&&!w.transitions.some(t=>t.from===w.initial&&t.to===s));
  if(invalid)assert.equal((await request(path,'PUT',{...values,[w.field]:invalid})).status,400);
  const allowed=w.transitions.find(t=>t.from===w.initial);
  if(allowed){const changed=await request(path,'PUT',{...values,[w.field]:allowed.to});assert.equal(changed.status,200);assert.equal(changed.data[w.field],allowed.to)}
 }
 const db=new DatabaseSync(join(dir,'records.sqlite'));try{assert.equal(db.prepare('SELECT count(*) AS n FROM "_forge_migrations"').get().n,1)}finally{db.close()}
 await close();
 const tamper=new DatabaseSync(join(dir,'records.sqlite'));try{tamper.exec("UPDATE _forge_migrations SET digest='invalid'")}finally{tamper.close()}
 await assert.rejects(createApp(dir),/migration differs/);
 }finally{await close();await rm(dir,{recursive:true,force:true})}
});
