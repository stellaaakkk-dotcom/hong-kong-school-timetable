// Candidate only: default off. No SDK, external provider, raw backup or permission writes.
// A separately approved owner can persist reviewed minimal rows, bounded by an active grant.
import {makeAutoRenewal} from './auto-renewal.mjs';
import {safeSavedView,safeManualEvents,makeOwnerFlow,stampTime} from './owner-flow.mjs';
const DAY=86400000, MARGIN=120000;
export const MAX_POLICY_MS=30*DAY;
const scopes=['today','journal','calendar'];
const id=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(s);
const finite=Number.isFinite;
const txt=(s,n)=>typeof s==='string'&&s.trim()&&s.length<=n&&!/[<>@\p{Cc}]/u.test(s);
const date=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&finite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const visible=r=>r&&r.hidden!==true&&r.private!==true&&r.deleted!==true&&r.visible!==false;
const own=(o,k)=>Object.hasOwn(o,k);
const journalKey=r=>JSON.stringify([r.date,r.period,r.group,r.subject,r.widgetSummary]);
const distinct=a=>[...new Map(a.map(r=>[JSON.stringify(r),r])).values()];
function journal(rows){
 if(!Array.isArray(rows)||rows.length>280)return null;
 const out=[];
 for(const r of rows){
  if(!visible(r)||r.includeInWidget!==true)continue;
  if(!date(r.date)||!txt(r.period,30)||!txt(r.group,40)||!txt(r.subject,50)||!txt(r.widgetSummary,300))return null;
  out.push({date:r.date,period:r.period,group:r.group,subject:r.subject,widgetSummary:r.widgetSummary,includeInWidget:true,...(r.localDraft===true?{localDraft:true}:{})});
 }
 return distinct(out);
}
function events(rows,approved=true){
 if(!Array.isArray(rows)||rows.length>1000)return null;
 const out=[];
 for(const r of rows){
  if(!visible(r)||approved&&r.includeInWidget!==true)continue;
  const end=r.end??r.start;if(!date(r.start)||!date(end)||r.start>end||!txt(r.title,120))return null;
  if(r.type!=null&&!txt(r.type,60))return null;
  out.push({start:r.start,end,title:r.title,...(r.type!=null?{type:r.type}:{}),includeInWidget:true});
 }
 return distinct(out);
}
function normal(ms){
 if(typeof ms==='number')return ms;
 if(typeof ms==='string')return Date.parse(ms);
 if(typeof ms?.toMillis==='function')return ms.toMillis();
 return NaN;
}
export function normalizeGrant(g,clock=Date.now){
 const until=normal(g?.validUntil);
 if(g?.enabled!==true||!Number.isSafeInteger(g.generation)||g.generation<1||
    !Array.isArray(g.scopes)||g.scopes.length!==3||!scopes.every(s=>g.scopes.includes(s))||
    !finite(until)||until<=clock()+MARGIN)return null;
 return {generation:g.generation,until};
}
function normalizedPolicy(p,uid,readerUid,now){
 if(p?.schema!==1||p.uid!==uid||!id(uid)||p.readerUid!==readerUid||!id(readerUid)||uid===readerUid||
   !Number.isSafeInteger(p.generation)||p.generation<1||!finite(p.until)||!finite(p.approvedAt)||
   p.approvedAt>now||p.until<=now+MARGIN||p.until>p.approvedAt+MAX_POLICY_MS)return null;
 const j=journal(p.journal),e=events(p.manual),v=events(p.visible);
 if(!j||!e||!v)return null;
 return {schema:1,uid,readerUid,generation:p.generation,approvedAt:p.approvedAt,until:p.until,journal:j,manual:e,visible:v};
}
export function makeBoundedAuto({identity,readerUid,readGrant,store,prepare,gate,transport,clock=Date.now,enabled=false,onResult=()=>{}}){
 let epoch=0,policy=null,activeReceipt=null,grant=null,inFlight=false,auto=null,stopped=false;
 const validLocal=()=>enabled&&policy&&policy.uid===identity()&&policy.until>clock()+MARGIN;
 const grantForPolicy=()=>grant&&policy&&grant.generation===policy.generation&&grant.until>=policy.until&&grant.until>clock()+MARGIN;
 const receiptMatches=(stamp,uid)=>!!activeReceipt&&activeReceipt.stamp===stamp&&activeReceipt.uid===uid&&activeReceipt.matches()===true;
 function disable(){
   epoch++;stopped=true;policy=null;activeReceipt=null;grant=null;auto?.disable();auto=null;
   let cleared=false;try{cleared=store.clear()===true;}catch{}onResult({state:cleared?'disabled':'stop-not-confirmed'});return cleared;
 }
 function makeRunner(){
   const pinned=policy;
   return makeAutoRenewal({
    enabled:enabled===true,identity,clock,receiptMatches,
    approvePolicy:uid=>!!validLocal()&&policy===pinned&&policy.uid===uid&&!!grantForPolicy(),
    flowFactory:combine=>makeOwnerFlow({prepare,identity,clock,gate,releaseEnabled:enabled===true,
      transport:(uid,packets,valid)=>{
       // One policy pin plus its current receipt and actual grant. Transport re-checks in transaction.
       const guard=()=>combine(valid)()&&validLocal()&&policy===pinned&&grantForPolicy();
       return guard()?transport(uid,packets.map(p=>({...p,validUntil:Math.min(p.validUntil,pinned.until)})),guard,pinned):Promise.resolve({state:'held'});
      }})
   });
 }
 function restore(){
   if(!enabled||stopped||!id(identity()))return false;
   if(policy&&validLocal())return true;
   if(policy){disable();return false;}
   try{policy=normalizedPolicy(store.load(),identity(),readerUid,clock());}catch{policy=null;}
   if(!policy){try{store.clear();}catch{}return false;}auto=null;grant=null;return true;
 }
 // Only from a user click after successful manual publication of exact reviewed row selections.
 // Caller verifies the publication receipt belongs to the current source; never accepts raw backup.
 async function authorize({reviewed,explicitConsent=false,requestedUntil}){
   if(!enabled||explicitConsent!==true||inFlight||!reviewed||reviewed.published!==true||
      reviewed.uid!==identity()||!id(readerUid)||readerUid===identity()||!id(identity())||
      !finite(stampTime(reviewed.stamp))||stampTime(reviewed.stamp)>clock()||
      clock()-stampTime(reviewed.stamp)>=48*3600000||reviewed.matches()!==true)return false;
   const uid=identity();
   // Re-authorization cannot accidentally continue a previously approved policy.
   if(!disable())return false;const pin=++epoch;
   const j=journal(reviewed.journal),e=events(reviewed.manual),v=events(reviewed.visible);
   if(!j||!e||!v||!finite(requestedUntil))return false;
   let g;try{g=normalizeGrant(await readGrant(uid,readerUid),clock);}catch{return false;}
   if(!g||pin!==epoch||uid!==identity()||reviewed.matches()!==true)return false;
   const now=clock(),until=Math.min(requestedUntil,g.until,now+MAX_POLICY_MS);
   const p=normalizedPolicy({schema:1,uid,readerUid,generation:g.generation,approvedAt:now,until,journal:j,manual:e,visible:v},uid,readerUid,now);
   if(!p)return false;
   try{if(store.save(p)!==true)return false;}catch{return false;}
   auto?.disable();stopped=false;policy=p;grant=g;auto=null;
   onResult({state:'armed',until:p.until});return true;
 }
 async function onVerifiedSave(receipt){
   if(!enabled||stopped||inFlight||!id(identity())||!receipt||typeof receipt.matches!=='function')return {state:'held'};
   if(!policy&&!restore())return {state:'held'};
   if(!validLocal()){disable();return {state:'held'};}
   if(receipt.uid!==policy.uid||receipt.matches()!==true||!finite(stampTime(receipt.stamp))||
     stampTime(receipt.stamp)>clock()||clock()-stampTime(receipt.stamp)>=48*3600000)return {state:'held'};
   const pin=epoch,p=policy;inFlight=true;
   try{
    grant=normalizeGrant(await readGrant(p.uid,p.readerUid),clock);
    if(pin!==epoch||policy!==p||!validLocal()||receipt.matches()!==true)return {state:'held'};
    if(!grantForPolicy()){disable();return {state:'held'};}
    const actualDraft=receipt.journalDraft?.ok===true&&Array.isArray(receipt.journalDraft.rows)?receipt.journalDraft.rows:[];
    const currentKeys=new Set(actualDraft.map(journalKey));
    const localStable=typeof receipt.journalDraftMatches==='function'&&receipt.journalDraftMatches()===true;
    const reviewedNow=p.journal.filter(r=>!r.localDraft||localStable&&currentKeys.has(journalKey(r)));
    const sendsLocal=reviewedNow.some(r=>r.localDraft);
    const stillCurrent=()=>receipt.matches()===true&&(!sendsLocal||receipt.journalDraftMatches()===true);
    activeReceipt={stamp:receipt.stamp,uid:receipt.uid,matches:stillCurrent};
    // Current visible activities must still exist. Journal entries are previously manually reviewed
    // summary rows, not generated from the actual diary. Deletions/changes require separate review.
    const manual=events(receipt.calendarOptions,false);
    const v=events(receipt.visibleActivities,false);
    if(!manual||!v)return {state:'held'};
    if(!auto){auto=makeRunner();if(!auto.authorize({uid:p.uid,approvedJournal:p.journal,approvedEvents:p.manual,approvedVisible:p.visible,until:p.until}))return {state:'held'};}
    const r=await auto.onBackup({stamp:receipt.stamp,uid:p.uid,view:safeSavedView(receipt.view),
       calendarOptions:manual,journal:reviewedNow,visibleActivities:v});
    if(pin!==epoch||!validLocal()||receipt.matches()!==true)return {state:'held'};
    const result=r.state==='published'?{...r,pending:r.pending+p.journal.length-reviewedNow.length}:r;onResult(result);return result;
   }catch{return {state:'held'};}finally{inFlight=false;activeReceipt=null;}
 }
 return {authorize,restore,disable,onVerifiedSave,status:()=>({enabled:!!validLocal(),until:policy?.until??null})};
}
