/* An illustrative single-lead-like signal, not ECGSYN or a clinical simulator. */
((root)=>{
  const rate=250,TAU=2*Math.PI;
  const gaussian=(t,center,left,right=left)=>Math.exp(-.5*((t-center)/(t<center?left:right))**2);
  function create(initialPeriod=.82){
    let time=0,age=0,duration=initialPeriod,amplitude=1;
    return {next(requestedPeriod=initialPeriod){
      const period=Number.isFinite(requestedPeriod)?Math.max(.65,Math.min(1.2,requestedPeriod)):.82;
      if(age>=duration){
        age-=duration;
        // Gentle respiratory timing variation; no random missed or extra beats.
        duration=period*(1+.024*Math.sin(TAU*time/4.7)+.006*Math.sin(TAU*time/9.3));
        amplitude=1+.025*Math.sin(TAU*time/4.7);
      }
      // Widths are seconds, not fractions of a cycle: speeding up mostly shortens rest.
      // A small P, narrow QRS and broader, asymmetric T with quiet PR/ST segments.
      const tScale=Math.sqrt(duration/.82);
      const p=.12*gaussian(age,.105,.019,.021);
      const q=-.13*gaussian(age,.236,.006);
      const r=1.02*gaussian(age,.258,.008,.009);
      const s=-.26*gaussian(age,.283,.009,.011);
      const t=.27*gaussian(age,.258+.225*tScale,.035*tScale,.049*tScale);
      const drift=.009*Math.sin(TAU*time/4.7)+.002*Math.sin(TAU*time/1.3);
      const value=amplitude*(p+q+r+s+t)+drift;
      age+=1/rate;time+=1/rate;
      return value;
    }};
  }
  function periodForIndex(value){
    const index=Number.isFinite(value)?value:85;
    return 60/Math.max(64,Math.min(92,66+(index-75)*1.2));
  }
  const model={create,rate,periodForIndex};
  if(typeof module==='object'&&module.exports)module.exports=model;
  else root.HeartbeatModel=model;
})(typeof window==='object'?window:globalThis);
