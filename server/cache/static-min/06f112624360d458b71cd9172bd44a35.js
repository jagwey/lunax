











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


function infoBtn(){var J=typeof window !=="undefined"&&window.JavisInfo;return J?J.btn(tw("info.more")):"";}
function infoBody(html){
var J=typeof window !=="undefined"&&window.JavisInfo;
return J?J.body(html):'<div class="info-body">' + html + "</div>";
}

var IMG=[".png",".jpg",".jpeg",".gif",".webp",".bmp",".ico"];

function esc(s){
return String(s==null?"":s)
.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
.replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}
function brain(){return window.currentBrainPath?(window.currentBrainPath()||"brain"):"brain";}
function extOf(p){
var b=String(p||"").replace(/\/+$/,"").split("/").pop();
var i=b.lastIndexOf(".");
return i >=0?b.slice(i).toLowerCase():"";
}
function baseOf(p){return String(p||"").replace(/\/+$/,"").split("/").pop();}


var homeCache={};
function getHome(b){
if(homeCache[b]!=null)return Promise.resolve(homeCache[b]);
return fetch("/files/list?brain=" + encodeURIComponent(b))
.then(function(r){return r.ok?r.json():{};})
.then(function(d){var h=(d&&d.home)||"";homeCache[b]=h;return h;})
.catch(function(){return "";});
}

function ceilPath(home,brainRel){
var rel=String(brainRel||"").replace(/\\/g,"/").replace(/^\.?\//,"").replace(/\/+$/,"");
var h=String(home||"").replace(/\\/g,"/").replace(/^\.?\//,"").replace(/\/+$/,"");
if(!h||rel===h||rel.indexOf(h + "/")===0)return rel;
return h + "/" + rel;
}
function rawUrl(b,ceilRel,dl){
return "/files/raw?brain=" + encodeURIComponent(b)+ "&path=" + encodeURIComponent(ceilRel)+(dl?"&dl=1":"");
}


function injectCss(){
if(document.getElementById("jvfe-css"))return;
var s=document.createElement("style");
s.id="jvfe-css";
s.textContent=
".jvfe-modal{position:fixed;inset:0;z-index:3000;display:none;align-items:center;justify-content:center;" +
"background:rgba(0,0,0,.55);backdrop-filter:blur(3px);padding:24px;box-sizing:border-box}" +
".jvfe-modal.open{display:flex;animation:jvfeIn .16s ease}" +
"@keyframes jvfeIn{from{opacity:.3}to{opacity:1}}" +
".jvfe-card{width:min(920px,94vw);max-height:88vh;display:flex;flex-direction:column;" +
"background:var(--bg2);border:1px solid var(--border);border-radius:14px;" +
"box-shadow:0 24px 70px rgba(0,0,0,.6);overflow:hidden}" +
".jvfe-head{display:flex;align-items:center;gap:10px;padding:10px 12px;border-bottom:1px solid var(--border)}" +
".jvfe-title{font-weight:600;font-size:14px;color:var(--text);flex:1;overflow:hidden;" +
"text-overflow:ellipsis;white-space:nowrap;display:flex;align-items:center;gap:7px}" +
".jvfe-actions{display:flex;gap:6px;flex:none;align-items:center;flex-wrap:wrap}" +









"@media(max-width:700px){" +


".jvfe-modal{padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) " +
"env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);align-items:stretch;justify-content:stretch}" +

".jvfe-card{width:100%;max-width:none;height:auto;align-self:stretch;max-height:none;" +
"border-radius:0;border:0}" +

".jvfe-head{position:sticky;top:0;z-index:2;background:var(--bg2);flex-wrap:wrap;gap:6px}" +
".jvfe-actions{width:100%;justify-content:flex-end}.jvfe-actions .icon{order:99}" +

".jvfe-btn.icon{width:40px;height:40px}.jvfe-btn{padding:8px 12px}" +
".jvfe-text{min-height:0}" +
"}" +


"body.jvfe-open{overflow:hidden}" +
".jvfe-seg{display:flex;gap:4px;margin-right:4px}" +
".jvfe-btn{background:var(--bg3);border:1px solid var(--border);color:var(--text2);" +
"border-radius:7px;padding:5px 11px;font-size:13px;cursor:pointer;font-family:inherit}" +
".jvfe-btn:hover{color:var(--text-hi);border-color:var(--accent)}" +
".jvfe-btn.active{color:var(--accent);border-color:var(--accent)}" +
".jvfe-btn.icon{width:32px;height:32px;padding:0;font-size:14px}" +
".jvfe-btn.saved{color:var(--green);border-color:var(--green)}" +


".jvfe-share{padding:10px 14px;border-bottom:1px solid var(--border);background:var(--bg3);" +
"font-size:13px;color:var(--text2)}" +
".jvfe-share-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}" +
".jvfe-share-url{flex:1 1 220px;min-width:0;padding:7px 10px;border-radius:8px;" +
"border:1px solid var(--border);background:var(--bg2);color:var(--text-hi);font-size:13px}" +
".jvfe-body{flex:1;min-height:0;overflow:auto;background:var(--bg);display:flex;flex-direction:column}" +

".jvfe-html{flex:1;min-height:52vh;display:flex;flex-direction:column}" +
".jvfe-html-prev,.jvfe-html-src{flex:1;min-height:0;display:flex;flex-direction:column}" +
".jvfe-html.mode-preview .jvfe-html-src,.jvfe-html.mode-code .jvfe-html-prev{display:none}" +
".jvfe-html-src .jvhl{flex:1;display:flex;flex-direction:column}" +
".jv-html-frame{flex:1;width:100%;min-height:52vh;border:0;background:#fff;display:block}" +
".jvfe-text{flex:1;min-height:52vh;width:100%;box-sizing:border-box;border:0;outline:none;resize:none;" +
"background:var(--bg);color:var(--text);font-family:ui-monospace,Menlo,Consolas,monospace;" +
"font-size:13.5px;line-height:1.6;padding:16px}" +
".jvfe-prev{padding:16px 20px;color:var(--text);line-height:1.7;overflow:auto}" +
".jvfe-prev h1,.jvfe-prev h2,.jvfe-prev h3,.jvfe-prev h4{margin:.7em 0 .35em;line-height:1.3}" +
".jvfe-prev pre{background:var(--bg2);padding:10px 12px;border-radius:8px;overflow:auto}" +
".jvfe-prev code{background:var(--bg2);padding:1px 5px;border-radius:4px;font-size:.92em}" +
".jvfe-prev pre code{background:none;padding:0}" +
".jvfe-prev img{max-width:100%;height:auto;border-radius:8px}" +
".jvfe-prev table{border-collapse:collapse}.jvfe-prev th,.jvfe-prev td{border:1px solid var(--border);padding:5px 9px}" +
".jvfe-note{padding:18px;color:var(--text3);font-size:14px;line-height:1.6}" +
".jvfe-note a{color:var(--accent)}" +
".jvfe-img{padding:16px;text-align:center;overflow:auto}" +
".jvfe-img img{max-width:100%;height:auto;border-radius:8px}" +
".jvfe-frame{width:100%;height:72vh;border:0;background:#fff;display:block}" +
".jvfe-pdf{max-height:72vh;overflow:auto;-webkit-overflow-scrolling:touch}";
document.head.appendChild(s);
}








function laCamUng(){
try{
return window.matchMedia("(pointer: coarse)").matches||window.innerWidth <=860;
}catch(e){return false;}
}
function focusNeuDuocPhep(el){
if(!el||laCamUng())return;
setTimeout(function(){try{el.focus();}catch(e){}},30);
}


var modal=null,card=null,elTitle=null,elActions=null,elBody=null,curSave=null;
var daDayLichSu=false;

var curAuto=null,curMic=null;

function dropAssist(){
var a=curAuto,m=curMic;
curAuto=null;curMic=null;
if(m){try{m.destroy();}catch(e){}}
if(a){try{a.close();}catch(e){}}
}
var elShareModal=null;

function build(){
if(modal)return;
injectCss();
modal=document.createElement("div");
modal.className="jvfe-modal";
modal.innerHTML=
'<div class="jvfe-card" role="dialog" aria-modal="true">' +
'<div class="jvfe-head"><span class="jvfe-title"></span><span class="jvfe-actions"></span></div>' +
'<div class="jvfe-share" hidden></div>' +
'<div class="jvfe-body"></div>' +
"</div>";
document.body.appendChild(modal);
card=modal.querySelector(".jvfe-card");
elTitle=modal.querySelector(".jvfe-title");
elActions=modal.querySelector(".jvfe-actions");
elBody=modal.querySelector(".jvfe-body");
elShareModal=modal.querySelector(".jvfe-share");


modal.addEventListener("mousedown",function(e){if(e.target===modal)close();});
modal.addEventListener("click",function(e){if(e.target===modal)close();});




window.addEventListener("popstate",function(){
if(!isOpen())return;
daDayLichSu=false;
close();
});
document.addEventListener("keydown",function(e){
if(!isOpen())return;
if(e.key==="Escape"){e.stopPropagation();close();return;}
if((e.ctrlKey||e.metaKey)&&(e.key==="s"||e.key==="S")){
e.preventDefault();e.stopPropagation();if(curSave)curSave();
}
},true);
}
function isOpen(){return modal&&modal.classList.contains("open");}
function close(){
if(!modal)return;

dropAssist();
modal.classList.remove("open");
elBody.innerHTML="";elActions.innerHTML="";curSave=null;
if(elShareModal){elShareModal.innerHTML="";elShareModal.hidden=true;}
document.body.classList.remove("jvfe-open");


if(daDayLichSu){
daDayLichSu=false;
try{history.back();}catch(e){}
}
}
function closeBtn(){
var b=document.createElement("button");
b.className="jvfe-btn icon";b.innerHTML=ic("x");b.title=tw("fedit.close_esc");
b.onclick=close;return b;
}




function moModal(tieuDe){
build();
elTitle.innerHTML=esc(tieuDe);
dropAssist();
elActions.innerHTML="";elBody.innerHTML='<div class="jvfe-note">' + esc(tw("fedit.opening"))+ "</div>";
curSave=null;
if(elShareModal){elShareModal.innerHTML="";elShareModal.hidden=true;}
modal.classList.add("open");
document.body.classList.add("jvfe-open");
if(!daDayLichSu){
try{history.pushState({jvfe:1},"");daDayLichSu=true;}catch(e){}
}
}
function open(brainRel){
if(!brainRel)return;
var b=brain();
moModal(baseOf(brainRel));

var ext=extOf(brainRel);
getHome(b).then(function(home){
var ceil=ceilPath(home,brainRel);

if(IMG.indexOf(ext)>=0){renderImage(b,ceil,brainRel);return;}
if(ext===".pdf"){renderPdf(rawUrl(b,ceil),baseOf(brainRel));return;}

fetch("/files/read?brain=" + encodeURIComponent(b)+ "&path=" + encodeURIComponent(ceil))
.then(function(r){return r.json().then(function(d){return{ok:r.ok,d:d};});})
.then(function(res){
if(!isOpen())return;
if(!res.ok||res.d.error){renderError(b,ceil,brainRel,res.d&&res.d.error);return;}
if(res.d.editable)renderEditor(b,ceil,brainRel,res.d);
else renderReadonly(b,ceil,brainRel,res.d);
})
.catch(function(){if(isOpen())renderError(b,ceil,brainRel,null);});
});
}

function renderImage(b,ceil,brainRel){
elActions.appendChild(shareBtn(b,ceil));elActions.appendChild(openLink(b,ceil));elActions.appendChild(dlLink(b,ceil));elActions.appendChild(closeBtn());
elBody.innerHTML='<div class="jvfe-img"><img src="' + esc(rawUrl(b,ceil))+ '" alt="' + esc(baseOf(brainRel))+ '"></div>';
}







function renderPdf(url,ten){
if(laIOS())elActions.appendChild(taiVeIOS(url,ten));
else{
elActions.appendChild(openLinkUrl(url));elActions.appendChild(dlLinkUrl(url,ten));
}
elActions.appendChild(closeBtn());
elBody.innerHTML='<div class="jvfe-pdf"><iframe class="jvfe-frame" src="' + esc(url)+ '"></iframe></div>';
var x=closeBtn();
x.className="pdf-float-close";
x.setAttribute("aria-label",tw("fedit.close_esc"));
elBody.appendChild(x);
}
function renderReadonly(b,ceil,brainRel,d){
elActions.appendChild(openLink(b,ceil));elActions.appendChild(dlLink(b,ceil));elActions.appendChild(closeBtn());
elBody.innerHTML='<div class="jvfe-prev"><pre style="white-space:pre-wrap;margin:0">' + esc(d.content||"")+ "</pre></div>";
}
function renderError(b,ceil,brainRel,msg){
elActions.innerHTML="";elActions.appendChild(closeBtn());
elBody.innerHTML='<div class="jvfe-note">' + esc(msg||tw("fedit.read_err"))+
' - <a href="' + esc(rawUrl(b,ceil))+ '" target="_blank" rel="noopener">' + esc(tw("fedit.open_tab"))+ "</a>" +
' · <a href="' + esc(rawUrl(b,ceil,1))+ '">' + esc(tw("common.download"))+ "</a></div>";
}
function dlLink(b,ceil){
var a=document.createElement("a");
a.href=rawUrl(b,ceil,1);a.title=tw("common.download");
a.innerHTML='<button class="jvfe-btn icon" type="button">⇩</button>';
return a;
}


function dlLinkUrl(url,ten){
var a=document.createElement("a");
a.href= /\/(files|upload)\/raw\?/.test(url)?url + "&dl=1":url;
a.download=ten||"";a.title=tw("common.download");
a.innerHTML='<button class="jvfe-btn icon" type="button">⇩</button>';
return a;
}
function openLinkUrl(url){
var a=document.createElement("a");
a.href=url;a.target="_blank";a.rel="noopener";a.title=tw("fedit.open_tab");
a.innerHTML='<button class="jvfe-btn icon" type="button">↗</button>';
return a;
}


function laIOS(){
try{
var ua=navigator.userAgent||"";
return /iP(hone|ad|od)/.test(ua)||(navigator.platform==="MacIntel"&&(navigator.maxTouchPoints||0)> 1);
}catch(e){return false;}
}





function taiVeIOS(url,ten){
var btn=document.createElement("button");
btn.className="jvfe-btn icon";btn.type="button";btn.innerHTML="⇩";
btn.title=tw("common.download");btn.setAttribute("aria-label",tw("common.download"));
var tep=null,cho=null;
ten=String(ten||"").split("?")[0]||"file.pdf";
if(!/\.[a-z0-9]{2,5}$/i.test(ten))ten +=".pdf";
try{
if(typeof fetch==="function"&&typeof File==="function"&&navigator.canShare){
cho=fetch(url,{credentials:"same-origin"}).then(function(r){
if(!r.ok)throw new Error("http " + r.status);
return r.blob();
}).then(function(bl){
var f=new File([bl],ten,{type:bl.type||"application/pdf"});
if(navigator.canShare({files:[f]}))tep=f;
return tep;
}).catch(function(){return null;});
}
}catch(e){cho=null;}
function moCuaSo(){window.open(url,"_blank");}
function chiaSe(f){
navigator.share({files:[f]}).catch(function(err){
if(err&&err.name==="AbortError")return;
if(err&&err.name==="NotAllowedError"){baoBamLai();return;}
moCuaSo();
});
}
function baoBamLai(){
var c=tw("fedit.dl_tap_again");
if(window.JavisToast)window.JavisToast(c);else{try{alert(c);}catch(e){}}
}
btn.onclick=function(){
if(tep&&navigator.share){chiaSe(tep);return;}
if(!cho||!navigator.share){moCuaSo();return;}
btn.disabled=true;
cho.then(function(f){
btn.disabled=false;
if(f)chiaSe(f);else moCuaSo();
});
};
return btn;
}



function openLink(b,ceil){
var a=document.createElement("a");
a.href=rawUrl(b,ceil);a.target="_blank";a.rel="noopener";a.title=tw("fedit.open_tab");
a.innerHTML='<button class="jvfe-btn icon" type="button">↗</button>';
return a;
}













function shareBtn(b,ceil,hostEl,lop){
injectCss();
var btn=document.createElement("button");
btn.className=(lop==null?"jvfe-btn icon":lop);btn.type="button";





btn.innerHTML=ic("share-2");
btn.title=tw("fedit.share_title");


fetch("/share/of?brain=" + encodeURIComponent(b)+ "&path=" + encodeURIComponent(ceil))
.then(function(r){return r.json();})
.then(function(d){if(d&&d.share)btn.classList.add("active");})
.catch(function(){});
btn.onclick=function(){
btn.disabled=true;
fetch("/share/create",{
method:"POST",headers:{"Content-Type":"application/json"},
body:JSON.stringify({brain:b,path:ceil}),
})
.then(function(r){return r.json().catch(function(){return{};});})
.then(function(d){
btn.disabled=false;
if(!d||!d.ok){veThanhShare(null,d&&d.error);return;}
btn.classList.add("active");
veThanhShare(location.origin + d.path,"",d.token);
})
.catch(function(){btn.disabled=false;veThanhShare(null,tw("app.err_net"));});
};
return btn;

function veThanhShare(url,loi,token){
var elShare=hostEl||elShareModal;
if(!elShare)return;
elShare.innerHTML="";
elShare.hidden=false;
if(!url){
elShare.textContent=loi||tw("app.err_cap");
return;
}
var o=document.createElement("input");
o.type="text";o.readOnly=true;o.value=url;o.className="jvfe-share-url";
o.onclick=function(){o.select();};
var chep=document.createElement("button");
chep.className="jvfe-btn";chep.type="button";chep.textContent=tw("common.copy");
chep.onclick=function(){



var xong=function(){
chep.textContent=tw("common.copied");
setTimeout(function(){chep.textContent=tw("common.copy");},1400);
};
if(navigator.clipboard&&window.isSecureContext){
navigator.clipboard.writeText(url).then(xong).catch(function(){o.select();});
}else{
o.select();
try{document.execCommand("copy");xong();}catch(e){}
}
};
var mo=document.createElement("a");
mo.href=url;mo.target="_blank";mo.rel="noopener";
mo.innerHTML='<button class="jvfe-btn" type="button">' + esc(tw("fedit.share_open"))+ "</button>";
var thu=document.createElement("button");
thu.className="jvfe-btn";thu.type="button";thu.textContent=tw("fedit.share_revoke");
thu.onclick=function(){
thu.disabled=true;
fetch("/share/revoke",{
method:"POST",headers:{"Content-Type":"application/json"},
body:JSON.stringify({token:token}),
}).then(function(){
btn.classList.remove("active");
elShare.innerHTML="";
elShare.textContent=tw("fedit.share_revoked");
setTimeout(function(){elShare.hidden=true;elShare.textContent="";},1800);
}).catch(function(){thu.disabled=false;});
};
var hang=document.createElement("div");
hang.className="jvfe-share-row";
hang.appendChild(o);hang.appendChild(chep);hang.appendChild(mo);hang.appendChild(thu);

hang.insertAdjacentHTML("beforeend",infoBtn());
elShare.appendChild(hang);
elShare.insertAdjacentHTML("beforeend",infoBody(esc(tw("fedit.share_note"))));
}
}





function appendSaveAndClose(b,ceil,getContent,o){
o=o||{};
var save=document.createElement("button");
save.className="jvfe-btn";save.innerHTML=ic("save")+ " " + esc(tw("common.save"));save.title=tw("fedit.save_title");
function write(content,opt){
var fd=new FormData();
fd.append("brain",b);fd.append("path",ceil);fd.append("content",content);
return fetch("/files/write",{method:"POST",body:fd,keepalive:!!(opt&&opt.keepalive)})
.then(function(r){return r.json().catch(function(){return{};});})
.then(function(r){return !!(r&&r.ok);},function(){return false;});
}
function paint(st){
save.classList.toggle("saved",st==="saved");
save.disabled=false;
save.innerHTML=st==="saved"?ic("check",{cls:"ic-ok"})+ " " + esc(tw("fedit.saved"))
:st==="saving"?ic("save")+ " " + esc(tw("cs.ne_saving"))
:st==="error"?ic("triangle-alert",{cls:"ic-warn"})+ " " + esc(tw("cs.ne_save_err"))
:ic("save")+ " " + esc(tw("common.save"));
save.title=tw(st==="error"?"cs.ne_save_err_title":"fedit.save_title");
}
var AS=typeof window !=="undefined"&&window.JavisAutosave;
curSave=function(){paint("saving");return write(getContent()).then(function(ok){paint(ok?"saved":"error");return ok;});};



function startAuto(){
if(!AS||o.original==null||curAuto||!save.isConnected)return;
var auto=AS.attach({
key:b + "::" + ceil,
original:o.original,
get:getContent,
baseline:typeof o.baseline==="function"?o.baseline():o.baseline,
save:write,
sources:o.sources||[],
apply:o.apply,
onStatus:paint,
});
curAuto=auto;
curSave=function(){return auto.flush();};
}
save.onclick=function(){if(curSave)curSave();};
elActions.appendChild(save);
var ED=typeof window !=="undefined"&&window.JavisEditorDictate;
if(ED&&o.mic){
curMic=ED.attach({host:o.mic.host,target:o.mic.target,onChange:function(){if(curAuto)curAuto.poke();}});
if(o.mic.host===elActions){curMic.button.classList.add("jvfe-btn","icon");elActions.insertBefore(curMic.button,save);}
}
elActions.appendChild(shareBtn(b,ceil));
elActions.appendChild(openLink(b,ceil));
elActions.appendChild(dlLink(b,ceil));
elActions.appendChild(closeBtn());
if(!o.deferAuto)startAuto();
return startAuto;
}

function renderEditor(b,ceil,brainRel,d){
var isMd=extOf(brainRel)===".md";

if(isMd&&typeof window.mdToHtml==="function"&&window.JavisNoteEditor)renderMdEditor(b,ceil,d);
else if(window.JavisHtmlPreview&&window.JavisHtmlPreview.isHtmlPath(ceil))renderHtmlEditor(b,ceil,d);
else renderPlainEditor(b,ceil,d);
}




function renderHtmlEditor(b,ceil,d){
var HP=window.JavisHtmlPreview;
elActions.innerHTML="";
elBody.innerHTML='<div class="jvfe-html mode-preview">' +
'<div class="jvfe-html-prev"></div>' +
'<div class="jvfe-html-src"><textarea class="jvfe-text" spellcheck="false"></textarea></div></div>';
var box=elBody.firstChild;
var prev=box.querySelector(".jvfe-html-prev");
var ta=box.querySelector(".jvfe-text");
ta.value=d.content||"";
try{if(window.JavisCodeHL)window.JavisCodeHL.attach(ta,"html");}catch(e){}
var shown=null;
function draw(){
if(shown===ta.value)return;
shown=ta.value;
HP.render(prev,ta.value,ceil,function(path){return rawUrl(b,path);});
}
var seg=document.createElement("span");
seg.className="jvfe-seg";
[["preview",tw("crender.ap_preview")],["code",tw("crender.ap_source")]].forEach(function(m){
var btn=document.createElement("button");
btn.type="button";btn.className="jvfe-btn" +(m[0]==="preview"?" active":"");
btn.textContent=m[1];btn.dataset.mode=m[0];
btn.onclick=function(){
box.className="jvfe-html mode-" + m[0];
seg.querySelectorAll("button").forEach(function(x){x.classList.toggle("active",x===btn);});
if(m[0]==="preview")draw();else focusNeuDuocPhep(ta);
};
seg.appendChild(btn);
});
elActions.appendChild(seg);
appendSaveAndClose(b,ceil,function(){return ta.value;},
{original:d.content||"",sources:[ta],apply:function(t){ta.value=t;}});
draw();
}


function renderPlainEditor(b,ceil,d){
elActions.innerHTML="";
elBody.innerHTML='<textarea class="jvfe-text" spellcheck="false"></textarea>';
var ta=elBody.querySelector(".jvfe-text");
ta.value=d.content||"";


try{
var lang=window.JavisCodeHL?window.JavisCodeHL.langFromPath(ceil):"";
if(lang)window.JavisCodeHL.attach(ta,lang);
}catch(e){}

var NE0=window.JavisNoteEditor;
if(NE0&&NE0.ganDemTu)NE0.ganDemTu(elActions,function(){return{text:ta.value,md:false};},[ta]);
appendSaveAndClose(b,ceil,function(){return ta.value;},{
original:d.content||"",sources:[ta],apply:function(t){ta.value=t;},
mic:extOf(ceil)===".txt"?{host:elActions,target:function(){return{kind:"ta",el:ta};}}:null,
});
focusNeuDuocPhep(ta);
}


function renderMdEditor(b,ceil,d){
var NE=window.JavisNoteEditor;
elActions.innerHTML="";
elBody.innerHTML=
'<div class="ne-body ne-md mode-source" id="jvfeNe">' +
'<div class="ne-fmt"></div>' +
'<div class="ne-panes">' +
'<div class="ne-prev ne-wys" contenteditable="true" spellcheck="false"></div>' +
'<div class="ne-src"><textarea spellcheck="false"></textarea></div>' +
"</div>" +
"</div>";
var neBody=elBody.querySelector("#jvfeNe");
var wys=neBody.querySelector(".ne-wys");
var ta=neBody.querySelector(".ne-src textarea");
ta.value=d.content||"";


var thuMuc=ceil.indexOf("/")>=0?ceil.slice(0,ceil.lastIndexOf("/")):"";
wys.innerHTML=window.mdToHtml(ta.value,b,{thuMuc:thuMuc});

wys.addEventListener("jv-task-toggle",function(){if(curSave)curSave();});

var curMode="source";
function srcToWys(){wys.innerHTML=window.mdToHtml(ta.value,b,{thuMuc:thuMuc});}
function wysToSrc(){var md=NE.mdFromHtml(wys.innerHTML);if(md !=null)ta.value=md;}
function mdGetter(){
if(curMode==="wys"){var md=NE.mdFromHtml(wys.innerHTML);return md !=null?md:ta.value;}
return ta.value;
}

var seg=document.createElement("span");seg.className="ne-seg";
var bWys=document.createElement("button");bWys.className="jvfe-btn";bWys.textContent=tw("common.edit");
var bSrc=document.createElement("button");bSrc.className="jvfe-btn active";bSrc.textContent=tw("fedit.tab_source");
function setMode(m){
if(m===curMode)return;
if(m==="source")wysToSrc();else srcToWys();
curMode=m;
neBody.className="ne-body ne-md " +(m==="wys"?"mode-wys":"mode-source");
if(demLai)demLai();
bWys.classList.toggle("active",m==="wys");bSrc.classList.toggle("active",m==="source");
}


bWys.onclick=function(){setMode("wys");try{wys.focus();}catch(e){}};
bSrc.onclick=function(){setMode("source");try{ta.focus();}catch(e){}};
seg.appendChild(bWys);seg.appendChild(bSrc);elActions.appendChild(seg);

var demLai=null;
NE.buildToolbar(neBody.querySelector(".ne-fmt"),{mode:function(){return curMode;},ta:ta,wys:wys,
onChange:function(){if(demLai)demLai();if(curAuto)curAuto.poke();}});

if(NE.ganDemTu)demLai=NE.ganDemTu(neBody.querySelector(".ne-fmt"),function(){
return curMode==="wys"?{text:wys.innerText,md:false}:{text:ta.value,md:true};
},[ta,wys]);
var typedEarly=false;
ta.addEventListener("input",function(){typedEarly=true;});
var startAuto=appendSaveAndClose(b,ceil,mdGetter,{
original:d.content||"",sources:[ta,wys],deferAuto:true,

baseline:function(){return typedEarly?(d.content||""):null;},
apply:function(t){ta.value=t;srcToWys();if(demLai)demLai();},
mic:{host:neBody.querySelector(".ne-fmt"),target:function(){
return curMode==="wys"?{kind:"wys",el:wys}:{kind:"ta",el:ta};
}},
});



if(window.TurndownService){setMode("wys");focusNeuDuocPhep(wys);startAuto();}
else NE.ensureTurndown().then(function(){
if(!neBody.isConnected)return;
if(isOpen()&&window.TurndownService){setMode("wys");focusNeuDuocPhep(wys);}
startAuto();
},function(){if(neBody.isConnected)startAuto();});
}



function openPdf(url,ten){
if(!url)return;
ten=String(ten||"").split("?")[0]||baseOf(String(url).split("?")[0])||"file.pdf";
moModal(ten);
renderPdf(url,ten);
}

if(typeof window !=="undefined"){
window.JavisEditFile=open;
window.JavisFileEditor={open:open,close:close,openPdf:openPdf};


window.JavisShareBtn=shareBtn;
}
if(typeof module !=="undefined"&&module.exports){
module.exports={ceilPath:ceilPath,laIOS:laIOS};
}
})();
