import http from 'node:http';
import {timingSafeEqual,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {loadConfig} from './config.mjs';
import {runProvider,buildPrompt} from './provider.mjs';
import {compile} from './fusion.mjs';
const port=Number(process.env.PORT||5199);
const publicOrigin=process.env.PUBLIC_ORIGIN?.replace(/\/+$/,'');
const cloud=!!publicOrigin;
if(cloud && new URL(publicOrigin).protocol!=='https:')throw Error('PUBLIC_ORIGIN 必须为 HTTPS 网站地址');
if(cloud && !process.env.DEMO_ACCESS_CODE?.trim())throw Error('上线前请配置 DEMO_ACCESS_CODE 课堂访问码');
const origins=cloud?[publicOrigin]:['http://127.0.0.1:'+port,'http://localhost:'+port];
const hosts=origins.map(origin=>new URL(origin).host);
const secret=process.env.DEMO_ACCESS_CODE?.trim();
const digest=value=>createHash('sha256').update(value).digest();
function authenticated(req){
 if(!secret)return true;
 const header=req.headers.authorization||'';
 if(!header.startsWith('Basic '))return false;
 const pair=Buffer.from(header.slice(6),'base64').toString('utf8');
 const password=pair.slice(pair.indexOf(':')+1);
 return pair.includes(':') && timingSafeEqual(digest(password),digest(secret));
}
let busy=false;
const files={'/clear-glass.css':['clear-glass.css','text/css; charset=utf-8'],'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/storage.js':['storage.js','text/javascript; charset=utf-8'],'/puzzle-model.js':['puzzle-model.js','text/javascript; charset=utf-8'],'/rehearsal.js':['rehearsal.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8'],'/liquid-glass.css':['liquid-glass.css','text/css; charset=utf-8']};
const send=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
const server=http.createServer(async(req,res)=>{
 try{
  const config=loadConfig();
  if(req.method==='GET'&&req.url==='/healthz')return send(res,200,{ok:true});
  if(!hosts.includes(req.headers.host))return send(res,403,{error:'网站域名未配置，请检查 PUBLIC_ORIGIN'});
  if(!authenticated(req)){
   res.setHeader('WWW-Authenticate','Basic realm="Style Puzzle Classroom", charset="UTF-8"');
   return send(res,401,{error:'请输入课堂访问码'});
  }
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  if(req.method==='GET'&&req.url==='/api/status')return send(res,200,{ready:!!config.preview?.key,model:'FLUX 3.1 Image',busy});
  if(req.method==='GET'&&files[req.url]){res.setHeader('Cache-Control','no-store');const [file,type]=files[req.url];res.writeHead(200,{'Content-Type':type});return res.end(await readFile(new URL('../public/'+file,import.meta.url)));}
  if(req.method!=='POST'||!['/api/prompt','/api/generate'].includes(req.url))return send(res,404,{error:'页面不存在'});
  if(req.headers.origin&&!origins.includes(req.headers.origin))return send(res,403,{error:'来源无效'});
  if(!req.headers['content-type']?.startsWith('application/json'))return send(res,415,{error:'需要 JSON 请求'});
  let body='',size=0;for await(const chunk of req){size+=chunk.length;if(size>26*1024*1024)return send(res,413,{error:'上传图片过大'});body+=chunk;}
  let data;try{data=JSON.parse(body);}catch{return send(res,400,{error:'请求格式无效'});}
  const {prompt,input}=compile(data);const actual=input.kind==='plugin'?buildPrompt(input):prompt;
  if(req.url==='/api/prompt')return send(res,200,{prompt:actual});
  if(busy)return send(res,429,{error:'已有生成任务，请稍候'});
  if(!config.preview?.key)return send(res,503,{error:'未配置 FLUX 密钥，请按说明配置服务端 BFL_API_KEY'});
  busy=true;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),config.timeout);
  res.on('close',()=>{if(!res.writableEnded)controller.abort();});
  try{const started=Date.now();const result=await runProvider(input,{...config,...config.preview,simulated:false},controller.signal);send(res,200,{...result,prompt:actual,seconds:Math.round((Date.now()-started)/1000),createdAt:new Date().toISOString()});}
  finally{busy=false;clearTimeout(timer);}
 }catch(e){if(!res.headersSent)send(res,e.status||502,{error:e.name==='AbortError'?'生成等待超时或连接已中断，请检查后手动重试':e.status?e.message:'生成服务暂时不可用，请稍后重试'});}
});
server.listen(port,cloud?'0.0.0.0':'127.0.0.1',()=>console.log('风格拼图服务已启动，端口 '+port));
