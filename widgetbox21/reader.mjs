import {keyFor,validatePayload} from './packet.mjs';
// Client only, read-only dependency adapters; real server rules enforce access.
// Don't cache any data; clear display immediately whenever state invalidates.
export function makeReader({readGrant,readCard,identity,clock=Date.now,paint}){
 let epoch=0,timer=null,closed=false;
 const hide=()=>{epoch++;clearTimeout(timer);paint({state:'unavailable'});};
 const stop=()=>{closed=true;hide()};
 const clean=s=>s?.fromCache===false&&s?.pending===false;
 function grant(s,scope,now){return clean(s)&&s.data?.enabled===true&&Array.isArray(s.data.scopes)&&s.data.scopes.includes(scope)&&Number.isFinite(s.data.validUntil)&&s.data.validUntil>now}
 const fail=(pin)=>{if(pin===epoch)hide();return false};
 async function refresh(scope){
  hide();if(closed||!['today','journal','calendar'].includes(scope))return false;
  const pin=epoch,user=identity(),key=keyFor(scope,clock());if(!user)return false;
  const live=()=>!closed&&pin===epoch&&identity()===user&&keyFor(scope,clock())===key;
  try{
   const before=await readGrant();
   if(!live()||!grant(before,scope,clock()))return fail(pin);
   const packet=await readCard(scope,key);
   if(!live()||!clean(packet))return fail(pin);
   const second=await readGrant();
   const d=packet.data,now=clock();
   if(!live()||!grant(second,scope,now)||before.data.generation!==second.data.generation||before.data.validUntil!==second.data.validUntil||!Number.isSafeInteger(second.data.generation))return fail(pin);
   if(d?.schema!==1||typeof d.sourceVersion!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(d.sourceVersion)||Date.parse(d.sourceVersion)!==d.sourceAt||d.scope!==scope||d.key!==key||!Number.isSafeInteger(d.revision)||d.revision<1||!Number.isFinite(d.sourceAt)||!Number.isFinite(d.writtenAt)||!Number.isFinite(d.validUntil)||d.sourceAt>d.writtenAt||d.writtenAt>now||d.validUntil<=now||d.validUntil>d.sourceAt+48*3600000||!validatePayload(scope,key,d.payload))return fail(pin);
   const dayEnd=Date.parse(keyFor('today',now)+'T00:00:00+08:00')+86400000;
   const deadline=Math.min(second.data.validUntil,d.validUntil,dayEnd);
   paint({state:'ready',scope,key,payload:structuredClone(d.payload)});
   timer=setTimeout(hide,Math.max(0,deadline-clock()));timer?.unref?.();return true;
  }catch{return fail(pin)}
 }
 return {refresh,hide,stop};
}
