import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../assets/js/message.js',import.meta.url),'utf8');
function setup(handler){
 const elements=new Map(),timers=new Map();let timerId=0;const storage=new Map(),posts=[];
 const element=id=>{if(elements.has(id))return elements.get(id);const listeners=new Map(),node={id,value:'',textContent:'',hidden:false,disabled:false,open:false,readOnly:false,setAttribute(){},focus(){},addEventListener(type,fn){listeners.set(type,fn)},async fire(type){return listeners.get(type)?.({preventDefault(){},target:node})},showModal(){node.open=true},close(){node.open=false;listeners.get('close')?.()},getBoundingClientRect(){return {left:0,top:0,right:500,bottom:500}}};elements.set(id,node);return node};
 const panel=element('messageNote');
 vm.runInNewContext(source,{window:{messageConfig:{endpoint:'https://test/messages'},PrivateLinks:{read:()=>'',save:()=>true},addEventListener(){}},document:{getElementById:element,hidden:false,documentElement:{classList:{add(){},remove(){}}},addEventListener(){}},sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},crypto,AbortSignal,setTimeout:fn=>{timers.set(++timerId,fn);return timerId},clearTimeout:id=>timers.delete(id),fetch:async(url,opts)=>{if(url==='https://test/messages'&&opts.method==='POST')posts.push(JSON.parse(opts.body));return handler(url,opts,posts)}});
 return {element,panel,posts,async draft(){await element('messageOpen').fire('click');element('messageText').value='想把今天的一点心情留给你。';await element('messageText').fire('input');await element('messageForm').fire('submit')},async unlock(){element('messageAccessLink').value='test-phrase';await element('messageAccessForm').fire('submit')}};
}
const good=(url,opts)=>url.endsWith('/unlock')?Response.json({token:'s'.repeat(43)}):url.endsWith('/access')?Response.json({authorized:true}):opts.method==='POST'?Response.json({id:JSON.parse(opts.body).id,status:'queued'}, {status:202}):Response.json({status:'notified'});
test('Correct passphrase sends the intended draft once, closes the sheet only after receipt and shows a page notice',async()=>{
 const ui=setup(good);await ui.draft();assert.equal(ui.posts.length,0);assert.equal(ui.element('messageGate').hidden,false);await ui.unlock();assert.equal(ui.posts.length,1);assert.equal(ui.posts[0].text,'想把今天的一点心情留给你。');assert.equal(ui.panel.open,false);assert.equal(ui.element('messageText').value,'');assert.equal(ui.element('messageNotice').hidden,false);assert.equal(ui.element('messageNotice').textContent,'心意已送达，想你，Fred。');
});
test('Incorrect passphrase preserves the draft and keeps the sheet open without submitting a message',async()=>{
 const ui=setup(()=>Response.json({error:'passphrase_rejected'},{status:401}));await ui.draft();await ui.unlock();assert.equal(ui.posts.length,0);assert.equal(ui.panel.open,true);assert(ui.element('messageText').value);assert.match(ui.element('messageStatus').textContent,/没有对上/);
});
test('Closing or going back while verification is in flight cancels automatic sending',async()=>{
 for(const action of ['messageClose','messageBack']){
  let resolve;const ui=setup((url,opts)=>url.endsWith('/unlock')?new Promise(r=>{resolve=r}):good(url,opts));await ui.draft();const verification=ui.unlock();await ui.element(action).fire('click');resolve(Response.json({token:'s'.repeat(43)}));await verification;assert.equal(ui.posts.length,0);assert(ui.element('messageText').value);
 }
});
test('Unknown submission keeps the sheet and retries the same message ID rather than creating a duplicate',async()=>{
 let sends=0;const ui=setup((url,opts)=>{if(url==='https://test/messages'&&opts.method==='POST'){if(++sends===1)throw Error('network');return Response.json({id:JSON.parse(opts.body).id,status:'queued'},{status:202})}if(url.endsWith('/unlock'))return good(url,opts);return Response.json({error:'not_found'},{status:404})});await ui.draft();await ui.unlock();assert.equal(ui.panel.open,true);assert(ui.element('messageText').value);assert.equal(ui.element('messageText').readOnly,true);await ui.element('messageForm').fire('submit');assert.equal(ui.posts.length,2);assert.equal(ui.posts[0].id,ui.posts[1].id);assert.equal(ui.posts[0].text,ui.posts[1].text);assert.equal(ui.panel.open,false);
});
