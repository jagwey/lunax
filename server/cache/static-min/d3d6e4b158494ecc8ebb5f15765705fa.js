











(function(){
"use strict";


var PAGES=["home","chat","settings","workspace","teams","skills","chatbots","conversations","files",
"terminal","coding","tasks","webhooks","learn","models","channels","mcp","plugins",
"packs","logs","account","usage","logins","pet","share"];




var GROUPS=["bo_nao","nang_luc","viec","ket_noi","he_thong"];
var ACTIONS=["open_page","open_file","open_task","scroll","open_group","sidebar"];



var SCROLLS=["top","bottom","page_top","page_bottom","chat_top","chat_bottom"];






function tw(k,v){
if(typeof window !=="undefined"&&window.t)return window.t(k,v);
var s=k;
try{s=require("./i18n/vi.json")[k]||k;}catch(e){}
return String(s).replace(/\{(\w+)\}/g,function(m,ten){
return(v&&v[ten]!=null)?String(v[ten]):m;
});
}

function validate(frame){
frame=frame||{};
var action=String(frame.action||"");
var target=String(frame.target||"").trim();
if(ACTIONS.indexOf(action)< 0)return{ok:false,error:tw("ui.err_action",{action:action})};
if(action==="open_page"){

if(target==="kanban"||target==="selfimprove")target="tasks";
if(PAGES.indexOf(target)< 0)return{ok:false,error:tw("ui.err_page",{page:target})};
}else if(action==="open_file"){
var p=target.replace(/\\/g,"/");
if(!p)return{ok:false,error:tw("ui.err_no_path")};
if(p.charAt(0)==="/"||p.charAt(0)==="~"|| /^[a-zA-Z]:/.test(p)|| /^[a-z]+:\/\//i.test(p)
||p.split("/").indexOf("..")>=0){
return{ok:false,error:tw("ui.err_path_relative")};
}
target=p.replace(/^\.\//,"");
}else if(action==="open_task"){
if(!target||!/^[\w.\-:]+$/.test(target))return{ok:false,error:tw("ui.err_task_id")};
}else if(action==="scroll"){
if(SCROLLS.indexOf(target)< 0)return{ok:false,error:tw("ui.err_scroll",{list:SCROLLS.join(", ")})};
}else if(action==="open_group"){
if(target==="code")target="nang_luc";
if(GROUPS.indexOf(target)< 0)return{ok:false,error:tw("ui.err_group",{group:target})};
}else if(action==="sidebar"){
if(target !=="open"&&target !=="close")return{ok:false,error:tw("ui.err_sidebar")};
}
return{ok:true,action:action,target:target};
}

if(typeof module !=="undefined"&&module.exports)module.exports={validate:validate,PAGES:PAGES,GROUPS:GROUPS,SCROLLS:SCROLLS};
if(typeof document==="undefined")return;

function sleep(ms){return new Promise(function(r){setTimeout(r,ms);});}

function cuonDuoc(el){
if(!el||el.scrollHeight - el.clientHeight <=4)return false;
var oy="";
try{oy=window.getComputedStyle(el).overflowY;}catch(e){oy="auto";}
return oy==="auto"||oy==="scroll"||oy==="overlay";
}








function khungCuonTrang(){
var cview=document.getElementById("cview");
if(!cview||!cview.getClientRects().length)return null;
var body=document.getElementById("cviewBody");
if(cuonDuoc(body))return body;
var goc=body||cview,tot=null;
var con=goc.querySelectorAll("*");
for(var i=0;i < con.length;i++){
if(!cuonDuoc(con[i])||!con[i].getClientRects().length)continue;
if(!tot||con[i].clientHeight > tot.clientHeight)tot=con[i];
}
return tot;
}

async function execute(v){
if(v.action==="open_page"){
if(window.JavisNav&&typeof window.JavisNav.go==="function"){window.JavisNav.go(v.target);return{ok:true,detail:""};}
return{ok:false,detail:tw("ui.err_nav_not_ready")};
}
if(v.action==="open_file"){
if(typeof window.JavisOpenVaultPath==="function"){window.JavisOpenVaultPath(v.target);return{ok:true,detail:""};}
if(typeof window.JavisEditFile==="function"){window.JavisEditFile(v.target);return{ok:true,detail:""};}
return{ok:false,detail:tw("ui.err_opener_not_ready")};
}
if(v.action==="open_task"){
if(window.JavisNav&&typeof window.JavisNav.go==="function")window.JavisNav.go("tasks");

for(var i=0;i < 30;i++){
var nv=window.JavisTasks;
if(nv&&typeof nv.ready==="function"&&nv.ready()){
var shown=false;
try{shown=await nv.show(v.target);}catch(e){}
return shown?{ok:true,detail:""}:{ok:false,detail:tw("ui.err_task_missing")};
}
await sleep(100);
}
return{ok:false,detail:tw("ui.err_kanban_slow")};
}
if(v.action==="open_group"){
if(window.JavisNav&&typeof window.JavisNav.openGroup==="function"){
return window.JavisNav.openGroup(v.target)
?{ok:true,detail:""}:{ok:false,detail:tw("ui.err_group_missing")};
}
return{ok:false,detail:tw("ui.err_nav_not_ready")};
}
if(v.action==="sidebar"){
if(window.JavisNav&&typeof window.JavisNav.setCollapsed==="function"){
window.JavisNav.setCollapsed(v.target==="close");
return{ok:true,detail:""};
}
return{ok:false,detail:tw("ui.err_nav_not_ready")};
}
if(v.action==="scroll"){
var len=v.target.indexOf("top")>=0;
var pham_vi=v.target.indexOf("page")===0?"page":(v.target.indexOf("chat")===0?"chat":"auto");
var chat=document.getElementById("chatArea");
var el=null,ten="";
if(pham_vi !=="chat"){
el=khungCuonTrang();


ten=el&&el===chat?tw("ui.scroll_chat"):tw("ui.scroll_page");
}
if(!el&&pham_vi !=="page"){
el=chat;
ten=tw("ui.scroll_chat");
if(el&&!cuonDuoc(el)){el=null;ten="";}
}
if(!el){
if(pham_vi==="page")return{ok:false,detail:tw("ui.scroll_no_page")};

window.scrollTo({top:len?0:document.body.scrollHeight,behavior:"smooth"});
return{ok:true,detail:tw("ui.scroll_window")};
}
try{el.scrollTo({top:len?0:el.scrollHeight,behavior:"smooth"});}
catch(e){el.scrollTop=len?0:el.scrollHeight;}
return{ok:true,detail:ten};
}
return{ok:false,detail:tw("ui.err_unsupported")};
}

function send(obj){
try{if(typeof window.JavisWsSend==="function")window.JavisWsSend(obj);}catch(e){}
}

function currentSid(){
try{return(window.JavisSessions&&window.JavisSessions.current())||"";}catch(e){return "";}
}

async function handle(frame){
frame=frame||{};
var id=String(frame.id||"");
if(!id)return;
var want=String(frame.session_id||"");
if(want&&want !==currentSid()){send({action:"ui_result",id:id,ok:false,skipped:true,detail:""});return;}
var v=validate(frame);
if(!v.ok){send({action:"ui_result",id:id,ok:false,detail:v.error});return;}
var r;
try{r=await execute(v);}catch(e){r={ok:false,detail:String(e&&e.message||e)};}
send({action:"ui_result",id:id,ok:!!r.ok,detail:r.detail||""});
try{if(window.JavisUiActions&&typeof window.JavisUiActions.onDone==="function")window.JavisUiActions.onDone(v,r);}catch(e){}
}

window.JavisUiActions={validate:validate,handle:handle,PAGES:PAGES,GROUPS:GROUPS,onDone:null};
})();
