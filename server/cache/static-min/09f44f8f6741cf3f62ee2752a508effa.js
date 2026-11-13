


















(function(){
"use strict";



var MAX_CHARS=300000;

var DEBOUNCE_FROM=60000;

function esc(s){
return String(s==null?"":s)
.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}
function span(cls,text){
return '<span class="tok-' + cls + '">' + esc(text)+ "</span>";
}


var BY_EXT={
html:"html",htm:"html",xhtml:"html",
xml:"xml",svg:"xml",rss:"xml",xsl:"xml",
css:"css",scss:"css",less:"css",
js:"js",mjs:"js",cjs:"js",jsx:"js",ts:"js",tsx:"js",
json:"json",jsonc:"json",webmanifest:"json",
py:"py",pyw:"py",
yaml:"yaml",yml:"yaml",
toml:"ini",ini:"ini",conf:"ini",cfg:"ini",env:"ini",properties:"ini",
sh:"sh",bash:"sh",zsh:"sh",
sql:"sql",go:"go",rs:"rust",java:"java",c:"c",h:"c",cpp:"c",hpp:"c",
cs:"cs",php:"php",rb:"ruby",lua:"lua",ps1:"ps1",bat:"bat",cmd:"bat",
};




function langFromPath(path){
var base=String(path||"").replace(/\/+$/,"").split("/").pop();
var i=base.lastIndexOf(".");
if(i < 0)return "";
return BY_EXT[base.slice(i + 1).toLowerCase()]||"";
}


function hlAttrs(s){
var re= /([^\s=/>"']+)|(=)|("[^"]*"|'[^']*')|([\s\S])/g;
var out="",m,choValue=false;
while((m=re.exec(s))!==null){
if(m[1]!=null){
out +=choValue?span("s",m[1]):span("a",m[1]);
choValue=false;
}else if(m[2]!=null){
out +="=";
choValue=true;
}else if(m[3]!=null){
out +=span("s",m[3]);
choValue=false;
}else{
out +=esc(m[4]);
}
}
return out;
}

function hlMarkup(code){
var out="",i=0,n=code.length;
while(i < n){
var lt=code.indexOf("<",i);
if(lt < 0){out +=esc(code.slice(i));break;}
out +=esc(code.slice(i,lt));
if(code.substr(lt,4)==="<!--"){
var endC=code.indexOf("-->",lt + 4);
endC=endC < 0?n:endC + 3;
out +=span("c",code.slice(lt,endC));
i=endC;
continue;
}
if(code.substr(lt,9).toLowerCase()==="<!doctype"||code.substr(lt,2)==="<?"){
var endD=code.indexOf(">",lt);
endD=endD < 0?n:endD + 1;
out +=span("k",code.slice(lt,endD));
i=endD;
continue;
}
var m= /^<(\/?)([a-zA-Z][\w:.-]*)/.exec(code.slice(lt,lt + 80));
if(!m){out +="&lt;";i=lt + 1;continue;}

var j=lt + m[0].length,nhay="";
while(j < n){
var ch=code.charAt(j);
if(nhay){if(ch===nhay)nhay="";}
else if(ch==='"'||ch==="'")nhay=ch;
else if(ch===">")break;
j++;
}
var hetThe=j < n?j + 1:n;
out +=span("t","<" + m[1]+ m[2]);
out +=hlAttrs(code.slice(lt + m[0].length,j));
out +=span("t",code.slice(j,hetThe));
i=hetThe;

var ten=m[2].toLowerCase();
if(!m[1]&&(ten==="style"||ten==="script")&&code.charAt(j)===">"){
var dong=code.toLowerCase().indexOf("</" + ten,i);
if(dong < 0)dong=n;
var ruot=code.slice(i,dong);
out +=(ten==="style"?hlCss(ruot):hlChung(ruot,"js"));
i=dong;
}
}
return out;
}









var RE_CSS= /(\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(@[\w-]+)|([-\w]+)(?=\s*:)|(#[0-9a-fA-F]{3,8}\b)|(-?[A-Za-z_][\w-]*)|(-?\b\d*\.?\d+(?:px|em|rem|%|vh|vw|s|ms|deg|fr|ch|pt)?\b)|([\s\S])/g;
function hlCss(code){
RE_CSS.lastIndex=0;
var out="",m;
while((m=RE_CSS.exec(code))!==null){
if(m[1]!=null)out +=span("c",m[1]);
else if(m[2]!=null)out +=span("s",m[2]);
else if(m[3]!=null)out +=span("k",m[3]);
else if(m[4]!=null)out +=span("a",m[4]);
else if(m[5]!=null)out +=span("n",m[5]);
else if(m[6]!=null)out +=esc(m[6]);
else if(m[7]!=null)out +=span("n",m[7]);
else out +=esc(m[8]);
if(RE_CSS.lastIndex===m.index)RE_CSS.lastIndex++;
}
return out;
}


var RE_JSON= /("(?:\\.|[^"\\])*")(\s*:)?|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|(\btrue\b|\bfalse\b|\bnull\b)|([\s\S])/g;
function hlJson(code){
RE_JSON.lastIndex=0;
var out="",m;
while((m=RE_JSON.exec(code))!==null){
if(m[1]!=null){

out +=m[2]!=null?span("a",m[1])+ esc(m[2]):span("s",m[1]);
}else if(m[3]!=null)out +=span("n",m[3]);
else if(m[4]!=null)out +=span("k",m[4]);
else out +=esc(m[5]);
if(RE_JSON.lastIndex===m.index)RE_JSON.lastIndex++;
}
return out;
}




function hlChung(code,lang){
var f=null;
if(typeof window !=="undefined"&&typeof window.JavisHighlight==="function")f=window.JavisHighlight;
if(!f)return esc(code);
try{return f(code,lang);}catch(e){return esc(code);}
}

function highlight(code,lang){
code=String(code==null?"":code);
lang=String(lang||"").toLowerCase();
if(lang==="html"||lang==="xml")return hlMarkup(code);
if(lang==="css")return hlCss(code);
if(lang==="json")return hlJson(code);
return hlChung(code,lang);
}




function attach(ta,lang){
if(!ta||!ta.parentNode||ta.__jvhl)return null;
if(!lang)return null;
if((ta.value||"").length > MAX_CHARS)return null;
if(typeof document==="undefined")return null;

var cha=ta.parentNode;
var wrap=document.createElement("div");
wrap.className="jvhl";
var view=document.createElement("pre");
view.className="jvhl-view";
view.setAttribute("aria-hidden","true");
cha.insertBefore(wrap,ta);
wrap.appendChild(view);
wrap.appendChild(ta);
ta.classList.add("jvhl-ta");



var chaOverflowCu=cha.style.overflow;
cha.style.overflow="hidden";

var cho=0,hen=0;
function ve(){
view.innerHTML=highlight(ta.value,lang)+ "\n";
dongBo();
}
function dongBo(){
view.scrollTop=ta.scrollTop;
view.scrollLeft=ta.scrollLeft;
}
function henVe(){
if((ta.value||"").length >=DEBOUNCE_FROM){
clearTimeout(hen);
hen=setTimeout(ve,120);
return;
}
if(cho)return;
cho=requestAnimationFrame(function(){cho=0;ve();});
}

ta.addEventListener("input",henVe);
ta.addEventListener("change",henVe);
ta.addEventListener("scroll",dongBo);
ve();

var api={
refresh:ve,
detach:function(){
ta.removeEventListener("input",henVe);
ta.removeEventListener("change",henVe);
ta.removeEventListener("scroll",dongBo);
clearTimeout(hen);
if(cho)cancelAnimationFrame(cho);
ta.classList.remove("jvhl-ta");
delete ta.__jvhl;
cha.style.overflow=chaOverflowCu;
if(wrap.parentNode)wrap.parentNode.insertBefore(ta,wrap);
if(wrap.parentNode)wrap.parentNode.removeChild(wrap);
},
};
ta.__jvhl=api;
return api;
}

if(typeof window !=="undefined"){
window.JavisCodeHL={attach:attach,langFromPath:langFromPath,highlight:highlight};
}
if(typeof module !=="undefined"&&module.exports){
module.exports={langFromPath:langFromPath,highlight:highlight};
}
})();
