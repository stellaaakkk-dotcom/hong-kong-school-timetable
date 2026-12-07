// In-memory synthetic prototype. No Firebase, app storage, or production endpoints.
// Compare plain JSON values independently of property insertion order.
export function same(a,b){
 if(a===b)return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
 const keys=Object.keys(a);
 return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
}
const clone=structuredClone;
const allowed=new Set(['title','start','end','type']);
const has=(x,key)=>Object.hasOwn(x,key);
const keyOk=x=>/^[a-zA-Z0-9_-]{1,80}$/.test(x);
export function valid(entries){
 if(!entries||Object.getPrototypeOf(entries)!==Object.prototype||Object.keys(entries).length>300)throw Error('invalid entries');
 for(const [id,p] of Object.entries(entries)){
  if(!keyOk(id)||['__proto__','constructor','prototype'].includes(id))throw Error('invalid id');
  if(p===null)continue; // a deliberate deletion, never inferred from a missing row
  if(!p||Object.getPrototypeOf(p)!==Object.prototype||Object.keys(p).length!==allowed.size||
    Object.keys(p).some(k=>!allowed.has(k)||typeof p[k]!=='string'||p[k].length>260))throw Error('invalid row');
  const date=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
  if(!p.title.trim()||!date(p.start)||!date(p.end)||p.start>p.end||!['special','religious','holiday','homeroom'].includes(p.type))throw Error('invalid fields');
 }
}
export function merge(base,local,cloud){
 [base,local,cloud].forEach(valid);
 const rows={}, conflicts=[];
 for(const id of new Set([...Object.keys(base),...Object.keys(local),...Object.keys(cloud)].sort())){
  const a=has(base,id)?base[id]:undefined,l=has(local,id)?local[id]:a,c=has(cloud,id)?cloud[id]:a;
  let v;
  if(same(l,c))v=l;
  else if(same(a,l))v=c;
  else if(same(a,c))v=l;
  else if(l&&c&&a){
   const merged={},fields=[];
   for(const k of allowed){
    if(same(l[k],c[k])||same(c[k],a[k]))merged[k]=l[k];
    else if(same(l[k],a[k]))merged[k]=c[k];
    else fields.push(k);
   }
   if(!fields.length){try{valid({[id]:merged});v=merged;}catch{fields.push('date-range');}}
   if(fields.length)conflicts.push({id,fields,base:a,local:l,cloud:c});
  }else conflicts.push({id,fields:['record'],base:a,local:l,cloud:c});
  if(v!==undefined)rows[id]=clone(v);
 }
 return {rows,conflicts:clone(conflicts)};
}
export function simulator(seed){
 valid(seed);
 let latest={rev:1,rows:clone(seed)},online=true;
 const open=()=>({base:clone(latest),draft:clone(latest.rows)});
 function preview(device){
  if(!online)return {state:'offline'};
  const r=merge(device.base.rows,device.draft,latest.rows);
  return {...r,state:r.conflicts.length?'conflict':'ready',rev:latest.rev};
 }
 function commit(device,expected){
  if(!online)return 'offline';
  if(latest.rev!==expected)return 'stale-preview';
  const next=preview(device);
  if(next.state!=='ready')return next.state;
  if(!same(next.rows,latest.rows))latest={rev:latest.rev+1,rows:clone(next.rows)};
  device.base=clone(latest);device.draft=clone(latest.rows);
  return 'synced';
 }
 return {open,preview,commit,read:()=>clone(latest),setOnline:x=>{online=x}};
}
