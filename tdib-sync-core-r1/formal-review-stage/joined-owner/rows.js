import {identity} from '../../imported-calendar-stage/adapter.js';
import {valid} from '../browser-runtime/scope.js';
export const streams=['lessons','journal','manual','imported'];
const project=(v,ks)=>Object.fromEntries(ks.map(k=>[k,v[k]]));
const sort=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
const bounded=(x,n)=>Array.isArray(x)&&x.length<=n;
// Explicit field projection. Never return the whole legacy PDF/plan/storage record.
export async function makeRows({plan,manual,term,pending}){
 if(pending!==0||plan?.schemaVersion!==17||plan.term!==term||!bounded(plan.daySubjects,6)||plan.daySubjects.length!==6||
   !plan.daySubjects.every(r=>bounded(r,8)&&r.length===8)||!bounded(plan.ninthSubjects,5)||plan.ninthSubjects.length<4||
   !bounded(plan.customCalendarEvents,1499)||!bounded(manual,1499)||!plan.lessonNotes||typeof plan.lessonNotes!=='object'||
   Array.isArray(plan.lessonNotes)||Object.keys(plan.lessonNotes).length>3000)throw Error('invalid or pending baseline');
 const rows=Object.fromEntries(streams.map(d=>[d,[]]));
 const seen=Object.fromEntries(streams.map(d=>[d,new Set()]));
 const add=(scope,id,value)=>{
  const row={id,value,revision:1};
  if(!valid(scope,row)||seen[scope].has(id)||rows[scope].length>=1499)throw Error('ambiguous or invalid record');
  seen[scope].add(id);rows[scope].push(row);
 };
 for(let i=0;i<6;i++)for(let j=0;j<8;j++)add('lessons','day'+(i+1)+'-slot'+(j+1),plan.daySubjects[i][j]);
 for(let i=0;i<4;i++)add('lessons','weekday'+(i+1)+'-slot9',plan.ninthSubjects[i]);
 for(const [id,value] of Object.entries(plan.lessonNotes))if(/^\d{4}-\d{2}-\d{2}-[0-8]-[ph]$/.test(id))add('journal',id,value);
 for(const x of manual)add('manual',x.id,project(x,['date','category','title']));
 for(const x of plan.customCalendarEvents){
  if(typeof x.title!=='string')throw Error('missing import title');
  const v={title:x.title.normalize('NFC').replace(/\s+/gu,' ').trim(),type:x.type,start:x.start,end:x.end||x.start};
  add('imported',await identity(v),v);
 }
 for(const s of streams)rows[s].sort(sort);
 return rows;
}
