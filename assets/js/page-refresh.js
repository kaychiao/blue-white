(() => {
  const interval=520*1000;let timer=null,lastChanged=Date.now();
  const slot=()=>window.CopyContext?.timeContext?.();let lastSlot=slot()?.slotKey;
  function cancel(){clearTimeout(timer);timer=null;}
  function refreshIfDue(){
    if(Date.now()-lastChanged>=interval||(lastSlot&&lastSlot!==slot()?.slotKey)){makeCopy();lastChanged=Date.now();lastSlot=slot()?.slotKey;}
  }
  function schedule(){
    cancel();
    if(document.hidden)return;
    timer=setTimeout(()=>{if(!document.hidden){refreshIfDue();schedule()}},Math.max(0,Math.min(interval-(Date.now()-lastChanged),(slot()?.endAt??Infinity)-Date.now()+20)));
  }
  document.addEventListener('visibilitychange',()=>{
    cancel();
    if(!document.hidden){refreshIfDue();schedule()}
  });
  document.addEventListener('copychanged',()=>{lastChanged=Date.now();lastSlot=slot()?.slotKey;schedule()});
  // Manual changes also get a full 520 seconds to stay on screen.
  document.getElementById('shuffle').addEventListener('click',()=>{lastChanged=Date.now();lastSlot=slot()?.slotKey;schedule()});
  window.addEventListener('pageshow',event=>{if(event.persisted&&!document.hidden){refreshIfDue();schedule()}});
  window.addEventListener('pagehide',cancel);
  schedule();
})();
