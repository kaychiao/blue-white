import {githubSettingsAuthorized} from './github-identity.mjs';
// Private, one-recipient letters. No AI processing and no arbitrary WeChat targets.
const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export function channelConfig(env){
 try{
  const c=JSON.parse(env.WEIXIN_CHANNEL||'{}'),u=new URL(c.origin);
  if(u.protocol!=='https:'||u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash||!(u.hostname==='ilinkai.weixin.qq.com'||u.hostname.endsWith('.weixin.qq.com')))return null;
  if(![c.token,c.userId,c.contextToken,c.adminKey,c.archiveKey].every(x=>typeof x==='string'&&x.length>=16&&x.length<=4096)||!/^\d+\.\d+\.\d+$/.test(c.version))return null;
  if(!/^[A-Za-z0-9_-]{43}$/.test(c.archiveKey))return null;
  return {...c,origin:u.origin};
 }catch{return null}
}
export function messagesConfigured(env){return Boolean(env.MESSAGE_BOX&&channelConfig(env)&&typeof env.FRED_MESSAGE_INVITE==='string'&&env.FRED_MESSAGE_INVITE.length>=32)}
export async function authorized(request,secret){
 if(typeof secret!=='string'||secret.length<32)return false;
 const token=request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{32,128})$/)?.[1];
 if(!token)return false;
 const digest=async x=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x)));
 const [a,b]=await Promise.all([digest(token),digest(secret)]);let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];return diff===0;
}
async function senderSession(secret,day=Math.floor(Date.now()/86400000)){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('sender-session:'+day)));
 return btoa(String.fromCharCode(...signature)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
async function limitedJson(request){
 if(!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json'))throw Error('content_type');
 if(Number(request.headers.get('Content-Length'))>8192)throw Error('body_too_large');
 const reader=request.body?.getReader();if(!reader)throw Error('invalid_body');
 let size=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192){await reader.cancel();throw Error('body_too_large')}chunks.push(value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length}
 try{return JSON.parse(new TextDecoder().decode(bytes))}catch{throw Error('invalid_body')}
}
export async function messageRoute(request,env){
 const path=new URL(request.url).pathname;
 if(path==='/messages/health'&&request.method==='GET')return json({configured:messagesConfigured(env)});
 if(!messagesConfigured(env))return json({error:'messages_unavailable'},503);
 if(path==='/messages/unlock'&&request.method==='POST'){
  let data;try{data=await limitedJson(request)}catch{return json({error:'invalid_body'},400)}
  if(typeof data.passphrase!=='string'||data.passphrase.length>128)return json({error:'invalid_passphrase'},400);
  const ip=request.headers.get('CF-Connecting-IP')||'unknown';
  const client=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ip)))).map(x=>x.toString(16).padStart(2,'0')).join('');
  return env.MESSAGE_BOX.get(env.MESSAGE_BOX.idFromName('private-fred-letters-v1')).fetch(new Request('https://messages.internal/unlock',{method:'POST',body:JSON.stringify({passphrase:data.passphrase,client})}));
 }
 if(path==='/messages/settings'&&request.method==='POST'){
  if(!await githubSettingsAuthorized(request))return json({error:'unauthorized'},401);
  let data;try{data=await limitedJson(request)}catch{return json({error:'invalid_body'},400)}
  if(typeof data.passphrase!=='string'||!data.passphrase.trim()||data.passphrase.length>128||/[\r\n\u0000]/.test(data.passphrase))return json({error:'invalid_passphrase'},400);
  return env.MESSAGE_BOX.get(env.MESSAGE_BOX.idFromName('private-fred-letters-v1')).fetch(new Request('https://messages.internal/settings',{method:'POST',body:JSON.stringify({passphrase:data.passphrase})}));
 }
 const admin=path==='/messages/admin'||path.startsWith('/messages/admin/');
 let permitted=await authorized(request,admin?channelConfig(env).adminKey:env.FRED_MESSAGE_INVITE);
 if(!admin&&!permitted){const response=await env.MESSAGE_BOX.get(env.MESSAGE_BOX.idFromName('private-fred-letters-v1')).fetch(new Request('https://messages.internal/verify',{headers:request.headers}));permitted=(await response.json()).authorized===true}
 if(!permitted)return json({error:'invitation_required'},401);
 const box=env.MESSAGE_BOX.get(env.MESSAGE_BOX.idFromName('private-fred-letters-v1'));
 if(!admin&&path==='/messages/access'&&request.method==='GET')return json({authorized:true});
 if(admin){
  if(request.method==='GET'&&(path==='/messages/admin'||path==='/messages/admin/letters')){
   const q=new URL(request.url).searchParams.get('before')||'';
   if(q&&!/^index:[0-9]{13}:[0-9a-f-]{36}$/.test(q))return json({error:'invalid_cursor'},400);
   return box.fetch(new Request('https://messages.internal'+path.slice(9)+(q?'?before='+encodeURIComponent(q):'')));
  }
  if(request.method==='POST'&&['/messages/admin/read','/messages/admin/resend','/messages/admin/check'].includes(path)){
   let body;try{body=await limitedJson(request)}catch{return json({error:'invalid_body'},400)}
   if(!path.endsWith('/check')&&(!idPattern.test(body?.id)||!idPattern.test(body?.operationId)))return json({error:'invalid_message'},400);
   return box.fetch(new Request('https://messages.internal'+path.slice(9),{method:'POST',body:JSON.stringify(body)}));
  }
  return json({error:'not_found'},404);
 }
 if(request.method==='POST'&&path==='/messages'){
  let data;try{data=await limitedJson(request)}catch(e){return json({error:e.message},e.message==='body_too_large'?413:400)}
  if(!idPattern.test(data?.id)||typeof data.text!=='string')return json({error:'invalid_message'},400);
  const text=data.text.replace(/\r\n?/g,'\n').trim();
  if(!text||Array.from(text).length>500||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text))return json({error:'invalid_message'},400);
  return box.fetch(new Request('https://messages.internal/submit',{method:'POST',body:JSON.stringify({id:data.id.toLowerCase(),text,clientSentAt:Number.isFinite(data.clientSentAt)&&Math.abs(Date.now()-data.clientSentAt)<300000?data.clientSentAt:null})}));
 }
 const match=path.match(/^\/messages\/([0-9a-f-]+)$/i);
 if(request.method==='GET'&&match&&idPattern.test(match[1]))return box.fetch(new Request('https://messages.internal/status/'+match[1].toLowerCase()));
 return json({error:'not_found'},404);
}
export class MessageBox{
 constructor(state,env){this.state=state;this.env=env;this.delivery=null;this.poll=null}
 async fetch(request){
  const path=new URL(request.url).pathname;
  if(path==='/settings'){const {passphrase}=await request.json();const verifier=await this.passphraseDigest(passphrase);await this.state.storage.put('passphrase-setting',{verifier,updatedAt:Date.now()});return json({updated:true})}
  if(path==='/verify'){const setting=await this.passphraseSetting(),day=Math.floor(Date.now()/86400000);if(!setting)return json({authorized:false});const secret=this.env.FRED_MESSAGE_INVITE+setting.verifier;return json({authorized:await authorized(request,await senderSession(secret,day))||await authorized(request,await senderSession(secret,day-1))})}
  if(path==='/unlock')return this.unlock(await request.json());
  if(path==='/submit')return this.submit(await request.json());
  if(path.startsWith('/status/')){const row=await this.state.storage.get('message:'+path.split('/').pop());return row?json({id:row.id,status:row.status,acceptedAt:row.createdAt,submittedAt:row.lastSubmittedAt||null}):json({error:'not_found'},404)}
  if(path==='/admin'){
   const counts=await this.state.storage.get('counts')||{total:0,unread:0};
   return json({configured:true,...counts,connection:await this.state.storage.get('connection')||{state:'seeded'}});
  }
  if(path==='/admin/letters'){
   const before=new URL(request.url).searchParams.get('before');
   const index=await this.state.storage.list({prefix:'index:',reverse:true,limit:21,...(before?{end:before}:{})});
   const entries=[...index.entries()],page=entries.slice(0,20),letters=[];
   for(const [,id]of page){const row=await this.state.storage.get('message:'+id);if(row)letters.push({...row,sealed:undefined,hash:undefined,text:await this.open(row.sealed)})}
   return json({letters,next:entries.length>20?page[page.length-1][0]:null});
  }
  if(path==='/admin/read'||path==='/admin/resend'){
   const data=await request.json(),key='message:'+data.id,now=Date.now();
   const result=await this.state.storage.transaction(async store=>{
    const row=await store.get(key);if(!row)return {error:'not_found',code:404};
    if(path.endsWith('/read')){
     if(!row.readAt){row.readAt=now;row.events.push({at:now,type:'read'});await store.put(key,row);const c=await store.get('counts')||{total:1,unread:1};await store.put('counts',{...c,unread:Math.max(0,c.unread-1)})}
    }else{
     if(row.lastResendOperation===data.operationId)return {id:row.id,status:row.status};
     if(row.status==='sending'||(row.lastResendAt&&now-row.lastResendAt<60000))return {error:'slow_down',code:429};
     row.status='queued';row.nextAttemptAt=0;row.autoAttempts=0;row.lastResendAt=now;row.lastResendOperation=data.operationId;row.events.push({at:now,type:'manual_resend'});await store.put(key,row);await store.put('outbox:'+row.id,row.id);
    }
    return {id:row.id,status:row.status};
   });
   if(result.error)return json({error:result.error},result.code);
   if(path.endsWith('/resend')){await this.state.storage.setAlarm(now+1000)}
   return json(result);
  }
  if(path==='/admin/check'){
   await this.refreshContext();const c=channelConfig(this.env);
   try{await this.api('/ilink/bot/getconfig',{ilink_user_id:c.userId,context_token:(await this.state.storage.get('context'))?.token||c.contextToken},10000);await this.state.storage.put('connection',{state:'ready',checkedAt:Date.now()})}catch(e){await this.state.storage.put('connection',{state:'needs_attention',checkedAt:Date.now(),reason:e.message})}
   return json({connection:await this.state.storage.get('connection')});
  }
  if(path==='/tick'){await this.refreshContext();await this.deliver();return json({ok:true})}
  return json({error:'not_found'},404);
 }
 async passphraseDigest(value){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(x=>x.toString(16).padStart(2,'0')).join('')}
 async passphraseSetting(){return await this.state.storage.get('passphrase-setting')||(this.env.FRED_MESSAGE_PASSPHRASE?{verifier:await this.passphraseDigest(this.env.FRED_MESSAGE_PASSPHRASE)}:null)}
 async unlock({passphrase,client}){
  const setting=await this.passphraseSetting();if(!setting)return json({error:'unlock_unavailable'},503);
  const now=Date.now(),window=15*60000;
  const result=await this.state.storage.transaction(async store=>{
   for(const [key,value]of await store.list({prefix:'unlock:',limit:32})){if(now-value.start>=window)await store.delete(key)}
   const key='unlock:'+client,prior=await store.get(key),global=await store.get('unlock-global');
   const local=prior&&now-prior.start<window?prior:{start:now,count:0};
   const total=global&&now-global.start<3600000?global:{start:now,count:0};
   if(local.count>=5||total.count>=100)return {error:'slow_down',code:429};
   await store.put(key,{...local,count:local.count+1});await store.put('unlock-global',{...total,count:total.count+1});
   const digest=async value=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
   const [a,b]=await Promise.all([digest(await this.passphraseDigest(passphrase)),digest(setting.verifier)]);let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];
   return diff?{error:'passphrase_rejected',code:401}:{token:await senderSession(this.env.FRED_MESSAGE_INVITE+setting.verifier)};
  });
  return result.error?json({error:result.error},result.code):json(result);
 }
 async submit({id,text,clientSentAt}){
  const now=Date.now(),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))).map(x=>x.toString(16).padStart(2,'0')).join('');
  const sealed=await this.seal(text);
  const result=await this.state.storage.transaction(async store=>{
   const existing=await store.get('message:'+id);
   if(existing)return existing.hash===hash?{id,status:existing.status,acceptedAt:existing.createdAt}:{error:'id_conflict',code:409};
   const limits=await store.get('limits')||{last:0,window:now,hour:0,day:0,date:''};
   const date=new Date(now+28800000).toISOString().slice(0,10);
   if(now-limits.last<30000)return {error:'slow_down',code:429};
   if(limits.date!==date){limits.day=0;limits.date=date}
   if(now-limits.window>=3600000){limits.window=now;limits.hour=0}
   if(limits.hour>=10||limits.day>=30)return {error:'daily_limit',code:429};
   await store.put('message:'+id,{id,sealed,hash,status:'queued',createdAt:now,clientSentAt,readAt:null,attempts:0,autoAttempts:0,events:[{at:now,type:'accepted'}]});
   await store.put('index:'+String(now).padStart(13,'0')+':'+id,id);await store.put('outbox:'+id,id);
   const counts=await store.get('counts')||{total:0,unread:0};await store.put('counts',{total:counts.total+1,unread:counts.unread+1});
   await store.put('limits',{...limits,last:now,hour:limits.hour+1,day:limits.day+1});
   return {id,status:'queued',acceptedAt:now};
  });
  if(result.error)return json({error:result.error},result.code);
  await this.state.storage.setAlarm(now+1000);
  if(this.state.waitUntil)this.state.waitUntil(this.deliver());
  return json(result,202);
 }
 async cryptoKey(){
  if(!this.key){const raw=channelConfig(this.env).archiveKey.replace(/-/g,'+').replace(/_/g,'/');this.key=crypto.subtle.importKey('raw',Uint8Array.from(atob(raw),c=>c.charCodeAt(0)),{name:'AES-GCM'},false,['encrypt','decrypt'])}
  return this.key;
 }
 async seal(text){
  const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},await this.cryptoKey(),new TextEncoder().encode(text)));
  return {iv:btoa(String.fromCharCode(...iv)),cipher:btoa(String.fromCharCode(...cipher))};
 }
 async open(sealed){
  const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(sealed.iv)},await this.cryptoKey(),bytes(sealed.cipher)));
 }
 async patch(key,fields,event){return this.state.storage.transaction(async store=>{const row=await store.get(key);if(row)await store.put(key,{...row,...fields,events:event?[...row.events,event]:row.events})})}
 async alarm(){await this.deliver()}
 async refreshContext(){
  if(this.poll)return this.poll;
  this.poll=this.pollContext().finally(()=>{this.poll=null});return this.poll;
 }
 async pollContext(){
  const c=channelConfig(this.env);if(!c)return;
  const cursor=await this.state.storage.get('cursor')||'';
  try{
   const data=await this.api('/ilink/bot/getupdates',{get_updates_buf:cursor},38000);
   let newest=null;
   for(const m of data.msgs||[]){if(m.from_user_id===c.userId&&typeof m.context_token==='string'&&m.context_token)newest={token:m.context_token,at:Date.now()}}
   // Ignore incoming message bodies: this feature is one-way, not an auto-reply agent.
   const changes={connection:{state:'ready',checkedAt:Date.now()}};
   if(newest)changes.context=newest;
   if(typeof data.get_updates_buf==='string'&&data.get_updates_buf)changes.cursor=data.get_updates_buf;
   await this.state.storage.put(changes);
  }catch(e){if(e.message!=='transport')await this.state.storage.put('connection',{state:'needs_attention',checkedAt:Date.now(),reason:e.message})}
 }
 async api(path,body,timeout=15000){
  const c=channelConfig(this.env),parts=c.version.split('.').map(Number);
  const headers={'Content-Type':'application/json',AuthorizationType:'ilink_bot_token',Authorization:'Bearer '+c.token,'iLink-App-Id':'bot','iLink-App-ClientVersion':String((parts[0]<<16)|(parts[1]<<8)|parts[2]),'X-WECHAT-UIN':btoa(String(crypto.getRandomValues(new Uint32Array(1))[0]))};
  let response;try{response=await fetch(c.origin+path,{method:'POST',headers,body:JSON.stringify({...body,base_info:{channel_version:c.version,bot_agent:'BlueWhiteLetters/1.0'}}),signal:AbortSignal.timeout(timeout),redirect:'manual'})}catch{throw Error('transport')}
  if(!response.ok)throw Error('http_'+response.status);
  let data;try{data=await response.json()}catch{throw Error('invalid_response')}
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('invalid_response');
  if((data.ret??0)!==0||(data.errcode??0)!==0)throw Error('provider_rejected');
  return data;
 }
 async deliver(){
  if(this.delivery)return this.delivery;
  this.delivery=this.drain().finally(()=>{this.delivery=null});return this.delivery;
 }
 async drain(){
  const store=this.state.storage,c=channelConfig(this.env);if(!c)return;
  const rows=await store.list({prefix:'outbox:'});let processed=0;
  // Outbox entries are separate from the permanent encrypted archive.
  for(const [outbox,id]of rows){
   const now=Date.now();
   const key='message:'+id,row=await store.get(key);
   if(!row){await store.delete(outbox);continue}
   // A stopped isolate may already have sent. Keep the original and flag for review.
   if(row.status==='sending'){await this.patch(key,{status:'uncertain'},{at:now,type:'uncertain'});await store.delete(outbox);continue}
   if(row.status!=='queued'){await store.delete(outbox);continue}
   if(processed>=3)continue;
   if(row.nextAttemptAt&&row.nextAttemptAt>now)continue;
   processed++;
   const context=(await store.get('context'))?.token||c.contextToken;
   const sending=await store.transaction(async tx=>{const current=await tx.get(key);if(current.status!=='queued')return null;const value={...current,status:'sending',attempts:current.attempts+1,autoAttempts:(current.autoAttempts||0)+1,events:[...current.events,{at:now,type:'attempt_started'}]};await tx.put(key,value);return value});
   if(!sending)continue;
   const clock=t=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(t));
   const text=`💌【Fred 的留言｜请重点关注】\n来自 Blue & White 的专属留言入口\n留言时间：${clock(row.createdAt)}\n提醒发起：${clock(now)}\n上海时间 · 间隔 ${Math.max(0,Math.round((now-row.createdAt)/1000))} 秒\n\n${await this.open(row.sealed)}\n\n—— 这是留给你的私信，请找个空隙认真看。`;
   try{
    await this.api('/ilink/bot/sendmessage',{msg:{from_user_id:'',to_user_id:c.userId,client_id:'blue-white-letter-'+row.id,message_type:2,message_state:2,context_token:context,item_list:[{type:1,text_item:{text}}]}});
    // Submission is not delivery/read confirmation. Keep the encrypted original forever.
    const ended=Date.now();await this.patch(key,{status:'notified',firstSubmittedAt:row.firstSubmittedAt||ended,lastSubmittedAt:ended},{at:ended,type:'notification_submitted',queueMs:now-row.createdAt,requestMs:ended-now});await store.delete(outbox);
   }catch(e){
    const ended=Date.now(),rejected=/^(provider_rejected|http_(400|401|403|404|409|422|429))$/.test(e.message);
    const event={at:ended,type:rejected?'notification_rejected':'notification_uncertain',reason:e.message,requestMs:ended-now};
    if(rejected&&sending.autoAttempts<5){const wait=[60000,300000,900000,3600000][sending.autoAttempts-1];await this.patch(key,{status:'queued',nextAttemptAt:ended+wait},event)}
    else{await this.patch(key,{status:rejected?'needs_attention':'uncertain'},event);await store.delete(outbox)}
    await store.put('connection',{state:'needs_attention',checkedAt:Date.now(),reason:e.message});
   }
  }
  // Archive content and attempt timestamps are never automatically deleted.
  const remaining=await store.list({prefix:'outbox:'});
  if(remaining.size){let next=Infinity;for(const id of remaining.values()){const row=await store.get('message:'+id);if(row?.status==='queued')next=Math.min(next,Math.max(Date.now()+1000,row.nextAttemptAt||0))}if(Number.isFinite(next))await store.setAlarm(next)}
 }
}
