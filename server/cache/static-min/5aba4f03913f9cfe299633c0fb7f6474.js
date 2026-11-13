














(function(){
"use strict";

function boCuPhapMd(src){
var s=String(src==null?"":src).replace(/\r\n?/g,"\n");

s=s.replace(/^---\n[\s\S]*?\n---(\n|$)/,"");

s=s.replace(/^\s*(```|~~~).*$/gm,"");

s=s.replace(/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/gm,"");

s=s.replace(/^\s*([-*_])(\s*\1){2,}\s*$/gm,"");

s=s.replace(/!\[([^\]]*)\]\([^)]*\)/g,"$1");
s=s.replace(/\[([^\]]*)\]\([^)]*\)/g,"$1");

s=s.replace(/!\[\[[^\]]*\]\]/g,"");
s=s.replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g,"$2");
s=s.replace(/\[\[([^\]]*)\]\]/g,"$1");

s=s.replace(/<[^>\n]+>/g,"");

s=s.replace(/^\s{0,3}#{1,6}\s+/gm,"");
s=s.replace(/^\s*(>\s*)+/gm,"");
s=s.replace(/^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/gm,"");

s=s.replace(/[*_~`]+/g,"");
s=s.replace(/\|/g," ");
return s;
}

function dem(text,opts){
var s=String(text==null?"":text);
if(opts&&opts.md)s=boCuPhapMd(s);
if(s.normalize)s=s.normalize("NFC");
var tu=s.match(/[^\s]+/g)||[];
var words=0;
for(var i=0;i < tu.length;i++){
if(/[\p{L}\p{N}]/u.test(tu[i]))words++;
}
var motDong=s.replace(/[\r\n]+/g,"");
var chars=Array.from(motDong).length;
var charsNoSpace=Array.from(motDong.replace(/\s+/g,"")).length;
return{words:words,chars:chars,charsNoSpace:charsNoSpace};
}

var api={dem:dem,boCuPhapMd:boCuPhapMd};
if(typeof module !=="undefined"&&module.exports)module.exports=api;
if(typeof window !=="undefined")window.JavisWordCount=api;
})();
