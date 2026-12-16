import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const code=await readFile(new URL('../public/rehearsal.js',import.meta.url),'utf8');
const {startRehearsal,revealArtwork,rehearsalStage}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('画布版相同的四阶段时序',()=>assert.deepEqual([0,.8,2,4].map(rehearsalStage),['整理画面中','铺设色彩中','调整笔触中','细化融合中']));
test('等待动画逐帧绘制、持续细化并完整清理',()=>{
 const keys=['document','Image','matchMedia','requestAnimationFrame','cancelAnimationFrame','ResizeObserver'],saved=Object.fromEntries(keys.map(k=>[k,globalThis[k]]));
 let callback,disconnected=false,removed=false,ellipses=0;const attributes=new Map();
 const ctx=new Proxy({getImageData:()=>({data:new Uint8ClampedArray(96*72*4).fill(160)}),ellipse:()=>ellipses++},{get:(o,k)=>k in o?o[k]:()=>{}});
 Object.assign(globalThis,{document:{createElement:()=>({setAttribute(){},getContext:()=>ctx,remove(){removed=true;}})},Image:class{complete=true;naturalWidth=96;naturalHeight=72;},matchMedia:()=>({matches:false}),requestAnimationFrame:fn=>(callback=fn,1),cancelAnimationFrame:()=>{callback=null;},ResizeObserver:class{observe(){}disconnect(){disconnected=true;}}});
 try{const labels=[],host={clientWidth:640,clientHeight:480,append(){},setAttribute:(k,v)=>attributes.set(k,v),removeAttribute:k=>attributes.delete(k)};
 const stop=startRehearsal(host,{image:'data:image/png;base64,test',onStage:s=>labels.push(s)});callback(0);callback(1000);assert.ok(ellipses>0);callback(5000);const before=ellipses;callback(6000);assert.ok(ellipses>before);assert.equal(labels.at(-1),'细化融合中');assert.equal(attributes.get('aria-busy'),'true');stop();stop();assert.ok(disconnected&&removed);assert.equal(callback,null);assert.equal(attributes.has('aria-busy'),false);
 }finally{for(const key of keys)if(saved[key]===undefined)delete globalThis[key];else globalThis[key]=saved[key];}
});
test('真实图片解码后才停止动画并执行280ms淡入',async()=>{
 const oldImage=globalThis.Image,oldMatch=globalThis.matchMedia;let decoded=false,stopped=false,animation;
 globalThis.Image=class{async decode(){decoded=true;}};globalThis.matchMedia=()=>({matches:false});
 try{const element={hidden:true,animate:(frames,options)=>animation=options};await revealArtwork(element,'data:image/png;base64,test',()=>{assert.ok(decoded);stopped=true;});assert.ok(stopped);assert.equal(element.hidden,false);assert.equal(animation.duration,280);}finally{globalThis.Image=oldImage;globalThis.matchMedia=oldMatch;}
});
