
































(function(){
"use strict";

var HOLD_MS=350;
var MOVE_TOL=10;

function tw(k,v){
if(typeof window !=="undefined"&&window.t)return window.t(k,v);
try{
var s=require("./i18n/vi.json")[k]||k;
return String(s).replace(/\{(\w+)\}/g,function(m,n){return(v&&v[n]!=null)?String(v[n]):m;});
}catch(e){return k;}
}
function esc(s){
return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
.replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}
var ic=function(n){return(typeof window !=="undefined"&&window.ic)?window.ic(n):"";};


function place(x,y,w,h,vw,vh,sheetH){
var left=Math.max(8,Math.min(x - w / 2,vw - w - 8));
var top=y - h - 28;
var floor=vh -(sheetH||0)- h - 12;
if(top > floor)top=floor;
if(top < 8)top=Math.min(y + 28,floor);
return{left:Math.round(left),top:Math.round(Math.max(8,top))};
}



function frame(top,height,floor){
var room=Math.max(40,floor - 8);
if(height <=room)return{top:Math.round(Math.max(8,Math.min(top,floor - height))),height:Math.round(height),scroll:0};
return{top:8,height:Math.round(room),scroll:Math.round(Math.max(0,Math.min(8 - top,height - room)))};
}

function layerHtml(emoji,cur,actions){
var bar=emoji&&emoji.length?'<div class="mp-bar" role="toolbar" aria-label="' + esc(tw("teams.react"))+ '">' +
emoji.map(function(r){
return '<button type="button" class="mp-pick' +(cur===r.value?" is-on":"")+ '" data-mp-react="' + r.value +
'" aria-label="' + esc(tw(r.key))+ '"><span class="mp-tip">' + esc(tw(r.key))+ '</span><span class="mp-emoji">' +
r.emoji + "</span></button>";
}).join("")+ "</div>":"";
var sheet=(actions||[]).length?'<div class="mp-sheet" role="menu">' + actions.map(function(a,i){
return '<button type="button" class="mp-act' +(a.danger?" is-danger":"")+ '" role="menuitem" data-mp-act="' + i + '">' +
'<span class="mp-act-ic">' + ic(a.icon)+ "</span><span>" + esc(a.label)+ "</span></button>";
}).join("")+ "</div>":"";
return '<div class="mp-scrim" data-mp-close="1"></div>' + bar + sheet;
}

function bind(root,opts){
if(!root||!root.addEventListener||typeof document==="undefined")return function(){};
opts=opts||{};
var timer=null,sx=0,sy=0,target=null,layer=null,sliding=false,hot=null,openedAt=0,cur=null;
var free=false;

function stop(){clearTimeout(timer);timer=null;}




function holding(){
try{document.documentElement.classList.toggle("mp-holding",!!layer);}catch(e){}
}

function setHot(btn){
if(hot===btn)return;
if(hot)hot.classList.remove("is-hot");
hot=btn;
if(hot)hot.classList.add("is-hot");
if(layer)layer.classList.toggle("is-picking",!!hot);
}

function close(){
stop();
sliding=false;
setHot(null);
if(layer){layer.remove();layer=null;unselect();}
free=false;
if(cur&&cur.el)cur.el.classList.remove("mp-target");
cur=null;
document.removeEventListener("keydown",onEsc,true);
holding();
}

function onEsc(e){if(e.key==="Escape"){e.preventDefault();close();}}

function unselect(){
try{var s=window.getSelection&&window.getSelection();if(s&&s.rangeCount)s.removeAllRanges();}catch(e){}
}

function open(el,x,y){
close();
var react=opts.canReact?!!opts.canReact(el):false;
var actions=opts.actions?(opts.actions(el)||[]):[];
if(!react&&!actions.length)return;
cur={el:el,actions:actions};
layer=document.createElement("div");
layer.className="mp-layer";
layer.innerHTML=layerHtml(react?opts.emoji:null,react&&opts.current?opts.current(el):"",actions);
document.body.appendChild(layer);
el.classList.add("mp-target");
lift(el);
var bar=layer.querySelector(".mp-bar"),sheet=layer.querySelector(".mp-sheet");
if(bar){
var vw=window.innerWidth,vh=(window.visualViewport&&window.visualViewport.height)||window.innerHeight;
var pos=place(x,y,bar.offsetWidth,bar.offsetHeight,vw,vh,sheet?sheet.offsetHeight + 16:0);
bar.style.left=pos.left + "px";
bar.style.top=pos.top + "px";
}
layer.addEventListener("click",onLayerClick);
document.addEventListener("keydown",onEsc,true);
openedAt=Date.now();
free=false;
sliding=!!bar;
unselect();
holding();
try{if(navigator.vibrate)navigator.vibrate(8);}catch(e){}
}


function lift(el){
var src=(opts.bubble&&el.querySelector(opts.bubble))||el;
var r=src.getBoundingClientRect&&src.getBoundingClientRect();
if(!r||!r.width||r.bottom < 0||r.top > window.innerHeight)return;
var sheet=layer.querySelector(".mp-sheet");
var f=frame(r.top,r.height,sheet?sheet.offsetTop - 8:window.innerHeight - 8);

var copy=document.createElement("div");
copy.className=String(el.className).replace(/\bmp-target\b/,"")+ " mp-lift";
copy.setAttribute("aria-hidden","true");
var inner=src.cloneNode(true);
inner.removeAttribute("id");
inner.style.width=r.width + "px";inner.style.maxWidth="none";inner.style.margin="0";
copy.appendChild(inner);
copy.style.left=r.left + "px";copy.style.top=f.top + "px";copy.style.width=r.width + "px";
copy.style.height=f.height + "px";

try{copy.style.borderRadius=window.getComputedStyle(src).borderRadius;}catch(e){}
layer.insertBefore(copy,layer.firstChild.nextSibling);
if(f.scroll)copy.scrollTop=f.scroll;
}


function setFree(){
if(!layer||free)return;
free=true;
layer.classList.add("is-free");
}

function inLift(node){
if(node&&node.nodeType !==1)node=node.parentNode;
return !!(free&&node&&node.closest&&node.closest(".mp-lift"));
}

function toast(text){
if(!text)return;
var n=document.createElement("div");
n.className="mp-toast";
n.setAttribute("role","status");
n.textContent=text;
document.body.appendChild(n);
setTimeout(function(){n.remove();},1400);
}

function pick(value){
var c=cur;
close();
if(c&&opts.react)opts.react(c.el,value);
}

function onLayerClick(e){

if(inLift(e.target)){e.preventDefault();e.stopPropagation();return;}
var t=e.target.closest&&e.target.closest("[data-mp-react],[data-mp-act],[data-mp-close]");
if(!t)return;

if(t.hasAttribute("data-mp-close")){if(Date.now()- openedAt > 350)close();return;}
if(t.hasAttribute("data-mp-react"))return pick(t.getAttribute("data-mp-react"));
var a=cur&&cur.actions[Number(t.getAttribute("data-mp-act"))];
var el=cur&&cur.el;
close();
if(a&&a.run){a.run(el);toast(a.done);}
}

function point(e){var p=(e.touches&&e.touches[0])||(e.changedTouches&&e.changedTouches[0]);return p||null;}



function onAnyStart(){if(layer&&!timer&&Date.now()- openedAt > 50)setFree();}

function onStart(e){
if(layer||!e.touches||e.touches.length !==1){stop();return;}
var t=e.target;
var el=t&&t.closest&&t.closest(opts.selector);
if(!el||!root.contains(el))return;



var onBtn=opts.holdOn&&t.closest(opts.holdOn);
if(opts.holdOnly&&!onBtn)return;
if(!onBtn&&t.closest("button, a, input, textarea, select, label, summary, .mp-layer"))return;
if(opts.accept&&!opts.accept(el))return;
var p=point(e);
sx=p.clientX;sy=p.clientY;target=el;
stop();
timer=setTimeout(function(){timer=null;open(target,sx,sy);},HOLD_MS);
}

function onMove(e){
var p=point(e);
if(!p)return;
if(timer&&(Math.abs(p.clientX - sx)> MOVE_TOL||Math.abs(p.clientY - sy)> MOVE_TOL))stop();
if(!layer||!sliding)return;

if(e.cancelable)e.preventDefault();
var under=document.elementFromPoint(p.clientX,p.clientY);
setHot(under&&under.closest?under.closest(".mp-pick"):null);
}

function onEnd(e){
stop();
if(layer&&(!e.touches||!e.touches.length))setFree();
if(!layer||!sliding)return;
sliding=false;
if(e.cancelable)e.preventDefault();
if(hot)return pick(hot.getAttribute("data-mp-react"));
setHot(null);
}

function onCancel(){stop();if(layer){sliding=false;setHot(null);}}




function onMenu(e){if(timer||(layer&&!inLift(e.target)))e.preventDefault();}


function onSelect(e){if(timer||(layer&&!inLift(e.target)))e.preventDefault();}

root.classList.add("mp-host");
root.addEventListener("touchstart",onStart,{passive:true});
document.addEventListener("touchstart",onAnyStart,{passive:true});
document.addEventListener("touchmove",onMove,{passive:false});
document.addEventListener("touchend",onEnd,{passive:false});
document.addEventListener("touchcancel",onCancel);
document.addEventListener("contextmenu",onMenu);
document.addEventListener("selectstart",onSelect);
return function unbind(){
close();
root.classList.remove("mp-host");
root.removeEventListener("touchstart",onStart);
document.removeEventListener("touchstart",onAnyStart);
document.removeEventListener("touchmove",onMove);
document.removeEventListener("touchend",onEnd);
document.removeEventListener("touchcancel",onCancel);
document.removeEventListener("contextmenu",onMenu);
document.removeEventListener("selectstart",onSelect);
};
}

var api={bind:bind,place:place,frame:frame,layerHtml:layerHtml,HOLD_MS:HOLD_MS};
if(typeof window !=="undefined")window.JavisMsgPress=api;
if(typeof module !=="undefined"&&module.exports)module.exports=api;
})();
