























(function(){
"use strict";

var CHU_KY_MS=5*60*1000;
var KHOA_DA_TAI="javis-fresh-reloaded";




var KHOA_DA_DO="javis-fresh-checked";

function moc(){
var el=document.getElementById("javis-fresh");
if(!el)return null;
try{return JSON.parse(el.textContent||"{}");}catch(e){return null;}
}




var BANG=null;
function bangCrc(){
if(BANG)return BANG;
BANG=new Uint32Array(256);
for(var i=0;i < 256;i++){
var c=i;
for(var k=0;k < 8;k++)c=(c&1)?(0xEDB88320^(c >>> 1)):(c >>> 1);
BANG[i]=c >>> 0;
}
return BANG;
}

function crc32(bytes){
var t=bangCrc(),c=0xFFFFFFFF;
for(var i=0;i < bytes.length;i++)c=t[(c^bytes[i])&0xFF]^(c >>> 8);
c=(c^0xFFFFFFFF)>>> 0;
var s=c.toString(16);
while(s.length < 8)s="0" + s;
return s;
}




function taiNhuTrang(url){
return fetch(url,{credentials:"same-origin"})
.then(function(r){return r.ok?r.arrayBuffer():null;})
.catch(function(){return null;});
}


function doLech(m){
var ds=Object.keys(m.assets||{});
if(!ds.length)return Promise.resolve([]);
var ver=encodeURIComponent(m.version||"0");
return Promise.all(ds.map(function(rel){





var khoa=encodeURIComponent(m.assets[rel]||"")||ver;
return taiNhuTrang("/static/" + rel + "?v=" + khoa).then(function(buf){
if(!buf)return null;
return crc32(new Uint8Array(buf))===m.assets[rel]?null:rel;
});
})).then(function(kq){return kq.filter(Boolean);});
}


function veDai(tieuDe,chiTiet,nhanNut,khiBam){
if(document.getElementById("javis-fresh-bar"))return;
var css=document.createElement("style");
css.textContent=
"#javis-fresh-bar{position:fixed;left:50%;transform:translateX(-50%);top:14px;z-index:99999;" +
"display:flex;align-items:center;gap:12px;width:min(92vw,720px);box-sizing:border-box;padding:12px 16px;" +
"border-radius:12px;border:1px solid var(--yellow,#e0a800);background:var(--bg2,#1b1f2a);" +
"color:var(--text,#e8eaf0);font-size:16px;line-height:1.5;box-shadow:0 10px 30px rgba(0,0,0,.4)}" +
"#javis-fresh-bar .jf-txt{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}" +
"#javis-fresh-bar .jf-sub{display:block;margin-top:3px;font-size:14px;opacity:.8}" +



"#javis-fresh-bar button{flex:none;cursor:pointer;border-radius:8px;font-size:16px;line-height:1.25;" +
"padding:8px 16px;min-height:40px;font-family:inherit;font-weight:600;" +
"border:1px solid var(--btn-line,rgba(140,140,160,.5))}" +
"#javis-fresh-bar .jf-ok{background:var(--yellow,#e0a800);border-color:var(--yellow,#e0a800);" +
"color:var(--on-accent,#1a1a1a);font-weight:700}" +
"#javis-fresh-bar .jf-x{background:var(--btn-fill,transparent);color:var(--text,#e8eaf0)}" +
"#javis-fresh-bar .jf-x:hover{background:var(--btn-fill-hover,transparent)}" +
"@media(max-width:600px){#javis-fresh-bar{flex-wrap:wrap;gap:10px;top:max(12px,env(safe-area-inset-top))}" +
"#javis-fresh-bar .jf-txt{flex:1 0 100%}#javis-fresh-bar button{white-space:nowrap}}";
var bar=document.createElement("div");
bar.id="javis-fresh-bar";
bar.setAttribute("role","status");
var txt=document.createElement("div");
txt.className="jf-txt";
txt.textContent=tieuDe;
if(chiTiet){
var sub=document.createElement("span");
sub.className="jf-sub";
sub.textContent=chiTiet;
txt.appendChild(sub);
}
var ok=document.createElement("button");
ok.className="jf-ok";
ok.textContent=nhanNut;
ok.onclick=khiBam;
var x=document.createElement("button");
x.className="jf-x";
x.textContent=window.t("cs.fm_fix_later");
x.onclick=function(){bar.remove();};
bar.appendChild(txt);bar.appendChild(ok);bar.appendChild(x);
document.head.appendChild(css);
document.body.appendChild(bar);
}



function baoCoBanMoi(verMoi){
veDai(window.t("fresh.new_ver",{ver:verMoi}),
window.t("fresh.new_ver_sub"),window.t("fresh.reload"),function(){location.reload();});
}

function baoChayBanCu(ds,daThuTaiLai){
var ten=ds.slice(0,3).join(", ")
+(ds.length > 3?" " + window.t("fresh.more_files",{count:ds.length - 3}):"");
if(!daThuTaiLai){
veDai(window.t("fresh.stale_title"),
window.t("fresh.stale_sub",{ds:ten}),window.t("fresh.reload"),function(){
try{sessionStorage.setItem(KHOA_DA_TAI,"1");}catch(e){}
location.reload();
});
return;
}


veDai(window.t("fresh.stuck_title"),
window.t("fresh.stuck_sub",{phim:"Ctrl+Shift+R",phim_mac:"Cmd+Shift+R",ds:ten}),
window.t("common.retry"),function(){location.reload(true);});
}





function choSanRoiTaiLai(){
var batDau=Date.now(),dat=0;
function json(url){
return fetch(url,{credentials:"same-origin",cache:"no-store"})
.then(function(r){return r.ok?r.json():null;})
.catch(function(){return null;});
}
function thu(){
Promise.all([json("/app-version"),json("/static/i18n/vi.json")]).then(function(kq){
dat=(kq[0]&&kq[0].version&&kq[1])?dat + 1:0;
if(dat >=2||Date.now()- batDau > 90000){location.reload();return;}
setTimeout(thu,1000);
});
}
thu();
}
window.JavisReloadWhenReady=choSanRoiTaiLai;


var m=moc();
if(!m)return;







var LAST_VERSION_KEY="javis-fresh-version";
function clearVersionCaches(){
try{
for(var i=localStorage.length - 1;i >=0;i--){
var k=localStorage.key(i);
if(k&&k.indexOf("javis.batch.")===0)localStorage.removeItem(k);
}
}catch(e){}
}
try{
var seenVersion=localStorage.getItem(LAST_VERSION_KEY);
if(seenVersion !==m.version){
if(seenVersion)clearVersionCaches();
localStorage.setItem(LAST_VERSION_KEY,String(m.version||""));
}
}catch(e){}


var vanTay="";
try{
var chuoi=(m.version||"")+ "|" + Object.keys(m.assets||{}).sort().map(function(k){return k + ":" + m.assets[k];}).join(",");
vanTay=crc32(new TextEncoder().encode(chuoi));
}catch(e){vanTay="";}
function daDo(){try{return !!vanTay&&localStorage.getItem(KHOA_DA_DO)===vanTay;}catch(e){return false;}}
function ghiDaDo(ok){
try{if(ok&&vanTay)localStorage.setItem(KHOA_DA_DO,vanTay);else localStorage.removeItem(KHOA_DA_DO);}catch(e){}
}

var daThu=false;
try{daThu=sessionStorage.getItem(KHOA_DA_TAI)==="1";}catch(e){}

function kiemNoiDung(){
if(daDo())return;
doLech(m).then(function(ds){
ghiDaDo(!ds.length);
if(!ds.length){
try{sessionStorage.removeItem(KHOA_DA_TAI);}catch(e){}
return;
}
console.warn("[javis fresh] running a stale copy of:",ds.join(", "));
baoChayBanCu(ds,daThu);
});
}


if(document.readyState==="complete")setTimeout(kiemNoiDung,1200);
else window.addEventListener("load",function(){setTimeout(kiemNoiDung,1200);});




var daBao=false;
function kiemPhienBan(){
if(daBao||document.hidden)return;
fetch("/app-version",{credentials:"same-origin",cache:"no-store"})
.then(function(r){return r.ok?r.json():null;})
.then(function(d){
if(!d||!d.version||d.version===m.version)return;
daBao=true;


if(window.__javisUpdating){choSanRoiTaiLai();return;}
baoCoBanMoi(d.version);
})
.catch(function(){});
}

setInterval(kiemPhienBan,CHU_KY_MS);




var batDau=Date.now(),KHOA_TU_TAI="javis-fresh-autoreload";
function kiemSom(lan){
fetch("/app-version",{credentials:"same-origin",cache:"no-store"})
.then(function(r){return r.ok?r.json():null;})
.then(function(d){
if(!d||!d.version){throw new Error("chua");}
if(d.version===m.version||daBao)return;
var o=document.getElementById("chatInput");
var luc=0;
try{luc=Number(sessionStorage.getItem(KHOA_TU_TAI)||0);}catch(e){}
if(Date.now()- batDau < 120000&&!(o&&o.value.trim())&&Date.now()- luc > 30000){
try{sessionStorage.setItem(KHOA_TU_TAI,String(Date.now()));}catch(e){}
location.reload();
return;
}
daBao=true;
baoCoBanMoi(d.version);
})
.catch(function(){if(lan < 24)setTimeout(function(){kiemSom(lan + 1);},5000);});
}
setTimeout(function(){kiemSom(0);},2500);



try{
if("serviceWorker" in navigator&&window.isSecureContext){
window.addEventListener("load",function(){
setTimeout(function(){navigator.serviceWorker.register("/sw.js",{scope:"/"}).catch(function(){});},3000);
});
}
}catch(e){}
document.addEventListener("visibilitychange",function(){
if(!document.hidden)kiemPhienBan();
});
})();
