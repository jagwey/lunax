
































(function(){
"use strict";

var MAX_DRAFT=200;

function nfc(s){
s=String(s==null?"":s);
try{return s.normalize("NFC");}catch(e){return s;}
}


function fold(s){
var t=nfc(s),out="";
for(var i=0;i < t.length;i++){
var c=t[i],low=c.toLowerCase(),base=low;
try{base=low.normalize("NFD").charAt(0);}catch(e){}
if(base==="\u0111")base="d";
out +=base >="a"&&base <="z"?base:(low.length===1?low:c);
}
return out;
}

function restOf(value,full){
var v=nfc(value),f=nfc(full);
if(!f||v.length >=f.length)return "";
return fold(f).slice(0,v.length)===fold(v)?f.slice(v.length):"";
}

function nextWord(rest){
var m= /^\s*\S+/.exec(String(rest||""));
return m?m[0]:String(rest||"");
}
function plainKey(e,key){
return !!e&&e.key===key&&!e.shiftKey&&!e.ctrlKey&&!e.altKey&&!e.metaKey;
}



function acceptsKey(e,value,suggestion,composing){
return plainKey(e,"Tab")&&!composing&&!!restOf(value,suggestion);
}

function acceptsWordKey(e,box,suggestion,composing){
if(!plainKey(e,"ArrowRight")||composing||!box)return false;
var v=String(box.value||"");
if(box.selectionStart !=null&&(box.selectionStart !==v.length||box.selectionEnd !==v.length))return false;
return !!restOf(v,suggestion);
}

function liveDraft(value){
var v=String(value||"");
return v.length <=MAX_DRAFT&&v.trim().indexOf("\n")< 0&&v.replace(/\s/g,"").length >=2;
}


function shapeContext(list){
var out=[];
(Array.isArray(list)?list:[]).forEach(function(m){
if(!m)return;
var text=String(m.text==null?"":m.text).trim();
if(!text)return;
out.push({role:m.role==="user"||m.role==="owner"?"user":"assistant",text:text.slice(-4000)});
});
return out.slice(-6);
}

var pure={acceptsKey:acceptsKey,acceptsWordKey:acceptsWordKey,shapeContext:shapeContext,fold:fold,
restOf:restOf,nextWord:nextWord,liveDraft:liveDraft};
if(typeof module !=="undefined"&&module.exports)module.exports=pure;
if(typeof document==="undefined")return;

function tw(k){try{return window.t?window.t(k):k;}catch(e){return k;}}



var state={enabled:true,live:null,loaded:null};
var controllers=[];
function load(){
if(!state.loaded){
state.loaded=fetch("/chat/suggest",{credentials:"same-origin"})
.then(function(r){return r.ok?r.json():null;})
.then(function(d){
if(d&&d.enabled===false)state.enabled=false;
if(d&&d.live)state.live=d.live;
})
.catch(function(){});
}
return state.loaded;
}
function setEnabled(on){
var fd=new FormData();
fd.append("section","chat");
fd.append("data",JSON.stringify({suggest_next:!!on}));
return fetch("/settings",{method:"POST",body:fd,credentials:"same-origin"})
.then(function(r){return r.json();})
.then(function(d){
if(!d||d.ok===false)return false;
state.enabled=!!on;
if(!on)controllers.forEach(function(c){c.clear();});
return true;
})
.catch(function(){return false;});
}
function post(body,signal){
return fetch("/chat/suggest",{
method:"POST",credentials:"same-origin",signal:signal,
headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
}).then(function(r){return r.ok?r.json():null;});
}
function aborter(){return typeof AbortController !=="undefined"?new AbortController():null;}


var GO='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" ' +
'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';


function splitLast(rest){
var m= /^([\s\S]*?)(\S+\s*)$/.exec(String(rest||""));
return m?[m[1],m[2]]:[String(rest||""),""];
}


var MIRROR=["fontFamily","fontSize","fontWeight","fontStyle","lineHeight","letterSpacing","wordSpacing",
"textIndent","textTransform","textAlign","direction","paddingTop","paddingRight","paddingBottom",
"paddingLeft","tabSize"];






function attach(opts){
var sug="";
var live="";
var seq=0,ctl=null,shownOn=null,savedPh="";
var ctx=null;
var liveCtl=null,liveTimer=0,liveBusy=false,liveUsed=0,asked={};
var ghost=null,typedEl=null,restEl=null,lastEl=null,goEl=null,ghostOn=null;
var baseH=null,grownH="";

function input(){try{return opts.input();}catch(e){return null;}}
function isComposing(){try{return !!(opts.composing&&opts.composing());}catch(e){return false;}}
function isQuiet(){try{return !!(opts.quiet&&opts.quiet());}catch(e){return false;}}


function pick(value){
if(!value)return sug;
if(live&&restOf(value,live))return live;
return sug&&restOf(value,sug)?sug:"";
}


function capOf(el){
var cap=0;
try{cap=Number(opts.maxHeight&&opts.maxHeight())||0;}catch(e){}
if(!cap&&typeof getComputedStyle==="function")cap=parseFloat(getComputedStyle(el).maxHeight)||0;
return cap||1e6;
}
function shrinkBack(el){

if(baseH !==null&&el&&el.style&&el.style.height===grownH)el.style.height=baseH;
baseH=null;grownH="";
}
function hideGhost(){
if(ghost)ghost.hidden=true;
if(ghostOn){
shrinkBack(ghostOn);
if(ghostOn.classList)ghostOn.classList.remove("sug-ghosted");
}
ghostOn=null;
}



function follow(el){
if(el._sugFollow)return;
el._sugFollow=true;
if(el.addEventListener){
el.addEventListener("scroll",function(){if(ghost&&ghostOn===el)ghost.scrollTop=el.scrollTop;});
}
try{
var proto=Object.getPrototypeOf(el),d=proto&&Object.getOwnPropertyDescriptor(proto,"value");
if(d&&d.get&&d.set){
Object.defineProperty(el,"value",{
configurable:true,enumerable:d.enumerable,
get:function(){return d.get.call(this);},
set:function(v){d.set.call(this,v);if(sug||live||shownOn===el)show();},
});
}
}catch(e){}
if(typeof ResizeObserver==="function"){
try{
var seen="";
new ResizeObserver(function(){
var now=el.clientWidth + "x" + el.clientHeight;
if(now !==seen&&shownOn===el)show();
seen=el.clientWidth + "x" + el.clientHeight;
}).observe(el);
}catch(e){}
}
}





function drawGhost(el,typed,rest){
var host=el.parentNode;
if(!host){hideGhost();return;}
if(!ghost){
ghost=document.createElement("div");
ghost.className="sug-ghost";
typedEl=document.createElement("span");
typedEl.className="sug-ghost-typed";
restEl=document.createElement("span");
restEl.className="sug-ghost-rest";
var tail=document.createElement("span");
tail.className="sug-ghost-tail";
lastEl=document.createElement("span");
lastEl.className="sug-ghost-rest";
goEl=document.createElement("button");
goEl.type="button";
goEl.className="sug-go";
goEl.tabIndex=-1;
goEl.innerHTML=GO;

goEl.addEventListener("mousedown",function(e){e.preventDefault();});
goEl.addEventListener("click",function(){api.accept();});
[typedEl,restEl,lastEl].forEach(function(x){x.setAttribute("aria-hidden","true");});
tail.appendChild(lastEl);
tail.appendChild(goEl);
ghost.appendChild(typedEl);
ghost.appendChild(restEl);
ghost.appendChild(tail);
}
goEl.setAttribute("aria-label",tw("sug.use"));
goEl.title=tw("sug.use");

if(ghost.parentNode !==host||ghost.previousSibling !==el)host.insertBefore(ghost,el.nextSibling||null);
if(ghostOn&&ghostOn !==el)shrinkBack(ghostOn);
ghostOn=el;
follow(el);
var parts=splitLast(rest);
typedEl.textContent=typed;
restEl.textContent=parts[0];
lastEl.textContent=parts[1];
ghost.hidden=false;
el.classList.add("sug-ghosted");
if(typeof getComputedStyle !=="function"||!ghost.style)return;
var cs=getComputedStyle(el);
MIRROR.forEach(function(p){ghost.style[p]=cs[p];});
shrinkBack(el);
ghost.style.width=el.clientWidth + "px";
ghost.style.height="auto";

var need=ghost.offsetHeight,edge=el.offsetHeight - el.clientHeight;
if(need > el.clientHeight + 1){
var h=Math.min(need + edge,capOf(el));
if(h > el.offsetHeight){
baseH=el.style.height;
el.style.height=h + "px";
grownH=el.style.height;
}
}
ghost.style.top=(el.offsetTop + el.clientTop)+ "px";
ghost.style.left=(el.offsetLeft + el.clientLeft)+ "px";
ghost.style.width=el.clientWidth + "px";
ghost.style.height=el.clientHeight + "px";
ghost.scrollTop=el.scrollTop;
}

function hide(){
if(shownOn){
shownOn.placeholder=savedPh;
shownOn.classList.remove("has-suggest");
shownOn=null;
}
hideGhost();
}
function show(){
var el=input();
var full=el&&state.enabled&&!el.disabled?pick(el.value):"";
if(!full){hide();return;}
if(shownOn !==el){
hide();
savedPh=el.placeholder;
shownOn=el;
}
el.classList.add("has-suggest");
el.placeholder=el.value?savedPh:full;
drawGhost(el,el.value,restOf(el.value,full));
}


function liveWanted(el){
if(!el||!state.enabled||!state.live||!ctx||el.disabled)return false;
if(liveUsed >=(state.live.max||0)||!liveDraft(el.value)||asked[el.value]||pick(el.value))return false;
if(el.selectionStart !=null&&el.selectionStart !==el.value.length)return false;
return document.activeElement===el&&!isQuiet();
}
function planLive(){
clearTimeout(liveTimer);
liveTimer=0;
if(liveWanted(input()))liveTimer=setTimeout(askLive,state.live.wait_ms||600);
}
function askLive(){
liveTimer=0;
var el=input();

if(liveBusy||!liveWanted(el))return;

if(isComposing()){planLive();return;}
var draft=el.value,my=seq;
liveBusy=true;
liveUsed++;
asked[draft]=1;
liveCtl=aborter();

var hint=nfc(sug)===nfc(draft)?"":sug;
post({context:ctx,draft:draft,hint:hint},liveCtl?liveCtl.signal:undefined).then(function(d){
if(my !==seq)return;
liveBusy=false;
if(d&&d.off)state.enabled=false;
if(d&&d.busy)liveUsed--;


if(d&&d.text)live=d.full&&restOf(draft,d.full)?d.full:draft + d.text;
show();
planLive();
}).catch(function(){if(my===seq)liveBusy=false;});
}

var api={
request:function(context){
api.clear();
var my=seq;
var shaped=shapeContext(context);
if(!shaped.length||shaped[shaped.length - 1].role !=="assistant")return Promise.resolve("");
return load().then(function(){
if(!state.enabled||my !==seq)return "";
ctx=shaped;
ctl=aborter();
return post({context:shaped},ctl?ctl.signal:undefined).then(function(d){
if(my !==seq)return "";
if(d&&d.off)state.enabled=false;
if(d&&"live" in d)state.live=d.live||null;
sug=(d&&d.text)||"";
show();
planLive();
return sug;
}).catch(function(){return "";});
});
},
clear:function(){
seq++;
if(ctl){try{ctl.abort();}catch(e){}ctl=null;}
if(liveCtl){try{liveCtl.abort();}catch(e){}liveCtl=null;}
clearTimeout(liveTimer);
liveTimer=0;liveBusy=false;liveUsed=0;asked={};
ctx=null;sug="";live="";
hide();
},

refresh:function(){if(shownOn&&!shownOn.isConnected)shownOn=null;show();},

onInput:function(){baseH=null;grownH="";show();planLive();},
onKeydown:function(e){
var el=input();
if(!el)return false;
var comp=isComposing()||!!e.isComposing;
var full=pick(el.value);
var word=!acceptsKey(e,el.value,full,comp)&&acceptsWordKey(e,el,full,comp);
if(!word&&!acceptsKey(e,el.value,full,comp))return false;
e.preventDefault();
api.accept(word);
return true;
},


accept:function(wordOnly){
var el=input();
var full=el?pick(el.value):"";
var rest=full?restOf(el.value,full):"";
if(!rest)return false;
var text=wordOnly?full.slice(0,full.length - rest.length + nextWord(rest).length):full;


el.value=text;
try{el.focus();el.setSelectionRange(text.length,text.length);}catch(e){}
show();

el.dispatchEvent(new Event("input",{bubbles:true}));
return true;
},
current:function(){return sug;},

showing:function(){var el=input();return el?restOf(el.value,pick(el.value)):"";},
};

window.addEventListener("javis:i18n",function(){
if(!shownOn)return;
var ph=shownOn.getAttribute("data-i18n-ph");
savedPh=ph?tw(ph):savedPh;
show();
});
controllers.push(api);
return api;
}


function registerMenu(){
if(!window.JavisComposerMenu||!window.JavisComposerMenu.register)return false;
load();
window.JavisComposerMenu.register({
id:"suggest-next",order:90,label:"sug.menu",
icon:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h12M12 6l6 6-6 6M20 5v14"/></svg>',
hint:function(){return tw(state.enabled?"sug.on":"sug.off");},
run:function(){setEnabled(!state.enabled);},
});
return true;
}
if(!registerMenu())document.addEventListener("DOMContentLoaded",registerMenu);

window.JavisSuggest={attach:attach,setEnabled:setEnabled,enabled:function(){return state.enabled;},
acceptsKey:acceptsKey,acceptsWordKey:acceptsWordKey,shapeContext:shapeContext,
restOf:restOf};
})();
