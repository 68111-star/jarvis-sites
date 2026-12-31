const http=require('http'),fs=require('fs'),path=require('path');
let page=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');

// ---- 留言双通道: 浏览器直发 FormSubmit (触发激活, 服务端转发作备份) ----
const MSG_INJECT = `<script>(function(){var _f=window.fetch;window.fetch=function(u,o){try{var url=typeof u==='string'?u:(u&&u.url)||'';if(url.indexOf('/api/message')>-1&&o&&o.method==='POST'&&o.body){var b={};try{b=JSON.parse(o.body)}catch(e){}var p={_subject:'[site message] '+(b.name||''),_captcha:'false',_template:'table',name:b.name||'',contact:b.contact||'',message:b.message||'',page:location.href};if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.contact||''))p.email=b.contact;_f('https://formsubmit.co/ajax/youshudeji@proton.me',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(p)}).catch(function(){});}}catch(e){}return _f.apply(this,arguments);};})();</script>`;
page = page.includes('</body>') ? page.replace('</body>', MSG_INJECT+'</body>') : page+MSG_INJECT;
// Stripe Payment Links 待主代理接入；为空时按钮显示 Coming soon
const LINKS={pack19:'https://buy.stripe.com/7sY14p86NbV7dKGclYf3a0h',pro12:'https://buy.stripe.com/14A14pdr7cZb21YbhUf3a0i'};
function send(res,code,type,body){res.writeHead(code,{'Content-Type':type});res.end(body)}
const STOP=new Set('the and for with you your our are will have has this that from they their who what when where which while about into over under per all any can must should would could been being work working team ability strong excellent including required requirements experience years year skills skill job role position company business using use used day days time high level levels knowledge understanding environment support ensure provide provides including include includes related field degree bachelor preferred plus etc within across multiple various new key'.split(' '));
function words(t){return (t.toLowerCase().match(/[a-z][a-z0-9+#.-]{2,}/g)||[]).map(w=>w.replace(/[.-]+$/,''))}
function analyze(resume,jd){
 const r=resume.slice(0,30000),j=jd.slice(0,30000);
 const rw=new Set(words(r));
 const freq={};for(const w of words(j)){if(STOP.has(w)||w.length<3)continue;freq[w]=(freq[w]||0)+1}
 const keywords=Object.entries(freq).sort((a,b)=>b[1]-a[1]).slice(0,40).map(e=>e[0]);
 const matched=keywords.filter(k=>rw.has(k)),missing=keywords.filter(k=>!rw.has(k));
 const kwScore=keywords.length?Math.round(matched.length/keywords.length*100):0;
 const checks=[];
 const add=(label,ok,tip)=>checks.push({label,ok,tip});
 add('Has email address',/[\w.+-]+@[\w-]+\.[\w.]+/.test(r),'Add a professional email at the top.');
 add('Has phone number',/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/.test(r),'Add a US phone number.');
 add('Has Experience section',/experience|employment|work history/i.test(r),'Use a clear "Experience" heading ATS can parse.');
 add('Has Skills section',/skills|technical skills|core competencies/i.test(r),'Add a Skills section with job keywords.');
 add('Has Education section',/education|university|college|bachelor|master/i.test(r),'Add an Education section.');
 add('Quantified results (numbers/%)',/\d+\s*%|\$\s?\d|\d+\s*(users|customers|clients|projects|people|team)/i.test(r),'Add numbers: %, $, team size, volume.');
 add('Strong action verbs',/(led|built|improved|increased|reduced|launched|managed|designed|developed|delivered|achieved|created|implemented)/i.test(r),'Start bullets with Led, Built, Improved, Reduced...');
 add('Right length (300-900 words)',words(r).length>=300&&words(r).length<=900,'Aim for 300-900 words for a 1-2 page resume.');
 add('No tables/graphics text',!/(\||\t{2,})/.test(r),'Avoid tables and columns; ATS parsers scramble them.');
 add('Dates on jobs',/(19|20)\d{2}/.test(r),'Add start/end years for each role.');
 const checkScore=Math.round(checks.filter(c=>c.ok).length/checks.length*100);
 const score=Math.round(kwScore*0.6+checkScore*0.4);
 return {score,grade:score>=75?'Strong match':score>=55?'Decent — fix the gaps':score>=35?'Weak — likely filtered out':'Very weak — rewrite needed',keywordScore:kwScore,checkScore,matched:matched.slice(0,15),missing:missing.slice(0,12),lockedMissing:Math.max(0,missing.length-12),checks,wordCount:words(r).length,
  sampleBullet:missing.length?`Example fix: add a bullet proving "${missing[0]}" — e.g. "Used ${missing[0]} to deliver [result] for [team/customer], improving [metric] by [X]%." Only add skills you truly have.`:'Great keyword coverage. Next: quantify every bullet.',
  disclaimer:'Score is an estimate based on keyword and format checks. It does not guarantee interviews or passing any specific ATS.'};
}
const hits=new Map();
// ---- Message system: local messages.jsonl + FormSubmit email forward ----
const MSG_SITE="ATS Resume Check";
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
   const payload={_captcha:'false',_template:'table',_subject:'['+MSG_SITE+'] New message',site:MSG_SITE,name,contact,message};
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
async function readJson(req,limit){
 let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>limit)throw new Error('too_large')}
 return JSON.parse(raw||'{}');
}
http.createServer(async(req,res)=>{
 const u=new URL(req.url,'http://x');
 if(u.pathname==='/api/message'||u.pathname==='/api/messages')return handleMessage(req,res,u);
 try{
  if(u.pathname==='/health')return send(res,200,'text/plain','ok');
  if(u.pathname==='/api/analyze'&&req.method==='POST'){
   const ip=req.headers['x-forwarded-for']||req.socket.remoteAddress||'';const now=Date.now();
   const arr=(hits.get(ip)||[]).filter(t=>now-t<60000);arr.push(now);hits.set(ip,arr);
   if(arr.length>12)return send(res,429,'application/json',JSON.stringify({error:'Too many checks. Wait a minute.'}));
   let body;try{body=await readJson(req,131072)}catch(e){return send(res,400,'application/json',JSON.stringify({error:'Paste shorter text (max ~30k characters each).'}))}
   const resume=String(body.resume||''),jd=String(body.jd||'');
   if(resume.trim().length<100)return send(res,400,'application/json',JSON.stringify({error:'Paste your full resume text (at least 100 characters).'}));
   if(jd.trim().length<100)return send(res,400,'application/json',JSON.stringify({error:'Paste the job description (at least 100 characters).'}));
   return send(res,200,'application/json; charset=utf-8',JSON.stringify(analyze(resume,jd)));
  }
  if(u.pathname==='/api/links')return send(res,200,'application/json',JSON.stringify(LINKS));
  if(u.pathname==='/guide'){const g=path.join(__dirname,'guide.html');if(fs.existsSync(g)){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(fs.readFileSync(g,'utf8'))}}
  if(u.pathname==='/llms.txt')return send(res,200,'text/plain; charset=utf-8','# ATS Resume Check\n> Free ATS resume score: paste resume + job description, get match score, missing keywords and format checks in seconds. Tailored Resume Pack $19 one-time, Pro $12/month.\n## Service\n- Free check: keyword match + 10 format checks\n- Tailored Pack: rewritten bullets, skills section and cover letter by email within 1 business day\n');
  if(u.pathname==='/robots.txt'||u.pathname==='/sitemap.xml'){const isXml=u.pathname.endsWith('.xml');const f=path.join(__dirname,u.pathname.slice(1));const body=fs.existsSync(f)?fs.readFileSync(f,'utf8'):(isXml?'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://ats-resume-mdk9.onrender.com/</loc><changefreq>daily</changefreq><priority>1.0</priority></url></urlset>\n':'User-agent: *\nAllow: /\nSitemap: https://ats-resume-mdk9.onrender.com/sitemap.xml\n');res.writeHead(200,{'Content-Type':isXml?'application/xml':'text/plain; charset=utf-8'});return res.end(body)}
  return send(res,200,'text/html; charset=utf-8',page);
 }catch(e){return send(res,500,'application/json',JSON.stringify({error:'Check failed. Try again.'}))}
}).listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('listening '+(process.env.PORT||3000)));
