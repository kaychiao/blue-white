// Server-only Actions step. Never import this script into the public build.
const passphrase=process.env.FRED_MESSAGE_PASSPHRASE||'';
if(!passphrase){console.log('Message passphrase is not configured in GitHub; retaining the current server setting.');process.exit(0)}
if(!passphrase.trim()||passphrase.length>128||/[\r\n\u0000]/.test(passphrase))throw Error('Message settings configuration is missing or invalid.');
console.log('::add-mask::'+passphrase);
const audience='https://blue-white-weather.kaychiao216.workers.dev/messages/settings';
if(!process.env.ACTIONS_ID_TOKEN_REQUEST_URL||!process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN)throw Error('GitHub identity permission is missing.');
const url=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);url.searchParams.set('audience',audience);
const identity=await fetch(url,{headers:{Authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN},signal:AbortSignal.timeout(15000)});
if(!identity.ok)throw Error('GitHub identity request failed.');
const {value:key}=await identity.json();if(!key)throw Error('GitHub identity is missing.');
const response=await fetch('https://blue-white-weather.kaychiao216.workers.dev/messages/settings',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({passphrase}),signal:AbortSignal.timeout(20000)});
if(!response.ok)throw Error('Message settings sync failed (HTTP '+response.status+').');
console.log('Message passphrase synced. No message was sent.');
