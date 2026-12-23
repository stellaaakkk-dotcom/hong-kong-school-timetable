// SDK injected; no real Firebase configuration and no automatic writes.
// Only explicit caller publish() can invoke the transaction.
import {validatePayload} from './packet.mjs';
import {stampTime} from './owner-flow.mjs';
export function makeTransport({db,api,clock=Date.now}){
 const {doc,runTransaction,serverTimestamp,Timestamp}=api;
 const ref=(uid,p)=>doc(db,'widgetSummaryV1',uid,'scopes',p.scope,'dates',p.key);
 return async(uid,packets,valid)=>{
  if(!valid()||!Array.isArray(packets)||packets.length<15||packets.length>16)return {state:'held'};
  const source=packets[0]?.sourceVersion;
  if(!packets.every(p=>p.sourceVersion===source&&stampTime(source)===p.sourceAt&&validatePayload(p.scope,p.key,p.payload)&&p.validUntil>clock()&&p.validUntil<=p.sourceAt+48*3600000)||new Set(packets.map(p=>p.scope+'/'+p.key)).size!==packets.length)return {state:'held'};
  return runTransaction(db,async tx=>{
   const refs=packets.map(p=>ref(uid,p)), prior=await Promise.all(refs.map(r=>tx.get(r)));
   if(!valid())return {state:'held'};
   // Any pre-existing same or newer receipt blocks all writes, not a partial overwrite.
   if(prior.some(s=>(typeof s.exists==='function'?s.exists():s.exists)&&s.data().sourceVersion>=source))return {state:'changed'};
   const revisions=prior.map(s=>(typeof s.exists==='function'?s.exists():s.exists)?s.data().revision:0);
   if(revisions.some(n=>!Number.isSafeInteger(n)||n<0||n>=Number.MAX_SAFE_INTEGER))return {state:'held'};
   for(let i=0;i<refs.length;i++){const p=packets[i];tx.set(refs[i],{...p,revision:revisions[i]+1,sourceAt:Timestamp.fromMillis(p.sourceAt),validUntil:Timestamp.fromMillis(p.validUntil),writtenAt:serverTimestamp()});}
   return {state:'published',cards:refs.length};
  });
 };
}
// Compatible with the planner's existing Firebase compat SDK. Lazy: never run while release is off.
export function makeCompatOwnerBackend(win){
 const sdk=win.firebase,db=sdk.firestore();
 const api={doc:(db,...segments)=>db.doc(segments.join('/')),runTransaction:(db,fn)=>db.runTransaction(fn),serverTimestamp:()=>sdk.firestore.FieldValue.serverTimestamp(),Timestamp:sdk.firestore.Timestamp};
 return {transport:makeTransport({db,api}),gate:async uid=>{
  if(sdk.auth().currentUser?.uid!==uid)return 'held';
  const snap=await db.doc('candidateUsers/'+uid+'/gate/current').get({source:'server'});
  return !snap.metadata.fromCache&&!snap.metadata.hasPendingWrites&&!snap.exists&&sdk.auth().currentUser?.uid===uid?'clear':'held';
 }};
}
