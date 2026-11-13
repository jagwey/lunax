



















(function(){
"use strict";

var HOLD_MOVE_MS=1200;
var NEAR_PX=90;

function tw(key){
if(typeof window !=="undefined"&&window.t)return window.t(key);
try{return require("./i18n/vi.json")[key]||key;}catch(e){return key;}
}

function attach(area,opts){
opts=opts||{};
var win=opts.win||(typeof window !=="undefined"?window:null);
var near=opts.near||NEAR_PX;
var msgSel=opts.msg||".msg";
var hoverSel=msgSel.split(",").map(function(s){return s.trim()+ ":hover";}).join(", ");
var holdSel=opts.hold||"";
var now=opts.now||function(){return Date.now();};
var btn=opts.button;
if(!btn){
btn=area.ownerDocument.createElement("button");
btn.type="button";
if(opts.buttonClass)btn.className=opts.buttonClass;
}
var icon=(win&&typeof win.ic==="function")?win.ic("chevron-down"):"↓";
var st={stuck:true,movedAt:0,wait:null};

function mounted(){return !!btn.parentNode;}



var drawn=null;
function draw(hasNew,force){
if(!force&&drawn===!!hasNew)return;
drawn=!!hasNew;
btn.classList.toggle("has-new",!!hasNew);
btn.innerHTML=hasNew?icon + " " + tw("app.new_msg"):icon;
btn.title=hasNew?tw("app.new_msg_title"):tw("app.scroll_bottom");
btn.setAttribute("aria-label",btn.title);
}
function nearEnd(){return area.scrollHeight - area.scrollTop - area.clientHeight < near;}
function update(){
if(!mounted())return;
if(st.stuck){btn.classList.remove("show");draw(false);return;}
btn.classList.add("show");
}
function mouse(){
try{return !!(win&&win.matchMedia&&win.matchMedia("(hover: hover) and (pointer: fine)").matches);}catch(e){return false;}
}
function holding(){
if(!mouse())return false;
if(holdSel&&area.querySelector(holdSel))return true;
return now()- st.movedAt < HOLD_MOVE_MS&&!!area.querySelector(hoverSel);
}
function later(){
if(st.wait)return;
st.wait=setTimeout(function again(){
if(holding()){st.wait=setTimeout(again,250);return;}
st.wait=null;
toBottom();
},250);
}


function toBottom(force){
if(opts.suspended&&opts.suspended())return;
if(force)st.stuck=true;
if(st.stuck&&!force&&holding()){later();return;}
if(st.stuck){
area.scrollTop=area.scrollHeight;
btn.classList.remove("show");
draw(false);
}else if(mounted()){
draw(true);
btn.classList.add("show");
}
}




function anchorOf(){
if(!opts.key)return null;
var top=area.getBoundingClientRect().top;
var list=area.querySelectorAll(msgSel);
for(var i=0;i < list.length;i++){
var r=list[i].getBoundingClientRect();
if(r.bottom > top)return{key:list[i].getAttribute(opts.key),y:r.top - top};
}
return null;
}
function keep(fn){
var fromEnd=area.scrollHeight - area.scrollTop;
var a=anchorOf();
try{fn();}finally{
var el=null;
if(a&&a.key !=null){
var list=area.querySelectorAll(msgSel);
for(var i=0;i < list.length&&!el;i++)if(list[i].getAttribute(opts.key)===a.key)el=list[i];
}
if(el)area.scrollTop +=(el.getBoundingClientRect().top - area.getBoundingClientRect().top)- a.y;
else area.scrollTop=area.scrollHeight - fromEnd;
}
}

function onLoad(e){
var t=e.target;
if(opts.followLoads&&t&&t.tagName==="IMG"&&st.stuck&&!(opts.suspended&&opts.suspended())){
area.scrollTop=area.scrollHeight;
}
}

function onScroll(){
st.stuck=nearEnd();
update();
}



var lastH=area.clientHeight;
var ro=null;
function onResize(){
var h=area.clientHeight;
if(h===lastH)return;
lastH=h;
if(st.stuck&&!(opts.suspended&&opts.suspended()))area.scrollTop=area.scrollHeight;
}
if(win&&typeof win.ResizeObserver==="function"){
ro=new win.ResizeObserver(onResize);
ro.observe(area);
}
function onMove(e){if(e.target&&e.target.closest&&e.target.closest(msgSel))st.movedAt=now();}
function onLeave(){st.movedAt=0;}
function onClick(){toBottom(true);}
function onLang(){draw(btn.classList.contains("has-new"),true);}
area.addEventListener("scroll",onScroll);
area.addEventListener("load",onLoad,true);
area.addEventListener("mousemove",onMove);
area.addEventListener("mouseleave",onLeave);
btn.addEventListener("click",onClick);
if(win&&win.addEventListener)win.addEventListener("javis:i18n",onLang);
draw(false);

return{
button:btn,
toBottom:toBottom,
update:update,
draw:draw,
keep:keep,
nearEnd:nearEnd,
holding:holding,
stuck:function(){return st.stuck;},
setStuck:function(v){st.stuck=!!v;update();},
detach:function(){
clearTimeout(st.wait);st.wait=null;
area.removeEventListener("scroll",onScroll);
area.removeEventListener("load",onLoad,true);
area.removeEventListener("mousemove",onMove);
area.removeEventListener("mouseleave",onLeave);
btn.removeEventListener("click",onClick);
if(win&&win.removeEventListener)win.removeEventListener("javis:i18n",onLang);
if(ro){ro.disconnect();ro=null;}
}
};
}

var API={attach:attach,HOLD_MOVE_MS:HOLD_MOVE_MS,NEAR_PX:NEAR_PX};
if(typeof window !=="undefined")window.JavisChatScroll=API;
if(typeof module !=="undefined"&&module.exports)module.exports=API;
})();
