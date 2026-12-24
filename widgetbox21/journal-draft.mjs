// Device-local only. Call for a verified owner backup, never obtain or send a full diary.
// Only the exact progress/homework slots attached to lessons for the 7-day window qualify.
// Free text can still contain personal details: NO default selection, mandatory owner review.
const isoDate=d=>typeof d==="string"&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const dateHK=ms=>{const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Hong_Kong",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(ms).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;};
const text=v=>typeof v==="string"?v.replace(/[\r\n\t ]+/g," ").trim():null;
const unsafe=v=>/[<>@\p{Cc}]/u.test(v)||/\d{8,}|(?:學生|同學|家長|姓名|個人資料|電話|地址|身分證|身份證|病歷)/u.test(v);
const splitLesson=lesson=>{
 const l=text(lesson);if(l===null||!l||l.length>50||unsafe(l))return null;
 const first=l.match(/^([1-6][A-Fa-f])\s*[：:／/・-]?\s*(.+)$/u);
 const last=l.match(/^(.+?)\s*[（(]([1-6][A-Fa-f])[）)]$/u);
 return first?{group:first[1].toUpperCase(),subject:first[2]}:last?{group:last[2].toUpperCase(),subject:last[1]}:{group:"—",subject:l};
};
export function makeLocalJournalDraft({snapshot,getDay,now=Date.now()}){
 const failed=()=>({ok:false,rows:[],held:0});
 if(!snapshot||typeof snapshot!=="object"||!Number.isFinite(now)||typeof getDay!=="function")return failed();
 const notes=snapshot.lessonNotes;
 if(!notes||typeof notes!=="object"||Array.isArray(notes))return failed();
 const start=dateHK(now);if(!isoDate(start))return failed();
 let rows=[],held=0;
 try{
  for(let offset=0;offset<7;offset++){
   const date=new Date(Date.parse(start)+offset*86400000).toISOString().slice(0,10);
   const lessons=getDay(date);if(!Array.isArray(lessons)||lessons.length>9)return failed();
   const seen=new Set();
   for(const lesson of lessons){
    const i=lesson?.periodIndex;
    if(lesson?.date!==date||!Number.isInteger(i)||i<0||i>8||lesson.period!==i+1||seen.has(i))return failed();seen.add(i);
    const get=kind=>{const key=date+"-"+i+"-"+kind;return Object.hasOwn(notes,key)?text(notes[key]):"";};
    const progress=get("p"),homework=get("h");
    if(progress===null||homework===null){held++;continue}
    if(!progress&&!homework)continue;
    const details=splitLesson(lesson.lesson);
    if(!details||unsafe(progress)||unsafe(homework)){held++;continue}
    const summary=[progress?"進度："+progress:"",homework?"家課："+homework:""].filter(Boolean).join("｜");
    if(summary.length>300){held++;continue}
    rows.push({date,period:"第 "+(i+1)+" 節",...details,widgetSummary:summary});
   }
  }
  return {ok:true,rows,held};
 }catch{return failed();}
}
export const draftFingerprint=d=>d?.ok===true?JSON.stringify([d.rows,d.held]):null;
