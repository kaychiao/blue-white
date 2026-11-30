/* Decorative waveform only. No HealthKit, sensor readings, or network requests. */
(() => {
  const meter=document.getElementById('longing');
  const trace=document.getElementById('heartbeatTrace'),tip=document.getElementById('heartbeatTip');
  if(!meter||!trace||!tip)return;
  const motion=window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const width=320,baseline=22,step=2,speed=72;
  let phase=0,previous=0,lastDraw=0,frame=0,travel=0;
  const samples=Array.from({length:width/step+1},(_,i)=>({x:i*step,y:baseline}));
  const bump=(p,center,spread,height)=>height*Math.exp(-(((p-center)/spread)**2)/2);
  function height(p){
    // A soft P–QRS–T silhouette, not an electrocardiogram measurement.
    return baseline-bump(p,.18,.035,2)+bump(p,.35,.018,3)
      -bump(p,.40,.014,16)+bump(p,.45,.018,7)-bump(p,.66,.065,4);
  }
  function draw(){
    trace.setAttribute('d',samples.map((point,i)=>`${i?'L':'M'}${point.x.toFixed(1)} ${point.y.toFixed(2)}`).join(''));
    tip.setAttribute('cy',samples[samples.length-1].y.toFixed(2));
  }
  function tick(now){
    frame=0;
    if(document.hidden||motion?.matches)return;
    if(!previous)previous=now;
    const elapsed=Math.min(.1,Math.max(0,(now-previous)/1000));previous=now;
    const period=parseFloat(meter.style.getPropertyValue('--heartbeat'))||1;
    const start=phase;phase=(phase+elapsed/period)%1;
    const distance=elapsed*speed;
    samples.forEach(point=>{point.x-=distance});travel+=distance;
    while(samples.length&&samples[0].x<0)samples.shift();
    while(travel>=step){
      travel-=step;
      const p=(start+(elapsed-travel/speed)/period)%1;
      samples.push({x:width-travel,y:height(p)});
    }
    if(now-lastDraw>=1000/30){draw();lastDraw=now}
    frame=requestAnimationFrame(tick);
  }
  function resume(){
    cancelAnimationFrame(frame);frame=0;previous=0;
    if(document.hidden)return;
    if(motion?.matches){
      // Preserve a recognisable silhouette instead of an animated or flat trace.
      samples.length=0;
      for(let x=0;x<=width;x+=step)samples.push({x,y:height((x/110)%1)});
      draw();
    }else frame=requestAnimationFrame(tick);
  }
  document.addEventListener('visibilitychange',resume);
  motion?.addEventListener('change',resume);
  resume();
})();
