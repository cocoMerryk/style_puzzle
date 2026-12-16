import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
export function loadConfig(env=process.env,file=process.env.ARTISTPAD_CONFIG_FILE||new URL('.env',import.meta.url)){
 let local={};try{for(const line of readFileSync(file,'utf8').split(/\r?\n/)){const m=line.match(/^\s*([A-Z_][A-Z_0-9]*)\s*=\s*(.*?)\s*$/);if(m)local[m[1]]=m[2].replace(/^(['"])(.*)\1$/,'$2');}}catch(e){if(e.code!=='ENOENT')throw e;}
 const get=(key,fallback)=>env[key]??local[key]??fallback;
 const base=get('IMAGE_API_BASE_URL','https://yunzhicode.com').replace(/\/+$/,'');
 const url=new URL(base);if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('IMAGE_API_BASE_URL 必须是无凭据的 HTTPS 地址');
 const number=(key,fallback,min,max)=>{const n=Number(get(key,fallback));if(!Number.isFinite(n)||n<min||n>max)throw Error(key+' 配置不合法');return n;};
 const path=key=>{const p=get(key,key==='IMAGE_EDIT_PATH'?'/v1/images/edits':'/v1/images/generations');if(!p.startsWith('/')||p.startsWith('//')||p.includes('?')||p.includes('#'))throw Error(key+' 必须是接口路径');return p;};
 const editSize=get('IMAGE_EDIT_SIZE','auto');if(!/^(auto|[1-9]\d{1,4}x[1-9]\d{1,4})$/.test(editSize))throw Error('IMAGE_EDIT_SIZE 必须为 auto 或 宽x高');
 const mode=get('API_MODE','demo');if(!['demo','live'].includes(mode))throw Error('API_MODE 只能为 demo 或 live');
 const chatBase=get('CHAT_API_BASE_URL',base).replace(/\/+$/,'');const chatUrl=new URL(chatBase);if(chatUrl.protocol!=='https:'||chatUrl.username||chatUrl.password||chatUrl.search||chatUrl.hash)throw Error('CHAT_API_BASE_URL 必须是 HTTPS 地址');
 const chatPath=get('CHAT_COMPLETIONS_PATH','/v1/chat/completions');if(!chatPath.startsWith('/')||chatPath.startsWith('//')||chatPath.includes('?')||chatPath.includes('#'))throw Error('CHAT_COMPLETIONS_PATH 无效');
 const provider=get('IMAGE_PROVIDER','flux'),fluxKey=get('BFL_API_KEY','').trim();
 const previewFormat=get('FLUX_PREVIEW_FORMAT','jpeg');if(!['png','jpeg'].includes(previewFormat))throw Error('FLUX_PREVIEW_FORMAT 只能为 png 或 jpeg');
 const preview=provider==='flux'?{provider,key:fluxKey,model:'FLUX 3.1 Image',previewFormat,jpegQuality:number('FLUX_PREVIEW_JPEG_QUALITY',95,90,100),simulated:!fluxKey}:null;
 return {visionModel:get('VISION_MODEL','gemini-3.8-flash'),visionKey:get('VISION_API_KEY','').trim(),editSize,spatialMask:get('IMAGE_SPATIAL_MASK','true')==='true',chatBase,chatPath,chatKey:get('CHAT_API_KEY','').trim()||get('IMAGE_API_KEY','').trim(),chatModel:get('CHAT_MODEL','gpt-6.1-sol'),chatEnabled:get('CHAT_ENABLED','false')==='true',chatTimeout:number('CHAT_TIMEOUT_MS',90000,1000,300000),mode,base,key:get('IMAGE_API_KEY','').trim(),model:get('IMAGE_MODEL','gpt-image-2'),editPath:path('IMAGE_EDIT_PATH'),generationPath:path('IMAGE_GENERATION_PATH'),format:get('IMAGE_RESPONSE_FORMAT','b64_json'),size:get('IMAGE_SIZE','1024x1024'),quality:get('IMAGE_QUALITY','auto'),timeout:number('API_TIMEOUT_MS',180000,1000,600000),port:number('PORT',5187,1024,65535),sendMask:get('IMAGE_SEND_MASK','false')==='true',preview};
}
