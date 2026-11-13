
































(function(){
"use strict";





function tw(khoa,bien){
if(typeof window !=="undefined"&&window.t)return window.t(khoa,bien);
try{
var s=require("./i18n/vi.json")[khoa]||khoa;
return String(s).replace(/\{(\w+)\}/g,function(m,ten){
return(bien&&bien[ten]!=null)?String(bien[ten]):m;
});
}catch(e){return khoa;}
}

var POLL_LIVE_MS=6000;
var POLL_QUIET_MS=20000;
var POLL_HIDDEN_MS=60000;
var MAX_CHIP=4;
var timer=null,inflight=false,lastKey="",dangHien=false,dangChay=false;



var NHAN={
running:"bgs.status.running",review:"bgs.status.review",blocked:"bgs.status.blocked",
ready:"bgs.status.ready",todo:"bgs.status.todo",triage:"bgs.status.triage",
enabled:"bgs.status.enabled",pending:"bgs.status.pending"
};
var LOAI={task:"bgs.kind.task",loop:"bgs.kind.loop",reminder:"bgs.kind.reminder",
job:"bgs.kind.job"};
function nhan(x){return NHAN[x]?tw(NHAN[x]):x;}
function loai(x){return LOAI[x]?tw(LOAI[x]):x;}



function quyetDinh(d){
var data=d||{};
var items=data.items||[];

var muc=data.level||(data.running_count?"run"
:(data.stalled_count?"stall":"idle"));
if(!items.length||(muc !=="run"&&muc !=="stall")){
return{hien:false,muc:"idle",dau:"",chips:[],them:0,warn:""};
}

var chips=items.filter(function(x){
return muc==="run"?x.status==="running":!!x.stalled;
});
if(!chips.length)chips=items;
var them=Math.max(0,chips.length - MAX_CHIP);
chips=chips.slice(0,MAX_CHIP);

var dau;
if(muc==="run")dau=tw("bgs.dau_run",{count:data.running_count||chips.length});
else dau=tw("bgs.dau_stall",{count:data.stalled_count||chips.length});
var cua_toi=0;
for(var i=0;i < chips.length;i++)if(chips[i].mine)cua_toi++;
if(cua_toi)dau +=" · " + tw("bgs.cua_hoi_thoai",{count:cua_toi});

var warn="";
if(muc==="stall"){
warn=tw("bgs.warn_xep_hang",{muc:data.orchestration||"off"});
}

var chinh=chips[0];
for(var j=0;j < chips.length;j++)if(chips[j].mine){chinh=chips[j];break;}
var tong=muc==="run"?(data.running_count||chips.length):(data.stalled_count||chips.length);
return{hien:true,muc:muc,dau:dau,chips:chips,them:them,warn:warn,
chinh:chinh,con:Math.max(0,tong - 1)};
}


function tuoi(at,bayGio){
var giay=Math.max(0,Math.floor(((bayGio||Date.now()) / 1000)-(Number(at)||0)));
if(!at||giay < 60)return tw("bgs.age_now");
var phut=Math.floor(giay / 60);
if(phut < 60)return tw("bgs.age_min",{n:phut});
return tw("bgs.age_hour",{h:Math.floor(phut / 60),m:phut%60});
}

if(typeof module !=="undefined"&&module.exports)module.exports={quyetDinh:quyetDinh,tuoi:tuoi};
if(typeof document==="undefined")return;

function el(){return document.getElementById("bgStrip");}

function sid(){
try{return(window.JavisSessions&&window.JavisSessions.current())||"";}
catch(e){return "";}
}

function brain(){
try{return(window.JavisSessions&&window.JavisSessions.brain())||"brain";}
catch(e){return "brain";}
}

function esc(t){
return String(t==null?"":t).replace(/&/g,"&amp;").replace(/</g,"&lt;")
.replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}

var moPop=false;

function hide(){
var e=el();
if(e){e.hidden=true;e.innerHTML="";}
lastKey="";
dangHien=false;
moPop=false;
}

function datPop(mo){
var e=el();
if(!e)return;
moPop=!!mo;
var pop=e.querySelector(".bg-pop"),pill=e.querySelector(".bg-pill");
if(pop)pop.hidden=!moPop;
if(pill)pill.setAttribute("aria-expanded",moPop?"true":"false");
if(moPop)capNhatTuoi();
}

function capNhatTuoi(){
var e=el();
if(!e)return;
var ds=e.querySelectorAll(".bg-age[data-at]");
for(var i=0;i < ds.length;i++)ds[i].textContent=tuoi(ds[i].getAttribute("data-at"));
}


document.addEventListener("click",function(ev){
var e=el();
if(moPop&&e&&!e.contains(ev.target))datPop(false);
});
document.addEventListener("keydown",function(ev){
if(moPop&&ev.key==="Escape"){
datPop(false);
var pill=el()&&el().querySelector(".bg-pill");
if(pill)pill.focus();
}
});

var lastData=null;
function render(d){
var e=el();
if(!e)return;
lastData=d;

try{if(window.JavisOrb)window.JavisOrb.setBackground((d&&d.running_count)||0);}catch(err){}


try{if(window.JavisOrb&&window.JavisOrb.setVoiceJobs)window.JavisOrb.setVoiceJobs((d&&d.voice_count)||0);}catch(err){}
var q=quyetDinh(d);
if(!q.hien){hide();return;}



var key=JSON.stringify([q.muc,q.dau,q.them,q.chips.map(function(x){
return[x.kind,x.id,x.status,x.mine,x.title].join("|");
})]);
dangHien=true;
if(key===lastKey){capNhatTuoi();return;}
lastKey=key;

var c=q.chinh||{};


var chu=q.muc==="run"?(c.title||q.dau):q.dau;
var hang=q.chips.map(function(x){
var dangChayX=x.status==="running";
return '<li class="bg-row' +(x.mine?" mine":"")+(dangChayX?" on":"")+ '">' +
'<div class="bg-row-meta"><b>' + esc(loai(x.kind))+ '</b><span>' + esc(nhan(x.status))+ '</span>' +
(dangChayX&&x.at?'<span class="bg-age" data-at="' + esc(x.at)+ '">' + esc(tuoi(x.at))+ '</span>':"")+
(x.mine?'<em>' + esc(tw("bgs.chip_mine"))+ '</em>':"")+ '</div>' +
'<div class="bg-row-title">' + esc(x.title)+ '</div></li>';
}).join("");
if(q.them)hang +='<li class="bg-row bg-row-more">' + esc(tw("bgs.chip_more",{so:q.them}))+ '</li>';

e.hidden=false;
e.className="bg-strip bg-" + q.muc;
e.innerHTML=
'<button type="button" class="bg-pill" aria-haspopup="dialog" aria-controls="bgPop" aria-expanded="false"' +
' title="' + esc(q.dau + " · " + tw("bgs.pill_hint"))+ '">' +
'<span class="bg-dot" aria-hidden="true"></span>' +
'<span class="bg-pill-txt">' + esc(chu)+ '</span>' +
(q.muc==="run"&&q.con?'<span class="bg-pill-more">+' + q.con + '</span>':"")+
'<span class="bg-caret" aria-hidden="true"></span></button>' +
'<div class="bg-pop" id="bgPop" role="dialog" aria-label="' + esc(q.dau)+ '" hidden>' +
'<div class="bg-pop-head"><span class="bg-dot" aria-hidden="true"></span><span>' + esc(q.dau)+ '</span></div>' +
'<ul class="bg-list">' + hang + '</ul>' +
(q.warn?'<div class="bg-warn">' + esc(q.warn)+ '</div>':"")+
'<button type="button" class="bg-open">' + esc(tw("bgs.open_kanban"))+ '</button></div>';

var pill=e.querySelector(".bg-pill");
if(pill)pill.onclick=function(ev){ev.stopPropagation();datPop(!moPop);};
var btn=e.querySelector(".bg-open");
if(btn)btn.onclick=function(){
datPop(false);
try{window.Alpine.store("nav").go("kanban");}catch(err){location.hash="#kanban";}
};

if(moPop)datPop(true);
}

function refresh(){
var e=el();
if(!e||inflight)return null;
var s=sid();
inflight=true;
var url="/background?brain=" + encodeURIComponent(brain())+
"&chat_id=" + encodeURIComponent(s?"web:" + s:"");
return fetch(url,{credentials:"same-origin"})
.then(function(r){return r.json();})
.then(function(d){if(d&&d.ok)render(d);})
.catch(function(){})
.then(function(){inflight=false;});
}

function tick(){
if(timer){clearTimeout(timer);timer=null;}



var hen=function(){
if(!dangChay)return;
timer=setTimeout(tick,document.hidden?POLL_HIDDEN_MS
:(dangHien?POLL_LIVE_MS:POLL_QUIET_MS));
};
var p=refresh();
if(p&&p.then)p.then(hen,hen);else hen();
}

function start(){if(!dangChay){dangChay=true;tick();}}
function stop(){
dangChay=false;
if(timer){clearTimeout(timer);timer=null;}
}

document.addEventListener("visibilitychange",function(){


if(!document.hidden)tick();
});

if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start);
else start();



window.addEventListener("javis:i18n",function(){if(lastData)render(lastData);});



window.JavisBackground={
refresh:refresh,
reset:function(){hide();refresh();},
start:start,
stop:stop
};
})();
