import {setTimeout as delay} from 'node:timers/promises';
import {ApiError} from './provider.mjs';
const measured=(_trace,_name,fn)=>fn();

export const fluxEndpoint = 'https://api.bfl.ai/v1/flux-3.1-image';

export async function requestFlux(config, payload, signal, trace, pollMs = 400) {
 const headers = {'x-key':config.key, accept:'application/json'};
 async function read(url, options) {
  const response = await fetch(url,{...options,signal,redirect:'error'}).catch(error=>{
   if(signal.aborted) throw error;
   throw new ApiError(502,'无法连接 FLUX 服务');
  });
  if(!response.ok){
   await response.body?.cancel();
   throw new ApiError(response.status===401||response.status===403?401:response.status===429?429:502,
    response.status===401||response.status===403?'请检查 BFL_API_KEY 和账户权限':`FLUX 请求失败（HTTP ${response.status}）`);
  }
  return response.json().catch(()=>{throw new ApiError(502,'FLUX 响应格式无效');});
 }
 const task = await measured(trace,'http_wait',()=>read(fluxEndpoint,{
  method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(payload)
 }));
 let url;
 try {url=new URL(task.polling_url);} catch {throw new ApiError(502,'FLUX 未返回任务查询地址');}
 if(url.protocol!=='https:'||url.port||url.username||url.password||
    !/^api(?:\.[a-z0-9-]+)?\.bfl\.ai$/.test(url.hostname)||url.pathname!=='/v1/get_result'||
    !task.id||url.searchParams.get('id')!==task.id) throw new ApiError(502,'FLUX 任务查询地址无效');
 return measured(trace,'flux_poll',async()=>{
  for(;;){
   await delay(pollMs,undefined,{signal});
   const result=await read(url,{headers});
   if(result.status==='Ready'&&typeof result.result?.sample==='string')return result.result.sample;
   if(!['Pending','Reasoning','Generating'].includes(result.status))
    throw new ApiError(502,result.status?.includes('Moderated')?'FLUX 无法处理这次修改':'FLUX 未生成有效结果');
  }
 });
}
