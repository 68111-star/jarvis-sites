const http=require('http'),fs=require('fs'),path=require('path');
let Solar; try{Solar=require('lunar-javascript').Solar}catch(e){}
const links={68:'https://buy.stripe.com/5kQ5kF9aRe3f3624Twf3a00',128:'https://buy.stripe.com/5kQ3cx3Qx7ERcGC4Twf3a01',188:'https://buy.stripe.com/6oU3cx72J9MZ4a63Psf3a02',18888:'https://buy.stripe.com/bJe00l3Qx9MZbCy1Hkf3a04',18:'https://buy.stripe.com/6oU3cx4UBe3f6ieclYf3a05',38:'https://buy.stripe.com/cNi6oJ5YF3oB0XUgCef3a06'};
let page=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');

// ---- 留言双通道: 浏览器直发 FormSubmit (触发激活, 服务端转发作备份) ----
const MSG_INJECT = `<script>(function(){var _f=window.fetch;window.fetch=function(u,o){try{var url=typeof u==='string'?u:(u&&u.url)||'';if(url.indexOf('/api/message')>-1&&o&&o.method==='POST'&&o.body){var b={};try{b=JSON.parse(o.body)}catch(e){}var p={_subject:'[site message] '+(b.name||''),_captcha:'false',_template:'table',name:b.name||'',contact:b.contact||'',message:b.message||'',page:location.href};if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.contact||''))p.email=b.contact;_f('https://formsubmit.co/ajax/youshudeji@proton.me',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(p)}).catch(function(){});}}catch(e){}return _f.apply(this,arguments);};})();</script>`;
page = page.includes('</body>') ? page.replace('</body>', MSG_INJECT+'</body>') : page+MSG_INJECT;

// ---- 留言系統：本地 messages.jsonl + FormSubmit 轉發電郵 ----
const MSG_SITE="有數得計";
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
  // 後台轉發，不阻塞客人提交
  (async()=>{try{
   const payload={_captcha:'false',_template:'table',_subject:'['+MSG_SITE+'] 新留言',site:MSG_SITE,name,contact,message};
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

http.createServer((req,res)=>{
 const u=new URL(req.url,'http://x');
 if(u.pathname==='/api/message'||u.pathname==='/api/messages')return handleMessage(req,res,u);
 if(u.pathname==='/api/chart'){
   const y=+u.searchParams.get('y'),m=+u.searchParams.get('m'),d=+u.searchParams.get('d'),h=u.searchParams.get('h')===null?12:+u.searchParams.get('h');
   let out={};
   if(!(y>=1900&&y<=2100&&m>=1&&m<=12&&d>=1&&d<=31&&h>=0&&h<=23)){res.writeHead(400,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({error:'invalid_date'}))}
   try{if(Solar){const l=Solar.fromYmdHms(y,m,d,h,0,0).getLunar();const ec=l.getEightChar();out={bazi:[ec.getYear(),ec.getMonth(),ec.getDay(),ec.getTime()],dayMaster:ec.getDayGan(),lunar:l.toString(),zodiac:l.getYearShengXiao()};}}catch(e){res.writeHead(400,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({error:'invalid_date'}))}
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify(out));
 }
 if(u.pathname==='/guide'){const g=path.join(__dirname,'guide.html');if(fs.existsSync(g)){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(fs.readFileSync(g,'utf8'))}}
  if(u.pathname==='/llms.txt'){res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8'});return res.end('# 有數得計\n> AI命理報告：免費八字排盤、今日一籤與黃曆；流年簡批 HK$68、合盤 HK$128、雙系統深度 HK$188。娛樂與參考性質，不保證結果。\n- 首頁：https://mingli.dengvio.com/\n')};
  if(u.pathname==='/robots.txt'||u.pathname==='/sitemap.xml'){const isXml=u.pathname.endsWith('.xml');const f=path.join(__dirname,u.pathname.slice(1));const body=fs.existsSync(f)?fs.readFileSync(f,'utf8'):(isXml?'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://mingli.dengvio.com/</loc><changefreq>daily</changefreq><priority>1.0</priority></url></urlset>\n':'User-agent: *\nAllow: /\nSitemap: https://mingli.dengvio.com/sitemap.xml\n');res.writeHead(200,{'Content-Type':isXml?'application/xml':'text/plain; charset=utf-8'});return res.end(body)}
 if(u.pathname==='/health'){res.writeHead(200);return res.end('ok')}
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(page);
}).listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('listening '+(process.env.PORT||3000)));
