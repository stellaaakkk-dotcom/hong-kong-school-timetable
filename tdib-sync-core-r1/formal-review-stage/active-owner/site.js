import {attachActiveOwner} from './entry.js?rev=receive-r2';
import {mountDiaryReceive} from './diary-ui.js?rev=receive-r2';
import {core,extras,maker} from './plan-ui.js';
const el=id=>document.getElementById(id);
const show=(state,text)=>{const s=el('tdib-scope-status');s.dataset.state=state;s.textContent=text;};
const cfg=JSON.parse(el('tdib-scope-config').textContent);
const deadline=(p,ms=12000)=>{
 let timer;
 return Promise.race([p,new Promise((_,no)=>{timer=setTimeout(()=>no(Error('timeout')),ms)})]).finally(()=>clearTimeout(timer));
};
function loadEditor(source){
 const s=document.createElement('script');s.textContent=source;document.body.append(s);
}
async function download(bound){
 const result=await bound.download();if(!result)return show('held','未能核對最新完整備份；冇下載。');
 const a=document.createElement('a'),url=URL.createObjectURL(new Blob([result.raw],{type:'application/json'}));
 a.href=url;a.download='課表完整備份-'+result.sequence+'.json';document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1000);show('downloaded','已準備下載完整備份；冇還原資料。');
}
async function boot(){
 if(location.origin!==cfg.origin||location.pathname!==cfg.root+'tdib-owner-sync.html')return show('held','唔係正式課表入口；未有讀取資料。');
 const firebase=await deadline(window.__firebaseReadyPromise);
 const site=attachActiveOwner({firebase,origin:location.origin,expectedOrigin:cfg.origin,project:cfg.project,store:localStorage,locks:navigator.locks});
 let bound;
 try{bound=await deadline(site.open(),30000)}catch(e){site.close();throw e;}
 if(bound.state==='review'&&typeof bound.previewDiary==='function'&&typeof bound.confirmDiary==='function'){
  const close=mountDiaryReceive({panel:el('tdib-diary-receive'),input:el('tdib-diary-dates'),preview:el('tdib-diary-preview'),
   confirm:el('tdib-diary-confirm'),summary:el('tdib-diary-summary'),bound,show,afterReady:openCandidate});
  window.addEventListener('pagehide',()=>{close();bound.close();},{once:true});
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
  return show('review','原有資料與雙向副本未完全一致；有已核對日期先可預覽接收日誌。');
 }
 if(bound.state!=='candidate'){
  if(typeof bound.download==='function'){
   el('tdib-scope-buttons').hidden=false;
   el('tdib-scope-copy').hidden=true;el('tdib-scope-run').hidden=true;
   el('tdib-scope-download').addEventListener('click',()=>void download(bound).catch(()=>show('held','未能核對最新完整備份；冇下載。')));
   window.addEventListener('pagehide',()=>bound.close(),{once:true});
  }else site.close();
  return show(bound.state,'雙向同步未開啟或資料未核對；保留原有課表。');
 }
 return openCandidate(bound);
}
function openCandidate(bound){
 const props=(x,value)=>Object.defineProperty(window,x,{value,writable:false,configurable:false});
 props('__HK_SCOPED_OWNER_STORE',bound.shadow);
 props('__HK_SCOPED_OWNER_CONTEXT',Object.freeze({localTerm:bound.localTerm,editorLock:bound.editorLock}));
 let generate;maker(fn=>{generate=fn;});
 loadEditor(core);loadEditor(extras);
 el('tdib-scope-buttons').hidden=false;
 show('ready','已開啟已核對嘅雙向課表。修改先保留喺本機；核對並同步後先會送出。');
 let working=false;
 function action(id,fn){
  el(id).addEventListener('click',async()=>{
   if(working)return;
   working=true;el('tdib-scope-buttons').querySelectorAll('button').forEach(x=>x.disabled=true);
   try{await fn();}catch{show('held','未能確認最新狀態；資料同草稿仍然保留。');}
   finally{working=false;el('tdib-scope-buttons').querySelectorAll('button').forEach(x=>x.disabled=false);}
  });
 }
 action('tdib-scope-run',async()=>{
  show('checking','核對緊版本…');
  const r=await bound.run(generate);
  if(r.state!=='current')return show(r.state,'有改動待核對；冇覆蓋其他裝置資料。');
  if(r.brief==='review')return show('held','課表已核對；新簡報未核實，冇取代上一份。');
  show('current','已核對並同步。重開此頁睇另一部機嘅已核對改動。');
 });
 action('tdib-scope-copy',async()=>{
  if(!confirm('另存私人完整課表備份？唔會改日常同步或還原資料。'))return;
  const result=await bound.archive();
  show(result,['saved','recovered','unchanged'].includes(result)?'已核對手動完整備份。':'未能核對完整備份，冇轉用舊版上載。');
 });
 action('tdib-scope-download',()=>download(bound));
 // A back/forward navigation must not retain an old authenticated editor lease.
 window.addEventListener('pagehide',()=>bound.close(),{once:true});
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
}
void boot().catch(()=>show('held','未能開啟已核對課表；原有資料同草稿保留。'));
