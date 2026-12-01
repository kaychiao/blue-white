(() => {
 const panel=document.getElementById('messageNote');if(!panel)return;
 const form=document.getElementById('messageForm'),text=document.getElementById('messageText'),send=document.getElementById('messageSend');
 const status=document.getElementById('messageStatus'),counter=document.getElementById('messageCount');
 const token=window.PrivateLinks?.read('letter','blue-white-private-letter')||'';
 const endpoint=window.messageConfig?.endpoint;
 let loaded=false,ready=false,busy=false,pending=null,timer=0,polls=0;
 const say=message=>{status.textContent=message};
 const count=()=>Array.from(text.value).length;
 function update(){form.setAttribute('aria-busy',String(busy));send.textContent=busy?'寄送中…':'寄给我';counter.textContent=count()+' / 500';send.disabled=!ready||busy||!text.value.trim()||count()>500}
 function remember(){try{if(pending)sessionStorage.setItem('blue-white-letter-pending',JSON.stringify({id:pending.id,unconfirmed:pending.unconfirmed,clientSentAt:pending.clientSentAt}));else sessionStorage.removeItem('blue-white-letter-pending')}catch{}}
 try{const saved=JSON.parse(sessionStorage.getItem('blue-white-letter-pending')||'null');if(saved&&/^[0-9a-f-]{36}$/.test(saved.id))pending=saved}catch{}
 async function request(url,options={}){
  const r=await fetch(url,{...options,headers:{Authorization:'Bearer '+token,...options.headers},credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000)});
  let data;try{data=await r.json()}catch{throw Error('connection')}
  if(!r.ok)throw Object.assign(Error(data.error||'connection'),{status:r.status});return data;
 }
 function display(data){
  if(data.status==='notified'){
   say('已经收下，微信提醒也已提交。等我看到，会认真读。');pending=null;remember();return true;
  }
  if(data.status==='uncertain'||data.status==='needs_attention'){
   say('这句话已经存好，微信提醒还没能确认。原文会留在我的私密收件箱里，不用重复发送。');pending=null;remember();return true;
  }
  say('这句话已经存好，正在把提醒寄给我。你可以先去忙，原文会留在私密收件箱里。');return false;
 }
 async function poll(){
  clearTimeout(timer);if(!pending||document.hidden||polls>=20)return;
  const id=pending.id;polls++;
  try{const data=await request(endpoint+'/'+id);if(pending?.id!==id)return;
   if(pending.unconfirmed){pending={id:data.id,unconfirmed:false};remember();text.value='';text.readOnly=false;update()}
   if(display(data))return;
  }catch(e){if(pending?.id!==id)return;if(e.status===404&&pending?.unconfirmed&&!pending.draft){pending=null;remember();say('上一条未查到接收记录，可以重新写给我。');update();return}}
  if(pending&&!document.hidden)timer=setTimeout(poll,4000);
 }
 async function load(){
  if(loaded)return;loaded=true;
  if(!token){say('这是留给你的专属入口。用我发给你的留言链接打开，就可以写给我。');update();return}
  try{
   const r=await fetch(endpoint+'/health',{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(8000)}),data=await r.json();
   if(!r.ok||!data.configured)throw Error('unavailable');
   ready=true;say('想说什么都可以，不用想好怎么开头。');if(pending)poll();
  }catch{loaded=false;say('留言通道暂时没有连上。你写的内容会留在当前页面，可以稍后再试。')}
  update();
 }
 panel.addEventListener('toggle',()=>{if(panel.open)load()});
 text.addEventListener('input',()=>{if(pending&&!pending.unconfirmed){clearTimeout(timer);pending=null;remember();say('上一句话已经存好，你也可以继续写给我。')}if(pending?.unconfirmed&&pending.draft!==text.value.trim()){say('上一条的接收状态还在确认，请先不要修改或重发。');return}update()});
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(!ready||busy||!text.value.trim()||count()>500)return;
  const draft=text.value.trim();
  if(pending&&!pending.unconfirmed){say('上一句话已经收下，正在转达。稍等片刻就好。');return}
  if(pending?.unconfirmed&&pending.draft!==draft){say('请保留刚才那句话再试一次，避免重复寄出。');return}
  if(!pending)pending={id:crypto.randomUUID(),draft,clientSentAt:Date.now(),unconfirmed:true};
  remember();busy=true;text.readOnly=true;update();say('正在收下这句话…');
  try{
   const data=await request(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:pending.id,text:draft,clientSentAt:pending.clientSentAt})});
   pending={id:data.id,unconfirmed:false};remember();text.value='';polls=0;display(data);if(pending)poll();
  }catch(e){
   if(e.status&&e.status<500){pending=null;remember();say(e.status===401?'专属链接没有通过验证，请用我最近发给你的留言链接重新打开。':e.status===429?'先把这一句留在这里，稍等一会儿再寄也可以。': '这句话还没有寄出，请检查字数后再试。')}
   else{remember();say('暂时没能确认是否收下。内容还在；再点一次会核对同一封信，不会新建另一封。');polls=0;poll()}
  }finally{busy=false;text.readOnly=!!pending?.unconfirmed;update()}
 });
 document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden&&pending){polls=0;poll()}});
 window.addEventListener('pagehide',()=>clearTimeout(timer));
 update();
})();
