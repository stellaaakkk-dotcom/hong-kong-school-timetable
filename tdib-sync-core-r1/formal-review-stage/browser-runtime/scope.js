import {collect} from '../paged-receive/feed.js';
const allowed=['lessons','journal','manual','imported'];
const accepted=new WeakMap();
// Return only proven absence from a complete, verified result, including tombstone IDs.
export function calendarAbsence(snapshot,binding,scope,id) {
 const b=accepted.get(snapshot);
 return !!b&&binding?.phase==='active'&&['account','term','generation'].every(k=>binding[k]===b[k])&&
   ['manual','imported'].includes(scope)&&!b.ids[scope].has(id);
}

const keys=(value,expected)=>value&&typeof value==='object'&&Object.keys(value).sort().join()===expected;
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const chars=(s,max)=>typeof s==='string'&&s.length<=max;
const revision=x=>Number.isSafeInteger(x)&&x>=0;
export const valid=(scope,r)=>{
 const {id,value}=r;
 if(!keys(r,'id,revision,value'))return false;
 if(scope==='lessons')return /^(day[1-6]-slot[1-8]|weekday[1-4]-slot9)$/.test(id)&&chars(value,160);
 if(scope==='journal')return /^\d{4}-\d{2}-\d{2}-[0-8]-[ph]$/.test(id)&&date(id.slice(0,10))&&chars(value,2600);
 if(scope==='manual')return /^act_[a-zA-Z0-9_]{1,60}$/.test(id)&&(value===null||
   keys(value,'category,date,title')&&date(value.date)&&chars(value.title,260)&&chars(value.category,80));
 if(scope==='imported')return /^imp-[a-f0-9]{56}$/.test(id)&&(value===null||keys(value,'end,start,title,type')&&
  date(value.start)&&date(value.end)&&value.end>=value.start&&chars(value.title,260)&&['special','religious','holiday','homeroom'].includes(value.type));
 return false;
};
const trusted=s=>!s.metadata.fromCache&&!s.metadata.hasPendingWrites;
const key=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(s);
export function browserScopedRead(io,{selected,session,onRehearsalPage=null}){
 const frozen=structuredClone(selected);
 if(!key(frozen.account)||!key(frozen.term)||!key(frozen.sessionEpoch))throw Error('bad account/term');
 const current=()=>{
  const x=session();
  return x?.verified===true&&x.account===frozen.account&&x.term===frozen.term&&x.sessionEpoch===frozen.sessionEpoch;
 };
 const check=()=>{if(!current())throw Error('scope no longer active');};
 const root=['candidateUsers',frozen.account];
 const term=[...root,'terms',frozen.term];
 const read=async r=>{check();const s=await io.read(r);check();if(!trusted(s))throw Error('server-only required');return s.data();};
 const gate=()=>read(io.doc(...root,'gate','current'));
 const binding=g=>g?.phase==='active'&&g.term===frozen.term&&key(g.generation);
 const feed={
   async head(){
    const a=await gate();
    if(!binding(a))throw Error('not enrolled for this term');
    const h=await read(io.doc(...term,'syncMeta','head'));
    const b=await gate();
    if(!binding(b)||a.generation!==b.generation||h?.generation!==b.generation||h.term!==frozen.term||
      !keys(h.versions,'imported,journal,lessons,manual')||!allowed.every(d=>revision(h.versions[d])))throw Error('unverified head');
    return {source:'server',phase:'active',pending:false,generation:h.generation,versions:h.versions};
   },
   async page(q){
    check();
    if(q.limit!==75||!allowed.includes(q.scope)||q.after!==null&&!key(q.after))throw Error('invalid page');
    const s=await io.page([...term,q.scope],q.after,q.limit);
    check();
    if(!trusted(s))throw Error('server-only required');
    const rows=s.docs.map(d=>{const r=d.data();if(!keys(r,'revision,value')||r.revision>q.version)throw Error('unexpected version or fields');return {id:d.id,...r};});
    if(onRehearsalPage)await onRehearsalPage({scope:q.scope,size:rows.length});
    check();
    return {...q,source:'server',pending:false,done:rows.length<q.limit,rows};
   }
 };
 // Expose only an explicit read; opening or constructing never reads or writes anything.
 return {async read(){
  const snapshot=await collect(feed,valid,{stillActive:current});
  check();
  const ids=Object.fromEntries(['manual','imported'].map(s=>[s,new Set(snapshot.rows[s].map(r=>r.id))]));
  accepted.set(snapshot,{account:frozen.account,term:frozen.term,generation:snapshot.generation,ids});
  return snapshot;
 }};
}
