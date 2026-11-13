























(function(){
"use strict";

var MAX_MS=12000;
var DATA_MAX_MS=4000;
var CHECK_MS=40;
var QUIET_MS=80;
var FADE_MS=150;
var JUST_STARTED_S=120;






function onScreen(n,env){
if(!n.getBoundingClientRect)return true;
var r=n.getBoundingClientRect();
if(!r)return true;
env=env||{};
var w=env.w !=null?env.w:(typeof window !=="undefined"?window.innerWidth:0);
var h=env.h !=null?env.h:(typeof window !=="undefined"?window.innerHeight:0);
if(w&&h&&(r.bottom <=0||r.right <=0||r.top >=h||r.left >=w))return false;
var clips=env.clips||function(el){
try{var cs=getComputedStyle(el);return cs.overflowY !=="visible"||cs.overflowX !=="visible";}
catch(e){return false;}
};
for(var p=n.parentElement;p;p=p.parentElement){
if(!p.getBoundingClientRect||!clips(p))continue;
var b=p.getBoundingClientRect();
if(r.bottom <=b.top||r.top >=b.bottom||r.right <=b.left||r.left >=b.right)return false;
}
return true;
}


function loaderVisible(nodes,env){
for(var i=0;i < nodes.length;i++){
var n=nodes[i];
if(n.closest&&n.closest("#bootSplash"))continue;
if(n.getClientRects&&n.getClientRects().length&&onScreen(n,env))return true;
}
return false;
}

function justStarted(fresh){
var up=fresh&&Number(fresh.up);
return isFinite(up)&&up >=0&&up < JUST_STARTED_S;
}



function shouldHide(now,startedAt,quietSince){
if(!startedAt)return false;
if(now - startedAt >=DATA_MAX_MS)return true;
return !!quietSince&&now - quietSince >=QUIET_MS;
}



function wordsReady(w){
try{return !(w&&w.JavisI18n&&typeof w.JavisI18n.ready==="function")||!!w.JavisI18n.ready();}
catch(e){return true;}
}

var api={loaderVisible:loaderVisible,onScreen:onScreen,wordsReady:wordsReady,justStarted:justStarted,shouldHide:shouldHide,MAX_MS:MAX_MS,
DATA_MAX_MS:DATA_MAX_MS,QUIET_MS:QUIET_MS,FADE_MS:FADE_MS,JUST_STARTED_S:JUST_STARTED_S};
if(typeof module !=="undefined"&&module.exports)module.exports=api;
if(typeof window==="undefined"||typeof document==="undefined")return;

var el=document.getElementById("bootSplash");
var done=!el,startedAt=0,quietSince=0,timer=0;

function hide(){
if(done)return;
done=true;
clearInterval(timer);
el.classList.add("boot-out");
el.setAttribute("aria-busy","false");
setTimeout(function(){if(el.parentNode)el.parentNode.removeChild(el);},FADE_MS + 10);
}

function check(){
if(done||!startedAt)return;
var now=Date.now();
if(loaderVisible(document.querySelectorAll(".pg-loading"))||!wordsReady(window))quietSince=0;
else if(!quietSince)quietSince=now;
if(shouldHide(now,startedAt,quietSince))hide();
}

api.pageStarted=function(){
if(done||startedAt)return;
startedAt=Date.now();
check();
timer=setInterval(check,CHECK_MS);
};
api.hide=hide;
window.JavisBoot=api;

if(!done){
setTimeout(hide,MAX_MS);
try{
var fresh=JSON.parse((document.getElementById("javis-fresh")||{}).textContent||"{}");
if(justStarted(fresh)){
var sub=document.getElementById("bootSub");
if(sub)sub.hidden=false;
}
}catch(e){}
}
})();
