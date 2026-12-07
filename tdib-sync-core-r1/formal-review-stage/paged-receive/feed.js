// Transport contract only; caller must use server-only reads, bind each scoped route to
// the authenticated owner, and prove that every record mutation advances its scope head atomically.
const scopes=['manual','imported','lessons','journal'], maxPages=20, pageSize=75;
const idOK=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(x);
const safeRev=x=>Number.isSafeInteger(x)&&x>=0;
const same=(a,b)=>a.generation===b.generation&&scopes.every(x=>a.versions[x]===b.versions[x]);
function head(h){
 if(h?.source!=='server'||h.pending!==false||h.phase!=='active'||!idOK(h.generation)||
   !h.versions||!scopes.every(x=>safeRev(h.versions[x])))throw Error('unverified head');
 return structuredClone(h);
}
export async function collect(feed,validate,{stillActive=()=>true}={}){
 function check(){if(!stillActive())throw Error('scope no longer active');}
 check();const a=head(await feed.head());check();
 const result={};
 for(const scope of scopes){
  let after=null,done=false;
  const rows=[];
  for(let n=0;n<maxPages;n++){
   check();const p=await feed.page({scope,after,limit:pageSize,generation:a.generation,version:a.versions[scope]});check();
   if(p?.source!=='server'||p.pending!==false||p.scope!==scope||p.generation!==a.generation||p.version!==a.versions[scope]||
      !Array.isArray(p.rows)||p.rows.length>pageSize||typeof p.done!=='boolean'||(!p.done&&p.rows.length!==pageSize))throw Error('unverified page');
   for(const r of p.rows){
    if(!idOK(r?.id)||after!==null&&r.id<=after||!safeRev(r.revision)||r.revision<1||!validate(scope,r))throw Error('invalid page entry');
    rows.push(structuredClone(r));after=r.id;
   }
   if(p.done){done=true;break;}
  }
  if(!done)throw Error('page limit reached');
  result[scope]=rows;
 }
 const b=head(await feed.head());check();
 if(!same(a,b))throw Error('head changed while reading');
 // Caller may apply explicit rows only. Absent IDs are not deletes.
 return {generation:a.generation,versions:a.versions,rows:result};
}
