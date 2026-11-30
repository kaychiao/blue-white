// Shared by the browser and build scripts; every date/time decision uses Shanghai time.
(function(root){
 const dateKey=date=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
 function calendar(now=new Date()){
  const date=dateKey(now),weekday=new Date(`${date}T12:00:00+08:00`).getUTCDay();
  return {date,weekday,dayType:weekday===0||weekday===6?'weekend':'weekday'};
 }
 function timeContext(now=new Date()){
  const date=dateKey(now),parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));
  const hour=Number(parts.hour),minute=Number(parts.minute);
  const bands=[[0,5,'late-night','深夜'],[5,8,'early-morning','清晨'],[8,12,'morning','上午'],[12,14,'noon','午间'],[14,17,'afternoon','下午'],[17,20,'evening','傍晚'],[20,23,'night','夜晚'],[23,24,'late-night','深夜']];
  const [start,end,slot,label]=bands.find(([a,b])=>hour>=a&&hour<b);
  const endAt=Date.parse(date+'T00:00:00+08:00')+end*3600000;
  return {date,hour,minute,localTime:`${parts.hour}:${parts.minute}`,slot,label,slotKey:`${date}:${start}`,endLocalTime:end===24?'次日00:00':String(end).padStart(2,'0')+':00',endAt};
 }
 const nightWords=/夜幕|夜色|夜晚|夜里|夜间|入夜|深夜|午夜|晚安|睡前|临睡|秋夜|冬夜|春夜|夏夜|月光|星光洒|星光铺|华灯初上|天色.*(?:暗|黑)|夜风|睡个好觉|忙了一天|忙碌了一天|结束.*一天|一天.*结束|晚上/;
 const earlyWords=/清晨|晨光|晨曦|破晓|拂晓|天刚亮/;
 const morningWords=/早安|早上|早起|上午|新的一天.*开始/;
 const noonWords=/午安|中午|午间/;
 const afternoonWords=/午后|下午/;
 const eveningWords=/傍晚|黄昏|夕阳|落日|晚霞|日落/;
 const rules=[
  {terms:'夜幕、夜色、夜晚、夜里、夜间、入夜、深夜、午夜、晚安、睡前、临睡、秋夜、冬夜、春夜、夏夜、月光、华灯初上、夜风、天色变暗、睡个好觉、忙了一天、结束了一天、晚上',pattern:nightWords,allowed:['evening','night','late-night']},
  {terms:'清晨、晨光、晨曦、破晓、拂晓、天刚亮',pattern:earlyWords,allowed:['early-morning']},
  {terms:'中午、午间、午安',pattern:noonWords,allowed:['noon']},
  {terms:'早安、早上、早起、上午、新的一天开始',pattern:morningWords,allowed:['early-morning','morning']},
  {terms:'午后、下午',pattern:afternoonWords,allowed:['noon','afternoon']},
  {terms:'傍晚、黄昏、夕阳、落日、晚霞、日落',pattern:eveningWords,allowed:['evening']},
  {terms:'晚安、睡前、临睡',pattern:/晚安|睡前|临睡/,allowed:['night','late-night']},
  {terms:'深夜、午夜',pattern:/深夜|午夜/,allowed:['late-night']}
 ];
 function timeViolations(note,now=new Date()){
  if(!note)return ['missing note'];
  const slot=timeContext(now).slot,blocked=rules.filter(r=>!r.allowed.includes(slot)),errors=[];
  for(const field of ['title','body','personal','code','thought'])for(const rule of blocked)if(rule.pattern.test(note[field]||''))errors.push(`${field}: forbidden ${rule.terms}`);
  return errors;
 }
 function timeGuidance(now=new Date()){
  const c=timeContext(now),terms=[...new Set(rules.filter(r=>!r.allowed.includes(c.slot)).flatMap(r=>r.terms.split('、')))];
  return `当前上海时间${c.localTime}，属于${c.label}。当前禁止使用这些其他时段的用语或场景：${terms.join('、')}。可以完全不写时段词，用“今天、此刻、有空时”等自然表达；不必每封都写时段问候。`;
 }
 function noteFitsTime(note,now=new Date()){return Boolean(note)&&timeViolations(note,now).length===0;}
 function usableBatch(batch,now=new Date()){
  const day=calendar(now),clock=timeContext(now),expires=Date.parse(batch?.expiresAt);
  return batch?.policyVersion===6&&batch.generatedFor===day.date&&batch.validUntil===day.date&&batch.dayType===day.dayType&&batch.slotKey===clock.slotKey&&Number.isFinite(expires)&&expires>now.getTime()&&expires<=clock.endAt;
 }
 const api={calendar,timeContext,timeGuidance,timeViolations,noteFitsTime,usableBatch};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.CopyContext=api;
})(typeof window==='object'?window:globalThis);
