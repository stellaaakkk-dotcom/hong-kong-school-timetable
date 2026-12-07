const parse=text=>{
 const parts=text.trim().split(/[\s,，、]+/u);
 const date=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
 return parts.length<=31&&new Set(parts).size===parts.length&&parts.every(date)?parts.sort():null;
};
export function mountDiaryReceive({panel,input,preview,confirm,summary,bound,show,afterReady}){
 let ticket=null, busy=false, closed=false;
 const reset=()=>{ticket=null; summary.textContent='';};
 const controls=()=>{
  input.disabled=closed||busy; preview.disabled=closed||busy; confirm.disabled=closed||busy||ticket===null;
 };
 const run=fn=>async()=>{
  if(closed||busy)return;
  busy=true;controls();
  try{await fn();}catch{reset();if(!closed)show('review','未完成核對；原有資料保留。');}
  finally{busy=false;controls();}
 };
 input.addEventListener('input',()=>{reset();controls();});
 preview.addEventListener('click',run(async()=>{
  reset();
  const dates=parse(input.value);
  if(!dates)return show('review','請輸入已核對嘅日期（YYYY-MM-DD），每個日期只填一次。');
  const p=await bound.previewDiary(dates);
  if(closed)return;
  if(p?.state!=='preview'||!Array.isArray(p.dates)||p.dates.join()!==dates.join())return show('review','未能確認呢批日誌日期；原有資料保留。');
  ticket=p;summary.textContent=p.dates.join('、');show('diary-preview','只顯示已核對日期。確認後只建立本機雙向同步副本，唔會上載或改原有課表。');
 }));
 confirm.addEventListener('click',run(async()=>{
  const selected=ticket;
  reset();
  if(!selected||parse(input.value)?.join()!==selected.dates.join())return show('review','預覽已過期，請重新核對。');
  const result=await bound.confirmDiary(selected);
  if(closed)return;
  if(result?.state!=='candidate')return show('review','預覽已過期或版本有改動；冇改原有資料。');
  closed=true;panel.hidden=true;controls();
  await afterReady(result);
 }));
 panel.hidden=false;controls();
 return ()=>{closed=true;reset();controls();panel.hidden=true;};
}
