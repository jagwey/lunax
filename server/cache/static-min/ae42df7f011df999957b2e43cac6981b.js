



























(function(){
"use strict";

var IN_RATE=16000,OUT_RATE=24000;
var WORKLET_URL="/static/voice-live-worklet.js?v=1";
var ws=null,inCtx=null,outCtx=null,proc=null,src=null,stream=null;
var workletReady=null;
var workletLoad=null;
var rtcAudioEl=null;

var SILENT_WAV="data:audio/wav;base64,UklGRsQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0Ya" +
new Array(219).join("A");
var nextAt=0,playing=[],on=false,opts={};
var wasSpeaking=false,speakTimer=null;
var generation=0,starting=null,cancelOpen=null;
var utterStartAt=0,lastCtx="";
var utterAudio=[],nextUtterance=true;

var pc=null,rtc=false,remoteAudio=null,remoteSrc=null,rtcTimer=null;
var rtcSpeaking=false,rtcLoudAt=0,answerWaiter=null,muted=false;


var rtcSender=null,pcmSocket=null;
var RTC_LOUD=0.01,RTC_HANGOVER_MS=400;

function emit(name){
var fn=opts[name];
if(typeof fn==="function"){try{fn.apply(null,Array.prototype.slice.call(arguments,1));}catch(e){}}
}

function floatToPcm16(f32){
var out=new Int16Array(f32.length);
for(var i=0;i < f32.length;i++){
var s=Math.max(-1,Math.min(1,f32[i]));
out[i]=s < 0?s*0x8000:s*0x7FFF;
}
return out;
}


function downsample(f32,from,to){
if(from===to)return f32;
var ratio=from / to,n=Math.floor(f32.length / ratio),out=new Float32Array(n);
for(var i=0;i < n;i++)out[i]=f32[Math.floor(i*ratio)];
return out;
}

function playChunk(buf){
if(!outCtx)return;
var i16=new Int16Array(buf);
if(!i16.length)return;
var f32=new Float32Array(i16.length);
for(var i=0;i < i16.length;i++)f32[i]=i16[i] / 0x8000;
var ab=outCtx.createBuffer(1,f32.length,OUT_RATE);
ab.getChannelData(0).set(f32);
var node=outCtx.createBufferSource();
node.buffer=ab;
node.connect(outCtx.destination);
var t=Math.max(outCtx.currentTime + 0.02,nextAt);
if(nextUtterance){utterStartAt=t;utterAudio=[];nextUtterance=false;}
utterAudio.push({at:t,duration:ab.duration});
node.start(t);
nextAt=t + ab.duration;
schedMs +=ab.duration*1000;
playing.push(node);
node.onended=function(){var k=playing.indexOf(node);if(k >=0)playing.splice(k,1);tickSpeaking();};
tickSpeaking();
}




var schedMs=0;
function progress(){

if(rtc)return{played:1,total:1};
var remaining=(outCtx&&playing.length)?Math.max(0,(nextAt - outCtx.currentTime)*1000):0;
return{played:Math.max(0,Math.round(schedMs - remaining)),total:Math.round(schedMs)};
}
function resetProgress(){schedMs=0;}


function playedMs(){
if(!outCtx||!utterStartAt)return 0;

var seconds=utterAudio.reduce(function(sum,chunk){
return sum + Math.max(0,Math.min(chunk.duration,outCtx.currentTime - chunk.at));
},0);
return Math.round(seconds*1000);
}

function flushPlayback(){
playing.forEach(function(n){try{n.stop();}catch(e){}});
playing=[];
nextAt=0;
utterStartAt=0;
schedMs=0;
utterAudio=[];nextUtterance=true;
tickSpeaking();
}

function sendJson(obj){
if(ws&&ws.readyState===WebSocket.OPEN){try{ws.send(JSON.stringify(obj));}catch(e){}}
}


function setRtcSpeaking(now){
if(now===rtcSpeaking)return;
rtcSpeaking=now;
emit(now?"onSpeakStart":"onSpeakEnd");
}

function attachRemote(remote,id){
if(id !==generation)return;
try{
remoteAudio=audioEl();
remoteAudio.srcObject=remote;
var p=remoteAudio.play();

if(p&&p.catch)p.catch(function(){try{if(remoteSrc&&outCtx)remoteSrc.connect(outCtx.destination);}catch(e){}});
}catch(e){}
try{
remoteSrc=outCtx.createMediaStreamSource(remote);
var an=outCtx.createAnalyser();
an.fftSize=512;
remoteSrc.connect(an);
var buf=new Float32Array(an.fftSize);
clearInterval(rtcTimer);
rtcTimer=setInterval(function(){
if(id !==generation)return;
an.getFloatTimeDomainData(buf);
var sum=0;
for(var i=0;i < buf.length;i++)sum +=buf[i]*buf[i];
var rms=Math.sqrt(sum / buf.length),t=Date.now();
if(rms > RTC_LOUD){rtcLoudAt=t;setRtcSpeaking(true);}
else if(rtcSpeaking&&t - rtcLoudAt > RTC_HANGOVER_MS)setRtcSpeaking(false);
},50);
}catch(e){}
}

function waitIce(conn,ms){
return new Promise(function(res){
if(conn.iceGatheringState==="complete")return res();
var timer=setTimeout(res,ms);
conn.onicegatheringstatechange=function(){
if(conn.iceGatheringState==="complete"){clearTimeout(timer);res();}
};
});
}

async function startWebRTC(id){
try{
pc=new RTCPeerConnection();
var conn=pc;
var tr=conn.addTransceiver("audio",{direction:"sendrecv"});
rtcSender=tr.sender;
if(stream)await tr.sender.replaceTrack(stream.getAudioTracks()[0]);
conn.createDataChannel("oai-events");
conn.ontrack=function(e){attachRemote(e.streams&&e.streams[0]?e.streams[0]:new MediaStream([e.track]),id);};
conn.onconnectionstatechange=function(){
if(id !==generation||pc !==conn)return;
if(conn.connectionState==="failed"){stop();emit("onError","webrtc");emit("onClosed");}
};
var offer=await conn.createOffer();
await conn.setLocalDescription(offer);
await waitIce(conn,3000);
if(id !==generation)return false;
var answer=await new Promise(function(res){
var timer=setTimeout(function(){answerWaiter=null;res(null);},35000);
answerWaiter=function(sdp){clearTimeout(timer);answerWaiter=null;res(sdp);};
sendJson({type:"webrtc_offer",sdp:conn.localDescription.sdp});
});
if(id !==generation)return false;
if(!answer)return false;
await conn.setRemoteDescription({type:"answer",sdp:answer});
return true;
}catch(e){
return false;
}
}


function tickSpeaking(){
clearTimeout(speakTimer);
var now=!!playing.length;
if(now !==wasSpeaking){wasSpeaking=now;emit(now?"onSpeakStart":"onSpeakEnd");}
if(now)speakTimer=setTimeout(tickSpeaking,250);
}

function start(o){
if(on)return Promise.resolve(true);
if(starting)return starting;
opts=o||{};
var id=++generation;
var task=startSession(id);
starting=task;
task.then(function(){if(starting===task)starting=null;});
return task;
}


function ensureContexts(){
var AC=window.AudioContext||window.webkitAudioContext;
if(!inCtx||inCtx.state==="closed"){
try{inCtx=new AC({sampleRate:IN_RATE});}catch(e){inCtx=new AC();}
workletLoad=null;
}
if(!outCtx||outCtx.state==="closed")outCtx=new AC({sampleRate:OUT_RATE});
}

function audioEl(){
if(!rtcAudioEl){
rtcAudioEl=new Audio();
rtcAudioEl.autoplay=true;
try{rtcAudioEl.setAttribute("playsinline","");}catch(e){}
}
return rtcAudioEl;
}



function unlock(){
try{
ensureContexts();
inCtx.resume().catch(function(){});
outCtx.resume().catch(function(){});
}catch(e){}
try{
var a=audioEl();
if(!a.srcObject){
a.src=SILENT_WAV;
var p=a.play();
if(p&&p.catch)p.catch(function(){});
}
}catch(e){}
}

async function startSession(id){

try{ensureContexts();}catch(e){stop();emit("onError","audio");return false;}
inCtx.resume().catch(function(){});
outCtx.resume().catch(function(){});


try{
if(!workletLoad){
workletLoad=inCtx.audioWorklet&&window.AudioWorkletNode
?inCtx.audioWorklet.addModule(WORKLET_URL).then(function(){return true;},function(){return false;})
:Promise.resolve(false);
}
workletReady=workletLoad;
}catch(e){workletReady=Promise.resolve(false);}
if(!opts.deferMic){
try{
var acquired=await getMic();
if(id !==generation){acquired.getTracks().forEach(function(t){t.stop();});return false;}
stream=acquired;
}catch(e){
if(id===generation){stop();emit("onError","mic:" +(e&&e.name||"error"));}
return false;
}
}


try{
await Promise.race([Promise.all([inCtx.resume(),outCtx.resume()]),
new Promise(function(r){setTimeout(r,1000);})]);
}catch(e){}
if(id !==generation)return false;
var sid="",brain="brain",language="vi-VN";
try{sid=(opts.sessionId&&opts.sessionId())||"";brain=(opts.brain&&opts.brain())||"brain";}catch(e){}
try{language=(typeof opts.language==="function"?opts.language():opts.language)||"vi-VN";}catch(e){}
var proto=location.protocol==="https:"?"wss://":"ws://";
try{
ws=new WebSocket(proto + location.host + "/ws/voice-live?session_id=" + encodeURIComponent(sid)+ "&brain=" + encodeURIComponent(brain)+ "&lang=" + encodeURIComponent(language));
}catch(e){stop();emit("onError","ws");return false;}
var socket=ws;
ws.binaryType="arraybuffer";
var readyData=null,readyWaiter=null,rtcErrorShown=false;
ws.onmessage=function(e){
if(id !==generation||ws !==socket)return;
if(e.data instanceof ArrayBuffer){playChunk(e.data);return;}
var d;try{d=JSON.parse(e.data);}catch(err){return;}
if(d.type==="ready"){

if(!readyData){readyData=d;if(readyWaiter)readyWaiter(d);}
if(d.transport !=="webrtc"||on)emit("onReady",d);
}
else if(d.type==="webrtc_answer"){if(answerWaiter)answerWaiter(String(d.sdp||""));}
else if(d.type==="tool_result")emit("onToolResult",d.name||"",d.text||"");
else if(d.type==="interrupted"){
var ms=playedMs();
flushPlayback();
sendJson({type:"played",ms:ms});
emit("onInterrupted",ms);
}
else if(d.type==="transcript")emit("onTranscript",d.role,d.text||"",!!d.final);
else if(d.type==="tool")emit("onTool",d.name,d.status);
else if(d.type==="turn_done"){nextUtterance=true;emit("onTurnDone");}
else if(d.type==="reconnected")emit("onReconnected");
else if(d.type==="error"){

if(answerWaiter){rtcErrorShown=true;answerWaiter(null);}

if(readyWaiter){rtcErrorShown=true;readyWaiter(null);}

emit("onError",d.message||"error",d.code||"");
}
};
ws.onclose=function(){
if(id !==generation||ws !==socket)return;
stop();emit("onClosed");
};
ws.onerror=function(){
if(id !==generation||ws !==socket)return;
stop();emit("onError","ws");emit("onClosed");
};
var opened=await new Promise(function(res){
var timer;
function finish(ok){clearTimeout(timer);cancelOpen=null;res(ok);}
cancelOpen=function(){finish(false);};
socket.onopen=function(){if(id===generation&&ws===socket)finish(true);};
timer=setTimeout(function(){finish(false);},4000);
});
if(id !==generation)return false;
if(!opened||socket.readyState !==WebSocket.OPEN){
stop();emit("onError","ws");emit("onClosed");return false;
}

var ready=readyData||await new Promise(function(res){
var timer=setTimeout(function(){readyWaiter=null;res(null);},25000);
readyWaiter=function(d){clearTimeout(timer);readyWaiter=null;res(d);};
});
if(id !==generation)return false;
if(!ready){stop();if(!rtcErrorShown)emit("onError","ws");emit("onClosed");return false;}
if(ready.transport==="webrtc"){
rtc=true;
var ok=await startWebRTC(id);
if(id !==generation)return false;
if(!ok){stop();if(!rtcErrorShown)emit("onError","webrtc");emit("onClosed");return false;}
on=true;
emit("onStarted");
emit("onReady",ready);
return true;
}
pcmSocket=socket;
if(stream&&!(await wirePcm(id))){if(id===generation){stop();emit("onError","audio");}return false;}
on=true;
emit("onStarted");
return true;
}

function getMic(){
return navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}});
}


async function wirePcm(id){
var socket=pcmSocket;
var useWorklet=false;
try{useWorklet=await(workletReady||Promise.resolve(false));}catch(e){useWorklet=false;}
if(id !==generation||!inCtx||!stream)return false;
if(useWorklet){
try{
src=inCtx.createMediaStreamSource(stream);
proc=new window.AudioWorkletNode(inCtx,"javis-mic",{numberOfInputs:1,numberOfOutputs:0,channelCount:1});
proc.port.onmessage=function(ev){
if(id !==generation||ws !==socket||socket.readyState !==WebSocket.OPEN)return;
try{ws.send(ev.data);}catch(e){socket.onerror(e);}
};
src.connect(proc);
return true;
}catch(e){
try{if(src)src.disconnect();}catch(e2){}
src=null;proc=null;
}
}
try{
src=inCtx.createMediaStreamSource(stream);
proc=inCtx.createScriptProcessor(4096,1,1);
proc.onaudioprocess=function(ev){
if(id !==generation||ws !==socket||socket.readyState !==WebSocket.OPEN)return;
var f32=downsample(ev.inputBuffer.getChannelData(0),inCtx.sampleRate,IN_RATE);
try{ws.send(floatToPcm16(f32).buffer);}catch(e){socket.onerror(e);}
};
src.connect(proc);
proc.connect(inCtx.destination);
return true;
}catch(e){return false;}
}


async function attachMic(){
if(stream)return true;
var id=generation;
try{
var acquired=await getMic();
if(id !==generation){acquired.getTracks().forEach(function(t){t.stop();});return false;}
stream=acquired;
if(muted)stream.getAudioTracks().forEach(function(t){t.enabled=false;});
if(rtc){
if(!rtcSender)return false;
await rtcSender.replaceTrack(stream.getAudioTracks()[0]);
}else if(!(await wirePcm(id))){
if(id===generation){stop();emit("onError","audio");}
return false;
}
return true;
}catch(e){
if(id===generation){stop();emit("onError","mic:" +(e&&e.name||"error"));emit("onClosed");}
return false;
}
}

function sendText(text){
if(text)sendJson({type:"text",text:String(text)});
}




function ask(text,display,files){
if(!text||!ws||ws.readyState !==WebSocket.OPEN)return false;
try{
ws.send(JSON.stringify({type:"ask",text:String(text),display:String(display||""),
files:(files||[]).map(String)}));
return true;
}catch(e){return false;}
}


function sendContext(text){
text=String(text||"");
if(text===lastCtx||!ws||ws.readyState !==WebSocket.OPEN)return false;
lastCtx=text;
sendJson({type:"context",text:text});
return true;
}


function setMuted(value){
muted=!!value;
try{if(stream)stream.getAudioTracks().forEach(function(t){t.enabled=!muted;});}catch(e){}
return muted;
}

function stopRtc(){
if(answerWaiter)answerWaiter(null);
clearInterval(rtcTimer);rtcTimer=null;
try{if(pc){pc.ontrack=pc.onconnectionstatechange=null;pc.close();}}catch(e){}
pc=null;rtcSender=null;

try{if(remoteAudio){remoteAudio.pause();remoteAudio.srcObject=null;}}catch(e){}
remoteAudio=null;
try{if(remoteSrc)remoteSrc.disconnect();}catch(e){}
remoteSrc=null;
if(rtcSpeaking)setRtcSpeaking(false);
rtc=false;
}

function stop(){
generation++;
starting=null;
if(cancelOpen)cancelOpen();
on=false;
stopRtc();
muted=false;
flushPlayback();
try{if(ws&&ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({type:"stop"}));}catch(e){}
try{
if(ws){ws.onopen=ws.onmessage=ws.onclose=ws.onerror=null;ws.close();}
}catch(e){}
ws=null;
lastCtx="";utterStartAt=0;
try{
if(proc){
if(proc.port){proc.port.onmessage=null;proc.port.postMessage("stop");}
proc.disconnect();proc.onaudioprocess=null;
}
if(src)src.disconnect();
}catch(e){}
proc=null;src=null;pcmSocket=null;workletReady=null;
try{if(stream)stream.getTracks().forEach(function(t){t.stop();});}catch(e){}
stream=null;

try{if(inCtx&&inCtx.suspend)inCtx.suspend().catch(function(){});}catch(e){}
try{if(outCtx&&outCtx.suspend)outCtx.suspend().catch(function(){});}catch(e){}
emit("onStopped");
}


function release(){
if(on||starting||ws)stop();
try{if(inCtx)inCtx.close().catch(function(){});}catch(e){}
try{if(outCtx)outCtx.close().catch(function(){});}catch(e){}
inCtx=null;outCtx=null;workletLoad=null;
try{if(rtcAudioEl){rtcAudioEl.pause();rtcAudioEl.srcObject=null;rtcAudioEl.removeAttribute("src");}}catch(e){}
rtcAudioEl=null;
}

window.JavisVoiceLive={start:start,stop:stop,unlock:unlock,release:release,sendText:sendText,sendContext:sendContext,ask:ask,attachMic:attachMic,
hasMic:function(){return !!stream;},
playedMs:playedMs,progress:progress,resetProgress:resetProgress,
setMuted:setMuted,isMuted:function(){return muted;},
isOn:function(){return on;},
transport:function(){return rtc?"webrtc":"pcm";},
isSpeaking:function(){return rtc?rtcSpeaking:!!playing.length;}};
})();
