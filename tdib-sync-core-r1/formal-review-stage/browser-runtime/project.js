import {serverDoc} from './compat.js';
import {canonical} from '../../joint-cutover-stage/canonical.js';
// A redacted server-scoped projection for the private reader; no journal fields
// or raw backup on this writer. Old static schedule settings stay on the owner side.
function fromScope(original,scope){
 const old=JSON.parse(original.payload);
 const fields=['schemaVersion','term','dayMode','dayDuty','ninthSubjects','daySubjects','secondBreakDuty','dismissalDuty',
  'selectedPrepGroups','showHolidays','showSpecialEvents','showReligiousEvents','showHomeroomEvents','deletedDefaultEventKeys'];
 const safe=Object.fromEntries(fields.filter(x=>Object.hasOwn(old,x)).map(x=>[x,old[x]]));
 for(const r of scope.rows.lessons){
  const day=/^day(\d)-slot(\d)$/.exec(r.id);
  if(day)safe.daySubjects[+day[1]-1][+day[2]-1]=r.value;
  else safe.ninthSubjects[+r.id[7]-1]=r.value;
 }
 safe.customCalendarEvents=scope.rows.imported.map(r=>r.value).filter(Boolean);
 return [JSON.stringify(safe),scope.rows.manual.map(r=>r.value).filter(Boolean)];
}
export const browserRefs={
 legacy:(db,a)=>db.doc('users',a,'backups','current'),
 gate:(db,a)=>db.doc('candidateUsers',a,'gate','current'),
 head:(db,a,t)=>db.doc('candidateUsers',a,'terms',t,'syncMeta','head'),
 compact:db=>db.doc('tdibSevenDayV1','rollingCurrentV1'),
 meta:db=>db.doc('tdibReleaseMetaV1','projectionCurrent'),
};
const same=(a,b)=>canonical(a)===canonical(b);
const stable=(a,b)=>a?.generation===b?.generation&&same(a?.versions,b?.versions);
export async function browserPublishOnce(db,{binding,view,stillAuthorized,generate,clock=Date.now,onCaptured=async()=>{}}){
 const {account,term,generation}=binding;
 const gate=browserRefs.gate(db,account), old=browserRefs.legacy(db,account), head=browserRefs.head(db,account,term);
 const m=browserRefs.meta(db),p=browserRefs.compact(db);
 if(!await stillAuthorized())return 'review';
 const source=await serverDoc(db,old), first=await view.read(), second=await view.read();
 if(!stable(first,second)||second.generation!==generation||!await stillAuthorized())return 'review';
 const [payload,activityLogs]=fromScope(source,second);
 await onCaptured();
 if(!await stillAuthorized())return 'review';
 return db.transaction(async tx=>{
  const [g,h,l,current,previous]=(await Promise.all([gate,head,old,m,p].map(ref=>tx.get(ref)))).map(s=>s.data());
  if(g?.phase!=='active'||g.generation!==generation||g.term!==term||h?.term!==term||h.generation!==generation||
    !same(l,source)||!same(h.versions,second.versions)||!await stillAuthorized())return 'review';
  if(current?.generation===generation&&current.term===term&&same(current.versions,h.versions)&&
     previous?.sourceVersion===current.sourceVersion)return 'unchanged';
  const now=clock(), stamp=new Date(now).toISOString();
  if(stamp<=l.updatedAt||previous?.sourceVersion>=stamp)return 'review';
  const start=new Date(now+8*3600000).toISOString().slice(0,10);
  const projection=JSON.parse(JSON.stringify(generate({payload,updatedAt:stamp},start,now,{activityLogs})));
  tx.set(m,{generation,term,versions:h.versions,sourceVersion:stamp,sourceRevision:(current?.sourceRevision??0)+1});
  tx.set(p,{...projection,revision:(previous?.revision??0)+1,writtenAt:db.timestamp()});
  return 'published';
 });
}
