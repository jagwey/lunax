











(function(){
"use strict";
var reg=null;

function coHoTro(){
return("serviceWorker" in navigator)&&("PushManager" in window)&&("Notification" in window);
}
function antoan(){return window.isSecureContext===true;}




var KHOA_TAT="javis.push.off";
function daTat(){try{return localStorage.getItem(KHOA_TAT)==="1";}catch(e){return false;}}
function nhoTat(tat){
try{if(tat)localStorage.setItem(KHOA_TAT,"1");else localStorage.removeItem(KHOA_TAT);}catch(e){}
}

function vichLyDo(){
if(!antoan())return window.t("push.err_khong_https");
if(!coHoTro())return window.t("push.err_khong_ho_tro");
if(Notification.permission==="denied")return window.t("push.err_bi_chan");
return "";
}

function b64ToU8(base64){
var pad="=".repeat((4 -(base64.length%4))%4);
var raw=atob((base64 + pad).replace(/-/g,"+").replace(/_/g,"/"));
var out=new Uint8Array(raw.length);
for(var i=0;i < raw.length;i++)out[i]=raw.charCodeAt(i);
return out;
}

async function dangKySW(){
if(reg)return reg;
if(!coHoTro()||!antoan())return null;

reg=await navigator.serviceWorker.register("/sw.js",{scope:"/"});
await navigator.serviceWorker.ready;
return reg;
}

async function dangBat(){
if(!coHoTro()||!antoan()||Notification.permission !=="granted")return false;
try{
var r=await dangKySW();
if(!r)return false;
return !!(await r.pushManager.getSubscription());
}catch(e){return false;}
}

async function bat(){
var vi=vichLyDo();
if(vi)return{ok:false,error:vi};
try{
var quyen=await Notification.requestPermission();
if(quyen !=="granted")return{ok:false,error:window.t("push.err_chua_cho_phep")};
var r=await dangKySW();
if(!r)return{ok:false,error:window.t("push.err_service_worker")};
var key=(await(await fetch("/push/key")).json()).key;
if(!key)return{ok:false,error:window.t("push.err_thieu_vapid")};
var sub=await r.pushManager.getSubscription();


if(sub){
var cu=sub.options&&sub.options.applicationServerKey;
var khop=cu&&btoa(String.fromCharCode.apply(null,new Uint8Array(cu)))
.replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")===key;
if(!khop){try{await sub.unsubscribe();}catch(e){}sub=null;}
}
if(!sub){
sub=await r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64ToU8(key)});
}
var res=await fetch("/push/subscribe",{
method:"POST",headers:{"Content-Type":"application/json"},
body:JSON.stringify({subscription:sub.toJSON(),nhan:navigator.userAgent.slice(0,110)}),
});
var d=await res.json();
if(d.ok)nhoTat(false);
return d.ok?{ok:true}:{ok:false,error:d.error||window.t("push.err_may_chu_tu_choi")};
}catch(e){
return{ok:false,error:(e&&e.message)||String(e)};
}
}

async function tat(){
nhoTat(true);
try{
var r=await dangKySW();
var sub=r&&(await r.pushManager.getSubscription());
if(sub){
await fetch("/push/unsubscribe",{
method:"POST",headers:{"Content-Type":"application/json"},
body:JSON.stringify({endpoint:sub.endpoint}),
});
await sub.unsubscribe();
}
return{ok:true};
}catch(e){return{ok:false,error:(e&&e.message)||String(e)};}
}



async function thu(){
try{
var d=await(await fetch("/push/test",{method:"POST"})).json();
var tb=d.devices||[];
if(!tb.length)return{ok:false,error:window.t("push.err_chua_co_thiet_bi")};
var hong=tb.filter(function(x){return !x.ok;});
if(!hong.length)return{ok:true,so:tb.length};
var mot=hong[0];
return{ok:false,so:tb.length,soHong:hong.length,
error:window.t("push.err_dv_khong_nhan",{dv:mot.dich_vu})
+(mot.ma?" (HTTP " + mot.ma + ")":"")
+(mot.loi?": " + String(mot.loi).slice(0,90):"")};
}catch(e){return{ok:false,error:(e&&e.message)||String(e)};}
}


async function thietBi(){
try{return(await(await fetch("/push/key")).json()).devices||[];}
catch(e){return[];}
}


if("serviceWorker" in navigator){
navigator.serviceWorker.addEventListener("message",function(ev){
var d=ev.data||{};
if(d.type !=="javis-open-inbox")return;
try{if(window.JavisInbox)window.JavisInbox.moTu(d.url||"");}catch(e){}
});
}




function tuNoiLai(){
if(!coHoTro()||!antoan()||Notification.permission !=="granted"||daTat())return;
setTimeout(function(){bat();},2500);
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",tuNoiLai);
else tuNoiLai();

window.JavisPush={batDuoc:function(){return coHoTro()&&antoan();},
lyDo:vichLyDo,dangBat:dangBat,bat:bat,tat:tat,thu:thu,
thietBi:thietBi};
})();
