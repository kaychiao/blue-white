// GitHub-hosted deploy jobs may update only the message passphrase, never read letters.
const issuer='https://token.actions.githubusercontent.com';
export const messageSettingsAudience='https://blue-white-weather.kaychiao216.workers.dev/messages/settings';
const decode=value=>Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
export async function githubSettingsAuthorized(request){
 try{
  const token=request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_.-]{100,10000})$/)?.[1];if(!token)return false;
  const parts=token.split('.');if(parts.length!==3)return false;
  const header=JSON.parse(new TextDecoder().decode(decode(parts[0]))),claims=JSON.parse(new TextDecoder().decode(decode(parts[1]))),now=Date.now()/1000;
  if(header.alg!=='RS256'||typeof header.kid!=='string'||header.kid.length>256)return false;
  if(claims.iss!==issuer||claims.aud!==messageSettingsAudience||claims.repository_id!=='1469897403'||claims.repository_owner_id!=='27907599'||claims.repository!=='kaychiao/blue-white'||claims.ref!=='refs/heads/main'||claims.workflow_ref!=='kaychiao/blue-white/.github/workflows/deploy.yml@refs/heads/main'||claims.runner_environment!=='github-hosted'||!['push','schedule','workflow_dispatch'].includes(claims.event_name))return false;
  if(![claims.exp,claims.iat,claims.nbf].every(Number.isFinite)||claims.exp<=now||claims.nbf>now+30||claims.iat>now+30||claims.iat<now-600||claims.exp-claims.iat>600)return false;
  const response=await fetch(issuer+'/.well-known/jwks',{signal:AbortSignal.timeout(5000),cf:{cacheTtl:3600,cacheEverything:true}});if(!response.ok)return false;
  const jwks=await response.json(),jwk=jwks.keys?.find(k=>k.kid===header.kid&&k.kty==='RSA'&&k.use==='sig'&&k.alg==='RS256');if(!jwk)return false;
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  return await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(parts[2]),new TextEncoder().encode(parts[0]+'.'+parts[1]));
 }catch{return false}
}
