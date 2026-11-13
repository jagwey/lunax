




















































































(function(){
"use strict";



function joinText(base,spoken){
base=String(base==null?"":base);
spoken=String(spoken==null?"":spoken).trim();
if(!spoken)return base;
if(!base)return spoken;
return base +(/\s$/.test(base)?"":" ")+ spoken;
}


function wordsOf(s){
return String(s==null?"":s).toLowerCase().replace(/[.,!?;:\u2026"\u201c\u201d]/g," ").replace(/\s+/g," ").trim();
}




function buildRun(results,android){
var out=[];
var n=results&&results.length?results.length:0;
for(var i=0;i < n;i++){
var r=results[i];
var t=String((r&&r[0]&&r[0].transcript)||"").trim();
if(!t)continue;
if(android&&out.length){
var prev=wordsOf(out[out.length - 1]),cur=wordsOf(t);
if(cur===prev)continue;
if(prev&&cur.indexOf(prev + " ")===0){out[out.length - 1]=t;continue;}
}
out.push(t);
}
return out.reduce(joinText,"");
}



function debugOn(){
try{return typeof localStorage !=="undefined"&&localStorage.getItem("javis.debug.dictate")==="1";}
catch(e){return false;}
}

function langTag(){
try{
var l=(document.documentElement.getAttribute("lang")||"").toLowerCase();
if(l.indexOf("en")===0)return "en-US";
}catch(e){}
return "vi-VN";
}

function pageHidden(){
try{return typeof document !=="undefined"&&!!document.hidden;}catch(e){return false;}
}



var MAX_RESTARTS=200;



var END_WAIT_MS=1500;
var STT_WAIT_MS=45000;





var SPEECH_BITRATE=32000;
function recorderOptions(MR,nav){
MR=MR||(typeof MediaRecorder !=="undefined"?MediaRecorder:null);
try{
if(!MR||isIOS(nav)||typeof MR.isTypeSupported !=="function")return undefined;
if(!MR.isTypeSupported("audio/webm;codecs=opus"))return undefined;
return{mimeType:"audio/webm;codecs=opus",audioBitsPerSecond:SPEECH_BITRATE};
}catch(e){return undefined;}
}

var earKind=null;
var earAt=0;
function askEar(){
var fresh=earKind !==null&&Date.now()- earAt < 60000;
if(fresh||typeof fetch !=="function")return Promise.resolve(earKind||"");
return fetch("/voice/ear",{credentials:"same-origin"}).then(function(r){return r.json();})
.then(function(j){earKind=j&&j.kind==="upload"?"upload":"";earAt=Date.now();return earKind;},

function(){if(earKind===null)earKind="";earAt=Date.now();return earKind;});
}


function warmEar(){try{askEar();}catch(e){}}
if(typeof document !=="undefined"&&typeof window !=="undefined"&&window.addEventListener){
window.addEventListener("load",function(){setTimeout(warmEar,1500);});
document.addEventListener("visibilitychange",function(){if(!document.hidden)warmEar();});
}

function recognizer(){
return(typeof window !=="undefined"&&(window.SpeechRecognition||window.webkitSpeechRecognition))||null;
}


function isIOS(nav){
nav=nav||(typeof navigator !=="undefined"?navigator:{});
var ua=String(nav.userAgent||"");
return /iP(hone|ad|od)/.test(ua)||(nav.platform==="MacIntel"&&(nav.maxTouchPoints||0)> 1);
}
function isAndroid(nav){
nav=nav||(typeof navigator !=="undefined"?navigator:{});
return /Android/i.test(String(nav.userAgent||""));
}
function isPhone(nav){
nav=nav||(typeof navigator !=="undefined"?navigator:{});
return isIOS(nav)|| /Android/i.test(String(nav.userAgent||""));
}



function plan(o){
var canRecord=!!(o.ear==="upload"&&o.mediaRecorder);
if(!o.phone)return{speech:!!o.speech,record:canRecord,meter:!!o.wantMeter};
if(canRecord)return{speech:false,record:true,meter:!!o.wantMeter};
return{speech:!!o.speech,record:false,meter:false};
}







function create(opts){
opts=opts||{};
var rec=null,media=null,stream=null,chunks=[],on=false,spoken="",cancelled=false;
var finishing=false;



var early=null,busyShown=false,stopAt=0,closing=false;

var segments=[],parked=false,SRnow=null,planNow=null,mime="audio/webm";
var state=function(s){if(opts.onState)opts.onState(s);};
var reported=false;
var err=function(c){
if(c==="nothing"&&reported)return;
reported=true;
if(opts.onError)opts.onError(c);
};

function stopStream(){
if(stream){
try{stream.getTracks().forEach(function(t){t.stop();});}catch(e){}
if(opts.onStream)opts.onStream(null);
}
stream=null;
}


function uploadAll(blobs){
var out="";
return(blobs||[]).reduce(function(p,b){
return p.then(function(){return upload(b);}).then(function(t){out=joinText(out,t);});
},Promise.resolve()).then(function(){return out;});
}

function upload(blob){
if(!blob||blob.size < 2000||cancelled)return Promise.resolve("");
var fd=new FormData();
var ext= /mp4/.test(blob.type)?"m4a": /ogg/.test(blob.type)?"ogg":"webm";
fd.append("file",blob,"voice." + ext);
fd.append("lang","auto");
fd.append("draft",spoken);

var sid="";
try{sid=typeof opts.session==="function"?String(opts.session()||""):"";}catch(e){sid="";}
if(sid)fd.append("session",sid);
var ctl=typeof AbortController !=="undefined"?new AbortController():null;
var t=ctl?setTimeout(function(){try{ctl.abort();}catch(e){}},STT_WAIT_MS):0;
return fetch("/stt",{method:"POST",body:fd,credentials:"same-origin",signal:ctl?ctl.signal:undefined})
.then(function(r){return r.json();})
.then(function(d){clearTimeout(t);return d&&d.ok?String(d.text||"").trim():"";},
function(){clearTimeout(t);return "";});
}


function openMic(record,noMeter,quiet){
if(typeof navigator==="undefined"||!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){
return Promise.resolve(false);
}
if(record&&typeof MediaRecorder==="undefined")record=false;
var meter=!!opts.onStream&&!noMeter;
if(!record&&!meter)return Promise.resolve(false);
return navigator.mediaDevices.getUserMedia({audio:true}).then(function(s){
stream=s;chunks=[];
if(meter)opts.onStream(s);
if(record){
var ro=recorderOptions();

try{media=ro?new MediaRecorder(s,ro):new MediaRecorder(s);}
catch(e){media=new MediaRecorder(s);}
mime=media.mimeType||mime;
media.ondataavailable=function(e){if(e.data&&e.data.size)chunks.push(e.data);};
media.start();
}
return true;
},function(){if(record&&!quiet)err("denied");return false;});
}


function bank(m){
if(chunks.length)segments.push(new Blob(chunks,{type:(m&&m.mimeType)||mime}));
chunks=[];
}



function stopRecorder(){
return new Promise(function(resolve){
var all=function(){var s=segments;segments=[];return s;};
if(!media||media.state==="inactive"){bank(media);media=null;stopStream();resolve(all());return;}
var m=media,done=false;
var end=function(){
if(done)return;
done=true;
stopStream();
bank(m);
resolve(all());
media=null;
};
m.onstop=end;

setTimeout(end,END_WAIT_MS);
try{m.stop();}catch(e){end();}
});
}


function polish(text){
if(!text||opts.polish===false)return Promise.resolve(text);
var ctx=[];
try{ctx=typeof opts.context==="function"?(opts.context()||[]):[];}catch(e){ctx=[];}
return polishText(text,ctx);
}

function finish(){
if(finishing)return;
closing=false;
parked=false;
if(typeof document !=="undefined"&&document.removeEventListener){
document.removeEventListener("visibilitychange",onVisible);
}
var sent=early;
early=null;
var hadRecorder=!!sent||!!media||segments.length > 0||chunks.length > 0;
on=false;
if(cancelled||(!hadRecorder&&!spoken)){
stopRecorder();

if(!cancelled&&!spoken)err("nothing");
state("idle");
return;
}
finishing=true;
if(!busyShown)state("transcribing");
busyShown=true;
if(!stopAt)stopAt=Date.now();

var heard=sent||(hadRecorder?stopRecorder().then(uploadAll):Promise.resolve(""));
heard.then(function(text){
if(debugOn()){try{console.debug("[dictate] heard after " +(Date.now()- stopAt)+ " ms");}catch(x){}}
if(cancelled)return "";

text=text||spoken;
if(!text)return "";
return polish(text);
}).then(function(text){
finishing=false;
if(debugOn()){try{console.debug("[dictate] ready after " +(Date.now()- stopAt)+ " ms");}catch(x){}}
if(cancelled)return;
if(text)opts.onText&&opts.onText(text,true);
else err("nothing");
state("idle");
});
}



function runRecognizer(SR,kept,restarts){
var r=new SR();
rec=r;
r.lang=langTag();


r.continuous=!isIOS();
r.interimResults=true;
var fatal=false,android=isAndroid(),startedAt=Date.now(),interrupted=false;
r.onresult=function(e){
if(cancelled||rec !==r)return;
if(debugOn()){
try{
var shape=[];
for(var k=0;k < e.results.length;k++)shape.push([e.results[k][0].transcript,!!e.results[k].isFinal]);
console.debug("[dictate] resultIndex=" + e.resultIndex,JSON.stringify(shape));
}catch(x){}
}

spoken=joinText(kept,buildRun(e.results,android));
if(opts.onText)opts.onText(spoken,false);
};
r.onerror=function(e){

if(pageHidden()&&!(e&&e.error==="service-not-allowed")){interrupted=true;return;}
if(e&&e.error==="service-not-allowed"){fatal=true;err("service");}
else if(e&&e.error==="not-allowed"){fatal=true;err("denied");}
else if(e&&e.error !=="no-speech"&&e.error !=="aborted"){fatal=true;err("failed");}
};
r.onend=function(){
if(rec !==r)return;
rec=null;
if(on&&!cancelled&&!fatal){

if(pageHidden()&&(interrupted||Date.now()- startedAt < 1000)){parked=true;return;}
if(restarts < MAX_RESTARTS){
try{runRecognizer(SR,spoken,restarts + 1);return;}
catch(x){rec=null;if(pageHidden()){parked=true;return;}}
}
}
finish();
};
r.start();
}

function start(){
if(on||finishing||closing)return;
on=true;spoken="";cancelled=false;reported=false;
segments=[];parked=false;planNow=null;
early=null;busyShown=false;stopAt=0;closing=false;
var SR=recognizer();
SRnow=SR;
if(typeof document !=="undefined"&&document.addEventListener){
document.removeEventListener("visibilitychange",onVisible);
document.addEventListener("visibilitychange",onVisible);
}


go(earKind||"");
warmEar();

function go(ear){
if(!on)return;
var p=plan({phone:isPhone(),ear:ear,speech:!!SR,wantMeter:!!opts.onStream,
mediaRecorder:typeof MediaRecorder !=="undefined"});
planNow=p;
if(!p.speech&&!p.record){on=false;err("unsupported");state("idle");return;}

if(!p.record&&!p.meter){
try{runRecognizer(SR,"",0);state("listening");}
catch(x){rec=null;on=false;err("failed");state("idle");}
return;
}
var micUp=openMic(p.record,!p.meter);
micUp.then(function(){
if(!on){stopRecorder();return;}
if(!p.speech){
if(!media){on=false;stopRecorder();state("idle");return;}
state("listening");return;
}
try{runRecognizer(SR,"",0);state("listening");}
catch(x){rec=null;on=false;stopRecorder();err("failed");state("idle");}
});
}
}

function streamLive(){
try{
return !!stream&&stream.getTracks().some(function(t){return t.readyState !=="ended";});
}catch(e){return false;}
}



function resumeRecorder(){
if(!planNow||!planNow.record||finishing)return;
if(media&&media.state !=="inactive"&&streamLive())return;
var old=media;
media=null;

new Promise(function(done){
if(!old||old.state==="inactive"){done();return;}
old.onstop=done;
setTimeout(done,END_WAIT_MS);
try{old.stop();}catch(e){done();}
}).then(function(){
bank(old);
if(!on||cancelled||finishing)return;
stopStream();
return openMic(true,!planNow.meter,true).then(function(){if(!on||cancelled)stopRecorder();});
});
}


function onVisible(){
if(pageHidden()||!on||cancelled||finishing)return;
resumeRecorder();
if(parked&&SRnow&&!rec){
parked=false;
try{runRecognizer(SRnow,spoken,0);}catch(x){rec=null;on=false;finish();}
}
}


function stop(){
if(!on){
if(rec&&!finishing){var r0=rec;rec=null;r0.onend=null;try{r0.abort();}catch(e){}finish();}
return;
}
on=false;
stopAt=Date.now();
if(!rec){finish();return;}
var r=rec;
try{r.stop();}catch(e){rec=null;finish();return;}



busyShown=true;
closing=true;
state("transcribing");
if(media||segments.length > 0||chunks.length > 0)early=stopRecorder().then(uploadAll);

setTimeout(function(){
if(rec !==r)return;
rec=null;r.onend=null;
try{r.abort();}catch(e){}
finish();
},END_WAIT_MS);
}


function cancel(){
if(!on&&!finishing&&!rec)return;
cancelled=true;
on=false;

if(finishing){state("idle");return;}
var r=rec;
rec=null;
if(r){r.onend=null;try{r.abort();}catch(e){}}
finish();
}

return{start:start,stop:stop,cancel:cancel,active:function(){return on;},
busy:function(){return finishing||closing;}};
}



function isPhoneUA(nav){
nav=nav||(typeof navigator !=="undefined"?navigator:{});
return /iPhone|iPod|Android.*Mobile/i.test(String(nav.userAgent||""));
}



var POLISH_WAIT_MS=25000;




function polishText(text,context,waitMs){
var raw=String(text==null?"":text);
if(!raw.trim()||typeof fetch !=="function")return Promise.resolve(raw);
var ctl=typeof AbortController !=="undefined"?new AbortController():null;
var timer=0,gaveUp=false;
var late=new Promise(function(resolve){
timer=setTimeout(function(){gaveUp=true;try{if(ctl)ctl.abort();}catch(e){}resolve(raw);},
waitMs||POLISH_WAIT_MS);
});
var req;
try{
req=fetch("/stt/fix",{method:"POST",credentials:"same-origin",signal:ctl?ctl.signal:undefined,
headers:{"Content-Type":"application/json"},
body:JSON.stringify({text:raw,final:true,context:(context||[]).slice(-6)})});
}catch(e){clearTimeout(timer);return Promise.resolve(raw);}
var asked=Promise.resolve(req).then(function(r){return r.json();})
.then(function(d){clearTimeout(timer);return !gaveUp&&d&&d.ok&&d.text?String(d.text):raw;},
function(){clearTimeout(timer);return raw;});
return Promise.race([asked,late]);
}



function recentMessages(root,selector,n){
var out=[];
try{
if(!root||!root.querySelectorAll)return out;
var nodes=root.querySelectorAll(selector);
for(var i=Math.max(0,nodes.length -(n||4));i < nodes.length;i++){
var t=String(nodes[i].innerText||nodes[i].textContent||"").replace(/\s+/g," ").trim();
if(t)out.push(t.length > 300?t.slice(0,300)+ "...":t);
}
}catch(e){return out;}
return out;
}


var api={create:create,joinText:joinText,buildRun:buildRun,polishText:polishText,
recentMessages:recentMessages,isPhoneUA:isPhoneUA,plan:plan,isPhone:isPhone,isIOS:isIOS,
isAndroid:isAndroid,recorderOptions:recorderOptions,
ear:function(){return earKind;},warm:askEar};
if(typeof window !=="undefined")window.JavisDictate=api;
if(typeof module !=="undefined"&&module.exports)module.exports=api;
})();
