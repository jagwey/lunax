











































(function(){
"use strict";



var W=(typeof window !=="undefined")?window:{};
var t=function(k,v){return(W.t?W.t(k,v):k);};
var ic=function(n,o){return(W.ic?W.ic(n,o):"");};
function esc(s){
return String(s==null?"":s).replace(/[&<>"']/g,function(c){
return({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c];
});
}
function brain(){try{return W.JavisSessions?W.JavisSessions.brain():"brain";}catch(e){return "brain";}}
async function api(url,opt){var r=await fetch(url,opt);return r.json();}
function fd(o){
var f=new FormData();
Object.keys(o).forEach(function(k){if(o[k]!==undefined&&o[k]!==null)f.append(k,o[k]);});
return f;
}




var MQ_KHOA={suggest:"coding.mode_suggest",auto:"coding.mode_auto",full:"coding.mode_full"};
var MQ_GHI={suggest:"coding.mode_suggest_note",auto:"coding.mode_auto_note",
full:"coding.mode_full_note"};
function nhanQuyen(m){return t(MQ_KHOA[m]||MQ_KHOA.auto);}



var KENH_MAC_DINH="coding:phien";

var S={
el:null,thuMuc:[],rb:{},cwd:"",tm:null,tmDs:[],
diemHoi:[],kenh:KENH_MAC_DINH,sidCoding:{},phienTruoc:null,
};
var active=false,opening=0;
















function chipHtml(rb,tm){
rb=rb||{};
var mq=rb.muc_quyen||"auto";
var chip=function(loai,noiDung,them){
return '<button type="button" class="cd-chip' +(them||"")+ '" data-cd="' + loai + '">' +
noiDung + "</button>";
};
var chipQuyen=function(){
return chip("quyen",ic("shield")+ " " + esc(nhanQuyen(mq))," cd-mq-" + esc(mq));
};


if(!tm)return chipQuyen();
var ra="";
if(tm.la_git){
var wt=!!(rb.worktree||"").trim();
ra +=chip("nhanh",ic("git-branch")+ " " + esc(rb.nhanh||tm.nhanh||t("coding.branch_unknown")));
ra +=chip("worktree",(wt?ic("check"):ic("folder-tree"))+ " worktree",wt?" on":"");
ra +=chip("diemhoi",ic("history")+ " " + esc(t("coding.chip_ckpt")));
}


ra +=chip("hoantac",ic("undo-2")+ " " + esc(t("coding.chip_undo")));
return ra + chipQuyen();
}










function khung(){
return '' +
'<div class="chatpage" id="cdPage">' +
'<aside class="chatpage-side" id="cdSide"></aside>' +
'<div class="chatpage-main">' +
'<div class="chatpage-bar">' +


'<button class="cp-ico-btn cp-side-toggle" type="button" id="cdLeftBtn" title="' +
esc(t("coding.toggle_list"))+ '" aria-label="' + esc(t("coding.toggle_list"))+ '">' + ic("panel-left")+ "</button>" +

'<span class="cp-conv-host"></span>' +


'<span class="proj-chip-host"></span>' +

'<small class="cd-err ws-err" id="cdErr" role="status"></small>' +
"</div>" +






'<div class="cd-chips-hep" id="cdChipsHep"></div>' +
'<div class="chatpage-slot" id="cdSlot"></div>' +




'<div class="chatpage-edit" id="cdEdit" data-ne-host></div>' +
"</div>" +
"</div>";
}

async function render(el,opts){
S.el=el;active=true;
nhoPhienTruoc();
el.innerHTML=khung();
if(opts&&opts.borrow)opts.borrow(el.querySelector("#cdSlot"));





var bat=W.JavisNeoCotTrai
?W.JavisNeoCotTrai(el.querySelector("#cdPage"),el.querySelector("#cdSide"),
el.querySelector("#cdSlot"))
:function(){el.querySelector("#cdPage").classList.toggle("side-thu");};
el.querySelector("#cdLeftBtn").onclick=bat;
await taiKenh();





if(W.JavisChatSide&&W.JavisChatSide.mount){
W.JavisChatSide.mount(el.querySelector("#cdSide"),{kenh:S.kenh,onNew:moPhienMoi});


if(W.JavisSideFoldButtons)W.JavisSideFoldButtons(el.querySelector("#cdPage"),el.querySelector("#cdSide"));
try{W.JavisChatSide.chip();}catch(e){}
}



try{
_mqChip=W.matchMedia("(max-width: 860px)");
_mqChipFn=function(){if(active)veChip();};
_mqChip.addEventListener("change",_mqChipFn);
}catch(e){_mqChip=null;}


W.addEventListener("javis:pinned-folder-changed",onPinned);

bocMoPhien();
await moPhienDau();
}
var _mqChip=null,_mqChipFn=null;
function onPinned(e){
var d=(e&&e.detail)||{};
if(active&&d.sid&&d.sid===sid())taiRangBuoc(d.sid);
}







var _openGoc=null;
function bocMoPhien(){
if(!W.JavisSessions||_openGoc)return;
_openGoc=W.JavisSessions.open;
W.JavisSessions.open=function(id,still){
var ra=_openGoc.apply(W.JavisSessions,arguments);
if(id){S.sidCoding[id]=1;Promise.resolve(ra).then(function(){taiRangBuoc(id);},function(){});}
return ra;
};
}
function traMoPhien(){
if(_openGoc&&W.JavisSessions){W.JavisSessions.open=_openGoc;}
_openGoc=null;
}

function roi(){
dongBangHoanTac();
active=false;
dongMenu();goChip();traMoPhien();traKhungChat();


try{if(_mqChip&&_mqChipFn)_mqChip.removeEventListener("change",_mqChipFn);}catch(e){}
_mqChip=null;_mqChipFn=null;
W.removeEventListener("javis:pinned-folder-changed",onPinned);
}






async function taiKenh(){
var r=await api("/coding/sessions?brain=" + encodeURIComponent(brain())+ "&limit=1");
if(!active)return;
if(r&&r.kenh)S.kenh=r.kenh;
}



async function moPhienDau(){
var r=await api("/coding/sessions?brain=" + encodeURIComponent(brain())+ "&limit=1");
if(!active)return;
var ds=(r&&r.phien)||[];
if(ds.length)await moPhien(ds[0].id);
else await moPhienMoi();
}




function laPhienCoding(id){return !!(id&&S.sidCoding[id]);}

function nhoPhienTruoc(){
try{
var cur=W.JavisSessions&&W.JavisSessions.current();
if(cur&&!laPhienCoding(cur))S.phienTruoc=cur;
}catch(e){}
}





function traKhungChat(){
if(!W.JavisSessions)return;
var cur=W.JavisSessions.current();
if(!cur||(!laPhienCoding(cur)&&cur===S.phienTruoc))return;
W.JavisSessions.new();
if(S.phienTruoc&&S.phienTruoc !==cur&&!laPhienCoding(S.phienTruoc)){
try{W.JavisSessions.open(S.phienTruoc);}catch(e){}
}
}

async function moPhien(sid){
if(!sid)return false;
var ticket=++opening;
var still=function(){return active&&ticket===opening;};
try{
S.sidCoding[sid]=1;
if(W.JavisSessions)await W.JavisSessions.open(sid,still);
if(!still())return false;
await taiRangBuoc(sid);
return true;
}catch(e){
if(still())veLoi(t("coding.err_session"));
return false;
}
}

async function moPhienMoi(){
var ticket=++opening;
try{
var n=await api("/sessions/new",{method:"POST",body:fd({brain:brain(),channel:S.kenh})});
if(!active||ticket !==opening)return false;


if(!n||!n.id){try{console.warn("POST /sessions/new:",n&&n.error);}catch(e2){}throw new Error("session");}
S.sidCoding[n.id]=1;
if(W.JavisSessions)await W.JavisSessions.open(n.id);
await taiRangBuoc(n.id);

try{if(W.JavisChatSide&&W.JavisChatSide.refresh)W.JavisChatSide.refresh();}catch(e){}
return true;
}catch(e){
veLoi(t("coding.err_session"));
return false;
}
}


function veLoi(msg){
var el=S.el&&S.el.querySelector("#cdErr");
if(el)el.textContent=msg||"";
}

function sid(){return W.JavisSessions?W.JavisSessions.current():"";}

async function taiRangBuoc(id){
var r=await api("/coding/session/" + encodeURIComponent(id));
if(!active)return;
S.rb=(r&&r.rang_buoc)||{};
S.tm=(r&&r.thu_muc)||null;
S.tmDs=(r&&r.thu_muc_ds)||(S.tm?[S.tm]:[]);
S.cwd=(r&&r.cwd)||"";
S.diemHoi=(r&&r.diem_hoi)||[];
veLoi("");
veChip();
}












function hocChip(){
var hep=W.matchMedia&&W.matchMedia("(max-width: 860px)").matches;
if(hep)return S.el&&S.el.querySelector("#cdChipsHep");
return document.getElementById("modelBar");
}

function veChip(){
var bar=hocChip();
if(!bar)return;
var row=document.getElementById("cdChips");
if(row&&row.parentElement !==bar)row.remove(),(row=null);
if(!row){
row=document.createElement("div");
row.id="cdChips";
row.className="cd-chips";
bar.insertBefore(row,bar.firstChild);
}
var rb=S.rb||{};
row.innerHTML=chipHtml({nhanh:rb.nhanh,worktree:rb.worktree,muc_quyen:rb.muc_quyen},S.tm);
row.querySelectorAll("[data-cd]").forEach(function(n){
n.onclick=function(){bamChip(n.dataset.cd,n);};
});
}





function goChip(){
var row=document.getElementById("cdChips");
if(row&&row.parentNode)row.parentNode.removeChild(row);
}

async function datRangBuoc(body){
var id=sid();
if(!id)return;
var r=await api("/coding/session/" + encodeURIComponent(id),{method:"POST",body:fd(body)});
if(r&&r.error){veLoi(r.error);return;}
await taiRangBuoc(id);
try{if(W.JavisChatSide&&W.JavisChatSide.refresh)W.JavisChatSide.refresh();}catch(e){}
}

function bamChip(loai,node){
if(loai==="nhanh"){
var ds=(S.tm&&S.tm.nhanh_ds)||[];
if(!ds.length)return;
return menu(node,ds.map(function(b){
return{nhan:b,bam:function(){datRangBuoc({nhanh:b});}};
}));
}
if(loai==="worktree"){
var dangCo=!!(S.rb.worktree||"").trim();
return datRangBuoc({worktree:dangCo?"0":"1"});
}
if(loai==="quyen")return menu(node,["suggest","auto","full"].map(function(m){


return{nhan:nhanQuyen(m),phu:t(MQ_GHI[m]),chon:(S.rb.muc_quyen||"auto")===m,
bam:function(){datRangBuoc({muc_quyen:m});}};
}));
if(loai==="diemhoi")return menuDiemHoi(node);
if(loai==="hoantac")return menuHoanTac(node);
}




function gioMoc(ts){
try{return new Date(Number(ts)*1000).toLocaleString();}catch(e){return String(ts||"");}
}

async function menuHoanTac(node){
var r=await api("/coding/session/" + encodeURIComponent(sid())+ "/undo");
var ds=(r&&r.moc)||[];
if(!ds.length)return menu(node,[{nhan:t("coding.undo_empty"),phu:t("coding.undo_empty_note")}]);
menu(node,ds.map(function(m){
return{nhan:t("coding.undo_item",{gio:gioMoc(m.luc)}),phu:m.ly_do||"",
bam:function(){moBangHoanTac(m);}};
}));
}

var NHAN_TT={A:"coding.undo_st_added",M:"coding.undo_st_modified",D:"coding.undo_st_deleted"};

function dongBangHoanTac(){
var b=document.getElementById("cdUndo");
if(b&&b.parentNode)b.parentNode.removeChild(b);
document.removeEventListener("keydown",phimBangHoanTac);
}
function phimBangHoanTac(e){if(e.key==="Escape")dongBangHoanTac();}

async function moBangHoanTac(m){
dongBangHoanTac();
var url="/coding/session/" + encodeURIComponent(sid())+ "/undo/" + encodeURIComponent(m.id);
var b=document.createElement("div");
b.className="cd-undo";b.id="cdUndo";
b.innerHTML='<div class="cd-undo-box" role="dialog" aria-modal="true">' +
'<div class="cd-undo-head"><b>' + esc(t("coding.undo_title",{gio:gioMoc(m.luc)}))+ "</b>" +
'<button type="button" class="cd-undo-x" aria-label="' + esc(t("coding.undo_close"))+ '">' + ic("x")+ "</button></div>" +
'<div class="cd-undo-body">' + esc(t("coding.undo_loading"))+ "</div></div>";
document.body.appendChild(b);
b.onclick=function(e){if(e.target===b)dongBangHoanTac();};
b.querySelector(".cd-undo-x").onclick=dongBangHoanTac;
document.addEventListener("keydown",phimBangHoanTac);
var body=b.querySelector(".cd-undo-body");
var r=await api(url);
if(r&&r.error){body.textContent=r.error;return;}
var files=(r&&r.file)||[];
if(!files.length){body.textContent=t("coding.undo_nothing");return;}
body.innerHTML='<p class="cd-undo-note">' + esc(t("coding.undo_note"))+ "</p>" +
'<ul class="cd-undo-list">' + files.map(function(f,i){
return "<li><div class=\"cd-undo-row\"><span class=\"cd-undo-st st-" + esc(f.trang_thai)+ "\">" +
esc(t(NHAN_TT[f.trang_thai]||NHAN_TT.M))+ "</span><code>" + esc(f.file)+ "</code>" +
'<button type="button" data-diff="' + i + '">' + esc(t("coding.undo_diff"))+ "</button></div>" +
'<pre class="cd-undo-diff" hidden></pre></li>';
}).join("")+ "</ul>" +
'<div class="cd-undo-act"><button type="button" class="cd-undo-go">' + esc(t("coding.undo_restore"))+
'</button></div><div class="cd-undo-kq"></div>';
body.querySelectorAll("[data-diff]").forEach(function(nut){
nut.onclick=async function(){
var f=files[Number(nut.dataset.diff)];
var pre=nut.closest("li").querySelector("pre");
if(!pre.hidden){pre.hidden=true;return;}
pre.hidden=false;pre.textContent=t("coding.undo_loading");
var d=await api(url + "?file=" + encodeURIComponent(f.file));
pre.textContent=(d&&(d.diff||d.error))||t("coding.undo_no_diff");
};
});
body.querySelector(".cd-undo-go").onclick=async function(){
if(!W.confirm(t("coding.undo_confirm")))return;
var kq=body.querySelector(".cd-undo-kq");
kq.textContent=t("coding.undo_loading");
var x=await api(url,{method:"POST",body:fd({})});
if(x&&x.error){kq.textContent=x.error;return;}
var giu=(x&&x.giu_nguyen)||[];
kq.innerHTML="<p>" + esc(t("coding.undo_done",{n:((x&&x.da_tra)||[]).length}))+ "</p>" +
(giu.length?"<p>" + esc(t("coding.undo_kept"))+ "</p><ul>" +
giu.map(function(g){return "<li><code>" + esc(g)+ "</code></li>";}).join("")+ "</ul>":"");
body.querySelector(".cd-undo-go").disabled=true;
};
}


function menuDiemHoi(node){
var muc=[{
nhan:t("coding.ckpt_make"),
bam:async function(){
var r=await api("/coding/session/" + encodeURIComponent(sid())+ "/checkpoint",{method:"POST"});
if(r&&r.error)veLoi(r.error);else await taiRangBuoc(sid());
},
}];
S.diemHoi.slice().reverse().forEach(function(d){
muc.push({
nhan:t("coding.ckpt_back",{tag:d.tag}),
nguyHiem:true,
bam:async function(){

if(!W.confirm(t("coding.ckpt_confirm",{tag:d.tag})))return;
var r=await api("/coding/session/" + encodeURIComponent(sid())+ "/rollback",
{method:"POST",body:fd({tag:d.tag})});
if(r&&r.error)veLoi(r.error);else await taiRangBuoc(sid());
},
});
});
menu(node,muc);
}




function menu(anchor,muc){
dongMenu();
var m=document.createElement("div");
m.className="cd-menu";m.id="cdMenu";
m.innerHTML=muc.map(function(x,i){
return '<button type="button" data-i="' + i + '" class="' +
(x.chon?"on ":"")+(x.nguyHiem?"nguy":"")+ '">' +
"<span>" + esc(x.nhan)+(x.phu?'<small>' + esc(x.phu)+ "</small>":"")+ "</span>" +
"</button>";
}).join("");
document.body.appendChild(m);








var r=anchor.getBoundingClientRect();
var vv=W.visualViewport;
var vh=vv?vv.offsetTop + vv.height:(W.innerHeight||800);
var hdr=document.querySelector(".hud-top");
var tran=8;
if(hdr){var rh=hdr.getBoundingClientRect();if(rh.height&&rh.bottom < r.top)tran=Math.max(8,rh.bottom + 6);}
var tren=Math.max(0,r.top - tran - 6);
var duoi=Math.max(0,vh - r.bottom - 14);
var len=m.offsetHeight <=tren||tren >=duoi;
m.style.maxHeight=Math.max(160,len?tren:duoi)+ "px";
var cao=m.offsetHeight;
m.style.left=Math.max(8,Math.min(r.left,(W.innerWidth||1200)- m.offsetWidth - 8))+ "px";
m.style.top=(len?Math.max(tran,r.top - cao - 6)
:Math.min(r.bottom + 6,Math.max(tran,vh - cao - 8)))+ "px";
m.querySelectorAll("[data-i]").forEach(function(b){
b.onclick=function(){
var x=muc[Number(b.dataset.i)];
dongMenu();
if(x&&x.bam)x.bam();
};
});



goBoDong();
_boDong=function(){dongMenu();};
setTimeout(function(){if(_boDong)document.addEventListener("click",_boDong,{once:true});},0);
}
var _boDong=null;
function goBoDong(){
if(!_boDong)return;
document.removeEventListener("click",_boDong,{once:true});
_boDong=null;
}
function dongMenu(){
goBoDong();
var m=document.getElementById("cdMenu");
if(m&&m.parentNode)m.parentNode.removeChild(m);
}







function dangKyMenuHoanTac(){
if(!W.JavisComposerMenu||!W.JavisComposerMenu.register)return;
W.JavisComposerMenu.register({
id:"undo",order:25,icon:ic("undo-2"),label:"cp.undo",emptyKey:"coding.undo_empty",
submenu:function(){
var id=sid();
if(!id)return Promise.resolve([]);
return api("/coding/session/" + encodeURIComponent(id)+ "/undo").then(function(r){
return((r&&r.moc)||[]).map(function(m){
return{label:t("coding.undo_item",{gio:gioMoc(m.luc)}),hint:m.ly_do||"",
run:function(){moBangHoanTac(m);}};
});
},function(){return[];});
},
});
}
if(typeof document !=="undefined"){
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",dangKyMenuHoanTac);
else dangKyMenuHoanTac();
}

W.JavisCoding={
render:render,roi:roi,

chipHtml:chipHtml,
};
if(typeof module !=="undefined"&&module.exports){
module.exports={chipHtml:chipHtml};
}
})();
