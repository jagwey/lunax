






























(function(){
"use strict";

var TOI_THIEU=2;
var CACH_TOI_DA=11;
var CACH_TOI_THIEU=4;
var HEP=860;
var DAI_XEM_TRUOC=70;

var chatArea=null,boc=null,ray=null,hop=null,tam=null;
var moc=[];
var vanTruoc="";
var choDung=null,choScroll=0,choDong=null,choMo=null;
var TRE_MO=260;





function hepQua(){
try{return window.innerWidth < HEP;}catch(e){return false;}
}





function choNut(){
if(!chatArea||!chatArea.closest)return null;
var khung=chatArea.closest(".hud-right, .chatpage-main");
return khung?khung.querySelector(".panel-label .panel-acts, .chatpage-bar"):null;
}

function gonChu(s){
s=String(s==null?"":s).replace(/\s+/g," ").trim();
return s.length > DAI_XEM_TRUOC?s.slice(0,DAI_XEM_TRUOC - 1)+ "…":s;
}



function tenTraLoi(el){
var md=el.dataset&&el.dataset.md !=null?el.dataset.md:"";
if(window.JavisVisibleMarkdown){try{md=window.JavisVisibleMarkdown(md);}catch(e){}}
var dong=String(md||el.textContent||"").split("\n").map(function(x){return x.trim();})
.filter(function(x){return x&&!/^(```|\||---|!\[)/.test(x);});
var tieuDe=dong.filter(function(x){return /^#{1,6}\s/.test(x);})[0];
var t=(tieuDe||dong[0]||"")
.replace(/^#{1,6}\s+/,"").replace(/^([-*+]|\d+[.)])\s+/,"")
.replace(/\[([^\]]*)\]\([^)]*\)/g,"$1").replace(/[*_`~]+/g,"");
return gonChu(t);
}


function docMoc(){
var ds=[];
if(!chatArea)return ds;
var els=chatArea.querySelectorAll(".msg-user, .msg-javis[data-pinned]");
for(var i=0;i < els.length;i++){
var el=els[i];
if(el.classList.contains("msg-javis")){
ds.push({el:el,text:tenTraLoi(el)||window.t("cmark.answer_untitled"),ghim:true});
continue;
}


var t=el.dataset&&el.dataset.text !=null?el.dataset.text:el.textContent;
t=gonChu(t);
if(!t)t=window.t("cmark.attachment_only");
ds.push({el:el,text:t});
}
return ds;
}

function dungBoc(){
if(boc)return boc;
boc=document.createElement("div");
boc.id="chatMarks";








boc.addEventListener("mouseenter",henMo);
boc.addEventListener("mouseleave",function(){clearTimeout(choMo);dongHop();});
boc.addEventListener("focusin",moHop);
boc.addEventListener("focusout",function(e){
if(!boc.contains(e.relatedTarget))dongHop();
});
boc.addEventListener("click",function(e){
var n=e.target.closest?e.target.closest("[data-cm]"):null;
if(!n)return;
e.preventDefault();
nhayToi(parseInt(n.getAttribute("data-cm"),10));
});
return boc;
}






function dangBoiDen(e){
if(e&&typeof e.buttons==="number"&&e.buttons !==0)return true;
try{
var sel=window.getSelection();
return !!(sel&&!sel.isCollapsed&&String(sel).trim());
}catch(err){return false;}
}

function henMo(e){
clearTimeout(choMo);
if(hop&&!hop.hidden){moHop(e);return;}
if(dangBoiDen(e))return;
choMo=setTimeout(function(){moHop();},TRE_MO);
}

function moHop(e){
clearTimeout(choDong);
if(dangBoiDen(e))return;
if(!hop||!moc.length)return;
hop.hidden=false;


var act=hop.querySelector(".cm-muc.active");
if(act&&act.scrollIntoView){
try{act.scrollIntoView({block:"nearest"});}catch(e){}
}
}



function dongHop(ngay){
clearTimeout(choDong);
if(ngay){if(hop)hop.hidden=true;return;}
choDong=setTimeout(function(){if(hop)hop.hidden=true;},220);
}

function nhayToi(i){
var m=moc[i];
if(!m||!chatArea)return;



var d=m.el.getBoundingClientRect().top - chatArea.getBoundingClientRect().top;
var toi=chatArea.scrollTop + d - 12;
try{chatArea.scrollTo({top:toi,behavior:"smooth"});}
catch(e){chatArea.scrollTop=toi;}
dongHop(true);
dongTam();
m.el.classList.add("cm-vua-nhay");
setTimeout(function(){m.el.classList.remove("cm-vua-nhay");},1200);
}








function capNhatDangDoc(){


if(!chatArea||!moc.length)return;
var moc0=chatArea.getBoundingClientRect().top
+ Math.min(180,chatArea.clientHeight*0.4);
var at=0;
for(var i=0;i < moc.length;i++){
if(moc[i].el.getBoundingClientRect().top <=moc0)at=i;else break;
}



if(ray){
var vach=ray.querySelectorAll(".cm-vach");
for(var k=0;k < vach.length;k++)vach[k].classList.toggle("active",k===at);
}

var so=boc&&boc.querySelector(".cm-nut-so");
if(so)so.textContent=(at + 1)+ "/" + moc.length;

var mucs=(boc||document).querySelectorAll(".cm-muc");
for(var j=0;j < mucs.length;j++)mucs[j].classList.toggle("active",j===at);
if(tam){
var tm=tam.querySelectorAll(".cm-muc");
for(var q=0;q < tm.length;q++)tm[q].classList.toggle("active",q===at);
}
}

function mucHtml(){
var h="";
for(var i=0;i < moc.length;i++){
h +='<button type="button" class="cm-muc' +(moc[i].ghim?" cm-ghim":"")+ '" data-cm="' + i + '">'
+ '<span class="cm-so">' +(moc[i].ghim?icGhim():(i + 1))+ "</span>" + escHtml(moc[i].text)+ "</button>";
}
return h;
}

function icGhim(){
return window.ic?window.ic("pin"):"";
}

function veLai(){
if(!chatArea)return;
moc=docMoc();
if(moc.length < TOI_THIEU){thaoRa();return;}
var hep=hepQua();



var van=(hep?"m|":"d|")+ moc.length + "|" + moc.map(function(m){return(m.ghim?"\u0001":"")+ m.text;}).join("");
var chu=(hep&&choNut())||chatArea;
var daGan=boc&&boc.parentNode===chu;
if(van===vanTruoc&&daGan){doCao();capNhatDangDoc();return;}
vanTruoc=van;

dungBoc();
if(hep){




boc.innerHTML='<button type="button" class="cm-nut" aria-haspopup="dialog">'
+ '<span class="cm-nut-ic" aria-hidden="true"></span>'
+ '<span class="cm-nut-so"></span></button>';
ray=null;hop=null;
boc.querySelector(".cm-nut").onclick=moTam;
}else{
boc.innerHTML='<div class="cm-ray" role="navigation" aria-label="'
+ escHtml(window.t("cmark.ray_aria"))+ '"></div>';
ray=boc.querySelector(".cm-ray");
var rayHtml="";
for(var i=0;i < moc.length;i++){
rayHtml +='<button type="button" class="cm-vach' +(moc[i].ghim?" cm-ghim":"")+ '" data-cm="' + i + '" tabindex="-1" '
+ 'aria-label="' + escHtml(moc[i].ghim?window.t("cmark.pinned_answer",{ten:moc[i].text})
:window.t("cmark.question_n",{so:i + 1}))+ '"></button>';
}



ray.innerHTML=rayHtml + '<div class="cm-hop" hidden>' + mucHtml()+ "</div>";
hop=ray.querySelector(".cm-hop");
dongTam();
}



if(!daGan){
if(chu===chatArea)chatArea.insertBefore(boc,chatArea.firstChild);


else if(chu.classList.contains("panel-acts"))chu.insertBefore(boc,chu.firstChild);
else chu.appendChild(boc);
}


try{chatArea.classList.toggle("cm-co-thanh",!hepQua());}catch(e){}
doCao();
capNhatDangDoc();
}





function moTam(){
dongTam();
tam=document.createElement("div");
tam.className="cm-tam-lop";
tam.innerHTML='<div class="cm-tam" role="dialog" aria-label="' + escHtml(window.t("cmark.sheet_title"))+ '">'
+ '<div class="cm-tam-dau"><b>' + window.t("cmark.sheet_title")+ '</b>'
+ '<button type="button" class="cm-tam-dong" aria-label="' + escHtml(window.t("common.close"))+ '">\u2715</button></div>'
+ '<div class="cm-tam-ds">' + mucHtml()+ "</div></div>";
document.body.appendChild(tam);
tam.addEventListener("click",function(e){


if(e.target===tam||(e.target.closest&&e.target.closest(".cm-tam-dong"))){dongTam();return;}
var n=e.target.closest?e.target.closest("[data-cm]"):null;
if(!n)return;
nhayToi(parseInt(n.getAttribute("data-cm"),10));
});
capNhatDangDoc();
var act=tam.querySelector(".cm-muc.active");
if(act&&act.scrollIntoView){try{act.scrollIntoView({block:"center"});}catch(e){}}
}
function dongTam(){
if(tam&&tam.parentNode)tam.parentNode.removeChild(tam);
tam=null;
}

function doCao(){
if(!ray||!chatArea||!moc.length)return;
var caoKhung=chatArea.clientHeight;
ray.style.height=caoKhung + "px";



var cho=Math.max(0,caoKhung - 48);
var cach=moc.length > 1?cho / (moc.length - 1):CACH_TOI_DA;
cach=Math.max(CACH_TOI_THIEU,Math.min(CACH_TOI_DA,cach));
ray.style.setProperty("--cm-cach",cach + "px");
}

function thaoRa(){
dongTam();
if(boc&&boc.parentNode)boc.parentNode.removeChild(boc);

try{if(chatArea)chatArea.classList.remove("cm-co-thanh");}catch(e){}
vanTruoc="";
moc=[];
}

function escHtml(s){
return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;")
.replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}

function hen(){
clearTimeout(choDung);
choDung=setTimeout(veLai,120);
}

function gan(){
chatArea=document.getElementById("chatArea");
if(!chatArea)return;



try{
new MutationObserver(hen).observe(chatArea,{childList:true});
}catch(e){}


chatArea.addEventListener("jv-pins",hen);
chatArea.addEventListener("scroll",function(){
if(choScroll)return;
choScroll=requestAnimationFrame(function(){choScroll=0;capNhatDangDoc();});
},{passive:true});
window.addEventListener("resize",hen);



try{
new MutationObserver(hen).observe(document.body,{attributes:true,attributeFilter:["class"]});
}catch(e){}




document.addEventListener("mousedown",function(e){
if(e.button !==0||!chatArea)return;

if(boc&&e.target&&boc.contains(e.target))return;
chatArea.classList.add("cm-dang-chon");
},true);
document.addEventListener("mouseup",function(){
if(chatArea)chatArea.classList.remove("cm-dang-chon");
},true);


document.addEventListener("keydown",function(e){if(e.key==="Escape"&&tam)dongTam();});
veLai();
}

if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",gan);
else gan();

window.JavisChatMarks={refresh:veLai,jump:nhayToi};
})();
