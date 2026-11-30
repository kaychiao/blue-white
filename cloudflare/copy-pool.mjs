import {createBatch} from '../lib/copy/service.mjs';
import {calendar,timeContext,usableBatch} from '../lib/copy/context.mjs';
import {recentHistory} from '../lib/copy/novelty.mjs';
import {generationFailure} from '../lib/copy/generation.mjs';
import style from '../lib/copy/style.mjs';
const interval=90*60000,cooldown=10*60000,generationRevision=4;
export class CopyPool {
 constructor(state,env){this.state=state;this.env=env;this.inFlight=null;}
 async fetch(){
  // Assign the in-flight promise before any await: all concurrent requests share one job.
  if(!this.inFlight)this.inFlight=this.obtain().finally(()=>{this.inFlight=null});
  try{return Response.json(await this.inFlight,{headers:{'Cache-Control':'no-store'}})}
  catch{return Response.json({error:'copy_temporarily_unavailable'},{status:503,headers:{'Cache-Control':'no-store','Retry-After':'600'}})}
 }
 async obtain(){
  const now=Date.now(),day=calendar(new Date(now)),clock=timeContext(new Date(now)),store=this.state.storage;
  const latest=await store.get('latest');
  if(usableBatch(latest,new Date(now))&&now-Date.parse(latest.generatedAt)<interval)return {batch:latest,nextCheckAt:Math.min(Date.parse(latest.generatedAt)+interval,Date.parse(latest.expiresAt))};
  const attempt=await store.get('attempt');
  if(attempt?.revision===generationRevision&&attempt.slotKey===clock.slotKey&&now-attempt.at<cooldown)return {batch:usableBatch(latest,new Date(now))?latest:null,nextCheckAt:attempt.at+cooldown,...(attempt.lastError?{error:'generation_pending',reason:attempt.lastError}:{})};
  const count=attempt?.date===day.date?attempt.count:0;
  // Public endpoint is not an unrestricted AI proxy; no client prompts, force flags or cron.
  if(count>=24)return {batch:usableBatch(latest,new Date(now))?latest:null,nextCheckAt:Date.parse(day.date+'T23:59:59+08:00')+1000};
  await store.put('attempt',{at:now,date:day.date,count:count+1,revision:generationRevision,slotKey:clock.slotKey});
  const records=await store.list({prefix:'history:'});
  const history=recentHistory([...records.values()],now);
  for(const [key,value]of records)if(!history.includes(value))await store.delete(key);
  let weatherData=null;try{const res=await fetch('https://blue-white-weather.kaychiao216.workers.dev/weather',{signal:AbortSignal.timeout(10000)});if(res.ok)weatherData=await res.json()}catch{}
  let outingsCache=await store.get('outings');
  try{
   const batch=await createBatch({env:this.env,style,weatherData,history,outingsCache,now:new Date(now)});
   if(!usableBatch(batch))throw Error('Copy time mismatch: Shanghai time slot changed during generation');
   // Every successful batch is a separate small value, keeping a seven-day history durable.
   await store.put({latest:batch,['history:'+batch.generatedAt]:{generatedAt:batch.generatedAt,notes:batch.notes},outings:{date:day.date,outings:batch.outings}});
   return {batch,nextCheckAt:Math.min(now+interval,Date.parse(batch.expiresAt))};
  }catch(error){const reason=generationFailure(error);await store.put('attempt',{at:now,date:day.date,count:count+1,revision:generationRevision,slotKey:clock.slotKey,lastError:reason});return {batch:usableBatch(latest,new Date(now))?latest:null,nextCheckAt:timeContext().slotKey!==clock.slotKey?Date.now():now+cooldown,error:'generation_pending',reason}}
 }
}
