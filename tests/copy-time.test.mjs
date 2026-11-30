import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {timeContext,noteFitsTime,usableBatch,calendar} from '../lib/copy/context.mjs';
import {generateValidatedCopy} from '../lib/copy/generation.mjs';
import {CopyPool} from '../cloudflare/copy-pool.mjs';
import {notesFixture} from './fixtures/copy.mjs';
const at=h=>new Date('2026-11-30T'+h+':00+08:00');
const timed=(date)=>{const c=timeContext(date),d=calendar(date);return {policyVersion:6,generatedFor:d.date,validUntil:d.date,dayType:d.dayType,slotKey:c.slotKey,timeSlot:c.slot,expiresAt:new Date(c.endAt).toISOString(),generatedAt:date.toISOString(),notes:notesFixture().notes}};
test('Shanghai time slots change exactly at boundaries, including UTC conversion and late-night wrap',()=>{
 assert.equal(timeContext(new Date('2026-11-30T02:27:10Z')).localTime,'10:27');
 for(const [hour,slot]of [['00:00','late-night'],['04:59','late-night'],['05:00','early-morning'],['08:00','morning'],['11:59','morning'],['12:00','noon'],['14:00','afternoon'],['17:00','evening'],['20:00','night'],['23:00','late-night']])assert.equal(timeContext(at(hour)).slot,slot,hour);
 assert.equal(timeContext(at('10:27')).endAt,at('12:00').getTime());
 assert.notEqual(timeContext(at('00:01')).slotKey,timeContext(at('23:01')).slotKey);
});
test('Screenshot regression: morning rejects nightfall and completed-day claims in every displayed field',()=>{
 const fields=['title','body','personal','code','thought'];
 for(const word of ['夜幕开始降临','上海的秋夜','忙了一天','愿你有个平静的夜晚','晚安','月光','下午好','午安','清晨的晨光'])for(const field of fields){const note={...notesFixture().notes[0],[field]:word};assert(!noteFitsTime(note,at('10:27')),field+': '+word)}
 assert(noteFitsTime({...notesFixture().notes[0],body:'把一点想念放在这里，像一颗小星星。'},at('10:27')),'timeless star imagery remains allowed');
 assert(noteFitsTime({...notesFixture().notes[0],body:'夜色慢慢铺开，愿你有一段安静的时间。'},at('21:00')));
 assert(!noteFitsTime({...notesFixture().notes[0],body:'早安，给新的一天留一点期待。'},at('21:00')));
});
test('Same-date cache expires at the next slot; old daily-only cache cannot be reused',()=>{
 const batch=timed(at('11:50'));assert(usableBatch(batch,at('11:59')));assert(!usableBatch(batch,at('12:00')));
 assert(!usableBatch({...batch,policyVersion:5},at('11:59')));assert(!usableBatch({...batch,expiresAt:at('14:00').toISOString()},at('11:59')));
 assert(!usableBatch(timed(at('00:01')),at('23:01')));
});
test('Generator repairs time-inappropriate output before accepting a complete batch',async()=>{
 let calls=0;const now=at('10:27');
 const batch=await generateValidatedCopy('当前上海时间10:27，是上午。','test-model','fake',async(url,options)=>{
  calls++;const b=notesFixture();if(calls<3){b.notes[0].title='夜幕开始降临，愿你有个平静夜晚。';b.notes[0].accent='平静夜晚'}
  if(calls===2){const feedback=JSON.parse(options.body).contents.at(-1).parts[0].text;assert.match(feedback,/Copy time mismatch/);assert.match(feedback,/note 1.title/);assert.match(feedback,/当前上海时间10:27/);assert.match(feedback,/夜幕/);}
  return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(b)}]}}]});
 },{now,expectedCount:12,history:[]});
 assert.equal(calls,3);assert(batch.notes.every(n=>noteFitsTime(n,now)));
});
test('Server never returns morning inventory after noon, even if it is under 90 minutes old and daily quota is exhausted',async()=>{
 const RealDate=Date;let now=at('11:59').getTime();const latest=timed(at('11:50'));
 globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}};
 try{
  const pool=new CopyPool({storage:{get:async k=>k==='latest'?latest:{date:'2026-11-30',count:24,at:at('11:50').getTime(),revision:4,slotKey:latest.slotKey}}},{});
  let result=await(await pool.fetch()).json();assert(result.batch);assert.equal(result.nextCheckAt,at('12:00').getTime());
  now=at('12:00').getTime();result=await(await pool.fetch()).json();assert.equal(result.batch,null);
 }finally{globalThis.Date=RealDate}
});
test('A cached night letter is not restored during morning when generation and manual inventory are unavailable',async()=>{
 const bad={...notesFixture().notes[0],title:'夜幕开始降临，愿你有个平静夜晚。',accent:'平静夜晚',body:'上海的秋夜，忙了一天，休息一下。'};
 const entries=new Map([['bw-last-letter-v1',JSON.stringify({date:'2026-11-30',note:bad,batch:{policyVersion:5}})]]),elements={};
 const el=()=>({children:[],style:{},textContent:'',classList:{toggle(){}},append(...x){this.children.push(...x)},replaceChildren(){this.children=[]},addEventListener(){}});
 const c={Date:class extends Date{constructor(...args){super(...(args.length?args:[at('10:27').getTime()]))}},Intl,Math,Object,Array,Set,Number,localStorage:{getItem:k=>entries.get(k),setItem:(k,v)=>entries.set(k,v)},requestAnimationFrame(){},ResizeObserver:class{observe(){}},document:{getElementById:id=>elements[id]??=el(),createElement:el,createTextNode:text=>({textContent:text}),querySelector:el},addEventListener(){},dailyCopy:{titleLines:[],bodyPairs:[],personal:[],codeBits:[],thoughts:[]}};
 c.window=c;vm.createContext(c);for(const name of ['copy-context','copy-title','copy-deck','app'])vm.runInContext(await readFile(new URL('../assets/js/'+name+'.js',import.meta.url),'utf8'),c);
 assert(!/夜|忙了一天/.test(elements.poem.textContent));assert(c.copyExhausted);assert(noteFitsTime(c.currentCopyNote,at('10:27')));
});
test('On-screen copy is checked at a slot boundary rather than waiting another 520 seconds',async()=>{
 let now=at('11:59').getTime(),timer,delay,changes=0;
 const c={Date:{now:()=>now},Math,clearTimeout(){},setTimeout(fn,ms){timer=fn;delay=ms},makeCopy(){changes++},document:{hidden:false,addEventListener(){},getElementById:()=>({addEventListener(){}})},window:{CopyContext:{timeContext:()=>timeContext(new Date(now))},addEventListener(){}}};
 vm.runInNewContext(await readFile(new URL('../assets/js/page-refresh.js',import.meta.url),'utf8'),c);
 assert.equal(delay,60020);now=at('12:00').getTime()+20;timer();assert.equal(changes,1);assert.equal(delay,520000);
});
