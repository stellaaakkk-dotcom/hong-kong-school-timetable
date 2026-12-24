// Candidate owner UI bridge: accepts ONLY actual planner backup completion receipts.
// No cloud source reads. Newer receipts supersede old callbacks even in flight.
import {safeSavedView,safeManualEvents,stampTime} from './owner-flow.mjs';
import {draftFingerprint} from './journal-draft.mjs?v=39';
export function makeOwnerAutoBridge({auto,identity,sourceKey,actualKey,mismatch,draftForSnapshot=null,currentDraft=null,onResult=()=>{}}){
 let latest=null,waiting=null,running=false,proof=null;
 const valid=r=>{try{return r===latest&&r.uid===identity()&&!mismatch(r.key,actualKey());}catch{return false;}};
 function receipt({stamp,snapshot,uid}){
  // Do not store raw backup string. Normalized allowlisted fields only.
  if(uid!==identity()||!Number.isFinite(stampTime(stamp)))return;
  proof=null;
  try{
   const p=JSON.parse(snapshot),key=sourceKey(p);
   if(mismatch(key,actualKey())){latest=null;waiting=null;return;}
   // Derived candidates remain device-local; only exact previously approved rows can renew.
   const journalDraft=auto.status().enabled&&draftForSnapshot?draftForSnapshot(p):null;
   latest={stamp,uid,key,view:safeSavedView(p),calendarOptions:safeManualEvents(p),journalDraft};
   return latest;
  }catch{latest=null;waiting=null;}
 }
 async function drain(){
  if(running)return;running=true;
  try{while(waiting){const r=waiting;waiting=null;if(!valid(r))continue;
    const outcome=await auto.onVerifiedSave({...r,matches:()=>{try{return valid(r);}catch{return false;}},journalDraftMatches:()=>{try{return currentDraft&&draftFingerprint(r.journalDraft)!==null&&draftFingerprint(r.journalDraft)===draftFingerprint(currentDraft());}catch{return false;}}});
    onResult(outcome);
  }}finally{running=false;}
 }
 function enqueue(r,visibleActivities){
  if(!r||r!==latest)return Promise.resolve();
  waiting={...r,visibleActivities}; // keep exact receipt identity for matches
  const w=waiting; latest=w;return drain();
 }
 // Captured immediately before manually publishing only the reviewed projections.
 function manualProof({stamp,uid,journal,manual,visible,journalMatches=()=>true}){
   if(!latest||stamp!==latest.stamp||uid!==latest.uid)return null;
   const pin=latest;
   return {published:true,stamp,uid,journal:structuredClone(journal),manual:structuredClone(manual),
       visible:structuredClone(visible),matches:()=>{try{return valid(pin)&&journalMatches()===true;}catch{return false;}}};
 }
 function setPublishedProof(p){proof=p?.matches()===true?p:null;}
 function invalidateProof(){proof=null;}
 async function authorize(requestedUntil){
  const p=proof;if(!p||!p.matches())return false;
  return auto.authorize({reviewed:p,explicitConsent:true,requestedUntil});
 }
 function disable(){waiting=null;latest=null;proof=null;auto.disable();}
 return {receipt,enqueue,manualProof,setPublishedProof,invalidateProof,authorize,disable,status:auto.status,restore:auto.restore};
}
