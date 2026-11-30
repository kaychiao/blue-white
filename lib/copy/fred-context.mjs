const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
function parse(value,name){
 try{return JSON.parse(value)}catch{throw Error(`${name} must contain valid JSON`)}
}
// The combined secret is authoritative: never mix missing fields with stale legacy values.
export function readFredContext(env){
 let context;
 if(typeof env.FRED_CONTEXT==='string'&&env.FRED_CONTEXT.trim())context=parse(env.FRED_CONTEXT,'FRED_CONTEXT');
 else context={profile:parse(env.FRED_PROFILE||'null','FRED_PROFILE'),recent:parse(env.FRED_RECENT||'{"events":[]}','FRED_RECENT'),preferences:parse(env.FRED_PREFERENCES||'{}','FRED_PREFERENCES')};
 if(!object(context)||!object(context.profile))throw Error('FRED_CONTEXT.profile must be an object');
 const recent=context.recent??{events:[]},preferences=context.preferences??{};
 if(!object(recent)||!Array.isArray(recent.events??[]))throw Error('FRED_CONTEXT.recent.events must be an array');
 if(!object(preferences))throw Error('FRED_CONTEXT.preferences must be an object');
 return {profile:context.profile,recent:{...recent,events:recent.events??[]},preferences};
}
export function hasFredContext(env){try{readFredContext(env);return true}catch{return false}}
