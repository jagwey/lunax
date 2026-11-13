

















(function(){
function esc(s){
return String(s==null?"":s).replace(/[&<>"']/g,function(c){
return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
});
}
function btn(label){
var icon=typeof window.ic==="function"?window.ic("info"):"i";
return '<button type="button" class="info-i" aria-expanded="false" aria-label="' + esc(label)+ '" title="' + esc(label)+
'">' + icon + "</button>";
}
function body(html){return '<div class="info-body" hidden>' + html + "</div>";}

function pair(html,label){
var b=btn(label).replace('class="info-i"','class="info-i with-text"').replace("</button>",'<span>' + esc(label)+ "</span></button>");
return '<span class="info-pair">' + b + "</span>" + body(html);
}


function khoiCua(b){
for(var own=b.nextElementSibling;own;own=own.nextElementSibling){
if(own.classList&&own.classList.contains("info-body"))return own;
}
for(var up=b.parentElement,n=0;up&&n < 3;up=up.parentElement,n++){
for(var el=up.nextElementSibling;el;el=el.nextElementSibling){
if(el.classList&&el.classList.contains("info-body"))return el;
}
}
return null;
}





var _pop=null,_bg=null,_from=null;
function isPhone(){try{return window.matchMedia("(max-width: 600px)").matches;}catch(e){return false;}}
function place(){
if(!_pop||!_from)return;
if(!document.body.contains(_from)){close(false);return;}
if(isPhone()){_pop.classList.add("sheet");_pop.style.left=_pop.style.top="";return;}
_pop.classList.remove("sheet");
var r=_from.getBoundingClientRect(),vw=window.innerWidth,vh=window.innerHeight;
var w=_pop.offsetWidth,h=_pop.offsetHeight,gap=8;
var left=Math.min(Math.max(8,r.left + r.width / 2 - w / 2),vw - w - 8);
var top=r.bottom + gap + h <=vh - 8?r.bottom + gap:Math.max(8,r.top - gap - h);
_pop.style.left=Math.round(left)+ "px";
_pop.style.top=Math.round(top)+ "px";
}
function close(refocus){
if(!_pop)return;
var b=_from;
_pop.remove();if(_bg)_bg.remove();
_pop=_bg=_from=null;
if(b){b.setAttribute("aria-expanded","false");b.classList.remove("on");if(refocus&&document.body.contains(b))b.focus();}
}
function open(b,k){
close(false);
_from=b;
var label=b.getAttribute("aria-label")||"";
_bg=document.createElement("div");
_bg.className="info-pop-bg";
_bg.addEventListener("click",function(){close(true);});
_pop=document.createElement("div");
_pop.className="info-pop";
_pop.setAttribute("role","dialog");
_pop.setAttribute("aria-label",label);
_pop.tabIndex=-1;
var x=typeof window.ic==="function"?window.ic("x"):"x";
_pop.innerHTML='<button type="button" class="info-pop-x" aria-label="' + esc(window.t?window.t("common.close"):"Close")+ '">' + x +
'</button><div class="info-pop-c">' + k.innerHTML + "</div>";
_pop.querySelector(".info-pop-x").addEventListener("click",function(){close(true);});
document.body.appendChild(_bg);
document.body.appendChild(_pop);
b.setAttribute("aria-expanded","true");
b.classList.add("on");
place();
try{_pop.focus({preventScroll:true});}catch(e){_pop.focus();}
}
if(typeof document !=="undefined"){
document.addEventListener("click",function(ev){
var b=ev.target&&ev.target.closest&&ev.target.closest("button.info-i");
if(!b){

if(_pop&&!(ev.target&&ev.target.closest&&ev.target.closest(".info-pop")))close(false);
return;
}
var k=khoiCua(b);
if(!k)return;
ev.preventDefault();
ev.stopPropagation();
if(_pop&&_from===b){close(false);return;}
open(b,k);
});
document.addEventListener("keydown",function(ev){
if(ev.key==="Escape"&&_pop){ev.stopPropagation();close(true);}
},true);
window.addEventListener("resize",place);

document.addEventListener("scroll",place,true);
}
window.JavisInfo={btn:btn,body:body,pair:pair,close:close};
})();
