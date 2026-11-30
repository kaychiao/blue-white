// Only public, dated and cited suggestions from today's batch can be shown.
window.renderOutings=function(batch){
 const panel=document.getElementById('outingIdeas'),content=document.getElementById('outingContent');
 panel.hidden=true;content.replaceChildren();
 if(!window.CopyContext.usableBatch(batch)||!batch.outings?.activities?.length)return;
 document.getElementById('outingHeading').textContent=batch.dayType==='weekend'?'给周末留一点小计划':'有空的话，去逛逛';
 const safeURL=value=>{try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:null}catch{return null}};
 for(const activity of batch.outings.activities){
  if(activity.startDate>batch.generatedFor||activity.endDate<batch.generatedFor)continue;
  const sources=(activity.sources||[]).filter(s=>safeURL(s.url));if(!sources.length)continue;
  const item=document.createElement('p'),name=document.createElement('a');
  name.textContent=activity.name+' ↗';name.href=safeURL(sources[0].url);name.target='_blank';name.rel='noopener noreferrer';
  const description=document.createElement('span');description.textContent=`${activity.venue} · ${activity.summary}`;
  item.append(name,description);content.append(item);
 }
 if(!content.childElementCount)return;
 const hint=document.createElement('small');hint.textContent='当天检索的活动线索；开放时间、预约及余票请以主办方信息为准。';content.append(hint);
 if(batch.outings.searchHTML){
  // Google-provided attribution stays isolated: no scripts or same-origin access.
  const suggestions=document.createElement('iframe');suggestions.title='Google Search 活动检索来源';suggestions.setAttribute('sandbox','allow-popups allow-popups-to-escape-sandbox');suggestions.referrerPolicy='no-referrer';suggestions.srcdoc=batch.outings.searchHTML;content.append(suggestions);
 }
 panel.hidden=false;
};
