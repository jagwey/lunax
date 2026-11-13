










(function(){
"use strict";

var THU_KEY=["cact.thu_cn","cact.thu_2","cact.thu_3","cact.thu_4","cact.thu_5",
"cact.thu_6","cact.thu_7"];






var ic=(typeof window !=="undefined"&&window.ic)?window.ic:function(){return "";};




function tw(khoa){
if(typeof window !=="undefined"&&window.t)return window.t(khoa);
try{return require("./i18n/vi.json")[khoa]||khoa;}catch(e){return khoa;}
}

function esc(s){
return String(s==null?"":s)
.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
.replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}

function pad2(n){return(n < 10?"0":"")+ n;}



function toDate(ts){
if(!ts)return null;
var d=new Date(ts);
return isNaN(d.getTime())?null:d;
}

function fmtTime(ts){
var d=toDate(ts);
return d?pad2(d.getHours())+ ":" + pad2(d.getMinutes()):"";
}

function fmtTimeFull(ts){
var d=toDate(ts);
if(!d)return "";
return tw(THU_KEY[d.getDay()])+ ", " + pad2(d.getDate())+ "/" + pad2(d.getMonth()+ 1)+
"/" + d.getFullYear()+ " " + fmtTime(ts);
}












function actsHtml(role,ts,canResend){
var t=fmtTime(ts);
var time=t
?'<span class="msg-time" title="' + esc(fmtTimeFull(ts))+ '">' + esc(t)+ "</span>"
:"";


var send="";
if(canResend !==false&&role==="user"){
send='<button class="msg-act" type="button" data-act="rewind" title="' + esc(tw("cact.rewind"))+ '">↺</button>';
}



var quote=(role==="user"&&canResend===false)?"":
'<button class="msg-act" type="button" data-act="quote" title="' + esc(tw("cact.quote"))+ '">' + ic("quote")+ '</button>';



var them=role==="javis"
?'<button class="msg-act" type="button" data-act="pin" title="' + esc(tw("cact.pin"))+ '">' + ic("pin")+ '</button>' +
'<button class="msg-act" type="button" data-act="speak" title="' + esc(tw("cact.speak"))+ '">' + ic("volume-2")+ '</button>'
:"";
return '<div class="msg-acts">' + time + send + quote +
'<button class="msg-act" type="button" data-act="copy" title="' + esc(tw("cact.copy"))+ '">⧉</button>' +
them + "</div>";
}

function isUserMsg(el){
return !!(el&&el.classList&&el.classList.contains("msg-user"));
}





function copy(text,env){
env=env||{};
var doc=env.doc||(typeof document !=="undefined"?document:null);
var nav=env.nav||(typeof navigator !=="undefined"?navigator:null);
var win=env.win||(typeof window !=="undefined"?window:{});
var s=String(text==null?"":text);
function fallback(){
if(!doc||!doc.body)return false;
var ok=false;
var ta=doc.createElement("textarea");
ta.value=s;ta.style.cssText="position:fixed;opacity:0";
doc.body.appendChild(ta);ta.select();
try{ok=doc.execCommand("copy")!==false;}catch(e){ok=false;}
ta.remove();
return ok;
}
try{
if(nav&&nav.clipboard&&nav.clipboard.writeText&&win.isSecureContext){
return Promise.resolve(nav.clipboard.writeText(s)).then(function(){return true;},fallback);
}
}catch(e){}
return Promise.resolve().then(fallback);
}










function touchMain(win){
win=win||(typeof window !=="undefined"?window:null);
try{return !!(win&&win.matchMedia&&win.matchMedia("(pointer: coarse)").matches);}catch(e){return false;}
}
function enterSends(e,composing,win){
if(!e||composing||e.isComposing||e.keyCode===229)return false;
if(e.key !=="Enter"||e.shiftKey)return false;
return !touchMain(win);
}


function trackComposition(root){
var on=false;
if(root&&root.addEventListener){
root.addEventListener("compositionstart",function(){on=true;});
root.addEventListener("compositionend",function(){on=false;});
}
return function(){return on;};
}



function selectedIn(el,win){
win=win||(typeof window !=="undefined"?window:null);
try{
var sel=win&&win.getSelection&&win.getSelection();
if(el&&sel&&!sel.isCollapsed&&sel.rangeCount&&el.contains(sel.getRangeAt(0).commonAncestorContainer)){
return String(sel.toString()||"").trim();
}
}catch(e){}
return "";
}




var CLAMP_LINES=10,CLAMP_CHARS=900;
function isLongText(text){
var s=String(text==null?"":text);
return !!s&&(s.split("\n").length > CLAMP_LINES||s.length > CLAMP_CHARS);
}
function clampButtonHtml(open){
return '<button class="clamp-more" type="button">' + esc(tw(open?"app.show_less":"app.show_more"))+ "</button>";
}

function toggleClamp(btn){
var host=(btn.closest&&btn.closest(".bubble, .tm-bubble"))||btn.parentNode;
var u=host&&host.querySelector(".utext");
if(!u)return false;
u.classList.toggle("clamped");
var open=!u.classList.contains("clamped");
btn.textContent=tw(open?"app.show_less":"app.show_more");
return open;
}
if(typeof document !=="undefined"&&document.addEventListener){
document.addEventListener("click",function(e){
var t=e.target;
if(t&&t.classList&&t.classList.contains("clamp-more"))toggleClamp(t);
});
}

var API={
copy:copy,
isLongText:isLongText,
clampButtonHtml:clampButtonHtml,
toggleClamp:toggleClamp,
selectedIn:selectedIn,
enterSends:enterSends,
touchMain:touchMain,
trackComposition:trackComposition,
fmtTime:fmtTime,
fmtTimeFull:fmtTimeFull,
actsHtml:actsHtml,
isUserMsg:isUserMsg,
};

if(typeof window !=="undefined")window.JavisActs=API;
if(typeof module !=="undefined"&&module.exports)module.exports=API;
})();
