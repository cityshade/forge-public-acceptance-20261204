import http from 'node:http';
import {openStorage} from './storage.mjs';
import {readFile,writeFile,rename,mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
const schema=JSON.parse(await readFile(new URL('./blueprint.json',import.meta.url),'utf8'));
const assets=new Map(await Promise.all([['/','index.html','text/html; charset=utf-8'],['/app.js','app.js','text/javascript; charset=utf-8'],['/style.css','style.css','text/css; charset=utf-8']].map(async ([path,file,type])=>[path,{type,body:await readFile(new URL('./public/'+file,import.meta.url))}])));
const own=(o,k)=>Object.hasOwn(o,k);
function validate(entity,body){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!entity.fields.some(f=>f.key===k)))throw Error('Unknown field or invalid record');
 const output={};
 for(const f of entity.fields){
  const value=own(body,f.key)?body[f.key]:null;
  if(value===null||value===''){if(f.required)throw Error(f.label+' is required');output[f.key]=null;continue}
  if(f.type==='text'&&(typeof value!=='string'||value.length>2000)||f.type==='number'&&(typeof value!=='number'||!Number.isFinite(value))||f.type==='boolean'&&typeof value!=='boolean')throw Error('Invalid '+f.label);
  if(f.type==='reference'&&(typeof value!=='string'||! /^[0-9a-f-]{36}$/.test(value)))throw Error('Invalid reference');
  if(f.type==='text'&&value.length>(f.maxLength??2000))throw Error('Text too long');
  if(f.type==='number'&&(f.min!==undefined&&value<f.min||f.max!==undefined&&value>f.max))throw Error('Number outside permitted range');
  output[f.key]=value;
 }
 return output;
}
export async function createApp(dataDir){
 const store=await openStorage(dataDir,schema);
 const send=(res,status,body,type='application/json; charset=utf-8')=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",'Referrer-Policy':'no-referrer'});res.end(type.startsWith('application/json')?JSON.stringify(body):body)};
 const readBody=async req=>{if((req.headers['content-type']||'').split(';')[0]!=='application/json')throw Error('Expected application/json');let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>24000)throw Error('Request too large');chunks.push(chunk)}return JSON.parse(Buffer.concat(chunks).toString('utf8'))};
 const app=http.createServer(async(req,res)=>{
  try{
   const host=req.headers.host||'';
   if(!/^127\.0\.0\.1(?::[0-9]+)?$/.test(host))return send(res,403,{error:'Loopback host required'});
   if(req.headers.origin&&req.headers.origin!=='http://'+host)return send(res,403,{error:'Cross-origin request denied'});
   const url=new URL(req.url,'http://127.0.0.1'),path=url.pathname,method=req.method;
   if(method==='GET'&&assets.has(path)){const a=assets.get(path);return send(res,200,a.body,a.type)}
   if(method==='GET'&&path==='/api/schema')return send(res,200,schema);
   const match=/^\/api\/records\/([a-z][a-z0-9_]*)(?:\/([0-9a-f-]{36}))?$/.exec(path);
   if(!match)return send(res,404,{error:'Not found'});
   const entity=schema.entities.find(e=>e.key===match[1]),id=match[2];if(!entity)return send(res,404,{error:'Unknown collection'});
   if(method==='GET'&&!id){const q=url.searchParams.get('q')||'';if(q.length>200)throw Error('Search too long');return send(res,200,store.list(entity,q))}
   if(method==='POST'&&!id)return send(res,201,store.create(entity,validate(entity,await readBody(req))));
   if(method==='PUT'&&id){const item=store.update(entity,id,validate(entity,await readBody(req)));return send(res,item?200:404,item||{error:'Not found'})}
   if(method==='DELETE'&&id){const removed=store.remove(entity,id);return send(res,removed?200:404,removed?{deleted:true}:{error:'Not found'})}
   return send(res,405,{error:'Method not allowed'});
  }catch(e){if(!res.headersSent)send(res,400,{error:e instanceof SyntaxError?'Invalid JSON':String(e.message||'Request failed').slice(0,200)});else res.end()}
 });
 app.once('close',()=>{store.close();});return app;
}
