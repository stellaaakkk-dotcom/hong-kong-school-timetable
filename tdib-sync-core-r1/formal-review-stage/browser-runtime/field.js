import {valid} from './scope.js';
// Fixture only. No fallback to a live SDK or full backup.
export function browserFieldWriter(io, binding, stillActive) {
 const b=structuredClone(binding), {account,term,generation}=b;
 const safe=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(x);
 if(![account,term,generation].every(safe)||b.phase!=='active')throw Error('invalid binding');
 const path=(...p)=>io.doc('candidateUsers',account,'terms',term,...p);
 const head=path('syncMeta','head'), gate=io.doc('candidateUsers',account,'gate','current');
 const equal=(a,b)=>a===b||!!a&&!!b&&typeof a==='object'&&typeof b==='object'&&
  Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));
 async function commit(scope,id,value,base,op,retries=3) {
  if(!['lessons','journal','manual','imported'].includes(scope)||!safe(id)||
   !/^[a-f0-9-]{36}$/.test(op)||!Number.isSafeInteger(base)||base<0||
   !valid(scope,{id,value,revision:base}))throw Error('invalid intention');
  const row=path(scope,id), receipt=path('receipts',op), mutation={scope,id,op,base,generation};
  const check=()=>stillActive(b);
  if(!check())return 'review';
  let outcome, attempted;
  try { outcome=await io.transaction(async tx=>{
   if(!check())return 'review';
   const g=(await tx.get(gate)).data();
   if(g?.phase!=='active'||g.term!==term||g.generation!==generation||!check())return 'review';
   const h=(await tx.get(head)).data();
   if(h?.generation!==generation||h.term!==term||!Number.isSafeInteger(h.versions?.[scope])||!check())return 'review';
   const prior=(await tx.get(receipt)).data(), old=(await tx.get(row)).data();
   if(!check())return 'review';
   if(prior) return equal(prior.mutation,mutation)&&Number.isSafeInteger(prior.revision)&&
     old?.revision>=prior.revision&&(old.revision>prior.revision||equal(old.value,value))?'saved':'review';
   if((old?.revision??0)!==base||base>h.versions[scope])return 'review';
   if(equal(old?.value,value))return 'unchanged';
   if(!old&&value===null)return 'review';
   const revision=h.versions[scope]+1;
   if(!Number.isSafeInteger(revision)||!check())return 'review';
   attempted=h.versions;
   tx.set(row,{revision,value});
   tx.update(head,{versions:{...h.versions,[scope]:revision},last:mutation});
   tx.set(receipt,{mutation,revision});
   return 'saved';
  }); } catch(err) {
   if(err.code!=='permission-denied')throw err;
   if(!check())return 'review';
   // Rules may reject a racing second transaction before the SDK retries it.
   // Only classify it as a conflict if fresh server evidence confirms that.
   try {
    const gs=await io.read(gate);
    const g=gs.data();
    if(gs.metadata.fromCache||gs.metadata.hasPendingWrites)throw err;
    if(!check()||g?.phase!=='active'||g.term!==term||g.generation!==generation)return 'review';
    const os=await io.read(receipt);
    const rs=await io.read(row);
    if([os,rs].some(x=>x.metadata.fromCache||x.metadata.hasPendingWrites))throw err;
    if(!check())return 'review';
    const prior=os.data(), old=rs.data();
    if(prior&&equal(prior.mutation,mutation)&&Number.isSafeInteger(prior.revision)&&
     old?.revision>=prior.revision&&(old.revision>prior.revision||equal(old.value,value)))return 'saved';
    if(prior||(old?.revision??0)!==base)return 'review';
    const hs=await io.read(head), h=hs.data();
    if(hs.metadata.fromCache||hs.metadata.hasPendingWrites)throw err;
    if(!check()||h?.generation!==generation||h.term!==term)return 'review';
    if(attempted && h.versions && !equal(attempted,h.versions) && retries>0)
     return commit(scope,id,value,base,op,retries-1);
   } catch { throw err; }
   throw err;
  }
  return check()?outcome:'review';
 }
 return {commit:(scope,id,value,base,op)=>commit(scope,id,value,base,op)};
}
