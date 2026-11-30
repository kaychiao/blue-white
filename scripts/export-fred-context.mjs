import {readFile,writeFile,chmod} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {readFredContext} from '../lib/copy/fred-context.mjs';
export function cloudflareContext(full){
 const {profile,recent,preferences}=readFredContext({FRED_CONTEXT:JSON.stringify(full)});
 // Full local notes stay intact. Shared writing rules live in content/style.md;
 // archival history is not supplied to generation, so neither needs Secret space.
 const runtime={
  profile:Object.fromEntries(Object.entries(profile).filter(([key])=>!['writingPreferences','boundaries'].includes(key))),
  recent:{events:recent.events,...(recent.plans?{plans:recent.plans}:{})},
  preferences
 };
 const text=JSON.stringify(runtime)+'\n',bytes=Buffer.byteLength(text,'utf8');
 if(bytes>4800)throw Error('Compact Fred context exceeds the 4800-byte safety budget; keep the original local file and shorten repeated explanations.');
 return {text,bytes};
}
async function main(){
 const input=new URL('../content/fred-context.json',import.meta.url),output=new URL('../content/fred-context.cloudflare.json',import.meta.url);
 const {text,bytes}=cloudflareContext(JSON.parse(await readFile(input,'utf8')));
 await writeFile(output,text,{mode:0o600});await chmod(output,0o600);
 console.log(`Created local-only content/fred-context.cloudflare.json (${bytes} UTF-8 bytes). Original context unchanged.`);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main();
