import {calendar,timeGuidance,timeViolations} from './context.mjs';
import {ensureNovel} from './novelty.mjs';
export const COPY_POLICY_VERSION = 6;
export const unsafeTime = /昨天|昨晚|昨日|昨夜|前天|前晚|前夜|前[两几数\d一二三四五六七八九十]+天|上[周月]|上个[月周]|上星期|(?:\d+|[一二三四五六七八九十两几数]+)(?:天|日|周|个月|小时)前|刚才|方才|今晚|\d{4}[-年/]\d{1,2}[-月/]/;
export const limits = { title:28, accent:8, body:70, personal:32, code:48, thought:40 };
export function validate(data) {
  if (!Array.isArray(data?.notes) || data.notes.length < 8 || data.notes.length > 16) throw new Error('Expected 8–16 notes');
  const seen = new Set();
  const errors = [];
  for (const [index,note] of data.notes.entries()) {
    for (const [field, max] of Object.entries(limits)) {
      const value = note?.[field];
      const reason = typeof value !== 'string' || !value.trim() ? 'missing text' : [...value].length > max ? `length ${[...value].length} exceeds ${max}` : /[<>\n\r]|```|手抓饭|bug/i.test(value) ? 'unsupported markup or content' : unsafeTime.test(value) ? 'relative time or date' : '';
      if (reason) errors.push(`note ${index+1}: Invalid field: ${field} (${reason})`);
    }
    if (!note || Object.keys(limits).some(field=>typeof note[field]!=='string')) continue;
    const lines=note.title.match(/^([^，。！？]+，)([^，。！？]+[。！？])$/u);
    if(!lines || lines.slice(1).some(line=>[...line].length<5||[...line].length>14)) errors.push(`note ${index+1}: title must be a complete sentence with two 4–13 character clauses separated by ， and end with punctuation`);
    if(!lines?.[2].includes(note.accent) || /^(的|是|你的|愿你|你真)$/.test(note.accent)) errors.push(`note ${index+1}: accent must be a meaningful exact substring of the second title clause`);
    if(/(?:的|是|愿你|你真|你的|让你|希望你)[。！？]$/.test(note.title)) errors.push(`note ${index+1}: title ends with an unfinished phrase`);
    if(Object.values(note).some(value=>typeof value==='string' && /表达对|表达.*(?:关注|欣赏|共鸣)|不施加压力|再次(?:提及|夸赞)|通用问候|不提具体|结合.*表达|侧重关心|展现细心/.test(value))) errors.push(`note ${index+1}: reader-visible copy contains writing instructions`);
    const signature = note.title;
    if (seen.has(signature)) errors.push(`note ${index+1}: Duplicate title`);
    seen.add(signature);
  }
  if (errors.length) throw new Error(errors.join('; '));
  return data;
}
const schema = { type:'object', properties:{ notes:{type:'array', items:{type:'object', properties:Object.fromEntries(Object.keys(limits).map(k=>[k,{type:'string'}])), required:Object.keys(limits)}}}, required:['notes'] };
export async function generateValidatedCopy(prompt, model, apiKey, fetcher = fetch, options = {}) {
  const contents=[{role:'user',parts:[{text:prompt}]}];
  for(let attempt=0;attempt<3;attempt++){
    const response=await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,{
      method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':apiKey},
      body:JSON.stringify({contents,generationConfig:{responseMimeType:'application/json',responseSchema:schema,maxOutputTokens:8192}}),signal:AbortSignal.timeout(attempt===2?45000:60000)
    });
    if(!response.ok)throw new Error(`Gemini HTTP ${response.status}`);
    const result=await response.json();
    const text=result.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text||'').join('');
    let feedback;
    try{const validated=validate(JSON.parse(text));if(options.expectedCount&&validated.notes.length!==options.expectedCount)throw Error(`Expected exactly ${options.expectedCount} complete notes`);if(options.now){const errors=validated.notes.flatMap((note,i)=>timeViolations(note,options.now).map(reason=>`note ${i+1}.${reason}`));if(errors.length)throw Error('Copy time mismatch: '+errors.join('; '));}if(options.history)ensureNovel(validated,options.history);if(attempt>=1)return validated;feedback='格式已通过，请逐条编辑审校完整性、事实与语气。';}catch(error){
      if(attempt===2)throw error;
      feedback=(attempt===1?'这是最后一次定点修复：只修复下列不合格条目，保留其余已合格短笺，不删减数量。':'')+(error instanceof SyntaxError?'Invalid JSON':error.message);
    }
      console.log('Reviewing Gemini copy for complete sentences, facts and natural wording.');
      contents.push({role:'model',parts:[{text}]},{role:'user',parts:[{text:`逐条审校并交付上一批全部短笺的最终版。修复残句、语序、时间和未提供的事实；thought 必须是直接写给收件人的一句话，不能是写作说明。不得把职业背景扩写为已经证实的能力或成果。只输出 JSON。字符数包含标点、空格、英文，每个字段上限：${JSON.stringify(limits)}；title 是完整的两分句句子，用一个中文逗号分开、句末带句号，每分句4–13字。accent 必须原样出现在第二分句中，不能额外追加。正文尽量20–45字，落款8–22字。过往事件只用“之前”“那次”，不写任何相对时间或具体日期。同时核对原始提示中的工作日/周末、天气和出游安排：禁止将工作日祝福混进周末、不把未知出门安排写成事实、不把早间观测写成全天实时天气、不编造活动。不要改变事实。校验反馈：${feedback}。${options.now?timeGuidance(options.now):''}`} ]});
  }
}
export function activeEvents(recent, dateKey = calendar().date) {
  if (!Array.isArray(recent?.events)) throw new Error('Fred recent events must be an array');
  const isoDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
  for (const event of recent.events) {
    if (!event || !isoDate(event.date) || !isoDate(event.expires) || event.expires < event.date || typeof event.fact !== 'string' || !event.fact.trim()) throw new Error('Invalid recent event date, expiry or fact');
  }
  return recent.events.filter(event => event.date <= dateKey && event.expires >= dateKey);
}

// Public diagnostics are deliberately a fixed vocabulary, never provider/model text.
export function generationFailure(error){
 const message=String(error?.message||'');
 const http=message.match(/^Gemini HTTP (\d{3})$/);if(http)return 'gemini_http_'+http[1];
 if(error instanceof SyntaxError)return 'model_json_invalid';
 if(['TimeoutError','AbortError'].includes(error?.name))return 'provider_timeout';
 if(/repeated|too similar|Duplicate title/.test(message))return 'copy_repeated';
 if(/^Copy time mismatch/.test(message))return 'copy_time_mismatch';
 if(/^Expected/.test(message))return 'copy_count_invalid';
 if(/^note \d+:/.test(message))return 'copy_validation_failed';
 if(/FRED_|Fred|preference/.test(message))return 'copy_configuration_invalid';
 if(error?.name==='TypeError')return 'provider_network_failed';
 return 'generation_failed';
}
