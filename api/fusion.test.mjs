import test from 'node:test';import assert from 'node:assert/strict';import {compile} from './fusion.mjs';import {buildPrompt,runProvider} from './provider.mjs';
const sample=()=>({topic:'雨后水乡与漂浮巨石',a:{name:'莫奈',features:'破碎色彩'},b:{name:'马格利特',features:'不可能关系'},params:{balance:50,palette:20,texture:30,form:80,composition:70,lighting:40},keep:'保持水巷和巨石',note:''});
test('通用五维融合与主题编译',()=>{const r=compile(sample());assert.equal(r.input.kind,'generate');assert.match(r.prompt,/雨后水乡/);assert.match(r.prompt,/色彩：以A为主/);assert.match(r.prompt,/造型：以B为主/);assert.match(r.prompt,/不是图像风格的精确百分比/);assert.doesNotMatch(r.prompt,/所上传的原图/);});
test('任意艺术家或流派无需新增控件',()=>{const d=sample();d.a.name='立体主义';d.b.name='中国水墨';const r=compile(d);assert.match(r.prompt,/立体主义/);assert.match(r.prompt,/中国水墨/);});
test('拒绝越界、缺失及非数值融合参数',()=>{for(const v of [-1,101,'50',null]){const d=sample();d.params.palette=v;assert.throws(()=>compile(d));}assert.throws(()=>compile({...sample(),params:undefined}));assert.throws(()=>compile({...sample(),topic:''}));});
test('有原图时选择整图编辑且保留主题',()=>{const d=sample();d.image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDioAAAAASUVORK5CYII=';const r=compile(d);assert.equal(r.input.kind,'plugin');assert.match(buildPrompt(r.input),/雨后水乡/);assert.match(buildPrompt(r.input),/所上传的原图/);});
test('缺少真实凭据不可生成模拟结果',async()=>{await assert.rejects(runProvider(compile(sample()).input,{provider:'flux',key:'',simulated:false},new AbortController().signal));});
test('FLUX 请求使用官方端点并传递完整融合提示词',async()=>{
 const {requestFlux,fluxEndpoint}=await import('./flux.mjs');const original=globalThis.fetch;let calls=[];
 globalThis.fetch=async(url,options)=>{calls.push({url:String(url),options});return new Response(JSON.stringify(calls.length===1?{id:'test-task',polling_url:'https://api.bfl.ai/v1/get_result?id=test-task'}:{status:'Ready',result:{sample:'https://example.com/generated.png'}}),{status:200});};
 try{const prompt=compile(sample()).prompt;assert.equal(await requestFlux({key:'test-only'},{prompt,mode:'fast'},new AbortController().signal,null,0),'https://example.com/generated.png');assert.equal(calls[0].url,fluxEndpoint);assert.match(JSON.parse(calls[0].options.body).prompt,/色彩：以A为主/);assert.equal(calls[0].options.headers['x-key'],'test-only');}finally{globalThis.fetch=original;}
});
