import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {request} from 'node:http';
function fetch(url, options={}) {
 return new Promise((resolve,reject)=>{
  const req=request(url,{method:options.method||'GET',headers:options.headers},res=>{const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>{const text=Buffer.concat(chunks).toString();resolve({status:res.statusCode,ok:res.statusCode>=200&&res.statusCode<300,text:async()=>text,json:async()=>JSON.parse(text)});});});
  req.on('error',reject);req.end(options.body);
 });
}
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
test('云端域名、访问码、静态文件和提示词接口', async () => {
 const child=spawn(process.execPath,['api/server.mjs'],{cwd:new URL('../',import.meta.url),env:{...process.env,PORT:'15291',PUBLIC_ORIGIN:'https://class.example.test',DEMO_ACCESS_CODE:'test-class-code',BFL_API_KEY:''},stdio:'ignore'});
 const base='http://127.0.0.1:15291';
 const headers={host:'class.example.test',authorization:'Basic '+Buffer.from('student:test-class-code').toString('base64')};
 try {
  let started=false;
  for(let i=0;i<50;i++){try{const r=await fetch(base+'/healthz');if(r.ok){started=true;break;}}catch{}await delay(50);}
  assert.ok(started,'服务启动失败');
  assert.equal((await fetch(base+'/',{headers:{host:headers.host}})).status,401);
  assert.equal((await fetch(base+'/',{headers:{...headers,authorization:'Basic '+Buffer.from('student:wrong').toString('base64')}})).status,401);
  const page=await fetch(base+'/',{headers});assert.equal(page.status,200);assert.match(await page.text(),/导入作品/);
  assert.equal((await fetch(base+'/clear-glass.css',{headers})).status,200);
  assert.equal((await fetch(base+'/api/.env',{headers})).status,404);
  assert.equal((await fetch(base+'/',{headers:{...headers,host:'unconfigured.example'}})).status,403);
  assert.equal((await fetch(base+'/api/generate',{method:'POST',headers:{...headers,origin:'https://foreign.example','Content-Type':'application/json'},body:'{}'})).status,403);
  const body={topic:'西湖',a:{name:'莫奈',features:'碎色'},b:{name:'马格利特',features:'异常关系'},params:{balance:50,palette:50,texture:50,form:50,composition:50,lighting:50},keep:'',note:''};
  const prompt=await fetch(base+'/api/prompt',{method:'POST',headers:{...headers,origin:'https://class.example.test','Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal(prompt.status,200);assert.match((await prompt.json()).prompt,/西湖/);
 } finally {child.kill();await once(child,'exit');}
});
