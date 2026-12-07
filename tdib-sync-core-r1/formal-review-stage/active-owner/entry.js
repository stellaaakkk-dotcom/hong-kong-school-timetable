import {ownerCompatBootstrap} from '../private-bootstrap/control.js';
import {createSchoolSiteIO} from '../browser-runtime/compat.js';
import {browserArchiveWriter,browserReadLatestArchive} from '../browser-runtime/archive.js';
import {browserPublishOnce} from '../browser-runtime/project.js';
import {attachOwnerTransport} from '../joined-owner/runtime.js?rev=receive-r2';
import {academicTermTag} from './term.js';
const main='hk-school-planner-v3', manual='hk-school-calendar-activity-logs-v1',outbox='hk-school-calendar-activity-pending-v1';
const keys={plan:'hk-school-scoped-owner-view-plan-v1',manual:'hk-school-scoped-owner-view-manual-v1'};
function state(read){
 const p=read(main),m=read(manual),q=read(outbox);
 const plan=JSON.parse(p??'null'),rows=JSON.parse(m??'[]'),pending=JSON.parse(q??'[]');
 if(!Array.isArray(rows)||!Array.isArray(pending))throw Error('unverified legacy view');
 return {plan,manual:rows,pending:pending.length};
}
export function attachActiveOwner({firebase,origin,expectedOrigin,project,store,locks}){
 const auth=ownerCompatBootstrap({firebase,config:{installed:true,project,origin:expectedOrigin},
  origin,term:()=>state(k=>store.getItem(k)).plan?.term,termTag:academicTermTag});
 let opened=false,runtime,binding,io,lease;
 const original=()=>state(k=>store.getItem(k));
 async function open(){
  if(opened)throw Error('reopen in a separate page');
  opened=true;
  const got=await auth.begin({waitForAuth:true});
  if(got.state!=='active'){
   const session=got.session?.();
   const download=['frozen','paused'].includes(got.state)&&session?.verified===true
    ?()=>browserReadLatestArchive(createSchoolSiteIO(firebase,project),{account:session.account,
     stillSameOwner:()=>got.session?.()?.account===session.account,termTag:academicTermTag})
    :undefined;
   return {state:got.state,download,close:auth.close};
  }
  lease=got;binding={...lease.selected,phase:'active'};
  io=createSchoolSiteIO(firebase,project);
  runtime=attachOwnerTransport({binding,lease,io,store,locks,original});
  const adopted=await runtime.adopt();
  if(adopted==='review')return Object.freeze({state:'review',close:auth.close,
   previewDiary:dates=>runtime.previewDiaryAdoption(dates),
   async confirmDiary(ticket){
    const status=await runtime.confirmDiaryAdoption(ticket);
    return status==='ready'?openBound():{state:status};
   }});
  if(adopted!=='ready')return {state:adopted,close:auth.close};
  return openBound();
 }
 async function openBound(){
  const port=await runtime.open();
  if(!port)return {state:'held',close:auth.close};
  const misc=new Map();
  const resolve=k=>k===keys.plan?'plan':k===keys.manual?'manual':null;
  const shadow=Object.freeze({
   getItem(k){if(k==='hk-school-scoped-owner-local-display-v1')return JSON.stringify(JSON.parse(port.read('manual')).rows);const name=resolve(k);return name?port.read(name):misc.get(k)??null;},
   setItem(k,value){const name=resolve(k);if(name)port.write(name,String(value));else misc.set(k,String(value));},
   removeItem(k){if(resolve(k))throw Error('cannot delete paired view');misc.delete(k);}
  });
  const active=()=>runtime.canPublish();
  const arch=browserArchiveWriter(io,{binding,store,capture:runtime.archiveCapture,stillAuthorized:active});
  return Object.freeze({state:'candidate',localTerm:binding.localTerm,shadow,editorLock:runtime.editorLock,
   async run(generate){
    const changed=await runtime.synchronize();
    if(changed.state!=='current')return changed;
    const brief=await browserPublishOnce(io,{binding,view:runtime.view,stillAuthorized:active,generate});
    return {...changed,brief};
   },archive:arch,download:()=>browserReadLatestArchive(io,{account:binding.account,stillSameOwner:()=>!!lease.session(),termTag:academicTermTag}),
   close:auth.close});
 }
 return Object.freeze({open,close:auth.close});
}
