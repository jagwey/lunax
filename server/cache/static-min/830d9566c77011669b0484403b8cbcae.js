









(function(){
"use strict";

var PREFIX="[NGỮ CẢNH GIAO DIỆN:";
var MAX_SEL=600;
var MAX_INT=240;

function clip(s,n){
s=String(s==null?"":s).replace(/\s+/g," ").trim();
return s.length > n?s.slice(0,n - 1)+ "…":s;
}


function safe(s){
return String(s==null?"":s).replace(/[\[\]]/g," ").replace(/[\r\n]+/g," ");
}

function build(ctx){
ctx=ctx||{};
var parts=[];
var page=String(ctx.page||"").trim();
if(page&&page !=="chat"&&page !=="home")parts.push("trang=" + safe(page));
var sel=clip(ctx.selection,MAX_SEL);
if(sel)parts.push('chọn="' + safe(sel)+ '"');
var it=clip(ctx.interruptedAt,MAX_INT);
if(it)parts.push('ngắt_lời="' + safe(it)+ '"');


if(ctx.voice)parts.push("kênh=giọng");
if(!parts.length)return "";
return PREFIX + " " + parts.join("; ")+ "]";
}

var api={build:build,PREFIX:PREFIX,MAX_SEL:MAX_SEL};
if(typeof window !=="undefined")window.JavisUiContext=api;
if(typeof module !=="undefined"&&module.exports)module.exports=api;
})();
