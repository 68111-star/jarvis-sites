const http=require('http'),fs=require('fs'),path=require('path');
const page=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');

// ---- 留言系統：本地 messages.jsonl + FormSubmit 轉發電郵 ----
const MSG_SITE="Daily Prayer AI";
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
 if(u.pathname==='/api/plus-prayer'&&req.method==='POST'){let raw='';req.on('data',c=>{raw+=c;if(raw.length>4096)req.destroy()});req.on('end',()=>{let b={};try{b=JSON.parse(raw||'{}')}catch(e){}const codes=(process.env.PLUS_CODES||'').split(',').map(x=>x.trim()).filter(Boolean);res.setHeader('Content-Type','application/json; charset=utf-8');if(!codes.length||!codes.includes(String(b.code||'').trim())){res.writeHead(403);return res.end(JSON.stringify({error:'invalid_code'}))}const topic=String(b.topic||'today').slice(0,80).replace(/[<>&]/g,'');const prayers=[`Lord, I bring You my ${topic}. Quiet my mind, guide my steps, and remind me You are near. Amen.`,`Father, thank You for today. In my ${topic}, give me peace, wisdom, and rest tonight. Amen.`,`Jesus, walk with me through ${topic}. I trust Your love and Your timing. Amen.`];res.writeHead(200);res.end(JSON.stringify({prayer:prayers[Math.floor(Math.random()*prayers.length)]}))});return}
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
  // 後台轉發，不阻塞客人提交
  (async()=>{try{
   const payload={_subject:'['+MSG_SITE+'] 新留言',site:MSG_SITE,name,contact,message};
   if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact))payload.email=contact;
   const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),8000);
   try{
    const r=await fetch('https://formsubmit.co/ajax/youshudeji@proton.me',{method:'POST',signal:ctl.signal,headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(payload)});
    const txt=await r.text().catch(()=>'');
    console.log('formsubmit forward',MSG_SITE,r.status,txt.slice(0,200));
   }finally{clearTimeout(t)}
  }catch(e){console.error('formsubmit forward failed',MSG_SITE,e.message)}})();
  return msgJson(res,200,{ok:true});
 }
 return msgJson(res,405,{error:'method_not_allowed'});
}

http.createServer((req,res)=>{const u=new URL(req.url,'http://x');
 if(u.pathname==='/api/plus-prayer'&&req.method==='POST'){let raw='';req.on('data',c=>{raw+=c;if(raw.length>4096)req.destroy()});req.on('end',()=>{let b={};try{b=JSON.parse(raw||'{}')}catch(e){}const codes=(process.env.PLUS_CODES||'').split(',').map(x=>x.trim()).filter(Boolean);res.setHeader('Content-Type','application/json; charset=utf-8');if(!codes.length||!codes.includes(String(b.code||'').trim())){res.writeHead(403);return res.end(JSON.stringify({error:'invalid_code'}))}const topic=String(b.topic||'today').slice(0,80).replace(/[<>&]/g,'');const prayers=[`Lord, I bring You my ${topic}. Quiet my mind, guide my steps, and remind me You are near. Amen.`,`Father, thank You for today. In my ${topic}, give me peace, wisdom, and rest tonight. Amen.`,`Jesus, walk with me through ${topic}. I trust Your love and Your timing. Amen.`];res.writeHead(200);res.end(JSON.stringify({prayer:prayers[Math.floor(Math.random()*prayers.length)]}))});return}
 if(u.pathname==='/api/message'||u.pathname==='/api/messages')return handleMessage(req,res,u);
 if(u.pathname==='/robots.txt'||u.pathname==='/sitemap.xml'){const isXml=u.pathname.endsWith('.xml');const f=path.join(__dirname,u.pathname.slice(1));const body=fs.existsSync(f)?fs.readFileSync(f,'utf8'):(isXml?'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://daily-prayer-ai.onrender.com/</loc><changefreq>daily</changefreq><priority>1.0</priority></url></urlset>\n':'User-agent: *\nAllow: /\nSitemap: https://daily-prayer-ai.onrender.com/sitemap.xml\n');res.writeHead(200,{'Content-Type':isXml?'application/xml':'text/plain; charset=utf-8'});return res.end(body)}
 if(u.pathname==='/health'){res.writeHead(200);return res.end('ok')}
res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(page);
}).listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('listening '+(process.env.PORT||3000)));
