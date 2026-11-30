import {calendar} from './context.mjs';
// Reference new moon: NASA https://eclipse.gsfc.nasa.gov/phase/phases1901.html
// Mean synodic month: USNO Explanatory Supplement, chapter 15.
// Mean lunation estimate only. Deliberately never claims an exact full-moon instant.
export function moonContext(date){
 const synodic=29.530588853,epoch=Date.UTC(2000,0,6,18,14);
 const age=((date.getTime()-epoch)/86400000%synodic+synodic)%synodic;
 const phase=age/synodic,illumination=(1-Math.cos(2*Math.PI*phase))/2;
 const nearFull=Math.abs(phase-.5)<.045,nearNew=phase<.045||phase>.955;
 return {phase:Number(phase.toFixed(3)),illuminationEstimate:Number(illumination.toFixed(3)),nearFull,nearNew,label:nearFull?'接近满月（估算）':nearNew?'新月附近（估算）':phase<.25?'渐盈的月牙（估算）':phase<.5?'渐圆的月亮（估算）':phase<.75?'渐亏的月亮（估算）':'渐细的月牙（估算）',precision:'平均朔望月近似，可能相差约1至2天，不提供精确满月时刻，不据此声称超级月亮、月食或流星雨；天气、月升时间和实际可见性未知。'};
}
export function birthdayContext(dateKey){
 const year=Number(dateKey.slice(0,4)),day=Date.parse(dateKey+'T12:00:00+08:00');
 const offset=Math.round((day-Date.parse(`${year}-12-12T12:00:00+08:00`))/86400000);
 return {month:12,day:12,offset,stage:offset===0?'birthday':offset>=-3&&offset<0?'anticipation':offset>0&&offset<=3?'afterglow':'ordinary',guidance:offset===0?'今天是Fred生日，至少8套以生日与想念为主，不猜年龄、不编造送礼或见面安排。':offset>=-3&&offset<0?'生日临近，可以轻轻期待，不要提前说今天生日；最多4套提到生日。':offset>0&&offset<=3?'生日刚过，可以延续对新一岁的祝愿，不再说今天生日；最多3套提到生日。':'平常日不必提生日，也不做漫长倒计时。'};
}
export function romanticContext(now=new Date()){
 const day=calendar(now),noon=new Date(day.date+'T12:00:00+08:00');
 const [year,month,date]=day.date.split('-').map(Number),festivals=[];
 if(month===1&&date===1)festivals.push('元旦');
 if(month===12&&(date===24||date===25))festivals.push(date===24?'平安夜':'圣诞节');
 if(month===2&&date===14)festivals.push('情人节');
 if(month===5&&date===20)festivals.push('520');
 if(month===12&&date===31)festivals.push('岁末');
 let lunar=null;
 try{
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-u-ca-chinese',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric'}).formatToParts(noon).map(x=>[x.type,x.value]));
  lunar={month:p.month,day:Number(p.day),leap:/bis|闰/i.test(p.month)};
  if(!lunar.leap){const m=Number(p.month),d=lunar.day;if(m===1&&d<=7)festivals.push('春节');if(m===1&&d===15)festivals.push('元宵节');if(m===7&&d===7)festivals.push('七夕');if(m===8&&d===15)festivals.push('中秋节');}
 }catch{}
 return {date:day.date,year,weekday:['周日','周一','周二','周三','周四','周五','周六'][day.weekday],festivals,lunar,birthday:birthdayContext(day.date),moon:moonContext(noon),season:month>=3&&month<=5?'上海春季':month>=6&&month<=8?'上海夏季':month>=9&&month<=11?'上海秋季':'上海冬季'};
}
export function romanticPrompt(context){
 return `浪漫的日期依据：${JSON.stringify(context)}\n生日主题优先于一般周末主题；节日也可自然带到，但一套只选一个线索，不要每套堆月亮、节日与生日。月相只可写“月亮快圆了”等估算语气，不说精确满月或一定可见；新月也可写想念，不强行凑天象。不能把季节当作当天气温或断言梧桐落叶、花已开。没有特别事件时写普通日子的想念也很好。日期仅用于当前事实，不改变过去事件的发生时间。`;
}
