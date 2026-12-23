// Adapter for the original planner's existing local preview functions. No network/storage/DOM.
// It must be injected only into the planner's own authenticated view after explicit enablement.
// Original functions are provided as dependencies; no direct full cloud backup read.
import {hkDate,project} from './projection.mjs';
const flags=['showHolidays','showSpecialEvents','showReligiousEvents','showHomeroomEvents'];
const allowed=['schemaVersion','dayMode','daySubjects','ninthSubjects','dayDuty','secondBreakDuty','dismissalDuty','selectedPrepGroups',...flags];
const types={'holiday':'showHolidays','special':'showSpecialEvents','religious':'showReligiousEvents','homeroom':'showHomeroomEvents'};
const dateok=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const safeText=s=>typeof s==='string'&&s.trim()&&s.length<=120&&!/[<>@\p{Cc}]/u.test(s);
const allowedRow=label=>/^(?:第 [1-9] 節|課前當值（7:(?:25|40)開始）|早會／閱讀會|小息[（(][一二][）)]|午膳[（(][上下]更[）)]|放學當值)$/u.test(label);
const available=e=>e?.hidden!==true&&e?.private!==true&&e?.deleted!==true&&e?.visible!==false;
export function createPlannerBridge({sanitized,directPreview,report,eventsForDate}){
 return function prepare({viewState,reviewedJournal=[],reviewedCalendar=[],now,confirmedAt,revision,ownerApproved=false,targetDate}){
  if(!ownerApproved||!viewState||!Number.isFinite(now)||!Number.isFinite(confirmedAt))return {state:'unavailable'};
  let input={confirmedAt,revision};
  const start=hkDate(now),date=targetDate??start;if(!dateok(date)||date<start||Date.parse(date)-Date.parse(start)>6*86400000)return {state:'unavailable'};const month=date.slice(0,7),[y,m]=month.split('-').map(Number),first=month+'-01',last=month+'-'+String(new Date(Date.UTC(y,m,0)).getUTCDate());
  try{
   const fields=Object.fromEntries(allowed.filter(k=>Object.hasOwn(viewState,k)).map(k=>[k,viewState[k]]));
   // Explicitly do NOT pass lessonNotes, pupil data, calendar notes or the full owner state.
   const {config}=sanitized({payload:JSON.stringify(fields),updatedAt:new Date(confirmedAt).toISOString()},[date]);
   const day=report(directPreview(config,[date],false),[],[date],1).byDay[0];
   // A non-cycle day has no recurring timetable or weekly duty slots (special calendar activities remain separate).
   const nonCycle=/(?:^|[・•])\s*(?:非循環日|非上課日|無循環日)(?=\s*(?:[・•]|$))/u.test(day.badge);
   input.today={date,cycle:day.badge,rows:nonCycle?[]:day.items.filter(([label])=>allowedRow(label)).map(([label,time,display])=>({label,time,display,includeInWidget:true}))};
   // Journal selection is an independent reviewed summary. It does not import free-form diary fields.
   input.journal={date,entries:reviewedJournal.filter(e=>e.date===date&&available(e)).map(e=>({includeInWidget:e.includeInWidget===true,period:e.period,group:e.group,subject:e.subject,widgetSummary:e.widgetSummary}))};
   // Standard visible school calendar is reused; mixed custom/imported/activity records are explicit
   // reviewed candidates, not copied from the original notes. Duplicate titles/date spans deduped.
   const byKey=new Map();
   const put=e=>{const end=e.end??e.start;if(!dateok(e.start)||!dateok(end)||e.start>end||end<first||e.start>last||!safeText(e.title))return;const key=JSON.stringify([e.start,end,e.title]);byKey.set(key,{start:e.start,end,title:e.title,includeInWidget:true});};
   for(let day=1,end=+last.slice(-2);day<=end;day++){
    const d=month+'-'+String(day).padStart(2,'0');
    // Original eventsForDate gets standard events only plus deleted-default keys; no private payload.
    for(const e of eventsForDate(d,[],Array.isArray(viewState.deletedDefaultEventKeys)?viewState.deletedDefaultEventKeys:[])){
      if(available(e)&&types[e.type]&&viewState[types[e.type]]!==false)put(e);
    }
   }
   for(const e of reviewedCalendar)if(available(e)&&e.includeInWidget===true&&(!types[e.type]||viewState[types[e.type]]!==false))put(e);
   input.calendar={month,coverageFrom:first,coverageTo:last,events:[...byKey.values()]};
  }catch{return {state:'unavailable'};}
  return {state:'ready',cards:Object.fromEntries(['today','journal','calendar'].map(s=>[s,project(s,input,{now,ownerApproved,targetDate:date})]))};
 };
}

// Publish prepared date-specific cards after a single review. No data reads/writes here.
// At month boundary include both months once; every date is selected by Hong Kong date.
export function rollingCandidates(prepare,args){
 const first=hkDate(args.now),cards=[],failed=[],months=new Set();
 for(let i=0;i<7;i++){
  const date=new Date(Date.parse(first)+i*86400000).toISOString().slice(0,10);
  const p=prepare({...args,targetDate:date});
  if(p.state!=='ready'){failed.push(date);continue;}
  for(const scope of ['today','journal','calendar']){
   const key=scope==='calendar'?date.slice(0,7):date;
   if(scope==='calendar'&&months.has(key))continue;
   const card=p.cards[scope];
   if(card.state!=='ready'){failed.push(scope+':'+key);continue;}
   if(scope==='calendar')months.add(key);
   cards.push({scope,key,card});
  }
 }
 return {cards,failed};
}
