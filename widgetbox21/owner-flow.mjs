import {rollingCandidates} from './planner-bridge.mjs';
import {envelope,validatePayload} from './packet.mjs';
const FIELDS=['schemaVersion','dayMode','daySubjects','ninthSubjects','dayDuty','secondBreakDuty','dismissalDuty','selectedPrepGroups','showHolidays','showSpecialEvents','showReligiousEvents','showHomeroomEvents','deletedDefaultEventKeys'];
const clean=(r,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(r,k)).map(k=>[k,structuredClone(r[k])]));
const stampTime=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s?Date.parse(s):NaN;
export function safeSavedView(snapshot){
 if(!snapshot||typeof snapshot!=='object')throw Error('empty data');
 return clean(snapshot,FIELDS);
}
export function safeManualEvents(snapshot){
 const rows=Array.isArray(snapshot?.customCalendarEvents)?snapshot.customCalendarEvents:[];
 return rows.filter(e=>e&&e.hidden!==true&&e.private!==true&&e.deleted!==true&&e.visible!==false).map((e,i)=>({...clean(e,['start','end','title','type']),choice:i,includeInWidget:false}));
}
function approvedJournal(rows){return rows.filter(r=>r?.includeInWidget===true&&r.private!==true&&r.hidden!==true&&r.deleted!==true).map(r=>clean(r,['date','period','group','subject','widgetSummary','includeInWidget']));}
function approvedCalendar(rows){return rows.filter(r=>r?.includeInWidget===true&&r.private!==true&&r.hidden!==true&&r.deleted!==true&&r.visible!==false).map(r=>clean(r,['start','end','title','type','includeInWidget']));}
// In the owner browser, this relies on the verified original backup completion callback.
// No raw backup stored in controller, and no network read of full backup.
export function makeOwnerFlow({prepare,identity,clock=Date.now,transport,gate,releaseEnabled=false,paint=()=>{}}){
 let epoch=0,enabled=false,receipt=null,review=null,seq=0,busy=false;
 function reset(reason='held'){epoch++;receipt=null;review=null;paint({state:reason});}
 function arm(){enabled=true;reset('waiting-for-backup');}
 function disable(){enabled=false;reset('disabled');}
 function acceptBackup({stamp,view,calendarOptions,uid}){
  if(!enabled||!identity()||identity()!==uid||!Number.isFinite(stampTime(stamp))||clock()-stampTime(stamp)>48*3600000||stampTime(stamp)>clock())return false;
  reset('preparing');
  receipt={stamp,view:safeSavedView(view),calendarOptions:safeManualEvents({customCalendarEvents:calendarOptions??[]}),uid,epoch};
  paint({state:'review-required'});
  return true;
 }
 function preview({journal=[],calendarChoices=[],visibleActivities=[]}={}){
  if(!enabled||!receipt||receipt.uid!==identity())return null;
  const manual=receipt.calendarOptions.filter(e=>calendarChoices.includes(e.choice)).map(e=>({...e,includeInWidget:true}));
  const r=rollingCandidates(prepare,{viewState:receipt.view,reviewedJournal:approvedJournal(journal),reviewedCalendar:approvedCalendar([...manual,...visibleActivities]),now:clock(),confirmedAt:stampTime(receipt.stamp),revision:++seq,ownerApproved:true});
  const packets=r.cards.map(({scope,key,card})=>{const p=envelope(card,key,{now:clock(),reviewed:true});return p&&{...p,sourceVersion:receipt.stamp};});
  if(r.failed.length||packets.some(p=>!p)||packets.length<15){review=null;paint({state:'preview-held'});return null}
  review={id:seq,uid:receipt.uid,epoch,source:receipt.stamp,packets};
  const out={id:review.id,packets:structuredClone(packets)};
  paint({state:'review',...out});return out;
 }
 async function publish(id){
  const r=review;if(!releaseEnabled||!enabled||busy||!r||id!==r.id||r.uid!==identity()||r.epoch!==epoch)return {state:'held'};
  const pin=epoch,valid=()=>enabled&&pin===epoch&&identity()===r.uid&&review===r&&clock()-stampTime(r.source)<48*3600000;
  busy=true;
  try{
   if(!valid()||await gate(r.uid)!=='clear'||!valid())return {state:'held'};
   const outcome=await transport(r.uid,structuredClone(r.packets),valid);
   if(!valid())return {state:'held'};
   if(outcome.state==='published')reset('published');
   return outcome;
  }catch{return {state:'held'};}finally{busy=false;}
 }
 return {arm,disable,acceptBackup,preview,publish,changed:()=>reset('changed'),status:()=>({enabled,hasReceipt:!!receipt,hasReview:!!review,releaseEnabled}),choices:()=>structuredClone(receipt?.calendarOptions??[])};
}
export {stampTime};
