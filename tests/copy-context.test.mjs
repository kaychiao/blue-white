import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {calendar,timeContext,usableBatch,weatherContext,outingPlan,eligibleActivities,preferenceContext,contextInstructions,discoverActivities} from '../scripts/copy-context.mjs';
const now=Date.parse('2026-12-05T02:00:00Z');
const weather=()=>({source:'qweather',current:{time:now/1000,temperature_2m:19,apparent_temperature:18,relative_humidity_2m:50,weather_code:-1,condition_text:'晴',wind_speed_10m:10},hourly:{time:[now/1000+3600,now/1000+7200],precipitation_probability:[10,20]}});
test('Shanghai Friday/Saturday and Sunday/Monday boundaries reject a stale daily AI batch',()=>{
 assert.equal(calendar(new Date('2026-12-04T15:59:59Z')).dayType,'weekday');
 const saturday=calendar(new Date('2026-12-04T16:00:00Z'));assert.equal(saturday.dayType,'weekend');assert.equal(saturday.date,'2026-12-05');
 assert.equal(calendar(new Date('2026-12-06T15:59:59Z')).dayType,'weekend');
 assert.equal(calendar(new Date('2026-12-06T16:00:00Z')).dayType,'weekday');
 const batch={policyVersion:6,slotKey:timeContext(new Date(now)).slotKey,expiresAt:new Date(timeContext(new Date(now)).endAt).toISOString(),generatedFor:saturday.date,validUntil:saturday.date,dayType:'weekend'};
 assert(usableBatch(batch,new Date(now)));
 assert(!usableBatch({...batch,policyVersion:3},new Date(now)));
 assert(!usableBatch({...batch,dayType:'weekday'},new Date(now)));
 assert(!usableBatch(batch,new Date('2026-12-06T02:00:00Z')));
});
test('Weather context rejects stale observations and guides a gentle indoor/outdoor choice',()=>{
 assert.equal(weatherContext(weather(),now).preferIndoor,false);
 const rainy=weather();rainy.hourly.precipitation_probability[1]=75;
 assert.equal(weatherContext(rainy,now).preferIndoor,true);
 assert.equal(weatherContext({...weather(),current:{...weather().current,apparent_temperature:7}},now).preferIndoor,true);
 assert.equal(weatherContext({...weather(),current:{...weather().current,weather_code:63}},now).preferIndoor,true);
 assert.equal(weatherContext(weather(),now+91*60000).available,false);
 assert.equal(weatherContext(null,now).available,false);
 const options=[{setting:'indoor',name:'展览'},{setting:'outdoor',name:'市集'}];
 assert.equal(eligibleActivities(options,weatherContext(weather(),now),{mode:'undecided'}).length,2);
 assert.deepEqual(eligibleActivities(options,weatherContext(rainy,now),{mode:'undecided'}),[options[0]]);
 assert.deepEqual(eligibleActivities(options,{}, {mode:'indoor'}),[options[0]]);
 assert.deepEqual(eligibleActivities(options,{}, {mode:'rest'}),[]);
});
test('Plans default to unknown, only apply on their own date and never infer a trip from history',()=>{
 const recent={events:[{fact:'去逛街'}],plans:[{date:'2026-12-05',mode:'rest',note:'想歇歇'}]};
 assert.equal(outingPlan(recent,'2026-12-05').mode,'rest');
 assert.equal(outingPlan(recent,'2026-12-06').mode,'undecided');
 assert.throws(()=>outingPlan({plans:[{date:'2026-02-30',mode:'rest',note:''}]},'2026-12-05'));
 assert.throws(()=>outingPlan({...recent,plans:[...recent.plans,...recent.plans]},'2026-12-05'));
});
test('Dated companionship context expires without turning uncertainty into a fixed plan',()=>{
 const preferences={outingPreferences:['喜欢梧桐区，短程散步，不要累'],foodPreferences:['寿喜烧、牛new'],currentContext:[{date:'2026-11-30',expires:'2026-12-14',fact:'接下来一两周可能很忙，但仍很想念'}]};
 assert.equal(preferenceContext(preferences,'2026-12-05').currentContext.length,1);
 assert.equal(preferenceContext(preferences,'2026-12-15').currentContext.length,0);
 const prompt=contextInstructions(calendar(new Date(now)),weatherContext(weather(),now),{mode:'undecided'},[],preferenceContext(preferences,'2026-12-05'));
 for(const text of ['今天是周末','至少8套','梧桐区','牛new','不承诺陪伴时间','少安排地点','如果想出门'])assert(prompt.includes(text),text);
 assert.match(contextInstructions(calendar(new Date('2026-12-07T02:00:00Z')),{}, {mode:'rest'},[]),/今天是工作日/);
});
test('Public activity search keeps dated, cited results only; public search contains no personal profile',async()=>{
 const day=calendar(new Date(now));
 const activity={name:'测试当代摄影展',startDate:'2026-12-01',endDate:'2026-12-06',venue:'测试美术馆',setting:'indoor',summary:'摄影作品展。'};
 const stale={...activity,name:'已结束市集',endDate:'2026-12-04'};
 const unsupported={...activity,name:'没有来源的活动'};
 const future={...activity,name:'尚未开幕',startDate:'2026-12-06'};
 const result=await discoverActivities(day,'test-model','fake-key',async(url,options)=>{
  const request=JSON.parse(options.body);assert.deepEqual(request.tools,[{google_search:{}}]);assert(!request.generationConfig.responseMimeType);
  assert(!/Fred|FRED|牛new|陪伴|梧桐区/.test(request.contents[0].parts[0].text));
  return{ok:true,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify({activities:[activity,stale,unsupported,future]})}]},groundingMetadata:{groundingChunks:[{web:{uri:'https://example.com/exhibition',title:'主办方'}}],groundingSupports:[{segment:{text:activity.name},groundingChunkIndices:[0]},{segment:{text:stale.name},groundingChunkIndices:[0]}],searchEntryPoint:{renderedContent:'<p>Search suggestions</p>'}}}]})};
 });
 assert.equal(result.activities.length,1);assert.equal(result.activities[0].sources[0].url,'https://example.com/exhibition');assert(result.searchHTML);
 const noGrounding=await discoverActivities(day,'test','fake',async()=>({ok:true,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify({activities:[activity]})}]}}]})}));assert.deepEqual(noGrounding.activities,[]);
 await assert.rejects(()=>discoverActivities(day,'test','fake',async()=>({ok:false,status:429})),/429/);
});
test('Weekend fallback avoids default work, invented weather and named events; weather runs before AI in CI',async()=>{
 const context={window:{}};vm.runInNewContext(await readFile(new URL('../data/daily-copy.js',import.meta.url),'utf8'),context);
 const text=JSON.stringify(context.window.dailyCopy.weekend);assert(!/方案|脚本|加班|今日晴|正在下雨|摄影展/.test(text));assert(context.window.dailyCopy.weekend.titleLines.length>=6);
 const workflow=await readFile(new URL('../.github/workflows/deploy.yml',import.meta.url),'utf8');assert(workflow.indexOf('Fetch Shanghai weather')<workflow.indexOf('Prepare AI bootstrap'));
 assert.match(workflow,/secrets.FRED_PREFERENCES/);
});
test('Activity UI resets stale results, isolates attribution HTML and links only HTTPS sources',async()=>{
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.hidden=false;}
  append(...items){this.children.push(...items)}
  replaceChildren(...items){this.children=items}
  setAttribute(k,v){this.attributes[k]=v}
  get childElementCount(){return this.children.length}
 }
 const elements=Object.fromEntries(['outingIdeas','outingContent','outingHeading'].map(id=>[id,new Element('div')]));
 const context={URL,window:{CopyContext:{usableBatch:b=>Boolean(b?.current)}},document:{getElementById:id=>elements[id],createElement:tag=>new Element(tag)}};
 vm.runInNewContext(await readFile(new URL('../assets/js/copy-outings.js',import.meta.url),'utf8'),context);
 const activity={name:'摄影展',venue:'美术馆',summary:'摄影作品',startDate:'2026-12-01',endDate:'2026-12-07',sources:[{url:'javascript:alert(1)'},{url:'https://example.com/event'}]};
 const batch={current:true,generatedFor:'2026-12-05',dayType:'weekend',outings:{activities:[activity],searchHTML:'<div>Google attribution</div>'}};
 context.window.renderOutings(batch);assert.equal(elements.outingIdeas.hidden,false);
 const [item,,frame]=elements.outingContent.children;assert.equal(item.children[0].href,'https://example.com/event');assert.equal(item.children[0].rel,'noopener noreferrer');assert(!frame.attributes.sandbox.includes('allow-scripts'));assert(!frame.attributes.sandbox.includes('allow-same-origin'));
 context.window.renderOutings({...batch,current:false});assert.equal(elements.outingIdeas.hidden,true);assert.equal(elements.outingContent.children.length,0);
});
