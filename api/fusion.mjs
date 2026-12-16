import {DIMENSIONS,validatePuzzle,connectedIds,pieceWeight} from '../public/puzzle-model.js';
import {buildPrompt,ApiError,decodeImage} from './provider.mjs';
export const keys=['palette','texture','form','composition','lighting'];
export function compile(data){
 if(data?.puzzle)return compilePuzzle(data);
 if(!data||typeof data.topic!=='string'||!data.topic.trim()||data.topic.length>800)throw new ApiError(400,'请填写创作主题（800字以内）');
 const operation={key:'style',preset:'双风格融合',params:data.params,blend:{a:data.a,b:data.b,keep:data.keep},note:data.note||''};
 const style=buildPrompt({kind:'plugin',operation}).split('\n').slice(1).join('\n');
 const prompt=['创作一幅完整的油画。创作主题：'+data.topic.trim(),style].join('\n');
 if(prompt.length>4000)throw new ApiError(400,'总提示词过长，请缩短描述');
 if(data.image)decodeImage(data.image);
 return {prompt,input:data.image?{kind:'plugin',image:data.image,preview:true,operation:{...operation,note:'主题要求：'+data.topic+'。'+(data.note||'')}}:{kind:'generate',preview:true,prompt}};
}

export function compilePuzzle(data) {
 if(typeof data.topic!=='string'||!data.topic.trim()||data.topic.length>800)throw new ApiError(400,'请填写创作主题（800字以内）');
 try{validatePuzzle(data.puzzle);}catch(error){throw new ApiError(400,error.message);}
 for(const key of ['keep','note'])if(typeof(data[key]??'')!=='string'||(data[key]||'').length>(key==='keep'?500:350))throw new ApiError(400,'补充要求过长');
 const used=new Set(connectedIds(data.puzzle));
 const materials=data.puzzle.materials.filter(item=>used.has(item.id));
 const references=[];let total=0;
 if(data.image){total+=decodeImage(data.image).bytes.length;}
 const lines=[data.image?'以第一张参考图为内容基础，保持其取景和画幅；按照下列拼图决定各视觉维度的绘画语言。':'创作一幅完整油画，按照下列拼图分配不同的绘画语言。', '创作主题：'+data.topic.trim()];
 for(const [index,material] of materials.entries()){
  let ref='';
  if(material.image){total+=decodeImage(material.image).bytes.length;const imageIndex=references.length+(data.image?1:0);references.push(material.image);ref=`；参考作品：<ref_image_${imageIndex}>，仅提取其绘画语言，不复制其主体、文字或画面布局，除非用户在相应维度中指定`;} 
  lines.push(`素材${index+1}：${material.name}；视觉特征：${material.features||'依据该绘画风格的视觉语言'}${ref}`);
 }
 if(total>18*1024*1024)throw new ApiError(400,'参考图片总量不能超过18MB');
 for(const [key,label] of DIMENSIONS){
  const slot=data.puzzle.slots[key];
  if(slot.ids.length && slot.placement?.active) lines.push(`${label}全局权重：${pieceWeight(slot)}（标准大小为100）。按拼图面积表达强调强度；位置仅用于界面摆放，不限定图像局部。`);
  const names=slot.ids.map(id=>materials.find(item=>item.id===id)?.name);
  if(!names.length || slot.placement && !slot.placement.active){lines.push(`${label}：未接入风格素材，依据主题与其他维度保持整体协调。`);continue;}
  if(names.length===1)lines.push(`${label}：采用「${names[0]}」的该维度特征，不将这一素材的其他特征扩散到未指定的维度。`);
  else lines.push(`${label}：融合「${names[0]}」与「${names[1]}」，语义控制倾向分别为${100-slot.mix}与${slot.mix}；${slot.mix===50?'均衡结合':slot.mix<50?'以前者为主':'以后者为主'}。此规则只作用于${label}。`);
 }
 lines.push('控制值表达创作意图与提示词倾向，不是成图风格的实测占比。将各维度整合为同一幅连贯的油画，不绘制拼图块、卡片、边框、界面、文字标签或分屏。');
 if(data.keep)lines.push('优先保持：'+data.keep);
 if(data.note)lines.push('补充要求：'+data.note);
 const prompt=lines.join('\n');
 if(prompt.length>4000)throw new ApiError(400,'拼图描述超过4000字，请缩短素材描述');
 return {prompt,input:{kind:'generate',preview:true,prompt,...(data.image?{image:data.image}:{}),references}};
}
