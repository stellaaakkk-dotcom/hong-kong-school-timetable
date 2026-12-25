import {css,markup} from './dashboard-template.mjs';
import {localDashboard,parseHkoForecast,hkDate,min} from './dashboard-source.mjs';
const WEATHER='https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=fnd&lang=tc';
export function installDashboard({apis,win=window,clock=Date.now,fetchWeather=win.fetch?.bind(win)}={}){
 const doc=win.document,bar=doc.querySelector('.tdib-preview-launcher');
 if(!bar||doc.getElementById('hiyori-dashboard-launch'))return null;
 const make=(tag,cls,txt)=>{const a=doc.createElement(tag);if(cls)a.className=cls;if(txt!==undefined)a.textContent=txt;return a};
 const launch=make('button','','首頁 Dashboard');launch.type='button';launch.id='hiyori-dashboard-launch';bar.prepend(launch);
 const outer=make('dialog');outer.id='hiyori-dashboard-shell';
 outer.setAttribute('aria-label','日和教師 Dashboard');outer.style.cssText='position:fixed;inset:0;width:100vw;height:100dvh;max-width:none;max-height:none;padding:0;margin:0;border:0;background:transparent;overflow:hidden';
 const host=make('div');host.id='hiyori-dashboard-root';host.hidden=true;outer.append(host);doc.body.append(outer);
 const root=host.attachShadow({mode:'open'}); // Fixed isolated CSS; no changes to original React root.
 const style=make('style');style.textContent=css;root.append(style);
 const template=make('template');template.innerHTML=markup;root.append(template.content.cloneNode(true));
 const $=s=>root.querySelector(s),$$=s=>Array.from(root.querySelectorAll(s));
 const auth=()=>{try{const u=win.firebase?.auth?.().currentUser;if(win.__firebaseAuthResolved!==true||!u?.uid||!u.emailVerified||!u.providerData?.some(x=>x.providerId==='google.com')||u.uid!==win.__firebaseAuthUser?.uid)return null;return u.uid}catch{return null}};
 let token=0,owner=null,model=null,timer=null,weather=null,weatherAt=0,weatherDate=null,weatherPending=false,oldOverflow='';
 let shown=false;
 const dialog=$('#detail'),title=$('#detailTitle'),content=$('#detailContent');
 const clear=()=>{model=null;weather=null;weatherAt=0;weatherDate=null;weatherPending=false;content.replaceChildren();if(dialog.open)dialog.close();$('#scheduleList').replaceChildren();$('#eventsList').replaceChildren();for(const b of $$('.tile')){b.querySelector('strong').textContent='—';b.querySelector('small').textContent='尚未核對'}$('#count').textContent='—';$('#nextDuty').textContent='—';$('.date').textContent='尚未核對';$('.hello .smallcap').textContent='尚未核對';$('.hello h1').textContent='教師手帳';$('.hello p').textContent='本機資料未核對';$('#dashboardState').textContent='本機資料未核對';$('.meter i').style.width='0%'};
 function close(){token++;owner=null;shown=false;clear();host.hidden=true;if(outer.open)outer.close();if(timer!=null){win.clearInterval(timer);timer=null}doc.documentElement.style.overflow=oldOverflow;launch.focus()}
 function current(){return shown&&owner!==null&&owner===auth()}
 function tile(name,heading,value,sub){const t=$('.tile[data-page="'+name+'"]');t.querySelector('h2').textContent=heading;t.querySelector('strong').textContent=value;t.querySelector('small').textContent=sub}
 const status=(r,n)=>r.end&&min(r.end)<=n?'done':min(r.start)<=n?(r.end?'current':'started'):'future';
 const dateLabel=iso=>{const d=new Date(iso+'T00:00:00Z');return (d.getUTCMonth()+1)+'月'+d.getUTCDate()+'日 · 星期'+'日一二三四五六'[d.getUTCDay()]};
 const shortDate=iso=>iso.slice(8,10)+'/'+iso.slice(5,7);
 const duration=m=>m>=60?Math.floor(m/60)+' 小時'+(m%60?' '+m%60+' 分鐘':''):m+' 分鐘';
 function render(){
  const m=model;if(!m||!m.verified){clear();$('#dashboardState').textContent='尚未核對本機課表；沒有套用假資料。';$('#scheduleList').append(make('p','dash-empty','未取得有效資料。'));return}
  const n=min(m.time),lessons=m.rows.filter(r=>r.type==='lesson'),done=lessons.filter(r=>status(r,n)==='done').length,live=lessons.find(r=>status(r,n)==='current'),next=lessons.find(r=>status(r,n)==='future'),chosen=live||next;
  $('.date').textContent=dateLabel(m.date);$('.hello .smallcap').textContent=m.cycle;
  $('.hello h1').textContent=m.nonCycle?'今日非循環日':n<720?'早晨，Kate！':'下午好，Kate！';
  $('.hello p').textContent=m.nonCycle?'沒有常規課堂／當值。':'所有今日事項，一眼掌握。';
  $('#dashboardState').textContent='本機課表 · 香港時間 '+m.time+(m.held?' · 有 '+m.held+' 項待核對':'');
  if(m.nonCycle){tile('next','今日課表','非循環日','沒有常規課堂／當值');$('#count').textContent='非循環日'}
  else if(chosen){tile('next',live?'目前課堂':'下一堂課',chosen.label,chosen.time+' · '+chosen.period);$('#count').textContent=live?'尚餘 '+duration(Math.max(0,min(live.end)-n)):duration(Math.max(0,min(chosen.start)-n))+'後'}
  else if(m.held){tile('next','下一堂課','—','部分資料待核對');$('#count').textContent='待核對'}
  else {tile('next','今日課表',lessons.length?'課堂已結束':'今日沒有課堂','已核對本機課表');$('#count').textContent='完成'}
  tile('schedule','今日課堂',m.nonCycle?'—':done+' / '+lessons.length,m.nonCycle?'非循環日':m.held?'已完成 · 部分待核對':'已完成');
  $('.meter i').style.width=lessons.length?100*done/lessons.length+'%':'0%';
  tile('homework','功課追收',m.homework?m.homework.reduce((a,x)=>a+x.count,0)+' 人次':'—',m.homework?'到期尚未補交':'未核對追收');
  tile('journal','教學日誌',m.nonCycle?'—':m.journal?m.journal.done+' / '+m.journal.total:'—',m.nonCycle?'非循環日':m.journal?'已填寫':'未核對');
  const wx=weather?.date===m.date?weather:null;tile('weather','香港天氣',wx?.temp||'—',wx?.text||'未取得今日預報');
  const duties=m.rows.filter(r=>r.type==='duty');
  const duty=duties.find(r=>status(r,n)==='current'||status(r,n)==='future');
  $('#nextDuty').textContent=m.nonCycle?'無常規當值':duty?duty.time+' '+duty.label:m.held?'留意待核對事項':'今日沒有下一項常規當值';
  function row(r){
   const b=make('button','lesson'+(r.type==='duty'?' duty':'')+(r===chosen?' active':''));
   const labels=make('span','',r.label);labels.append(make('span','subline',r.type==='lesson'?r.period+' · '+r.time:r.place+' · '+r.time));
   b.append(make('time','',r.start),labels,make('span','status',status(r,n)==='current'?'進行中':r===next?'下一堂':'待進行'));
   b.onclick=()=>navigate('today');return b;
  }
  const sl=$('#scheduleList');sl.replaceChildren();
  if(m.nonCycle)sl.append(make('p','dash-empty','今日非循環日，沒有常規課堂或當值。'));
  else{const rest=m.rows.filter(r=>['current','future'].includes(status(r,n))).slice(0,5);
   rest.forEach(r=>sl.append(row(r)));if(!rest.length)sl.append(make('p','dash-empty',m.held?'部分課堂／當值待核對。':'今日沒有下一項課堂或當值。'))}
  const ev=$('#eventsList');ev.replaceChildren();
  for(const e of m.events){const b=make('button','lesson');b.append(make('time','',shortDate(e.date)),make('span','',e.title),make('span','period',e.time||'月曆'));b.onclick=()=>navigate('calendar');ev.append(b)}
  if(!m.events.length)ev.append(make('p','dash-empty','未來七日沒有可顯示活動。'));
 }
 function readLocal(){
  if(!current()){close();return}
  try{
   const raw=win.localStorage.getItem('hk-school-planner-v3');if(!raw||raw.length>900000)throw Error('local absent');
   const p=JSON.parse(raw);
   const v=JSON.parse(win.localStorage.getItem('hk-school-calendar-tag-visibility-v1')||'{}');
   const logs=JSON.parse(win.localStorage.getItem('hk-school-calendar-activity-logs-v1')||'[]');
   // The existing tracker exposes this local state; only aggregates enter the view model.
   const records=win.__submissionTrackerAPI?.getRecords?.()??null;
   const candidate=localDashboard({snapshot:p,apis,getDay:date=>win.__HK_GET_JOURNAL_DAY(date),records,activityLogs:logs,activityVisible:v.activities!==false,now:clock()});
   if(!current()){close();return}model=candidate;render();void updateWeather()
  }catch{clear();$('#dashboardState').textContent='本機資料格式未核對；未有顯示舊資料。'}
 }
 async function updateWeather(){
  if(!fetchWeather||!current()||!model?.verified)return;
  const day=model.date;if(weatherDate===day&&clock()-weatherAt<30*60000||weatherPending)return;
  const pin=token;weatherPending=true;weatherDate=day;weatherAt=clock();if(weather&&weather.date!==day)weather=null;
  try{
   // Public forecast only: no user identifier, location, timetable, cookies or referrer.
   const response=await fetchWeather(WEATHER,{method:'GET',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
   if(!response.ok)throw Error('forecast unavailable');const parsed=parseHkoForecast(await response.json(),day,clock());
   if(current()&&token===pin&&model?.date===day){weather=parsed?{...parsed,date:day}:null;render()}
  }catch{if(current()&&token===pin){weather=null;render()}}
  finally{if(token===pin)weatherPending=false}
 }
 function navigate(page){
  const labels={master:'1. 總課表',today:'4. 今日課表',calendar:'2. 校務月曆',journal:'3. 循環周教學日誌'};
  if(page==='home'){if(dialog.open)dialog.close();host.scrollTop=0;readLocal();return}
  if(page==='homework'){const api=win.__submissionTrackerAPI;close();if(typeof api?.open==='function')api.open();return}
  if(page==='more'){
   title.textContent='更多功能';content.replaceChildren();
   for(const [label,p] of [['總課表','master'],['功課追收','homework'],['原有課表及設定','return']]){const b=make('button','morebutton',label);b.type='button';b.onclick=()=>p==='return'?close():navigate(p);content.append(b)}
   if(!dialog.open)dialog.showModal();return
  }
  if(page==='weather'){
   title.textContent='香港天氣';content.replaceChildren(make('p','',weather?weather.temp+' · '+weather.text:'未取得今日天氣預報。'),make('p','',weather?'來源：香港天文台 · '+weather.updatedAt:'只會使用今日有效預報，不代入其他日期。'));if(!dialog.open)dialog.showModal();return
  }
  const target=labels[page==='schedule'||page==='next'?'today':page];const button=Array.from(doc.querySelectorAll('.main-tabs button')).find(b=>b.textContent.trim().replace(/循環週/g,'循環周')===target);
  close();button?.click(); // If original tab is not mounted, close safely; no synthetic edit.
 }
 $$('.nav button,[data-page]').forEach(b=>b.onclick=()=>navigate(b.dataset.page));
 $('#close').onclick=()=>dialog.close();$('#dashboardClose').onclick=close;
 const themes=$$('[data-theme-choice]'),validThemes=themes.map(b=>b.dataset.themeChoice);
 function theme(name,save){if(!validThemes.includes(name))name='purple';host.dataset.theme=name;themes.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.themeChoice===name)));if(save)try{win.localStorage.setItem('hk-hiyori-dashboard-theme-v1',name)}catch{}}
 themes.forEach(b=>b.onclick=()=>theme(b.dataset.themeChoice,true));
 function open(){
  if(shown)return;
  token++;owner=auth();shown=true;oldOverflow=doc.documentElement.style.overflow;doc.documentElement.style.overflow='hidden';host.hidden=false;outer.showModal();host.scrollTop=0;clear();
  let chosen='purple';try{chosen=win.localStorage.getItem('hk-hiyori-dashboard-theme-v1')||'purple'}catch{}theme(chosen,false);
  if(!owner){$('#dashboardState').textContent='請先用原課表登入帳戶；未有讀取本機資料。';return}
  readLocal();timer=win.setInterval(()=>{if(shown&&!doc.hidden)readLocal()},30000);
 }
 launch.onclick=open;
 outer.addEventListener('cancel',e=>{e.preventDefault();if(dialog.open)dialog.close();else close()});
 win.addEventListener('firebase-auth-state',()=>{if(shown)close()});
 win.addEventListener('pagehide',()=>{if(shown)close()});
 doc.addEventListener('visibilitychange',()=>{if(shown){if(doc.hidden)close();else if(current())readLocal()}});
 doc.addEventListener('keydown',e=>{if(shown&&e.key==='Escape'&&!dialog.open)close()});
 return {open,close}; // No auto open or publish — explicit entry only.
}
