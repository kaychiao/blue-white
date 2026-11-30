import test from 'node:test';
import assert from 'node:assert/strict';
import {readFredContext,hasFredContext} from '../lib/copy/fred-context.mjs';
import {createBatch} from '../lib/copy/service.mjs';
import worker from '../cloudflare/worker.mjs';
import {notesFixture} from './fixtures/copy.mjs';
const context={profile:{recipient:'Fred',marker:'private-background'},recent:{events:[]},preferences:{outingPreferences:['偏好梧桐区短程散步']}};
test('Combined Fred context preserves all three objects and takes precedence over legacy secrets',()=>{
 const combined={FRED_CONTEXT:JSON.stringify(context),FRED_PROFILE:'bad legacy JSON',FRED_RECENT:'bad',FRED_PREFERENCES:'bad'};
 assert.deepEqual(readFredContext(combined),context);assert(hasFredContext(combined));
 assert.deepEqual(readFredContext({FRED_PROFILE:JSON.stringify(context.profile),FRED_RECENT:JSON.stringify(context.recent),FRED_PREFERENCES:JSON.stringify(context.preferences)}),context);
 const minimal=readFredContext({FRED_CONTEXT:JSON.stringify({profile:{recipient:'Fred'}}),FRED_RECENT:'{"events":["stale event"]}'});
 assert.deepEqual(minimal.recent,{events:[]});assert.deepEqual(minimal.preferences,{});
});
test('Invalid combined context never falls back to old secrets and error messages never include private input',()=>{
 for(const value of ['{private-sentinel','null','[]','{}','{"profile":[]}','{"profile":{},"recent":{"events":"bad"}}','{"profile":{},"preferences":[]}']){
  const env={FRED_CONTEXT:value,FRED_PROFILE:'{"recipient":"old profile"}'};
  assert.equal(hasFredContext(env),false);assert.throws(()=>readFredContext(env),error=>!error.message.includes('private-sentinel')&&!error.message.includes('old profile'));
 }
});
test('Generation and Worker health accept only the combined secret without any old variables',async()=>{
 const env={GEMINI_API_KEY:'fake',FRED_CONTEXT:JSON.stringify(context),AI_ACTIVITY_SEARCH:'false',COPY_POOL:{}};
 const health=await(await worker.fetch(new Request('https://worker.test/copy/health'),env,{})).json();assert.equal(health.configured,true);assert(!JSON.stringify(health).includes('private-background'));
 let calls=0;
 const batch=await createBatch({env,style:'自然短笺',weatherData:null,now:new Date('2026-12-05T04:00:00Z'),fetcher:async(url,options)=>{calls++;const prompt=JSON.parse(options.body).contents[0].parts[0].text;assert.match(prompt,/private-background/);assert.match(prompt,/梧桐区/);return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(notesFixture())}]}}]})}});
 assert.equal(calls,2);assert.equal(batch.notes.length,12);assert(!JSON.stringify(batch).includes('private-background'));
});
