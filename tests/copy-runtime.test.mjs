import {timeContext} from '../lib/copy/context.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import deckAPI from '../assets/js/copy-deck.js';
import {ensureNovel,recentHistory} from '../lib/copy/novelty.mjs';
import {birthdayContext,moonContext,romanticContext} from '../lib/copy/romantic-context.mjs';
import {createBatch} from '../lib/copy/service.mjs';
import {validate} from '../lib/copy/generation.mjs';
import {CopyPool} from '../cloudflare/copy-pool.mjs';
import worker from '../cloudflare/worker.mjs';
import {notesFixture} from './fixtures/copy.mjs';
const memory=()=>{const data=new Map();return{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)}};
test('Read ledger uses the whole batch exactly once, survives reload and shares storage between tabs',()=>{
 const store=memory();let now=Date.now();const notes=notesFixture().notes;
 const a=deckAPI.createDeck(store,()=>now,()=>.5),b=deckAPI.createDeck(store,()=>now,()=>.3);const titles=new Set();
 for(let i=0;i<notes.length;i++){const n=(i%2?a:b).choose(notes);assert(n);assert(!titles.has(n.title));titles.add(n.title)}
 assert.equal(a.choose(notes),null);assert.equal(deckAPI.createDeck(store,()=>now).choose(notes),null);
 now+=7*86400000+1;assert(a.choose(notes));
 const broken=deckAPI.createDeck({getItem(){throw Error('denied')},setItem(){throw Error('denied')}},()=>now,()=>0);
 assert(broken.choose([notes[0]]));assert.equal(broken.choose([notes[0]]),null,'denied storage still retains session history');
 const quota=deckAPI.createDeck({getItem:()=>null,setItem(){throw Error('quota')}},()=>now);assert(quota.choose([notes[0]]));assert.equal(quota.choose([notes[0]]),null,'readable but unwritable storage must not erase memory');
});
test('Server rejects repeated fields, punctuation-only changes and superficial rewrites',()=>{
 const fixture=notesFixture();assert.doesNotThrow(()=>validate(fixture));assert.doesNotThrow(()=>ensureNovel(fixture,[]));
 const history=[{generatedAt:new Date().toISOString(),notes:[fixture.notes[0]]}];
 assert.throws(()=>ensureNovel(fixture,history),/repeated title/);
 const copy=structuredClone(fixture);copy.notes[0].title='请把一点时间留在这里，等你有空时路过。';copy.notes[0].body='想和你找条安静的小路走到哪儿算哪儿！';
 assert.throws(()=>ensureNovel(copy,history),/repeated body/);
 const similar=structuredClone(fixture);similar.notes[0].title='把一点时间放在这里，等你有空时路过。';similar.notes[0].body+='可以吗';similar.notes[0].personal+='好吗';similar.notes[0].code+='也好';similar.notes[0].thought+='呢';
 assert.throws(()=>ensureNovel(similar,history),/too similar/);
 const old={generatedAt:new Date(Date.now()-8*86400000).toISOString(),notes:fixture.notes};assert.deepEqual(recentHistory([old]),[]);
});
test('Birthday context is annual, correct at Shanghai midnight, and changes across the seven-day window',()=>{
 for(const [day,stage]of [['08','ordinary'],['09','anticipation'],['11','anticipation'],['12','birthday'],['13','afterglow'],['15','afterglow'],['16','ordinary']])assert.equal(birthdayContext('2026-12-'+day).stage,stage);
 assert.equal(birthdayContext('2027-12-12').stage,'birthday');
 assert.equal(romanticContext(new Date('2026-12-11T15:59:59Z')).birthday.stage,'anticipation');
 assert.equal(romanticContext(new Date('2026-12-11T16:00:00Z')).birthday.stage,'birthday');
 assert(romanticContext(new Date('2026-02-17T04:00:00Z')).festivals.includes('春节'));
 assert(romanticContext(new Date('2026-09-25T04:00:00Z')).festivals.includes('中秋节'));
 assert(romanticContext(new Date('2026-12-25T04:00:00Z')).festivals.includes('圣诞节'));
});
test('Moon estimates distinguish a near-full moon and a new moon without claiming exact visibility',()=>{
 assert(moonContext(new Date('2000-01-06T18:14:00Z')).nearNew);
 assert(moonContext(new Date('2000-01-21T04:40:00Z')).nearFull);
 for(const date of ['2026-01-01','2026-12-12','2027-07-07']){const moon=moonContext(new Date(date));assert(moon.phase>=0&&moon.phase<=1);assert(moon.illuminationEstimate>=0&&moon.illuminationEstimate<=1);assert.match(moon.label,/估算/);assert.match(moon.precision,/可见性未知/)}
});
test('Generation gives birthday priority and keeps private preferences out of public batch output',async()=>{
 let calls=0;const env={GEMINI_API_KEY:'test-secret',FRED_PROFILE:'{"recipient":"Fred","privateMarker":"private-input-only"}',AI_ACTIVITY_SEARCH:'false',FRED_PREFERENCES:'{"outingPreferences":["喜欢梧桐区的短程散步"]}'};
 const batch=await createBatch({env,style:'写温柔的短笺。',weatherData:null,now:new Date('2026-12-12T04:00:00Z'),fetcher:async(url,options)=>{
  calls++;const prompt=JSON.parse(options.body).contents[0].parts[0].text;assert.match(prompt,/今天是Fred生日/);assert.match(prompt,/生日主题优先/);assert.match(prompt,/梧桐区/);assert.match(prompt,/不许猜测/);
  return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(notesFixture())}]}}]});
 }});
 assert.equal(calls,2);assert.equal(batch.romance.birthday,'birthday');assert.equal(batch.policyVersion,6);assert(!JSON.stringify(batch).includes('private-input-only'));assert(!JSON.stringify(batch).includes('test-secret'));
});
test('Durable pool coalesces simultaneous requests, observes 90-minute gate and never accepts duplicate regeneration',async()=>{
 const RealDate=Date,oldFetch=globalThis.fetch;let now=Date.parse('2026-12-12T04:00:00Z'),generationCalls=0,weatherCalls=0;
 globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}};
 const data=new Map();const storage={get:async k=>structuredClone(data.get(k)),put:async(k,v)=>{if(typeof k==='string')data.set(k,structuredClone(v));else for(const [a,b]of Object.entries(k))data.set(a,structuredClone(b))},list:async({prefix})=>new Map([...data].filter(([k])=>k.startsWith(prefix)).map(([k,v])=>[k,structuredClone(v)])),delete:async k=>data.delete(k)};
 globalThis.fetch=async url=>{if(String(url).endsWith('/weather')){weatherCalls++;return Response.json({})}generationCalls++;await new Promise(resolve=>setImmediate(resolve));return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(notesFixture())}]}}]})};
 try{
  const pool=new CopyPool({storage},{GEMINI_API_KEY:'secret',FRED_PROFILE:'{"recipient":"Fred"}',AI_ACTIVITY_SEARCH:'false'});
  const responses=await Promise.all([pool.fetch(),pool.fetch(),pool.fetch()]);const batch=(await responses[0].json()).batch;
  assert.equal(generationCalls,2);assert.equal(weatherCalls,1);assert.equal(batch.notes.length,12);
  await pool.fetch();assert.equal(generationCalls,2);
  now+=90*60000;const pending=await(await pool.fetch()).json();assert.equal(generationCalls,5);assert.equal(pending.batch.generatedAt,batch.generatedAt);assert.equal(pending.error,'generation_pending');
  await pool.fetch();assert.equal(generationCalls,5,'failure cooldown prevents repeated billed requests');
  assert.equal([...data.keys()].filter(k=>k.startsWith('history:')).length,1);
  now+=11*60000;data.set('attempt',{at:now-11*60000,date:'2026-12-12',count:24});await pool.fetch();assert.equal(generationCalls,5,'daily cap cannot be bypassed with query parameters');
 }finally{globalThis.Date=RealDate;globalThis.fetch=oldFetch}
});
test('Worker only exposes fixed copy route; health reports presence without leaking secrets',async()=>{
 let requests=0;const env={GEMINI_API_KEY:'do-not-leak',FRED_PROFILE:'{"recipient":"Fred","marker":"private-profile"}',COPY_POOL:{idFromName:name=>{assert.equal(name,'fred-shared-copy-v1');return 'id'},get:()=>({fetch:async req=>{requests++;assert.equal(new URL(req.url).pathname,'/pool');return Response.json({batch:null,nextCheckAt:123})}})}};
 const request=path=>new Request('https://example.test'+path,{headers:{Origin:'https://kaychiao.github.io'}});
 assert.equal((await worker.fetch(request('/copy'),{},{})).status,503);
 const health=await(await worker.fetch(request('/copy/health'),env,{})).json();assert.equal(health.configured,true);assert(!JSON.stringify(health).includes('do-not-leak'));assert.equal(requests,0);
 const res=await worker.fetch(request('/copy?prompt=evil&force=true'),env,{});assert.equal(requests,1);assert.equal(res.headers.get('Cache-Control'),'no-store');assert.equal(res.headers.get('Access-Control-Allow-Origin'),'https://kaychiao.github.io');
});
test('Full page letter selection never falls back to manual copy after exhausting an AI batch; reload retains the last letter',async()=>{
 const store=memory(),fixture=notesFixture(),day='2026-12-12';
 const files=await Promise.all(['copy-context','copy-title','copy-deck','app'].map(name=>readFile(new URL('../assets/js/'+name+'.js',import.meta.url),'utf8')));
 function run(){
  const elements={};const element=()=>({children:[],style:{},classList:{toggle(){}},append(...x){this.children.push(...x)},replaceChildren(){this.children=[]},addEventListener(){},textContent:''});
  const c={Date:class extends Date{constructor(...args){super(...(args.length?args:[day+'T04:00:00Z']))}},Intl,Math,Object,Array,Set,Number,localStorage:store,requestAnimationFrame(){},ResizeObserver:class{observe(){}},document:{getElementById:id=>elements[id]??=(element()),createElement:element,createTextNode:text=>({textContent:text}),querySelector:element},addEventListener(){},dailyCopy:{titleLines:[],bodyPairs:[],personal:[],codeBits:[],thoughts:[]}};
  c.window=c;c.aiCopy={policyVersion:6,slotKey:timeContext(new Date(day+'T04:00:00Z')).slotKey,expiresAt:new Date(timeContext(new Date(day+'T04:00:00Z')).endAt).toISOString(),generatedFor:day,validUntil:day,dayType:'weekend',generatedAt:day+'T04:00:00Z',notes:fixture.notes};
  vm.createContext(c);for(const source of files)vm.runInContext(source,c);
  return {c,elements};
 }
 const {c,elements}=run(),seen=new Set([elements.poem.textContent]);
 for(let i=1;i<12;i++){c.makeCopy();assert(!seen.has(elements.poem.textContent));seen.add(elements.poem.textContent)}
 const last=elements.poem.textContent;c.makeCopy();assert.equal(elements.poem.textContent,last);assert.equal(c.copyExhausted,true);
 const reload=run();assert.equal(reload.elements.poem.textContent,last);assert.equal(reload.c.copyExhausted,true);assert.match(reload.elements.shuffle.textContent,/等下一封/);
});
test('Browser supply prefetches on demand, pauses while hidden and checks again at a new Shanghai date',async()=>{
 let now=Date.parse('2026-12-12T04:00:00Z'),calls=0,timer;const events={},pageEvents={},store=memory();let hidden=false;
 const batch=()=>({policyVersion:6,generatedFor:new Date(now+8*3600000).toISOString().slice(0,10),validUntil:new Date(now+8*3600000).toISOString().slice(0,10),dayType:'weekend',generatedAt:new Date(now).toISOString(),notes:notesFixture().notes});
 const calendar=()=>({date:new Date(now+8*3600000).toISOString().slice(0,10)});
 const c={Date:{now:()=>now,parse:Date.parse},JSON,Array,Number,Math,AbortSignal,Event,localStorage:store,makeCopy(){},setTimeout(fn,ms){timer={fn,ms};return 1},clearTimeout(){timer=null},document:{get hidden(){return hidden},addEventListener:(e,fn)=>events[e]=fn,dispatchEvent(){}},window:{copyConfig:{endpoint:'https://example.test/copy'},CopyContext:{calendar,timeContext:()=>timeContext(new Date(now)),usableBatch:b=>b?.policyVersion===6&&b.generatedFor===calendar().date},copyTitleParts:()=>({}),addEventListener:(e,fn)=>pageEvents[e]=fn},fetch:async()=>{calls++;return{ok:true,json:async()=>({batch:batch(),nextCheckAt:now+90*60000})}}};
 vm.runInNewContext(await readFile(new URL('../assets/js/copy-supply.js',import.meta.url),'utf8'),c);
 const flush=()=>new Promise(resolve=>setImmediate(resolve));await flush();assert.equal(calls,1);assert.equal(c.window.CopySupply.batches().length,1);assert.equal(timer.ms,90*60000);
 await c.window.CopySupply.request();assert.equal(calls,1,'manual clicks cannot force generation');
 hidden=true;events.visibilitychange();assert.equal(timer,null);now+=90*60000;hidden=false;events.visibilitychange();await flush();assert.equal(calls,2);
 now=Date.parse('2026-12-12T15:55:00Z');await c.window.CopySupply.request();await flush();assert.equal(calls,3);assert(timer.ms<=301000,'next check is capped at Shanghai midnight');
 now=Date.parse('2026-12-12T16:00:02Z');await timer.fn();await flush();assert.equal(calls,4,'new date bypasses yesterday’s check interval');
 pageEvents.pagehide();assert.equal(timer,null);
});
test('Cached AI replaces initial fallback immediately without waiting for the network or interrupting an AI letter',async()=>{
 const source=await readFile(new URL('../assets/js/copy-supply.js',import.meta.url),'utf8');
 const now=Date.parse('2026-12-12T04:00:00Z'),batch={policyVersion:6,generatedFor:'2026-12-12',validUntil:'2026-12-12',dayType:'weekend',generatedAt:new Date(now).toISOString(),notes:notesFixture().notes};
 const store=memory();store.setItem('bw-copy-pool-v1',JSON.stringify([batch]));
 for(const alreadyAI of [false,true]){
  let changes=0,finish;
  const c={Date:{now:()=>now,parse:Date.parse},JSON,Array,Number,Math,AbortSignal,Event,localStorage:store,setTimeout(){return 1},clearTimeout(){},document:{hidden:false,addEventListener(){},dispatchEvent(){}},window:{currentCopyIsAI:alreadyAI,copyConfig:{endpoint:'https://example.test/copy'},CopyContext:{timeContext:()=>timeContext(new Date(now)),calendar:()=>({date:'2026-12-12'}),usableBatch:b=>b?.policyVersion===6&&b.generatedFor==='2026-12-12'},copyTitleParts:()=>({}),addEventListener(){}},makeCopy(){changes++;c.window.currentCopyIsAI=true;c.window.copyExhausted=false},fetch:()=>new Promise(resolve=>finish=resolve)};
  vm.runInNewContext(source,c);assert.equal(changes,alreadyAI?0:1);
  finish({ok:true,json:async()=>({batch,nextCheckAt:now+90*60000})});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(changes,alreadyAI?0:1,'same cached batch never replays the letter after the response');
 }
});
