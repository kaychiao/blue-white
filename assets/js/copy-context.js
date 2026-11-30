// Shared by the browser and build scripts; all calendar decisions use Shanghai time.
(function(root){
 const dateKey=date=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
 function calendar(now=new Date()){
  const date=dateKey(now),weekday=new Date(`${date}T12:00:00+08:00`).getUTCDay();
  return {date,weekday,dayType:weekday===0||weekday===6?'weekend':'weekday'};
 }
 function usableBatch(batch,now=new Date()){
  const day=calendar(now);
  return batch?.policyVersion===5 && batch.generatedFor===day.date && batch.validUntil===day.date && batch.dayType===day.dayType;
 }
 const api={calendar,usableBatch};
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.CopyContext=api;
})(typeof window==='object'?window:globalThis);
