let copyStorage;try{copyStorage=localStorage}catch{}
const copyDeck=window.CopyDeck.createDeck(copyStorage);
function showNote(note,batch){
 const title=document.getElementById('title'),parts=window.copyTitleParts(note);
 if(!parts||!window.CopyContext.noteFitsTime(note))return false;
 title.replaceChildren();
 const first=document.createElement('span'),second=document.createElement('span'),accent=document.createElement('span');
 first.className=second.className='title-line';accent.className='accent';first.textContent=parts.first;accent.textContent=parts.accent;
 second.append(document.createTextNode(parts.before),accent,document.createTextNode(parts.after));title.append(first,second);
 title.classList.toggle('compact',Math.max(parts.first.length,parts.before.length+parts.accent.length+parts.after.length)>11);
 for(const [id,field]of [['poem','body'],['personal','personal'],['code','code'],['thought','thought']])document.getElementById(id).textContent=note[field];
 window.renderOutings?.(batch);
 const birthdayLabels={anticipation:'A WISH BEFORE YOUR DAY',birthday:'HAPPY BIRTHDAY, FRED',afterglow:'A LITTLE BIRTHDAY GLOW'};
 document.getElementById('edition').textContent=birthdayLabels[batch?.romance?.birthday]||(window.Holiday?.active.id!=='daily'&&window.Holiday?.active.label?'FOR FRED · '+window.Holiday.active.label:'A NOTE IN THE BLUE');
 window.currentCopyNote=note;window.currentLetter=true;window.currentCopyIsAI=Boolean(batch);window.currentCopySlotKey=window.CopyContext.timeContext().slotKey;
 try{copyStorage?.setItem('bw-last-letter-v1',JSON.stringify({date:window.CopyContext.calendar().date,note,batch:batch?{...batch,notes:undefined}:null}))}catch{}
 window.copyExhausted=false;document.getElementById('shuffle').textContent='换一段心情 ↗';requestAnimationFrame(fitTitle);return true;
}
function makeCopy(){
 const batches=window.CopySupply?.batches()||[window.aiCopy];let hasAI=false;
 for(const batch of batches){
  if(!window.CopyContext.usableBatch(batch)||!batch.notes?.every(n=>window.copyTitleParts(n)))continue;
  hasAI=true;
  const note=copyDeck.choose(batch.notes.filter(n=>window.CopyContext.noteFitsTime(n)));if(note&&showNote(note,batch))return;
 }
 // Holiday fallback also uses the read ledger, instead of cycling three fixed paragraphs.
 if(!hasAI&&window.Holiday?.active.id&&window.Holiday.active.id!=='daily'){
  const note=window.Holiday.fallbackNote?.();
  const fresh=note&&window.CopyContext.noteFitsTime(note)&&copyDeck.choose([note]);if(fresh&&showNote(fresh,null))return;
 }else if(!hasAI){
  const source=window.CopyContext.calendar().dayType==='weekend'?dailyCopy.weekend:dailyCopy;
  const notes=source.titleLines.map((row,i)=>({title:row[0]+row[1]+row[2]+'。',accent:row[2],body:source.bodyPairs[i%source.bodyPairs.length].join(''),personal:source.personal[i%source.personal.length],code:source.codeBits[i%source.codeBits.length],thought:source.thoughts[i%source.thoughts.length]})).filter(n=>window.copyTitleParts(n)&&window.CopyContext.noteFitsTime(n));
  const note=copyDeck.choose(notes);if(note&&showNote(note,null))return;
 }
 // Supply failed or all notes were read: keep the current letter, never reset the deck.
 if(!window.currentLetter){try{const last=JSON.parse(copyStorage?.getItem('bw-last-letter-v1')||'null');if(last?.date===window.CopyContext.calendar().date&&(!last.batch||window.CopyContext.usableBatch(last.batch))&&window.copyTitleParts(last.note)&&window.CopyContext.noteFitsTime(last.note))showNote(last.note,last.batch)}catch{}}
 if(window.currentCopySlotKey!==window.CopyContext.timeContext().slotKey||!window.CopyContext.noteFitsTime(window.currentCopyNote)){showNote({title:'留一点安静在这里，等你有空时路过。',accent:'有空时路过',body:'还有一些话，想慢慢说给你听。',personal:'有空时，来这里歇一会儿。',code:'留一点空白，给下一次相见。',thought:'想念不赶时间。'},null);}
 window.copyExhausted=true;
 document.getElementById('shuffle').textContent='等下一封新的短笺 ↗';
 window.CopySupply?.request();
}
function fitTitle(){
 const title=document.getElementById('title');
 title.style.fontSize='';
 const style=getComputedStyle(title),base=parseFloat(style.fontSize),available=title.clientWidth-4;
 const first=title.querySelector('.title-line');
 if(!first||getComputedStyle(first).display==='inline')return;
 const measure=document.createElement('canvas').getContext('2d');measure.font=`${style.fontWeight} ${base}px ${style.fontFamily}`;
 const widest=Math.max(...[...title.querySelectorAll('.title-line')].map(line=>measure.measureText(line.textContent).width));
 if(widest>available)title.style.fontSize=`${Math.max(30,base*available/widest)}px`;
}
const titleObserver=new ResizeObserver(()=>fitTitle());titleObserver.observe(document.querySelector('.letter'));
window.addEventListener('resize',fitTitle,{passive:true});
makeCopy();
document.getElementById('shuffle').addEventListener('click',makeCopy);
