


























(function(){
"use strict";
var KEY_LUC="javis.install.nhac_luc";
var KEY_TAT="javis.install.tat_nhac";
var MOT_NGAY=24*60*60*1000;
var CHO_TRUOC_KHI_HIEN=12000;

function doc(k){try{return localStorage.getItem(k);}catch(e){return null;}}
function ghi(k,v){try{localStorage.setItem(k,v);}catch(e){}}

function daLaApp(){
try{
return window.matchMedia("(display-mode: standalone)").matches
||window.navigator.standalone===true;
}catch(e){return false;}
}


function laIOS(){
var ua=navigator.userAgent||"";
return /iP(hone|ad|od)/.test(ua)
||(navigator.platform==="MacIntel"&&(navigator.maxTouchPoints||0)> 1);
}
function laDienThoai(){
try{
return window.matchMedia("(max-width: 860px)").matches
||window.matchMedia("(pointer: coarse)").matches;
}catch(e){return false;}
}

function denHen(){
if(doc(KEY_TAT)==="1")return false;
var luc=Number(doc(KEY_LUC)||0);
return !luc||(Date.now()- luc)>=MOT_NGAY;
}

function dong(el){if(el&&el.parentNode)el.parentNode.removeChild(el);}

function ve(tuMenu){
var ios=laIOS();
var coNutCai=!!(window.JavisInstall&&window.JavisInstall.coHopCai());
var than=ios
?'<ol class="inud-buoc">'
+ '<li>' + window.t("instl.ios1_a")+ ' <b>' + window.t("instl.ios1_b")+ '</b> ' + window.t("instl.ios1_c")+ '</li>'
+ '<li>' + window.t("instl.ios2_a")+ ' <b>' + window.t("instl.ios2_b")+ '</b>.</li>'
+ '<li>' + window.t("instl.tap")+ ' <b>' + window.t("instl.ios3_b")+ '</b> ' + window.t("instl.ios3_c")+ '</li></ol>'
:(coNutCai
?'<p class="inud-mo">' + window.t("instl.tap")+ ' <b>' + window.t("instl.cai")+ '</b>, ' + window.t("instl.tap_note")+ '</p>'
:'<ol class="inud-buoc">'
+ '<li>' + window.t("instl.menu1_a")+ ' <b>menu</b> ' + window.t("instl.menu1_b")+ '</li>'
+ '<li>' + window.t("instl.menu2_a")+ ' <b>' + window.t("instl.menu2_b")+ '</b> ' + window.t("instl.menu2_or")+ ' <b>' + window.t("instl.menu2_c")+ '</b>.</li></ol>');

var el=document.createElement("div");
el.className="inud-wrap";
el.setAttribute("role","dialog");
el.setAttribute("aria-label",window.t("instl.title"));
el.innerHTML=
'<div class="inud-nen"></div>'
+ '<div class="inud-hop">'
+ '  <div class="inud-dau">'
+ '    <img class="inud-icon" src="/static/icon-192.png" alt="">'
+ '    <div class="inud-tieude">'
+ '      <b>' + window.t("instl.title")+ '</b>'
+ '      <span>' + window.t("instl.sub_a")+ ' <b>' + window.t("instl.sub_b")+ '</b> ' + window.t("instl.sub_c")+ '</span>'
+ '    </div>'
+ '  </div>'
+ than
+ '  <div class="inud-nut">'

+(tuMenu?"":'    <button type="button" class="inud-tat" id="inudTat">' + window.t("instl.tat")+ '</button>')
+ '    <span class="inud-day"></span>'
+ '    <button type="button" class="inud-sau" id="inudSau">' + window.t("instl.sau")+ '</button>'
+(coNutCai&&!ios?'    <button type="button" class="inud-cai" id="inudCai">' + window.t("instl.cai")+ '</button>':"")
+ '  </div>'
+ '</div>';
document.body.appendChild(el);




ghi(KEY_LUC,String(Date.now()));

var sau=el.querySelector("#inudSau");
var tat=el.querySelector("#inudTat");
var cai=el.querySelector("#inudCai");
if(sau)sau.onclick=function(){dong(el);};
if(tat)tat.onclick=function(){ghi(KEY_TAT,"1");dong(el);};
if(cai)cai.onclick=async function(){
cai.disabled=true;
var xong=await window.JavisInstall.moHopCai();
dong(el);

if(xong){ghi(KEY_TAT,"1");goNutMenu();}
};
var nen=el.querySelector(".inud-nen");
if(nen)nen.onclick=function(){dong(el);};
document.addEventListener("keydown",function esc(e){
if(e.key==="Escape"){dong(el);document.removeEventListener("keydown",esc);}
});
}

function thu(){
if(!laDienThoai()||daLaApp()||!denHen())return;
if(document.querySelector(".inud-wrap"))return;
ve();
}


function moHuongDan(){
if(daLaApp())return;
dong(document.querySelector(".inud-wrap"));


document.body.classList.remove("nav-open");
var nen=document.getElementById("navBackdrop");
if(nen)nen.hidden=true;
ve(true);
}


function veNutMenu(b){
var chu=window.t("instl.rail");


b.innerHTML=(typeof window.ic==="function"?window.ic("download"):"")
+ '<span class="rf-install-chu">' + chu + "</span>"
+ '<span class="rf-install-short">' + window.t("instl.rail_short")+ "</span>";
b.title=chu;
b.setAttribute("aria-label",chu);
}
function ganNutMenu(){
if(!laDienThoai()||daLaApp())return;
var chan=document.querySelector(".rail-foot");
if(!chan||chan.querySelector(".rf-install"))return;
var b=document.createElement("button");
b.type="button";
b.className="rf-install";
veNutMenu(b);
b.onclick=moHuongDan;

chan.insertBefore(b,chan.querySelector(".rf-star"));
}
function goNutMenu(){dong(document.querySelector(".rail-foot .rf-install"));}


window.addEventListener("appinstalled",function(){ghi(KEY_TAT,"1");goNutMenu();});
window.addEventListener("javis:i18n",function(){
var b=document.querySelector(".rail-foot .rf-install");
if(b)veNutMenu(b);
});

function batDau(){ganNutMenu();setTimeout(thu,CHO_TRUOC_KHI_HIEN);}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",batDau);
else batDau();

window.JavisInstallNudge={thu:thu,moHuongDan:moHuongDan,denHen:denHen,laIOS:laIOS,laDienThoai:laDienThoai};
})();
