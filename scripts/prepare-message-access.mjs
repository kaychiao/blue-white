// Local-only preparation. Does not send a message, commit credentials or print access links.
import {readFile,writeFile,mkdir,chmod} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
const root=new URL('../',import.meta.url),local=new URL('.cache/message-access/',root);
await mkdir(local,{recursive:true,mode:0o700});await chmod(local,0o700);
const token=()=>randomBytes(32).toString('base64url');
let previous;try{previous=JSON.parse(await readFile(new URL('private.json',local),'utf8'))}catch(error){if(error.code!=='ENOENT')throw error}
const account=JSON.parse(await readFile(new URL('.cache/weixin-probe/account.json',root),'utf8'));
const context=JSON.parse(await readFile(new URL('.cache/weixin-probe/test-context.json',root),'utf8'));
if(context.owner!==account.userId)throw Error('The context must belong to the previously verified owner.');
const channel={...account,contextToken:context.contextToken,adminKey:previous?.channel?.adminKey||token(),archiveKey:previous?.channel?.archiveKey||token()};
const invite=previous?.invite||token();
const config={channel,invite,invitationUrl:'https://kaychiao.github.io/blue-white/#letter='+invite,inboxUrl:'https://kaychiao.github.io/blue-white/inbox.html#access='+channel.adminKey};
const values={WEIXIN_CHANNEL:JSON.stringify(channel),FRED_MESSAGE_INVITE:invite,FRED_CONTEXT:(await readFile(new URL('content/fred-context.cloudflare.json',root),'utf8')).trim()};
for(const [key,value]of Object.entries(values))if(Buffer.byteLength(value)>4800)throw Error(key+' exceeds the local size budget');
for(const [name,value]of [['private.json',JSON.stringify(config,null,2)],['secret-values.json',JSON.stringify(values)]]){await writeFile(new URL(name,local),value,{mode:0o600});await chmod(new URL(name,local),0o600)}
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>私密访问链接</title><style>body{font:16px/1.8 -apple-system,BlinkMacSystemFont,sans-serif;max-width:720px;margin:60px auto;padding:24px;color:#18304e;background:#f5f9ff}a{color:#286cb6;overflow-wrap:anywhere}section{padding:24px 0;border-top:1px solid #d2dfed}p{color:#526985}</style><h1>留言功能 · 私密访问链接</h1><p>此文件只保存在本机，不提交到 Git。请只把“Fred 的留言链接”发给 Fred；管理链接和加密密钥只留给自己。</p><section><h2>Fred 的留言链接</h2><a href="${config.invitationUrl}">${config.invitationUrl}</a></section><section><h2>我的私密收件箱</h2><a href="${config.inboxUrl}">${config.inboxUrl}</a></section><p>同一标签页会记住授权；正文不会写进页面源码。微信未送达时，请到私密收件箱回溯。密钥备份在同目录 private.json，归档依赖 archiveKey，请妥善保存。</p></html>`;
await writeFile(new URL('links.html',local),html,{mode:0o600});await chmod(new URL('links.html',local),0o600);
console.log('Prepared owner-only .cache/message-access/links.html and secret-values.json. No message was sent.');
