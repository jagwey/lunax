













(function(){
"use strict";

var TICK_MS=20000;
var ENGINE_LABEL={
"claude-code":"Claude Code","codex":"ChatGPT (Codex)","grok-cli":"Grok Build",
"antigravity-cli":"Antigravity CLI",
};





function tw(khoa,bien){
if(typeof window !=="undefined"&&window.t)return window.t(khoa,bien);
try{
var s=require("./i18n/vi.json")[khoa]||khoa;
return String(s).replace(/\{(\w+)\}/g,function(m,ten){
return(bien&&bien[ten]!=null)?String(bien[ten]):m;
});
}catch(e){return khoa;}
}

function esc(s){
return String(s==null?"":s)
.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
.replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}
function pad2(n){return(n < 10?"0":"")+ n;}


function fmtWhen(epoch,now){
if(!epoch)return "";
var d=new Date(epoch*1000);
var n=new Date((now==null?Date.now() / 1000:now)*1000);
var hm=pad2(d.getHours())+ ":" + pad2(d.getMinutes());
if(d.getFullYear()===n.getFullYear()&&d.getMonth()===n.getMonth()&&d.getDate()===n.getDate())return hm;
return tw("lres.when_other_day",{gio:hm,ngay:pad2(d.getDate())+ "/" + pad2(d.getMonth()+ 1)});
}


function fmtLeft(seconds){
var s=Math.floor(Number(seconds)||0);
if(s <=0)return "";
if(s < 60)return tw("lres.left_under_min");
var h=Math.floor(s / 3600),m=Math.floor((s%3600) / 60);
if(h <=0)return tw("cs.si_left_min",{so:m});
return m?tw("cs.si_left_hm",{gio:h,phut:m}):tw("lres.left_hour",{gio:h});
}






function describe(info,now){
info=info||{};
now=now==null?Date.now() / 1000:now;
var state=info.state||"pending";
var at=Number(info.resume_at)||0;
var when=fmtWhen(at,now);
var leftS=at?at - now:0;
var out={text:"",left:"",auto:!!info.auto,showAuto:false,showNow:true,busy:false};

if(state==="running"){
out.text=tw("lres.running");
out.busy=true;out.showNow=false;
return out;
}
if(state==="done"){
out.text=tw("lres.done",{gio:fmtWhen(info.done_at||now,now)});
out.showNow=false;
return out;
}
if(state==="cancelled"){
out.text=tw("lres.cancelled");
out.showNow=false;
return out;
}
if(state==="gone"){
out.text=tw("lres.gone");
out.showNow=false;
return out;
}
if(state==="pending"){

out.text=when?tw("lres.reset_at",{gio:when}):"";
out.showNow=false;
return out;
}

if(state==="scheduled"&&info.auto){
out.showAuto=true;
if(leftS > 0){
out.text=tw("lres.auto_at",{gio:when});
out.left=fmtLeft(leftS);
}else{
out.text=tw("lres.due_waiting");
}
return out;
}
var reason=info.reason||"off";
if(reason==="partial"){

out.text=tw("lres.partial");
}else if(reason==="no_reset"){
out.text=tw("lres.no_reset");
}else if(reason==="too_far"){
out.text=tw("lres.too_far",{gio:when});
}else if(reason==="max_attempts"){
out.text=tw("lres.max_attempts",{count:info.max_attempts||3});
}else if(reason==="off"){
out.showAuto=true;
out.text=when?tw("lres.off_at",{gio:when}):tw("lres.off");
}else{
out.text=when?tw("lres.reset_at",{gio:when}):"";
}
return out;
}


var pending={};
var cards={};
var timer=null;

function send(obj){
try{if(typeof window.JavisWsSend==="function")return window.JavisWsSend(obj);}catch(e){}
return false;
}

function html(sid,info){
var d=describe(info);
var eng=ENGINE_LABEL[info.engine]||"";
var h='<div class="jv-resume-line">' +
(d.busy?'<span class="jv-resume-spin"></span>':'<span class="jv-resume-dot' +(info.state==="scheduled"&&info.auto?" on":"")+ '"></span>')+
'<span class="jv-resume-text">' + esc(d.text)+ '</span>' +
(d.left?' <span class="jv-resume-left">(' + esc(d.left)+ ')</span>':"")+
'</div>';
if(d.showAuto){
h +='<label class="jv-resume-auto"><input type="checkbox"' +(d.auto?" checked":"")+
(d.busy?" disabled":"")+ '> ' + esc(tw("lres.auto_label"))+ '</label>';
}
if(d.showNow){
h +='<div class="jv-resume-row"><button type="button" class="jv-resume-now"' +(d.busy?" disabled":"")+
'>' + esc(tw("lres.now_btn"))+ '</button>' +
(eng?'<span class="jv-resume-eng">' + esc(eng)+ '</span>':"")+ '</div>';
}
return h;
}

function paint(sid){
var el=cards[sid],info=pending[sid];
if(!el||!info)return;
el.innerHTML=html(sid,info);
var cb=el.querySelector("input[type=checkbox]");
if(cb)cb.addEventListener("change",function(){
info.auto=!!cb.checked;
info.state=info.auto?"scheduled":"off";
info.reason=info.auto?"":"off";
paint(sid);
send({action:"resume_auto",session_id:sid,enabled:info.auto});
});
var btn=el.querySelector(".jv-resume-now");
if(btn)btn.addEventListener("click",function(){
if(!send({action:"resume_now",session_id:sid}))return;
info.state="running";
paint(sid);
});
armTimer();
}

function tick(){
var alive=false;
Object.keys(cards).forEach(function(sid){
var el=cards[sid],info=pending[sid];
if(!el||!info||!el.isConnected){delete cards[sid];return;}
if(info.state !=="scheduled"||!info.auto)return;
alive=true;
var d=describe(info);
var t=el.querySelector(".jv-resume-text"),l=el.querySelector(".jv-resume-left");
if(t)t.textContent=d.text;
if(l){if(d.left)l.textContent="(" + d.left + ")";else l.remove();}
});
if(!alive&&timer){clearInterval(timer);timer=null;}
}
function armTimer(){if(!timer)timer=setInterval(tick,TICK_MS);}


function attach(msgEl,sid,limit){
if(!msgEl||!sid)return null;
var bubble=msgEl.querySelector(".bubble")||msgEl;
var old=cards[sid];
if(old&&old !==bubble.querySelector(".jv-resume")){try{old.remove();}catch(e){}}
var el=bubble.querySelector(".jv-resume");
if(!el){
el=document.createElement("div");
el.className="jv-resume";
el.setAttribute("data-sid",sid);
bubble.appendChild(el);
}
var info=pending[sid]||{};
if(limit){
info.engine=limit.engine||info.engine||"";
info.scope=limit.scope||info.scope||"";
if(limit.reset_epoch)info.resume_at=Number(limit.reset_epoch)||0;
if(limit.resume_at)info.resume_at=Number(limit.resume_at)||0;
if(!info.state)info.state="pending";
}
pending[sid]=info;
cards[sid]=el;
paint(sid);
return el;
}


function onFrame(data){
var sid=data&&data.session_id;
if(!sid)return;
var info=pending[sid]||(pending[sid]={});
Object.keys(data).forEach(function(k){if(k !=="type")info[k]=data[k];});
if(data.state==="cancelled"||data.state==="gone"){

paint(sid);
delete pending[sid];
delete cards[sid];
return;
}
paint(sid);
}


function turnDone(sid){
var info=pending[sid];
if(!info||info.state !=="running")return;
info.state="done";
info.done_at=Date.now() / 1000;
paint(sid);
delete pending[sid];
delete cards[sid];
}


function fromHello(list,activeSid){
var next={};
(list||[]).forEach(function(it){
if(!it||!it.session_id)return;
it.state=it.auto?"scheduled":"off";
next[it.session_id]=it;
});


Object.keys(pending).forEach(function(sid){
if(pending[sid].state==="running"&&!next[sid])next[sid]=pending[sid];
});
pending=next;
Object.keys(cards).forEach(function(sid){if(!pending[sid])delete cards[sid];});
if(activeSid)renderFor(activeSid);
}



function renderFor(sid){
var info=pending[sid];
if(!info)return null;
var area=document.getElementById("chatArea");
if(!area)return null;
var have=area.querySelector('.jv-resume[data-sid="' + sid + '"]');
if(have){cards[sid]=have;paint(sid);return have;}
var msgs=area.querySelectorAll(".msg.msg-javis");
var last=msgs.length?msgs[msgs.length - 1]:null;
if(!last)return null;
return attach(last,sid,null);
}

var api={
describe:describe,fmtWhen:fmtWhen,fmtLeft:fmtLeft,
attach:attach,onFrame:onFrame,turnDone:turnDone,fromHello:fromHello,renderFor:renderFor,
_pending:function(){return pending;},
};
if(typeof window !=="undefined")window.JavisResume=api;
if(typeof module !=="undefined"&&module.exports)module.exports=api;
})();
