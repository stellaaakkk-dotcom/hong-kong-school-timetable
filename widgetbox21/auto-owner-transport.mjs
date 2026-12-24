// Separate auto path, preserving the existing manual publisher. No permission writes.
// Grant + candidate gate read inside the SAME transaction as summary writes.
import {makeTransport} from './firestore-transport.mjs';
import {normalizeGrant} from './bounded-auto.mjs';
const exists=s=>typeof s?.exists==='function'?s.exists():!!s?.exists;
export function makeAutoTransport({db,api,clock=Date.now}){
 return async(uid,packets,valid,policy)=>{
  if(!valid()||policy?.uid!==uid||!policy.readerUid||uid===policy.readerUid)return {state:'held'};
  let inTransactionGuard=()=>true;
  const base=makeTransport({db,clock,api:{...api,runTransaction:(db,body)=>api.runTransaction(db,async tx=>{
   const grantRef=api.doc(db,'widgetSummaryV1',uid,'grants',policy.readerUid);
   const gateRef=api.doc(db,'candidateUsers',uid,'gate','current');
   const [snap,gate]=await Promise.all([tx.get(grantRef),tx.get(gateRef)]);
   const grant=exists(snap)?normalizeGrant(snap.data(),clock):null;
   inTransactionGuard=()=>valid()&&!!grant&&grant.generation===policy.generation&&
       grant.until>=policy.until&&policy.until>clock()+120000&&!exists(gate);
   if(!inTransactionGuard())return {state:'held'};
   return body(tx);
  })}});
  // Apply the original date/schema/source validation and revisions. The server rule
  // checks that sourceVersion equals the current approved backup; no full backup read here.
  return base(uid,packets,()=>valid()&&inTransactionGuard());
 };
}
export function makeCompatAutoBackend(win,{readerUid,clock=Date.now}){
 const sdk=win.firebase,db=sdk.firestore();
 const api={doc:(db,...segments)=>db.doc(segments.join('/')),runTransaction:(db,fn)=>db.runTransaction(fn),serverTimestamp:()=>sdk.firestore.FieldValue.serverTimestamp(),Timestamp:sdk.firestore.Timestamp};
 return {
   transport:makeAutoTransport({db,api,clock}),
   readGrant:async(uid,pinned)=>{
    if(readerUid!==pinned||sdk.auth().currentUser?.uid!==uid)return null;
    const snap=await db.doc('widgetSummaryV1/'+uid+'/grants/'+pinned).get({source:'server'});
    return snap.exists&&!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites&&sdk.auth().currentUser?.uid===uid?snap.data():null;
   }
 };
}
