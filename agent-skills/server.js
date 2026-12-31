const http=require('http'),fs=require('fs'),path=require('path');
let page=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');

// ---- 留言双通道: 浏览器直发 FormSubmit (触发激活, 服务端转发作备份) ----
const MSG_INJECT = `<script>(function(){var _f=window.fetch;window.fetch=function(u,o){try{var url=typeof u==='string'?u:(u&&u.url)||'';if(url.indexOf('/api/message')>-1&&o&&o.method==='POST'&&o.body){var b={};try{b=JSON.parse(o.body)}catch(e){}var p={_subject:'[site message] '+(b.name||''),_captcha:'false',_template:'table',name:b.name||'',contact:b.contact||'',message:b.message||'',page:location.href};if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.contact||''))p.email=b.contact;_f('https://formsubmit.co/ajax/youshudeji@proton.me',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(p)}).catch(function(){});}}catch(e){}return _f.apply(this,arguments);};})();</script>`;
page = page.includes('</body>') ? page.replace('</body>', MSG_INJECT+'</body>') : page+MSG_INJECT;
// Stripe Payment Links 待主代理接入；为空显示 Coming soon
const LINKS={pack29:'https://buy.stripe.com/7sY5kF9aR5wJ362dq2f3a0f',sub9:'https://buy.stripe.com/14A3cx72J2kx21Ydq2f3a0g'};
function send(res,code,type,body){res.writeHead(code,{'Content-Type':type});res.end(body)}
const SKILLS=[
 ['review-reply','Google review replies','Reply to reviews in your voice, handle bad ones calmly'],
 ['whatsapp-support','WhatsApp customer support','Answer FAQs, take bookings, escalate when needed'],
 ['threads-content','Threads / IG content','7 posts a week in your tone, hooks that get replies'],
 ['aeo-audit','Get found by AI search','Check if ChatGPT/Gemini mention you, fix the gaps'],
 ['quote-invoice','Quotes & invoices','Turn a chat into a clean quote in minutes'],
 ['menu-translate','Menu & price list translator','Translate menus keeping dish names sellable'],
 ['booking-reminder','Booking reminders','Confirmations, reminders, no-show recovery'],
 ['seo-pages','Local SEO pages','One page per service + district that ranks'],
 ['ad-copy','Ad copy that converts','Meta/Google ad angles, headlines, first lines'],
 ['complaint-handler','Complaint handler','De-escalate, offer fixes, protect your rating'],
 ['staff-training','Staff training SOPs','Turn how you do it into checklists new staff follow'],
 ['supplier-email','Supplier emails','Negotiate, chase delivery, compare quotes']];
function slug(s){return String(s||'my-business').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)||'my-business'}
function genSkill(q){
 const biz=String(q.biz||'').slice(0,60),ind=String(q.industry||'').slice(0,40),task=String(q.task||'').slice(0,80),tone=String(q.tone||'friendly').slice(0,30),lang=String(q.lang||'English').slice(0,30);
 const name=slug(biz||ind)+'-assistant';
 const md=['---','name: '+name,'description: AI assistant skill for '+(biz||'a small business')+(ind?' ('+ind+')':'')+'. Use for '+(task||'customer messages')+'.','---','',
 '# '+(biz||'My Business')+' Assistant','',
 '## Role','You are the assistant for '+(biz||'this business')+(ind?', a '+ind+' business':'')+'. Tone: '+tone+'. Language: '+lang+'.','',
 '## Main task',task||'Reply to customer messages and help with bookings.','',
 '## Rules','- Keep replies short. One clear next step per message.','- Never invent prices, opening hours or availability. Ask if unsure.','- If a customer is angry, apologise once, offer a concrete fix, escalate to the owner.','- End booking messages with date, time and what to bring.','',
 '## Output format','1. Greeting with customer name if known','2. Answer in 2-3 short lines','3. One question or call to action','',
 '## Examples','Customer: "How much?"','Assistant: "Hi! It depends on the size — send me a photo and I will quote you in 5 minutes."'].join('\n');
 return {name,preview:md.split('\n').slice(0,14).join('\n'),full:md,locked:['Full rule set for refunds, complaints and no-shows','20 ready reply templates for your industry','Booking + reminder workflow','Upsell scripts that do not sound pushy','Weekly content calendar skill']};
}
// ---- 留言系统：本地 messages.jsonl + FormSubmit 转发 ----
const MSG_SITE='Agent Skills Pack';
const msgHits=new Map();
function msgJson(res,code,obj){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(obj))}
async function handleMessage(req,res,u){
 if(u.pathname==='/api/messages'&&req.method==='GET'){
  const token=process.env.ADMIN_TOKEN;
  if(!token||req.headers['x-admin-token']!==token)return msgJson(res,403,{error:'forbidden'});
  const f=path.join(__dirname,'messages.jsonl');let list=[];
  if(fs.existsSync(f))list=fs.readFileSync(f,'utf8').split('\n').filter(Boolean).map(l=>{try{return JSON.parse(l)}catch(e){return null}}).filter(Boolean);
  return msgJson(res,200,{site:MSG_SITE,count:list.length,messages:list.slice(-200)});
 }
 if(u.pathname==='/api/message'&&req.method==='POST'){
  const ip=String(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').split(',')[0].trim();
  const now=Date.now();const arr=(msgHits.get(ip)||[]).filter(t=>now-t<60000);
  if(arr.length>=3)return msgJson(res,429,{error:'too_many_requests'});
  arr.push(now);msgHits.set(ip,arr);
  let raw='';let tooBig=false;
  for await(const chunk of req){raw+=chunk;if(raw.length>16384){tooBig=true;break}}
  if(tooBig)return msgJson(res,413,{error:'too_large'});
  let body;try{body=JSON.parse(raw||'{}')}catch(e){return msgJson(res,400,{error:'bad_json'})}
  const name=String(body.name||'').trim(),contact=String(body.contact||'').trim(),message=String(body.message||'').trim();
  if(!contact||!message)return msgJson(res,400,{error:'contact_and_message_required'});
  if(name.length>50||contact.length>100||message.length>1000)return msgJson(res,400,{error:'too_long'});
  const rec={ts:new Date().toISOString(),site:MSG_SITE,name,contact,message};
  try{fs.appendFileSync(path.join(__dirname,'messages.jsonl'),JSON.stringify(rec)+'\n')}catch(e){console.error('message save failed',e.message);return msgJson(res,500,{error:'save_failed'})}
  (async()=>{try{
   const payload={_captcha:'false',_template:'table',_subject:'['+MSG_SITE+'] new message',site:MSG_SITE,name,contact,message};
   if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact))payload.email=contact;
   const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),8000);
   try{
    const r=await fetch('https://formsubmit.co/ajax/youshudeji@proton.me',{method:'POST',signal:ctl.signal,headers:{'Content-Type':'application/json','Accept':'application/json','User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36','Origin':'https://'+(req.headers.host||''),'Referer':'https://'+(req.headers.host||'')+'/'},body:JSON.stringify(payload)});
    const txt=await r.text().catch(()=>'');
    console.log('formsubmit forward',MSG_SITE,r.status,txt.slice(0,200));
   }finally{clearTimeout(t)}
  }catch(e){console.error('formsubmit forward failed',MSG_SITE,e.message)}})();
  return msgJson(res,200,{ok:true});
 }
 return msgJson(res,405,{error:'method_not_allowed'});
}
http.createServer(async(req,res)=>{
 const u=new URL(req.url,'http://x');
 if(u.pathname==='/api/message'||u.pathname==='/api/messages')return handleMessage(req,res,u);
 try{
  if(u.pathname==='/health')return send(res,200,'text/plain','ok');
  if(u.pathname==='/api/links')return send(res,200,'application/json',JSON.stringify(LINKS));
  if(u.pathname==='/api/skills')return send(res,200,'application/json; charset=utf-8',JSON.stringify(SKILLS.map(s=>({id:s[0],title:s[1],desc:s[2]}))));
  if(u.pathname==='/api/generate'){
   const q=Object.fromEntries(u.searchParams);
   if(!q.biz&&!q.industry)return send(res,400,'application/json',JSON.stringify({error:'Tell us your business name or industry'}));
   const g=genSkill(q);
   return send(res,200,'application/json; charset=utf-8',JSON.stringify({name:g.name,preview:g.preview,locked:g.locked}));
  }
  if(u.pathname==='/free-skill.md'){
   const g=genSkill({biz:'Sample Cafe',industry:'cafe',task:'reply to customer messages and take bookings',tone:'friendly',lang:'English + Cantonese'});
   res.writeHead(200,{'Content-Type':'text/markdown; charset=utf-8','Content-Disposition':'attachment; filename="sample-cafe-assistant-SKILL.md"'});
   return res.end(g.full);
  }
  if(u.pathname==='/guide'){const g=path.join(__dirname,'guide.html');if(fs.existsSync(g)){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(fs.readFileSync(g,'utf8'))}}
  if(u.pathname==='/llms.txt')return send(res,200,'text/plain; charset=utf-8','# Agent Skills Pack\n> Ready-made AI agent skills (SKILL.md) for small businesses: review replies, WhatsApp support, Threads content, AEO audit, quotes. Free custom skill generator. Full pack US$29, new skills US$9/month.\n');
  if(u.pathname==='/robots.txt'||u.pathname==='/sitemap.xml'){const isXml=u.pathname.endsWith('.xml');const f=path.join(__dirname,u.pathname.slice(1));const body=fs.existsSync(f)?fs.readFileSync(f,'utf8'):(isXml?'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://agent-skills-uj7v.onrender.com/</loc><changefreq>daily</changefreq><priority>1.0</priority></url></urlset>\n':'User-agent: *\nAllow: /\nSitemap: https://agent-skills-uj7v.onrender.com/sitemap.xml\n');res.writeHead(200,{'Content-Type':isXml?'application/xml':'text/plain; charset=utf-8'});return res.end(body)}
  return send(res,200,'text/html; charset=utf-8',page);
 }catch(e){return send(res,500,'application/json',JSON.stringify({error:'Something failed, try again'}))}
}).listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('listening '+(process.env.PORT||3000)));
