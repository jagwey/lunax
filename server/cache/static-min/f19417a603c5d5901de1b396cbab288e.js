














(function(){
"use strict";

function nav(){
try{
if(window.Alpine&&window.Alpine.store)return window.Alpine.store("nav")||null;
}catch(e){}
return null;
}

function goTo(id){
var s=nav();
if(!s)return false;
if(s.active===id)return true;
try{s.go(id);}catch(e){return false;}
return true;
}

function expand(){return goTo("chat");}
function collapse(){return goTo("home");}

function isOnChat(){
var s=nav();
return !!(s&&s.active==="chat");
}

function toggle(){return isOnChat()?collapse():expand();}

function bind(){
var btn=document.getElementById("chatZoomBtn");
if(btn)btn.addEventListener("click",function(){expand();});
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",bind);
else bind();

window.JavisChatStage={
expand:expand,
collapse:function(){},
toggle:toggle,


isOpen:function(){return false;},


showSide:function(){
var ok=expand();
setTimeout(function(){
var page=document.getElementById("chatPage");
if(page&&window.innerWidth < 860)page.classList.add("side-open");
},60);
return ok;
},
goHome:collapse,
};
})();
