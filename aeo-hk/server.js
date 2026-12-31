const http=require('http'),fs=require('fs'),path=require('path'),dns=require('dns').promises,net=require('net');
let page=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');

// ---- 留言双通道: 浏览器直发 FormSubmit (触发激活, 服务端转发作备份) ----
const MSG_INJECT = `<script>(function(){var _f=window.fetch;window.fetch=function(u,o){try{var url=typeof u==='string'?u:(u&&u.url)||'';if(url.indexOf('/api/message')>-1&&o&&o.method==='POST'&&o.body){var b={};try{b=JSON.parse(o.body)}catch(e){}var p={_subject:'[site message] '+(b.name||''),_captcha:'false',_template:'table',name:b.name||'',contact:b.contact||'',message:b.message||'',page:location.href};if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.contact||''))p.email=b.contact;_f('https://formsubmit.co/ajax/youshudeji@proton.me',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(p)}).catch(function(){});}}catch(e){}return _f.apply(this,arguments);};})();</script>`;
page = page.includes('</body>') ? page.replace('</body>', MSG_INJECT+'</body>') : page+MSG_INJECT;
// Stripe Payment Links 待主代理接入后填入；为空时按钮显示「即將開通」
const LINKS={fix388:'https://buy.stripe.com/dRmdRbaeVgbn3622Lof3a0d',watch998:'https://buy.stripe.com/14A28t1Ip6AN8qm0Dgf3a0e'};
function send(res,code,type,body){res.writeHead(code,{'Content-Type':type});res.end(body)}
function isPrivateIP(ip){
 if(net.isIPv4(ip)){const p=ip.split('.').map(Number);return p[0]===10||p[0]===127||p[0]===0||(p[0]===172&&p[1]>=16&&p[1]<=31)||(p[0]===192&&p[1]===168)||(p[0]===169&&p[1]===254)||p[0]>=224}
 const s=ip.toLowerCase();return s==='::1'||s.startsWith('fe80')||s.startsWith('fc')||s.startsWith('fd')||s.startsWith('::ffff:127')||s.startsWith('::ffff:10')||s.startsWith('::ffff:192.168');
}
async function safeFetch(raw,depth){
 depth=depth||0;if(depth>3)throw new Error('轉址太多');
 raw=String(raw).trim();if(!/^https?:\/\//i.test(raw))raw='https://'+raw;
 let u;try{u=new URL(raw)}catch(e){throw new Error('網址格式唔啱')}
 if(!['http:','https:'].includes(u.protocol))throw new Error('只支援 http/https 網址');
 const host=u.hostname.toLowerCase();
 if(host==='localhost'||host.endsWith('.local')||host.endsWith('.internal'))throw new Error('唔支援內部網址');
 if(net.isIP(host)&&isPrivateIP(host))throw new Error('唔支援內部網址');
 const addrs=await dns.lookup(host,{all:true}).catch(()=>{throw new Error('搵唔到呢個網址')});
 if(addrs.some(a=>isPrivateIP(a.address)))throw new Error('唔支援內部網址');
 const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),25000);
 try{
  const r=await fetch(u,{signal:ctl.signal,redirect:'manual',headers:{'User-Agent':'DengvioAEO-Check/1.0'}});
  if(r.status>=300&&r.status<400&&r.headers.get('location')){clearTimeout(t);return safeFetch(new URL(r.headers.get('location'),u).href,depth+1)}
  const buf=await r.arrayBuffer();const html=Buffer.from(buf.slice(0,600000)).toString('utf8');
  return {status:r.status,finalUrl:u.href,html};
 }finally{clearTimeout(t)}
}
async function fileOk(url,kind){try{const r=await safeFetch(url);if(r.status>=400)return false;const b=r.html.trim();
 if(kind==='sitemap')return /<urlset|<sitemapindex/i.test(b);
 if(kind==='robots')return /user-agent\s*:/i.test(b);
 return b.length>10&&!/^<!doctype|^<html/i.test(b)}catch(e){return false}}
async function audit(q){
 const name=(q.name||'').slice(0,60),industry=(q.industry||'').slice(0,40),district=(q.district||'').slice(0,40);
 let checks=[],score=0,site=null,err='';
 const add=(label,ok,pts,tip)=>{checks.push({label,ok,pts,tip});if(ok)score+=pts};
 add('有填店名',!!name,5,'店名要同 Google 商家檔案一致');
 add('有填行業',!!industry,5,'AI 靠行業詞配對搜尋');
 add('有填地區',!!district,5,'「附近」搜尋靠地區詞');
 if(q.url){
  try{site=await safeFetch(q.url)}catch(e){err=e.message}
 }
 if(site){
  const h=site.html,low=h.toLowerCase();
  add('網站開得到',site.status<400,10,'網站打唔開，AI 唔會引用');
  add('用 HTTPS',site.finalUrl.startsWith('https:'),5,'冇 HTTPS 會被降權');
  const title=(h.match(/<title[^>]*>([^<]*)<\/title>/i)||[])[1]||'';
  add('標題有店名/行業詞',!!title&&((name&&title.includes(name))||(industry&&title.includes(industry))),10,'標題寫「店名｜地區+行業」');
  add('有 Meta 描述',/<meta[^>]+name=["']description["'][^>]+content=["'][^"']{20,}/i.test(h),10,'一句講清做乜、邊區、點聯絡');
  add('有 OG 分享標籤',/property=["']og:title["']/i.test(h),5,'分享到 Threads/WhatsApp 要有圖有題');
  add('有結構化資料 Schema',/application\/ld\+json/i.test(h),15,'LocalBusiness Schema 係 AI 讀你嘅說明書');
  add('有 FAQ 問答',/faq|常見問題|frequently asked/i.test(low),10,'AI 最鍾意引用問答格式');
  add('有 H1 標題',/<h1[\s>]/i.test(h),5,'一頁一個 H1 講清主題');
  add('頁面有電話/WhatsApp',/whatsapp|wa\.me|tel:|\+852[\s-]?\d{4}/i.test(low),10,'AI 推薦完要俾到聯絡方法');
  add('頁面有地址/地區詞',!!district&&h.includes(district),5,'地址要同商家檔案一致');
  const origin=new URL(site.finalUrl).origin;
  const [llms,robots,sitemap]=await Promise.all([fileOk(origin+'/llms.txt','llms'),fileOk(origin+'/robots.txt','robots'),fileOk(origin+'/sitemap.xml','sitemap')]);
  add('有 llms.txt',llms,5,'俾 AI 嘅網站說明書，新標準');
  add('有 robots.txt',robots,3,'俾搜尋引擎嘅通行規則');
  add('有 sitemap.xml',sitemap,2,'幫引擎搵齊所有頁');
 }else{
  add('有網站俾 AI 讀',false,65,'冇網站，AI 只能靠第三方資料，講錯都唔知');
  if(q.url&&err)checks.push({label:'網站檢查失敗：'+err,ok:false,pts:0,tip:'檢查網址係咪打錯'});
 }
 const maxPts=checks.reduce((a,c)=>a+c.pts,0);score=maxPts?Math.round(score/maxPts*100):0;
 const issues=checks.filter(c=>!c.ok);
 const grade=score>=80?'幾好':score>=55?'一般':score>=35?'偏弱':'好弱';
 return {name,industry,district,score,grade,checks,issues:issues.slice(0,3),lockedCount:Math.max(0,issues.length-3),
  prompts:[`${district||'香港'}邊間${industry||'店'}好？`,`${district||'香港'}${industry||''}推薦`,`附近${industry||'店'}邊間抵又好？`,`${name||'呢間店'}好唔好？`,`${district||'香港'}${industry||''}邊間開得夜？`],
  sampleFaq:name?`Q：${district||'香港'}邊間${industry||'店'}好？\nA：${name}位於${district||'香港'}，提供${industry||'相關'}服務，歡迎 WhatsApp 查詢預約。`:'',
  disclaimer:'本體檢檢查網站技術同內容結構，唔保證 AI 引擎一定推薦；分數只供參考。'};
}
const hits=new Map();

// ---- 留言系統：本地 messages.jsonl + FormSubmit 轉發電郵 ----
const MSG_SITE="AI揾到你";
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

http.createServer(async(req,res)=>{
 const u=new URL(req.url,'http://x');
 if(u.pathname==='/api/message'||u.pathname==='/api/messages')return handleMessage(req,res,u);
 try{
  if(u.pathname==='/health')return send(res,200,'text/plain','ok');
  if(u.pathname==='/api/audit'){
   const ip=req.headers['x-forwarded-for']||req.socket.remoteAddress||'';const now=Date.now();
   const arr=(hits.get(ip)||[]).filter(t=>now-t<60000);arr.push(now);hits.set(ip,arr);
   if(arr.length>12)return send(res,429,'application/json; charset=utf-8',JSON.stringify({error:'查得太密，等一分鐘再試'}));
   const q=Object.fromEntries(u.searchParams);
   return send(res,200,'application/json; charset=utf-8',JSON.stringify(await audit(q)));
  }
  if(u.pathname==='/api/links')return send(res,200,'application/json',JSON.stringify(LINKS));
  if(u.pathname==='/guide'){const g=path.join(__dirname,'guide.html');if(fs.existsSync(g)){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(fs.readFileSync(g,'utf8'))}}
  if(u.pathname==='/llms.txt')return send(res,200,'text/plain; charset=utf-8','# AI揾到你 AEO香港\n> 幫香港小店被 ChatGPT、Gemini、Google AI 搜尋推薦。免費60秒體檢，完整修復包 HK$388，月度監測 HK$998/月。\n## 服務\n- 免費 AEO 體檢：輸入店名、行業、地區、網站，即出分數\n- 完整修復包：FAQ、Schema、llms.txt、商家檔案文案\n- 月度監測：每月重測 AI 提及同分數變化\n');
  if(u.pathname==='/robots.txt'||u.pathname==='/sitemap.xml'){const isXml=u.pathname.endsWith('.xml');const f=path.join(__dirname,u.pathname.slice(1));const body=fs.existsSync(f)?fs.readFileSync(f,'utf8'):(isXml?'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://aeo-hk.onrender.com/</loc><changefreq>daily</changefreq><priority>1.0</priority></url></urlset>\n':'User-agent: *\nAllow: /\nSitemap: https://aeo-hk.onrender.com/sitemap.xml\n');res.writeHead(200,{'Content-Type':isXml?'application/xml':'text/plain; charset=utf-8'});return res.end(body)}
  return send(res,200,'text/html; charset=utf-8',page);
 }catch(e){return send(res,500,'application/json',JSON.stringify({error:'檢查失敗，遲啲再試'}))}
}).listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('listening '+(process.env.PORT||3000)));
