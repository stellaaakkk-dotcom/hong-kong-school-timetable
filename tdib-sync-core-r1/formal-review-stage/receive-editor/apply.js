import {identity} from '../../imported-calendar-stage/adapter.js';
import {canonical} from '../../joint-cutover-stage/canonical.js';
import {valid} from '../browser-runtime/scope.js';
export const stagedKey='tdib-received-view-fixture-v1';
const planQueue='__tdibScopedDraftsV1', fields=['lessons','journal','manual','imported'];
const equal=(a,b)=>canonical(a)===canonical(b);
const encode=new TextEncoder();
const digest=async obj=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(canonical(obj)))),x=>x.toString(16).padStart(2,'0')).join('');
const copy=structuredClone;
const currentValue=(s,row)=>{
 if(s==='manual')return {title:row.title,date:row.date,category:row.category};
 return {title:row.title.normalize('NFC').replace(/\s+/gu,' ').trim(),type:row.type,start:row.start,end:row.end||row.start};
};
function validate(s,g){
 return s?.generation===g&&fields.every(k=>Number.isSafeInteger(s.versions?.[k])&&s.versions[k]>=0&&
  Array.isArray(s.rows?.[k])&&s.rows[k].length<=1500&&new Set(s.rows[k].map(x=>x.id)).size===s.rows[k].length&&
  s.rows[k].every(r=>valid(k,r)&&Number.isSafeInteger(r.revision)&&r.revision>=1&&r.revision<=s.versions[k]));
}
function direct(p,s,id){
 if(s==='journal')return {get:()=>p.lessonNotes[id]??'',set:v=>{p.lessonNotes[id]=v;}};
 const cell=/^day(\d)-slot(\d)$/.exec(id);
 if(cell){const a=p.daySubjects[+cell[1]-1],k=+cell[2]-1;return {get:()=>a[k],set:v=>{a[k]=v;}};}
 const k=+id[7]-1,a=p.ninthSubjects;return {get:()=>a[k],set:v=>{a[k]=v;}};
}
async function localIds(rows,s){
 const out=new Map();
 for(const x of rows){
  const k=s==='manual'?x.id:await identity(currentValue(s,x));
  if(out.has(k))throw Error('ambiguous local calendar identity');
  out.set(k,x);
 }
 return out;
}
async function draftIds(queue){
 const out=new Set();
 for(const x of queue){
  if(!fields.includes(x?.domain)||typeof x.id!=='string')throw Error('invalid local draft');
  const id=x.domain==='imported'?await identity(x.before??x.after):x.id;
  out.add(x.domain+':'+id);
 }
 return out;
}
export async function overlayFields({binding,baseline,incoming,local}){
 const {generation,account,term}=binding;
 if(binding.phase!=='active'||!account||!term||!validate(baseline,generation)||!validate(incoming,generation)||
  fields.some(d=>incoming.versions[d]<baseline.versions[d])||
  local?.plan?.schemaVersion!==17||local.plan.term!==(binding.localTerm??term)||!Array.isArray(local.plan.daySubjects)||local.plan.daySubjects.length!==6||
  !Array.isArray(local.plan.ninthSubjects)||local.plan.ninthSubjects.length<4||!local.plan.lessonNotes||
  !Array.isArray(local.plan.customCalendarEvents)||!Array.isArray(local.manual?.rows)||!Array.isArray(local.manual.drafts))
  throw Error('unverified local or server view');
 const plan=copy(local.plan),manual=copy(local.manual);
 const pending=await draftIds([...(plan[planQueue]??[]),...manual.drafts]);
 const allow=Object.fromEntries(fields.map(s=>[s,new Map(baseline.rows[s].map(r=>[r.id,r]))]));
 const out=Object.fromEntries(fields.map(s=>[s,{changed:0,held:0}]));
 for(const s of fields){
  const cal=['manual','imported'].includes(s);
  let rows=s==='manual'?manual.rows:plan.customCalendarEvents;
  const ix=cal?await localIds(rows,s):null;
  for(const n of incoming.rows[s]){
   const before=allow[s].get(n.id);
   if(before&&before.revision>=n.revision){
    if(before.revision===n.revision&&!equal(before.value,n.value))throw Error('same version diverged');
    continue;
   }
   if(pending.has(s+':'+n.id)){out[s].held++;continue;}
   const localRow=cal?ix.get(n.id):null;
   const cell=cal?null:direct(plan,s,n.id);
   const v=cal?(localRow?currentValue(s,localRow):null):cell.get();
   const expected=before?before.value:s==='journal'?'':null;
   if(!equal(v,expected)&&!equal(v,n.value)){out[s].held++;continue;}
   if(equal(v,n.value))continue;
   if(!cal){cell.set(n.value);out[s].changed++;continue;}
   if(n.value===null){
    // A remote work tombstone must not delete an unshared local note.
    if(localRow&&Object.entries(localRow).some(([k,val])=>!['id','title','category','date','start','end','type','createdAt','updatedAt'].includes(k)&&val!==''&&val!=null)){
     out[s].held++;continue;
    }
    rows=rows.filter(x=>x.id!==localRow.id);
   }else if(localRow){
    rows=rows.map(x=>x.id===localRow.id?{...x,...n.value}:x);
   }else rows=[...rows,{id:n.id,...n.value}];
   out[s].changed++;
  }
  if(s==='manual')manual.rows=rows;
  if(s==='imported')plan.customCalendarEvents=rows;
 }
 return {plan,manual,summary:out};
}
const sameScope=(a,b)=>['account','term','phase','generation','localTerm'].every(k=>a?.[k]===b?.[k]);
// One staged image commit, never mutate the original fork or original archive.
export function receiveCoordinator({binding,view,store,localImage,stillActive,lock}){
 const scope=Object.freeze({...binding});
 let baseline=null;
 return Object.freeze({
  async prime(){
   if(!await stillActive())return false;
   const first=await view.read();if(!validate(first,scope.generation)||!await stillActive())return false;
   baseline=copy(first);return true;
  },
  async stage(){
   if(!baseline||!await stillActive())return {state:'held'};
   const next=await view.read();
   return lock(async()=>{
    if(!await stillActive()||!validate(next,scope.generation))return {state:'held'};
    const local=localImage(),hash=await digest(local);
    const prepared=await overlayFields({binding:scope,baseline,incoming:next,local});
    const last=await view.read();
    if(!await stillActive()||!equal(next.versions,last.versions)||next.generation!==last.generation||hash!==await digest(localImage()))
     return {state:'held'};
    const result={scope,base:hash,versions:next.versions,plan:prepared.plan,manual:prepared.manual};
    store.setItem(stagedKey,JSON.stringify(result));
    return {state:'staged',...prepared.summary};
   });
  },
  async verifiedReopen(){
   return lock(async()=>{
    if(!await stillActive())return null;
    const raw=store.getItem(stagedKey);if(!raw)return null;
    const r=JSON.parse(raw);
    if(!sameScope(r.scope,scope)||r.base!==await digest(localImage()))return null;
    const head=await view.read();
    if(!await stillActive()||!equal(r.versions,head.versions)||head.generation!==scope.generation||raw!==store.getItem(stagedKey)||
      r.base!==await digest(localImage()))return null;
    if(!baseline)return null;
    const verified=await overlayFields({binding:scope,baseline,incoming:head,local:localImage()});
    if(!await stillActive()||!equal(verified.plan,r.plan)||!equal(verified.manual,r.manual)||r.base!==await digest(localImage()))return null;
    return {plan:copy(verified.plan),manual:copy(verified.manual)};
   });
  }
 });
}
