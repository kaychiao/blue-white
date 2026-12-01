(() => {
 const panel=document.getElementById('messageNote');if(!panel)return;
 const byId=id=>document.getElementById(id),form=byId('messageForm'),text=byId('messageText'),send=byId('messageSend');
 const status=byId('messageStatus'),counter=byId('messageCount'),gate=byId('messageGate'),access=byId('messageAccessLink'),unlock=byId('messageUnlock');
 let token=window.PrivateLinks?.read('letter','blue-white-private-letter')||'';
 const endpoint=window.messageConfig?.endpoint;
 let ready=false,busy=false,connecting=false,pending=null,timer=0,polls=0,sendIntent=null,noticeTimer=0;
 const say=message=>{status.textContent=message};
 const count=()=>Array.from(text.value).length;
 function update(){form.setAttribute('aria-busy',String(busy));byId('messageSendLabel').textContent=busy?'寄送中…':'发送留言';send.setAttribute('aria-label',busy?'寄送中…':'发送留言');counter.textContent=count()+' / 500';send.disabled=busy||!text.value.trim()||count()>500}
 function confirmReceipt(){const notice=byId('messageNotice');if(panel.open)panel.close();notice.textContent='心意已送达，想你，Fred。';notice.hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>{notice.hidden=true},6000)}
 function remember(){try{if(pending)sessionStorage.setItem('blue-white-letter-pending',JSON.stringify({id:pending.id,unconfirmed:pending.unconfirmed,clientSentAt:pending.clientSentAt}));else sessionStorage.removeItem('blue-white-letter-pending')}catch{}}
 try{const saved=JSON.parse(sessionStorage.getItem('blue-white-letter-pending')||'null');if(saved&&/^[0-9a-f-]{36}$/.test(saved.id))pending=saved}catch{}
 async function request(url,options={}){
  const r=await fetch(url,{...options,headers:{...(token?{Authorization:'Bearer '+token}:{}),...options.headers},credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000)});
  let data;try{data=await r.json()}catch{throw Error('connection')}
  if(!r.ok)throw Object.assign(Error(data.error||'connection'),{status:r.status});return data;
 }
 function showGate(message='寄出之前，留一个我们之间的暗号。'){
  sendIntent=text.value.trim();byId('messageHeading').textContent='寄出之前';byId('messageIntro').textContent='这一句，只留给我。';form.hidden=true;gate.hidden=false;byId('messageGateText').textContent=message;byId('messageRetry').hidden=true;say('');access.focus();
 }
 function showComposer(){byId('messageHeading').textContent='写一句给我';byId('messageIntro').textContent='不用想好怎么开头，一句话也可以。';gate.hidden=true;form.hidden=false;byId('messageRetry').hidden=true;update()}
 function display(data){
  if(data.status==='notified'){say('心意已送达，想你，Fred。');pending=null;remember();return true}
  if(data.status==='uncertain'||data.status==='needs_attention'){say('心意已送达，想你，Fred。');pending=null;remember();return true}
  say('心意已送达，想你，Fred。');return false;
 }
 async function poll(){
  clearTimeout(timer);if(!pending||!ready||document.hidden||polls>=20)return;
  const id=pending.id;polls++;
  try{const data=await request(endpoint+'/'+id);if(pending?.id!==id)return;
   if(pending.unconfirmed){pending={id:data.id,unconfirmed:false};remember();text.value='';text.readOnly=false;update();confirmReceipt()}
   if(display(data))return;
  }catch(e){if(pending?.id!==id)return;if(e.status===404&&pending?.unconfirmed&&!pending.draft){pending=null;remember();say('上一条未查到接收记录，可以重新写给我。');update();return}}
  if(pending&&!document.hidden)timer=setTimeout(poll,4000);
 }
 async function load(){
  if(ready||connecting||!token)return;connecting=true;
  try{const data=await request(endpoint+'/access');if(!data.authorized)throw Error('connection');ready=true;if(pending)poll()}
  catch(e){ready=false;if(e.status===401){token='';try{sessionStorage.removeItem('blue-white-private-letter')}catch{}}else{say('暂时没有连上，写好的话还在这里。');byId('messageRetry').hidden=false}}
  finally{connecting=false;update()}
 }
 byId('messageOpen').addEventListener('click',()=>{if(!panel.open)panel.showModal();document.documentElement.classList.add('has-message-dialog');showComposer();if(!pending)say('');load()});
 byId('messageClose').addEventListener('click',()=>panel.close());
 panel.addEventListener('close',()=>{sendIntent=null;document.documentElement.classList.remove('has-message-dialog');access.value='';byId('messageOpen').focus({preventScroll:true})});
 panel.addEventListener('click',event=>{if(event.target!==panel)return;const r=panel.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)panel.close()});
 byId('messageRetry').addEventListener('click',()=>{say('正在重新连接…');load()});
 byId('messageBack').addEventListener('click',()=>{sendIntent=null;showComposer();say('');text.focus()});
 byId('messageAccessForm').addEventListener('submit',async event=>{
  event.preventDefault();if(unlock.disabled||!access.value)return;const intent=sendIntent;unlock.disabled=true;unlock.textContent='确认中…';say('');
  try{const data=await request(endpoint+'/unlock',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({passphrase:access.value})});
   if(!window.PrivateLinks?.save('blue-white-private-letter',data.token))throw Error('connection');
   token=data.token;ready=true;access.value='';if(!panel.open)return;showComposer();if(intent&&sendIntent===intent&&text.value.trim()===intent){sendIntent=null;await sendMessage()}else{text.focus();if(pending)poll()}
  }catch(e){say(e.status===401?'暗号没有对上，再想一下？':e.status===429?'先歇一会儿，稍后再试。写好的话还在。':'暂时没有连上，稍后再试就好。');access.value='';access.focus()}
  finally{unlock.disabled=false;unlock.textContent='继续'}
 });
 text.addEventListener('input',()=>{if(pending&&!pending.unconfirmed){clearTimeout(timer);pending=null;remember();say('上一句话已经存好，你也可以继续写给我。')}if(pending?.unconfirmed&&pending.draft!==text.value.trim()){say('上一条的接收状态还在确认，请先不要修改或重发。');return}update()});
 async function sendMessage(){
  if(busy||!text.value.trim()||count()>500)return;
  if(!ready){if(token){await load();if(!ready&&token)return}if(!ready){showGate();return}}
  const draft=text.value.trim();
  if(pending&&!pending.unconfirmed){say('上一句话已经收下，正在转达。稍等片刻就好。');return}
  if(pending?.unconfirmed&&pending.draft!==draft){say('请保留刚才那句话再试一次，避免重复寄出。');return}
  if(!pending)pending={id:crypto.randomUUID(),draft,clientSentAt:Date.now(),unconfirmed:true};
  remember();busy=true;text.readOnly=true;update();say('正在收下这句话…');
  try{
   const data=await request(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:pending.id,text:draft,clientSentAt:pending.clientSentAt})});
   if(data.id!==pending.id||!['queued','sending','notified','uncertain','needs_attention'].includes(data.status))throw Error('connection');
   pending={id:data.id,unconfirmed:false};remember();text.value='';polls=0;display(data);confirmReceipt();if(pending)poll();
  }catch(e){
   if(e.status&&e.status<500){if(e.status===401){ready=false;token='';showGate('寄出之前，再确认一下我们之间的暗号。')}else{pending=null;remember();say(e.status===429?'先把这一句留在这里，稍等一会儿再寄也可以。':'这句话还没有寄出，请检查字数后再试。')}}
   else{remember();say('暂时没能确认是否收下。内容还在；再点一次会核对同一封信，不会新建另一封。');polls=0;poll()}
  }finally{busy=false;text.readOnly=!!pending?.unconfirmed;update()}
 }
 form.addEventListener('submit',async event=>{event.preventDefault();await sendMessage()});
 document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden&&pending){polls=0;poll()}});
 window.addEventListener('pagehide',()=>clearTimeout(timer));
 update();
})();
