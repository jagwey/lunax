















(function(){
"use strict";

function icon(ten){
try{return window.ic?window.ic(ten):"";}catch(e){return "";}
}

function chu(khoa,roiVe){
try{var s=window.t&&window.t(khoa);return s&&s !==khoa?s:roiVe;}
catch(e){return roiVe;}
}

function quaApi(text){
if(!navigator.clipboard||!window.isSecureContext)return Promise.reject();
try{return Promise.resolve(navigator.clipboard.writeText(text));}
catch(e){return Promise.reject(e);}
}



function quaTextarea(text){
var ta=document.createElement("textarea");
ta.value=text;
ta.setAttribute("readonly","");

ta.style.cssText="position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;padding:0;border:0";
document.body.appendChild(ta);
var ok=false;
try{
ta.select();
ta.setSelectionRange(0,ta.value.length);
ok=document.execCommand("copy");
}catch(e){ok=false;}
ta.remove();
return ok;
}



function nhay(btn,ok){
if(!btn)return;
if(btn.dataset.saoCu==null)btn.dataset.saoCu=btn.innerHTML;
var cu=btn.dataset.saoCu;
var moi=ok?icon("check"):icon("triangle-alert");
if(moi)btn.innerHTML=moi;
btn.classList.add(ok?"da-chep":"chep-loi");
btn.title=ok?chu("common.copied","Copied"):chu("common.copy_fail","Could not copy");
clearTimeout(btn._saoTimer);
btn._saoTimer=setTimeout(function(){
btn.innerHTML=cu;
delete btn.dataset.saoCu;
btn.classList.remove("da-chep","chep-loi");
if(btn.dataset.saoTitle)btn.title=btn.dataset.saoTitle;
},1200);
}



function chep(text,btn){
var s=String(text==null?"":text);
if(!s)return Promise.resolve(false);

if(btn&&btn.dataset.saoTitle==null&&btn.title)btn.dataset.saoTitle=btn.title;
var lui=function(){


var ok=quaTextarea(s);
nhay(btn,ok);
if(!ok){try{window.prompt(chu("common.copy_manual","Copy this by hand:"),s);}catch(e){}}
return ok;
};


if(!navigator.clipboard||!window.isSecureContext)return Promise.resolve(lui());
return quaApi(s).then(function(){nhay(btn,true);return true;}).catch(lui);
}

window.JavisCopy=chep;
})();
