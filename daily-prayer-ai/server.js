const http=require('http'),fs=require('fs'),path=require('path');
const page=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
http.createServer((req,res)=>{const u=new URL(req.url,'http://x');
if(u.pathname==='/health'){res.writeHead(200);return res.end('ok')}
res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(page);
}).listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('listening '+(process.env.PORT||3000)));
