// Public synthetic READ-ONLY gateway for exact, verified, simple Forge factory output.
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
export async function startPublicDemo(root,port=10000,host='0.0.0.0'){
 const manifest=JSON.parse(await readFile(join(root,'release.json'),'utf8'));
 const digest=v=>createHash('sha256').update(v).digest('hex');
 if(manifest.mode!=='synthetic-read-only'||! /^[a-f0-9]{64}$/.test(manifest.scaffoldDigest)||!Array.isArray(manifest.files)||manifest.files.length>16)throw Error('Invalid release manifest');
 for(const f of manifest.files){if(!/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(f.path)||f.path.split('/').some(p=>p==='.'||p==='..')||digest(await readFile(join(root,'app',f.path)))!==f.sha256)throw Error('Generated file hash mismatch')}
 const schema=JSON.parse(await readFile(join(root,'app','blueprint.json'),'utf8'));
 if(schema.storage!=='sqlite'||schema.authentication||schema.entities.length>2||schema.entities.some(e=>e.fields.some(f=>!['text','number','boolean'].includes(f.type))||e.computed?.length||e.workflow))throw Error('Unsupported public demo profile');
 const dir=await mkdtemp(join(tmpdir(),'forge-public-demo-'));let backend,front;
 async function close(){for(const server of [front,backend])if(server?.listening){server.closeAllConnections();await new Promise(r=>server.close(r))}await rm(dir,{recursive:true,force:true})}
 try{
  const {createApp}=await import(pathToFileURL(join(root,'app','server.mjs')).href);
  backend=await createApp(dir);await new Promise((r,j)=>{backend.once('error',j);backend.listen(0,'127.0.0.1',r)});
  const origin='http://127.0.0.1:'+backend.address().port;
  for(const e of schema.entities){const values=Object.fromEntries(e.fields.map(f=>[f.key,f.type==='number'?12:f.type==='boolean'?false:'Demo sample'.slice(0,f.maxLength??2000)]));const r=await fetch(origin+'/api/records/'+e.key,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(values),signal:AbortSignal.timeout(4000)});if(r.status!==201)throw Error('Synthetic seed failed')}
  const allowed=new Set(['/','/app.js','/style.css','/api/schema',...schema.entities.map(e=>'/api/records/'+e.key)]);
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; connect-src 'self'",'Referrer-Policy':'no-referrer','X-Forge-Release':manifest.scaffoldDigest};
  const send=(res,status,body,type='application/json; charset=utf-8')=>{res.writeHead(status,{...headers,'Content-Type':type});res.end(body)};
  front=createServer(async(req,res)=>{
   try{
    if(req.method!=='GET')return send(res,405,JSON.stringify({error:'Public synthetic demo is read-only'}));
    const path=req.url;if(path==='/healthz'){const r=await fetch(origin+'/api/schema',{signal:AbortSignal.timeout(3000)});return send(res,r.ok?200:503,JSON.stringify({status:r.ok?'ok':'unavailable',mode:manifest.mode,scaffoldDigest:manifest.scaffoldDigest}))}
    if(!allowed.has(path))return send(res,404,'{"error":"Not found"}');
    const r=await fetch(origin+path,{signal:AbortSignal.timeout(4000),redirect:'error'});let body=Buffer.from(await r.arrayBuffer());if(body.length>2000000)throw Error('Response limit');
    if(path==='/')body=Buffer.from(body.toString().replace('</header>','<p>Public demonstration · fictional data · read-only · no persistent customer records.</p></header>'));
    if(path==='/style.css')body=Buffer.from(body.toString()+'\n#form, #rows td:last-child, #head th:last-child {display:none!important}');
    return send(res,r.status,body,r.headers.get('content-type')||'application/octet-stream');
   }catch{if(!res.headersSent)send(res,503,'{"error":"Demo unavailable"}');else res.end()}
  });
  front.requestTimeout=10000;front.headersTimeout=5000;front.maxConnections=50;
  await new Promise((r,j)=>{front.once('error',j);front.listen(port,host,r)});
  return {port:front.address().port,close};
 }catch(e){await close();throw e}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const port=Number(process.env.PORT||10000);if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid PORT');
 const app=await startPublicDemo(process.cwd(),port);console.log('Forge public synthetic read-only demo ready on port '+port);
 for(const sig of ['SIGTERM','SIGINT'])process.once(sig,()=>app.close().then(()=>process.exit(0)));
}
