(() => {
 const token=window.PrivateLinks?.read('access','blue-white-inbox-access')||'',endpoint=window.messageConfig?.endpoint;
 const $=id=>document.getElementById(id),list=$('inboxList'),status=$('inboxStatus');
 const names={queued:'已存好，等待提醒',sending:'正在提交微信提醒',notified:'微信提醒已提交',uncertain:'通知结果不明，请重点核查',needs_attention:'提醒失败，请重点核查'};
 const events={accepted:'服务器收到并保存',attempt_started:'发起微信提醒',notification_submitted:'微信接口请求完成（非送达回执）',notification_rejected:'微信明确拒绝',notification_uncertain:'结果不确定，保留待核查',manual_resend:'你手动要求再次提醒',read:'你标记为已读',uncertain:'中断后的提醒结果待核查'};
 const clock=at=>at?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(at))+'（上海）':'未知';
 let next=null,busy=false;
 const element=(tag,text,className)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(className)el.className=className;return el};
 async function api(path,body){
  const r=await fetch(endpoint+'/admin'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(path==='/check'?55000:20000)});
  const data=await r.json();if(!r.ok)throw Object.assign(Error(data.error||'connection'),{status:r.status});return data;
 }
 function connection(data){const c=data.connection;$('inboxConnection').textContent=c?.state==='ready'?'微信通道最近检查正常 · '+clock(c.checkedAt):c?.state==='needs_attention'?'微信通道需要关注。可在 ClawBot 发一句话后重新检查；原文仍在这里。':'微信通道使用已绑定会话，实际送达需在手机确认。'}
 function render(row){
  const article=element('article',undefined,'inbox-letter'+(!row.readAt?' is-unread':''));article.dataset.messageId=row.id;
  const top=element('div',undefined,'inbox-letter-top');top.append(element('strong',row.readAt?'Fred 的留言':'● Fred 的未读留言'),element('time',clock(row.createdAt)));article.append(top,element('p',row.text,'inbox-letter-text'));
  article.append(element('p',(names[row.status]||'等待核查')+' · 实际送达回执：未知\n'+(row.readAt?'已读标记：'+clock(row.readAt):'尚未标记为已读'),'inbox-delivery'));
  const actions=element('div',undefined,'inbox-letter-actions');
  const read=element('button',row.readAt?'已标记为已读':'标为已读');read.type='button';read.disabled=!!row.readAt;
  read.onclick=async()=>{read.disabled=true;try{await api('/read',{id:row.id,operationId:crypto.randomUUID()});await load()}catch{status.textContent='已读状态暂未确认，请刷新核对。';read.disabled=false}};
  const download=element('button','保存这封信');download.type='button';download.onclick=()=>{
   const content=`Fred 的留言\n留言时间：${clock(row.createdAt)}\n通知状态：${names[row.status]}\n实际送达回执：未知\n\n${row.text}\n\n发送记录\n${row.events.map(e=>clock(e.at)+' · '+(events[e.type]||e.type)).join('\n')}`;
   const url=URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'})),a=element('a');a.href=url;a.download='private-letter-'+row.id+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const resend=element('button','再次提醒我');resend.type='button';resend.disabled=row.status==='sending';
  resend.onclick=()=>{
   if(article.querySelector('.inbox-confirm'))return;
   const confirm=element('div','这会再次向你绑定的微信发送原文。如果之前已经送达，可能收到重复提醒。','inbox-confirm');
   const yes=element('button','确认再提醒一次'),no=element('button','取消');yes.type=no.type='button';
   no.onclick=()=>confirm.remove();const operationId=crypto.randomUUID();
   yes.onclick=async()=>{yes.disabled=true;try{await api('/resend',{id:row.id,operationId});await load()}catch{status.textContent='补发请求未确认，请刷新核对，暂时不要重复操作。'}};
   confirm.append(element('br'),yes,no);actions.after(confirm);
  };
  actions.append(read,download,resend);article.append(actions);
  const records=element('details',undefined,'inbox-records'),summary=element('summary','时间与发送记录');records.append(summary);
  records.append(element('p','服务器接收：'+clock(row.createdAt)+(row.clientSentAt?'\n设备发送时间（参考）：'+clock(row.clientSentAt):'')+'\n首次提醒提交：'+clock(row.firstSubmittedAt)+'\n最近提醒提交：'+clock(row.lastSubmittedAt)));
  const log=element('ol');for(const e of row.events){log.append(element('li',clock(e.at)+' · '+(events[e.type]||e.type)+(Number.isFinite(e.queueMs)?' · 排队 '+(e.queueMs/1000).toFixed(1)+' 秒':'')+(Number.isFinite(e.requestMs)?' · 接口耗时 '+(e.requestMs/1000).toFixed(2)+' 秒':'')+(e.reason?' · '+e.reason:'')))}records.append(log);article.append(records);return article;
 }
 async function load(more=false){
  if(busy)return;if(!token){status.textContent='这是私密收件箱，请使用你保存的专属管理链接打开。';$('inboxRefresh').disabled=$('channelCheck').disabled=true;return}
  busy=true;$('inboxRefresh').disabled=true;status.textContent='正在读取保存的来信…';
  try{
   const [meta,page]=await Promise.all([api(''),api('/letters'+(more&&next?'?before='+encodeURIComponent(next):''))]);
   $('unreadCount').textContent=meta.unread+' 封未读';connection(meta);if(!more)list.replaceChildren();
   for(const row of page.letters)list.append(render(row));next=page.next;$('inboxMore').hidden=!next;
   if(!meta.total)list.append(element('p','还没有来信。收到后会留在这里，不会自动清理。','inbox-empty'));
   status.textContent='已保存 '+meta.total+' 封。通知不会自动标记为已读。';
  }catch(e){status.textContent=e.status===401?'管理链接没有通过验证，请用保存的管理链接重新打开。':'暂时没有连上收件箱，请稍后刷新；这不代表服务器中的来信被删除。'}
  finally{busy=false;$('inboxRefresh').disabled=false}
 }
 $('inboxRefresh').onclick=()=>load();$('inboxMore').onclick=()=>load(true);
 $('channelCheck').onclick=async()=>{const button=$('channelCheck');button.disabled=true;status.textContent='正在检查微信通道，可能需要等待几十秒…';try{connection(await api('/check',{}));status.textContent='检查完成。此操作不会发送消息。'}catch{status.textContent='检查暂未完成；来信仍保存在收件箱，可稍后再试。'}finally{button.disabled=false}};
 load();
})();
