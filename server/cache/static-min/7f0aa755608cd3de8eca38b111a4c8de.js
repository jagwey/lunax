







var REI_MIC_BLOCK=4096,REI_MIC_RATE=16000;


function reiDownsample(f32,from,to){
if(from===to)return f32;
var ratio=from / to,n=Math.floor(f32.length / ratio),out=new Float32Array(n);
for(var i=0;i < n;i++)out[i]=f32[Math.floor(i*ratio)];
return out;
}

function reiToPcm16(f32){
var out=new Int16Array(f32.length);
for(var i=0;i < f32.length;i++){
var s=Math.max(-1,Math.min(1,f32[i]));
out[i]=s < 0?s*0x8000:s*0x7FFF;
}
return out;
}

if(typeof registerProcessor==="function"){
class ReiMicProcessor extends AudioWorkletProcessor{
constructor(){
super();
this.buf=new Float32Array(REI_MIC_BLOCK);
this.n=0;
this.alive=true;
this.port.onmessage=(e)=>{if(e.data==="stop")this.alive=false;};
}

process(inputs){
var ch=inputs[0]&&inputs[0][0];
if(ch){
for(var i=0;i < ch.length;i++){
this.buf[this.n++]=ch[i];
if(this.n===REI_MIC_BLOCK){

var pcm=reiToPcm16(reiDownsample(this.buf,sampleRate,REI_MIC_RATE));
this.port.postMessage(pcm.buffer,[pcm.buffer]);
this.buf=new Float32Array(REI_MIC_BLOCK);
this.n=0;
}
}
}
return this.alive;
}
}
registerProcessor("rei-mic",ReiMicProcessor);
}

if(typeof module !=="undefined"&&module.exports){
module.exports={downsample:reiDownsample,toPcm16:reiToPcm16,BLOCK:REI_MIC_BLOCK,RATE:REI_MIC_RATE};
}
