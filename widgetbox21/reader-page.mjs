import {mountReader} from './reader-panel.mjs';
// Closed by default. The candidate can be uploaded without connecting any actual data.
// When separately approved, change this build-time constant and provision the pinned grant.
const RELEASE_ENABLED=false;
const scope=new URL(location.href).searchParams.get('view')??'today';
const names={today:'今日課表',journal:'教學日誌',calendar:'月曆'};
document.querySelector('#heading').textContent=names[scope]??'未支援項目';
if(RELEASE_ENABLED&&names[scope]){
 const [{initializeApp},authApi,api]=await Promise.all([import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js'),import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js'),import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js')]);
 const config={apiKey:"AIzaSyBwR0RiIoTC-3vEc0t6Z45l8m4phzIJ5CY",authDomain:"hk-school-timetable.firebaseapp.com",projectId:"hk-school-timetable",storageBucket:"hk-school-timetable.firebasestorage.app",messagingSenderId:"515099084401",appId:"1:515099084401:web:58f7fce0499c79c03e7dd0"};
 const app=initializeApp(config,'widget-summary-reader-v1'),auth=authApi.initializeAuth(app,{persistence:[authApi.browserLocalPersistence]}),db=api.getFirestore(app);
 const form=document.querySelector('#login'),status=document.querySelector('#status'),logout=document.querySelector('#logout'),owner=document.querySelector('#owner'),password=document.querySelector('#password');let stop;
 const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
 const store='wb21-reader-owner';
 const disconnect=()=>{stop?.();stop=null;document.querySelector('#content').replaceChildren();};
 function update(u){disconnect();let id=localStorage.getItem(store);form.hidden=!!u&&validId(id);logout.hidden=!u;status.textContent='未能讀取有效摘要';if(u&&validId(id)){stop=mountReader({doc:document,api,db,auth,ownerId:id,scope});}}
 authApi.onAuthStateChanged(auth,update);
 form.addEventListener('submit',async e=>{e.preventDefault();disconnect();if(!validId(owner.value.trim()))return;try{const u=await authApi.signInWithEmailAndPassword(auth,document.querySelector('#email').value.trim(),password.value);localStorage.setItem(store,owner.value.trim());update(u.user);}catch{status.textContent='未能登入或讀取';}finally{password.value='';}});
 logout.onclick=async()=>{disconnect();localStorage.removeItem(store);await authApi.signOut(auth);};
 window.addEventListener('pagehide',disconnect);
}
