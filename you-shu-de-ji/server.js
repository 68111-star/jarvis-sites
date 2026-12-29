const http=require('http'),fs=require('fs'),path=require('path');
let Solar; try{Solar=require('lunar-javascript').Solar}catch(e){}
const links={68:'https://buy.stripe.com/5kQ5kF9aRe3f3624Twf3a00',128:'https://buy.stripe.com/5kQ3cx3Qx7ERcGC4Twf3a01',188:'https://buy.stripe.com/6oU3cx72J9MZ4a63Psf3a02',18888:'https://buy.stripe.com/bJe00l3Qx9MZbCy1Hkf3a04',18:'https://buy.stripe.com/6oU3cx4UBe3f6ieclYf3a05',38:'https://buy.stripe.com/cNi6oJ5YF3oB0XUgCef3a06'};
const page=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
http.createServer((req,res)=>{
 const u=new URL(req.url,'http://x');
 if(u.pathname==='/api/chart'){
   const y=+u.searchParams.get('y'),m=+u.searchParams.get('m'),d=+u.searchParams.get('d'),h=+u.searchParams.get('h')||12;
   let out={};
   if(Solar){const l=Solar.fromYmdHms(y,m,d,h,0,0).getLunar();const ec=l.getEightChar();out={bazi:[ec.getYear(),ec.getMonth(),ec.getDay(),ec.getTime()],dayMaster:ec.getDayGan(),lunar:l.toString(),zodiac:l.getYearShengXiao()};}
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify(out));
 }
 if(u.pathname==='/health'){res.writeHead(200);return res.end('ok')}
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(page);
}).listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('listening '+(process.env.PORT||3000)));
