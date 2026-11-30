/* Synthetic animation only. No HealthKit, sensor readings, or network requests. */
(() => {
  const meter=document.getElementById('longing');
  const trace=document.getElementById('heartbeatTrace'),tip=document.getElementById('heartbeatTip');
  if(!meter||!trace||!tip||!window.HeartbeatModel)return;
  const motion=window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const {rate,create}=window.HeartbeatModel;
  const width=320,baseline=28,gain=21,speed=104,step=speed/rate;
  const period=()=>parseFloat(meter.style.getPropertyValue('--heartbeat'))||.82;
  const signal=create(period());
  const samples=Array.from({length:Math.ceil(width/step)+1},()=>signal.next(period()));
  let previous=null,lastDraw=0,frame=0,pending=0;
  function draw(){
    const offset=pending*speed;
    trace.setAttribute('d',samples.map((value,i)=>`${i?'L':'M'}${(width-(samples.length-1-i)*step-offset).toFixed(2)} ${(baseline-gain*value).toFixed(2)}`).join(''));
    tip.setAttribute('cx',(width-offset).toFixed(2));
    tip.setAttribute('cy',(baseline-gain*samples[samples.length-1]).toFixed(2));
  }
  function tick(now){
    frame=0;
    if(document.hidden||motion?.matches)return;
    if(previous===null)previous=now;
    pending+=Math.min(.1,Math.max(0,(now-previous)/1000));previous=now;
    // Fixed 250 Hz signal sampling preserves narrow R peaks at any display frame rate.
    let count=0;
    while(pending>=1/rate){pending-=1/rate;samples.push(signal.next(period()));count++}
    if(count)samples.splice(0,count);
    if(now-lastDraw>=1000/30){draw();lastDraw=now}
    frame=requestAnimationFrame(tick);
  }
  function resume(){
    cancelAnimationFrame(frame);frame=0;previous=null;
    if(document.hidden)return;
    draw();
    if(!motion?.matches)frame=requestAnimationFrame(tick);
  }
  document.addEventListener('visibilitychange',resume);
  motion?.addEventListener('change',resume);
  resume();
})();
