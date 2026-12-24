import {makeCompatOwnerBackend} from './firestore-transport.mjs';
import {createPlannerBridge} from './planner-bridge.mjs';
import {makeOwnerFlow,safeSavedView,safeManualEvents} from './owner-flow.mjs';
import {makeBoundedAuto,MAX_POLICY_MS} from './bounded-auto.mjs?v=39';
import {makeCompatAutoBackend} from './auto-owner-transport.mjs';
import {makeOwnerAutoBridge} from './owner-auto-bridge.mjs?v=39';
import {makeLocalJournalDraft,draftFingerprint} from './journal-draft.mjs?v=39';
export function installOwnerPanel({win=window,apis,releaseEnabled=false,transport,gate,autoReleaseEnabled=false,autoReaderUid='',autoBackend=null}){
 if(releaseEnabled&&(!transport||!gate)){const backend=()=>makeCompatOwnerBackend(win);transport=(...x)=>backend().transport(...x);gate=(...x)=>backend().gate(...x);}
 transport??=async()=>({state:'held'});gate??=async()=> 'held';
 const d=win.document;let flow,host,review,resetOwner,autoBridge=null,autoStatus=null,autoArm=null,receiptKey=null,receiptUid=null,receiptReason='',journal=[],visible=[],manual=[],checked=[],draftReceipt=null,draftUsed=false;
 const identity=()=>{const u=win.firebase?.auth?.().currentUser;return win.__firebaseAuthResolved===true&&u?.emailVerified===true&&u?.providerData?.some(p=>p.providerId==='google.com')?u.uid:null};
 // Compare the exact allowlisted source fields and selectable visible events in memory only.
 // React may emit a saved event without changing the data; that alone must not invalidate a completed receipt.
 const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
 const visibleRows=()=>{
  const flags=JSON.parse(win.localStorage.getItem('hk-school-calendar-tag-visibility-v1')||'{}');
  if(flags.activities===false)return [];
  const logs=JSON.parse(win.localStorage.getItem('hk-school-calendar-activity-logs-v1')||'[]');
  if(!Array.isArray(logs))throw Error('calendar format');
  return logs.filter(r=>r&&!r.hidden&&!r.private&&!r.deleted&&r.visible!==false&&typeof r.date==='string'&&typeof r.title==='string').map(r=>({date:r.date,title:r.title}));
 };
 const sourceKey=p=>({plan:JSON.stringify(canonical(safeSavedView(p))),manual:JSON.stringify(canonical(safeManualEvents(p))),visible:JSON.stringify(canonical(visibleRows()))});
 const mismatch=(a,b)=>!a||!b?'本機來源未能核對':a.plan!==b.plan?'課堂、當值或顯示設定有改動':a.manual!==b.manual?'自訂／匯入活動有改動':a.visible!==b.visible?'本機活動清單有改動':'';
 const actualKey=()=>{const raw=win.localStorage.getItem('hk-school-planner-v3');if(typeof raw!=='string'||!raw)throw Error('missing local source');return sourceKey(JSON.parse(raw));};
 // Auto mode independently gated. The reader code is owner-bound device-local config;
 // no real UID embedded in public HTML/JS. Passing autoReaderUid is for isolated fixtures.
 const autoFeature=releaseEnabled&&autoReleaseEnabled, readerCodeKey='wb21-auto-reader-code-v1';
 const readerCodeOk=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
 const savedReader=()=>{try{const x=JSON.parse(win.localStorage.getItem(readerCodeKey)||'null');return x?.owner===identity()&&readerCodeOk(x.reader)?x.reader:null;}catch{return null;}};
 let configuredReader=null,configuredOwner=null;
 function setupReader(readerUid,{save=false}={}){
  if(!autoFeature||!identity()||!readerCodeOk(readerUid)||readerUid===identity())return false;
  if(configuredReader===readerUid&&configuredOwner===identity()&&autoBridge)return true;
  if(autoBridge)autoBridge.disable();
  if(save)try{win.localStorage.setItem(readerCodeKey,JSON.stringify({owner:identity(),reader:readerUid}));}catch{return false;}
  configuredReader=readerUid;configuredOwner=identity();
  const key='wb21-auto-reviewed-v1';
  const backend=autoBackend??makeCompatAutoBackend(win,{readerUid});
  const store={load:()=>JSON.parse(win.localStorage.getItem(key)||'null'),save:p=>{win.localStorage.setItem(key,JSON.stringify(p));return true;},clear:()=>{win.localStorage.removeItem(key);return win.localStorage.getItem(key)===null;}};
  const auto=makeBoundedAuto({identity,readerUid,readGrant:backend.readGrant,store,prepare:createPlannerBridge(apis),gate,transport:backend.transport,enabled:true,onResult:r=>{
   if(autoStatus)autoStatus.textContent=r.state==='armed'?'已設定；有效至 '+new Date(r.until).toLocaleString('zh-HK',{timeZone:'Asia/Hong_Kong'}):r.state==='published'?'已更新核對過嘅摘要；待核對新增／改動摘要及活動：'+r.pending:r.state==='disabled'?'已停止自動更新。已發布摘要按原授權到期。':r.state==='stop-not-confirmed'?'已暫停，但未能確認移除本機設定；請撤銷唯讀授權。':'摘要未有自動上傳。';
  }});
  autoBridge=makeOwnerAutoBridge({auto,identity,sourceKey,actualKey,mismatch,draftForSnapshot:getDraft,currentDraft});
  if(autoBridge.restore()&&autoStatus)autoStatus.textContent='已儲存設定；下次備份先核對雲端授權。';
  return true;
 }
 function restoreReader(){
  if(!autoFeature||!identity())return;
  const reader=readerCodeOk(autoReaderUid)?autoReaderUid:savedReader();
  if(reader)setupReader(reader);
 }
 restoreReader();
 function getDraft(snapshot){return makeLocalJournalDraft({snapshot,getDay:date=>win.__HK_GET_JOURNAL_DAY(date),now:Date.now()});}
 function currentDraft(){try{return getDraft(JSON.parse(win.localStorage.getItem('hk-school-planner-v3')||'null'));}catch{return {ok:false,rows:[],held:0};}}
 const forgetReceipt=()=>{receiptKey=null;receiptUid=null;draftReceipt=null;draftUsed=false;};
 const checkReceipt=()=>{
  if(!flow?.status().hasReceipt)return false;
  let reason='本機來源未能核對';try{reason=receiptUid!==identity()?'登入狀態有改動':mismatch(receiptKey,actualKey());}catch{}
  if(!reason&&draftUsed&&(!draftReceipt||draftFingerprint(draftReceipt)!==draftFingerprint(currentDraft())))reason='本機教學日誌有改動';
  if(reason){receiptReason=reason;forgetReceipt();flow.changed();}
  return !reason;
 };
 const guardedTransport=(uid,packets,valid)=>transport(uid,packets,()=>valid()&&checkReceipt());
 const el=(tag,txt,parent)=>{const n=d.createElement(tag);n.textContent=txt??'';parent?.append(n);return n};
 const mount=()=>{
  const slot=d.querySelector('.account-control .auth-popover #tdib-account-cloud-slot');
  if(!slot||slot.querySelector('#wb21-summary-panel'))return;
  // React may unmount the popover on close. Reattach the same session-only panel.
  // Full page navigation and authentication changes still erase the session.
  if(host){slot.append(host);return;}
  host=el('details','',slot);host.id='wb21-summary-panel';el('summary','Widget 三卡摘要（未啟用）',host);
  const status=el('p','只在本機預覽，不會自動傳送。',host);status.setAttribute('role','status');
  const arm=el('button','開啟本機預覽',host),off=el('button','停止',host);arm.type=off.type='button';
  const controls=el('section','',host);controls.hidden=true;
  el('p','先照常完成一次「備份到雲端」，成功後核對以下摘要。',controls);
  const own=el('p','',controls),pick=el('div','',controls),fields=el('fieldset','',controls);el('legend','日誌摘要（從本機帶入或手動補充）',fields);
  const localButton=el('button','從本機日誌帶入待核對',fields),localStatus=el('p','只讀取課堂進度、家課欄位；不讀每日備忘。先核對再勾選，不會自動上傳。',fields),localList=el('div','',fields);
  const selectLocal=el('button','已核對全部，直接預覽',fields),addLocal=el('button','預覽已勾選摘要',fields);
  for(const b of [localButton,selectLocal,addLocal])b.type='button';selectLocal.disabled=addLocal.disabled=true;
  let localRows=[],localChecks=[];
  const manualDetails=el('details','',fields);el('summary','手動補充（選用）',manualDetails);
  const inputs={};for(const [key,label,type] of [['date','日期','date'],['period','節次','text'],['group','班別','text'],['subject','科目','text'],['widgetSummary','教學摘要（不含學生或私人資料）','text']]){
   const row=el('label',label+' ',manualDetails);const x=el('input','',row);x.type=type;x.maxLength=key==='widgetSummary'?300:50;inputs[key]=x;
  }
  const add=el('button','加入日誌摘要',manualDetails),jlist=el('ul','',fields),preview=el('button','預覽三卡全部摘要',controls),hint=el('p','',controls),out=el('div','',controls),commit=el('button','確認上傳已核對摘要',controls);for(const b of [add,preview,commit])b.type='button';commit.disabled=true;hint.setAttribute('role','status');
  function userReviewChanged(){
   // Explicitly changing reviewed rows/choices invalidates the old auto policy: no silent re-use.
   autoBridge?.invalidateProof();if(autoBridge?.status().enabled)autoBridge.disable();if(autoArm)autoArm.disabled=true;
  }
  if(autoFeature){
   const autoPanel=el('section','',host);
   el('p','自動更新只限已核對嘅最小摘要，每次原有雲端備份成功後先更新。未確認嘅新活動唔會傳送；日誌只保留已核對的最小摘要，不會自動帶入新增進度或家課。期限由現有授權限制，最長 30 日。',autoPanel);
   autoStatus=el('p','尚未設定自動更新。',autoPanel);autoStatus.setAttribute('role','status');
   if(autoBridge?.restore())autoStatus.textContent='已儲存設定；下次備份先核對雲端授權。';
   if(!readerCodeOk(autoReaderUid)){
    const label=el('label','私人唯讀配對代號（只存在呢部機） ',autoPanel),code=el('input','',label);
    code.type='text';code.autocomplete='off';code.maxLength=128;
    const configure=el('button','設定唯讀配對代號',autoPanel);configure.type='button';
    configure.onclick=()=>{const ok=setupReader(code.value.trim(),{save:true});code.value='';autoArm.disabled=true;autoStatus.textContent=ok?'配對代號已儲存；照常核對及確認摘要後先啟用自動更新。':'未能設定配對代號。';};
   }
   autoArm=el('button','啟用已核對摘要自動更新',autoPanel);autoArm.type='button';autoArm.disabled=true;
   const stop=el('button','停止自動更新',autoPanel);stop.type='button';
   autoArm.onclick=async()=>{autoArm.disabled=true;const ok=await autoBridge?.authorize(Date.now()+MAX_POLICY_MS);if(ok)resetOwner();else autoStatus.textContent='未能核對原授權或已確認摘要，未啟用。';};
   stop.onclick=()=>{autoBridge?.disable();autoArm.disabled=true;};
  }
  function renderJournal(){jlist.replaceChildren();journal.forEach((r,i)=>{const li=el('li',r.date+' '+r.period+' '+r.group+' '+r.subject+' '+r.widgetSummary,jlist),remove=el('button','移除',li);remove.type='button';remove.onclick=()=>{journal.splice(i,1);userReviewChanged();renderJournal();clearReview()}})}
  function clearReview(){review=null;out.replaceChildren();commit.disabled=true;}
  function clearDraft(){localRows=[];localChecks=[];localList.replaceChildren();selectLocal.disabled=addLocal.disabled=true;}
  localButton.onclick=()=>{
   clearDraft();
   if(!identity()||!flow?.status().hasReceipt||!checkReceipt()){localStatus.textContent='請先完成原有雲端備份。';return;}
   const current=currentDraft(),fp=draftFingerprint(current);
   if(!fp||fp!==draftFingerprint(draftReceipt)){localStatus.textContent='未能核對日誌與本次備份，請照常備份後再試。';return;}
   localRows=current.rows;
   localStatus.textContent=localRows.length?'請核對下列進度與家課，再勾選。學生資料或私人事項不可勾選。'+(current.held?'另有 '+current.held+' 項需手動處理。':''):'已核對：沒有可帶入的日誌。'+(current.held?'另有 '+current.held+' 項需手動處理。':'');
   for(const r of localRows){
    const row=el('label','',localList),c=el('input','',row);c.type='checkbox';
    el('span',r.date+' '+r.period+' '+r.group+' '+r.subject+'｜'+r.widgetSummary,row);el('br','',localList);
    localChecks.push(c);c.onchange=()=>{addLocal.disabled=!localChecks.some(x=>x.checked);};
   }
   selectLocal.disabled=!localRows.length;
  };
  selectLocal.onclick=()=>{for(const c of localChecks)c.checked=true;addLocal.disabled=!localChecks.length;if(!addLocal.disabled)addLocal.click();};
  addLocal.onclick=()=>{
   if(!checkReceipt()||!draftReceipt||draftFingerprint(draftReceipt)!==draftFingerprint(currentDraft())){clearDraft();localStatus.textContent='日誌已變更，請重新核對本次備份。';return;}
   const chosen=localRows.filter((_,i)=>localChecks[i].checked) .map(r=>({...r,includeInWidget:true,localDraft:true}));
   if(!chosen.length)return;
   const keys=new Set(chosen.map(r=>r.date+'|'+r.period));
   journal=journal.filter(r=>!keys.has(r.date+'|'+r.period)).concat(chosen);draftUsed=true;
   userReviewChanged();renderJournal();clearReview();clearDraft();
   localStatus.textContent='已加入 '+chosen.length+' 項待上傳摘要，請核對三卡再確認。';preview.click();
  };
  function listChoices(){
   pick.replaceChildren();manual=flow.choices();checked=[];visible=[];
   el('p','月曆：勾選容許顯示嘅自訂／匯入活動。標準校務活動沿用原設定。',pick);
   for(const r of manual){const l=el('label','',pick);const c=el('input','',l);c.type='checkbox';el('span',r.start+' '+r.title,l);el('br','',pick);c.onchange=()=>{checked=manual.filter((_,i)=>pick.querySelectorAll('input')[i]?.checked).map(x=>x.choice);userReviewChanged();clearReview();};}
   // Existing local UI cache, not a cloud read. Never default-select; hide if original UI hides activities.
   try{for(const r of visibleRows()){const l=el('label','',pick),c=el('input','',l);c.type='checkbox';el('span',r.date+' '+r.title,l);el('br','',pick);const q={start:r.date,end:r.date,title:r.title,includeInWidget:true};c.onchange=()=>{if(c.checked)visible.push(q);else visible=visible.filter(x=>x!==q);userReviewChanged();clearReview();}}
   }catch{}
  }
  flow=makeOwnerFlow({prepare:createPlannerBridge(apis),identity,releaseEnabled,transport:guardedTransport,gate,paint:r=>{
   if(r.state!=='review')clearReview();
   status.textContent=({disabled:'未啟用', 'waiting-for-backup':'請照常備份，再核對摘要。','review-required':'本機已收到已完成備份的核對時間。','changed':(receiptReason||'備份記錄未能核對')+'，重新備份先核對。','preview-held':'資料未齊或已過期，不會上傳。',published:'摘要已上傳。',review:'請核對全部摘要。'}[r.state]??'未上傳');
   if(r.state==='review-required'){journal=journal.filter(x=>!x.localDraft);renderJournal();listChoices();clearDraft();}
   if(['disabled','changed','published','waiting-for-backup'].includes(r.state))forgetReceipt();
   if(['disabled','published','waiting-for-backup','review-required'].includes(r.state))receiptReason='';
   if(r.state==='changed'){journal=journal.filter(x=>!x.localDraft);renderJournal();checked=[];visible=[];manual=[];pick.replaceChildren();clearDraft();}
   hint.textContent=status.textContent;
   if(r.state==='review'){out.replaceChildren();for(const p of r.packets){el('h4',p.scope+' '+p.key,out);const pre=el('pre',JSON.stringify(p.payload,null,2),out);pre.style.whiteSpace='pre-wrap';}commit.disabled=!releaseEnabled;}
  }});
  arm.onclick=()=>{if(!identity()){status.textContent='請先用原課表帳戶登入。';return}if(flow.status().enabled){host.open=true;return;}if(autoBridge?.status().enabled)autoBridge.disable();journal=[];renderJournal();flow.arm();controls.hidden=false;own.textContent='只讀裝置配對代號：'+identity();};
  resetOwner=()=>{flow.disable();controls.hidden=true;journal=[];visible=[];manual=[];checked=[];own.textContent='';for(const x of Object.values(inputs))x.value='';renderJournal();pick.replaceChildren();clearDraft();};
  off.onclick=()=>{resetOwner();autoBridge?.disable();if(autoArm)autoArm.disabled=true;};
  add.onclick=()=>{if(!Object.values(inputs).every(x=>x.value.trim()))return;journal.push({...Object.fromEntries(Object.entries(inputs).map(([k,x])=>[k,x.value.trim()])),includeInWidget:true});userReviewChanged();renderJournal();clearReview();};
  preview.onclick=()=>{if(!identity()){resetOwner();status.textContent='登入狀態未核對，請先登入原課表帳戶。';return;}if(!flow.status().hasReceipt){hint.textContent=(receiptReason?receiptReason+'。':'')+'未收到今次有效備份完成記錄。請先開啟本機預覽，再撳原有「備份到雲端」，等完成訊息。';return;}if(!checkReceipt())return;review=flow.preview({journal,calendarChoices:checked,visibleActivities:visible});if(review)out.scrollIntoView?.({block:'nearest'});};
  commit.onclick=async()=>{if(!releaseEnabled||!review||!checkReceipt())return;commit.disabled=true;
   const localProof=journal.some(r=>r.localDraft)?draftFingerprint(draftReceipt):null;
   const proof=autoBridge?.manualProof({stamp:review.packets[0]?.sourceVersion,uid:receiptUid,journal,journalMatches:()=>!localProof||localProof===draftFingerprint(currentDraft()),
    manual:manual.filter(e=>checked.includes(e.choice)).map(e=>({...e,includeInWidget:true})),visible});
   const r=await flow.publish(review.id);status.textContent=r.state==='published'?'已發布摘要':'摘要未上傳，請重新核對。';
   if(autoBridge&&r.state==='published'&&proof?.matches()){autoBridge.setPublishedProof(proof);autoArm.disabled=false;}
  };
  if(!releaseEnabled)el('p','此候選版正式傳送功能保持關閉。',controls);
 };
 const observer=new win.MutationObserver(mount);observer.observe(d.documentElement,{childList:true,subtree:true});mount();
 win.__wb21Receipt=({stamp,snapshot,uid})=>{
  // The actual existing verified backup callback. No new full backup or cloud source reads.
  if(autoBridge){
   const autoReceipt=autoBridge.receipt({stamp,snapshot,uid});
   if(autoArm)autoArm.disabled=true;
   if(autoReceipt){try{void autoBridge.enqueue(autoReceipt,visibleRows().map(r=>({start:r.date,end:r.date,title:r.title,includeInWidget:true})));}catch{}}
  }
  if(!flow?.status().enabled)return;try{const p=JSON.parse(snapshot),key=sourceKey(p);receiptReason=mismatch(key,actualKey());if(receiptReason||!flow.acceptBackup({stamp,uid,view:safeSavedView(p),calendarOptions:safeManualEvents(p)})){receiptReason||='備份記錄未能核對';flow.changed();return;}receiptKey=key;receiptUid=uid;draftReceipt=getDraft(p);draftUsed=false;}catch{receiptReason='本機來源未能核對';flow.changed();}};
 for(const n of ['tdib-local-plan-saved','calendarActivityLogsChanged'])win.addEventListener(n,()=>checkReceipt());
 win.addEventListener('firebase-auth-state',()=>{resetOwner?.();if(win.__firebaseAuthResolved===true&&!identity()){autoBridge?.disable();autoBridge=null;configuredReader=null;configuredOwner=null;try{win.localStorage.removeItem(readerCodeKey);}catch{}}else if(identity()){if(configuredOwner&&configuredOwner!==identity()){autoBridge?.disable();autoBridge=null;configuredReader=null;configuredOwner=null;try{win.localStorage.removeItem(readerCodeKey);}catch{}}restoreReader();autoBridge?.restore();}});
 win.addEventListener('pagehide',()=>resetOwner?.());
 return ()=>{observer.disconnect();flow?.disable();delete win.__wb21Receipt;};
}
