






(function(){
function init(){
var mq=window.matchMedia("(max-width: 860px)");
var railEl=document.querySelector(".rail");





var headerRoot=document.querySelector(".hud-top");
var newChatBtn=document.getElementById("newChatBtn");
var origNewChatParent=newChatBtn?newChatBtn.parentElement:null;
var notificationTrigger=document.getElementById("notificationTrigger");
var origNotificationParent=notificationTrigger?notificationTrigger.parentElement:null;
var origNotificationNext=notificationTrigger?notificationTrigger.nextSibling:null;
function placeHeader(){
if(!headerRoot)return;
if(mq.matches){
if(notificationTrigger&&notificationTrigger.parentElement !==headerRoot){
var navToggle=document.getElementById("navToggle");
if(navToggle&&navToggle.parentElement===headerRoot)headerRoot.insertBefore(notificationTrigger,navToggle.nextSibling);
else headerRoot.insertBefore(notificationTrigger,headerRoot.firstChild);
}
if(newChatBtn&&newChatBtn.parentElement !==headerRoot)headerRoot.appendChild(newChatBtn);
}else{
if(newChatBtn&&origNewChatParent&&newChatBtn.parentElement !==origNewChatParent)origNewChatParent.appendChild(newChatBtn);
if(notificationTrigger&&origNotificationParent&&notificationTrigger.parentElement !==origNotificationParent){
if(origNotificationNext&&origNotificationNext.parentElement===origNotificationParent){
origNotificationParent.insertBefore(notificationTrigger,origNotificationNext);
}else{
origNotificationParent.appendChild(notificationTrigger);
}
}
}
}


var sysHost=null,sysBtns=null,sysLbl=null,moved=[];
function ensureSysHost(){
if(sysHost||!railEl)return;
sysHost=document.createElement("div");
sysHost.className="rail-sys";
sysLbl=document.createElement("div");
sysLbl.className="rail-sys-lbl";
sysLbl.textContent=window.t("nav.group.he_thong");
sysHost.appendChild(sysLbl);
sysBtns=document.createElement("div");
sysBtns.className="rail-sys-btns";
sysHost.appendChild(sysBtns);
var foot=railEl.querySelector(".rail-foot");
railEl.insertBefore(sysHost,foot||null);
}


function moveEl(el,toBtns,toFoot){
if(!el)return;
ensureSysHost();
if(!sysHost)return;
moved.push({el:el,parent:el.parentElement,next:el.nextSibling});
var foot=toFoot&&railEl&&railEl.querySelector(".rail-foot");
if(foot)foot.insertBefore(el,foot.querySelector(".rail-collapse-btn"));
else(toBtns?sysBtns:sysHost).appendChild(el);
}
function traVe(m){
if(m.next&&m.next.parentElement===m.parent)m.parent.insertBefore(m.el,m.next);
else m.parent.appendChild(m.el);
}





function boSysHost(){
if(sysHost&&sysHost.parentElement)sysHost.parentElement.removeChild(sysHost);
sysHost=null;sysBtns=null;sysLbl=null;
}
function placeSystem(){
if(mq.matches){
if(!moved.length){
moveEl(document.querySelector(".navbar-brain"),false);
moveEl(document.getElementById("soundToggle"),true,true);
moveEl(document.getElementById("themeToggle"),true,true);



}



if(sysHost&&!sysHost.querySelector(".navbar-brain, #themeToggle")){
var cu=moved;moved=[];

cu.forEach(function(m){if(m.el.parentElement&&m.el.parentElement !==m.parent)traVe(m);});
boSysHost();
}
}else if(moved.length){
moved.forEach(traVe);
moved=[];
boSysHost();
}else{
boSysHost();
}
}






var chatInput=document.getElementById("chatInput");
function setPlaceholder(){
if(!chatInput)return;
var khoa=mq.matches?"mchat.input_ph_short":"bar.input_ph";
var chu=window.t(khoa);



if(chu===khoa)return;
chatInput.setAttribute("placeholder",chu);
}


var reset=document.getElementById("resetBtn");
if(newChatBtn&&reset)newChatBtn.addEventListener("click",function(){
reset.click();
if(chatInput){try{chatInput.focus();}catch(e){}}
});


var toggle=document.getElementById("navToggle");
var backdrop=document.getElementById("navBackdrop");


var NGAN_DONG=400,moLuc=0;
function openNav(){document.body.classList.add("nav-open");if(backdrop)backdrop.hidden=false;moLuc=Date.now();}
function closeNav(){document.body.classList.remove("nav-open");if(backdrop)backdrop.hidden=true;}
function closeByTap(){if(Date.now()- moLuc >=NGAN_DONG)closeNav();}
if(toggle)toggle.addEventListener("click",function(){
document.body.classList.contains("nav-open")?closeByTap():openNav();
});
if(backdrop)backdrop.addEventListener("click",closeByTap);
document.addEventListener("keydown",function(e){if(e.key==="Escape")closeNav();});
if(railEl)railEl.addEventListener("click",function(e){
if(e.target.closest(".rail-item")&&mq.matches)closeNav();
});







var brainMaxBtn=document.getElementById("brainMaxBtn");
function refitGraph(delay){
setTimeout(function(){
try{
var g=window.__javisGraph;
if(g&&typeof g.refit==="function")g.refit(360);
else if(g&&typeof g.resize==="function")g.resize();
}catch(e){}
},delay||60);
}
function setBrainMax(on){
document.body.classList.toggle("brain-max",!!on);
if(brainMaxBtn){
brainMaxBtn.setAttribute("aria-pressed",on?"true":"false");
brainMaxBtn.title=on?window.t("mchat.brain_min_title")
:window.t("orb.max_title");
}
refitGraph(340);
}
if(brainMaxBtn)brainMaxBtn.addEventListener("click",function(){
setBrainMax(!document.body.classList.contains("brain-max"));
});


function syncBrainMax(){
if(!mq.matches&&document.body.classList.contains("brain-max"))setBrainMax(false);
}

















var vv=window.visualViewport;
var rootStyle=document.documentElement.style;
var mocCao=0,kbHen=0,vuaGo=false,vuaMo=false;
function dangGo(){
var a=document.activeElement;
if(!a||a===document.body)return false;
var tag=(a.tagName||"").toLowerCase();
if(tag==="textarea"||a.isContentEditable)return true;
if(tag !=="input")return false;
return !/^(button|checkbox|radio|range|color|file|submit|reset|image|hidden)$/i.test(a.type||"");
}
function syncKeyboard(){
kbHen=0;
if(!vv)return;
var go=dangGo();
if(!go||!mocCao)mocCao=Math.max(go?mocCao:0,vv.height);
var mo=mq.matches&&go&&mocCao - vv.height > 120;
document.body.classList.toggle("kb-open",mo);
if(mo){
rootStyle.setProperty("--vv-h",Math.round(vv.height)+ "px");
rootStyle.setProperty("--vv-top",Math.max(0,Math.round(vv.offsetTop))+ "px");
rootStyle.setProperty("--vv-ptop",Math.max(0,Math.round(vv.pageTop))+ "px");
}else{
rootStyle.removeProperty("--vv-h");
rootStyle.removeProperty("--vv-top");
rootStyle.removeProperty("--vv-ptop");
}
if(mq.matches&&!go&&Math.abs((vv.scale||1)- 1)< 0.01&&vv.height > 200){
rootStyle.setProperty("--app-h",Math.round(vv.height)+ "px");

if(vuaGo&&(window.scrollY||document.documentElement.scrollTop))window.scrollTo(0,0);
}else if(!mq.matches){
rootStyle.removeProperty("--app-h");
}



if(mq.matches&&vuaMo&&!mo&&(window.scrollY||document.documentElement.scrollTop))window.scrollTo(0,0);
vuaMo=mo;
vuaGo=go;
}
function henKeyboard(){
if(!kbHen)kbHen=(window.requestAnimationFrame||setTimeout)(syncKeyboard);
}
if(vv){
vv.addEventListener("resize",henKeyboard);
vv.addEventListener("scroll",henKeyboard);
document.addEventListener("focusin",henKeyboard);

document.addEventListener("focusout",function(){henKeyboard();setTimeout(syncKeyboard,350);});
window.addEventListener("orientationchange",function(){mocCao=0;setTimeout(syncKeyboard,400);});
}









function pageToTop(){
if(!mq.matches||dangGo())return;
if(window.scrollY||document.documentElement.scrollTop||document.body.scrollTop)window.scrollTo(0,0);
}
window.addEventListener("scroll",pageToTop,{passive:true});
window.addEventListener("pageshow",function(){pageToTop();setTimeout(pageToTop,300);});
window.addEventListener("load",function(){setTimeout(pageToTop,300);});
document.addEventListener("visibilitychange",function(){if(!document.hidden)setTimeout(pageToTop,60);});
document.addEventListener("touchstart",pageToTop,{capture:true,passive:true});

function applyAll(){placeHeader();placeSystem();setPlaceholder();syncBrainMax();syncKeyboard();}
applyAll();



window.addEventListener("javis:i18n",function(){
setPlaceholder();
if(sysLbl)sysLbl.textContent=window.t("nav.group.he_thong");
if(brainMaxBtn){
var dangBung=document.body.classList.contains("brain-max");
brainMaxBtn.title=dangBung?window.t("mchat.brain_min_title"):window.t("orb.max_title");
}
});


var onChange=function(){applyAll();if(!mq.matches)closeNav();};
if(mq.addEventListener)mq.addEventListener("change",onChange);
else if(mq.addListener)mq.addListener(onChange);
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);
else init();
})();
