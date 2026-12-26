import {css,markup} from './dashboard-template.mjs';
import {localDashboard,fetchHkoToday,fetchHkoObservation,HKO_STATIONS,validHkoStation,hkoObservationFresh,hkDate,hkTime,min} from './dashboard-source.mjs?v=weatherdistrict1';
export function installDashboard({apis,win=window,clock=Date.now,fetchWeather=win.fetch?.bind(win)}={}){
 const doc=win.document,bar=doc.querySelector('.tdib-preview-launcher');
 if(!bar||doc.getElementById('hiyori-dashboard-launch'))return null;
 const make=(tag,cls,txt)=>{const a=doc.createElement(tag);if(cls)a.className=cls;if(txt!==undefined)a.textContent=txt;return a};
 if(new URL(win.location.href).searchParams.has('print'))return null;
 const appRoot=doc.getElementById('root');
 const top=appRoot?.querySelector('.topbar');
 if(!top||!appRoot.querySelector('.workspace')||doc.getElementById('hiyori-home'))return null;
 const link=make('link');link.rel='stylesheet';link.href=new URL('./unified.css?v=1',import.meta.url);doc.head.append(link);
 const host=make('div');host.id='hiyori-home';host.hidden=true;
 const root=host.attachShadow({mode:'open'});
 const style=make('style');style.textContent=css+'\n:host{position:static;inset:auto;overflow:visible;z-index:auto;background:transparent}.app{min-height:0;padding-bottom:24px}.nav,#dashboardClose,.theme-selector{display:none!important}.dash-body{background:transparent}';root.append(style);
 const template=make('template');template.innerHTML=markup;root.append(template.content.cloneNode(true));
 const $=s=>root.querySelector(s),$$=s=>Array.from(root.querySelectorAll(s));
 const nav=$('.nav').cloneNode(true);nav.id='hiyori-nav';doc.body.append(nav);
 // The launcher is an ordinary pre-existing DOM node, not a React child. Keep its actual preview handlers.
 appRoot.after(bar,host);
 const placeStatus=()=>{const stack=doc.getElementById('pe-status-stack');if(stack&&stack.parentElement!==bar)bar.prepend(stack)};placeStatus();
 const statusObserver=new MutationObserver(placeStatus);statusObserver.observe(doc.body,{childList:true});
 // Single disclosure for cloud controls. Keep the existing React account button and preview handlers intact.
 bar.id='hiyori-cloud-preview';
 const cloudControl=make('div','hiyori-cloud-control');cloudControl.id='hiyori-cloud-control';cloudControl.hidden=true;
 const cloudButton=make('button','hiyori-cloud-button');cloudButton.type='button';cloudButton.setAttribute('aria-expanded','false');cloudButton.setAttribute('aria-controls',bar.id);
 const cloudText=make('span','','雲端登入及儲存');const cloudArrow=make('span','hiyori-disclosure-arrow','⌄');cloudArrow.setAttribute('aria-hidden','true');
 cloudButton.append(cloudText,cloudArrow);cloudControl.append(cloudButton);appRoot.before(cloudControl);
 // Reader controls are a non-React sibling. They proxy only existing controls; the entire original settings panel stays mounted.
 const reader=make('div','hiyori-reader-tools');reader.id='hiyori-reader-tools';reader.hidden=true;reader.setAttribute('role','toolbar');reader.setAttribute('aria-label','閱讀頁工具');
 const quick=make('div','hiyori-reader-quick');
 const settings=make('button','hiyori-reader-settings');settings.type='button';settings.setAttribute('aria-expanded','false');
 reader.append(quick,settings);appRoot.before(reader);
 let cloudOpen=false,settingsOpen=false;
 const isReader=name=>['today','journal','calendar','master'].includes(name);
 const setCloud=open=>{cloudOpen=!!open;doc.documentElement.dataset.hiyoriCloud=cloudOpen?'open':'closed';cloudButton.setAttribute('aria-expanded',String(cloudOpen));cloudArrow.textContent=cloudOpen?'⌃':'⌄'};
 const setSettings=open=>{settingsOpen=!!open;doc.documentElement.dataset.hiyoriSettings=settingsOpen?'open':'closed';settings.setAttribute('aria-expanded',String(settingsOpen));settings.textContent=settingsOpen?'✓ 收起設定':'設定';};
 cloudButton.onclick=()=>setCloud(!cloudOpen);
 settings.onclick=()=>{setSettings(!settingsOpen);win.scrollTo({top:0,behavior:'instant'})};
 const proxy=(label,selector,which,aria)=>{const b=make('button','hiyori-reader-action',label);b.type='button';if(aria)b.setAttribute('aria-label',aria);
  b.onclick=()=>{const controls=appRoot.querySelectorAll(selector);const original=controls[which||0];if(original&&!original.disabled)original.click()};quick.append(b)};
 function readerTools(name){
  quick.replaceChildren();
  if(name==='today'){
    proxy('‹','.today-date-nav button',0,'上一日');proxy('今日','.today-date-actions button:not(.display)',0,'返回今日');proxy('›','.today-date-nav button',1,'下一日');
    proxy('全屏','.today-date-actions button.display',0,'全屏顯示');
  }else if(name==='journal'){
    proxy('‹ 上週','.week-nav button',0,'上一星期');proxy('下週 ›','.week-nav button',1,'下一星期');
  }else if(name==='calendar'){proxy('本月','.current-month-button',0,'返回本月')}else if(name==='master'){const b=make('button','hiyori-reader-action','‹ 更多');b.type='button';b.onclick=()=>navigate('more');quick.append(b)}
  const panel=appRoot.querySelector('.workspace > .panel');if(panel){panel.id='hiyori-page-settings';settings.setAttribute('aria-controls',panel.id)}
 }
 setCloud(false);setSettings(false);

 const more=make('main','hiyori-more');more.id='hiyori-more';more.hidden=true;host.after(more);
 const info=make('p','hiyori-more-status');info.setAttribute('role','status');
 const button=(label,action,icon)=>{const b=make('button','hiyori-menu-button');b.type='button';b.dataset.action=action;
   const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
   const p=doc.createElementNS(svg.namespaceURI,'path');p.setAttribute('d',icon);svg.append(p);b.append(svg,make('span','',label));return b};
 const icons={book:'M3 5H10L12 7L14 5H21V20H14L12 22L10 20H3Z M12 7V22',check:'M3 3H21V21H3Z M7 12L10 15L17 8',grid:'M3 3H10V10H3Z M14 3H21V10H14Z M3 14H10V21H3Z M14 14H21V21H14Z',cloud:'M6 17A4 4 0 0 1 5 9A7 7 0 0 1 18 9A4 4 0 0 1 18 17Z',gear:'M12 3V6 M12 18V21 M3 12H6 M18 12H21 M6 6L8 8 M16 16L18 18 M6 18L8 16 M16 8L18 6 M12 7A5 5 0 1 1 12 17A5 5 0 1 1 12 7',search:'M10 3A7 7 0 1 1 10 17A7 7 0 1 1 10 3 M15 15L21 21'};
 function section(title,list){const s=make('section','hiyori-menu-section');s.append(make('h2','',title));const g=make('div','hiyori-menu-grid');for(const [label,action,icon] of list)g.append(button(label,action,icons[icon]||icons.book));s.append(g);more.append(s)}
 more.append(make('h1','','更多功能'));
 section('日常教學',[['功課追收','homework','check'],['今日工作台','dashboard','grid'],['工作 Inbox','inbox','check'],['班級中心','class-center','grid'],['課堂工作流','workflow','book'],['座位／積分','seat','grid'],['工作台','workspace','grid'],['全站搜尋','search','search'],['活動統計','stats','check']]);
 section('設定',[['總課表及當值設定','master','book'],['雲端登入及預覽','cloud','cloud'],['設定與管理','settings','gear'],['使用教學','help','book']]);
 const themeBox=make('section','hiyori-menu-section');themeBox.append(make('h2','','全系統主題'));
 const themeGrid=make('div','hiyori-theme-grid');for(const [name,label] of [['purple','紫白'],['green','綠白'],['blue','藍白'],['cream','奶油'],['star','星空']]){const b=make('button','',label);b.type='button';b.dataset.themeChoice=name;themeGrid.append(b)}themeBox.append(themeGrid);more.append(themeBox,info);
 let page='home';
 const auth=()=>{try{const u=win.firebase?.auth?.().currentUser;if(win.__firebaseAuthResolved!==true||!u?.uid||!u.emailVerified||!u.providerData?.some(x=>x.providerId==='google.com')||u.uid!==win.__firebaseAuthUser?.uid)return null;return u.uid}catch{return null}};
 let token=0,owner=null,model=null,timer=null,weather=null,weatherAt=0,weatherDate=null,weatherPending=false,observation=null,observationAt=0,observationPending=false,oldOverflow='';
 let station='香港天文台';try{station=validHkoStation(win.localStorage.getItem('hk-hiyori-weather-station-v1'))}catch{};
 let shown=false;
 const dialog=$('#detail'),title=$('#detailTitle'),content=$('#detailContent');
 const clear=()=>{model=null;weather=null;weatherAt=0;weatherDate=null;weatherPending=false;observation=null;observationAt=0;observationPending=false;content.replaceChildren();if(dialog.open)dialog.close();$('#scheduleList').replaceChildren();$('#eventsList').replaceChildren();for(const b of $$('.tile')){b.querySelector('strong').textContent='—';b.querySelector('small').textContent='尚未核對'}$('#count').textContent='—';$('#nextDuty').textContent='—';$('.date').textContent='尚未核對';$('.hello .smallcap').textContent='尚未核對';$('.hello h1').textContent='教師手帳';$('.hello p').textContent='本機資料未核對';$('#dashboardState').textContent='本機資料未核對';$('.meter i').style.width='0%'};
 function clearSession(){token++;owner=null;shown=false;clear();if(timer!=null){win.clearInterval(timer);timer=null}}
 function current(){return shown&&owner!==null&&owner===auth()&&page==='home'}
 function refresh(){if(page!=='home')return; const uid=auth(); if(!uid){clearSession();$('#dashboardState').textContent='請先用原課表登入帳戶；未有讀取本機資料。';return}
   if(owner!==uid){clearSession();owner=uid;shown=true;}readLocal();if(timer==null)timer=win.setInterval(()=>{if(!doc.hidden&&page==='home')refresh()},30000);
 }
 function showPage(name){if(name!=='home')clearSession();page=name;doc.documentElement.dataset.hiyoriPage=name;host.hidden=name!=='home';more.hidden=name!=='more';cloudControl.hidden=name!=='home';reader.hidden=!isReader(name);setCloud(false);setSettings(false);if(isReader(name))readerTools(name);
   nav.querySelectorAll('button').forEach(b=>{const on=(b.dataset.page==='schedule'?'today':b.dataset.page)===name||(name==='master'&&b.dataset.page==='more');b.classList.toggle('on',on);b.setAttribute('aria-current',on?'page':'false')});if(name==='home')refresh();win.dispatchEvent(new Event('hiyori-theme-change'));
   win.scrollTo({top:0,behavior:'instant'});
 }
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
  const wx=weather?.date===m.date?weather:null,obs=selectedTemperature();tile('weather','香港天氣',obs!==null?obs+'°C':(wx?.temp||(wx?.period?'今日預測':'—')),obs!==null?station+' · '+hkTime(Date.parse(observation.recordTime))+' 觀測':(wx?.text||'未取得今日預報'));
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
  if(!current()){clearSession();return}
  try{
   const raw=win.localStorage.getItem('hk-school-planner-v3');if(!raw||raw.length>900000)throw Error('local absent');
   const p=JSON.parse(raw);
   const v=JSON.parse(win.localStorage.getItem('hk-school-calendar-tag-visibility-v1')||'{}');
   const logs=JSON.parse(win.localStorage.getItem('hk-school-calendar-activity-logs-v1')||'[]');
   // The existing tracker exposes this local state; only aggregates enter the view model.
   const records=win.__submissionTrackerAPI?.getRecords?.()??null;
   const candidate=localDashboard({snapshot:p,apis,getDay:date=>win.__HK_GET_JOURNAL_DAY(date),records,activityLogs:logs,activityVisible:v.activities!==false,now:clock()});
   if(!current()){clearSession();return}model=candidate;render();void updateWeather();void updateObservation()
  }catch{clear();$('#dashboardState').textContent='本機資料格式未核對；未有顯示舊資料。'}
 }
 async function updateWeather(){
  if(!fetchWeather||!current()||!model?.verified)return;
  const day=model.date;if(weatherDate===day&&clock()-weatherAt<30*60000||weatherPending)return;
  const pin=token;weatherPending=true;weatherDate=day;weatherAt=clock();if(weather&&weather.date!==day)weather=null;
  try{
   // Public forecast only: no user identifier, location, timetable, cookies or referrer.
   const parsed=await fetchHkoToday(fetchWeather,day,clock,()=>current()&&token===pin&&model?.date===day);
   if(current()&&token===pin&&model?.date===day){weather=parsed?{...parsed,date:day}:null;render();refreshWeatherDetail()}
  }catch{if(current()&&token===pin){weather=null;render();refreshWeatherDetail()}}
  finally{if(token===pin)weatherPending=false}
 }
 function selectedTemperature(){
  if(!observation||!hkoObservationFresh(observation,clock()))return null;
  return observation.rows.has(station)?observation.rows.get(station):null
 }
 function localTimeLabel(iso){
  const ms=Date.parse(iso);return Number.isFinite(ms)?hkDate(ms).replaceAll('-','/')+' '+hkTime(ms):'未核對'
 }
 function refreshWeatherDetail(){
  if(!dialog.open||title.textContent!=='香港天氣')return;
  showWeatherDetail()
 }
 function showWeatherDetail(){
  title.textContent='香港天氣';
  const temp=selectedTemperature(),rec=make('p','weather-live',temp!==null?temp+'°C · '+station:'未取得 '+station+' 最近氣溫');
  rec.style.fontSize='1.25rem';rec.style.fontWeight='700';
  const label=make('label','weather-selector-label','選擇觀測地區');label.style.display='block';
  const select=make('select','weather-station-picker');select.setAttribute('aria-label','選擇觀測地區');select.style.cssText='display:block;width:100%;margin-top:5px;padding:10px 12px;border:1px solid var(--edge);background:var(--surface);color:var(--ink);border-radius:10px;font:inherit;box-sizing:border-box';
  for(const name of HKO_STATIONS){const opt=make('option','',name);opt.value=name;select.append(opt)}
  select.value=station;label.append(select);
  select.addEventListener('change',()=>{station=validHkoStation(select.value);try{win.localStorage.setItem('hk-hiyori-weather-station-v1',station)}catch{}render();showWeatherDetail()});
  const time=make('p','weather-live-time',temp!==null?'觀測時間：'+localTimeLabel(observation.recordTime)+'（香港時間）':'觀測資料未能核對；不代入其他站數值。');
  time.style.fontSize='12px';
  const heading=make('h3','','今日天氣預報');
  const forecast=make('p','weather-forecast',weather?(weather.temp||weather.period||'今日預測')+' · '+weather.text:'未取得今日天氣預報。');
  const source=make('p','weather-source',weather?'來源：香港天文台 · 預報更新 '+localTimeLabel(weather.updatedAt):'來源：香港天文台');
  source.style.fontSize='12px';
  content.replaceChildren(rec,label,time,heading,forecast,source);
 }
 async function updateObservation(){
  if(!fetchWeather||!current()||!model?.verified||observationPending||observationAt&&clock()-observationAt<10*60000)return;
  const pin=token,day=model.date;observationPending=true;observationAt=clock();
  try{const parsed=await fetchHkoObservation(fetchWeather,clock);
   if(current()&&token===pin&&model?.date===day){observation=parsed;render();refreshWeatherDetail()}
  }finally{if(token===pin)observationPending=false}
 }
 function invokeOriginal(action){
   const el=doc.getElementById('pe-more-'+action);
   if(el){el.click();return true}
   const trigger=doc.querySelector('#pe-desktop-more-toggle,[data-mobile-nav="more"]');if(!trigger)return false;
   trigger.click();const b=doc.getElementById('pe-more-'+action);if(b){b.click();return true}return false;
 }
 function navigate(dest){
   if(dest==='schedule'||dest==='next')dest='today';
   const labels={master:'1. 總課表',today:'4. 今日課表',calendar:'2. 校務月曆',journal:'3. 循環周教學日誌'};
   if(dest==='cloud'){showPage('home');setCloud(true);return}
   if(dest==='home'||dest==='more'){showPage(dest);return}
   if(dest==='weather'){showWeatherDetail();if(!dialog.open)dialog.showModal();return}
   if(dest==='dashboard'){
     // Legacy workbench intentionally closes if the Today board is not visible; first reveal the real Today page.
     navigate('today');let attempts=0;const openWhenReady=()=>{if(page!=='today')return;const board=appRoot.querySelector('.today-board');if(board&&board.getClientRects().length){if(invokeOriginal('dashboard'))return}if(++attempts<24)win.setTimeout(openWhenReady,50);};win.setTimeout(openWhenReady,0);return
   }
   if(dest==='homework'){const api=win.__submissionTrackerAPI; if(typeof api?.open==='function')api.open();else doc.querySelector('.submission-launcher')?.click();return}
   if(dest==='stats'){if(invokeOriginal('settings'))doc.getElementById('pe-settings-stats')?.click();return}
   if(labels[dest]){const b=Array.from(doc.querySelectorAll('.main-tabs button')).find(b=>b.textContent.trim().replace(/循環週/g,'循環周')===labels[dest]);if(b){showPage(dest);b.click()}return}
   if(!invokeOriginal(dest))info.textContent='未能開啟，請重新載入。';
 }
 $$('[data-page]').forEach(b=>b.onclick=()=>navigate(b.dataset.page));nav.querySelectorAll('button').forEach(b=>b.onclick=()=>navigate(b.dataset.page));
 more.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>navigate(b.dataset.action));
 // Original tab listeners, including internal workflow navigation, continue to work.
 doc.addEventListener('click',e=>{const b=e.target.closest?.('.main-tabs button');if(!b)return;const t=b.textContent.trim();const key=t.startsWith('1.')?'master':t.startsWith('2.')?'calendar':t.startsWith('3.')?'journal':t.startsWith('4.')?'today':null;if(key&&page!==key)showPage(key)},true);
 $('#close').onclick=()=>dialog.close();$('#dashboardClose').onclick=()=>showPage('today');
 const themes=[...more.querySelectorAll('[data-theme-choice]')],validThemes=themes.map(b=>b.dataset.themeChoice);
 function theme(name,save){if(!validThemes.includes(name))name='purple';host.dataset.theme=name;doc.documentElement.dataset.hiyoriTheme=name;themes.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.themeChoice===name)));if(save)try{win.localStorage.setItem('hk-hiyori-dashboard-theme-v1',name)}catch{}win.dispatchEvent(new Event('hiyori-theme-change'))}
 themes.forEach(b=>b.onclick=()=>theme(b.dataset.themeChoice,true));
 let selected='purple';try{selected=win.localStorage.getItem('hk-hiyori-dashboard-theme-v1')||'purple'}catch{}theme(selected,false);
 win.addEventListener('firebase-auth-state',()=>{if(page==='home')refresh()});
 win.addEventListener('pagehide',clearSession);
 doc.addEventListener('visibilitychange',()=>{if(doc.hidden)clearSession();else if(page==='home')refresh()});
 // Activate only after the actual stylesheet loads; errors leave the original app usable.
 const abandonHome=()=>{doc.documentElement.classList.remove('hiyori-shell');host.remove();more.remove();nav.remove();cloudControl.remove();reader.remove();statusObserver.disconnect();appRoot.before(bar);win.__HK_FINISH_HOME_BOOT?.(false)};
 link.addEventListener('load',()=>{
   if(win.__HK_HOME_BOOT_FALLBACK){abandonHome();return}
   try{doc.documentElement.classList.add('hiyori-shell');showPage('home');win.__HK_FINISH_HOME_BOOT?.(true)}catch{abandonHome()}
 });
 link.addEventListener('error',abandonHome);
 return {open:()=>showPage('home'),close:()=>navigate('today')};
}
