






(function(){
"use strict";
try{
var h=location.hostname||"";
var ip= /^\d{1,3}(\.\d{1,3}){3}$/.test(h)||h.indexOf(":")!==-1;
if(!ip||location.protocol !=="http:"||h==="127.0.0.1")return;
if(/[?&]stay=1(&|$)/.test(location.search)){
try{sessionStorage.setItem("javis.stayIp","1");}catch(e){}
return;
}
try{if(sessionStorage.getItem("javis.stayIp"))return;}catch(e){}
fetch("/domain/auto",{cache:"no-store"})
.then(function(r){return r.ok?r.json():null;})
.then(function(d){
var url=d&&d.url;
if(typeof url==="string"&& /^https:\/\/[a-z0-9.-]+$/i.test(url)){
location.replace(url + location.pathname + location.search + location.hash);
}
})
.catch(function(){});
}catch(e){}
})();
