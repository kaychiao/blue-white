import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {calendar,usableBatch} from './copy-context.mjs';
import {createBatch} from '../lib/copy/service.mjs';
import {recentHistory} from '../lib/copy/novelty.mjs';
import {validate} from '../lib/copy/generation.mjs';
export {COPY_POLICY_VERSION,validate,generateValidatedCopy,activeEvents,unsafeTime} from '../lib/copy/generation.mjs';
const root=resolve(import.meta.dirname,'..'),cache=resolve(root,'.cache/generated-copy.json'),historyFile=resolve(root,'.cache/copy-history.json');
const readJSON=async file=>JSON.parse(await readFile(file,'utf8'));
async function save(file,value){await mkdir(resolve(root,'.cache'),{recursive:true});await writeFile(file+'.tmp',JSON.stringify(value));await rename(file+'.tmp',file)}
async function main(){
 let previous,batch=null,history=[];
 try{previous=validate(await readJSON(cache))}catch{}
 try{history=recentHistory(await readJSON(historyFile))}catch{}
 let runtimeEnabled=process.env.COPY_RUNTIME_ENABLED==='true';
 if(process.env.COPY_RUNTIME_ENABLED==='auto'){
  try{const response=await fetch('https://blue-white-weather.kaychiao216.workers.dev/copy/health',{signal:AbortSignal.timeout(5000)});runtimeEnabled=response.ok&&(await response.json()).configured===true}catch{}
 }
 if(runtimeEnabled){
  console.log('On-demand Worker supplies AI copy; this static build does not call Gemini.');
  previous=null;
 }else if(process.env.GEMINI_API_KEY){
  try{
   let weatherData=null;try{weatherData=await readJSON(resolve(root,'.cache/weather.json'))}catch{}
   const env={...process.env};
   if(!env.FRED_CONTEXT&&!['FRED_PROFILE','FRED_RECENT','FRED_PREFERENCES'].some(name=>env[name]))try{env.FRED_CONTEXT=await readFile(resolve(root,'content/fred-context.json'),'utf8')}catch(error){if(error.code!=='ENOENT')throw error}
   if(!env.FRED_CONTEXT&&!env.FRED_PREFERENCES)try{env.FRED_PREFERENCES=await readFile(resolve(root,'content/preferences.json'),'utf8')}catch(error){if(error.code!=='ENOENT')throw error}
   batch=await createBatch({env,style:await readFile(resolve(root,'content/style.md'),'utf8'),weatherData,history});
   if(calendar().date!==batch.generatedFor)throw Error('Shanghai date changed during generation');
   await save(historyFile,[...history,{generatedAt:batch.generatedAt,notes:batch.notes}]);
   await save(cache,batch);console.log(`Generated ${batch.notes.length} fresh ${batch.dayType} Gemini notes.`);
  }catch{console.warn('::warning::AI generation or novelty check failed; no repeated batch accepted.')}
 }else console.log('No Gemini key for this build; retaining only same-day valid copy.');
 batch ||= usableBatch(previous)?previous:null;
 await writeFile(resolve(root,'data/generated-copy.js'),`// Public copy only. No credentials.\nwindow.aiCopy = ${JSON.stringify(batch).replaceAll('<','\\u003c')};\n`);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main();
