// No owner/reader identity, secrets, or selected term in the served asset.
// Rules grant only the already verified school owner an actual enrollment.
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
const phases=['frozen','active','paused'];
const exact=(x,fields)=>x&&Object.keys(x).sort().join(',')===fields;
export const briefControl=['tdibReleaseMetaV1','readerControlV1'];
const ownGate=u=>['candidateUsers',u,'gate','current'];
const checkGate=(data,term,reader)=>exact(data,reader?'generation,phase':'generation,phase,term')&&
 phases.includes(data.phase)&&id(data.generation)&&(reader||(id(term)&&data.term===term));
const failed=()=>Error('fresh authenticated control unavailable');
export function privateBootstrap({config,appProject,origin,auth,subscribe,readServer,term,termTag=async s=>s,role,now=Date.now}){
 if(config?.installed!==true)return {begin:async()=>({state:'off'}),close(){}};
 if(origin!==config.origin||appProject!==config.project||!id(appProject)||!['owner','reader'].includes(role))throw failed();
 let epoch=0,seen=false,closed=false,latched=new Set();
 let signalReady;
 const ready=new Promise(resolve=>{signalReady=resolve});
 const stop=subscribe(()=>{epoch++;seen=true;signalReady();});
 return Object.freeze({close(){closed=true;epoch++;signalReady();stop?.()},async begin({waitForAuth=false}={}){
  if(waitForAuth&&!seen&&!closed)await ready;
  if(!seen||closed)return {state:'held'};
  const user=auth.currentUser,pin=epoch,uid=user?.uid,reader=role==='reader',boundTerm=reader?null:term();
  if(!id(uid))return {state:'ordinary'};
  const identity=()=>!closed&&pin===epoch&&user===auth.currentUser&&uid===auth.currentUser?.uid&&
    (reader||boundTerm===term());
  try{
   const token=await user.getIdTokenResult(),c=token?.claims;
   const expiry=Date.parse(token?.expirationTime),provider=token?.signInProvider;
   const current=()=>identity()&&expiry>now()+1000;
   if(!current()||!Number.isFinite(expiry)||typeof provider!=='string'||(reader&&provider!=='password')||c?.firebase?.sign_in_provider!==provider||
    c?.sub!==uid||c?.aud!==appProject||c?.iss!=='https://securetoken.google.com/'+appProject)return {state:'held'};
   const path=reader?briefControl:ownGate(uid);
   async function freshSnapshot(path){
    if(!current())throw failed();
    const s=await readServer(path);
    if(!current()||s?.metadata?.fromCache!==false||s.metadata.hasPendingWrites!==false||typeof s.data!=='function')throw failed();
    return s;
   }
   const fetch=async path=>(await freshSnapshot(path)).data();
   const data=await fetch(path);
   const readers={
    stillActive:current,
    readStatus:()=>fetch(['tdibReleaseMetaV1','projectionCurrent']),
    readCompactSnapshot:()=>freshSnapshot(['tdibSevenDayV1','rollingCurrentV1'])
   };
   if(data===undefined&&!latched.has(uid))return reader
     ? Object.freeze({state:'off',...readers,readGate:()=>fetch(path)})
     : Object.freeze({state:'off',account:uid,stillOrdinary:current});
   if(!reader&&!(provider==='google.com'&&c.email_verified===true&&user.emailVerified===true))return {state:'held'};
   latched.add(uid);
   const pathTerm=reader?null:await termTag(boundTerm);
   if(!current()||!checkGate(data,pathTerm,reader))return {state:'held'};
   async function control(){
    const next=await fetch(path);
    if(!checkGate(next,pathTerm,reader))throw failed();
    return next;
   }
   if(reader)return Object.freeze({state:data.phase,...readers,readGate:control});
   const readGate=async()=>({account:uid,...await control(),source:'server',pending:false});
   return Object.freeze({state:data.phase,selected:{account:uid,term:pathTerm,localTerm:boundTerm,generation:data.generation},readGate,
    session:()=>current()?{verified:true,account:uid,term:pathTerm,epoch:pin,sessionEpoch:'auth-'+pin}:null,
    async stillActive(){
      try{const g=await control();return data.phase==='active'&&g.phase==='active'&&g.generation===data.generation;}
      catch{return false}
    }});
  }catch{return {state:'held'};}
 }});
}

// Reuse the app's auth instance. Never start a login or instantiate a second app.
export function ownerCompatBootstrap({firebase,config,origin,term,termTag,now}){
 if(config?.installed!==true)return privateBootstrap({config});
 const app=firebase.app(),auth=app.auth(),db=app.firestore();
 if(auth.app!==app||db.app!==app)throw failed();
 return privateBootstrap({config,appProject:app.options.projectId,origin,auth,term,termTag,now,role:'owner',
  subscribe:fn=>auth.onIdTokenChanged(fn),readServer:path=>db.doc(path.join('/')).get({source:'server'})});
}
export function readerModularBootstrap({app,auth,db,api,config,origin,now}){
 if(config?.installed!==true)return privateBootstrap({config});
 if(auth.app!==app||db.app!==app)throw failed();
 return privateBootstrap({config,appProject:app.options.projectId,origin,auth,now,role:'reader',
  subscribe:fn=>api.onIdTokenChanged(auth,fn),readServer:path=>api.getDocFromServer(api.doc(db,...path))});
}
