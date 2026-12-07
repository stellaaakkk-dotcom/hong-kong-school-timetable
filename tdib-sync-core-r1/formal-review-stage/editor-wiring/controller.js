import {identity} from '../../imported-calendar-stage/adapter.js';
import {canonical} from '../../joint-cutover-stage/canonical.js';
import {valid} from '../browser-runtime/scope.js';
const domains=['lessons','journal','imported','manual'];
const equal=(a,b)=>canonical(a)===canonical(b);
const node=(domain,id)=>domain+':'+id;
const rotation=['account','term','generation'];
const safeId=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(x);
const journalShape=(draft,r)=>draft.domain==='journal'&&draft.before===''&&!r&&draft.after!=='';
const absentCalendar=(d,r)=>!r&&d.before===null&&d.after!==null&&['manual','imported'].includes(d.domain);
export const queueKey='tdib-editor-outbox-candidate-v1';
// Used in a verified enrolled fork only. The UI supplies the existing scoped
// queues formed by its real timetable forms, never an entire plan.
export function editorController({binding,view,writer,store,collectDrafts,acknowledge,stillActive,lock,ackWithReceipt=null,verifiedBaseline=null}){
 const scope=Object.freeze({...binding});
 if(!rotation.every(k=>safeId(scope[k]))||scope.phase!=='active')throw Error('wrong scope');
 const key=queueKey+':'+rotation.map(k=>scope[k]).join(':');
 let baseline=null;
 function load(){
  const raw=store.getItem(key),list=JSON.parse(raw??'[]');
  if(!Array.isArray(list)||list.length>800||new Set(list.map(x=>node(x.domain,x.id))).size!==list.length||
    list.some(x=>!domains.includes(x.domain)||!safeId(x.id)||!valid(x.domain,{id:x.id,value:x.value,revision:x.base})||
     !Number.isSafeInteger(x.base)||x.base<0||typeof x.op!=='string'||!/^[-a-f0-9]{36}$/.test(x.op)||!x.draft||
     Object.keys(x).sort().join()!=='base,domain,draft,id,op,value'))
   throw Error('unverified local intent');
  return list;
 }
 const save=list=>list.length?store.setItem(key,JSON.stringify(list)):store.removeItem(key);
 const validateCloud=s=>s?.generation===scope.generation&&domains.every(d=>Array.isArray(s.rows?.[d]));
 async function readFresh(){
  if(!await stillActive())throw Error('session stopped');
  const r=await view.read();
  if(!validateCloud(r)||!await stillActive())throw Error('scope changed');
  return r;
 }
 const clone=structuredClone;
 const row=(s,d,id)=>s.rows[d].find(r=>r.id===id);
 // Enrol before editing. A reopened fork with unsent drafts cannot silently
 // invent a new baseline. A previously captured intent may still be retried.
 async function prepare(){
  return lock(async()=>{
   if(baseline)return 'ready';
   if(verifiedBaseline){
    const persisted=verifiedBaseline();
    if(!validateCloud(persisted)||!await stillActive())return 'review';
    baseline=clone(persisted);return 'ready';
   }
   const drafts=collectDrafts();
   if(drafts.length||load().length)return 'review';
   baseline=clone(await readFresh());
   return 'ready';
  });
 }
 async function make(item){
  if(!domains.includes(item?.domain)||!safeId(item.id)||Object.keys(item).sort().join()!=='after,before,domain,id'||
     equal(item.before,item.after))return null;
  let id=item.id;
  if(item.domain==='imported'){
   if(!item.before&&!item.after)return null;
   id=await identity(item.before??item.after);
   if(item.after&&await identity(item.after)!==id)return null;
  }
  if(!valid(item.domain,{id,value:item.after,revision:0}))return null;
  const r=row(baseline,item.domain,id);
  if(r?!equal(r.value,item.before):!(journalShape(item,r)||absentCalendar(item,r)))return null;
  return {domain:item.domain,id,base:r?.revision??0,value:clone(item.after),draft:clone(item),op:crypto.randomUUID()};
 }
 async function flush(){
  return lock(async()=>{
   if(!await stillActive())return {state:'held',saved:0};
   let entries=load(),saved=0;
   const pending=collectDrafts();
   for(const draft of pending){
    if(entries.some(p=>equal(p.draft,draft)))continue;
    if(!baseline)return {state:'review',saved};
    const i=await make(draft);
    if(!i||entries.some(p=>node(p.domain,p.id)===node(i.domain,i.id)))return {state:'review',saved};
    entries=[...entries,i];
   }
   if(!entries.length)return {state:'current',saved};
   save(entries); // operation IDs & original before-values are durable before any submission.
   for(const i of [...entries]){
    // If the editor changed while the confirmation was underway, keep the newer local draft.
    if(!await stillActive()||!collectDrafts().some(d=>equal(d,i.draft)))return {state:'review',saved};
    const status=await writer.commit(i.domain,i.id,i.value,i.base,i.op);
    if(!['saved','unchanged'].includes(status))return {state:'review',saved};
    const result=await readFresh();
    const effective=row(result,i.domain,i.id);
    if(!effective||!equal(effective.value,i.value)||!await (ackWithReceipt?ackWithReceipt(i.draft,effective,result.versions):acknowledge(i.draft)))return {state:'review',saved};
    entries=entries.filter(p=>p.op!==i.op);save(entries);
    if(baseline)baseline.rows[i.domain]=[...baseline.rows[i.domain].filter(r=>r.id!==i.id),clone(effective)];
    saved++;
   }
   return {state:'current',saved};
  });
 }
 return Object.freeze({prepare,flush,receive:readFresh});
}
