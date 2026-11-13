










(function(){
"use strict";

var TOI_DA=20;

var BO_QUA= /^(Script error\.?|ResizeObserver loop|.*AbortError|The operation was aborted)/i;


function nenGui(msg,src,goc){
msg=String(msg||"");
if(!msg||BO_QUA.test(msg))return false;
src=String(src||"");
if(!src)return true;
if(/^(chrome|moz|safari|webkit)-extension:/.test(src))return false;
return src.indexOf(goc + "/")===0||src.charAt(0)==="/";
}




function mapBundle(src,line,maps){
var m= /\/static\/_bundle\/([\w]+)\.js/.exec(String(src||""));
var table=m&&maps&&maps[m[1]];
if(!table||!line)return null;
for(var i=table.length - 1;i >=0;i--){
if(line >=table[i][0])return["/static/" + table[i][1],line - table[i][0]+ 1];
}
return null;
}

var api={nenGui:nenGui,mapBundle:mapBundle,TOI_DA:TOI_DA};
if(typeof module !=="undefined"&&module.exports)module.exports=api;
if(typeof window==="undefined")return;

var cho=[],daGui={},dem=0,hen=0;

function phienBan(){
try{return JSON.parse(document.getElementById("javis-fresh").textContent).version||"";}catch(e){return "";}
}
function trang(){
try{return(window.Alpine&&Alpine.store("nav")&&Alpine.store("nav").active)||"";}catch(e){return "";}
}

function day(){
hen=0;
if(!cho.length)return;
var lo=cho.splice(0);
try{
fetch("/client-errors",{
method:"POST",credentials:"same-origin",keepalive:true,
headers:{"Content-Type":"application/json"},
body:JSON.stringify({version:phienBan(),errors:lo}),
}).catch(function(){});
}catch(e){}
}

function them(loai,msg,src,dong,cot,stack){
try{
if(!nenGui(msg,src,location.origin))return;
var goc=mapBundle(src,dong,window.__javisBundleMap);
if(goc){src=goc[0];dong=goc[1];}
src=String(src||"").replace(location.origin,"").replace(/\?v=[\w.]+/,"");
var khoa=msg + "|" + src + "|" + dong;
if(daGui[khoa]||dem >=TOI_DA)return;
daGui[khoa]=1;
dem++;
cho.push({loai:loai,msg:String(msg).slice(0,500),src:src,dong:dong||0,cot:cot||0,
stack:String(stack||"").slice(0,2000),trang:trang()});
if(!hen)hen=setTimeout(day,2000);
}catch(e){}
}

window.addEventListener("error",function(e){

if(!e||(e.target&&e.target !==window))return;
them("error",e.message,e.filename,e.lineno,e.colno,e.error&&e.error.stack);
},true);
window.addEventListener("unhandledrejection",function(e){
var r=e&&e.reason;
var msg=r&&r.message?r.message:String(r);
var st=r&&r.stack?String(r.stack):"";


var m= /(https?:\/\/[^\s)]+\/static\/[^\s):]+):(\d+):(\d+)/.exec(st);
them("promise",msg,m?m[1]:"",m?Number(m[2]):0,m?Number(m[3]):0,st);
});
window.addEventListener("pagehide",day);
window.JavisLoiMayKhach=api;
})();
