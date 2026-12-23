// No network or persistence; the publisher must pass a reviewed local projection.
// Never attach complete owner backup or arbitrary nested rows.
import {hkDate} from './projection.mjs';
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===ks.split(',').sort().join(',');
const txt=(x,n)=>typeof x==='string'&&x.trim()&&x.length<=n&&!/[<>@\p{Cc}]/u.test(x);
const keyDay=k=>typeof k==='string'&&/^\d{4}-\d\d-\d\d$/.test(k)&&Number.isFinite(Date.parse(k))&&new Date(k).toISOString().slice(0,10)===k;
export function validatePayload(scope,key,p) {
 if(scope==='today')return exact(p,'date,cycle,rows')&&keyDay(key)&&p.date===key&&txt(p.cycle,112)&&Array.isArray(p.rows)&&p.rows.length<=30&&p.rows.every(r=>exact(r,'label,time,display')&&txt(r.label,30)&&txt(r.time,40)&&txt(r.display,180));
 if(scope==='journal')return exact(p,'date,entries')&&keyDay(key)&&p.date===key&&Array.isArray(p.entries)&&p.entries.length<=40&&p.entries.every(r=>exact(r,'period,group,subject,summary')&&txt(r.period,30)&&txt(r.group,40)&&txt(r.subject,50)&&txt(r.summary,300));
 if(scope==='calendar'){
  if(!exact(p,'month,days')||p.month!==key||!keyDay(key+'-01')||!Array.isArray(p.days))return false;
  const [y,m]=key.split('-').map(Number),last=new Date(Date.UTC(y,m,0)).getUTCDate();
  return p.days.length===last&&p.days.every((d,i)=>exact(d,'date,events')&&d.date===key+'-'+String(i+1).padStart(2,'0')&&Array.isArray(d.events)&&d.events.length<=80&&d.events.every(e=>exact(e,'title')&&txt(e.title,120)));
 }
 return false;
}
export function envelope(card,key,{now,reviewed=false,previousRevision=0,expiryMs=48*3600000}={}){
 if(!reviewed||card?.state!=='ready'||!Number.isFinite(now)||!Number.isFinite(card.asOf)||card.asOf>now||!Number.isSafeInteger(previousRevision)||previousRevision<0||previousRevision>=Number.MAX_SAFE_INTEGER)return null;
 const {scope}=card;
 const payload=scope==='today'?{date:card.date,cycle:card.cycle,rows:card.rows}:scope==='journal'?{date:card.date,entries:card.entries}:scope==='calendar'?{month:card.month,days:card.days}:null;
 if(!validatePayload(scope,key,payload)||!Number.isFinite(expiryMs)||expiryMs<=0||expiryMs>48*3600000)return null;
 const validUntil=Math.min(card.asOf+expiryMs,now+expiryMs);
 if(validUntil<=now)return null;
 return {schema:1,scope,key,revision:previousRevision+1,sourceAt:card.asOf,validUntil,payload:structuredClone(payload)};
}
export const keyFor=(s,now)=>s==='calendar'?hkDate(now).slice(0,7):hkDate(now);
