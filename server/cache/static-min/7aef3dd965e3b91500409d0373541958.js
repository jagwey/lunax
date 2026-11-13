











(function(){
"use strict";



var TOI_DA=1200;

function gon(text){
return String(text==null?"":text).replace(/\r\n?/g,"\n").replace(/\n{3,}/g,"\n\n").trim();
}



function dinhDang(text,toiDa){
var s=gon(text);
if(!s)return "";
var n=toiDa||TOI_DA;
if(s.length > n)s=s.slice(0,n).replace(/\s+\S*$/,"")+ " …";
return s.split("\n").map(function(d){return d.trim()?"> " + d:">";}).join("\n");
}


function ghep(trich,cauHoi){
var q=dinhDang(trich);
var c=String(cauHoi==null?"":cauHoi).trim();
if(!q)return c;
return c?q + "\n\n" + c:q;
}


function tach(text){
var s=String(text==null?"":text);
var dong=s.split("\n");
var i=0;
while(i < dong.length&& /^>/.test(dong[i]))i++;
if(!i)return{quote:"",rest:s};
var quote=dong.slice(0,i).map(function(d){return d.replace(/^> ?/,"");}).join("\n").trim();
var rest=dong.slice(i).join("\n").replace(/^\s*\n/,"");
return{quote:quote,rest:rest};
}



function utextHtml(text,esc){
var t=tach(text);
if(!t.quote)return esc(text);
return '<span class="uquote">' + esc(t.quote)+ "</span>" + esc(t.rest);
}



function xemTruoc(text,n){
var s=gon(text)
.replace(/^\s*(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s?)/gm,"")
.replace(/\*\*|__|`/g,"")
.replace(/\s+/g," ").trim();
n=n||90;
return s.length > n?s.slice(0,n - 1)+ "…":s;
}

var API={TOI_DA:TOI_DA,dinhDang:dinhDang,ghep:ghep,tach:tach,utextHtml:utextHtml,
xemTruoc:xemTruoc};
if(typeof window !=="undefined")window.JavisQuote=API;
if(typeof module !=="undefined"&&module.exports)module.exports=API;
})();
