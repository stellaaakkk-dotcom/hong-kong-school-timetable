// Isolated candidate — no live endpoint, no admin permissions.
// Call only on verified successful owner backup. The existing publisher
// and Firestore rules remain responsible for authorization and current source.
import {stampTime,safeManualEvents} from './owner-flow.mjs';
const canon=(r,keys)=>JSON.stringify(keys.map(k=>r[k]??null));
const eventKey=r=>canon(r,['start','end','title','type']);
const journalKey=r=>canon(r,['date','period','group','subject','widgetSummary']);
const visible=r=>r&&r.hidden!==true&&r.private!==true&&r.deleted!==true&&r.visible!==false;
export function makeAutoRenewal({flowFactory,identity,clock=Date.now,enabled=false,receiptMatches,approvePolicy=()=>false,onResult=()=>{}}){
 let epoch=0,policy=null,last=null,inFlight=false,activeGuard=()=>false;
 // Factory must compose this with the existing receipt checks in the actual transactional transport.
 const flow=flowFactory((valid)=>()=>valid()&&activeGuard());
 function disable(){epoch++;policy=null;last=null;flow.disable();}
 function authorize({uid,approvedJournal=[],approvedEvents=[],approvedVisible=[],until}){
  if(!enabled||uid!==identity()||!Number.isFinite(until)||until<=clock()||approvePolicy(uid)!==true)return false;
  disable();
  // Explicit review only; no full diary body, private note or raw backup copied.
  policy={uid,until,journal:new Set(approvedJournal.filter(r=>visible(r)&&r.includeInWidget===true).map(journalKey)),
  events:new Set(approvedEvents.filter(r=>visible(r)&&r.includeInWidget===true).map(eventKey)),
  visible:new Set(approvedVisible.filter(r=>visible(r)&&r.includeInWidget===true).map(eventKey))};
  flow.arm();return true;
 }
 async function onBackup({stamp,uid,view,calendarOptions=[],journal=[],visibleActivities=[]}){
  const p=policy,token=epoch;
  const valid=()=>enabled&&policy===p&&p!=null&&p.uid===uid&&identity()===uid&&epoch===token&&p.until>clock()&&approvePolicy(uid)===true&&receiptMatches(stamp,uid)===true;
  if(!p||!valid()||inFlight||!Number.isFinite(stampTime(stamp))||stampTime(stamp)>clock()||stampTime(stamp)<clock()-48*3600000||last&&last>=stamp)return {state:'held'};
  inFlight=true;activeGuard=valid;
  try{
   if(!flow.acceptBackup({stamp,uid,view,calendarOptions})||!valid())return {state:'held'};
   const manual=safeManualEvents({customCalendarEvents:calendarOptions});
   const calendarChoices=manual.filter(r=>p.events.has(eventKey(r))).map(r=>r.choice);
   const reviewedJournal=journal.filter(r=>visible(r)&&r.includeInWidget===true&&p.journal.has(journalKey(r)));
   const reviewedVisible=visibleActivities.filter(r=>visible(r)&&r.includeInWidget===true&&p.visible.has(eventKey(r)));
   const pending=(manual.length-calendarChoices.length)+(journal.filter(visible).length-reviewedJournal.length)+(visibleActivities.filter(visible).length-reviewedVisible.length);
   if(!valid())return {state:'held'};
   const review=flow.preview({journal:reviewedJournal,calendarChoices,visibleActivities:reviewedVisible});
   if(!review||!valid()){flow.changed();return {state:'held'};}
   // existing flow transport must also be guarded by owner receipt/current policy
   const result=await flow.publish(review.id);
   if(!valid())return {state:'held'};
   if(result.state==='published'){last=stamp;onResult({state:'published',pending});return {state:'published',pending};}
   return {state:'held'};
  }catch{flow.changed();return {state:'held'};}finally{inFlight=false;activeGuard=()=>false;}
 }
 return {authorize,disable,onBackup};
}
