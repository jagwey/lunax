













(function(){
"use strict";

var WS_GOC=(location.protocol==="https:"?"wss":"ws")+ "://" + location.host;
var KHOA_TABS="javis.code.tabs";
var KHOA_PHIEN="javis.code.phien";



var CHUC_NANG=[
{id:"terminal",nhan:"Terminal",icon:"terminal",ve:veTerminal},
];

function esc(s){
return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;")
.replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}
function ic(ten,opt){return(window.ic?window.ic(ten,opt):"");}
function brain(){
try{return(window.currentBrainPath&&window.currentBrainPath())||"brain";}
catch(e){return "brain";}
}
function nho(k,v){try{if(v===undefined)return sessionStorage.getItem(k)||"";sessionStorage.setItem(k,v);}catch(e){}return "";}
function xoaNho(k){try{sessionStorage.removeItem(k);}catch(e){}}




function docTabs(){
try{
var raw=sessionStorage.getItem(KHOA_TABS);
if(raw){
var o=JSON.parse(raw);
if(o&&Array.isArray(o.ds)&&o.ds.length)return{ds:o.ds,chon:o.chon|0};
}
}catch(e){}
var cu=nho(KHOA_PHIEN);
if(cu){xoaNho(KHOA_PHIEN);return{ds:[cu],chon:0};}
return null;
}




var _dangChay=null;

function render(el,id){


el.classList.add("cview-flush");
el.innerHTML='<div class="code-page"><div class="code-panel" id="codePanel"></div></div>';
moChucNang(el,id||CHUC_NANG[0].id);
}

function moChucNang(el,id){
dongChucNang();
var panel=el.querySelector("#codePanel");
var cn=CHUC_NANG.filter(function(c){return c.id===id;})[0];
if(!panel)return;
if(!cn){panel.innerHTML='<div class="code-empty">' + esc(window.t("term.no_feature",{id:id}))+ "</div>";return;}
try{_dangChay=cn.ve(panel)||null;}
catch(e){panel.innerHTML='<div class="code-empty">' + esc(window.t("term.load_err",{loi:e.message}))+ "</div>";}
}

function dongChucNang(){
var d=_dangChay;_dangChay=null;
if(d&&typeof d.huy==="function"){try{d.huy();}catch(e){}}
}


function roi(){dongChucNang();}




var _napXterm=null;

function napXterm(){
if(window.Terminal&&window.FitAddon)return Promise.resolve();
if(_napXterm)return _napXterm;
_napXterm=new Promise(function(ok,loi){
var css=document.createElement("link");
css.rel="stylesheet";
css.href="/static/vendor/xterm-5.5.0.css?v=1";
document.head.appendChild(css);
taiJs("/static/vendor/xterm-5.5.0.min.js?v=1")
.then(function(){return taiJs("/static/vendor/xterm-addon-fit-0.10.0.min.js?v=1");})
.then(ok,loi);
});
return _napXterm;
}
function taiJs(src){
return new Promise(function(ok,loi){
var s=document.createElement("script");
s.src=src;
s.onload=ok;
s.onerror=function(){loi(new Error(window.t("term.script_err",{src:src})));};
document.head.appendChild(s);
});
}



function bangMau(){
var sang=!!(window.javisTheme&&window.javisTheme.isLight());
return sang
?{background:"#ffffff",foreground:"#1c1a24",cursor:"#c2410c",cursorAccent:"#ffffff",
selectionBackground:"rgba(232,93,31,0.22)",
black:"#3b3b46",red:"#c62828",green:"#15803d",yellow:"#96590a",blue:"#1d4ed8",
magenta:"#7c3aed",cyan:"#0e7490",white:"#55505f",
brightBlack:"#6e6878",brightRed:"#d11f1f",brightGreen:"#16a34a",brightYellow:"#b45309",
brightBlue:"#2563eb",brightMagenta:"#9333ea",brightCyan:"#0891b2",brightWhite:"#1c1a24"}
:{background:"#0b0b12",foreground:"#e8e8f4",cursor:"#ff7a3c",cursorAccent:"#0b0b12",
selectionBackground:"rgba(255,122,60,0.28)",
black:"#2a2a38",red:"#f4565a",green:"#34d36b",yellow:"#f0c020",blue:"#5b9cff",
magenta:"#b98cff",cyan:"#4dd6d6",white:"#c0c0da",
brightBlack:"#5a5a72",brightRed:"#ff7b7e",brightGreen:"#6ce89a",brightYellow:"#ffd85c",
brightBlue:"#8ab8ff",brightMagenta:"#d0b0ff",brightCyan:"#7fe6e6",brightWhite:"#ffffff"};
}

function khungCho(chu){
return '<div class="code-empty">' + ic("loader",{cls:"ic-xl ic-spin"})+
"<div>" + esc(chu||window.t("term.opening"))+ "</div></div>";
}

function veTerminal(panel){
var song=true;
var doi={huy:function(){song=false;}};
panel.innerHTML=khungCho();
fetch("/terminal/status?brain=" + encodeURIComponent(brain()))
.then(function(r){



if(!r.ok)throw new Error(window.t("term.http_err",{status:r.status}));
return r.json();
})
.then(function(st){
if(!song)return;
if(!st.bat){panel.innerHTML=khungTat();return;}
return napXterm().then(function(){
if(!song)return;
var t=dungTerminal(panel,st);
doi.huy=function(){song=false;t.huy();};
});
})
.catch(function(e){
if(!song)return;
panel.innerHTML='<div class="code-empty">' + ic("triangle-alert",{cls:"ic-xl ic-warn"})+
"<div>" + esc(window.t("term.open_err"))+ "</div><div class=\"code-dim\">" + esc(e.message)+ "</div></div>";
});
return{huy:function(){doi.huy();}};
}

function khungTat(){
return '<div class="code-empty">' + ic("lock",{cls:"ic-xl ic-dim"})+
"<div><b>" + esc(window.t("term.off_title"))+ "</b></div>" +
'<div class="code-dim">' + esc(window.t("term.off_env"))+ ' <code>JAVIS_TERMINAL=0</code>. ' +
esc(window.t("term.off_hint"))+ "</div></div>";
}




function dungTerminal(panel,st){
var ong=st.che_do==="ong";
var maxTab=Math.max(1,st.max_phien|0||4);
panel.innerHTML=
'<div class="term-wrap">' +
'<div class="term-tabs" id="termTabs"></div>' +
'<div class="term-bar">' +
'<span class="term-dot" id="termDot"></span>' +
'<span class="term-st" id="termSt">' + esc(window.t("ol.connecting"))+ "</span>" +
'<span class="term-cwd" title="' + esc(window.t("term.cwd"))+ '">' + ic("folder-tree")+ " " + esc(st.cwd)+ "</span>" +
'<span class="term-sp"></span>' +
'<button class="term-btn" id="termClear" title="' + esc(window.t("term.clear_tip"))+ '">' + ic("eraser")+ " " + esc(window.t("term.clear"))+ "</button>" +
'<button class="term-btn" id="termNew" title="' + esc(window.t("term.restart_tip"))+ '">' + ic("rotate-cw")+ " " + esc(window.t("term.restart"))+ "</button>" +
"</div>" +
(ong?'<div class="term-note">' + ic("triangle-alert",{cls:"ic-warn"})+
" <b>" + esc(window.t("term.simple_title"))+ "</b> " + esc(window.t("term.simple_note"))+
" <code>vim</code> " + esc(window.t("term.simple_or"))+ " <code>htop</code>." +
"</div>":"")+
'<div class="term-hosts" id="termHosts"></div>' +
"</div>";

var tabsEl=panel.querySelector("#termTabs");
var hosts=panel.querySelector("#termHosts");
var oSt=panel.querySelector("#termSt");
var oDot=panel.querySelector("#termDot");
var tabs=[];
var chon=-1;
var demTab=0;

function ghiTabs(){
try{
sessionStorage.setItem(KHOA_TABS,JSON.stringify({
ds:tabs.map(function(t){return t.sid||"";}),chon:chon,
}));
}catch(e){}
}



function trangThai(tb,chu,mau){
tb.stChu=chu;tb.stMau=mau||"";
if(tabs[chon]===tb){
if(oSt)oSt.textContent=chu;
if(oDot)oDot.className="term-dot " + tb.stMau;
}
}
function gui(tb,o){
if(tb.ws&&tb.ws.readyState===1){tb.ws.send(JSON.stringify(o));return true;}
return false;
}





function ngatWs(tb){
var ws=tb.ws;
if(!ws)return;
ws.onclose=null;ws.onmessage=null;ws.onerror=null;
try{ws.close();}catch(e){}
tb.ws=null;
}

function noi(tb){
var q="brain=" + encodeURIComponent(brain())+
"&cols=" + tb.term.cols + "&rows=" + tb.term.rows +
"&session=" + encodeURIComponent(tb.sid||"");
trangThai(tb,window.t("ol.connecting"),"");
var ws=tb.ws=new WebSocket(WS_GOC + "/ws/terminal?" + q);
ws.onmessage=function(ev){
var m;
try{m=JSON.parse(ev.data);}catch(e){return;}
if(m.type==="out"){tb.term.write(m.data||"");return;}
if(m.type==="hello"){
tb.sid=m.session||"";
ghiTabs();
trangThai(tb,(m.che_do==="ong"?window.t("term.st_simple"):window.t("kanban.st_running"))+
" · " +(m.shell||"shell"),"ok");
gui(tb,{type:"resize",cols:tb.term.cols,rows:tb.term.rows});
if(tabs[chon]===tb)tb.term.focus();
return;
}
if(m.type==="exit"){
trangThai(tb,window.t("term.st_exit")+
(m.code==null?"":" (" + window.t("term.exit_code",{ma:m.code})+ ")"),"off");
tb.term.write("\r\n\x1b[2m[" + window.t("term.session_done")+ "]\x1b[0m\r\n");
tb.sid="";
tb.dong=true;
ghiTabs();
return;
}
if(m.type==="error"){
trangThai(tb,window.t("app.err_cap"),"err");
tb.term.write("\r\n\x1b[31m" + String(m.error||window.t("term.err_unknown")).replace(/\n/g,"\r\n")+ "\x1b[0m\r\n");


tb.sid="";
tb.dong=true;
ghiTabs();
}
};
ws.onclose=function(){
if(tb.dong)return;
trangThai(tb,window.t("term.reconnect"),"err");

tb.dem=setTimeout(function(){noi(tb);},1500);
};
ws.onerror=function(){try{ws.close();}catch(e){}};
}


function taoTab(sid){
var tb={
so:++demTab,sid:sid||"",host:document.createElement("div"),
term:null,fit:null,ws:null,dong:false,dem:null,boDem:"",
stChu:window.t("ol.connecting"),stMau:"",
};
tb.host.className="term-host";
hosts.appendChild(tb.host);
tb.term=new window.Terminal({
fontFamily:"'JetBrains Mono','SF Mono','Fira Code',Consolas,'Liberation Mono',ui-monospace,monospace",
fontSize:13,
lineHeight:1.2,
cursorBlink:true,
scrollback:5000,
theme:bangMau(),












convertEol:ong,

macOptionIsMeta:true,
});
tb.fit=new window.FitAddon.FitAddon();
tb.term.loadAddon(tb.fit);
tb.term.open(tb.host);
try{tb.fit.fit();}catch(e){}


if(!ong){
tb.term.onData(function(d){gui(tb,{type:"in",data:d});});
}else{


tb.term.onData(function(d){
for(var i=0;i < d.length;i++){
var c=d[i];
if(c==="\r"){tb.term.write("\r\n");gui(tb,{type:"in",data:tb.boDem + "\n"});tb.boDem="";}
else if(c==="\x7f"){if(tb.boDem){tb.boDem=tb.boDem.slice(0,-1);tb.term.write("\b \b");}}
else if(c==="\x03"){tb.term.write("^C\r\n");tb.boDem="";gui(tb,{type:"sig",name:"int"});}
else if(c >=" "){tb.boDem +=c;tb.term.write(c);}
}
});
}
tb.term.onResize(function(s){gui(tb,{type:"resize",cols:s.cols,rows:s.rows});});
tabs.push(tb);
return tb;
}

function veTabs(){
var h=tabs.map(function(tb,i){
return '<span class="term-tab' +(i===chon?" act":"")+ '" data-i="' + i + '">' +
ic("terminal")+ '<span class="term-tab-nhan">' + esc(window.t("term.tab_n",{n:tb.so}))+ "</span>" +
'<button class="term-tab-x" data-x="' + i + '" title="' + esc(window.t("term.tab_close_tip"))+ '">' + ic("x")+ "</button>" +
"</span>";
}).join("");
var day=tabs.length >=maxTab;
h +='<button class="term-tab-add" id="termTabAdd"' +(day?" disabled":"")+
' title="' + esc(day?window.t("term.tab_max",{count:maxTab}):window.t("term.tab_add_tip"))+ '">' +
ic("plus")+ "</button>";
tabsEl.innerHTML=h;
}

function chonTab(i){
if(i < 0)i=0;
if(i >=tabs.length)i=tabs.length - 1;
chon=i;
tabs.forEach(function(tb,k){tb.host.classList.toggle("act",k===i);});
veTabs();
var tb=tabs[i];
if(oSt)oSt.textContent=tb.stChu;
if(oDot)oDot.className="term-dot " + tb.stMau;

try{tb.fit.fit();}catch(e){}
tb.term.focus();
ghiTabs();
}

function themTab(){
if(tabs.length >=maxTab)return;
var tb=taoTab("");
chonTab(tabs.length - 1);
noi(tb);
}




function dongTab(i){
var tb=tabs[i];
if(!tb)return;
tb.dong=true;
clearTimeout(tb.dem);
ngatWs(tb);
if(tb.sid){
var f=new FormData();
f.append("session",tb.sid);
fetch("/terminal/close",{method:"POST",body:f}).catch(function(){});
}
try{tb.term.dispose();}catch(e){}
try{hosts.removeChild(tb.host);}catch(e){}
tabs.splice(i,1);
if(!tabs.length){themTab();return;}
chonTab(i < chon?chon - 1:Math.min(chon,tabs.length - 1));
}

tabsEl.addEventListener("click",function(ev){
var t=ev.target;
var x=t.closest&&t.closest(".term-tab-x");
if(x){dongTab(x.getAttribute("data-x")|0);return;}
if(t.closest&&t.closest("#termTabAdd")){themTab();return;}
var tab=t.closest&&t.closest(".term-tab");
if(tab)chonTab(tab.getAttribute("data-i")|0);
});


var ro=null;
if(window.ResizeObserver){
var hen=null;
ro=new ResizeObserver(function(){
clearTimeout(hen);
hen=setTimeout(function(){
var tb=tabs[chon];
if(tb){try{tb.fit.fit();}catch(e){}}
},80);
});
ro.observe(hosts);
}
var doiTong=function(){
var mau=bangMau();
tabs.forEach(function(tb){tb.term.options.theme=mau;});
};
window.addEventListener("javis-theme-change",doiTong);


panel.querySelector("#termClear").onclick=function(){
var tb=tabs[chon];
if(tb){tb.term.clear();tb.term.focus();}
};


panel.querySelector("#termNew").onclick=function(){
var tb=tabs[chon];
if(!tb)return;
var cu=tb.sid;
tb.dong=true;
ngatWs(tb);
clearTimeout(tb.dem);
tb.sid="";
tb.boDem="";
var xong=function(){
ghiTabs();
tb.term.reset();
tb.dong=false;
noi(tb);
};
var f=new FormData();
f.append("session",cu);
if(cu)fetch("/terminal/close",{method:"POST",body:f}).then(xong,xong);
else xong();
};
hosts.addEventListener("mousedown",function(){
setTimeout(function(){var tb=tabs[chon];if(tb)tb.term.focus();},0);
});


var luu=docTabs();
var dsSid=luu?luu.ds.slice(0,maxTab):[""];
dsSid.forEach(function(sid){taoTab(sid);});
chonTab(luu?luu.chon:0);
tabs.forEach(function(tb){noi(tb);});


setTimeout(function(){
var tb=tabs[chon];
if(tb){try{tb.fit.fit();}catch(e){}}
},60);

return{
huy:function(){
window.removeEventListener("javis-theme-change",doiTong);
if(ro){try{ro.disconnect();}catch(e){}}
tabs.forEach(function(tb){
tb.dong=true;
clearTimeout(tb.dem);
ngatWs(tb);
try{tb.term.dispose();}catch(e){}
});
tabs=[];


},
};
}

window.JavisCode={render:render,roi:roi,CHUC_NANG:CHUC_NANG};
})();
