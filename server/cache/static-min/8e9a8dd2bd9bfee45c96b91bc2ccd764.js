













(function(){
"use strict";

var MAX_MS=300000;

function tw(k){return(typeof window !=="undefined"&&window.t)?window.t(k):k;}
function ic(n){return(typeof window !=="undefined"&&window.ic)?window.ic(n):"";}



function insertPlain(before,spoken,after){
before=String(before==null?"":before);
after=String(after==null?"":after);
spoken=String(spoken==null?"":spoken).trim();
if(!spoken)return{value:before + after,caret:before.length};
var head=before&&!/\s$/.test(before)?before + " ":before;
var mid=head + spoken;
var tail=after&&!/^[\s.,!?;:)]/.test(after)?" " + after:after;
return{value:mid + tail,caret:mid.length};
}


function contextLines(text){
return String(text||"").split(/\n+/).map(function(s){return s.trim();})
.filter(Boolean).slice(-4).map(function(s){return s.length > 300?s.slice(-300):s;});
}

var toast=null,toastTimer=0;
function note(text,isError){
if(typeof document==="undefined")return;
if(!toast){toast=document.createElement("div");toast.className="ni-status";document.body.appendChild(toast);}
toast.textContent=text;
toast.className="ni-status show" +(isError?" ni-err":"");
clearTimeout(toastTimer);
toastTimer=setTimeout(function(){if(toast)toast.className="ni-status";},isError?6000:2500);
}



function attach(o){
var D=typeof window !=="undefined"&&window.JavisDictate;
var btn=document.createElement("button");
btn.type="button";
btn.className="ne-mic";
var st="idle",dict=null,heard="",spot=null,limit=0;

function paint(){
btn.classList.toggle("is-rec",st==="listening");
btn.disabled=st==="transcribing";
btn.innerHTML=ic(st==="idle"?"mic":st==="transcribing"?"loader":"square");
var title=tw(st==="idle"?"dict.btn":st==="transcribing"?"dict.busy":"dict.stop");
btn.title=title;
btn.setAttribute("aria-label",title);
btn.setAttribute("aria-pressed",st==="idle"?"false":"true");
}


function markSpot(){
var t=o.target&&o.target();
if(!t||!t.el)return null;
if(t.kind==="ta"){
var ta=t.el,a=ta.selectionStart,b=ta.selectionEnd;
if(a==null){a=b=ta.value.length;}
return{kind:"ta",el:ta,before:ta.value.slice(0,a),after:ta.value.slice(b),ro:ta.readOnly};
}
var el=t.el,sel=window.getSelection&&window.getSelection();
var range=null;
if(sel&&sel.rangeCount&&el.contains(sel.getRangeAt(0).commonAncestorContainer))range=sel.getRangeAt(0).cloneRange();
if(!range){

var p=document.createElement("p");
el.appendChild(p);
range=document.createRange();
range.setStart(p,0);
range.collapse(true);
}
range.deleteContents();
var span=document.createElement("span");
span.className="ne-dict-live";
range.insertNode(span);
var pre=document.createRange();
pre.setStart(el,0);
pre.setEndBefore(span);
var before=pre.toString();
return{kind:"wys",el:el,span:span,before:before,ce:el.getAttribute("contenteditable")};
}

function show(text){
if(!spot)return;
if(spot.kind==="ta"){
var r=insertPlain(spot.before,text,spot.after);
spot.el.value=r.value;
return r;
}
if(spot.span.isConnected){
var lead=spot.before&&!/\s$/.test(spot.before)&&text?" ":"";
spot.span.textContent=text?lead + String(text).trim():"";
}
return null;
}


function commit(text){
var s=spot;
spot=null;
if(!s)return;
if(s.kind==="ta"){
s.el.readOnly=s.ro;
var r=insertPlain(s.before,text,s.after);
s.el.value=r.value;
try{s.el.focus();s.el.setSelectionRange(r.caret,r.caret);}catch(e){}
try{s.el.dispatchEvent(new Event("input",{bubbles:true}));}catch(e){}
}else{
if(s.ce==null)s.el.removeAttribute("contenteditable");else s.el.setAttribute("contenteditable",s.ce);
var span=s.span;
if(span.isConnected){
var lead=s.before&&!/\s$/.test(s.before)&&text?" ":"";
var node=document.createTextNode(text?lead + String(text).trim():"");
span.parentNode.replaceChild(node,span);
try{
var sel=window.getSelection(),rg=document.createRange();
rg.setStartAfter(node);rg.collapse(true);
sel.removeAllRanges();sel.addRange(rg);
s.el.focus();
}catch(e){}
try{s.el.dispatchEvent(new Event("input",{bubbles:true}));}catch(e){}
}
}
if(o.onChange){try{o.onChange();}catch(e){}}
}

function errorText(code){
var ios=D&&D.isIOS&&D.isIOS();
return tw(code==="denied"?(ios?"dict.denied_ios":"dict.denied")
:code==="service"?(ios?"dict.service_ios":"dict.service")
:code==="unsupported"?"dict.unsupported":code==="nothing"?"dict.nothing":"dict.failed");
}

function start(){
if(!D){note(tw("dict.unsupported"),true);return;}
spot=markSpot();
if(!spot)return;
if(spot.kind==="ta")spot.el.readOnly=true;
else spot.el.setAttribute("contenteditable","false");
heard="";
var live=!(D.isPhoneUA&&D.isPhoneUA());
var run=D.create({
context:function(){return contextLines(spot?spot.before:"");},
onText:function(text,final){
if(dict !==run)return;
heard=String(text||"");
if(!final&&live&&st==="listening")show(heard);
},
onState:function(s){
if(dict !==run)return;
var was=st;
st=s;
paint();
if(s !=="idle")return;
clearTimeout(limit);
dict=null;
if(was !=="idle")commit(heard);
heard="";
},
onError:function(code){note(errorText(code),true);},
});
dict=run;
clearTimeout(limit);
limit=setTimeout(function(){if(dict===run)run.stop();},MAX_MS);
run.start();
}

btn.onmousedown=function(e){e.preventDefault();};
btn.onclick=function(){
if(dict&&st==="listening"){dict.stop();return;}
if(dict)return;
start();
};
paint();

var host=o.host;
if(host){
var count=host.querySelector(".ne-count");
if(count)host.insertBefore(btn,count);else host.appendChild(btn);
}

return{
button:btn,
stop:function(){if(dict)dict.stop();},

destroy:function(){
clearTimeout(limit);
var run=dict;
dict=null;
if(run){try{run.cancel();}catch(e){}}
if(spot)commit(heard);
st="idle";
},
};
}

var api={attach:attach,insertPlain:insertPlain,contextLines:contextLines};
if(typeof window !=="undefined")window.JavisEditorDictate=api;
if(typeof module !=="undefined"&&module.exports)module.exports=api;
})();
