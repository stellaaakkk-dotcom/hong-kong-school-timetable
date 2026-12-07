import {canonical} from '../../joint-cutover-stage/canonical.js';
import {browserScopedRead,valid} from '../browser-runtime/scope.js';
import {browserFieldWriter} from '../browser-runtime/field.js';
import {editorController} from '../editor-wiring/controller.js';
import {overlayFields} from '../receive-editor/apply.js';
import {makeRows,streams} from './rows.js';
const schema=1,queue='__tdibScopedDraftsV1';
export const pairName='hk-school-scoped-owner-pair-v1';
const equal=(x,y)=>canonical(x)===canonical(y);
const copy=structuredClone;
const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(x)))),x=>x.toString(16).padStart(2,'0')).join('');
const identity=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
function verifiedSnapshot(s,b){
 return s?.generation===b.generation&&Object.keys(s.versions??{}).sort().join()==='imported,journal,lessons,manual'&&
  streams.every(d=>Number.isSafeInteger(s.versions[d])&&s.versions[d]>=0&&Array.isArray(s.rows?.[d])&&s.rows[d].length<=1499&&
   new Set(s.rows[d].map(x=>x.id)).size===s.rows[d].length&&s.rows[d].every(x=>valid(d,x)&&Number.isSafeInteger(x.revision)&&x.revision>=1&&x.revision<=s.versions[d]));
}
function checkPair(pair,b){
 if(pair?.plan?.term!==b.localTerm||pair.plan.schemaVersion!==17||!Array.isArray(pair.manual?.rows)||
  !Array.isArray(pair.manual?.drafts)||!Array.isArray(pair.plan[queue]??[]))throw Error('wrong local timetable');
}
export function attachOwnerTransport({binding,lease,io,store,locks,original}){
 const scope=Object.freeze({...binding,phase:'active'});
 if(!['account','term','generation'].every(k=>identity(scope[k]))||typeof scope.localTerm!=='string'||
  !scope.localTerm.trim()||scope.term!==lease.selected?.term||scope.account!==lease.selected.account||
  scope.generation!==lease.selected.generation||lease.state!=='active'||!locks?.request)
  throw Error('unverified owner attachment');
 const session=lease.session,active=lease.stillActive;
 const freshSession=()=>{const s=session();return s?.verified&&s.account===scope.account&&s.term===scope.term;};
 if(!freshSession())throw Error('owner session changed');
 const key=pairName+':'+[scope.account,scope.term,scope.generation].join(':');
 const lock=kind=>fn=>locks.request(key+':'+kind,fn);
 const pairLock=lock('pair'),syncLock=lock('sync'),outboxLock=lock('outbox');
 const selected={account:scope.account,term:scope.term,sessionEpoch:session().sessionEpoch};
 const view=browserScopedRead(io,{selected,session});
 const writer=browserFieldWriter(io,scope,freshSession);
 const matches=()=>{if(!freshSession())throw Error('owner session changed');};
 const originalSeal=()=>digest(original());
 function load(){
  const raw=store.getItem(key);
  if(!raw)return null;
  const r=JSON.parse(raw);
  if(r.schema!==schema||!equal(r.scope,scope)||!verifiedSnapshot(r.snapshot,scope)||typeof r.base!=='string'||
    !/^[a-f0-9]{64}$/.test(r.base)||!Number.isSafeInteger(r.revision)||r.revision<1)throw Error('local pair not verified');
  checkPair(r,scope);
  return r;
 }
 function save(data){
  checkPair(data,scope);
  if(!verifiedSnapshot(data.snapshot,scope)||!Number.isSafeInteger(data.revision))throw Error('local pair refused');
  store.setItem(key,JSON.stringify(data)); // one quota-atomic write; cannot leave plan and activity out of step
 }
 const opList=p=>[...(p.plan[queue]??[]),...p.manual.drafts];
 const safe=async r=>r&&freshSession()&&r.base===await originalSeal()&&await active()&&freshSession()&&r.base===await originalSeal();
 const sameRead=(a,b)=>a.generation===b.generation&&equal(a.versions,b.versions)&&streams.every(d=>
  equal(a.rows[d].slice().sort((x,y)=>x.id.localeCompare(y.id)),b.rows[d].slice().sort((x,y)=>x.id.localeCompare(y.id))));
 // Local bootstrap only, with complete equality to the versioned server rows.
 // A different device basis must go to review, not be seeded silently.
 async function adopt(){
  return syncLock(()=>pairLock(async()=>{
   if(!await active())return 'held';
   const old=load();if(old)return await safe(old)?'ready':'held';
   const basis=original(),base=await digest(basis);
   const p={plan:copy(basis.plan),manual:{rows:copy(basis.manual),drafts:[]}};
   if(basis.pending!==0||opList(p).length)return 'review';
   checkPair(p,scope);
   const expected=await makeRows({plan:p.plan,manual:p.manual.rows,term:scope.localTerm,pending:basis.pending});
   const server=await view.read();
   for(const d of streams){
    const visible=server.rows[d].filter(x=>x.value!==null).map(({id,value})=>({id,value}));
    if(!equal(visible,expected[d].map(({id,value})=>({id,value}))))return 'review';
   }
   const confirm=await view.read();
   if(!sameRead(server,confirm)||!await active()||base!==await originalSeal())return 'held';
   save({schema,scope,base,revision:1,snapshot:server,...p});return 'ready';
  }));
 }
 // Candidate-only two-step adoption for a device behind on reviewed diary dates.
 // It creates an isolated local pair; it never replaces the legacy storage or writes to the cloud.
 let adoption;
 async function diaryCandidate(reviewedDates){
  if(await active()!==true||load()||!freshSession())return null;
  const basis=original(),base=await digest(basis);
  const local={plan:copy(basis.plan),manual:{rows:copy(basis.manual),drafts:[]}};
  if(basis.pending!==0||opList(local).length)return null;
  checkPair(local,scope);
  const expected=await makeRows({...basis,term:scope.localTerm});
  const server=await view.read();
  const projection=d=>server.rows[d].filter(x=>x.value!==null).map(({id,value})=>({id,value}));
  const projected=d=>expected[d].map(({id,value})=>({id,value}));
  if(streams.some(d=>d!=='journal'&&!equal(projection(d),projected(d))))return null;
  const mine=new Map(expected.journal.map(x=>[x.id,x.value]));
  const theirs=new Map(projection('journal').map(x=>[x.id,x.value]));
  // A date receipt isn't approval to delete local progress or homework fields.
  if([...mine.keys()].some(k=>!theirs.has(k)))return null;
  const changed=[...theirs].filter(([k,v])=>mine.get(k)!==v);
  const dates=[...new Set(changed.map(([k])=>k.slice(0,10)))].sort();
  if(!dates.length||!equal(dates,reviewedDates))return null;
  for(const [k,v] of changed)local.plan.lessonNotes[k]=v;
  const readback=await makeRows({plan:local.plan,manual:local.manual.rows,term:scope.localTerm,pending:0});
  if(streams.some(d=>!equal(readback[d].map(({id,value})=>({id,value})),projection(d))))return null;
  const latest=await view.read();
  if(!sameRead(server,latest)||!await active()||!freshSession()||load()||base!==await originalSeal())return null;
  return {base,server,local};
 }
 async function previewDiaryAdoption(dates){
  return syncLock(()=>pairLock(async()=>{
   adoption=undefined;
   if(!Array.isArray(dates)||!dates.length||!dates.every(d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)))return {state:'held'};
   const reviewed=[...dates].sort();
   const candidate=await diaryCandidate(reviewed);
   if(!candidate)return {state:'held'};
   const ticket=Object.freeze({state:'preview',dates:Object.freeze(reviewed)});
   adoption={ticket,...candidate};
   return ticket;
  }));
 }
 async function confirmDiaryAdoption(ticket){
  return syncLock(()=>pairLock(async()=>{
   if(!adoption||adoption.ticket!==ticket)return 'held';
   const old=adoption;adoption=undefined;
   const candidate=await diaryCandidate(ticket.dates);
   if(!candidate||old.base!==candidate.base||!sameRead(old.server,candidate.server))return 'held';
   save({schema,scope,base:candidate.base,revision:1,snapshot:candidate.server,...candidate.local});
   return 'ready';
  }));
 }
 // Exact editor port: the same lock covers local paired state and acknowledgements.
 // No legacy key, backup, or candidate of another account can be accessed via it.
 async function open(){
  return pairLock(async()=>{
   const p=load();
   if(!await safe(p))return null;
   const openedOriginal=canonical(original());
   const check=()=>{matches();if(openedOriginal!==canonical(original()))throw Error('legacy source changed');};
   const read=name=>{check();if(!['plan','manual'].includes(name))throw Error('unknown editor lane');return JSON.stringify(load()[name]);};
   const write=(name,raw)=>{check();if(!['plan','manual'].includes(name))throw Error('unknown editor lane');
    const r=load();save({...r,[name]:JSON.parse(raw),revision:r.revision+1});};
   return Object.freeze({state:'candidate',read,write});
  });
 }
 const local={binding:scope,view,writer,store,stillActive:()=>safe(load()),lock:outboxLock,
  collectDrafts:()=>{matches();return opList(load());},verifiedBaseline:()=>load()?.snapshot,
  ackWithReceipt:async(draft,row,versions)=>pairLock(async()=>{
   const rec=load();if(!await safe(rec))return false;
   const lane=draft.domain==='manual'?rec.manual.drafts:rec.plan[queue];
   const i=lane?.findIndex(x=>equal(x,draft));if(i==null||i<0)return false;
   lane.splice(i,1);
   // Only advance the row this device actually saved, not unrelated remote rows.
   const rows=rec.snapshot.rows[draft.domain];
   rec.snapshot.rows[draft.domain]=[...rows.filter(x=>x.id!==row.id),copy(row)];
   rec.snapshot.versions[draft.domain]=Math.max(rec.snapshot.versions[draft.domain],versions[draft.domain]);
   rec.revision++;
   save(rec);return true;
  })};
 async function synchronize(){
  return syncLock(async()=>{
   const rec=load();if(!await safe(rec))return {state:'held',saved:0};
   const editor=editorController(local);
   if(await editor.prepare()!=='ready')return {state:'review',saved:0};
   const result=await editor.flush();
   if(result.state!=='current')return result;
   // Other devices can write during pagination; retry must start from a clean read.
   return pairLock(async()=>{
    const exact=store.getItem(key),base=load();
    if(!await safe(base))return {state:'held',saved:result.saved};
    const incoming=await view.read();
    const update=await overlayFields({binding:scope,baseline:base.snapshot,incoming,local:base});
    const after=await view.read();
    if(!sameRead(incoming,after)||exact!==store.getItem(key)||!await safe(base))return {state:'held',saved:result.saved};
    const held=Object.values(update.summary).reduce((n,r)=>n+r.held,0);
    save({...base,revision:base.revision+1,plan:update.plan,manual:update.manual,snapshot:held?base.snapshot:incoming});
    return {state:held?'review':'current',saved:result.saved,received:update.summary};
   });
  });
 }
 async function archiveCapture(){
  return syncLock(()=>pairLock(async()=>{
   const p=load();if(!await safe(p)||opList(p).length)return null;
   const server=await view.read();if(!sameRead(p.snapshot,server)||!await safe(p))return null;
   const raw=copy(p.plan);delete raw[queue];
   return {raw:JSON.stringify(raw),versions:copy(server.versions),pending:false};
  }));
 }
 return Object.freeze({adopt,previewDiaryAdoption,confirmDiaryAdoption,synchronize,open,archiveCapture,canPublish:()=>safe(load()),view,inspect:()=>{matches();return load();},editorLock:pairLock});
}
