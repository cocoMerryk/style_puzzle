// Same broad-to-fine brush rehearsal as ArtistPad's startPluginRehearsal.
// Local feedback only. Never saved or returned as a generated image.
const hash=n=>{const v=Math.sin(n*127.1+311.7)*43758.5453;return v-Math.floor(v);};
export function rehearsalStage(elapsed){return ['整理画面中','铺设色彩中','调整笔触中','细化融合中'][elapsed<.7?0:elapsed<1.8?1:elapsed<3.2?2:3];}
export function startRehearsal(host,{image,onStage=()=>{}}={}){
 const canvas=document.createElement('canvas');canvas.className='rehearsal';canvas.setAttribute('aria-hidden','true');host.append(canvas);host.setAttribute('aria-busy','true');
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const source=new Image();let disposed=false,raf=0,paint=null,strokes=[],painted=0,started=null,last=-Infinity,round=-1,stage='',x=0,y=0,dw=0,dh=0;
 if(image)source.src=image;
 function prepare(cw,ch){
  canvas.width=cw;canvas.height=ch;paint=document.createElement('canvas');paint.width=cw;paint.height=ch;const pc=paint.getContext('2d');
  const hasImage=source.complete&&source.naturalWidth>0;
  const ratio=hasImage?source.naturalWidth/source.naturalHeight:4/3;
  dw=Math.min(cw,ch*ratio);dh=dw/ratio;x=(cw-dw)/2;y=(ch-dh)/2;
  const sample=document.createElement('canvas');sample.width=96;sample.height=Math.max(1,Math.round(96/ratio));const sc=sample.getContext('2d',{willReadFrequently:true});
  if(hasImage)sc.drawImage(source,0,0,sample.width,sample.height);
  else { strokes=[];painted=0;round=-1;return; }
  const pixels=sc.getImageData(0,0,sample.width,sample.height).data;
  const block=document.createElement('canvas');block.width=22;block.height=Math.max(1,Math.round(22/ratio));block.getContext('2d').drawImage(sample,0,0,block.width,block.height);
  pc.globalAlpha=.5;pc.imageSmoothingEnabled=false;pc.drawImage(block,x,y,dw,dh);pc.imageSmoothingEnabled=true;
  strokes=[];
  for(let level=0;level<3;level++){
   const cell=[30,17,5][level],layer=[];
   for(let row=0;row<Math.ceil(dh/cell);row++)for(let col=0;col<Math.ceil(dw/cell);col++){
    const seed=row*571+col*37+level*1901,px=Math.min(dw-1,(col+.2+hash(seed)*.6)*cell),py=Math.min(dh-1,(row+.2+hash(seed+1)*.6)*cell);
    const sx=Math.min(sample.width-1,Math.floor(px/dw*sample.width)),sy=Math.min(sample.height-1,Math.floor(py/dh*sample.height)),i=(sy*sample.width+sx)*4;
    layer.push({px,py,cell,seed,color:`rgb(${pixels[i]} ${pixels[i+1]} ${pixels[i+2]})`,order:hash(Math.floor(col/4)+Math.floor(row/4)*131)+hash(seed+3)*.25});
   }
   layer.sort((a,b)=>a.order-b.order);strokes.push(...layer);
  }
  painted=0;round=-1;
 }
 function stroke(ctx,s,glaze){
  ctx.save();ctx.translate(x+s.px,y+s.py);ctx.rotate((hash(s.seed+4)-.5)*.7-.3);ctx.fillStyle=s.color;ctx.globalAlpha=glaze?.55:1;
  ctx.beginPath();ctx.ellipse(0,0,s.cell*1.65/2,s.cell*.9/2,0,0,Math.PI*2);ctx.fill();ctx.restore();
 }
 function draw(now){
  if(disposed)return;
  if(!reduced)raf=requestAnimationFrame(draw);
  if(now-last<50)return;last=now;
  const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;
  const scale=Math.min(1,640/w),cw=Math.round(w*scale),ch=Math.round(h*scale);
  if(!paint||canvas.width!==cw||canvas.height!==ch){prepare(cw,ch);started=now;}
  const elapsed=(now-started)/1000,label=rehearsalStage(elapsed);if(label!==stage){stage=label;onStage(label);}
  const pc=paint.getContext('2d'),count=reduced?strokes.length:Math.min(strokes.length,Math.floor(elapsed/4.5*strokes.length));
  pc.save();pc.beginPath();pc.rect(x,y,dw,dh);pc.clip();
  for(;painted<count;painted++)stroke(pc,strokes[painted],false);
  if(strokes.length&&count===strokes.length&&!reduced){const step=Math.floor((elapsed-4.5)*20);if(step>round){round=step;for(let i=0;i<28;i++)stroke(pc,strokes[Math.floor(hash(step*29+i)*strokes.length)],true);}}
  pc.restore();const ctx=canvas.getContext('2d');ctx.clearRect(0,0,cw,ch);ctx.drawImage(paint,0,0);
 }
 const observer=new ResizeObserver(()=>{paint=null;if(reduced)draw(performance.now());});observer.observe(host);
 source.onload=()=>{if(!disposed){paint=null;if(reduced)draw(performance.now());}};
 raf=requestAnimationFrame(draw);
 return ()=>{if(disposed)return;disposed=true;cancelAnimationFrame(raf);observer.disconnect();source.onload=null;canvas.remove();host.removeAttribute('aria-busy');};
}
export async function revealArtwork(element,url,stop){
 // Keep the rehearsal visible until the real image has decoded.
 const ready=new Image();ready.src=url;await ready.decode();element.src=url;element.hidden=false;stop();
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches)element.animate([{opacity:.6},{opacity:1}],{duration:280});
}
