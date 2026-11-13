







































(function(){
"use strict";

var MAX_SECONDS=300;

function fmtTime(sec){
sec=Math.max(0,Math.floor(Number(sec)||0));
var s=sec%60;
return Math.floor(sec / 60)+ ":" +(s < 10?"0":"")+ s;
}



function levelOf(bytes){
if(!bytes||!bytes.length)return 0;
var sum=0;
for(var i=0;i < bytes.length;i++){var x=(bytes[i]- 128) / 128;sum +=x*x;}
var v=Math.sqrt(Math.sqrt(sum / bytes.length))*1.6 - 0.12;
return v < 0?0:v > 1?1:v;
}



function enterSendsFrom(target,ids,card){
if(!target)return true;
var id=target.id||"";
if(id&&id===ids.input)return true;
if(id&&(id===ids.cancel||id===ids.stop))return false;
var tag=String(target.tagName||"").toUpperCase();
if(tag==="BODY"||tag==="HTML")return true;
if(card&&card.contains&&card.contains(target))return true;
return false;
}

var pure={fmtTime:fmtTime,levelOf:levelOf,enterSendsFrom:enterSendsFrom,MAX_SECONDS:MAX_SECONDS};
if(typeof module !=="undefined"&&module.exports)module.exports=pure;
if(typeof document==="undefined")return;
window.JavisComposerDictate=pure;

function tw(k){return window.t?window.t(k):k;}

function touch(){
try{return !!(window.matchMedia&&window.matchMedia("(pointer: coarse)").matches);}catch(e){return false;}
}

function letGo(inp){
if(inp&&touch()&&document.activeElement===inp){try{inp.blur();}catch(e){}}
}
function $(id){return document.getElementById(id);}


function chatContext(){
var D=window.JavisDictate;
return D&&D.recentMessages?D.recentMessages($("chatArea"),".msg-user:not(.msg-nhap-giong) .utext, .msg-javis > .bubble",4):[];
}


var S={dict:null,state:"idle",base:"",heard:"",sendAfter:false,startedAt:0,clock:null,
ctx:null,src:null,analyser:null,buf:null,raf:0,levels:[],lastPush:0};

function note(key){
try{if(window.JavisNoteFlash)window.JavisNoteFlash(tw(key));}catch(e){}
}

function inCall(){
var v=$("voiceBtn");
return !!(v&&(v.classList.contains("handsfree")||v.classList.contains("in-call")));
}

function writeInput(value){
var inp=$("chatInput");
if(!inp)return;
inp.value=value;

inp.dispatchEvent(new Event("input",{bubbles:true}));
inp.scrollTop=inp.scrollHeight;
}



function onStream(stream){
stopMeter();
if(!stream)return;
try{
var AC=window.AudioContext||window.webkitAudioContext;
if(!AC)return;
if(!S.ctx)S.ctx=new AC();
if(S.ctx.state==="suspended"&&S.ctx.resume)S.ctx.resume();
S.src=S.ctx.createMediaStreamSource(stream);
S.analyser=S.ctx.createAnalyser();
S.analyser.fftSize=512;
S.buf=new Uint8Array(S.analyser.fftSize);
S.src.connect(S.analyser);
}catch(e){S.src=null;S.analyser=null;}
}

function stopMeter(){
try{if(S.src)S.src.disconnect();}catch(e){}
S.src=null;S.analyser=null;
}

function draw(now){
S.raf=0;
if(S.state !=="listening")return;
var cv=$("dictWave");
if(cv&&cv.clientWidth){
if(S.analyser&&now - S.lastPush > 70){
S.analyser.getByteTimeDomainData(S.buf);
S.levels.push(levelOf(S.buf));
S.lastPush=now;
}
var dpr=window.devicePixelRatio||1,w=cv.clientWidth,h=cv.clientHeight||28;
if(cv.width !==Math.round(w*dpr)||cv.height !==Math.round(h*dpr)){
cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr);
}
var g=cv.getContext("2d");
g.setTransform(dpr,0,0,dpr,0,0);
g.clearRect(0,0,w,h);
g.fillStyle=getComputedStyle(cv).color;
var step=5,slots=Math.floor(w / step);
if(S.levels.length > slots)S.levels.splice(0,S.levels.length - slots);
var empty=slots - S.levels.length;
for(var i=0;i < slots;i++){
var lv=i < empty?0:S.levels[i - empty];
var bh=Math.max(2,lv*(h - 2));
g.globalAlpha=lv > 0?1:0.45;
g.fillRect(i*step + 1.5,(h - bh) / 2,2,bh);
}
g.globalAlpha=1;
}
S.raf=requestAnimationFrame(draw);
}



function tick(){
var sec=(Date.now()- S.startedAt) / 1000;
var el=$("dictTime");
if(el)el.textContent=fmtTime(sec);
if(sec >=MAX_SECONDS&&S.dict&&S.state==="listening")S.dict.stop();
}

function stopClock(){
if(S.clock)clearInterval(S.clock);
S.clock=null;
if(S.raf)cancelAnimationFrame(S.raf);
S.raf=0;
}



function drawState(st){
var card=$("hudVoice"),inp=$("chatInput"),busy=$("dictBusy"),stopB=$("dictStop"),btn=$("dictBtn");
var on=st !=="idle";
if(card){
card.classList.toggle("dictating",on);
card.classList.toggle("dict-busy-on",st==="transcribing");
}
if(busy)busy.hidden=st !=="transcribing";
if(stopB)stopB.disabled=st==="transcribing";
if(btn)btn.setAttribute("aria-pressed",on?"true":"false");

if(inp)inp.readOnly=on;
if(st==="listening"&&!S.clock){
S.startedAt=Date.now();
tick();
S.clock=setInterval(tick,250);
if(!S.raf)S.raf=requestAnimationFrame(draw);
}
if(st !=="listening")stopClock();
if(!on)stopMeter();
}



var earTipShown=false;

var EAR_TIP=false;
function earTip(D,inp){
if(!EAR_TIP||earTipShown||!D||!D.ear||D.ear()!==""||!inp||inp.value===S.base)return;
earTipShown=true;
note("dict.no_ear");
}

function finished(){
var inp=$("chatInput"),send=S.sendAfter,D=window.JavisDictate;
S.dict=null;
S.sendAfter=false;

var words=S.heard;
S.heard="";
if(words&&D)writeInput(D.joinText(S.base,words));
earTip(D,inp);
if(!inp)return;
inp.readOnly=false;
if(send&&inp.value.trim()){
var b=$("sendBtn");
if(b&&!b.disabled){b.click();return;}
}


if(touch())return;
try{inp.focus();var n=inp.value.length;inp.setSelectionRange(n,n);}catch(e){}
}

function start(){
var D=window.JavisDictate;
if(!D){note("dict.unsupported");return;}
if(S.state !=="idle")return;
if(inCall()){note("dict.in_call");return;}
var inp=$("chatInput");
letGo(inp);
S.base=inp?inp.value:"";
S.heard="";
S.sendAfter=false;
S.levels=[];
var live=!(D.isPhoneUA&&D.isPhoneUA());
S.dict=D.create({

onText:function(text,final){
if(S.state==="idle")return;
S.heard=String(text||"");
if(!final&&live&&S.state==="listening")writeInput(D.joinText(S.base,S.heard));
},
context:chatContext,

session:function(){return window.JavisChatApi&&window.JavisChatApi.sid?window.JavisChatApi.sid():"";},
onState:function(st){
var was=S.state;
S.state=st;
drawState(st);
if(st==="idle"&&was !=="idle")finished();
},
onError:function(code){

var ios=D.isIOS&&D.isIOS();
note(code==="denied"?(ios?"dict.denied_ios":"dict.denied")
:code==="service"?(ios?"dict.service_ios":"dict.service"):code==="unsupported"?"dict.unsupported"
:code==="nothing"?"dict.nothing":"dict.failed");
},
onStream:onStream
});


try{
var AC=window.AudioContext||window.webkitAudioContext;
if(AC&&!S.ctx)S.ctx=new AC();
if(S.ctx&&S.ctx.state !=="running"&&S.ctx.resume)S.ctx.resume();
}catch(e){}

S.state="listening";
drawState("listening");
S.dict.start();
}

function stop(){if(S.dict&&S.state==="listening")S.dict.stop();}

function sendNow(){
if(!S.dict)return;
S.sendAfter=true;
if(S.state==="listening")S.dict.stop();
}

function cancel(){
if(!S.dict)return;
var base=S.base;
S.sendAfter=false;
S.heard="";
writeInput(base);
S.dict.cancel();
writeInput(base);
}

function init(){
var card=$("hudVoice"),btn=$("dictBtn");
if(!card||!btn)return;
btn.addEventListener("click",function(){if(S.state==="idle")start();else stop();});

var inp=$("chatInput");
if(inp)inp.addEventListener("focus",function(){if(S.state !=="idle")letGo(inp);});
var c=$("dictCancel"),s=$("dictStop");
if(c)c.addEventListener("click",cancel);
if(s)s.addEventListener("click",stop);


card.addEventListener("click",function(e){
if(S.state==="idle")return;
var t=e.target&&e.target.closest?e.target.closest("#sendBtn"):null;
if(!t)return;
e.preventDefault();e.stopPropagation();
sendNow();
},true);


window.addEventListener("keydown",function(e){
if(S.state==="idle")return;
if(e.key==="Escape"){e.preventDefault();e.stopPropagation();cancel();return;}

var sends=window.JavisActs?window.JavisActs.enterSends(e,false):e.key==="Enter"&&!e.shiftKey;

if(sends&&enterSendsFrom(e.target,{input:"chatInput",cancel:"dictCancel",stop:"dictStop"},card)){
e.preventDefault();e.stopPropagation();sendNow();
}
},true);



document.addEventListener("visibilitychange",function(){
if(document.hidden||S.state !=="listening"||!S.ctx)return;
try{if(S.ctx.state !=="running"&&S.ctx.resume)S.ctx.resume();}catch(e){}
});
}

if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);
else init();
})();
