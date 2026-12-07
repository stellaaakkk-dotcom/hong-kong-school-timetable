import {serverDoc} from './compat.js';
import {canonical} from '../../joint-cutover-stage/canonical.js';
const exact=(a,b)=>canonical(a)===canonical(b);
const encoder=new TextEncoder();
const sizeOf=s=>encoder.encode(s).byteLength;
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(s))),
 b=>b.toString(16).padStart(2,'0')).join('');
export const holdKey='tdib-fixture-manual-archive-intent-v1';
const fields=['generation','term','sequence','id','digest','size','versions'];
const pick=x=>Object.fromEntries(fields.map(k=>[k,x[k]]));
export function browserArchiveWriter(io,{binding,store,capture,stillAuthorized,onCommit=async()=>{}}){
 const {account,term,generation}=structuredClone(binding);
 const ref=(...p)=>io.doc('tdibFullArchiveV1',account,...p), head=ref('control','head');
 const g=io.doc('candidateUsers',account,'gate','current'), scope=io.doc('candidateUsers',account,'terms',term,'syncMeta','head');
 const fresh=async r=>{return serverDoc(io,r);};
 const valid=i=>i?.account===account&&i.generation===generation&&i.term===term&&
   typeof i.id==='string'&&/^[a-f0-9-]{36}$/.test(i.id)&&typeof i.digest==='string'&&/^[a-f0-9]{64}$/.test(i.digest)&&
   Number.isSafeInteger(i.sequence)&&i.sequence>=1&&i.sequence<=30&&Number.isSafeInteger(i.size)&&
   i.size>0&&i.size<=900000&&Object.keys(i.versions??{}).sort().join()==='imported,journal,lessons,manual'&&
   Object.values(i.versions).every(v=>Number.isSafeInteger(v)&&v>=0)&&
   Object.keys(i).sort().join()==='account,digest,generation,id,sequence,size,term,versions';
 const authentic=async (found,i)=>found?.schema===17&&exact(pick(found.receipt??{}),pick(i))&&
   typeof found.payload==='string'&&await hash(found.payload)===i.digest&&sizeOf(found.payload)===i.size;
 let busy=false;
 return async function fullBackup(){
  if(busy)return 'review';
  busy=true;
  try{
   if(!await stillAuthorized())return 'review';
   const prev=store.getItem(holdKey);
   let intent=prev===null?null:JSON.parse(prev);
   if(intent&&!valid(intent))return 'review';
   if(intent){
    const done=await fresh(ref('copies',intent.id));
    if(done){
     if(!await authentic(done,intent)||!await stillAuthorized()||store.getItem(holdKey)!==prev)return 'review';
     store.removeItem(holdKey);return 'recovered';
    }
   }
   const snap=await capture();
   const payload=snap?.raw;
   if(snap?.pending!==false||typeof payload!=='string'||sizeOf(payload)>900000||!await stillAuthorized())return 'review';
   const plan=JSON.parse(payload);
   if(plan?.schemaVersion!==17||plan.term!==(binding.localTerm??term)||!Array.isArray(plan.daySubjects)||plan.daySubjects.length!==6)return 'review';
   const h=await fresh(head);
   const sequence=(h?.sequence??0)+1;
   if(intent&&(h?.sequence??0)>=intent.sequence){
    const raced=await fresh(ref('copies',intent.id));
    if(!await stillAuthorized()||store.getItem(holdKey)!==prev)return 'review';
    if(raced&&!await authentic(raced,intent))return 'review';
    store.removeItem(holdKey);
    return raced?'recovered':'superseded';
   }
   if(sequence>30)return 'limit';
   const digest=await hash(payload),size=sizeOf(payload);
   if(h?.id&&h.digest===digest&&h.size===size&&exact(h.versions,snap.versions)&&!intent)return 'unchanged';
   if(intent){
    if(intent.sequence!==sequence||intent.digest!==digest||intent.size!==size||!exact(intent.versions,snap.versions))return 'review';
   }else{
    intent={account,generation,term,id:crypto.randomUUID(),sequence,versions:snap.versions,digest,size};
    if(!valid(intent)||store.getItem(holdKey)!==null)return 'review';
    store.setItem(holdKey,JSON.stringify(intent)); // Never persist the raw full backup in the retry slot.
   }
   const savedIntent=store.getItem(holdKey);
   const copy=ref('copies',intent.id);
   const result=await io.transaction(async tx=>{
    const [gate,source,last,existing]=(await Promise.all([g,scope,head,copy].map(r=>tx.get(r)))).map(s=>s.data());
    if(!await stillAuthorized()||gate?.phase!=='active'||gate.term!==term||gate.generation!==generation||
       source?.generation!==generation||source.term!==term||!exact(source.versions,intent.versions))return 'review';
    if(await authentic(existing,intent))return 'recovered';
    if(existing||(last?.sequence??0)+1!==intent.sequence||store.getItem(holdKey)!==savedIntent)return 'review';
    const receipt={...pick(intent),writtenAt:io.timestamp()};
    tx.set(copy,{payload,schema:17,receipt});
    tx.set(head,receipt);
    return 'saved';
   });
   if(result==='review')return result;
   if(result==='saved')await onCommit(); // Scriptable lost response, not re-submission.
   const finished=await fresh(copy);
   if(!await authentic(finished,intent)||!await stillAuthorized()||store.getItem(holdKey)!==savedIntent)return 'review';
   store.removeItem(holdKey);
   return result;
  }finally{busy=false;}
 };
}

// Owner recovery is an explicit download only. Never restore, merge or write.
export async function browserReadLatestArchive(io,{account,stillSameOwner,termTag=async x=>x}){
 if(!await stillSameOwner())return null;
 const ref=(...p)=>io.doc('tdibFullArchiveV1',account,...p),pointer=ref('control','head');
 const fresh=async r=>{return serverDoc(io,r);};
 const h=await fresh(pointer);
 if(!h?.id||!/^[-a-f0-9]{36}$/.test(h.id)||!await stillSameOwner())return null;
 const version=await fresh(ref('copies',h.id));
 const again=await fresh(pointer);
 if(!exact(pick(h),pick(again??{}))||!version||version.schema!==17||!exact(pick(h),pick(version.receipt??{}))||
    typeof version.payload!=='string'||await hash(version.payload)!==h.digest||
    sizeOf(version.payload)!==h.size||!await stillSameOwner())return null;
 const confirmed=JSON.parse(version.payload);
 if(confirmed?.schemaVersion!==17||await termTag(confirmed.term)!==h.term||!await stillSameOwner())return null;
 return {raw:version.payload,sequence:h.sequence};
}
