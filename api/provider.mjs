import {requestFlux} from './flux.mjs';
import {lookup} from 'node:dns/promises';
import {BlockList,isIP} from 'node:net';
import {get} from 'node:https';
export class ApiError extends Error{constructor(status,message){super(message);this.status=status;}}
export function decodeImage(value){
 const match=typeof value==='string'&&value.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/);
 if(!match)throw new ApiError(400,'图片必须为 PNG、JPEG 或 WebP 的 base64 数据');
 const bytes=Buffer.from(match[2],'base64');if(bytes.length<12||bytes.length>18*1024*1024)throw new ApiError(400,'图片数据无效或超过 18 MB');
 return {bytes,type:match[1],ext:match[1].split('/')[1]};
}
function mime(bytes){if(bytes[0]===137&&bytes[1]===80)return 'image/png';if(bytes[0]===255&&bytes[1]===216)return 'image/jpeg';if(bytes.toString('ascii',0,4)==='RIFF')return 'image/webp';throw new ApiError(502,'服务商返回的数据不是支持的图片格式');}
const blockedIPv4 = new BlockList();
for (const [address,prefix] of [
 ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
 ['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],
 ['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],
 ['224.0.0.0',3],
]) blockedIPv4.addSubnet(address,prefix);

const globalIPv6 = new BlockList();
globalIPv6.addSubnet('2000::',3,'ipv6');
const blockedIPv6 = new BlockList();
for (const [address,prefix] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]]) {
 blockedIPv6.addSubnet(address,prefix,'ipv6');
}
export function isPublicImageAddress(address) {
 const family=isIP(address);
 if(family===4)return !blockedIPv4.check(address);
 return family===6&&globalIPv6.check(address,'ipv6')&&!blockedIPv6.check(address,'ipv6');
}

async function remoteImage(url,signal,trace) {
 let target;
 try {target=new URL(url);} catch {throw new ApiError(502,'服务商图片地址无效');}
 const hostname=target.hostname.replace(/^\[|\]$/g,'');
 if(target.protocol!=='https:'||target.username||target.password||target.port) {
  throw new ApiError(502,'图片下载需要使用标准 HTTPS 地址');
 }
 const addressFamily=isIP(hostname);
 let addresses;
 try {
  addresses=addressFamily?[{address:hostname,family:addressFamily}]:await lookup(hostname,{all:true});
 } catch {
  throw new ApiError(502,'服务商图片域名解析失败');
 }
 signal.throwIfAborted();
 const publicAddresses=addresses.filter(({address})=>isPublicImageAddress(address));
 if(!publicAddresses.length) {
  if(trace){
   trace.record.downloadIssue=addresses.length?'non_public_address':'no_address';
   trace.changed();
  }
  throw new ApiError(502,'服务商图片域名未解析到可用公网地址');
 }
 const limit=24*1024*1024;
 try {
  const response=await new Promise((resolve,reject)=>{
   // Reuse the checked addresses while keeping TLS verification on the original hostname.
   const request=get(target,{signal,agent:false,autoSelectFamily:true,
    lookup:(_name,options,callback)=>{
     if(options.all)callback(null,publicAddresses);
     else callback(null,publicAddresses[0].address,publicAddresses[0].family);
    },
   },resolve);
   request.on('error',reject);
  });
  if(response.statusCode!==200){
   response.destroy();
   throw new ApiError(502,'生成成功，但结果图片下载失败（HTTP '+response.statusCode+'）');
  }
  if(Number(response.headers['content-length'])>limit){
   response.destroy();
   throw new ApiError(502,'结果图片超过 24 MB');
  }
  const chunks=[];
  let size=0;
  for await(const chunk of response){
   size+=chunk.length;
   if(size>limit)throw new ApiError(502,'结果图片超过 24 MB');
   chunks.push(chunk);
  }
  return Buffer.concat(chunks);
 }catch(error){
  if(signal.aborted||error instanceof ApiError)throw error;
  throw new ApiError(502,'生成成功，但无法连接结果图片服务器');
 }
}
const fusionRule='把编辑后的区域作为同一幅画的一部分。按用户意图完整完成目标，用户指定删除、替换或变形的内容必须完成改变；仅对其余需要保留的结构维持连续轮廓、透视与遮挡。在边界接续周围原画的色温、明暗、光影方向、纹理尺度、笔触方向和肌理，消除接缝、残影及蒙版边框。';

const paintingStyleRule='以本次输入的最新底图作为画风与色彩基准。局部修改时保持整幅画原有的冷暖关系、色相、饱和度、明度分布、对比度、曝光与光源方向。禁止对整图重新调色、统一增艳、提亮、压暗、锐化、磨皮或重绘。保留原有笔触的尺寸、疏密、方向、边缘软硬、颜料厚薄与画布肌理。新增或补全内容按紧邻的同一材质延续色彩和光影，边缘自然接续。若用户明确要求改变局部颜色或材质，仅在指定对象或区域内执行；其他区域及全画风格保持。';

export function buildPrompt(input){
 if(input.kind==='generate'){
  if(typeof input.prompt!=='string'||!input.prompt.trim()||input.prompt.length>4000)throw new ApiError(400,'提示词须为1–4000字');
  return input.prompt.trim();
 }
 const p=input.operation;
 if(input.kind!=='plugin'||p?.key!=='style'||!p.blend||!p.params||typeof p.note!=='string')throw new ApiError(400,'风格参数无效');
 const lines=['请编辑所上传的原图。只输出修改后的完整图像，保持原始画幅比例和取景。'];
   const b=p.blend;
   for(const item of [b.a,b.b])if(!item||typeof item.name!=='string'||!item.name.trim()||item.name.length>100||typeof item.features!=='string'||item.features.length>500)throw new ApiError(400,'请填写两种风格名称，视觉特征须在500字以内');
   if(typeof b.keep!=='string'||b.keep.length>500||p.note.length>1200)throw new ApiError(400,'内容保持或补充要求过长');
   const dimensions=[['palette','色彩'],['texture','笔触与肌理'],['form','造型'],['composition','构图'],['lighting','光影']];
   for(const key of ['balance',...dimensions.map(([k])=>k)])if(!Number.isFinite(p.params[key])||p.params[key]<0||p.params[key]>100)throw new ApiError(400,'融合倾向须为0–100');
   const describe=v=>v===50?'A与B均衡结合':v<50?`以A为主、B为辅（控制值${v}）`:`以B为主、A为辅（控制值${v}）`;
   lines.push('对整张油画进行双风格融合。允许改变视觉语言，依据下述维度分配风格；内容保持约束优先。控制值是语义倾向，不是图像风格的精确百分比。');
   lines.push(`风格A：${b.a.name}；视觉特征：${b.a.features||'依据该风格的绘画语言处理'}。`,`风格B：${b.b.name}；视觉特征：${b.b.features||'依据该风格的绘画语言处理'}。`);
   lines.push('整体倾向：'+describe(p.params.balance)+'。');
   for(const [key,label] of dimensions)lines.push(`${label}：${describe(p.params[key])}，仅调节该视觉维度。`);
   lines.push('内容保持：'+(b.keep||'保留原图主体、数量及场景关系')+'。','将两种视觉语言融合成同一幅完整作品，避免左右拼贴、分屏和文字标签。');
   if(p.note)lines.push('补充要求：'+p.note);

 const prompt=lines.join('\n');if(prompt.length>4000)throw new ApiError(400,'提示词超过4000字');return prompt;
}
export async function runProvider(input,config,signal){
 if(!config.key||config.simulated)throw new ApiError(503,'未配置 FLUX 密钥');
 const prompt=buildPrompt(input),payload={prompt,mode:'fast',output_format:config.previewFormat||'jpeg',grounding:'off',aspect_ratio:input.image?'match_first_image':'auto',resolution:input.image?'match_first_image':'1MP'};
 const images=[...(input.image?[input.image]:[]),...(input.references||[])];
 if(images.length){for(const image of images)decodeImage(image);payload.images=images;}
 const url=await requestFlux(config,payload,signal);
 const bytes=await remoteImage(url,signal);
 return {image:'data:'+mime(bytes)+';base64,'+bytes.toString('base64'),model:'FLUX 3.1 Image',simulated:false};
}
