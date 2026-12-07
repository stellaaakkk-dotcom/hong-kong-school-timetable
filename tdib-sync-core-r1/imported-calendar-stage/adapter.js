import {same,valid} from '../two-way-isolated/merge.js';
const types=new Set(['special','religious','holiday','homeroom']);
const text=s=>s.normalize('NFC').replace(/\s+/gu,' ').trim();
const byValue=e=>{
 if(!e||typeof e.title!=='string'||!types.has(e.type))throw Error('invalid imported activity');
 const value={title:text(e.title),start:e.start,end:e.end||e.start,type:e.type};
 valid({placeholder:value});
 return value;
};
const legacy=e=>JSON.stringify([e.start,e.title]);
// Match the original app's same-date/title duplicate key; differing category or span becomes a conflict.
export async function identity(value,hash=crypto.subtle){
 const bytes=await hash.digest('SHA-256',new TextEncoder().encode(legacy(byValue(value))));
 return 'imp-'+Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('').slice(0,56);
}
function group(plan){
 if(!plan||plan.schemaVersion!==17||!Array.isArray(plan.customCalendarEvents)||plan.customCalendarEvents.length>1500)throw Error('unsupported timetable copy');
 return plan.customCalendarEvents;
}
export async function queueImport(plan,preview){
 if(!Array.isArray(preview)||preview.length>300)throw Error('invalid preview');
 const existing=group(plan).map(byValue), found=new Map(), review=new Set(), candidates=new Map();
 for(const x of existing){
  const k=legacy(x);if(found.has(k)&&!same(found.get(k),x))review.add(k);found.set(k,x);
 }
 for(const p of preview){
  if(p?.selected!==true)continue;
  const x=byValue(p),k=legacy(x);
  if(found.has(k)){if(!same(found.get(k),x))review.add(k);continue;}
  if(candidates.has(k)&&!same(candidates.get(k),x))review.add(k);
  else candidates.set(k,x);
 }
 const operations=[];
 for(const [k,value] of candidates)if(!review.has(k))operations.push({kind:'imported',id:await identity(value),op:crypto.randomUUID(),base:0,action:'create',value});
 return {operations,reviewCount:review.size};
}
// Apply a server receipt to this app copy, never write the backup, truncate arrays, or infer deletions from gaps.
export async function applyImportReceipt(current,op,server){
 const rows=group(current);
 if(op?.kind!=='imported'||op.action!=='create'||op.base!==0)throw Error('invalid imported receipt');
 const value=byValue(op.value);
 if(op.id!==await identity(value))throw Error('bad imported identity');
 const sameRemote=server?.state==='saved'&&server.revision===1&&same(server.value,value);
 const duplicate=server?.state==='stale'&&server.current?.revision===1&&same(server.current.value,value);
 if(!sameRemote&&!duplicate)return {status:'review',plan:current};
 const candidates=rows.filter(r=>legacy(byValue(r))===legacy(value));
 if(candidates.length>1||candidates.length===1&&!same(byValue(candidates[0]),value))return {status:'review',plan:current};
 if(candidates.length===1)return {status:'already-present',plan:current};
 if(rows.some(r=>r.id===op.id)||rows.length>=1500)return {status:'review',plan:current};
 return {status:'applied',plan:{...current,customCalendarEvents:[...rows,{id:op.id,...value}]}};
}
