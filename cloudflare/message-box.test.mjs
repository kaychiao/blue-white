import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
import {MessageBox,messageRoute} from './message-box.mjs';
const invite='i'.repeat(43),admin='a'.repeat(43),secret='token-sensitive-1234567890',owner='owner-user-sensitive-1234567890';
const channel={origin:'https://ilinkai.weixin.qq.com',token:secret,userId:owner,contextToken:'context-sensitive-1234567890',version:'2.4.10',adminKey:admin,archiveKey:Buffer.alloc(32,7).toString('base64url')};
const id='11111111-1111-4111-8111-111111111111',id2='22222222-2222-4222-8222-222222222222',operation='33333333-3333-4333-8333-333333333333';
class Store{
 constructor(){this.map=new Map();this.tail=Promise.resolve()}
 async get(k){return structuredClone(this.map.get(k))}
 async put(k,v){if(typeof k==='object'){for(const [a,b]of Object.entries(k))this.map.set(a,structuredClone(b))}else this.map.set(k,structuredClone(v))}
 async delete(k){return this.map.delete(k)}
 async list({prefix='',reverse=false,limit=Infinity,end}={}){let rows=[...this.map].filter(([k])=>k.startsWith(prefix)&&(!end||k<end)).sort(([a],[b])=>a.localeCompare(b));if(reverse)rows.reverse();return new Map(structuredClone(rows.slice(0,limit)))}
 async transaction(fn){const before=this.tail;let release;this.tail=new Promise(r=>{release=r});await before;const backup=structuredClone(this.map);try{return await fn(this)}catch(e){this.map=backup;throw e}finally{release()}}
 async setAlarm(at){this.alarm=at}
}
function setup(){const storage=new Store(),env={WEIXIN_CHANNEL:JSON.stringify(channel),FRED_MESSAGE_INVITE:invite};const box=new MessageBox({storage},env);env.MESSAGE_BOX={idFromName:x=>x,get:()=>box};return {storage,env,box}}
const req=(path,{method='GET',token=invite,body}={})=>new Request('https://test/messages'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
const submit=(env,text='今天想对你说一句话。',letter=id)=>messageRoute(req('',{method:'POST',body:{id:letter,text,clientSentAt:Date.now()}}),env);

test('Sender access cannot access the owner archive; bad origins, body size and target injection are rejected or ignored',async()=>{
 const {env,storage,box}=setup();let calls=0;const previous=globalThis.fetch;globalThis.fetch=async()=>{calls++;throw Error('no')};
 try{
  assert.equal((await messageRoute(req('',{method:'POST',token:'x'.repeat(43),body:{id,text:'hi'}}),env)).status,401);
  assert.equal((await messageRoute(req('/admin/letters'),env)).status,401);
  assert.equal((await worker.fetch(new Request('https://test/messages',{method:'POST',headers:{Origin:'https://evil.test'}}),env,{})).status,403);
  assert.equal((await submit(env,'x'.repeat(501))).status,400);
  assert.equal((await messageRoute(req('',{method:'POST',body:{id,text:'x'.repeat(9000)}}),env)).status,413);
  const result=await messageRoute(req('',{method:'POST',body:{id,text:'private hello',to:'attacker',clientSentAt:0}}),env);assert.equal(result.status,202);
  const row=await storage.get('message:'+id);assert.equal(row.clientSentAt,null);assert(!JSON.stringify([...storage.map]).includes('private hello'));
  assert.equal(await box.open(row.sealed),'private hello');assert.equal(calls,0);
  assert.equal((await (await messageRoute(req('/'+id),env)).json()).text,undefined);
 }finally{globalThis.fetch=previous}
});
test('Repeated requests are idempotent, changed bodies conflict and rapid new messages are limited',async()=>{
 const {env,storage}=setup();await submit(env);
 assert.equal((await submit(env)).status,202);assert.equal((await submit(env,'changed')).status,409);
 assert.equal((await submit(env,'second',id2)).status,429);assert.equal((await storage.get('counts')).total,1);
});
test('Notification identifies Fred and preserves receipt time, while the encrypted original survives successful notification and reads',async()=>{
 const {env,storage,box}=setup();await submit(env,'A <script>literal</script> private letter');
 const row=await storage.get('message:'+id),time=row.createdAt;let sent;
 const previous=globalThis.fetch;globalThis.fetch=async(url,opts)=>{assert.equal(url,'https://ilinkai.weixin.qq.com/ilink/bot/sendmessage');sent=JSON.parse(opts.body);return Response.json({})};
 try{await box.deliver()}finally{globalThis.fetch=previous}
 assert.equal(sent.msg.to_user_id,owner);assert.match(sent.msg.item_list[0].text_item.text,/Fred 的留言｜请重点关注/);assert.match(sent.msg.item_list[0].text_item.text,/留言时间：.*\d{2}:\d{2}:\d{2}/);assert.match(sent.msg.item_list[0].text_item.text,/提醒发起：/);
 const notified=await storage.get('message:'+id);assert.equal(notified.status,'notified');assert.equal(notified.createdAt,time);assert.equal(notified.readAt,null);assert(notified.events.some(e=>Number.isFinite(e.requestMs)));
 assert(!JSON.stringify([...storage.map]).includes('literal'));assert.equal(await box.open(notified.sealed),'A <script>literal</script> private letter');
 const page=await (await messageRoute(req('/admin/letters',{token:admin}),env)).json();assert.equal(page.letters[0].text,'A <script>literal</script> private letter');assert.equal(page.letters[0].sealed,undefined);
 await messageRoute(req('/admin/read',{token:admin,method:'POST',body:{id,operationId:operation}}),env);
 assert.equal((await storage.get('counts')).unread,0);assert((await storage.get('message:'+id)).readAt);
});
test('Explicit rejections retry; unknown outcomes preserve originals and require deliberate manual resend',async()=>{
 const {env,storage,box}=setup();await submit(env,'Never lose this');const previous=globalThis.fetch;let calls=0;
 globalThis.fetch=async()=>{calls++;return Response.json({ret:123,errmsg:'must not expose provider secrets'})};
 try{await box.deliver();let row=await storage.get('message:'+id);assert.equal(row.status,'queued');assert(row.nextAttemptAt>row.createdAt);assert.equal(await box.open(row.sealed),'Never lose this');assert(!JSON.stringify(row).includes('provider secrets'));
  row.nextAttemptAt=0;await storage.put('message:'+id,row);globalThis.fetch=async()=>{calls++;throw Error('uncertain socket')};await box.deliver();row=await storage.get('message:'+id);assert.equal(row.status,'uncertain');assert.equal(await box.open(row.sealed),'Never lose this');await box.deliver();assert.equal(calls,2);
  const body={id,operationId:operation};assert.equal((await messageRoute(req('/admin/resend',{token:admin,method:'POST',body}),env)).status,200);assert.equal((await storage.get('message:'+id)).status,'queued');assert.equal((await messageRoute(req('/admin/resend',{token:admin,method:'POST',body}),env)).status,200);
 }finally{globalThis.fetch=previous}
});
test('Interrupted sends remain archived; incoming context updates ignore other senders and never save message bodies',async()=>{
 const {env,storage,box}=setup();await submit(env,'Archived forever');const row=await storage.get('message:'+id);await storage.put('message:'+id,{...row,status:'sending'});await box.deliver();assert.equal((await storage.get('message:'+id)).status,'uncertain');assert.equal(await box.open((await storage.get('message:'+id)).sealed),'Archived forever');
 const old=globalThis.fetch;globalThis.fetch=async()=>Response.json({ret:0,get_updates_buf:'next-cursor',msgs:[{from_user_id:'other',context_token:'evil'},{from_user_id:owner,context_token:'fresh-owner-context',item_list:[{type:1,text_item:{text:'do not retain this inbound text'}}]}]});
 try{await box.refreshContext();assert.equal((await storage.get('context')).token,'fresh-owner-context');assert(!JSON.stringify([...storage.map]).includes('do not retain'))}finally{globalThis.fetch=old}
});
test('Marking read while a send is in flight cannot be overwritten by its completion',async()=>{
 const {env,storage,box}=setup();await submit(env);let resolve,started;const ready=new Promise(r=>{started=r}),old=globalThis.fetch;
 globalThis.fetch=()=>{started();return new Promise(r=>{resolve=r})};
 try{const delivery=box.deliver();await ready;await messageRoute(req('/admin/read',{token:admin,method:'POST',body:{id,operationId:operation}}),env);resolve(Response.json({ret:0}));await delivery;const row=await storage.get('message:'+id);assert(row.readAt);assert(row.events.some(e=>e.type==='read'));assert.equal((await storage.get('counts')).unread,0)}finally{globalThis.fetch=old}
});

test('Each queued notification measures its own start and request duration, preserving original receipt times',async()=>{
 const {env,storage,box}=setup(),oldNow=Date.now,oldFetch=globalThis.fetch;let time=oldNow(),calls=0;
 Date.now=()=>time;
 try{
  await submit(env,'First letter',id);time+=31000;await submit(env,'Second letter',id2);
  const firstReceived=(await storage.get('message:'+id)).createdAt,secondReceived=(await storage.get('message:'+id2)).createdAt;
  globalThis.fetch=async()=>{time+=++calls===1?3000:1000;return Response.json({ret:0})};
  await box.deliver();
  const first=await storage.get('message:'+id),second=await storage.get('message:'+id2);
  const a=first.events.find(e=>e.type==='notification_submitted'),b=second.events.find(e=>e.type==='notification_submitted');
  assert.equal(first.createdAt,firstReceived);assert.equal(second.createdAt,secondReceived);
  assert.equal(a.requestMs,3000);assert.equal(b.requestMs,1000);assert.equal(b.queueMs,3000);
  assert.equal(second.events.find(e=>e.type==='attempt_started').at-first.events.find(e=>e.type==='attempt_started').at,3000);
 }finally{Date.now=oldNow;globalThis.fetch=oldFetch}
});

test('Passphrase is verified server-side with durable attempt limits and grants sender-only temporary access',async()=>{
 const {env,storage}=setup();env.FRED_MESSAGE_PASSPHRASE='test-private-phrase';
 const unlock=(passphrase,ip='192.0.2.1')=>messageRoute(new Request('https://test/messages/unlock',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':ip},body:JSON.stringify({passphrase})}),env);
 assert.equal((await messageRoute(req('/access',{token:'x'.repeat(43)}),env)).status,401);
 assert.equal((await messageRoute(req('/access'),env)).status,200);
 for(let i=0;i<5;i++)assert.equal((await unlock('wrong')).status,401);
 assert.equal((await unlock(env.FRED_MESSAGE_PASSPHRASE)).status,429);
 const response=await unlock(env.FRED_MESSAGE_PASSPHRASE,'192.0.2.2');assert.equal(response.status,200);
 const {token}=await response.json();assert.notEqual(token,invite);
 assert.equal((await messageRoute(req('/access',{token}),env)).status,200);
 assert.equal((await messageRoute(req('/admin/letters',{token}),env)).status,401);
 assert(!JSON.stringify([...storage.map]).includes(env.FRED_MESSAGE_PASSPHRASE));
 assert(!JSON.stringify([...storage.map]).includes('192.0.2.'));
 const old=Date.now;try{Date.now=()=>old()+3*86400000;assert.equal((await messageRoute(req('/access',{token}),env)).status,401)}finally{Date.now=old}
});
