(() => {
 const storageKey='bw-copy-pool-v1',pool=[],endpoint=window.copyConfig?.endpoint;
 let timer=null,inFlight=false,nextCheckAt=0,lastCheckDate='';
 function add(batch){
  if(!window.CopyContext.usableBatch(batch)||!Array.isArray(batch.notes)||batch.notes.length<8||!batch.notes.every(n=>window.copyTitleParts(n)&&['body','personal','code','thought'].every(f=>typeof n[f]==='string')))return false;
  if(pool.some(b=>b.generatedAt===batch.generatedAt))return false;
  pool.push(batch);while(pool.length>20)pool.shift();
  try{localStorage.setItem(storageKey,JSON.stringify(pool.filter(b=>window.CopyContext.usableBatch(b))))}catch{}
  return true;
 }
 try{const cached=JSON.parse(localStorage.getItem(storageKey)||'[]');if(Array.isArray(cached))for(const b of cached)add(b)}catch{}
 add(window.aiCopy);
 window.CopySupply={batches:()=>pool.filter(b=>window.CopyContext.usableBatch(b)),request:()=>check(true)};
 function adoptAvailableCopy(){
  if(document.hidden||(!window.copyExhausted&&window.currentCopyIsAI)||!pool.some(b=>window.CopyContext.usableBatch(b)))return;
  makeCopy();if(!window.copyExhausted)document.dispatchEvent(new Event('copychanged'));
 }
 function schedule(){
  clearTimeout(timer);if(!document.hidden)timer=setTimeout(()=>check(),Math.max(1000,Math.min(nextCheckAt,Date.parse(window.CopyContext.calendar().date+'T23:59:59+08:00')+2000)-Date.now()));
 }
 async function check(manual=false){
  if(!endpoint||document.hidden||inFlight)return;
  if(Date.now()<nextCheckAt&&lastCheckDate===window.CopyContext.calendar().date){schedule();return;}
  inFlight=true;lastCheckDate=window.CopyContext.calendar().date;let added=false;
  try{
   const response=await fetch(endpoint,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(270000)});
   if(!response.ok)throw Error('Unavailable');
   const data=await response.json();added=add(data.batch);
   const supplied=Number(data.nextCheckAt);
   nextCheckAt=Number.isFinite(supplied)?Math.max(Date.now()+60000,Math.min(supplied,Date.now()+90*60000)):Date.now()+10*60000;
  }catch{nextCheckAt=Date.now()+10*60000}
  finally{inFlight=false;schedule()}
  // Replace the initial fallback when AI arrives; preserve an AI letter already being read.
  if(added)adoptAvailableCopy();
 }
 document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden){if(window.copyExhausted)makeCopy();check()}});
 window.addEventListener('pagehide',()=>clearTimeout(timer));
 window.addEventListener('pageshow',event=>{if(event.persisted)check()});
 adoptAvailableCopy();
 check();
})();
