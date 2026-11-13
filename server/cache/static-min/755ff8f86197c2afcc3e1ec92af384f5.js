




















(function(){
var KEY="javis.theme";
var KEY_SCHED="javis.theme.schedule";
var DEFAULT_SCHED={light:"06:00",dark:"18:00"};
var root=document.documentElement;

function read(k){
try{return localStorage.getItem(k)||"";}catch(e){return "";}
}
function write(k,v){
try{localStorage.setItem(k,v);}catch(e){}
}


function toMin(s){
var m= /^(\d{1,2}):(\d{2})$/.exec(String(s||"").trim());
if(!m)return -1;
var h=+m[1],mi=+m[2];
if(h > 23||mi > 59)return -1;
return h*60 + mi;
}
function pad(n){return(n < 10?"0":"")+ n;}
function fromMin(n){return pad(Math.floor(n / 60))+ ":" + pad(n%60);}

function mode(){
var v=read(KEY);
return v==="dark"||v==="auto"?v:"light";
}

function schedule(){
var parts=read(KEY_SCHED).split("-");
var l=toMin(parts[0]),d=toMin(parts[1]);
if(l < 0||d < 0)return{light:DEFAULT_SCHED.light,dark:DEFAULT_SCHED.dark};
return{light:fromMin(l),dark:fromMin(d)};
}



function lightAt(date,sched){
var l=toMin(sched.light),d=toMin(sched.dark);
var n=date.getHours()*60 + date.getMinutes();
if(l===d)return false;
return l < d?(n >=l&&n < d):(n >=l||n < d);
}

function wantLight(){
var m=mode();
if(m==="auto")return lightAt(new Date(),schedule());
return m==="light";
}

function isLight(){return root.getAttribute("data-theme")==="light";}


function syncMeta(light){
var m=document.querySelector('meta[name="theme-color"]');
if(!m){
m=document.createElement("meta");
m.setAttribute("name","theme-color");
document.head.appendChild(m);
}
m.setAttribute("content",light?"#ffffff":"#181822");
}

function syncButton(light){
var b=document.getElementById("themeToggle");
if(!b)return;
b.setAttribute("aria-pressed",light?"true":"false");



var auto=mode()==="auto";
var key=auto?(light?"top.theme_auto_light":"top.theme_auto_dark")
:(light?"top.theme_light":"top.theme_dark");
var txt=window.t?window.t(key):key;
if(txt===key){
txt=auto
?(light?"Auto by time, light now - click to pick dark by hand"
:"Auto by time, dark now - click to pick light by hand")
:(light?"Light theme is on - click to switch to dark"
:"Dark theme is on - click to switch to light");
}
b.title=txt;
b.setAttribute("aria-label",b.title);
}
window.addEventListener("javis:i18n",function(){syncButton(isLight());});

function emit(light){
try{
window.dispatchEvent(new CustomEvent("javis-theme-change",{detail:{light:light,mode:mode()}}));
}catch(e){

try{
var ev=document.createEvent("Event");
ev.initEvent("javis-theme-change",false,false);
window.dispatchEvent(ev);
}catch(e2){}
}
}



function paint(light,force){
var changed=light !==isLight();
if(light)root.setAttribute("data-theme","light");
else root.removeAttribute("data-theme");
syncMeta(light);
syncButton(light);
if(changed||force)emit(light);
}


function apply(light,persist){
if(persist)write(KEY,light?"light":"dark");
paint(!!light,true);
}

function setMode(m){
if(m !=="light"&&m !=="dark")m="auto";
write(KEY,m);
paint(wantLight(),true);
}

function setSchedule(light,dark){
var l=toMin(light),d=toMin(dark);
if(l < 0||d < 0)return false;
write(KEY_SCHED,fromMin(l)+ "-" + fromMin(d));
if(mode()==="auto")paint(wantLight(),true);
else emit(isLight());
return true;
}


function nextChange(){
if(mode()!=="auto")return "";
var s=schedule();
if(s.light===s.dark)return "";
return isLight()?s.dark:s.light;
}




function toggle(){apply(!isLight(),true);}

window.javisTheme={
isLight:isLight,
apply:apply,
toggle:toggle,
mode:mode,
setMode:setMode,
schedule:schedule,
setSchedule:setSchedule,
nextChange:nextChange,
lightAt:lightAt,

on:function(fn){
if(typeof fn !=="function")return;
window.addEventListener("javis-theme-change",function(e){
fn(!!(e&&e.detail?e.detail.light:isLight()));
});
try{fn(isLight());}catch(err){}
},
};




function tick(){
if(mode()==="auto")paint(wantLight(),false);
}

function init(){
if(read(KEY)==="dim")write(KEY,"dark");
paint(wantLight(),true);

var b=document.getElementById("themeToggle");
if(b)b.addEventListener("click",toggle);

setInterval(tick,30000);
document.addEventListener("visibilitychange",function(){
if(!document.hidden)tick();
});
window.addEventListener("focus",tick);


window.addEventListener("storage",function(e){
if(e.key===KEY||e.key===KEY_SCHED)paint(wantLight(),true);
});
}

if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);
else init();
})();
