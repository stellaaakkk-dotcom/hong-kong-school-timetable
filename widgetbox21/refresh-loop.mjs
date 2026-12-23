import {hkDate} from './projection.mjs';
// Browser detail refresh loop. This is not Android WorkManager.
// The launcher deliberately has only neutral labels until a separate privacy decision.
export function makeRefreshLoop({reader,scope,clock=Date.now,set=setTimeout,clear=clearTimeout,intervalMs=15*60*1000}){
 let handle=null,active=false,visible=true,generation=0;
 const cancel=()=>{generation++;if(handle!==null)clear(handle);handle=null};
 const queue=(pin)=>{
  if(!active||!visible||pin!==generation)return;
  const now=clock(),midnight=Date.parse(hkDate(now)+'T00:00:00+08:00')+86400000;
  const delay=Math.max(1,Math.min(intervalMs,midnight-now));
  handle=set(()=>void tick(),delay);
 };
 const tick=async()=>{
  cancel();if(!active||!visible){reader.hide();return;}
  const pin=generation;try{await reader.refresh(scope);}finally{queue(pin);}
 };
 return {
  start(){if(!active){active=true;void tick();}},
  stop(){active=false;cancel();reader.stop();},
  setVisible(v){visible=v;cancel();reader.hide();if(active&&v)void tick();},
  authChanged(){reader.hide();cancel();if(active&&visible)void tick();},
  select(s){scope=s;reader.hide();cancel();if(active&&visible)void tick();},
  online(){if(active&&visible)void tick();}
 };
}
