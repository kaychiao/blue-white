const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const model=require('../assets/js/heartbeat-model.js');
test('Synthetic waveform preserves a small P, narrow QRS, broader T and quiet intervals',()=>{
 const signal=model.create(.82),v=Array.from({length:205},()=>signal.next(.82));
 const at=t=>v[Math.round(t*model.rate)];
 assert(at(.104)>.1&&at(.104)<.15);
 assert(at(.236)<-.08);assert(at(.26)>.95);assert(at(.284)<-.2);
 assert(at(.484)>.23&&at(.484)<.31);
 assert(Math.abs(at(.18))<.02);assert(Math.abs(at(.36))<.03);assert(Math.abs(at(.76))<.02);
 const qrs=v.filter((x,i)=>i/model.rate>.20&&i/model.rate<.33&&Math.abs(x)>.05);
 assert(qrs.length/model.rate<.10);
});
test('Every synthetic beat retains its R peak and timing varies gently across respiration',()=>{
 const signal=model.create(.82),v=Array.from({length:250*30},()=>signal.next(.82));
 assert(v.every(Number.isFinite));
 const peaks=[];for(let i=1;i<v.length-1;i++)if(v[i]>.9&&v[i]>v[i-1]&&v[i]>=v[i+1])peaks.push(i);
 assert(peaks.length>=35&&peaks.length<=38);
 const gaps=peaks.slice(1).map((n,i)=>(n-peaks[i])/250);
 assert(gaps.every(n=>n>.78&&n<.86));assert(Math.max(...gaps)-Math.min(...gaps)>.02);
 assert(peaks.every(i=>v[i]>.95&&v[i]<1.08));
});
test('Rendering at 30 or 120 fps preserves the same signal; hiding and reduced motion stop animation',()=>{
 function run(fps){
  let id=0;const frames=new Map(),events={},attrs={};
  const motion={matches:false,addEventListener(_,fn){this.change=fn}};
  const document={hidden:false,addEventListener(n,fn){events[n]=fn},getElementById(n){return n==='longing'?{style:{getPropertyValue:()=>'.82s'}}:{setAttribute(k,v){(attrs[n]??={})[k]=v}}}};
  vm.runInNewContext(fs.readFileSync('assets/js/heartbeat.js','utf8'),{window:{HeartbeatModel:model,matchMedia:()=>motion},document,requestAnimationFrame(fn){frames.set(++id,fn);return id},cancelAnimationFrame(id){frames.delete(id)}});
  for(let i=0;i<=fps*10;i++){const work=[...frames.values()];frames.clear();work.forEach(fn=>fn(i*1000/fps))}
  const path=attrs.heartbeatTrace.d;assert(!/NaN|Infinity/.test(path));
  document.hidden=true;events.visibilitychange();assert.equal(frames.size,0);
  document.hidden=false;events.visibilitychange();assert.equal(frames.size,1);
  motion.matches=true;motion.change();assert.equal(frames.size,0);
  return [...path.matchAll(/ (-?[\d.]+)/g)].map(m=>Number(m[1]));
 }
 const slow=run(30),fast=run(120);
 // Both frame rates must retain every major R deflection within the visible history.
 const peaks=v=>v.filter((x,i)=>i&&i<v.length-1&&x<9&&x<v[i-1]&&x<=v[i+1]).length;
 assert(peaks(slow)>=3);assert.equal(peaks(slow),peaks(fast));
});

test('Longing values map monotonically to a bounded simulation tempo',()=>{
 assert(Math.abs(60/model.periodForIndex(80)-72)<1e-9);
 assert(Math.abs(60/model.periodForIndex(95)-90)<1e-9);
 assert.equal(60/model.periodForIndex(NaN),78);
 assert.equal(60/model.periodForIndex(-100),64);
 assert.equal(60/model.periodForIndex(1000),92);
 assert(model.periodForIndex(95)<model.periodForIndex(80));
});

test('The waveform shares the existing secret, including cancellation and reduced motion captions',()=>{
 let observer,secret=false;const frames=new Map(),attrs={};let next=0;
 const caption={textContent:''},motion={matches:true,addEventListener(){}};
 const meter={classList:{contains:()=>secret},style:{getPropertyValue:()=> '85'}};
 const document={hidden:false,addEventListener(){},getElementById(n){return n==='longing'?meter:n==='heartbeatCaption'?caption:{setAttribute(k,v){(attrs[n]??={})[k]=v}}}};
 vm.runInNewContext(fs.readFileSync('assets/js/heartbeat.js','utf8'),{window:{HeartbeatModel:model,matchMedia:()=>motion},document,MutationObserver:class{constructor(fn){observer=fn}observe(){}},requestAnimationFrame(fn){frames.set(++next,fn);return next},cancelAnimationFrame(n){frames.delete(n)}});
 assert.equal(frames.size,0);assert.match(caption.textContent,/A little heartbeat/);
 secret=true;observer();assert.equal(caption.textContent,'Between beats, still you.');
 secret=false;observer();assert.match(caption.textContent,/A little heartbeat/);
 assert(!/NaN|Infinity/.test(attrs.heartbeatTrace.d));
});
