// In-memory Firestore: one fictional trip created on the site (generic), everything else starts empty.
const TRIP={name:'測試旅程',destination:'日本東京',startDate:'2030-04-01',endDate:'2030-04-03',currency:'JPY',homeCurrency:'HKD',country:'JP',generic:true,center:{lat:35.681,lng:139.767},members:['amy@kyushu-trip.invalid']};
const store={},ls=[];let n=0;
// The import test creates a trip and reloads: keep its data across that reload (only then, so other tests start empty).
if(localStorage.getItem('fake-created-trip')){Object.assign(store,JSON.parse(localStorage.getItem('fake-store')||'{}'));n=Number(localStorage.getItem('fake-n')||0)}
const persist=()=>{if(!localStorage.getItem('fake-created-trip'))return;try{localStorage.setItem('fake-store',JSON.stringify(store));localStorage.setItem('fake-n',String(n))}catch{}};
globalThis.__fakeStore=store;globalThis.__emit=c=>emit(c); // lets tests play the part of the Cloud Functions
const col=c=>store[c]??={};
const snapOf=r=>r.id?{exists:()=>!!col(r.c)[r.id],data:()=>col(r.c)[r.id],get:k=>col(r.c)[r.id]?.[k],metadata:{fromCache:false,hasPendingWrites:false}}:{docs:Object.entries(col(r.c)).map(([id,d])=>({id,data:()=>d,metadata:{hasPendingWrites:false}}))};
// Like Firestore, listeners hear about writes asynchronously, and only those listening to the collection written to.
const emit=c=>{persist();setTimeout(()=>ls.forEach(([r,f])=>r.c===c&&f(snapOf(r))))};
export const initializeFirestore=()=>({}),getFirestore=()=>({}),persistentLocalCache=()=>({}),persistentMultipleTabManager=()=>({}),serverTimestamp=()=>'ts',terminate=async()=>{},clearIndexedDbPersistence=async()=>{};
export const collection=(db,...p)=>({c:p[p.length-1]}),doc=(db,...p)=>!p.length&&db?.c?{c:db.c,id:'auto'+(++n)}:p.length%2?{c:p[0].c,id:'auto'+(++n)}:{c:p[p.length-2],id:p[p.length-1]};
export const query=r=>r,where=()=>null,increment=v=>v;
export async function getDocs(){const extra=JSON.parse(localStorage.getItem('fake-created-trip')||'null');return {docs:[{id:'test-trip',data:()=>TRIP},...(extra?[{id:extra.id,data:()=>extra}]:[])]}}
export function onSnapshot(r,o,f){if(typeof o==='function')f=o;ls.push([r,f]);setTimeout(()=>f(snapOf(r)));return()=>{}}
export const arrayRemove=v=>({__remove:v}),waitForPendingWrites=async()=>{};
// globalThis.__beforeTransaction(ref): lets a test change the document just before ours is read, as a companion would;
// throwing makes the transaction fail, as without a network.
export async function runTransaction(db,f){let w=null,ref;const tx={get:async r=>{ref=r;await globalThis.__beforeTransaction?.(r);return snapOf(r)},set:(r,d)=>{w=()=>{col(r.c)[r.id]=structuredClone(d)}},delete:r=>{w=()=>{delete col(r.c)[r.id]}}};const out=await f(tx);w?.();if(ref)emit(ref.c);return out}
export async function addDoc(r,d){col(r.c)['d'+(++n)]=d;emit(r.c)}
export async function setDoc(r,d){col(r.c)[r.id]={...col(r.c)[r.id],...d};emit(r.c)}
// globalThis.__failNextUpdate: the next updateDoc fails, as when offline writes are refused
export async function updateDoc(r,d){if(globalThis.__failNextUpdate){globalThis.__failNextUpdate=false;throw Object.assign(new Error('unavailable'),{code:'unavailable'})}const old=col(r.c)[r.id]||{};for(const[k,v]of Object.entries(d))if(v?.__remove)d={...d,[k]:(old[k]||[]).filter(x=>JSON.stringify(x)!==JSON.stringify(v.__remove))};col(r.c)[r.id]={...old,...d};emit(r.c)}
export async function deleteDoc(r){delete col(r.c)[r.id];emit(r.c)}
