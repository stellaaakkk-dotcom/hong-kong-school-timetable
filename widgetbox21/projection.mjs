// Synthetic design prototype only. No I/O, authentication, database or production records.
// Rows come from the owner's already authenticated planner's visible, explicitly selected views.
// This allowlist is a client-side safeguard, NOT an access-control policy.
const dayMs=86400000;
const validDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const less=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
export const hkDate=ms=>new Date(ms+8*3600000).toISOString().slice(0,10);
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===keys.split(',').sort().join(',');
const daysOf=(from,to)=>{if(!validDay(from)||!validDay(to)||from>to)return [];let result=[];for(let t=Date.parse(from);t<=Date.parse(to);t+=dayMs){if(result.length>=31)return [];result.push(new Date(t).toISOString().slice(0,10))}return result};
const expose=row=>row?.includeInWidget===true&&row.private!==true&&row.hidden!==true&&row.deleted!==true&&row.visible!==false;
function unavailable(reason){return {state:'unavailable',reason};}
export function project(scope,input,{now,ownerApproved=false,targetDate}={}){
 if(!ownerApproved)return unavailable('not-enabled');
 if(!input||!Number.isFinite(now)||!Number.isFinite(input.confirmedAt)||input.confirmedAt>now||now-input.confirmedAt>48*3600000||!Number.isSafeInteger(input.revision)||input.revision<1)return unavailable('stale-or-unverified');
 const start=hkDate(now),today=targetDate??start;
 if(!validDay(today)||today<start||Date.parse(today)-Date.parse(start)>6*dayMs)return unavailable('outside-window');
 const month=today.slice(0,7),common={state:'ready',scope,revision:input.revision,asOf:input.confirmedAt};
 if(scope==='today'){
   const d=input.today;if(d?.date!==today||!less(d.cycle,112)||!Array.isArray(d.rows)||d.rows.length>30)return unavailable('missing-today');
   const rows=d.rows.filter(expose).map(r=>({label:r.label,time:r.time,display:r.display}));
   if(rows.some(r=>!less(r.label,30)||!less(r.time,40)||!less(r.display,180)))return unavailable('bad-row');
   return {...common,date:today,cycle:d.cycle,rows};
 }
 if(scope==='journal'){
   const j=input.journal;if(j?.date!==today||!Array.isArray(j.entries)||j.entries.length>40)return unavailable('missing-journal');
   // Only a separate, deliberately selected widget summary; never fall back to full diary notes.
   const entries=j.entries.filter(expose).map(r=>({period:r.period,subject:r.subject,group:r.group,summary:r.widgetSummary}));
   if(entries.some(r=>!less(r.period,30)||!less(r.subject,50)||!less(r.group,40)||!less(r.summary,300)))return unavailable('bad-summary');
   return {...common,date:today,entries};
 }
 if(scope==='calendar'){
   const c=input.calendar,from=month+'-01',to=new Date(Date.UTC(+month.slice(0,4),+month.slice(5,7),0)).toISOString().slice(0,10);
   if(c?.month!==month||c.coverageFrom!==from||c.coverageTo!==to||!Array.isArray(c.events)||c.events.length>400)return unavailable('incomplete-month');
   const events=c.events.filter(expose).map(r=>({start:r.start,end:r.end,title:r.title}));
   if(events.some(e=>!validDay(e.start)||!validDay(e.end)||e.start>e.end||e.end<from||e.start>to||!less(e.title,120)))return unavailable('bad-event');
   return {...common,month,days:daysOf(from,to).map(date=>({date,events:events.filter(e=>e.start<=date&&date<=e.end).map(e=>({title:e.title}))}))};
 }
 return unavailable('bad-scope');
}
