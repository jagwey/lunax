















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

var OPEN=String.fromCharCode(0xE000),CLOSE=String.fromCharCode(0xE001);





var SENTINEL_RE=new RegExp("[" + OPEN + CLOSE + "]","g");
var _phTag="",_phSeq=0;
function newPlaceholderTag(){
var rnd="";
try{
var c=(typeof crypto !=="undefined"&&crypto.getRandomValues)?crypto:null;
if(c){var a=new Uint32Array(2);c.getRandomValues(a);rnd=a[0].toString(36)+ a[1].toString(36);}
}catch(e){rnd="";}
if(!rnd)rnd=Math.random().toString(36).slice(2)+ Math.random().toString(36).slice(2);
_phSeq=(_phSeq + 1)%1679616;
return rnd + _phSeq.toString(36)+ "z";
}







var ic=(typeof window !=="undefined"&&window.ic)?window.ic:function(){return "";};

function esc(s){
return String(s==null?"":s)
.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
.replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}
function safeHref(x){
x=String(x==null?"":x).trim();
return /^(https?:\/\/|mailto:|\/)/i.test(x)?x:"";
}





var _brainForRender=null;
function brainPath(){
if(_brainForRender !=null)return _brainForRender;
try{return(typeof currentBrainPath==="function")?currentBrainPath():"";}
catch(e){return "";}
}
function fileUrl(p,brainOverride){
var b=brainOverride==null?brainPath():brainOverride;
return "/files/raw?brain=" + encodeURIComponent(b)+
"&path=" + encodeURIComponent(String(p||"").replace(/^\.?\//,""));
}
function resolveSrc(s){
s=String(s||"").trim();
return /^(https?:|data:|blob:|\/)/i.test(s)?s:fileUrl(s);
}




function ghepDuong(thuMuc,rel){
var manh=String(thuMuc||"").split("/").concat(String(rel||"").split("/"));
var ra=[];
for(var i=0;i < manh.length;i++){
var m=manh[i];
if(!m||m===".")continue;
if(m===".."){if(!ra.length)return null;ra.pop();continue;}
ra.push(m);
}
return ra.length?ra.join("/"):null;
}









function ungVienAnh(src){
var ra=[];
var raw=String(src||"").trim().replace(/^\.\//,"");
if(!raw)return ra;
function them(p){
if(!p)return;
var u=fileUrl(p);
if(ra.indexOf(u)< 0)ra.push(u);
}
if(_thuMucForRender)them(ghepDuong(_thuMucForRender,raw));
them(ghepDuong("",raw));
var ten=raw.split("/").pop();
if(ten)them("attachments/" + ten);
return ra;
}

function isVaultRel(p){
p=String(p==null?"":p).trim();
return !!p&&!/^(https?:|mailto:|data:|blob:|file:|\/)/i.test(p);
}





var FILE_URI_RE= /^file:(?:\/\/[^/\\]*)?(?=[/\\])/i;
function fileUriPath(href){
href=String(href==null?"":href).trim();
if(!FILE_URI_RE.test(href))return null;
var p=decodeVaultPath(href.replace(FILE_URI_RE,"")).replace(/\\/g,"/");
if(/^\/[A-Za-z]:\//.test(p))p=p.slice(1);
return p;
}
function decodeQueryPart(s){
try{return decodeURIComponent(String(s||"").replace(/\+/g," "));}
catch(e){return "";}
}










function decodeVaultPath(s){
s=String(s==null?"":s);
if(!/%[0-9a-f]{2}/i.test(s))return s;
try{return decodeURIComponent(s);}catch(e){return s;}
}
function currentBrainBase(){
var b=String(brainPath()||"").replace(/\\/g,"/").replace(/\/+$/,"");
return b==="brain"?defaultBrainFolder():(b.split("/").pop()||"");
}


function defaultBrainFolder(){
try{
var o=document.querySelector('#graphSource option[value="brain"]');
if(o&&o.dataset&&o.dataset.brainName)return o.dataset.brainName;
}catch(e){}
return "Brain Default";
}
function currentBrainMatches(name){
return String(currentBrainBase()||"").toLowerCase()===String(name||"").toLowerCase();
}



function appFileRef(href){
href=String(href==null?"":href).trim();
var fu=fileUriPath(href);
if(fu !=null){





var base=currentBrainBase();
var idx=base?fu.toLowerCase().indexOf("/" + base.toLowerCase()+ "/"):-1;
if(idx >=0){
var sau=fu.slice(idx + base.length + 2).replace(/^\/+/,"");
return sau?{path:sau,brain:brainPath()}:null;
}
if(/^\/brains\/[^/]+\//i.test(fu))return null;
var rel0=fu.replace(/^[A-Za-z]:/,"").replace(/^\/+/,"");
return rel0?{path:rel0,brain:brainPath()}:null;
}
if(/^https?:\/\//i.test(href)&&typeof window !=="undefined"&&window.location){
try{
var u=new URL(href,window.location.href);
if(u.origin !==window.location.origin)return null;
href=u.pathname + u.search;
}catch(e){return null;}
}
if(/^\/files\/(?:raw|download)(?:\?|$)/i.test(href)){
var q=href.indexOf("?")>=0?href.slice(href.indexOf("?")+ 1):"";
var pm= /(?:^|&)path=([^&]*)/i.exec(q);
if(!pm)return null;
var bm= /(?:^|&)brain=([^&]*)/i.exec(q);
var path=decodeQueryPart(pm[1]).replace(/\\/g,"/").replace(/^\.?\//,"");
return path?{path:path,brain:bm?decodeQueryPart(bm[1]):brainPath()}:null;
}
var direct= /^\/brains\/([^/]+)\/(.+)$/i.exec(href);
if(direct){
var brainName=decodeQueryPart(direct[1]);
var rel=decodeQueryPart(direct[2]).replace(/\\/g,"/").replace(/^\/+/,"");
if(rel&&currentBrainMatches(brainName))return{path:rel,brain:brainPath()};
}
var legacy= /^\/brain\/(.+)$/i.exec(href);
if(legacy&&brainPath()==="brain"){
var legacyRel=decodeQueryPart(legacy[1]).replace(/\\/g,"/").replace(/^\/+/,"");
if(legacyRel)return{path:legacyRel,brain:"brain"};
}
return null;
}
function appFilePath(href){
var ref=appFileRef(href);
return ref?ref.path:"";
}







var LOCAL_ABS_RE= /^(?:~\/|\/(?:Users|home|Volumes|mnt|media|private\/tmp|tmp)\/|[A-Za-z]:\/)/;
function localTarget(s){
s=String(s==null?"":s).trim();
var p=fileUriPath(s);
if(p==null)p=decodeVaultPath(s);
p=p.replace(/\\/g,"/");
if(!LOCAL_ABS_RE.test(p))return null;
if(/[\n<>"|?*]/.test(p.replace(/^[A-Za-z]:/,"")))return null;
if(/(^|\/)\.\.(\/|$)/.test(p))return null;
var base=currentBrainBase();
var idx=base?p.toLowerCase().indexOf("/" + base.toLowerCase()+ "/"):-1;
if(idx >=0){
var rest=p.slice(idx + base.length + 2).replace(/^\/+/,"");
return rest?{vault:rest}:null;
}
return{local:p};
}







var LOCAL_OPEN_KEY="jv_local_open_off";
var _localOpen=null;
function onLoopback(){
try{return /^(?:localhost|127\.0\.0\.1|\[::1\])$/i.test(location.hostname);}catch(e){return false;}
}
function canOpenLocal(){
if(_localOpen !=null)return _localOpen;
if(!onLoopback()){_localOpen=false;return false;}
var off=false;
try{off=localStorage.getItem(LOCAL_OPEN_KEY)==="1";}catch(e){}
_localOpen=!off;
try{
fetch("/files/open-local").then(function(r){return r.ok?r.json():null;}).then(function(j){
if(!j||typeof j.available !=="boolean")return;
_localOpen=j.available;
try{j.available?localStorage.removeItem(LOCAL_OPEN_KEY):localStorage.setItem(LOCAL_OPEN_KEY,"1");}catch(e){}
if(!j.available)plainLocalLinks();
}).catch(function(){});
}catch(e){}
return _localOpen;
}

function plainLocalLinks(){
try{
var list=document.querySelectorAll("a.jv-flocal");
for(var i=0;i < list.length;i++){
var a=list[i],p=a.getAttribute("data-local-path")||"";
if(a.classList.contains("jv-fcode")){
var code=document.createElement("code");
code.textContent=p;
a.parentNode.replaceChild(code,a);
}else{
a.removeAttribute("href");a.removeAttribute("data-local-path");a.removeAttribute("title");
a.classList.remove("jv-flocal");
}
}
}catch(e){}
}


function codeLocalTarget(c){
var t=String(c==null?"":c).trim();
if(t.length > 400||!(/\.[A-Za-z0-9]{1,8}\/?$/.test(t)|| /\/$/.test(t)))return null;
return localTarget(t);
}
function localName(p){
var parts=String(p||"").replace(/\/+$/,"").split("/");
return(parts.pop()||p)+(/\/$/.test(p)?"/":"");
}
function localLinkAttrs(p,extraCls){
var href= /^\//.test(p)?"file://" + encodeURI(p):"#";
return 'href="' + esc(href)+ '" data-local-path="' + esc(p)+ '" class="jv-flocal' +
(extraCls?" " + extraCls:"")+ '" title="' + esc(tw("crender.open_local")+ "\n" + p)+ '"';
}







var DOWNLOAD_EXT_RE= /\.(?:svg|png|jpe?g|gif|webp|bmp|ico|mp4|webm|mov|avi|mkv|m4v|mp3|wav|m4a|ogg|flac|pdf|docx?|xlsx?|pptx?|zip|rar|7z|tar|gz)$/i;
var AUDIO_EXT_RE= /\.(?:mp3|wav|m4a|ogg|oga|opus)$/i;
function isDownloadFile(rawpath){
var clean=String(rawpath||"").split(/[?#]/)[0].replace(/\/+$/,"");
return DOWNLOAD_EXT_RE.test(clean);
}
function vaultDownload(rawpath,extraCls,brainOverride){
var clean=String(rawpath||"").replace(/^\.?\//,"");
return 'href="' + esc(fileUrl(clean,brainOverride)+ "&dl=1")+ '" data-vault-path="' + esc(clean)+
'" class="jv-fdownload' +(extraCls?" " + extraCls:"")+
'" download title="' + esc(tw("crender.dl_file")+ "\n" + clean)+ '"';
}




var EDIT_EXT_RE= /\.(?:md|txt|json|ya?ml|csv|js|ts|py|html?|css|toml|ini|log|sh|bat|xml|svg|env)$/i;
function vaultLoc(rawpath,extraCls){
var clean=String(rawpath||"").replace(/^\.?\//,"");



var tit=EDIT_EXT_RE.test(clean.split(/[?#]/)[0])?tw("crender.open_edit"):tw("crender.open_loc");
return 'href="#open=' + esc(encodeURIComponent(clean))+ '" data-vault-path="' + esc(clean)+
'" class="jv-floc' +(extraCls?" " + extraCls:"")+ '" title="' + esc(tit + "\n" + clean)+ '"';
}
function vaultLink(rawpath,extraCls,brainOverride){
return isDownloadFile(rawpath)
?vaultDownload(rawpath,extraCls,brainOverride)
:vaultLoc(rawpath,extraCls);
}



function codeFilePath(c){
var t=String(c==null?"":c).trim().replace(/\\/g,"/").replace(/^\.?\//,"");
if(fileUriPath(t)!=null){var fr=appFileRef(t);if(!fr)return "";t=fr.path;}
if(t.length < 4||t.length > 240)return "";
if(!isVaultRel(t))return "";
if(/[:<>"|?*\[\]]/.test(t))return "";
if(!/\.[a-z0-9]{1,6}$/i.test(t))return "";
if(!(t.indexOf("/")>=0|| /\.md$/i.test(t)))return "";
if(/(^|\/)\.\.(\/|$)/.test(t))return "";
return t;
}


function wikiLinkHtml(target,alias){
var label=(alias !=null&&alias.trim())?alias.trim():target;
return '<a href="#open=' + esc(encodeURIComponent(target))+ '" data-vault-path="' + esc(target)+ '"' +
(label !==target?' data-wiki-alias="' + esc(label)+ '"':"")+
' class="jv-wikilink" title="' + esc(tw("crender.open_note",{ten:label})+ "\n" + target)+ '">' + esc(label)+ "</a>";
}

function hashId(s){
var h=0x811c9dc5;
for(var i=0;i < s.length;i++){h^=s.charCodeAt(i);h=(h*0x01000193)>>> 0;}
return "a" + h.toString(36);
}


var KW=("await async break case catch class const continue debugger default delete do else " +
"export extends finally for from function if implements import in instanceof interface let " +
"new package private protected public return static super switch this throw try typeof var " +
"void while with yield def elif except lambda nonlocal global pass raise as assert del print " +
"self and or not is None True False func fn fun struct type enum trait impl match where use " +
"mut pub end then local echo require include namespace foreach when unless begin module").split(/\s+/);
var KWSET={};KW.forEach(function(k){KWSET[k]=1;});
var RE_HASH= /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|([A-Za-z_$][A-Za-z0-9_$]*)|([\s\S])/g;
var RE_NOHASH= /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|([A-Za-z_$][A-Za-z0-9_$]*)|([\s\S])/g;
function highlight(code,lang){
lang=(lang||"").toLowerCase();
var useHash= /^(py|python|sh|bash|zsh|shell|yaml|yml|ruby|rb|toml|ini|conf|r|perl|pl|make|makefile|dockerfile|nginx|env|properties|cmake)$/.test(lang)|| /^#!/.test(code);
var re=useHash?RE_HASH:RE_NOHASH;
re.lastIndex=0;
var out="",m;
while((m=re.exec(code))!==null){
if(m[1]!=null)out +='<span class="tok-c">' + esc(m[1])+ "</span>";
else if(m[2]!=null)out +='<span class="tok-s">' + esc(m[2])+ "</span>";
else if(m[3]!=null)out +='<span class="tok-n">' + esc(m[3])+ "</span>";
else if(m[4]!=null)out +=(KWSET[m[4]]?'<span class="tok-k">' + esc(m[4])+ "</span>":esc(m[4]));
else out +=esc(m[5]);
if(re.lastIndex===m.index)re.lastIndex++;
}
return out;
}


var registry={};
var _choTrinhSua=false;
var _thuMucForRender="";
var _anhVForRender="";
function fenceType(lang,code){
lang=(lang||"").trim().toLowerCase();
var head=code.slice(0,400).replace(/^\s+/,"").toLowerCase();
if(lang==="mermaid")return "mermaid";
if(lang==="svg"|| /^<svg[\s>]/.test(head))return "svg";
if(lang==="html"||lang==="xml"|| /^<!doctype html|^<html[\s>]/.test(head))return "html";
var lines=code.split("\n").length;
if(lines >=24||code.length >=800)return "code";
return "";
}
function artTitle(type,lang){
if(type==="html")return tw("crender.art_html");
if(type==="svg")return tw("crender.art_svg");
if(type==="mermaid")return tw("crender.art_mermaid");
return tw("crender.art_code",{lang:(lang||"text").toUpperCase()});
}
function artIcon(type){
return ic(type==="html"?"globe":type==="svg"?"image":type==="mermaid"?"chart-column":"file");
}
function artifactCard(type,lang,code){
var id=hashId(type + "" + code);
registry[id]={type:type,lang:lang,code:code};
var sub=tw("crender.art_lines",{count:code.split("\n").length});
return '<div class="jv-art" role="button" tabindex="0" data-art="' + id + '">' +
'<span class="jv-art-ic">' + artIcon(type)+ "</span>" +
'<span class="jv-art-meta"><span class="jv-art-title">' + esc(artTitle(type,lang))+ "</span>" +
'<span class="jv-art-sub">' + esc(sub)+ "</span></span>" +
'<span class="jv-art-open">' + esc(tw("crender.art_open"))+ ' ▸</span></div>';
}

function codeBlockHtml(lang,code,streaming){
var live=streaming?" code-live":"";
return '<div class="code-wrap' + live + '">' +
'<div class="code-head"><span class="code-lang">' + esc(lang||"text")+ "</span>" +
'<button class="code-copy" type="button">⧉ Copy</button></div>' +
'<pre class="code-block">' + highlight(code,lang)+ "</pre></div>";
}



function dataviewHtml(lang,code){
var title=lang==="tasks"?ic("list-todo")+ " " + esc(tw("crender.dv_tasks")):ic("table-2")+ " Dataview";
return '<div class="jv-dataview" contenteditable="false" data-dv-lang="' + esc(lang)+
'" data-dv-q="' + esc(encodeURIComponent(code))+ '">' +
'<div class="jv-dv-head"><span class="jv-dv-title">' + title + "</span></div>" +
'<div class="jv-dv-body"><span class="jv-dv-wait">' + esc(tw("crender.dv_running"))+ '</span></div></div>';
}
function renderFence(info,code,streaming){
var lang=(info||"").trim().split(/\s+/)[0]||"";
code=code.replace(/\n$/,"");
if(streaming)return codeBlockHtml(lang,code,true);
if(/^(dataview(js)?|tasks)$/i.test(lang))return dataviewHtml(lang.toLowerCase(),code);
var type=fenceType(lang,code);






if(type&&!(_choTrinhSua&&type==="code"))return artifactCard(type,lang,code);
return codeBlockHtml(lang,code,false);
}








function imgGone(el){



try{
var con=String(el.getAttribute("data-jv-thu")||"").split("|").filter(Boolean);
if(con.length){
var ke=con.shift();
if(con.length)el.setAttribute("data-jv-thu",con.join("|"));
else el.removeAttribute("data-jv-thu");

var a=el.parentNode;
if(a&&a.tagName==="A"&&a.className==="jv-img-link")a.setAttribute("href",ke);
el.setAttribute("src",ke);
return;
}
}catch(e){}
var box=document.createElement("span");
box.className="chat-img-gone";
var ten="";
try{
var src=String(el.getAttribute("src")||"");
var m=src.match(/[?&]path=([^&]*)/);
ten=m?decodeQueryPart(m[1]).split("/").pop():src.split("/").pop();
}catch(e){ten="";}
box.textContent=ten?tw("crender.img_gone_ten",{ten:ten}):tw("crender.img_gone");
box.title=tw("crender.img_gone_hint");
el.replaceWith(box);
}




function phienBanAnh(u){
return(_anhVForRender&& /^\/files\/raw\?/.test(u))?u + "&v=" + encodeURIComponent(_anhVForRender):u;
}


function imageSize(s){
s=String(s==null?"":s).trim();
if(!s)return null;
var m= /^(\d{1,5})(?:x(\d{1,5}))?$/i.exec(s);
if(m)return{w:+m[1],h:m[2]?+m[2]:0};
return{alias:s};
}



function imgHtml(u,alt,rawpath,duPhong,attrs){
u=phienBanAnh(u);
attrs=attrs||{};
var con=(duPhong||[]).map(phienBanAnh).filter(function(x){return x&&x !==u;});
var isVault=!!(rawpath&&isVaultRel(rawpath));
var extra="";
if(isVault)extra +=' data-vault-path="' + esc(String(rawpath).replace(/^\.?\//,""))+ '"';
if(attrs.wiki)extra +=' data-img-wiki="1"';
if(attrs.size&&attrs.size.w){
var sizeAttr=attrs.size.w +(attrs.size.h?"x" + attrs.size.h:"");
extra +=' data-img-size="' + esc(sizeAttr)+ '" style="width:' + attrs.size.w + "px" +
(attrs.size.h?";height:" + attrs.size.h + "px":"")+ '"';
}else if(attrs.size&&attrs.size.alias){
extra +=' data-img-alias="' + esc(attrs.size.alias)+ '"';
}
var img='<img class="chat-img" src="' + esc(u)+ '" alt="' + esc(alt||"")+ '"' + extra +
(con.length?' data-jv-thu="' + esc(con.join("|"))+ '"':"")+
' loading="lazy" onerror="jvImgGone(this)">';






var h=safeHref(rawpath&&isVaultRel(rawpath)?u:u);
if(!h)return img;
var vp=(rawpath&&isVaultRel(rawpath))
?' data-vault-path="' + esc(String(rawpath).replace(/^\.?\//,""))+ '"':"";
return '<a class="jv-img-link" href="' + esc(h)+ '"' + vp +
' target="_blank" rel="noopener" title="' + esc(tw("chat.att_zoom"))+ '">' + img + "</a>";
}










var FRONTMATTER_RE= /^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;
function frontmatterHtml(block){
var than=String(block)
.replace(/^\uFEFF?---[ \t]*\r?\n/,"")
.replace(/\r?\n---[ \t]*\r?\n?$/,"");
return '<div class="jv-fm" contenteditable="false" data-fm="' + esc(encodeURIComponent(block))+ '">' +
'<div class="jv-fm-head">' + ic("tag")+ " " + esc(tw("crender.fm_title"))+ "</div>" +
'<pre class="jv-fm-body">' + esc(than)+ "</pre></div>";
}
function tableHtml(tbl){
var rows=tbl.trim().split("\n").filter(function(r){return r.trim();});
var cells=function(r){return r.replace(/^\||\|$/g,"").split("|").map(function(c){return c.trim();});};
var head=cells(rows[0]);
var aligns=rows[1]?cells(rows[1]).map(function(c){
if(/^:-+:$/.test(c))return "center";
if(/^-+:$/.test(c))return "right";
return "";
}):[];
var alAttr=function(i){return aligns[i]?' style="text-align:' + aligns[i]+ '"':"";};
var body=rows.slice(2).map(cells);
var th=head.map(function(c,i){return "<th" + alAttr(i)+ ">" + inline(c)+ "</th>";}).join("");
var trs=body.map(function(r){
return "<tr>" + r.map(function(c,i){return "<td" + alAttr(i)+ ">" + inline(c)+ "</td>";}).join("")+ "</tr>";
}).join("");








return '<div class="md-tablewrap"><table class="md-table"><thead><tr>' + th +
"</tr></thead><tbody>" + trs + "</tbody></table></div>";
}


function inline(s){
s=esc(s);
s=s.replace(/\*\*([^*]+)\*\*/g,"<strong>$1</strong>")
.replace(/(^|[^*])\*([^*\n]+)\*/g,"$1<em>$2</em>")
.replace(/~~([^~]+)~~/g,"<del>$1</del>")
.replace(/\b_([^_\n]+)_\b/g,"<em>$1</em>")
.replace(/\n/g,"<br>");








return s.replace(/\\([\\`*_{}\[\]()#+\-.!>~|])/g,"$1");
}


function isListLine(s){return /^(\s*)([-*+]|\d+[.)])\s+/.test(s);}
function buildList(lines){
var items=[];
for(var k=0;k < lines.length;k++){
var m= /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[k]);
if(m){
var indent=m[1].replace(/\t/g,"    ").length;
var ordered= /\d/.test(m[2]);
var content=m[3],chk=null;
var cm= /^\[([ xX])\]\s+(.*)$/.exec(content);
if(cm){chk= /[xX]/.test(cm[1]);content=cm[2];}
items.push({indent:indent,ordered:ordered,checked:chk,lines:[content],children:[]});
}else if(items.length){
items[items.length - 1].lines.push(lines[k].trim());
}
}
var root={children:[],indent:-1},stack=[root];
items.forEach(function(it){
while(stack.length > 1&&it.indent <=stack[stack.length - 1].indent)stack.pop();
stack[stack.length - 1].children.push(it);
stack.push(it);
});
return renderList(root.children);
}
function renderList(items){
if(!items.length)return "";
var tag=items[0].ordered?"ol":"ul";
var html="<" + tag + ">";
items.forEach(function(it){
var box=it.checked==null?"":
'<input type="checkbox" class="md-cb" contenteditable="false"' +(it.checked?" checked":"")+ "> ";
var cls=it.checked==null?"":' class="task-item"';
html +="<li" + cls + ">" + box + inline(it.lines.join(" "))+
(it.children.length?renderList(it.children):"")+ "</li>";
});
return html + "</" + tag + ">";
}
function blockParse(text){
var lines=text.split("\n"),out=[],i=0,n=lines.length,para=[];
function flushPara(){if(para.length){out.push("<p>" + inline(para.join("\n"))+ "</p>");para=[];}}
var BLOCK_ONLY=new RegExp("^\\s*" + OPEN + _phTag + "\\d+" + CLOSE + "\\s*$");
while(i < n){
var line=lines[i];
if(/^\s*$/.test(line)){flushPara();i++;continue;}
if(BLOCK_ONLY.test(line)){flushPara();out.push(line.trim());i++;continue;}
var h= /^(#{1,6})\s+(.*)$/.exec(line);
if(h){flushPara();var lv=h[1].length;out.push("<h" + lv + ">" + inline(h[2].trim())+ "</h" + lv + ">");i++;continue;}
if(/^\s*([-*_])\s*(?:\1\s*){2,}$/.test(line)){flushPara();out.push("<hr>");i++;continue;}
if(/^\s*>\s?/.test(line)){
flushPara();
var q=[];
while(i < n&& /^\s*>\s?/.test(lines[i])){q.push(lines[i].replace(/^\s*>\s?/,""));i++;}
out.push("<blockquote>" + blockParse(q.join("\n"))+ "</blockquote>");
continue;
}
if(isListLine(line)){
flushPara();
var block=[];
while(i < n){
if(isListLine(lines[i])|| /^\s+\S/.test(lines[i])){block.push(lines[i]);i++;continue;}
if(/^\s*$/.test(lines[i])&&i + 1 < n&&(isListLine(lines[i + 1])|| /^\s+\S/.test(lines[i + 1]))){i++;continue;}
break;
}
out.push(buildList(block));
continue;
}
para.push(line);i++;
}
flushPara();
return out.join("\n");
}









function mdToHtml(raw,brain,opts){
var truoc=_brainForRender,truocTS=_choTrinhSua,truocTM=_thuMucForRender,truocAV=_anhVForRender;
_anhVForRender=String((opts&&opts.anhV)||"");
_brainForRender=(brain==null||brain==="")?null:String(brain);
_choTrinhSua=!!(opts&&opts.trinhSua);


_thuMucForRender=String((opts&&opts.thuMuc)||"").replace(/^\.?\//,"").replace(/\/+$/,"");
try{return _mdToHtmlThan(raw);}
finally{_brainForRender=truoc;_choTrinhSua=truocTS;_thuMucForRender=truocTM;_anhVForRender=truocAV;}
}















var _ST_STRUCT= /^(\s*([-*+]|\d+[.)])\s|\s{2,}\S|\t|\s*\||\s*>|\s*-{3,}\s*$|\s*<!--)/;



function _fenceAfter(line,fence){
var pos=0,touched=false;
for(;;){
var at=line.indexOf("```",pos);
if(at===-1)return[fence,touched||fence];
touched=true;
if(!fence)return[true,true];
fence=false;
pos=at + 3;
}
}
function streamCut(text,from){
text=String(text==null?"":text);
var n=text.length,i=Math.max(0,from|0),cut=i;
if(i===0&& /^\uFEFF?---[ \t]*\r?\n/.test(text)){
var fm=FRONTMATTER_RE.exec(text);
if(!fm||fm[0].charAt(fm[0].length - 1)!=="\n")return 0;
i=fm[0].length;
}
var fence=false,comment=false,blank=false,prevPlain=false,seen=false;
while(i < n){
var nl=text.indexOf("\n",i);
if(nl===-1)break;
var line=text.slice(i,nl),start=i;
i=nl + 1;
var wasFence=fence;
var fa=_fenceAfter(line,fence);
fence=fa[0];
if(wasFence){
prevPlain=false;blank=false;seen=true;
continue;
}
if(comment){
fence=false;
if(line.indexOf("-->")!==-1)comment=false;
prevPlain=false;blank=false;seen=true;
continue;
}
if(!line.trim()){blank=true;continue;}
var plain=!fa[1]&&!_ST_STRUCT.test(line);
if(plain&&blank&&prevPlain&&seen)cut=start;
if(!fence){
var oc=line.lastIndexOf("<!--");
if(oc !==-1&&line.indexOf("-->",oc)===-1){comment=true;plain=false;}
}
prevPlain=plain;blank=false;seen=true;
}
return cut;
}

function visibleMarkdown(raw){
raw=String(raw==null?"":raw);

return raw.replace(/<!--[\s\S]*?-->/g,"").replace(/<!--[\s\S]*$/,"");
}

function _mdToHtmlThan(raw){
var ph=[];
var tag=_phTag=newPlaceholderTag();
function put(html){ph.push(html);return OPEN + tag +(ph.length - 1)+ CLOSE;}
raw=String(raw==null?"":raw).replace(SENTINEL_RE,"");

if(typeof window !=="undefined"&&window.JavisCard)raw=window.JavisCard.replaceIn(raw,put);
raw=visibleMarkdown(raw);



raw=raw.replace(FRONTMATTER_RE,function(m){return put(frontmatterHtml(m))+ "\n";});

raw=raw.replace(/```([^\n]*)\n([\s\S]*?)```/g,function(_m,info,code){
return "\n" + put(renderFence(info,code,false))+ "\n";
});

raw=raw.replace(/```([^\n]*)\n([\s\S]*)$/,function(_m,info,code){
return "\n" + put(renderFence(info,code,true))+ "\n";
});


raw=raw.replace(/`([^`\n]+)`/g,function(_m,c){
var code="<code>" + esc(c)+ "</code>";

var lt=codeLocalTarget(c);
if(lt&&lt.local&&canOpenLocal())return put("<a " + localLinkAttrs(lt.local,"jv-fcode")+ "><code>" + esc(localName(lt.local))+ "</code></a>");
if(lt&&lt.vault)return put("<a " + vaultLink(lt.vault,"jv-fcode")+ ">" + code + "</a>");
var p=codeFilePath(c);
if(p)return put("<a " + vaultLink(p,"jv-fcode")+ ">" + code + "</a>");
return put(code);
});

raw=raw.replace(/!\[\[([^\]|]+?)(?:\|([^\]]*))?\]\]/g,function(_m,name,after){
name=name.trim();
var uvW=ungVienAnh(name);
var size=imageSize(after);
return put(imgHtml(uvW[0]||resolveSrc(name),(size&&size.alias)||name,name,uvW.slice(1),
{wiki:true,size:size}));
});

raw=raw.replace(/\[\[([^\[\]\n|]+?)(?:\|([^\[\]\n]*))?\]\]/g,function(_m,target,alias){
return put(wikiLinkHtml(target.trim(),alias));
});


raw=raw.replace(/!\[([^\]]*)\]\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g,function(_m,alt,src){
src=src.replace(/\s+(["']).*\1\s*$/,"").trim();
if(fileUriPath(src)!=null){
var iref=appFileRef(src);
if(iref)return put(imgHtml(fileUrl(iref.path,iref.brain),alt,iref.path));
}
if(isVaultRel(src)){
src=decodeVaultPath(src);
var uv=ungVienAnh(src);
if(uv.length)return put(imgHtml(uv[0],alt,src,uv.slice(1)));
}
return put(imgHtml(resolveSrc(src),alt,src));
});



function chuLink(t){
return esc(t).replace(/\*\*([^*]+?)\*\*/g,"<strong>$1</strong>").replace(/__([^_]+?)__/g,"<strong>$1</strong>")
.replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g,"$1<em>$2</em>");
}

raw=raw.replace(/\[([^\]]+)\]\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g,function(_m,t,href){
href=href.replace(/\s+(["']).*\1\s*$/,"").trim();
if(/^<.*>$/.test(href))href=href.slice(1,-1).trim();
var lt=localTarget(href);
if(lt&&lt.local&&canOpenLocal())return put('<a ' + localLinkAttrs(lt.local)+ ">" + chuLink(t)+ "</a>");
if(lt&&lt.vault)return put('<a ' + vaultLink(lt.vault)+ ">" + chuLink(t)+ "</a>");
var appRef=appFileRef(href);
if(appRef)return put('<a ' + vaultLink(appRef.path,"",appRef.brain)+ ">" + chuLink(t)+ "</a>");


var fu=fileUriPath(href);
if(fu !=null)return put('<a ' + vaultLink(fu.replace(/^\/+/,""))+ ">" + chuLink(t)+ "</a>");



if(/^#cs=/.test(href)){
var spec=href.slice(4);



try{spec=decodeURIComponent(spec);}catch(err){}
return put('<a class="jv-cs" href="' + esc(href)+ '" title="' + esc(href)+ '" data-cs="' + esc(spec)+ '">' + chuLink(t)+ "</a>");
}
if(/^(https?:|mailto:)/i.test(href))return put('<a href="' + esc(href)+ '" title="' + esc(href)+ '" target="_blank" rel="noopener">' + chuLink(t)+ "</a>");


if(isVaultRel(href)){
var vp=decodeVaultPath(href);
var lk='<a ' + vaultLink(vp)+ ">" + chuLink(t)+ "</a>";

if(AUDIO_EXT_RE.test(vp.split(/[?#]/)[0])){
lk='<audio class="jv-audio" controls preload="none" src="' + esc(fileUrl(vp.replace(/^\.?\//,"")))+ '"></audio> ' + lk;
}
return put(lk);
}
var resolved=resolveSrc(href);
return put('<a href="' + esc(resolved)+ '" title="' + esc(resolved)+ '" target="_blank" rel="noopener">' + chuLink(t)+ "</a>");
});


raw=raw.replace(new RegExp("(^|[^\\]\"'=/])(\\bhttps?:\\/\\/[^\\s<>()\\[\\]" + OPEN + CLOSE + "]+)","g"),function(_m,pre,url){
var trail="",tm= /[.,;:!?)\]}'"]+$/.exec(url);
if(tm){trail=tm[0];url=url.slice(0,url.length - trail.length);}
return pre + put('<a href="' + esc(url)+ '" title="' + esc(url)+ '" target="_blank" rel="noopener">' + esc(url)+ "</a>")+ trail;
});

raw=raw.replace(/(^\|.+\|[ \t]*\n\|[ \t:|-]+\|[ \t]*\n(?:\|.*\|[ \t]*\n?)*)/gm,function(tbl){
return "\n" + put(tableHtml(tbl))+ "\n";
});


var html=blockParse(raw);


var reIns=new RegExp(OPEN + tag + "(\\d+)" + CLOSE,"g");
var reHas=new RegExp(OPEN + tag + "\\d+" + CLOSE);
for(var pass=0;pass < 6&&reHas.test(html);pass++){
html=html.replace(reIns,function(_m,idx){return ph[+idx]!=null?ph[+idx]:"";});
}
return html;
}








var panel=null,elTitle=null,elBody=null,elSub=null,curArt=null,curTab="preview";
function buildPanel(){
if(panel)return panel;
panel=document.createElement("div");
panel.className="jv-artpanel";
panel.innerHTML=
'<div class="jv-ap-box" role="dialog" aria-modal="true">' +
'<div class="jv-ap-head">' +
'<span class="jv-ap-meta">' +
'<span class="jv-ap-title">Artifact</span>' +
'<span class="jv-ap-sub"></span>' +
"</span>" +
'<span class="jv-ap-tabs">' +
'<button class="jv-ap-tab active" data-tab="preview">' + esc(tw("crender.ap_preview"))+ "</button>" +
'<button class="jv-ap-tab" data-tab="code">' + esc(tw("crender.ap_source"))+ "</button>" +
"</span>" +
'<span class="jv-ap-actions">' +
'<button class="jv-ap-btn" data-act="copy" title="' + esc(tw("crender.ap_copy"))+ '">' + ic("copy")+ "</button>" +
'<button class="jv-ap-btn" data-act="download" title="' + esc(tw("common.download"))+ '">' + ic("download")+ "</button>" +
'<button class="jv-ap-btn jv-ap-close" data-act="close" title="' + esc(tw("crender.close_esc"))+ '">' + ic("x")+ '</button>' +
"</span>" +
"</div>" +
'<div class="jv-ap-body"></div>' +


'<div class="jv-ap-foot">' + esc(tw("crender.ap_edit_hint"))+ "</div>" +
"</div>";
document.body.appendChild(panel);
elTitle=panel.querySelector(".jv-ap-title");
elSub=panel.querySelector(".jv-ap-sub");
elBody=panel.querySelector(".jv-ap-body");
panel.addEventListener("click",onPanelClick);
return panel;
}
function syncTabs(){
if(!panel)return;
panel.querySelectorAll(".jv-ap-tab").forEach(function(b){
b.classList.toggle("active",b.dataset.tab===curTab);
});


panel.classList.toggle("jv-ap-oncode",
curTab==="code"||(curArt&&curArt.type==="code"));
}
function openArtifact(id){
var art=registry[id];
if(!art)return;
buildPanel();


curArt={type:art.type,lang:art.lang,code:art.code};
elTitle.textContent=artTitle(art.type,art.lang);


if(elSub)elSub.textContent=tw("crender.art_lines_n",{count:art.code.split("\n").length});
var hasPreview=art.type !=="code";
panel.classList.toggle("no-preview",!hasPreview);
curTab=hasPreview?"preview":"code";
syncTabs();
renderTab();
panel.classList.add("open");
document.body.classList.add("jv-artpanel-open");
var x=panel.querySelector(".jv-ap-close");
if(x)x.focus();
}
function closePanel(){
if(!panel)return;
panel.classList.remove("open");
document.body.classList.remove("jv-artpanel-open");
dropZoom();
if(elBody)elBody.innerHTML="";
curArt=null;
}
function frame(sandbox,srcdoc){
var f=document.createElement("iframe");
f.className="jv-ap-frame";
f.setAttribute("sandbox",sandbox);
f.setAttribute("referrerpolicy","no-referrer");
f.srcdoc=srcdoc;
return f;
}
function renderTab(){
var art=curArt;if(!art||!elBody)return;
dropZoom();
if(curTab==="code"||art.type==="code"){




elBody.innerHTML='<pre class="jv-ap-code code-block" spellcheck="false">' +
highlight(art.code,art.lang)+ "</pre>";
var pre=elBody.firstChild;
pre.setAttribute("contenteditable","plaintext-only");
if(pre.contentEditable !=="plaintext-only")pre.setAttribute("contenteditable","true");
pre.addEventListener("input",function(){
if(curArt===art){
art.code=pre.textContent;
if(elSub)elSub.textContent=tw("crender.art_lines_n",{count:art.code.split("\n").length});
}
});
return;
}
if(art.type==="html"){
elBody.innerHTML="";
elBody.appendChild(frame("allow-scripts allow-forms allow-popups allow-modals",art.code));
return;
}
if(art.type==="svg"){


elBody.innerHTML='<div class="jv-ap-svg"></div>';
var box=elBody.firstChild;
var img=document.createElement("img");
img.alt="";
img.draggable=false;
var nat=svgCodeSize(art.code);
try{img.src=URL.createObjectURL(new Blob([art.code],{type:"image/svg+xml"}));}catch(e){return;}
box.appendChild(img);
img.onload=function(){
try{URL.revokeObjectURL(img.src);}catch(e){}
if(curArt !==art)return;
if(!nat)nat={w:img.naturalWidth||800,h:img.naturalHeight||600};
zoomOn(box,img,nat);
};
return;
}
if(art.type==="mermaid"){
elBody.innerHTML='<div class="jv-ap-mermaid">' + esc(tw("crender.mm_drawing"))+ "</div>";
renderMermaid(art.code,elBody.querySelector(".jv-ap-mermaid"),function(host){
var svg=host.querySelector("svg");
if(svg&&curArt===art&&window.JavisPanZoom)zoomOn(host,svg,window.JavisPanZoom.svgSize(svg));
});
return;
}
}

var curPz=null;
function zoomOn(box,content,nat){
dropZoom();
if(window.JavisPanZoom)curPz=window.JavisPanZoom.attach(box,content,nat);
}
function dropZoom(){if(curPz){try{curPz.destroy();}catch(e){}curPz=null;}}

function svgCodeSize(code){
try{
var svg=new DOMParser().parseFromString(code,"image/svg+xml").documentElement;
var vb=(svg.getAttribute("viewBox")||"").trim().split(/[\s,]+/).map(Number);
if(vb.length===4&&vb[2]> 0&&vb[3]> 0)return{w:vb[2],h:vb[3]};
var w=parseFloat(svg.getAttribute("width")),h=parseFloat(svg.getAttribute("height"));
if(w > 0&&h > 0)return{w:w,h:h};
}catch(e){}
return null;
}
function onPanelClick(e){


if(e.target===panel){closePanel();return;}
var t=e.target.closest?e.target.closest("[data-tab],[data-act]"):null;
if(!t)return;
if(t.dataset.tab){curTab=t.dataset.tab;syncTabs();renderTab();return;}
var act=t.dataset.act;
if(act==="close")closePanel();
else if(act==="copy"&&curArt)copyText(curArt.code,t);
else if(act==="download"&&curArt)downloadArt(curArt);
}
function copyText(text,btn){
copyPlain(text).then(function(){



if(btn){var o=btn.innerHTML;btn.innerHTML=ic("check",{cls:"ic-ok"});setTimeout(function(){btn.innerHTML=o;},1000);}
});
}


function copyPlain(text){
if(typeof window !=="undefined"&&window.JavisActs&&window.JavisActs.copy)return window.JavisActs.copy(text);
var ta=document.createElement("textarea");
ta.value=text;ta.style.cssText="position:fixed;opacity:0";
document.body.appendChild(ta);ta.select();
try{document.execCommand("copy");}catch(e){}
ta.remove();
return Promise.resolve(true);
}
function flashCodeCopied(btn,label){
var old=btn.textContent;
btn.innerHTML=ic("check",{cls:"ic-ok"})+ " " + tw("app.copied");
setTimeout(function(){btn.textContent=label||old;},1200);
}
function extFor(art){
if(art.type==="html")return "html";
if(art.type==="svg")return "svg";
if(art.type==="mermaid")return "mmd";
var map={javascript:"js",js:"js",typescript:"ts",ts:"ts",python:"py",py:"py",
json:"json",css:"css",bash:"sh",sh:"sh",java:"java",go:"go",rust:"rs",
c:"c",cpp:"cpp",html:"html",sql:"sql",yaml:"yml",yml:"yml",md:"md"};
return map[(art.lang||"").toLowerCase()]||"txt";
}
function downloadArt(art){
var blob=new Blob([art.code],{type:"text/plain;charset=utf-8"});
var url=URL.createObjectURL(blob);
var a=document.createElement("a");
a.href=url;a.download="artifact-" + hashId(art.code).slice(1,7)+ "." + extFor(art);
document.body.appendChild(a);a.click();
setTimeout(function(){URL.revokeObjectURL(url);a.remove();},400);
}


var mmState=0,mmQueue=[],mmSeq=0;
function loadMermaid(cb){
if(mmState===2)return cb(true);
if(mmState===3)return cb(false);
mmQueue.push(cb);
if(mmState===1)return;
mmState=1;
var s=document.createElement("script");
s.src="https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js";
s.onload=function(){
try{window.mermaid.initialize({startOnLoad:false,theme:"dark",securityLevel:"strict"});}catch(e){}
mmState=2;var q=mmQueue;mmQueue=[];q.forEach(function(c){c(true);});
};
s.onerror=function(){mmState=3;var q=mmQueue;mmQueue=[];q.forEach(function(c){c(false);});};
document.head.appendChild(s);
}
function renderMermaid(code,host,done){
if(!host)return;
loadMermaid(function(ok){
if(!ok||!window.mermaid){
host.innerHTML='<div class="jv-ap-note">' + esc(tw("crender.mm_offline"))+ "</div>" +
'<pre class="code-block">' + esc(code)+ "</pre>";
return;
}
var id="jvmm" +(++mmSeq);
try{
window.mermaid.render(id,code).then(function(res){host.innerHTML=res.svg;if(done)done(host);})
.catch(function(){host.innerHTML='<div class="jv-ap-note">' + esc(tw("crender.mm_bad"))+ '</div><pre class="code-block">' + esc(code)+ "</pre>";});
}catch(e){
host.innerHTML='<div class="jv-ap-note">' + esc(tw("crender.mm_bad"))+ '</div><pre class="code-block">' + esc(code)+ "</pre>";
}
});
}





var wkHome=null;
var wkCache={};
function wkNoAccent(s){
s=String(s==null?"":s);
try{s=s.normalize("NFD").replace(/[̀-ͯ]/g,"");}catch(e){}
return s.replace(/[\u0111\u0110]/g,"d").toLowerCase();
}
function wkGetHome(b){
if(wkHome&&wkHome.b===b)return Promise.resolve(wkHome.v);
return fetch("/files/list?brain=" + encodeURIComponent(b))
.then(function(r){return r.ok?r.json():{};})
.then(function(d){var h=(d&&d.home)||"";wkHome={b:b,v:h};return h;})
.catch(function(){return "";});
}

var WK_EXT= /\.(md|markdown|txt|json|ya?ml|csv|pdf|png|jpe?g|gif|webp|bmp|svg|html?|css|js|ts|py|xlsx?|docx?|pptx?|mp[34]|wav|zip)$/i;
function wkResolve(target){
var b=brainPath();
var t=String(target||"").split("#")[0].trim().replace(/\\/g,"/").replace(/^\.?\//,"").replace(/\/+$/,"");
if(!t)return Promise.resolve(null);
var key=b + "|" + wkNoAccent(t);
if(wkCache[key])return Promise.resolve(wkCache[key]);
var hasExt=WK_EXT.test(t);
var want=wkNoAccent(t +(hasExt?"":".md"));
var base=t.split("/").pop();
var q=hasExt?base.replace(WK_EXT,""):base;
return Promise.all([
wkGetHome(b),
fetch("/files/search?brain=" + encodeURIComponent(b)+ "&q=" + encodeURIComponent(q)+ "&limit=200")
.then(function(r){return r.ok?r.json():{};}).catch(function(){return{};}),
]).then(function(rs){
var home=rs[0]||"";
var items=(rs[1]&&rs[1].items)||[];
var wantBase=wkNoAccent(q);
var best=null,bestScore=-1;
items.forEach(function(it){
if(!it||!it.path)return;
var ceil=String(it.path).replace(/\\/g,"/");
var rel=(home&&ceil.indexOf(home + "/")===0)?ceil.slice(home.length + 1):ceil;
var n=wkNoAccent(rel);
var stem=wkNoAccent(String(it.name||"").replace(/\.[a-z0-9]+$/i,""));
var score=-1;
if(n===want||n.slice(-(want.length + 1))==="/" + want)score=3;
else if(stem===wantBase)score=2;
if(score < 0)return;
if((it.ext||"").toLowerCase()===".md")score +=0.5;
if(score > bestScore||(score===bestScore&&best&&rel.length < best.rel.length)){
best={ceil:ceil,rel:rel,name:it.name,ext:it.ext};bestScore=score;
}
});
if(best)wkCache[key]=best;
return best;
});
}
function openWikilink(wl){
if(wl.classList.contains("jv-wl-busy"))return;
var tgt=wl.getAttribute("data-vault-path")||"";
if(!tgt)return;
wl.classList.add("jv-wl-busy");




wkResolve(tgt).then(function(hit){
wl.classList.remove("jv-wl-busy");
if(!hit){
wl.classList.add("jv-wl-miss");
wl.title=tw("crender.wl_miss");
setTimeout(function(){wl.classList.remove("jv-wl-miss");},1500);
return;
}
moFileVault(hit.rel);
}).catch(function(){
wl.classList.remove("jv-wl-busy");
wl.classList.add("jv-wl-miss");
wl.title=tw("crender.wl_err");
setTimeout(function(){wl.classList.remove("jv-wl-miss");},1500);
});
}















function trongTrinhSua(node){
return !!(node&&node.closest&&
node.closest('[contenteditable="true"], .jvfe-modal, .note-editor'));
}

function moFileVault(rel){



if(typeof window.JavisOpenVaultPath==="function"){window.JavisOpenVaultPath(rel);return;}

var hep=false;
try{hep=window.matchMedia("(max-width: 860px)").matches;}catch(e){}
if(!hep&&typeof window.JavisOpenNote==="function"){window.JavisOpenNote(rel);return;}
if(typeof window.JavisEditFile==="function"){window.JavisEditFile(rel);return;}
if(typeof window.JavisOpenFiles==="function")window.JavisOpenFiles(rel);
}



function laIOS(){
try{
var ua=navigator.userAgent||"";
return /iP(hone|ad|od)/.test(ua)||(navigator.platform==="MacIntel"&&(navigator.maxTouchPoints||0)> 1);
}catch(e){return false;}
}
var DUOI_ANH_RE= /\.(?:png|jpe?g|gif|webp|bmp|svg|heic)$/i;
var DUOI_PDF_RE= /\.pdf$/i;
var DUOI_XEM_RE= /\.(?:png|jpe?g|gif|webp|bmp|svg|heic|pdf|mp4|mov|m4v|webm|mp3|m4a|wav|aac|txt)$/i;

var _localToastTimer=0;
function localToast(text,isError){
if(typeof document==="undefined")return;
var old=document.getElementById("jvLocalToast");
if(old)old.remove();
clearTimeout(_localToastTimer);
var n=document.createElement("div");
n.id="jvLocalToast";
n.className="mp-toast";
n.setAttribute("role",isError?"alert":"status");
if(isError)n.style.background="var(--danger, #b42318)";
n.textContent=String(text||"");
document.body.appendChild(n);
_localToastTimer=setTimeout(function(){n.remove();},isError?5000:2500);
}

function openLocalFile(p){
var fd=new FormData();
fd.append("path",p);
fd.append("brain",brainPath()||"brain");
fetch("/files/open-local",{method:"POST",body:fd}).then(function(r){
return r.json().catch(function(){return{};}).then(function(j){return{ok:r.ok,j:j};});
}).then(function(res){
if(!res.ok){localToast((res.j&&res.j.error)||tw("crender.open_local_fail"),true);return;}
localToast(tw(res.j.action==="reveal"?"crender.revealed_local":"crender.opened_local",{name:localName(p)}));
}).catch(function(){localToast(tw("crender.open_local_fail"),true);});
}


function laLinkTaiFile(a){
if(a.hasAttribute("download"))return true;
var href=a.getAttribute("href")||"";
if(/^(blob|data):/i.test(href))return false;
try{
var u=new URL(href,window.location.href);
if(u.origin !==window.location.origin)return false;
return /^\/(?:files\/(?:raw|zip|download)|upload\/raw)(?:\/|$)/i.test(u.pathname);
}catch(e){return false;}
}


function chiaSeBlob(href,ten){
try{
fetch(href).then(function(r){return r.blob();}).then(function(b){
var f=new File([b],ten||"file",{type:b.type||"application/octet-stream"});
if(navigator.canShare&&navigator.canShare({files:[f]}))return navigator.share({files:[f]});
throw new Error("no-share");
}).catch(function(err){
if(err&&err.name==="AbortError")return;
try{alert(tw("crender.ios_dl_fail"));}catch(e2){}
});
}catch(e){}
}





var _lb=null,_lbUrl="",_lbTen="",_lbDayLichSu=false;



var _lbDs=[],_lbI=0,_lbChuyen=null;

function lightboxPinchStep(state,from,to){
var scale=Math.max(1,Math.min(4,state.scale*to.distance / from.distance));
var ratio=scale / state.scale;
return{scale:scale,
x:to.x -(from.x - state.x)*ratio,
y:to.y -(from.y - state.y)*ratio};
}


var LB_LINKS="a.jv-img-link, a.ht-anh";

function lightboxGalleryStep(n,i,buoc){
if(!(n > 1))return 0;
return Math.max(0,Math.min(n - 1,(Number(i)||0)+(buoc < 0?-1:buoc > 0?1:0)));
}


function lightboxSwipe(dx,dy){
if(Math.abs(dx)< 50||Math.abs(dx)< Math.abs(dy)*1.5)return 0;
return dx < 0?1:-1;
}

function lightboxClampPan(state,size){
var maxX=Math.max(0,(size.imageWidth*state.scale - size.viewportWidth) / 2);
var maxY=Math.max(0,(size.imageHeight*state.scale - size.viewportHeight) / 2);
return{scale:state.scale,
x:Math.max(-maxX,Math.min(maxX,state.x)),
y:Math.max(-maxY,Math.min(maxY,state.y))};
}






var _lbTep=null;
function _lbDuoi(mime){
var m= /^image\/(png|jpe?g|gif|webp|heic|bmp)/i.exec(mime||"");
return m?"." + m[1].toLowerCase().replace("jpeg","jpg"):"";
}
function _lbTenTep(ten,mime){
ten=String(ten||"").split("?")[0]||"anh";
return /\.[a-z0-9]{2,5}$/i.test(ten)?ten:ten +(_lbDuoi(mime)||".jpg");
}
function _lbChuanBiTep(url,ten){
_lbTep=null;
if(!url||!laIOS()||typeof fetch !=="function"||typeof File !=="function"||!navigator.canShare)return;
try{
fetch(url,{credentials:"same-origin"}).then(function(r){
if(!r.ok)throw new Error("http " + r.status);
return r.blob();
}).then(function(b){
if(_lbUrl !==url||!b||!b.size)return;
var f=new File([b],_lbTenTep(ten,b.type),{type:b.type||"image/jpeg"});
if(navigator.canShare({files:[f]}))_lbTep={url:url,file:f};
}).catch(function(){});
}catch(e){}
}
function _lbTaiVe(){
if(!_lbUrl)return;
if(laIOS()&&_lbTep&&_lbTep.url===_lbUrl&&navigator.share){
var tep=_lbTep.file,xem=_lbUrl;
navigator.share({files:[tep]}).catch(function(err){
if(err&&err.name==="AbortError")return;
window.open(xem,"_blank");
});
return;
}
var a=document.createElement("a");


a.href= /\/(files|upload)\/raw\?/.test(_lbUrl)?_lbUrl + "&dl=1":_lbUrl;
a.download=_lbTen||"";
a.rel="noopener";
document.body.appendChild(a);
a.click();
a.remove();
}




function _goLopPhu(){
if(!_lb)return;
_lb.remove();_lb=null;_lbUrl="";_lbTen="";_lbDs=[];_lbI=0;_lbChuyen=null;_lbTep=null;
document.body.classList.remove("jv-lb-open");
}
function dongLightbox(){
if(!_lb)return;
_goLopPhu();



if(_lbDayLichSu){
_lbDayLichSu=false;
try{history.back();}catch(e){}
}
}

function lbMuc(a){
var img=a.querySelector?a.querySelector("img"):null;
var href=a.getAttribute("href")||(img&&img.src)||"";
if(a.classList&&a.classList.contains("ht-anh")){
return{url:href,ten:window.JavisHtMedia&&window.JavisHtMedia.tenAnh?window.JavisHtMedia.tenAnh(href):""};
}
var vp=a.getAttribute("data-vault-path")||"";



var ten=a.getAttribute("data-img-ten")||"";
if(!ten)ten=vp?vp.split("/").pop():href.split("/").pop().split("?")[0];
return{url:href,ten:ten};
}


function lbVung(a){
for(var el=a.parentElement;el&&el !==document.body;el=el.parentElement){
if(el.matches&&el.matches("[data-lb-scope], .transcript, .tm-msgs, .tm-info-imgs"))return el;
var oy=getComputedStyle(el).overflowY;
if((oy==="auto"||oy==="scroll")&&el.scrollHeight > el.clientHeight)return el;
}
return document.body;
}

function moTuLink(a){
var links=Array.prototype.slice.call(lbVung(a).querySelectorAll(LB_LINKS));
if(links.indexOf(a)< 0)links=[a];
var ds=[],thay={},viTri=0;
links.forEach(function(l){
if(l.classList.contains("hong"))return;
var m=lbMuc(l);
if(!m.url)return;
if(l===a)viTri=thay[m.url]!==undefined?thay[m.url]:ds.length;
if(thay[m.url]!==undefined)return;
thay[m.url]=ds.length;
ds.push(m);
});
var muc=ds[viTri]||lbMuc(a);
moLightbox(muc.url,muc.ten,ds,viTri);
}



function moLightbox(url,ten,ds,viTri){
_goLopPhu();
_lbUrl=url;_lbTen=ten||"";
_lbDs=Array.isArray(ds)&&ds.length?ds:[{url:url,ten:ten||""}];
_lbI=Math.max(0,Math.min(_lbDs.length - 1,Number(viTri)||0));
var nhieu=_lbDs.length > 1;
_lb=document.createElement("div");
_lb.className="jv-lb" +(nhieu?" co-ds":"");
_lb.innerHTML=
'<div class="jv-lb-bar">' +
'<span class="jv-lb-ten"></span>' +
(nhieu?'<span class="jv-lb-dem" aria-live="polite"></span>':"")+
'<span class="jv-lb-nut">' +
'<button type="button" data-lb="tai" title="' + esc(tw("crender.lb_dl_title"))+ '">' + ic("download")+ " " + esc(tw("common.download"))+ "</button>" +
'<button type="button" data-lb="tab" title="' + esc(tw("crender.lb_tab"))+ '">' + ic("external-link")+ "</button>" +
'<button type="button" data-lb="dong" title="' + esc(tw("crender.close_esc"))+ '">' + ic("x")+ "</button>" +
"</span>" +
"</div>" +
'<div class="jv-lb-khung"><img class="jv-lb-img" alt="" draggable="false"></div>' +
(nhieu?'<button type="button" class="jv-lb-di jv-lb-truoc" data-lb="truoc" aria-label="' + esc(tw("crender.lb_prev"))+
'" title="' + esc(tw("crender.lb_prev"))+ '">' + ic("chevron-left")+ "</button>" +
'<button type="button" class="jv-lb-di jv-lb-sau" data-lb="sau" aria-label="' + esc(tw("crender.lb_next"))+
'" title="' + esc(tw("crender.lb_next"))+ '">' + ic("chevron-right")+ "</button>":"");
var img=_lb.querySelector(".jv-lb-img");
var khung=_lb.querySelector(".jv-lb-khung");
var zoom={scale:1,x:0,y:0};
var lanTruoc=null,keoTruoc=null,vuaKeoLuc=0,vuot=null;


function hienAnh(i){
_lbI=i;
var muc=_lbDs[i]||{url:url,ten:ten};
_lbUrl=muc.url;_lbTen=muc.ten||"";


_lb.querySelector(".jv-lb-ten").textContent=_lbTen;
var dem=_lb.querySelector(".jv-lb-dem");
if(dem)dem.textContent=tw("crender.lb_count").replace("{i}",String(i + 1)).replace("{n}",String(_lbDs.length));
var truoc=_lb.querySelector(".jv-lb-truoc"),sau=_lb.querySelector(".jv-lb-sau");
if(truoc)truoc.disabled=i <=0;
if(sau)sau.disabled=i >=_lbDs.length - 1;
zoom={scale:1,x:0,y:0};
_lb.classList.remove("that","pinch");
img.style.transform="";


img.referrerPolicy="";
try{
if(/^https?:/i.test(_lbUrl)&&new URL(_lbUrl).origin !==location.origin)img.referrerPolicy="no-referrer";
}catch(e){}
img.src=_lbUrl;
img.alt=_lbTen;
_lbChuanBiTep(_lbUrl,_lbTen);

[i - 1,i + 1].forEach(function(k){
if(k < 0||k >=_lbDs.length)return;
var pre=new Image();
if(/^https?:/i.test(_lbDs[k].url))pre.referrerPolicy="no-referrer";
pre.src=_lbDs[k].url;
});
}
function chuyen(buoc){
var k=lightboxGalleryStep(_lbDs.length,_lbI,buoc);
if(k !==_lbI)hienAnh(k);
}
_lbChuyen=chuyen;
hienAnh(_lbI);

function tam(touch){
var rect=khung.getBoundingClientRect();
var style=getComputedStyle(khung);
return{
x:touch.clientX - rect.left - parseFloat(style.paddingLeft)-
(khung.clientWidth - parseFloat(style.paddingLeft)- parseFloat(style.paddingRight)) / 2,
y:touch.clientY - rect.top - parseFloat(style.paddingTop)-
(khung.clientHeight - parseFloat(style.paddingTop)- parseFloat(style.paddingBottom)) / 2,
};
}
function haiNgon(touches){
var a=tam(touches[0]),b=tam(touches[1]);
return{x:(a.x + b.x) / 2,y:(a.y + b.y) / 2,
distance:Math.hypot(a.x - b.x,a.y - b.y)};
}
function veZoom(){
if(!_lb||!_lb.contains(img))return;
var style=getComputedStyle(khung);
zoom=lightboxClampPan(zoom,{
imageWidth:img.offsetWidth,imageHeight:img.offsetHeight,
viewportWidth:khung.clientWidth - parseFloat(style.paddingLeft)- parseFloat(style.paddingRight),
viewportHeight:khung.clientHeight - parseFloat(style.paddingTop)- parseFloat(style.paddingBottom),
});
if(zoom.scale <=1.001)zoom={scale:1,x:0,y:0};
_lb.classList.toggle("pinch",zoom.scale > 1);
img.style.transform=zoom.scale > 1
?"translate(" + zoom.x + "px, " + zoom.y + "px) scale(" + zoom.scale + ")":"";
}
khung.addEventListener("touchstart",function(ev){
if(ev.touches.length >=2){

if(_lb.classList.contains("that")){
_lb.classList.remove("that");
zoom={scale:1,x:0,y:0};
veZoom();
}
lanTruoc=haiNgon(ev.touches);
keoTruoc=null;
ev.preventDefault();
}else if(ev.touches.length===1){
keoTruoc=tam(ev.touches[0]);
lanTruoc=null;

vuot={x:ev.touches[0].clientX,y:ev.touches[0].clientY};
}
},{passive:false});
khung.addEventListener("touchmove",function(ev){
if(ev.touches.length >=2){
var hienTai=haiNgon(ev.touches);
if(lanTruoc&&lanTruoc.distance > 0&&hienTai.distance > 0){
zoom=lightboxPinchStep(zoom,lanTruoc,hienTai);
veZoom();
vuaKeoLuc=Date.now();
}
lanTruoc=hienTai;
keoTruoc=null;
ev.preventDefault();
}else if(ev.touches.length===1&&zoom.scale > 1){
var diem=tam(ev.touches[0]);
if(keoTruoc){
zoom.x +=diem.x - keoTruoc.x;
zoom.y +=diem.y - keoTruoc.y;
veZoom();
vuaKeoLuc=Date.now();
}
keoTruoc=diem;
lanTruoc=null;
ev.preventDefault();
}else if(ev.touches.length===1&&_lb.classList.contains("that")){

var diemThat=tam(ev.touches[0]);
if(keoTruoc){
khung.scrollLeft -=diemThat.x - keoTruoc.x;
khung.scrollTop -=diemThat.y - keoTruoc.y;
vuaKeoLuc=Date.now();
}
keoTruoc=diemThat;
lanTruoc=null;
ev.preventDefault();
}
},{passive:false});
function ketThucCham(ev){
if(vuot&&ev.type==="touchend"&&!ev.touches.length&&ev.changedTouches&&ev.changedTouches[0]&&
zoom.scale <=1&&!_lb.classList.contains("that")){
var buoc=lightboxSwipe(ev.changedTouches[0].clientX - vuot.x,ev.changedTouches[0].clientY - vuot.y);
if(buoc){vuaKeoLuc=Date.now();chuyen(buoc);}
}
if(ev.touches.length !==1)vuot=null;
lanTruoc=ev.touches.length >=2?haiNgon(ev.touches):null;
keoTruoc=ev.touches.length===1?tam(ev.touches[0]):null;
}
khung.addEventListener("touchend",ketThucCham);
khung.addEventListener("touchcancel",ketThucCham);
img.addEventListener("load",veZoom);
img.addEventListener("click",function(ev){
ev.stopPropagation();
if(Date.now()- vuaKeoLuc < 400){ev.preventDefault();return;}
if(zoom.scale > 1){
zoom={scale:1,x:0,y:0};
veZoom();
return;
}
_lb.classList.toggle("that");
});
_lb.addEventListener("click",function(ev){
var b=ev.target.closest?ev.target.closest("[data-lb]"):null;
if(b){
ev.stopPropagation();
var act=b.getAttribute("data-lb");
if(act==="tai")return _lbTaiVe();
if(act==="tab")return window.open(_lbUrl,"_blank","noopener");
if(act==="truoc")return chuyen(-1);
if(act==="sau")return chuyen(1);
return dongLightbox();
}
if(Date.now()- vuaKeoLuc < 400&&ev.target.closest(".jv-lb-khung"))return;
if(!ev.target.closest(".jv-lb-bar"))dongLightbox();
});
document.body.appendChild(_lb);
document.body.classList.add("jv-lb-open");




if(!_lbDayLichSu){
try{history.pushState({jvlb:1},"");_lbDayLichSu=true;}catch(e){}
}
}

if(typeof document !=="undefined"){


window.JavisLightbox={open:moLightbox,close:dongLightbox,openFrom:moTuLink};
document.addEventListener("keydown",function(e){
if(_lb&&e.key==="Escape"){e.preventDefault();dongLightbox();}
else if(_lb&&_lbChuyen&&(e.key==="ArrowLeft"||e.key==="ArrowRight")){
e.preventDefault();
_lbChuyen(e.key==="ArrowLeft"?-1:1);
}
});
window.addEventListener("popstate",function(){
if(!_lb)return;
_lbDayLichSu=false;
dongLightbox();
});


document.addEventListener("click",function(e){
var a=e.target.closest?e.target.closest("a.jv-img-link"):null;
if(!a)return;

if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button > 0)return;

if(e.target.closest('[contenteditable="true"], .jvfe-modal, .note-editor'))return;
e.preventDefault();
e.stopPropagation();
moTuLink(a);
},true);











document.addEventListener("click",function(e){
if(!laIOS())return;
if(e.defaultPrevented)return;
if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button > 0)return;
var a=e.target&&e.target.closest?e.target.closest("a[href]"):null;
if(!a||!laLinkTaiFile(a))return;
if(e.target.closest('[contenteditable="true"]'))return;
var href=a.href||a.getAttribute("href")||"";
var xem=href.replace(/([?&])dl=1(&|$)/,function(m,dau,sau){return sau?dau:"";});
var ten=a.getAttribute("data-vault-path")||a.getAttribute("download")||"";
ten=(ten||decodeURIComponent((/[?&](?:path|name)=([^&]*)/.exec(href)||[0,""])[1]||"")).split("/").pop();





var moPdf=window.JavisFileEditor&&window.JavisFileEditor.openPdf;
if(DUOI_PDF_RE.test(ten||xem.split("?")[0])&&typeof moPdf==="function"&&!/^(blob|data):/i.test(href)){
e.preventDefault();
e.stopPropagation();
moPdf(xem,ten);
return;
}
if(a.target==="_blank")return;
e.preventDefault();
e.stopPropagation();
if(/^(blob|data):/i.test(href)){chiaSeBlob(href,a.getAttribute("download")||"file");return;}


if(DUOI_ANH_RE.test(ten||xem.split("?")[0])&&!_lb){moLightbox(xem,ten);return;}


window.open(DUOI_XEM_RE.test(ten||xem.split("?")[0])?xem:href,"_blank");
},true);



document.addEventListener("click",function(e){
var cb=e.target;
if(!cb||cb.tagName !=="INPUT"||cb.type !=="checkbox"||
!(cb.classList&&cb.classList.contains("md-cb")))return;
if(cb.closest(".jv-dataview"))return;
var wys=cb.closest(".ne-wys");
if(!wys){e.preventDefault();return;}

if(cb.checked)cb.setAttribute("checked","");else cb.removeAttribute("checked");
var li=cb.closest("li");if(li)li.classList.toggle("task-done",cb.checked);
try{wys.dispatchEvent(new CustomEvent("jv-task-toggle",{bubbles:true}));}catch(err){}
});
document.addEventListener("click",function(e){


var cs=e.target.closest?e.target.closest("a.jv-cs"):null;
if(cs&&cs.getAttribute("data-cs")){
if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button > 0)return;
e.preventDefault();
if(typeof window.JavisOpenCongSu==="function")window.JavisOpenCongSu(cs.getAttribute("data-cs"));
return;
}


var wl=e.target.closest?e.target.closest("a.jv-wikilink"):null;
if(wl){
if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button > 0)return;
e.preventDefault();
openWikilink(wl);
return;
}








var lo=e.target.closest?e.target.closest("a.jv-flocal"):null;
if(lo&&lo.getAttribute("data-local-path")){
e.preventDefault();
openLocalFile(lo.getAttribute("data-local-path"));
return;
}
var loc=e.target.closest?e.target.closest("a.jv-floc"):null;
if(loc&&loc.getAttribute("data-vault-path")!=null){
if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button > 0)return;
var vp=loc.getAttribute("data-vault-path")||"";
var isImg=!!(loc.querySelector&&loc.querySelector("img"));

if(!(isImg&&trongTrinhSua(e.target))){
e.preventDefault();
var trimmed=vp.replace(/\/+$/,"");
var base=trimmed.split("/").pop();
var isDir= /\/$/.test(vp)||base===""||base.indexOf(".")< 0;

if(!isImg&&!isDir){moFileVault(trimmed);return;}
if(typeof window.JavisOpenFiles==="function")window.JavisOpenFiles(vp);
else window.open(loc.href,"_blank");
return;
}
}



var ext=e.target.closest?e.target.closest("a[href]"):null;
if(ext&&trongTrinhSua(e.target)&& /^(https?:|mailto:)/i.test(ext.getAttribute("href")||"")){
if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button > 0)return;
e.preventDefault();
window.open(ext.getAttribute("href"),"_blank","noopener");
return;
}





var card=e.target.closest?e.target.closest(".jv-art"):null;
if(card&&card.dataset.art){e.preventDefault();openArtifact(card.dataset.art);return;}


if(trongTrinhSua(e.target))return;
});



document.addEventListener("click",function(e){
var t=e.target;
if(!t||!t.classList||!t.classList.contains("code-copy"))return;
var wrap=t.closest(".code-wrap");
var pre=wrap&&wrap.querySelector("pre");
if(!pre)return;
copyPlain(pre.innerText).then(function(){flashCodeCopied(t,"\u29c9 Copy");});
});
document.addEventListener("keydown",function(e){
if((e.key==="Enter"||e.key===" ")&&document.activeElement&&
document.activeElement.classList&&document.activeElement.classList.contains("jv-art")){
e.preventDefault();openArtifact(document.activeElement.dataset.art);
}
});

document.addEventListener("keydown",function(e){
if(e.key==="Escape"&&panel&&panel.classList.contains("open")){
e.stopPropagation();closePanel();
}
},true);
}

if(typeof window !=="undefined"){
window.mdToHtml=mdToHtml;
window.JavisVisibleMarkdown=visibleMarkdown;
window.JavisStreamCut=streamCut;


window.JavisHighlight=highlight;
window.jvImgGone=imgGone;

window.JavisArtifacts={open:openArtifact,close:closePanel,
get:function(id){return registry[id]||null;}};


window.JavisFileRef=appFileRef;
}
if(typeof module !=="undefined"&&module.exports){
module.exports={mdToHtml:mdToHtml,visibleMarkdown:visibleMarkdown,streamCut:streamCut,
highlight:highlight,wkResolve:wkResolve,
appFilePath:appFilePath,appFileRef:appFileRef,fileUriPath:fileUriPath,
localTarget:localTarget,codeLocalTarget:codeLocalTarget,

setLocalOpen:function(v){_localOpen=v;},
isDownloadFile:isDownloadFile,imageSize:imageSize,
laLinkTaiFile:laLinkTaiFile,laIOS:laIOS,

ungVienAnh:ungVienAnh,ghepDuong:ghepDuong,imgGone:imgGone,
lightboxPinchStep:lightboxPinchStep,lightboxClampPan:lightboxClampPan,
lightboxGalleryStep:lightboxGalleryStep,lightboxSwipe:lightboxSwipe,lightboxFileName:_lbTenTep};
}
})();
