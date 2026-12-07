const segment=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(s);
export function createCompatIO({app,firestore,serverTimestamp,documentId,expectedProject}){
 if(app?.options?.projectId!==expectedProject||firestore?.app!==app||
    typeof firestore.doc!=='function'||typeof firestore.runTransaction!=='function'||typeof serverTimestamp!=='function')
  throw Error('wrong Firestore application');
 const path=(parts)=>{
  if(parts.length<2||parts.length%2||!parts.every(segment))throw Error('invalid document path');
  return firestore.doc(parts.join('/'));
 };
 return Object.freeze({
  doc:(...parts)=>path(parts),
  read:ref=>ref.get({source:'server'}),
  page(parts,after,count){
   if(typeof firestore.collection!=='function'||typeof documentId!=='function'||parts.length<1||parts.length%2!==1||
    !parts.every(segment)||after!==null&&!segment(after)||count!==75)throw Error('invalid collection read');
   let query=firestore.collection(parts.join('/')).orderBy(documentId());
   if(after!==null)query=query.startAfter(after);
   return query.limit(count).get({source:'server'});
  },
  transaction:fn=>firestore.runTransaction(fn),
  timestamp:()=>serverTimestamp()
 });
}
export async function serverDoc(io,ref){
 const s=await io.read(ref);
 if(s?.metadata?.fromCache!==false||s.metadata.hasPendingWrites!==false)throw Error('fresh required');
 return s.data();
}
export function createSchoolSiteIO(firebase,expectedProject){
 const app=firebase?.app();
 if(app?.options?.projectId!==expectedProject)throw Error('wrong timetable project');
 const firestore=app.firestore();
 const ns=firebase.firestore;
 return createCompatIO({app,firestore,expectedProject,
 serverTimestamp:()=>ns.FieldValue.serverTimestamp(),
 documentId:()=>ns.FieldPath.documentId()});
}
