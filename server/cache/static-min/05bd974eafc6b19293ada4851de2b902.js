





















(function(){
"use strict";

var W=(typeof window !=="undefined")?window:{};
var t=function(k,v){return(W.t?W.t(k,v):k);};
var ic=function(n){return(W.ic?W.ic(n):"");};
function esc(s){
return String(s==null?"":s).replace(/[&<>"']/g,function(c){
return({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c];
});
}






function nhanDiem(ghiChu){
if(ghiChu==="brain")return t("fp.start_brain");
if(ghiChu==="brains")return t("fp.start_brains");
if(ghiChu==="home")return t("fp.start_home");
if(ghiChu==="drive")return t("fp.start_drive");
return "";
}

function open(o){
o=o||{};
dong();
var hienTai="",dangTai=false,diemDs=null;

var lop=document.createElement("div");
lop.className="modal-overlay open";
lop.id="fpModal";
lop.innerHTML='' +
'<div class="folder-modal" role="dialog" aria-modal="true">' +
'<div class="fm-head">' +
"<span>" + ic("folder-open")+ " " + esc(o.tieuDe||t("fp.title"))+ "</span>" +
'<span class="fp-nut">' +



'<button type="button" class="fm-close" data-nha title="' + esc(t("fp.starts"))+
'">' + ic("house")+ "</button>" +
'<button type="button" class="fm-close" data-dong>' + ic("x")+ "</button>" +
"</span>" +
"</div>" +



'<div class="fm-path">' +
'<input type="text" class="fp-go" spellcheck="false" autocomplete="off"' +
' aria-label="' + esc(t("fp.path_label"))+ '" placeholder="' + esc(t("fp.path_ph"))+ '">' +
"</div>" +
'<div class="fm-list"></div>' +
'<div class="fm-foot">' +
'<span class="fm-hint"></span>' +
'<button type="button" class="fm-use" data-dung>' +
esc(o.nhanDung||t("fp.use"))+ "</button>" +
"</div>" +
"</div>";
document.body.appendChild(lop);

var ds=lop.querySelector(".fm-list");
var oGo=lop.querySelector(".fp-go");
var goi=lop.querySelector(".fm-hint");
var nutDung=lop.querySelector("[data-dung]");

function mach(cau,loi){
goi.textContent=cau||"";
goi.classList.toggle("fm-hint-loi",!!loi);
}



async function taiDiem(){
if(diemDs)return diemDs;
try{
var r=await fetch("/browse/starts?brain=" + encodeURIComponent(o.brain||""));
var d=await r.json();
diemDs=(d&&d.diem)||[];
}catch(e){diemDs=[];}
return diemDs;
}







async function veDiem(){
var ds2=await taiDiem();
if(!lop.parentNode)return;



if(!ds2.length)return taiThuMuc("");
hienTai="";
if(document.activeElement !==oGo)oGo.value="";
ds.innerHTML="";
ds2.forEach(function(x){
hang("",x.ten,function(){duyet(x.duong_dan);},
nhanDiem(x.ghi_chu),x.git,x.duong_dan);
});
nutDung.disabled=true;
mach(t("fp.starts_note"));
}


function duyet(p){
return p?taiThuMuc(p):veDiem();
}

async function taiThuMuc(p){
dangTai=true;
mach(t("common.loading"));
try{
var r=await fetch("/browse?md=" +(o.demMd?"1":"0")+ "&path=" + encodeURIComponent(p||""));
var d=await r.json();
if(!lop.parentNode)return;
hienTai=d.path||"";

if(document.activeElement !==oGo)oGo.value=hienTai;
ds.innerHTML="";
if(d.parent !==null&&d.parent !==undefined){
hang("up",t("fp.up"),function(){duyet(d.parent);},"");
}
(d.dirs||[]).forEach(function(x){
var nhan=x.git?t("fp.git"):(x.md?x.md + " .md":"");
hang("",x.name,function(){duyet(x.path);},nhan,x.git,x.path);
});
nutDung.disabled=!hienTai;
if(d.error)mach(d.error,true);
else if(!(d.dirs||[]).length)mach(t("fp.empty"));
else mach(o.ghiChu||t("fp.pick"));
}catch(e){
if(lop.parentNode)mach(t("app.err_net"),true);
}
dangTai=false;
}

function hang(lopThem,ten,bam,nhan,laGit,duongDan){
var row=document.createElement("div");
row.className="fm-row" +(lopThem?" " + lopThem:"");
if(duongDan)row.title=duongDan;
row.innerHTML='<span class="fm-name">' + ic(lopThem==="up"?"arrow-up":(laGit?"folder-git":"folder"))+
" " + esc(ten)+ "</span>" +
(nhan?'<span class="fm-md">' + esc(nhan)+ "</span>":"");
row.onclick=bam;
ds.appendChild(row);
}

function dongHop(){if(lop.parentNode)lop.parentNode.removeChild(lop);}

lop.onclick=function(e){if(e.target===lop)dongHop();};
lop.querySelector("[data-dong]").onclick=dongHop;
lop.querySelector("[data-nha]").onclick=function(){if(!dangTai)veDiem();};
lop.addEventListener("keydown",function(e){if(e.key==="Escape")dongHop();});
oGo.onkeydown=function(e){
if(e.key !=="Enter"||dangTai)return;
e.preventDefault();
duyet((oGo.value||"").trim());
};
nutDung.onclick=async function(){


var p=(oGo.value||"").trim()||hienTai;
if(!p)return;
nutDung.disabled=true;
mach(t("common.loading"));
var loi="";
try{loi=(o.chon?await o.chon(p):"")||"";}
catch(e){loi=t("app.err_net");}
nutDung.disabled=false;
if(loi){mach(loi,true);return;}
dongHop();
};

duyet(o.batDau||"");
setTimeout(function(){try{nutDung.focus();}catch(e){}},0);
}

function dong(){
var cu=document.getElementById("fpModal");
if(cu&&cu.parentNode)cu.parentNode.removeChild(cu);
}

W.JavisFolderPicker={open:open,dong:dong};


if(typeof module !=="undefined"&&module.exports){
module.exports={open:open,dong:dong};
}
})();
