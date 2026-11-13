











(function(){
"use strict";

var DUOI_ANH= /\.(png|jpe?g|gif|webp|bmp|heic)$/i;


var TAI_VE= /\[[^\]\n]*?(?:\u0111\u00e3 t\u1ea3i v\u1ec1|downloaded to):\s*([^\]\n]+)\]/i;

function laHttps(u){return /^https:\/\/\S+$/i.test(String(u||"").trim());}

function tenFile(p){
var s=String(p||"").replace(/[\\/]+$/,"");
return s.split(/[\\/]/).pop()||s;
}

function coDungLuong(n){
n=Number(n);
if(!isFinite(n)||n <=0)return "";
if(n < 1024)return n + " B";
if(n < 1048576)return Math.round(n / 1024)+ " KB";
return(n / 1048576).toFixed(1)+ " MB";
}



function chuThich(text){
var s=String(text||"").replace(TAI_VE,"").trim();
if(!s)return "";
if(laHttps(s)|| /^\[[^\]\n]*\]$/.test(s))return "";
return s;
}



function phanTich(t,cid){
t=t||{};
var md=t.metadata||{};
var loai=String(t.message_type||"");
var text=String(t.text||"");
var m=TAI_VE.exec(text);
var duong=m?m[1].trim():"";
var quaMay=function(p,taiVe){
return "/conversations/" + encodeURIComponent(String(cid||t.conversation_id||""))+
"/media?p=" + encodeURIComponent(p)+(taiVe?"&dl=1":"");
};
var ra={anh:"",file:null,chu:chuThich(text)};
if(loai==="image"||(duong&&DUOI_ANH.test(duong))){
if(laHttps(md.image_url))ra.anh=String(md.image_url).trim();
else if(duong)ra.anh=quaMay(duong,false);
else if(laHttps(text.trim()))ra.anh=text.trim();
if(ra.anh)return ra;
}
var att=md.attachment&&typeof md.attachment==="object"?md.attachment:null;
if(att&&laHttps(att.url)){
ra.file={href:String(att.url).trim(),ten:String(att.name||tenFile(att.url)),coDung:coDungLuong(att.size)};
}else if(duong){
ra.file={href:quaMay(duong,true),ten:tenFile(duong),coDung:""};
}
if(ra.file&&ra.chu===ra.file.ten)ra.chu="";
return ra;
}


function html(pt,esc,ic,tw){
if(pt.anh){
var src=esc(pt.anh);
return '<a class="ht-anh" href="' + src + '" target="_blank" rel="noopener noreferrer">' +
'<img src="' + src + '" alt="" loading="lazy" referrerpolicy="no-referrer"' +
' onerror="this.parentNode.classList.add(\'hong\')">' +
'<span class="ht-anh-hong">' + ic("image")+ " " + esc(tw("ht.anh_hong"))+ "</span></a>";
}
if(pt.file){
return '<a class="ht-file" href="' + esc(pt.file.href)+ '" target="_blank" rel="noopener noreferrer" download>' +
'<span class="ht-file-ico">' + ic("paperclip")+ "</span>" +
'<span class="ht-file-info"><span class="ht-file-ten">' + esc(pt.file.ten)+ "</span>" +
'<span class="ht-file-meta">' +(pt.file.coDung?esc(pt.file.coDung)+ " · ":"")+ esc(tw("ht.tai_ve"))+ "</span></span>" +
'<span class="ht-file-dl">' + ic("download")+ "</span></a>";
}
return "";
}



function tomTat(text,tw){
var s=String(text||"");
var m=TAI_VE.exec(s);
var cap=chuThich(s);
if(m){
var ten=tenFile(m[1].trim());
return(DUOI_ANH.test(ten)?tw("ht.anh"):ten)+(cap?": " + cap:"");
}
if(laHttps(s.trim())&&(DUOI_ANH.test(s.trim())|| /zdn\.vn\//i.test(s)))return tw("ht.anh");
return s;
}


function tenAnh(href){
try{
var u=new URL(href,"http://x/");
var p=u.searchParams.get("p")||u.pathname;
return tenFile(p);
}catch(e){return "";}
}




if(typeof document !=="undefined"){
document.addEventListener("click",function(e){
var a=e.target&&e.target.closest?e.target.closest("a.ht-anh"):null;
if(!a||a.classList.contains("hong")||!window.JavisLightbox)return;
if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button > 0)return;
e.preventDefault();
e.stopPropagation();

if(window.JavisLightbox.openFrom){window.JavisLightbox.openFrom(a);return;}
var href=a.getAttribute("href")||"";
window.JavisLightbox.open(href,tenAnh(href));
},true);
}

var API={phanTich:phanTich,html:html,chuThich:chuThich,coDungLuong:coDungLuong,tomTat:tomTat,tenAnh:tenAnh};
if(typeof window !=="undefined")window.JavisHtMedia=API;
if(typeof module !=="undefined"&&module.exports)module.exports=API;
})();
