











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

var ASK_RE= /<!--\s*JAVIS_ASK:\s*([\s\S]*?)\s*-->/;
var MAX_OPTS=4;
var MAX_LABEL=40;

function esc(s){
return String(s==null?"":s)
.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
.replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}



function cut(s){
s=String(s||"");
return s.length > MAX_LABEL?s.slice(0,MAX_LABEL - 1)+ "…":s;
}










function extract(text){
if(typeof text !=="string")return{clean:"",ask:null};
var m=text.match(ASK_RE);
if(!m)return{clean:text,ask:null};
var clean=text.replace(ASK_RE,"").replace(/\n{3,}/g,"\n\n").trim();
var ask=null;
try{
var o=JSON.parse(m[1]);
var opts=(o&&Array.isArray(o.options)?o.options:[])
.filter(function(x){return x&&typeof x.label==="string"&&x.label.trim();})
.slice(0,MAX_OPTS)
.map(function(x){
return{label:cut(String(x.label).trim()),desc:String(x.desc==null?"":x.desc).trim()};
});
var q=(o&&typeof o.question==="string")?o.question.trim():"";
if(q&&opts.length){
ask={question:q,header:String((o&&o.header)==null?"":o.header).trim(),options:opts};
}
}catch(e){}
return{clean:clean,ask:ask};
}



function render(msgEl,ask,live){
if(!msgEl||!ask||!ask.options||!ask.options.length)return null;
var host=msgEl.querySelector(".bubble")||msgEl;
var old=host.querySelector(".jv-ask");
if(old)old.parentNode.removeChild(old);
var box=document.createElement("div");
box.className="jv-ask" +(live?"":" jv-ask-done");
var tag=ask.header?'<span class="jv-ask-tag">' + esc(ask.header)+ "</span>":"";
var chips=ask.options.map(function(o,i){



var d=o.desc?'<span class="jv-ask-chip-desc">' + esc(o.desc)+ "</span>":"";
return '<button class="jv-ask-chip" type="button" data-i="' + i + '" title="' +
esc(o.desc||o.label)+ '"><span class="jv-ask-chip-label">' + esc(o.label)+
"</span>" + d + "</button>";
}).join("");
box.innerHTML=
'<div class="jv-ask-q">' + tag + esc(ask.question)+ "</div>" +
'<div class="jv-ask-row">' + chips +
'<button class="jv-ask-chip jv-ask-other" type="button" data-other="1">' + esc(tw("cask.other"))+ "</button>" +
"</div>";
box._ask=ask;
host.appendChild(box);
return box;
}



function freezeAll(){
if(typeof document==="undefined")return;
var boxes=document.querySelectorAll(".jv-ask:not(.jv-ask-done)");
Array.prototype.forEach.call(boxes,function(b){b.classList.add("jv-ask-done");});
}

if(typeof document !=="undefined"){
document.addEventListener("click",function(e){
var chip=e.target.closest?e.target.closest(".jv-ask-chip"):null;
if(!chip)return;
var box=chip.closest(".jv-ask");
if(!box||box.classList.contains("jv-ask-done"))return;
e.preventDefault();
if(chip.dataset.other){
var inp=document.getElementById("chatInput");
if(inp)inp.focus();
return;
}
var ask=box._ask;
var opt=ask&&ask.options[+chip.dataset.i];
if(!opt)return;
chip.classList.add("jv-ask-picked");
if(typeof window.JavisSend==="function")window.JavisSend(opt.label);
});
}

if(typeof window !=="undefined"){
window.JavisAsk={extract:extract,render:render,freezeAll:freezeAll};
}
if(typeof module !=="undefined"&&module.exports){
module.exports={extract:extract,render:render};
}
})();
