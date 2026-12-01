import test from 'node:test';import assert from 'node:assert/strict';
import {githubSettingsAuthorized,messageSettingsAudience} from './github-identity.mjs';
import {messageRoute,MessageBox} from './message-box.mjs';
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
test('Only correctly signed GitHub identities for this repository and main deploy workflow may sync settings',async()=>{
 const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const jwk={...await crypto.subtle.exportKey('jwk',pair.publicKey),kid:'test',use:'sig',alg:'RS256'},now=Math.floor(Date.now()/1000);
 const claims={iss:'https://token.actions.githubusercontent.com',aud:messageSettingsAudience,repository_id:'1469897403',repository_owner_id:'27907599',repository:'kaychiao/blue-white',ref:'refs/heads/main',workflow_ref:'kaychiao/blue-white/.github/workflows/deploy.yml@refs/heads/main',runner_environment:'github-hosted',event_name:'workflow_dispatch',iat:now,nbf:now,exp:now+300};
 async function req(patch={},tamper=false){const payload=encode({alg:'RS256',kid:'test'})+'.'+encode({...claims,...patch});let signature=Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,new TextEncoder().encode(payload))).toString('base64url');if(tamper)signature='x'+signature.slice(1);return new Request(messageSettingsAudience,{method:'POST',headers:{Authorization:'Bearer '+payload+'.'+signature,'Content-Type':'application/json'},body:JSON.stringify({passphrase:'sample-phrase'})})}
 const old=globalThis.fetch;globalThis.fetch=async url=>{assert.equal(url,'https://token.actions.githubusercontent.com/.well-known/jwks');return Response.json({keys:[jwk]})};
 try{
  assert.equal(await githubSettingsAuthorized(await req()),true);
  for(const patch of [{aud:'wrong'},{repository_id:'1'},{repository_owner_id:'1'},{ref:'refs/heads/other'},{workflow_ref:'fork/w.yml'},{event_name:'pull_request'},{runner_environment:'self-hosted'},{exp:now-1},{iat:now-900},{nbf:now+100},{exp:now+3600},{iss:'https://evil.test'}])assert.equal(await githubSettingsAuthorized(await req(patch)),false,JSON.stringify(patch));
  assert.equal(await githubSettingsAuthorized(await req({},true)),false);
  const data=new Map(),storage={get:async k=>data.get(k),put:async(k,v)=>data.set(k,v)};
  const env={FRED_MESSAGE_INVITE:'i'.repeat(43),WEIXIN_CHANNEL:JSON.stringify({origin:'https://ilinkai.weixin.qq.com',token:'t'.repeat(32),userId:'u'.repeat(32),contextToken:'c'.repeat(32),version:'2.4.10',adminKey:'a'.repeat(43),archiveKey:Buffer.alloc(32).toString('base64url')})};
  const box=new MessageBox({storage},env);env.MESSAGE_BOX={idFromName:x=>x,get:()=>box};
  assert.equal((await messageRoute(await req(),env)).status,200);assert(data.get('passphrase-setting').verifier);assert(!JSON.stringify([...data]).includes('sample-phrase'));
  assert.equal((await messageRoute(await req({repository_id:'1'}),env)).status,401);
 }finally{globalThis.fetch=old}
});
