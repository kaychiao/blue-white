(function(root){
 const fields=['title','body','personal','code','thought'];
 const normalize=text=>String(text||'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}\s]/gu,'');
 function createDeck(storage,clock=()=>Date.now(),random=Math.random){
  let memory=[];const key='bw-read-notes-v1';
  function read(){
   let persisted=[];try{const data=JSON.parse(storage?.getItem(key)||'[]');if(Array.isArray(data))persisted=data}catch{}
   const merged=[...memory,...persisted].filter(x=>Number.isFinite(x.at)&&x.at<=clock()&&clock()-x.at<7*86400000&&x.fields&&typeof x.fields==='object');
   memory=[...new Map(merged.map(x=>[JSON.stringify(x.fields),x])).values()];return memory;
  }
  function choose(notes){
   const history=read();
   const available=notes.filter(note=>!history.some(old=>fields.some(f=>normalize(note[f])&&old.fields[f]===normalize(note[f]))));
   if(!available.length)return null;
   const note=available[Math.floor(random()*available.length)];
   memory=[...history,{at:clock(),fields:Object.fromEntries(fields.map(f=>[f,normalize(note[f])]))}];
   try{storage?.setItem(key,JSON.stringify(memory))}catch{}
   return note;
  }
  return {choose};
 }
 const api={createDeck};if(typeof module==='object'&&module.exports)module.exports=api;else root.CopyDeck=api;
})(typeof window==='object'?window:globalThis);
