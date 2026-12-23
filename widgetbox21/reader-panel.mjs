import {makeReader} from './reader.mjs';
import {makeRefreshLoop} from './refresh-loop.mjs';
export function mountReader({doc:document,api,db,auth,ownerId,scope,clock=Date.now}){
 const root=document.querySelector('#content'),heading=document.querySelector('#heading'),status=document.querySelector('#status');
 const names={today:'今日課表',journal:'教學日誌',calendar:'月曆'};
 if(!names[scope])throw Error('bad scope');
 heading.textContent=names[scope];const put=(tag,t,parent=root)=>{const e=document.createElement(tag);e.textContent=t;parent.append(e);return e;};
 const normalize=s=>{const data=s.data();return {data:data?{...data,...Object.fromEntries(['sourceAt','writtenAt','validUntil'].filter(k=>data[k]?.toMillis).map(k=>[k,data[k].toMillis()]))}:null,fromCache:s.metadata.fromCache,pending:s.metadata.hasPendingWrites}};
 const current=()=>auth.currentUser?.uid??null;
 const reader=makeReader({identity:current,clock,
  readGrant:async()=>normalize(await api.getDocFromServer(api.doc(db,'widgetSummaryV1',ownerId,'grants',current()))),
  readCard:async(s,k)=>normalize(await api.getDocFromServer(api.doc(db,'widgetSummaryV1',ownerId,'scopes',s,'dates',k))),
  paint:r=>{
   root.replaceChildren();status.textContent=r.state==='ready'?'已核對雲端':'未能讀取有效摘要';
   if(r.state!=='ready')return;
   const p=r.payload;
   if(r.scope==='today'){put('h3',p.date+' '+new Intl.DateTimeFormat('zh-HK',{weekday:'long',timeZone:'UTC'}).format(new Date(p.date+'T12:00:00Z'))+' '+p.cycle);const nonCycle=/(?:^|[・•])\s*(?:非循環日|非上課日|無循環日)(?=\s*(?:[・•]|$))/u.test(p.cycle);const rows=nonCycle?[]:p.rows;if(!rows.length){put('p',nonCycle?'今日非循環日，沒有常規課堂或當值。':'今日沒有可顯示的課堂或當值。');return;}const grid=put('div','');grid.className='two';const am=put('section','',grid),pm=put('section','',grid);put('h4','上午',am);put('h4','下午',pm);for(const row of rows){const target=/^1[2-9]:|^2[0-3]:/.test(row.time)?pm:am;const n=put('div',row.label+' '+row.time+' '+row.display,target);n.className='row';}}
   if(r.scope==='journal'){put('h3',p.date);for(const row of p.entries)put('p',row.period+'　'+row.group+' '+row.subject+'　'+row.summary);}
   if(r.scope==='calendar'){put('h3',p.month);const grid=put('div','');grid.className='calendar';const details=put('section','');const show=day=>{details.replaceChildren();put('h3',day.date+' 活動',details);for(const e of day.events)put('p',e.title,details);if(!day.events.length)put('p','沒有摘要活動',details);};const today=new Date(clock()+8*3600000).toISOString().slice(0,10);for(const label of ['一','二','三','四','五','六','日'])put('span',label,grid);const offset=(new Date(p.days[0].date+'T12:00:00Z').getUTCDay()+6)%7;for(let i=0;i<offset;i++)put('span','',grid);for(const day of p.days){const b=put('button',day.date.slice(-2)+(day.events.length?' •':''),grid);if(day.date===today)b.className='selected';b.onclick=()=>show(day);}show(p.days.find(d=>d.date===today)??p.days[0]);}
  }});
 const loop=makeRefreshLoop({reader,scope,clock});loop.start();
 const sub=auth.onAuthStateChanged?.(()=>loop.authChanged());
 const visibility=()=>loop.setVisible(!document.hidden);document.addEventListener('visibilitychange',visibility);
 return ()=>{sub?.();loop.stop();document.removeEventListener('visibilitychange',visibility)};
}
