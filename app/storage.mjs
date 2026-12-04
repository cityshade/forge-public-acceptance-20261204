import {DatabaseSync} from 'node:sqlite';
import {readFile,mkdir,chmod} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
const quote=s=>'"'+s.replace(/"/g,'""')+'"';
const table=s=>quote('records_'+s);
export async function openStorage(dataDir,schema){
 await mkdir(dataDir,{recursive:true,mode:0o700});
 const filename=join(dataDir,'records.sqlite'),sql=await readFile(new URL('./migrations/001-initial.sql',import.meta.url),'utf8');
 const digest=createHash('sha256').update(sql).digest('hex'),db=new DatabaseSync(filename);
 try{
 await chmod(filename,0o600);
 db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
 db.exec('BEGIN IMMEDIATE');
 try{
  db.exec('CREATE TABLE IF NOT EXISTS "_forge_migrations" (version INTEGER PRIMARY KEY, digest TEXT NOT NULL) STRICT');
  const migrations=db.prepare('SELECT version,digest FROM "_forge_migrations" ORDER BY version').all();
  if(!migrations.length){db.exec(sql);db.prepare('INSERT INTO "_forge_migrations" VALUES (1,?)').run(digest)}
  else if(migrations.length!==1||migrations[0].version!==1||migrations[0].digest!==digest)throw Error('Schema migration differs from installed version; use an explicit migration or a new data folder');
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e}
 }catch(e){db.close();throw e}
 const encode=(entity,values)=>entity.fields.map(f=>f.type==='boolean'&&values[f.key]!==null?Number(values[f.key]):values[f.key]);
 const decode=(entity,row)=>row?Object.fromEntries(Object.entries(row).map(([k,v])=>[k,entity.fields.find(f=>f.key===k)?.type==='boolean'&&v!==null?!!v:v])):null;
 const lookup=(entity,id)=>decode(entity,db.prepare('SELECT * FROM '+table(entity.key)+' WHERE id=?').get(id));
 const transact=fn=>{db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}};
 const audit=(entity,id,action,actor,before,after)=>{
  if(!schema.auditTrail)return;
  if(typeof actor!=='string'||! /^[a-z][a-z0-9_.-]{2,39}$/.test(actor))throw Error('Authenticated audit actor required');
  if(db.prepare('SELECT count(*) AS n FROM _forge_audit').get().n>=10000)throw Error('Audit capacity reached; preserve records and arrange an explicit upgrade');
  const field=entity.workflow?.field;
  db.prepare('INSERT INTO _forge_audit (occurred_at,actor,entity,record_id,action,previous_state,next_state) VALUES (?,?,?,?,?,?,?)').run(new Date().toISOString(),actor,entity.key,id,action,field&&before?before[field]:null,field&&after?after[field]:null);
 };
 return {
  auditHistory(after=0){
   if(!schema.auditTrail)throw Error('Audit trail unavailable');
   if(!Number.isSafeInteger(after)||after<0)throw Error('Invalid audit cursor');
   const rows=db.prepare('SELECT * FROM _forge_audit WHERE sequence>? ORDER BY sequence LIMIT 101').all(after);
   const events=rows.slice(0,100);return {events,next:events.at(-1)?.sequence??after,hasMore:rows.length>100};
  },
  list(entity,query=''){
   const text=entity.fields.filter(f=>f.type==='text');
   const where=query&&text.length?' WHERE '+text.map(f=>'instr(lower(coalesce('+quote(f.key)+",'')),lower(?))>0").join(' OR '):'';
   if(query&&!text.length)return [];
   return db.prepare('SELECT * FROM '+table(entity.key)+where+' ORDER BY rowid LIMIT 1000').all(...(where?text.map(()=>query):[])).map(r=>decode(entity,r));
  },
  importRows(entity,rows,actor){return transact(()=>{
   if(!schema.dataExchange||!Array.isArray(rows)||rows.length<1||rows.length>100)throw Error('Import requires 1–100 validated records');
   if(db.prepare('SELECT count(*) AS n FROM '+table(entity.key)).get().n+rows.length>1000)throw Error('Collection limit reached');
   const keys=entity.fields.map(f=>quote(f.key)),stmt=db.prepare('INSERT INTO '+table(entity.key)+' ("id",'+keys.join(',')+') VALUES ('+Array(keys.length+1).fill('?').join(',')+')');
   for(const values of rows){const id=randomUUID();stmt.run(id,...encode(entity,values));audit(entity,id,'create',actor,null,lookup(entity,id))}
   return {imported:rows.length};
  })},
  dashboard(){
   return schema.entities.flatMap(e=>(e.metrics||[]).map(m=>{
    const aggregate=m.operation==='count'?'count(*)':m.operation==='sum'?'sum('+quote(m.field)+')':'avg('+quote(m.field)+')';
    const row=db.prepare('SELECT '+aggregate+' AS value FROM '+table(e.key)).get();
    return {entity:e.key,label:m.label,operation:m.operation,field:m.field??null,value:Number.isFinite(row.value)?row.value:null};
   }));
  },
  create(entity,values,actor){return transact(()=>{
   if(db.prepare('SELECT count(*) AS n FROM '+table(entity.key)).get().n>=1000)throw Error('Collection limit reached');
   const id=randomUUID(),keys=entity.fields.map(f=>quote(f.key));
   db.prepare('INSERT INTO '+table(entity.key)+' ("id",'+keys.join(',')+') VALUES ('+Array(keys.length+1).fill('?').join(',')+')').run(id,...encode(entity,values));const row=lookup(entity,id);audit(entity,id,'create',actor,null,row);return row;
  })},
  update(entity,id,values,actor){return transact(()=>{const previous=lookup(entity,id);if(!previous)return null;const result=db.prepare('UPDATE '+table(entity.key)+' SET '+entity.fields.map(f=>quote(f.key)+'=?').join(',')+' WHERE id=?').run(...encode(entity,values),id);const row=result.changes?lookup(entity,id):null;if(row)audit(entity,id,'update',actor,previous,row);return row})},
  remove(entity,id,actor){return transact(()=>{const previous=lookup(entity,id);if(!previous)return false;const removed=!!db.prepare('DELETE FROM '+table(entity.key)+' WHERE id=?').run(id).changes;if(removed)audit(entity,id,'delete',actor,previous,null);return removed})},
  close(){db.close()}
 };
}
