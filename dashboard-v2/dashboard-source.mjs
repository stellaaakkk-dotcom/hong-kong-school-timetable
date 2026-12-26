// Pure local dashboard adapter. No writes, inventory exports or cloud reads.
const fields=['schemaVersion','dayMode','daySubjects','ninthSubjects','dayDuty','secondBreakDuty','dismissalDuty','selectedPrepGroups','showHolidays','showSpecialEvents','showReligiousEvents','showHomeroomEvents','deletedDefaultEventKeys'];
const flag={holiday:'showHolidays',special:'showSpecialEvents',religious:'showReligiousEvents',homeroom:'showHomeroomEvents'};
const safe=(v,n=120)=>typeof v==='string'&&v.trim()&&v.length<=n&&!/[<>@\p{Cc}]/u.test(v);
const iso=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export const hkDate=now=>new Date(now+8*3600000).toISOString().slice(0,10);
export const hkTime=now=>new Date(now+8*3600000).toISOString().slice(11,16);
export const nextDate=(date,n)=>new Date(Date.parse(date+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const nonCycle=badge=>/(?:^|[・•])\s*(?:非循環日|非上課日|無循環日)(?=\s*(?:[・•]|$))/u.test(badge);
const available=e=>e&&e.hidden!==true&&e.private!==true&&e.deleted!==true&&e.visible!==false;
const period=label=>/^第\s*([1-9])\s*節$/u.exec(label);
const duty=label=>/^(?:課前當值（7:(?:25|40)開始）|早會／閱讀會|小息[（(][一二][）)]|午膳[（(][上下]更[）)]|放學當值)$/u.test(label);
export const min=t=>{const a=/^(\d{1,2}):([0-5]\d)$/.exec(t);return a&&+a[1]<24?+a[1]*60+ +a[2]:null};
function normalTime(text){
 const m=/^(\d{1,2}:[0-5]\d)[–-](\d{1,2}:[0-5]\d)$/u.exec(text);
 if(m&&min(m[1])!==null&&min(m[2])!==null&&min(m[2])>min(m[1]))return {start:m[1].padStart(5,'0'),end:m[2].padStart(5,'0'),time:text};
 const start=/^(\d{1,2}:[0-5]\d)(?:[／/]\d{1,2}:[0-5]\d)?起$/u.exec(text);
 if(start&&min(start[1])!==null)return {start:start[1].padStart(5,'0'),end:null,time:text};
 return null;
}
export function localDashboard({snapshot,apis,getDay,records,activityLogs=[],activityVisible=true,now=Date.now()}){
 const date=hkDate(now),time=hkTime(now),dates=Array.from({length:7},(_,i)=>nextDate(date,i));
 const unavailable=()=>({date,time,cycle:'未核對',verified:false,nonCycle:false,rows:[],homework:null,journal:null,events:[],held:0});
 if(!snapshot||typeof snapshot!=='object'||!apis?.sanitized||!apis?.directPreview||!apis?.report||!apis?.eventsForDate)return unavailable();
 try{
  const input=Object.fromEntries(fields.filter(k=>Object.hasOwn(snapshot,k)).map(k=>[k,snapshot[k]]));
  // Existing signed-off local projection validates schedule and cycle; never call cloud.
  const source=apis.sanitized({payload:JSON.stringify(input),updatedAt:new Date(now).toISOString()},dates);
  const projected=apis.report(apis.directPreview(source.config,dates,false),[],dates,7);
  const today=projected.byDay[0];if(today?.date!==date||!safe(today.badge,112))return unavailable();
  const off=nonCycle(today.badge);
  // A positive source cycle label is mandatory before interpreting empty lessons.
  if(!off&&!/循環周\s+[AB]\s+Day\s+[1-6]/u.test(today.badge))return unavailable();
  const rows=[];let held=0;const periods=new Set();
  if(!off)for(const item of today.items){
   if(!Array.isArray(item)||item.length!==3) {held++;continue}
   const [label,t,display]=item,p=period(label),dt=normalTime(t);
   if(!dt||!safe(display,55)||(!p&&!duty(label))||display.endsWith('資料待核對')){held++;continue}
   if(p){if(periods.has(+p[1])){held++;continue;}periods.add(+p[1]);rows.push({id:'p'+p[1],type:'lesson',period:label,periodIndex:+p[1]-1,label:display,...dt,recorded:null});}
   else rows.push({id:'d'+rows.length,type:'duty',label:label,place:display,...dt});
  }
  rows.sort((a,b)=>min(a.start)-min(b.start));
  let journal=null;
  if(off)journal={done:0,total:0};
  else if(typeof getDay==='function'&&snapshot.lessonNotes&&typeof snapshot.lessonNotes==='object'&&!Array.isArray(snapshot.lessonNotes)){
   const lessons=getDay(date);if(Array.isArray(lessons)&&lessons.length<=9){
    const byPeriod=new Map();let valid=true;
    for(const l of lessons){if(l.date!==date||!Number.isInteger(l.periodIndex)||l.periodIndex<0||l.periodIndex>8||byPeriod.has(l.periodIndex)){valid=false;break}
     const p=snapshot.lessonNotes[date+'-'+l.periodIndex+'-p'],h=snapshot.lessonNotes[date+'-'+l.periodIndex+'-h'];
     // Count only nonempty progress/homework slots; never return text, notes or student data.
     if((p!=null&&typeof p!=='string')||(h!=null&&typeof h!=='string')){valid=false;break}
     byPeriod.set(l.periodIndex,Boolean(p?.trim()||h?.trim()));
    }
    const actual=rows.filter(r=>r.type==='lesson');
    if(valid&&actual.length===byPeriod.size&&actual.every(r=>byPeriod.has(r.periodIndex))){for(const r of actual)r.recorded=byPeriod.get(r.periodIndex);journal={done:[...byPeriod.values()].filter(Boolean).length,total:byPeriod.size};}
   }
  }
  let homework=null;
  if(Array.isArray(records)&&records.length<=10000){
   const counts=new Map();
   for(const r of records){
    const dateRef=r?.dueDate||r?.deadlineDate||r?.issueDate||'';
    if(r?.followupArchived===true||!Array.isArray(r?.missing)||(dateRef&&(!iso(dateRef)||dateRef>date)))continue;
    const c=/^[1-6][A-F]$/i.test(r.className||'')?r.className.toUpperCase():'其他';
    const num=Math.max(1,Math.min(60,Number(r.studentCount)||30));
    const count=new Set(r.missing.map(Number).filter(x=>Number.isInteger(x)&&x>=1&&x<=num)).size;
    if(count)counts.set(c,(counts.get(c)||0)+count);
   }
   homework=[...counts].sort((a,b)=>a[0].localeCompare(b[0])).map(([cls,count])=>({class:cls,count}));
  }
  const manual=(Array.isArray(snapshot.customCalendarEvents)?snapshot.customCalendarEvents:[]).filter(e=>available(e)&&iso(e.start)&&iso(e.end??e.start)&&e.start<=(e.end??e.start)&&safe(e.title)&&flag[e.type]).map(e=>({start:e.start,end:e.end??e.start,title:e.title,type:e.type}));
  const deleted=Array.isArray(snapshot.deletedDefaultEventKeys)?snapshot.deletedDefaultEventKeys.filter(x=>safe(x,180)):[];
  let events=[],guard=new Set();
  const add=(d,title)=>{if(!dates.includes(d)||!safe(title))return;let key=d+'\u0000'+title;if(guard.has(key))return;guard.add(key);events.push({date:d,title,time:null})};
  for(const d of dates){
   const es=apis.eventsForDate(d,manual,deleted);
   if(!Array.isArray(es))throw Error('calendar');
   for(const e of es)if(available(e)&&flag[e.type]&&snapshot[flag[e.type]]!==false)add(d,e.title);
  }
  if(activityVisible&&Array.isArray(activityLogs))for(const e of activityLogs)if(available(e)&&iso(e.date))add(e.date,e.title);
  events.sort((a,b)=>a.date.localeCompare(b.date));
  return {date,time,cycle:today.badge,verified:true,nonCycle:off,rows,homework,journal,events,held:held+Number(projected.held||0)};
 }catch{return unavailable()}
}
export function parseHkoForecast(x,date,now){
 if(!iso(date)||!x||!Array.isArray(x.weatherForecast)||!Number.isFinite(Date.parse(x.updateTime)))return null;
 const ms=Date.parse(x.updateTime);if(ms>now+5*60000||now-ms>48*3600000)return null;
 const r=x.weatherForecast.find(e=>e.forecastDate===date.replaceAll('-',''));
 const lo=r?.forecastMintemp?.value,hi=r?.forecastMaxtemp?.value;
 if(!Number.isFinite(lo)||!Number.isFinite(hi)||lo>hi||lo< -10||hi>50||!safe(r?.forecastWeather,180))return null;
 return {temp:lo+'–'+hi+'°',text:r.forecastWeather,updatedAt:x.updateTime,source:'香港天文台'};
}

// Local area forecast covers the remaining part of today, even when FND starts tomorrow.
export function parseHkoLocalForecast(x,date,now){
 if(!iso(date)||date!==hkDate(now)||!x||!Number.isFinite(Date.parse(x.updateTime)))return null;
 const ms=Date.parse(x.updateTime);
 if(hkDate(ms)!==date||ms>now+5*60000||now-ms>24*3600000)return null;
 const period=typeof x.forecastPeriod==='string'?x.forecastPeriod.trim():'';
 const todayPeriod=period.split(/明日|明天|翌日|後日/u)[0];
 if(!safe(period,80)||!/(?:今日|今天|今早|上午|下午|今晚|今夜|今晨|午夜前|早上|黃昏|晚間|本日)/u.test(todayPeriod)||!safe(x.forecastDesc,600))return null;
 return {temp:null,text:x.forecastDesc,period,updatedAt:x.updateTime,source:'香港天文台'};
}
// A missing or failed daily-range response is not a forecast for a different date.
export async function fetchHkoToday(fetchWeather,date,now,stillCurrent=()=>true){
 const url='https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=';
 const read=async(type,parse)=>{
  try{
   const response=await fetchWeather(url+type+'&lang=tc',{method:'GET',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
   if(!response.ok)return null;
   return parse(await response.json(),date,now());
  }catch{return null}
 };
 const daily=await read('fnd',parseHkoForecast);
 if(!stillCurrent())return null;
 if(daily)return daily;
 return await read('flw',parseHkoLocalForecast);
}

// Public HKO automatic weather stations. Manual choice only; no geolocation.
export const HKO_STATIONS=Object.freeze(['香港天文台','京士柏','黃竹坑','打鼓嶺','流浮山','大埔','沙田','屯門','將軍澳','西貢','長洲','赤鱲角','青衣','石崗','荃灣可觀','荃灣城門谷','香港公園','筲箕灣','九龍城','跑馬地','黃大仙','赤柱','觀塘','深水埗','啟德跑道公園','元朗公園','大美督']);
export function validHkoStation(value){return HKO_STATIONS.includes(value)?value:'香港天文台'}
export function hkoObservationFresh(obs,now){const m=Date.parse(obs?.recordTime);return Number.isFinite(m)&&m<=now+5*60000&&now-m<=90*60000}
export function parseHkoObservation(x,now){
 const t=x?.temperature;
 if(!t||!Array.isArray(t.data)||!hkoObservationFresh(t,now))return null;
 const rows=new Map(),duplicates=new Set();
 for(const row of t.data.slice(0,200)){
  if(!HKO_STATIONS.includes(row?.place))continue;
  if(rows.has(row.place)){duplicates.add(row.place);continue}
  if(row.unit!=='C'||!Number.isFinite(row.value)||row.value< -10||row.value>50)continue;
  rows.set(row.place,row.value)
 }
 duplicates.forEach(key=>rows.delete(key));
 if(!rows.size)return null;
 return {rows,recordTime:t.recordTime}
}
export async function fetchHkoObservation(fetchWeather,now){
 try{
  const response=await fetchWeather('https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread&lang=tc',{method:'GET',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
  return response.ok?parseHkoObservation(await response.json(),now()):null
 }catch{return null}
}
