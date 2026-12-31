const http=require('http'),fs=require('fs'),path=require('path');
let page=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');

// ---- 留言双通道: 浏览器直发 FormSubmit (触发激活, 服务端转发作备份) ----
const MSG_INJECT = `<script>(function(){var _f=window.fetch;window.fetch=function(u,o){try{var url=typeof u==='string'?u:(u&&u.url)||'';if(url.indexOf('/api/message')>-1&&o&&o.method==='POST'&&o.body){var b={};try{b=JSON.parse(o.body)}catch(e){}var p={_subject:'[site message] '+(b.name||''),_captcha:'false',_template:'table',name:b.name||'',contact:b.contact||'',message:b.message||'',page:location.href};if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.contact||''))p.email=b.contact;_f('https://formsubmit.co/ajax/youshudeji@proton.me',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(p)}).catch(function(){});}}catch(e){}return _f.apply(this,arguments);};})();</script>`;
page = page.includes('</body>') ? page.replace('</body>', MSG_INJECT+'</body>') : page+MSG_INJECT;

// ---- 留言系統：本地 messages.jsonl + FormSubmit 轉發電郵 ----
const MSG_SITE="點燈祈福";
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


// ---- 廟宇 SEO 頁 ----
const TEMPLES={
 'wong-tai-sin':{name:'黃大仙祠',area:'九龍黃大仙',intro:'黃大仙祠係香港最出名嘅祈福勝地之一，好多善信嚟求平安、求健康、問前程。',lamp:'平安燈、藥師健康燈',kw:'黃大仙祈福 黃大仙點燈 黃大仙平安燈'},
 'che-kung':{name:'車公廟',area:'沙田大圍',intro:'車公廟主祀車公，農曆新年轉風車、求順景係好多香港人嘅習慣。',lamp:'太歲燈、平安燈',kw:'車公廟祈福 車公廟點燈 轉運祈福'},
 'man-mo':{name:'文武廟',area:'上環荷李活道',intro:'文武廟供奉文昌帝君同關帝，讀書考試、事業發展嘅人特別鍾意嚟祈福。',lamp:'文昌燈、財神燈',kw:'文武廟祈福 文昌燈 考試祈福'},
 'ma-cho':{name:'媽祖廟',area:'香港多區',intro:'媽祖保佑出入平安、水陸順利，香港唔少沿海社區都有媽祖廟。',lamp:'平安燈',kw:'媽祖廟祈福 媽祖點燈 出入平安'},
 'tin-hau':{name:'天后廟',area:'香港多區',intro:'天后娘娘庇佑漁民同旅人，天后誕期間香火特別旺。',lamp:'平安燈、藥師健康燈',kw:'天后廟祈福 天后點燈 平安祈福'},
 'kwun-yum':{name:'觀音廟',area:'香港多區',intro:'觀音菩薩慈悲救苦，求姻緣、求子、求健康嘅善信多數會嚟觀音廟祈福。',lamp:'姻緣燈、藥師健康燈',kw:'觀音廟祈福 觀音點燈 姻緣祈福'},
 'kwan-tai':{name:'關帝廟',area:'香港多區',intro:'關帝重義氣、保平安，做生意同打工仔都鍾意拜關帝求事業順利。',lamp:'財神燈、平安燈',kw:'關帝廟祈福 關帝點燈 事業祈福'},
 'hung-shing':{name:'洪聖廟',area:'香港多區',intro:'洪聖爺保佑風調雨順、海上平安，係香港傳統漁民信仰嘅重要一環。',lamp:'平安燈',kw:'洪聖廟祈福 洪聖點燈 平安祈福'}
};
function templePage(slug,t){
 const title=t.name+'祈福點燈｜線上免費點燈';
 const desc=t.name+'祈福、點燈指南。'+t.intro+'唔得閒親身去？線上免費點燈24小時，付費燈連AI祝福箋。';
 const others=Object.entries(TEMPLES).filter(([k])=>k!==slug).map(([k,v])=>'<a href="/temple/'+k+'" style="color:#f0b35e;margin:4px">'+v.name+'祈福</a>').join(' ');
 return '<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
 +'<title>'+title+'</title><meta name="description" content="'+desc+'"><meta name="keywords" content="'+t.kw+' 線上點燈 香港祈福">'
 +'<link rel="canonical" href="https://deng.dengvio.com/temple/'+slug+'">'
 +'<meta property="og:type" content="website"><meta property="og:title" content="'+title+'"><meta property="og:description" content="'+desc+'"><meta property="og:url" content="https://deng.dengvio.com/temple/'+slug+'">'
 +'<style>body{font-family:"Noto Serif TC",serif;background:radial-gradient(ellipse at top,#3a1410,#140a08 70%);color:#f7ead2;margin:0;padding:24px;max-width:760px;margin:auto;line-height:1.8}h1{color:#f0b35e;letter-spacing:4px;text-align:center}.card{background:rgba(42,24,16,.92);border:1px solid #c9973f;border-radius:16px;padding:20px;margin:16px 0}a.btn{display:inline-block;background:#f0b35e;color:#111;padding:14px 28px;border-radius:10px;text-decoration:none;font-weight:700;font-size:18px}small{color:#c9b8a3}</style></head><body>'
 +'<div style="text-align:center;font-size:56px">🪔</div><h1>'+t.name+'祈福</h1>'
 +'<div class="card"><p>'+t.intro+'</p><p>位置：'+t.area+'。想為自己或家人祈福，適合點：<b>'+t.lamp+'</b>。</p>'
 +'<p>親身去唔到，或者想即刻送上心意？可以喺我哋線上點燈：免費燈即刻亮起24小時，寫人名、揀燈種，點完送一句祝福；付費燈 HK$28 起亮30天，連 AI 祝福箋電郵寄俾你。</p>'
 +'<p style="text-align:center"><a class="btn" href="/">免費點燈</a></p></div>'
 +'<div class="card"><h2>其他廟宇祈福</h2><p>'+others+'</p></div>'
 +'<footer><small>聲明：本頁係線上點燈服務嘅祈福指南，並非'+t.name+'廟方官方網站，同廟方冇任何隸屬關係；線上點燈係我哋網站提供嘅心意服務，唔代表廟內供燈。點燈祈福係一份心意，唔保證任何結果。</small></footer>'
 +'</body></html>';
}

http.createServer((req,res)=>{const u=new URL(req.url,'http://x');
 if(u.pathname==='/api/message'||u.pathname==='/api/messages')return handleMessage(req,res,u);
 if(u.pathname==='/guide'){const g=path.join(__dirname,'guide.html');if(fs.existsSync(g)){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(fs.readFileSync(g,'utf8'))}}
  if(u.pathname==='/llms.txt'){res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8'});return res.end('# 點燈祈福\n> 線上點燈：免費點燈24小時；付費燈 HK$28/30天、HK$68/90天、HK$188/1年、全家五燈 HK$388，附AI祝福箋。非廟方、無隸屬關係，不保證保佑或改運。\n- 首頁：https://deng.dengvio.com/\n')};
 if(u.pathname==='/robots.txt'||u.pathname==='/sitemap.xml'){const f=path.join(__dirname,u.pathname.slice(1));if(fs.existsSync(f)){res.writeHead(200,{'Content-Type':u.pathname.endsWith('.xml')?'application/xml':'text/plain'});return res.end(fs.readFileSync(f,'utf8'))}}
 if(u.pathname.startsWith('/temple/')){const slug=u.pathname.slice(8).replace(/\/$/,'');const t=TEMPLES[slug];if(t){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(templePage(slug,t))}res.writeHead(404,{'Content-Type':'text/html; charset=utf-8'});return res.end('<h1>404</h1><p><a href="/">返首頁免費點燈</a></p>')}
 if(u.pathname==='/health'){res.writeHead(200);return res.end('ok')}
res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(page);
}).listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('listening '+(process.env.PORT||3000)));
