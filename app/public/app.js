const byId=id=>document.getElementById(id);
const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);return n};
const schema=await fetch('/api/schema').then(r=>r.json());
byId('title').textContent=schema.name;byId('description').textContent=schema.description;
let current=null,editing=null,version=0,busy=false,formSequence=0;
const search=byId('search');search.addEventListener('input',()=>refresh().catch(e=>status(e.message)));
const status=text=>byId('status').textContent=text;
async function api(path,method='GET',body){const r=await fetch(path,{method,...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});const data=await r.json();if(!r.ok)throw Error(data.error||'Request failed');return data}
const url=()=>'/api/records/'+current.key;
function button(text,fn){const b=node('button',text);b.type='button';b.addEventListener('click',fn);return b}
async function form(row=null){editing=row?.id||null;const f=byId('form');f.replaceChildren();const entity=current,formVersion=++formSequence;
 for(const field of current.fields){const label=node('label',field.label),input=node(['boolean','reference'].includes(field.type)?'select':'input');input.name=field.key;
 if(field.type==='reference'){const blank=node('option','Not set');blank.value='';input.append(blank);const target=schema.entities.find(e=>e.key===field.reference);const records=await api('/api/records/'+target.key);if(formVersion!==formSequence||current!==entity)return;for(const r of records){const o=node('option',String(r[target.fields.find(f=>f.type==='text')?.key]??r.id));o.value=r.id;input.append(o)}}else if(field.type==='boolean'){for(const [v,t] of [['','Not set'],['true','Yes'],['false','No']]){const o=node('option',t);o.value=v;input.append(o)}}else{input.type=field.type==='number'?'number':'text';if(field.type==='number')input.step='any';else input.maxLength=field.maxLength??2000}
 input.required=field.required;input.value=row?.[field.key]??'';label.append(input);f.append(label)}
 const submit=node('button',editing?'Save changes':'Add record');submit.type='submit';submit.className='primary';f.append(submit);if(editing)f.append(button('Cancel',()=>form().catch(e=>status(e.message))));
}
async function refresh(){const token=++version,entity=current;const rows=await api(url()+'?q='+encodeURIComponent(search.value));if(token!==version||current!==entity)return;
 const h=node('tr');for(const f of entity.fields)h.append(node('th',f.label));h.append(node('th','Actions'));byId('head').replaceChildren(h);const body=byId('rows');body.replaceChildren();
 for(const row of rows){const tr=node('tr');for(const f of entity.fields)tr.append(node('td',row[f.key]??'—'));const td=node('td');td.append(button('Edit',()=>form(row).catch(e=>status(e.message))),button('Delete',async()=>{if(busy||!confirm('Delete this local record?'))return;busy=true;try{await api('/api/records/'+entity.key+'/'+row.id,'DELETE');if(current===entity){await form();await refresh();status('Record deleted')}}catch(e){status(e.message)}finally{busy=false}}));tr.append(td);body.append(tr)}}
async function select(entity){current=entity;editing=null;search.value='';byId('collection').textContent=entity.label;for(const b of byId('nav').children)b.className=b.dataset.key===entity.key?'active':'';status('');try{await form();await refresh()}catch(e){status(e.message)}}
for(const entity of schema.entities){const b=button(entity.label,()=>{if(!busy)select(entity)});b.dataset.key=entity.key;byId('nav').append(b)}
byId('form').addEventListener('submit',async e=>{e.preventDefault();if(busy)return;busy=true;const entity=current,id=editing,values={};for(const f of entity.fields){const v=e.target.elements.namedItem(f.key).value;values[f.key]=v===''?null:f.type==='number'?Number(v):f.type==='boolean'?v==='true':v}try{await api('/api/records/'+entity.key+(id?'/'+id:''),id?'PUT':'POST',values);if(current===entity){form();await refresh();status('Record saved')}}catch(err){status(err.message)}finally{busy=false}});
select(schema.entities[0]);
