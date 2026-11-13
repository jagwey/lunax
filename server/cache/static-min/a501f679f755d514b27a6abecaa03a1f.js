












(function(){
"use strict";




const LOC=()=>(window.JavisI18n&&JavisI18n.locale())||"vi-VN";
function el(html){var d=document.createElement("div");d.innerHTML=html.trim();return d.firstChild;}
function esc(s){return(s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");}
function brain(){try{return(window.JavisSessions&&window.JavisSessions.brain())||"brain";}catch(e){return "brain";}}
function currentId(){try{return(window.JavisSessions&&window.JavisSessions.current())||null;}catch(e){return null;}}



function chatOnScreen(){
if(document.visibilityState&&document.visibilityState !=="visible")return false;
var area=document.getElementById("chatArea");
return !!(area&&area.getClientRects().length);
}

var readTimers={};
function markRead(sid){
if(!sid||readTimers[sid])return;

readTimers[sid]=setTimeout(function(){
delete readTimers[sid];
try{fetch("/sessions/" + encodeURIComponent(sid)+ "/read",{method:"POST"}).catch(function(){});}catch(e){}
},400);
}
function markCurrentRead(){
var sid=currentId();
if(sid&&chatOnScreen()){markRead(sid);clearDot(sid);}
}

function clearDot(sid){
if(cached&&cached.items)cached.items.forEach(function(x){if(x.id===sid)x.unread=false;});
if(!listEl)return;
var rows=listEl.querySelectorAll(".cside-item[data-sid]");
for(var i=0;i < rows.length;i++){
if(rows[i].getAttribute("data-sid")!==sid)continue;
rows[i].classList.remove("has-unread");
var dot=rows[i].querySelector(".ci-unread");
if(dot&&dot.parentNode)dot.parentNode.removeChild(dot);
}
}

function fmtT(ts){
try{
var d=new Date(ts*1000),now=new Date();
if(d.toDateString()===now.toDateString())
return d.toLocaleTimeString(LOC(),{hour:"2-digit",minute:"2-digit"});
var dd=String(d.getDate()).padStart(2,"0")+ "/" + String(d.getMonth()+ 1).padStart(2,"0");
return d.getFullYear()===now.getFullYear()?dd:dd + "/" + String(d.getFullYear()).slice(2);
}catch(e){return "";}
}

function groupOf(ts){
var d0=new Date();d0.setHours(0,0,0,0);
var start=d0.getTime() / 1000;


if(ts >=start)return window.t("sess.grp_hom_nay");
if(ts >=start - 86400)return window.t("sess.grp_hom_qua");
if(ts >=start - 6*86400)return window.t("sess.grp_7days");
return window.t("cs.cl_older");
}

var side=null,listEl=null,searchEl=null,searchTimer=null,refreshTimer=null;








var kenhLoc="";
var hamTaoMoi=null;





var hamTrangTri=null;


var TAB_KEY="javis.chatside.tab";
var tabHienTai="chat",cayEl=null;

function tabDaLuu(){
try{return localStorage.getItem(TAB_KEY)==="files"?"files":"chat";}
catch(e){return "chat";}
}






var PROJ_KEY="javis.chatside.project";
var projects=[];
var projBar=null;

function projKey(){return PROJ_KEY + "." + brain();}
function curProject(){
try{return localStorage.getItem(projKey())||"";}catch(e){return "";}
}
function setCurProject(id){
try{
if(id)localStorage.setItem(projKey(),id);
else localStorage.removeItem(projKey());
}catch(e){}
}
function projById(id){
for(var i=0;i < projects.length;i++)if(projects[i].id===id)return projects[i];
return null;
}


function projLabelHtml(){
var cur=curProject();
if(!cur)return ic("layers")+ " " + window.t("sess.proj_all");
if(cur==="none")return ic("circle")+ " " + window.t("sess.proj_none");
var p=projById(cur);
if(!p)return ic("layers")+ " " + window.t("sess.proj_all");
return projIcon(p)+ " " + esc(p.name);
}



function projIcon(p){return iconHtml((p||{}).icon)||ic("folder");}

async function post(url,fields){
var fd=new FormData();
Object.keys(fields||{}).forEach(function(k){fd.append(k,fields[k]);});
try{return await(await fetch(url,{method:"POST",body:fd})).json();}
catch(e){return{error:String(e)};}
}

async function loadProjects(){
try{
var d=await(await fetch("/projects?brain=" + encodeURIComponent(brain()))).json();
projects=d.projects||[];
}catch(e){projects=[];}


var cur=curProject();
if(cur&&cur !=="none"&&!projById(cur))setCurProject("");
renderProjBar();
renderProjChip();
fillProjTags();
}




function projTagHtml(pid){
var p=projById(pid);
return p?projIcon(p)+ '<span class="ci-proj-name">' + esc(p.name||"")+ '</span>':"";
}
function fillProjTags(){
if(!listEl)return;
listEl.querySelectorAll(".ci-proj[data-pid]").forEach(function(tag){
var p=projById(tag.getAttribute("data-pid"));
tag.innerHTML=projTagHtml(tag.getAttribute("data-pid"));
tag.title=p?window.t("sess.proj_tag_title",{ten:p.name||""}):"";
});
}

function renderProjBar(){
if(!projBar)return;
var cur=curProject();
projBar.innerHTML=
'<button class="cs-proj-cur" type="button" title="' + esc(window.t("sess.proj_pick_title"))+ '">' +
'<span class="cs-proj-name">' + projLabelHtml()+ '</span>' +
'<span class="cs-proj-caret">' + ic("chevron-down")+ '</span>' +
'</button>' +
(cur?'<button class="cs-proj-x" type="button" title="' + esc(window.t("sess.proj_clear_title"))+ '">' + ic("x")+ '</button>':'')+
'<button class="cs-proj-add" type="button" title="' + esc(window.t("sess.proj_add_title"))+ '">' + ic("folder-plus")+ '</button>';
projBar.querySelector(".cs-proj-cur").onclick=function(e){openProjMenu(e.currentTarget);};
projBar.querySelector(".cs-proj-add").onclick=function(){newProject();};
var x=projBar.querySelector(".cs-proj-x");
if(x)x.onclick=function(){chonProject("");};
}

function chonProject(id){
setCurProject(id);
shown=PAGE;
cached=null;
renderProjBar();
renderProjChip();
loadList();
}

function openProjMenu(anchor){
var cur=curProject();
var rows=[
{label:window.t("sess.proj_all"),icon:"layers",on:!cur,run:function(){chonProject("");}},
{label:window.t("sess.proj_none"),icon:"circle",on:cur==="none",run:function(){chonProject("none");}},
];
if(projects.length)rows.push({sep:true});
projects.forEach(function(p){
rows.push({
label:p.name,
icon:p.icon||"folder",
right:String(p.session_count||0),
on:cur===p.id,
run:function(){chonProject(p.id);},
pinIcon:p.pinned?"pin":"",







acts:[{icon:"ellipsis-vertical",title:window.t("sess.proj_acts"),
run:function(){openProjActs(anchor,p);}}],
});
});
rows.push({sep:true});
rows.push({label:window.t("sess.proj_new"),run:function(){newProject();}});

if(projects.length > 1&&window.JavisReorder){
rows.push({label:window.t("reorder.menu_projects"),icon:"arrow-up-down",run:function(){reorderProjects();}});
}
openMenu(anchor,rows);
}

function reorderProjects(){
var R=window.JavisReorder,b=brain();
R.open({title:window.t("reorder.title_projects"),
items:projects.map(function(p){return{id:p.id,label:p.name,icon:p.icon||"folder"};}),
save:function(ids){
return R.post("/projects/order",{brain:b,order:JSON.stringify(ids)}).then(function(res){
if(!res.ok)return(res.d&&res.d.error)||window.t("reorder.save_err");
return Promise.resolve(loadProjects()).then(function(){return "";});
});
}});
}


function reorderPins(pins){
var R=window.JavisReorder;
R.open({title:window.t("reorder.title_pins"),
items:pins.map(function(s){return{id:s.id,label:s.title||s.preview||window.t("sess.untitled"),icon:"pin"};}),
save:function(ids){
return R.post("/sessions/pin-order",{order:JSON.stringify(ids)}).then(function(res){
if(!res.ok)return(res.d&&res.d.error)||window.t("reorder.save_err");
cached=null;
return Promise.resolve(loadList()).then(function(){return "";});
});
}});
}




function openProjActs(anchor,p){
openMenu(anchor,[



{label:p.name,icon:p.icon||"folder",wrap:true,
run:function(){chonProject(p.id);}},
{sep:true},
{label:p.pinned?window.t("sess.proj_unpin"):window.t("sess.proj_pin"),
icon:"pin",run:function(){ghimProject(p);}},
{label:window.t("sess.proj_drawer"),icon:"sliders-horizontal",
run:function(){openProjDrawer(p.id);}},
{label:window.t("sess.proj_icon"),icon:"palette",
run:function(){
pickIcon(anchor,p.icon||"",function(v){
post("/projects/" + encodeURIComponent(p.id)+ "/update",{icon:v}).then(loadProjects);
});
}},
{label:window.t("proj.rename"),icon:"pencil",run:function(){renameProject(p);}},
{sep:true},
{label:window.t("sess.proj_delete"),icon:"trash-2",run:function(){delProject(p);}},
{sep:true},
{label:window.t("sess.proj_back"),icon:"chevron-left",
run:function(){openProjMenu(anchor);}},
]);
}

async function ghimProject(p){
await post("/projects/" + encodeURIComponent(p.id)+ "/pin",
{pinned:p.pinned?"0":"1"});
await loadProjects();


var neo=projBar&&projBar.querySelector(".cs-proj-cur");


if(neo)openProjMenu(neo);
}

async function newProject(){
var name=prompt(window.t("sess.proj_new_q"),"");
if(name==null||!name.trim())return;
var r=await post("/projects",{name:name.trim(),brain:brain()});
await loadProjects();
if(!r||!r.id)return;
chonProject(r.id);



try{if(window.JavisSessions)window.JavisSessions.new();}catch(e){}
quenPhienProj();
pdOnboard=true;
openProjDrawer(r.id);
}

async function renameProject(p){
var name=prompt(window.t("sess.proj_rename_q"),p.name||"");
if(name==null||!name.trim())return;
await post("/projects/" + encodeURIComponent(p.id)+ "/update",{name:name.trim()});
await loadProjects();
renderProjBar();
}

async function delProject(p){


var n=p.session_count||0;
if(!confirm(window.t("sess.proj_del_q",{ten:p.name||""})+ "\n\n" +
(n?window.t("sess.proj_del_n",{count:n})
:window.t("sess.proj_del_empty"))))return;
await post("/projects/" + encodeURIComponent(p.id)+ "/delete",{});
if(projChiTiet&&projChiTiet.id===p.id){projChiTiet=null;closeProjDrawer();}
quenPhienProj();
if(curProject()===p.id)setCurProject("");
await loadProjects();
loadList();
}













var PROJ_INSTR_MAX=4000;
var projChiTiet=null;
var projTab="instr";
var pdEl=null;
var pdLuuTimer=null;
var pdOnboard=false;


var pdFormFile=false,pdFileMode="search";

var pdCheDo="project";
var phienProj={sid:"",pid:"",title:"",archived:false};

function pdT(k,bien){return(window.t?window.t(k,bien):k);}


async function duAnCuaLuot(){
var sid=currentId();
var loc=curProject();
var locThat=(loc&&loc !=="none")?loc:"";


if(!sid)return locThat;
if(phienProj.sid===sid)return phienProj.pid;
var pid="",title="",archived=false;
try{
var r=await fetch("/sessions/" + encodeURIComponent(sid)+ "/meta");
if(r.ok){
var d=await r.json();
pid=(d&&d.project_id)||"";
title=(d&&d.title)||"";
archived=!!(d&&d.archived);
}else{

pid=locThat;
}
}catch(e){return locThat;}
phienProj={sid:sid,pid:pid,title:title,archived:archived};
return pid;
}

function quenPhienProj(){phienProj={sid:"",pid:"",title:"",archived:false};}





function renderTitle(){
var hosts=document.querySelectorAll(".cp-conv-host");
if(!hosts.length)return;
var sid=currentId();
var saved=!!(sid&&phienProj.sid===sid&&phienProj.title);
var text=saved?phienProj.title:pdT("top.new_chat");
hosts.forEach(function(h){
var old=h.querySelector(".cp-conv");
if(old&&old.dataset.sid===(sid||"")&&old.dataset.text===text)return;
var tip=saved?pdT("cs.cp_title_rename",{ten:text}):text;
h.innerHTML='<button class="cp-conv' +(saved?"":" is-new")+ '" type="button" title="' + esc(tip)+
'" aria-label="' + esc(tip)+ '"><span class="cp-conv-t">' + esc(text)+ "</span>" +
(saved?ic("pencil"):"")+ "</button>";
var b=h.querySelector(".cp-conv");
b.dataset.sid=sid||"";
b.dataset.text=text;
if(saved)b.onclick=function(){renSession({id:sid,title:text});};
});
}


async function renderProjChip(){
var hosts=document.querySelectorAll(".proj-chip-host");
if(!hosts.length)return;
var pid=await duAnCuaLuot();
renderTitle();
var p=pid?projById(pid):null;


if(pid&&!p&&!projects.length){
try{
var d=await(await fetch("/projects?brain=" + encodeURIComponent(brain()))).json();
projects=d.projects||[];
p=projById(pid);
}catch(e){}
}







var html=currentId()
?'<button class="cts-btn" type="button" title="' + esc(pdT("cts.open"))+ '">' +
ic("paperclip")+ "</button>" +
'<button class="cts-btn cts-share" type="button" title="' + esc(pdT("cts.share"))+ '"' +
' aria-label="' + esc(pdT("cts.share"))+ '">' + ic("share-2")+ "</button>"
:"";
if(p){
var meta="";
if(p.file_count)meta +='<span class="pc-n">' + ic("file-text")+(p.file_count)+ '</span>';
if(p.link_count)meta +='<span class="pc-n">' + ic("link")+(p.link_count)+ '</span>';
var coGi=!!(p.has_instructions||p.file_count||p.link_count);



html +='<button class="proj-chip' +(coGi?" co-gi":"")+ '" type="button" title="' +
esc(pdT("proj.chip_title"))+ '">' +
'<span class="pc-ico">' + projIcon(p)+ '</span>' +
'<span class="pc-name">' + esc(p.name)+ '</span>' +
(meta?'<span class="pc-meta">' + meta + '</span>':'')+
'<span class="pc-dot"></span>' +
'</button>';
}

var sidNay=currentId();
if(sidNay&&phienProj.sid===sidNay&&phienProj.archived){
html='<button class="cs-arch-chip" type="button" title="' + esc(pdT("sess.arch_back"))+ '">' + ic("archive")+
'<span>' + esc(pdT("sess.arch_chip"))+ '</span><b>' + esc(pdT("sess.arch_back"))+ '</b></button>' + html;
}
hosts.forEach(function(h){
h.innerHTML=html;
var ab=h.querySelector(".cs-arch-chip");
if(ab)ab.onclick=function(){luuTru({id:sidNay},false);};
var b=h.querySelector(".proj-chip");
if(b)b.onclick=function(){openProjDrawer(pid);};
var c=h.querySelector(".cts-btn:not(.cts-share)");
if(c)c.onclick=function(){openCuocDrawer();};
var sh=h.querySelector(".cts-share");
if(sh)sh.onclick=function(){moChiaSeHoiThoai(sh);};
});
}





var _shPop=null;
function dongChiaSe(){
if(_shPop){_shPop.remove();_shPop=null;}
document.removeEventListener("keydown",_shPhim,true);
}
function _shPhim(e){if(e.key==="Escape")dongChiaSe();}
function chepChu(chu){
if(navigator.clipboard&&window.isSecureContext)return navigator.clipboard.writeText(chu);
return new Promise(function(ok){
var o=document.createElement("textarea");
o.value=chu;o.style.cssText="position:fixed;opacity:0";
document.body.appendChild(o);o.select();
try{document.execCommand("copy");}catch(e){}
o.remove();ok();
});
}
async function taoLinkHoiThoai(sid){
var r=await fetch("/share/chat",{method:"POST",headers:{"Content-Type":"application/json"},
body:JSON.stringify({session_id:sid})});
var d={};
try{d=await r.json();}catch(e){}
if(!r.ok||!d.ok)throw new Error((d&&d.error)||pdT("cts.share_fail"));
return d;
}
async function moChiaSeHoiThoai(nut,sidMenu){
var sid=sidMenu||currentId();
if(!sid)return;
dongChiaSe();
var pop=el('<div class="cts-share-pop" role="dialog" aria-label="' + esc(pdT("cts.share_head"))+ '">' +
'<div class="csp-head"><b>' + esc(pdT("cts.share_head"))+ '</b>' +
'<button class="csp-x" type="button" aria-label="' + esc(pdT("common.close"))+ '">' + ic("x")+ '</button></div>' +
'<div class="csp-body">' + ic("loader",{cls:"ic-spin"})+ '</div></div>');
document.body.appendChild(pop);
_shPop=pop;

try{
var r=nut.getBoundingClientRect();
pop.style.top=Math.round(r.bottom + 8)+ "px";
pop.style.left=Math.round(Math.max(12,Math.min(window.innerWidth - 372,r.right - 360)))+ "px";
}catch(e){}
pop.querySelector(".csp-x").onclick=dongChiaSe;
document.addEventListener("keydown",_shPhim,true);
var body=pop.querySelector(".csp-body");
var d;
try{d=await taoLinkHoiThoai(sid);}
catch(e){body.textContent=String(e.message||e);return;}
if(_shPop !==pop)return;
var url=location.origin + d.path;
body.innerHTML=
'<p class="csp-note">' + esc(pdT("cts.share_note"))+ '</p>' +
'<input class="csp-url" type="text" readonly value="' + esc(url)+ '">' +
'<div class="csp-acts">' +
'<button class="gcard-btn" type="button" data-csp="copy">' + ic("copy")+ " " + esc(pdT("cts.share_copy"))+ '</button>' +
'<a class="gcard-btn ghost" href="' + esc(url)+ '" target="_blank" rel="noopener">' + ic("external-link")+ " " + esc(pdT("cts.share_open"))+ '</a>' +
'</div>' +
'<div class="csp-acts">' +
'<button class="gcard-btn ghost" type="button" data-csp="update">' + ic("rotate-cw")+ " " + esc(pdT("cts.share_update"))+ '</button>' +
'<button class="gcard-btn ghost csp-danger" type="button" data-csp="revoke">' + esc(pdT("cts.share_revoke"))+ '</button>' +
'</div>' +
'<a class="csp-manage" href="#" data-csp="manage">' + esc(pdT("cts.share_manage"))+ ' →</a>';
var o=body.querySelector(".csp-url");
o.onclick=function(){o.select();};
var nutChep=body.querySelector('[data-csp="copy"]');
function chep(){
chepChu(url).then(function(){
nutChep.innerHTML=ic("check")+ " " + esc(pdT("cts.share_copied"));
setTimeout(function(){nutChep.innerHTML=ic("copy")+ " " + esc(pdT("cts.share_copy"));},1400);
},function(){});
}
nutChep.onclick=chep;
chep();
var nutCN=body.querySelector('[data-csp="update"]');
nutCN.onclick=async function(){
nutCN.disabled=true;
try{await taoLinkHoiThoai(sid);nutCN.innerHTML=ic("check")+ " " + esc(pdT("cts.share_updated"));}
catch(e){nutCN.textContent=String(e.message||e);}
setTimeout(function(){nutCN.disabled=false;nutCN.innerHTML=ic("rotate-cw")+ " " + esc(pdT("cts.share_update"));},1600);
};
body.querySelector('[data-csp="revoke"]').onclick=async function(){
try{
await fetch("/share/revoke",{method:"POST",headers:{"Content-Type":"application/json"},
body:JSON.stringify({token:d.token})});
}catch(e){}
dongChiaSe();
};
body.querySelector('[data-csp="manage"]').onclick=function(e){
e.preventDefault();
dongChiaSe();
try{window.JavisNav.go("share");}catch(err){}
};
}


function pdDung(){
if(pdEl)return pdEl;
pdEl=el(
'<div class="pd-wrap" id="projDrawer">' +
'<div class="pd-scrim"></div>' +
'<div class="pd-panel" role="dialog" aria-modal="true">' +
'<div class="pd-grip"></div>' +
'<div class="pd-head">' +
'<span class="pd-ico"></span>' +
'<span class="pd-name"></span>' +
'<button class="pd-hbtn pd-pin" type="button"></button>' +
'<button class="pd-hbtn pd-ren" type="button"></button>' +
'<button class="pd-hbtn pd-x" type="button"></button>' +
'</div>' +
'<div class="pd-scope" hidden></div>' +
'<div class="pd-tabs"></div>' +
'<div class="pd-body"></div>' +
'</div>' +
'</div>');
document.body.appendChild(pdEl);
noiThaFile(pdEl.querySelector(".pd-panel"));
pdEl.querySelector(".pd-scrim").onclick=closeProjDrawer;
pdEl.querySelector(".pd-x").onclick=closeProjDrawer;
pdEl.querySelector(".pd-x").innerHTML=ic("x");
pdEl.querySelector(".pd-x").title=pdT("proj.close");
pdEl.querySelector(".pd-ren").innerHTML=ic("pencil");
pdEl.querySelector(".pd-ren").title=pdT("proj.rename");
pdEl.querySelector(".pd-ren").onclick=function(){
if(!projChiTiet)return;
renameProject(projChiTiet).then(function(){
var p=projById(projChiTiet.id);
if(p)projChiTiet.name=p.name;
veDrawer();
});
};
return pdEl;
}







function noiThaFile(panel){
if(!panel)return;
var coFile=function(e){
var t=e.dataTransfer&&e.dataTransfer.types;
return !!t&&[].indexOf.call(t,"Files")>=0;
};
panel.addEventListener("dragover",function(e){
if(!coFile(e))return;
e.preventDefault();
e.dataTransfer.dropEffect="copy";
panel.classList.add("tha-file");
});
panel.addEventListener("dragleave",function(e){
if(!panel.contains(e.relatedTarget))panel.classList.remove("tha-file");
});
panel.addEventListener("drop",function(e){
panel.classList.remove("tha-file");
if(!coFile(e))return;
e.preventDefault();
e.stopPropagation();
var fs=e.dataTransfer.files;
if(fs&&fs.length)nhanThaFile(fs);
});
}







async function nhanThaFile(files){
var p=pdDuLieu();
if(!p||p.dangTai||p.loi)return;
projTab="files";pdFormFile=true;pdFileMode="upload";
veDrawer();
var pane=pdEl.querySelector('[data-pane="files"]');
var drop=pane&&pane.querySelector(".pd-drop");
if(drop)await taiLenNhieu(files,drop);
}








var cuocTS=null;

function pdLaCuoc(){return pdCheDo==="cuoc";}
function pdLaAgent(){return pdCheDo==="agent";}
function pdDuLieu(){return pdLaCuoc()?cuocTS:pdLaAgent()?agentTS:projChiTiet;}




function pdApi(){
if(pdLaAgent())return "/agents/" + encodeURIComponent((agentTS||{}).slug||"")+ "/assets";
return pdLaCuoc()
?"/sessions/" + encodeURIComponent(currentId()||"")+ "/assets"
:"/projects/" + encodeURIComponent((projChiTiet||{}).id||"");
}






function pdKem(){return pdLaAgent()?{brain:brain()}:{};}

function pdPost(duoi,fields){
var body=pdKem();
Object.keys(fields||{}).forEach(function(k){body[k]=fields[k];});
return post(pdApi()+ duoi,body);
}




function pdK(ten){return(pdLaCuoc()?"cts.":pdLaAgent()?"ags.":"proj.")+ ten;}

async function napLaiChiTiet(){
if(pdLaCuoc())await napCuocTS();
else if(pdLaAgent())await napAgentTS((agentTS||{}).slug||"",(agentTS||{}).name||"");
else await napProjChiTiet((projChiTiet||{}).id||"");
}


function napLaiChip(){if(pdCheDo==="project")loadProjects();}

function tabsHienTai(){
var p=pdDuLieu()||{};


var tabDocs={k:"files",ico:"files",nhan:pdT("proj.tab_docs"),
n:(p.files||[]).length +(p.links||[]).length};


if(pdLaCuoc()||pdLaAgent())return[tabDocs];


var tabLearned={k:"learned",ico:"brain",nhan:pdT("proj.tab_learned"),n:(p.notes||[]).length};
return[{k:"instr",ico:"scroll-text",nhan:pdT("proj.tab_instr"),n:0},tabLearned,tabDocs];
}

function veThanhTab(){
var ds=tabsHienTai();
if(ds.map(function(t){return t.k;}).indexOf(projTab)< 0)projTab=ds[0].k;
var host=pdEl.querySelector(".pd-tabs");

host.style.display=ds.length > 1?"":"none";
host.innerHTML=ds.map(function(t){
return '<button class="pd-tab' +(t.k===projTab?" on":"")+ '" data-tab="' + t.k +
'" type="button">' + ic(t.ico)+ " " + esc(t.nhan)+
(t.n?' <span class="pd-tab-n">' + t.n + "</span>":"")+ "</button>";
}).join("");
host.querySelectorAll(".pd-tab").forEach(function(b){
b.onclick=function(){showProjTab(b.dataset.tab);};
});
}

async function openCuocDrawer(giuCongSu){
var sid=currentId();
if(!sid)return;
pdDung();
if(!giuCongSu)pdCongSu=null;
pdCheDo="cuoc";
pdOnboard=false;


pdFormFile=false;pdFileMode="search";
pdEl.classList.add("on");
document.body.classList.add("pd-open");
cuocTS={files:[],links:[],dangTai:true};
veDrawer();
await napCuocTS();
veDrawer();
}

async function napCuocTS(){
var sid=currentId();
if(!sid){cuocTS={files:[],links:[],loi:true};return;}
try{
var d=await(await fetch("/sessions/" + encodeURIComponent(sid)+ "/assets?brain=" +
encodeURIComponent(brain()))).json();
cuocTS=(d&&d.ok)?{files:d.files||[],links:d.links||[]}
:{files:[],links:[],loi:true};
}catch(e){cuocTS={files:[],links:[],loi:true};}
}

function ghiChuCuoc(){
return '<div class="pd-note">' + ic("info")+ "<span>" + esc(pdT("cts.note"))+ "</span></div>";
}






var agentTS=null;

async function openAgentDrawer(slug,ten,giuCongSu){
if(!slug)return;
pdDung();
if(!giuCongSu)pdCongSu=null;
pdCheDo="agent";
pdOnboard=false;
pdFormFile=false;pdFileMode="search";


projTab="files";
pdEl.classList.add("on");
document.body.classList.add("pd-open");
agentTS={slug:slug,name:ten||slug,files:[],links:[],dangTai:true};
veDrawer();
await napAgentTS(slug,ten);
veDrawer();
}

async function napAgentTS(slug,ten){
if(!slug){agentTS={slug:"",name:ten||"",files:[],links:[],loi:true};return;}
var co={slug:slug,name:ten||(agentTS&&agentTS.name)||slug};
try{
var d=await(await fetch("/agents/" + encodeURIComponent(slug)+ "/assets?brain=" +
encodeURIComponent(brain()))).json();
agentTS=(d&&d.ok)
?{slug:slug,name:d.name||co.name,files:d.files||[],links:d.links||[]}
:{slug:slug,name:co.name,files:[],links:[],loi:true};
}catch(e){agentTS={slug:slug,name:co.name,files:[],links:[],loi:true};}
}




function ghiChuCuoi(){


if(pdCongSu)return "";
return pdLaCuoc()?ghiChuCuoc():pdLaAgent()?ghiChuAgent():"";
}

function ghiChuAgent(){
return '<div class="pd-note">' + ic("info")+ "<span>" + esc(pdT("ags.note"))+ "</span></div>";
}







var pdCongSu=null;
var KHOA_PHAM_VI="javis_pd_pham_vi";

function phamViDaNho(){
try{return localStorage.getItem(KHOA_PHAM_VI)==="cuoc"?"cuoc":"agent";}catch(e){return "agent";}
}




async function openTaiLieuCongSu(slug,ten,phamVi){
if(!slug)return;
pdCongSu={slug:slug,name:ten||slug};
var pv=phamVi||phamViDaNho();
if(pv==="cuoc"&&!currentId())pv="agent";

if(pv==="agent"){
if(currentId())napCuocTS().then(function(){if(pdCongSu)veThanhPhamVi();});
else cuocTS=null;
await openAgentDrawer(slug,ten,true);
}else{
napAgentTS(slug,ten).then(function(){if(pdCongSu)veThanhPhamVi();});
await openCuocDrawer(true);
}
}

function doiPhamVi(pv){
if(!pdCongSu||(pv==="cuoc"?pdLaCuoc():pdLaAgent()))return;
if(pv==="cuoc"&&!currentId())return;
try{localStorage.setItem(KHOA_PHAM_VI,pv);}catch(e){}
if(pv==="agent")openAgentDrawer(pdCongSu.slug,pdCongSu.name,true);
else openCuocDrawer(true);
}

function soTaiLieu(d){return d&&!d.dangTai&&!d.loi?(d.files||[]).length +(d.links||[]).length:null;}

function veThanhPhamVi(){
if(!pdEl)return;
var host=pdEl.querySelector(".pd-scope");
if(!host)return;
if(!pdCongSu||!(pdLaAgent()||pdLaCuoc())){host.hidden=true;host.innerHTML="";return;}
host.hidden=false;
var coCuoc=!!currentId();
var nut=function(pv,ico,nhan,phu,n,tat){
var on=pv==="agent"?pdLaAgent():pdLaCuoc();
return '<button type="button" class="pd-sc' +(on?" on":"")+ '" data-pv="' + pv + '"' +
(tat?' disabled title="' + esc(pdT("pds.chat_none"))+ '"':"")+ ' aria-pressed="' + on + '">' +
'<span class="pd-sc-ico">' + ic(ico)+ "</span>" +
'<span class="pd-sc-txt"><b>' + esc(nhan)+(n !=null?' <span class="pd-sc-n">' + n + "</span>":"")+
"</b><small>" + esc(phu)+ "</small></span></button>";
};
host.innerHTML=
'<div class="pd-sc-row" role="group">' +
nut("agent","bot",pdT("pds.agent"),pdT("pds.agent_sub"),soTaiLieu(agentTS&&agentTS.slug===pdCongSu.slug?agentTS:null),false)+
nut("cuoc","message-circle",pdT("pds.chat"),coCuoc?pdT("pds.chat_sub"):pdT("pds.chat_none_short"),coCuoc?soTaiLieu(cuocTS):null,!coCuoc)+
"</div>" +
'<div class="pd-sc-hint">' + esc(pdT(pdLaAgent()?"pds.hint_agent":"pds.hint_chat"))+ "</div>";
host.querySelectorAll(".pd-sc").forEach(function(b){
b.onclick=function(){doiPhamVi(b.dataset.pv);};
});
}

async function openProjDrawer(pid){
var id=pid||(projChiTiet&&projChiTiet.id)||"";
if(!id)return;
pdDung();
pdCheDo="project";
pdCongSu=null;
pdFormFile=false;pdFileMode="search";
pdEl.classList.add("on");
document.body.classList.add("pd-open");
projChiTiet={id:id,name:(projById(id)||{}).name||"",icon:(projById(id)||{}).icon||"",files:[],links:[],instructions:"",dangTai:true};
veDrawer();
await napProjChiTiet(id);
veDrawer();
}

function closeProjDrawer(){


xaLuuHuongDan();
if(pdEl)pdEl.classList.remove("on");
document.body.classList.remove("pd-open");
pdOnboard=false;
pdCongSu=null;
}

async function napProjChiTiet(id){
try{
var r=await fetch("/projects/" + encodeURIComponent(id));
var d=await r.json();
if(d&&d.project){projChiTiet=d.project;return;}
}catch(e){}
projChiTiet={id:id,name:(projById(id)||{}).name||"",loi:true,files:[],links:[]};
}

function showProjTab(tab){
xaLuuHuongDan();

projTab=(tab==="files"||tab==="links")?"files":tab==="learned"?"learned"
:(pdCheDo==="cuoc"?"files":"instr");
pdFormFile=false;
veDrawer();
}

function veDrawer(){
if(!pdEl)return;
var laCuoc=pdLaCuoc();
var p=pdDuLieu();
if(!p)return;


pdEl.querySelector(".pd-panel").setAttribute("data-localdrop","1");
pdEl.querySelector(".pd-ico").innerHTML=
laCuoc?ic("files"):pdLaAgent()?ic("bot"):projIcon(projById(p.id)||p);


if(pdCongSu)pdEl.querySelector(".pd-ico").innerHTML=ic("bot");
pdEl.querySelector(".pd-name").textContent=pdCongSu?pdCongSu.name
:laCuoc?pdT("cts.title"):(p.name||"");
veThanhPhamVi();


pdEl.querySelector(".pd-ren").style.display=(laCuoc||pdLaAgent())?"none":"";
veThanhTab();
veNutGhimPhien();
var body=pdEl.querySelector(".pd-body");
if(p.dangTai){body.innerHTML='<div class="pd-empty pg-loading">' + esc(pdT("proj.loading"))+ "…</div>";return;}
if(p.loi){body.innerHTML='<div class="pd-empty">' + esc(pdT(pdK("err_load")))+ "</div>";return;}
body.innerHTML=
(pdOnboard
?'<div class="pd-onboard">' + ic("sparkles")+ "<span>" + esc(pdT("proj.onboard"))+ "</span>" +
'<button class="pd-ob-x" type="button">' + esc(pdT("proj.onboard_close"))+ "</button></div>"
:"")+
(projTab==="learned"?paneLearned(p):projTab==="instr"?paneHuongDan(p):paneFile(p));
var obx=body.querySelector(".pd-ob-x");
if(obx)obx.onclick=function(){pdOnboard=false;veDrawer();};
if(projTab==="instr")noiHuongDan();
else if(projTab==="learned")wireLearned();
else noiFile();
}




function veNutGhimPhien(){
var b=pdEl.querySelector(".pd-pin");
var sid=currentId();
var s=null;


if(pdLaAgent()){b.style.display="none";return;}
if(sid&&cached&&cached.items){
for(var i=0;i < cached.items.length;i++)if(cached.items[i].id===sid)s=cached.items[i];
}
if(!s){b.style.display="none";return;}
b.style.display="";
b.innerHTML=ic("pin");
b.classList.toggle("on",!!s.pinned);
b.title=pdT("proj.pin_session");
b.onclick=function(){togglePin(s);b.classList.toggle("on");};
}


function paneHuongDan(p){
var txt=p.instructions||"";
return '<div class="pd-pane">' +
'<textarea class="pd-instr" maxlength="' + PROJ_INSTR_MAX + '" placeholder="' +
esc(pdT("proj.instr_ph"))+ '">' + esc(txt)+ "</textarea>" +
'<div class="pd-instr-foot">' +
'<span class="pd-hint">' + esc(pdT("proj.instr_hint"))+ "</span>" +
'<span class="pd-save"></span>' +
"</div>" +
'<div class="pd-count"></div>' +
"</div>";
}

function noiHuongDan(){
var ta=pdEl.querySelector(".pd-instr");
if(!ta)return;
demChu();
ta.oninput=function(){
demChu();
datTrangThaiLuu("saving");
clearTimeout(pdLuuTimer);
pdLuuTimer=setTimeout(function(){luuHuongDan(ta.value);},800);
};
ta.onblur=function(){xaLuuHuongDan();};
}

function demChu(){
var ta=pdEl&&pdEl.querySelector(".pd-instr");
var box=pdEl&&pdEl.querySelector(".pd-count");
if(!ta||!box)return;
var n=ta.value.length;
var day=n >=PROJ_INSTR_MAX;
box.className="pd-count" +(day?" day":"");
box.textContent=day?pdT("proj.instr_full"):n + "/" + PROJ_INSTR_MAX;
}


function xaLuuHuongDan(){
if(!pdLuuTimer)return;
clearTimeout(pdLuuTimer);pdLuuTimer=null;
var ta=pdEl&&pdEl.querySelector(".pd-instr");
if(ta)luuHuongDan(ta.value);
}

function datTrangThaiLuu(tt){
var s=pdEl&&pdEl.querySelector(".pd-save");
if(!s)return;
s.className="pd-save " + tt;
s.textContent=tt==="saved"?pdT("proj.instr_saved")
:tt==="err"?pdT("proj.instr_err")
:pdT("proj.instr_saving")+ "…";
}

async function luuHuongDan(v){
pdLuuTimer=null;
if(!projChiTiet)return;
var r=await post("/projects/" + encodeURIComponent(projChiTiet.id)+ "/update",
{instructions:v});
if(r&&r.ok){
projChiTiet.instructions=v;
datTrangThaiLuu("saved");

loadProjects();
}else{
datTrangThaiLuu("err");
}
}





var NOTE_KINDS=["fact","decision","term"];


var NOTE_KIND_KEY={fact:"proj.kind_fact",decision:"proj.kind_decision",term:"proj.kind_term"};
var PROJ_NOTE_MAX=300;

function noteRowsHtml(p){
var notes=(p.notes||[]).slice().sort(function(a,b){
if((a.source==="owner")!==(b.source==="owner"))return a.source==="owner"?-1:1;
return(b.created_at||0)-(a.created_at||0);
});
if(!notes.length)return '<div class="pd-empty">' + esc(pdT("proj.learned_empty"))+ "</div>";
return notes.map(function(n){
var kind=NOTE_KINDS.indexOf(n.kind)>=0?n.kind:"fact";
return '<div class="pd-nrow" data-id="' + esc(n.id)+ '">' +
'<span class="pd-nbody">' +
'<span class="pd-ntext">' + esc(n.text)+ "</span>" +
'<span class="pd-nmeta">' + esc(pdT(NOTE_KIND_KEY[kind]))+ " · " +
esc(pdT(n.source==="owner"?"proj.src_owner":"proj.src_javis"))+ "</span>" +
"</span>" +
'<button class="pd-row-act pd-nedit" type="button" title="' + esc(pdT("proj.note_edit"))+ '">' +
ic("pencil")+ "</button>" +
'<button class="pd-row-act pd-go pd-ndel" type="button" title="' + esc(pdT("proj.note_remove"))+ '">' +
ic("x")+ "</button>" +
"</div>";
}).join("");
}

function paneLearned(p){
var info=window.JavisInfo;
var explain=esc(pdT("proj.learned_info"));
return '<div class="pd-pane" data-pane="learned">' +
'<div class="pd-learn-head"><span class="pd-hint">' + esc(pdT("proj.learned_hint"))+ "</span>" +
(info?info.btn(pdT("info.more")):"")+ "</div>" +
(info?info.body(explain):'<div class="pd-note">' + ic("info")+ "<span>" + explain + "</span></div>")+
'<div class="pd-list">' + noteRowsHtml(p)+ "</div>" +
'<div class="pd-form pd-nform">' +
'<textarea class="pd-in pd-nin" rows="2" maxlength="' + PROJ_NOTE_MAX + '" placeholder="' +
esc(pdT("proj.note_ph"))+ '"></textarea>' +
'<div class="pd-frow">' +
'<select class="pd-in pd-nkind">' + NOTE_KINDS.map(function(k){
return '<option value="' + k + '">' + esc(pdT(NOTE_KIND_KEY[k]))+ "</option>";
}).join("")+ "</select>" +
'<button class="pd-ok pd-nadd" type="button">' + esc(pdT("proj.add"))+ "</button>" +
"</div>" +
'<div class="pd-fmsg pd-nmsg" role="status" hidden></div>' +
"</div>" +
"</div>";
}

function noteMsg(text){
var box=pdEl&&pdEl.querySelector(".pd-nmsg");
if(!box)return;
box.hidden=!text;
box.className="pd-fmsg pd-nmsg" +(text?" loi":"");
box.textContent=text||"";
}


async function reloadNotes(){
await napProjChiTiet((projChiTiet||{}).id||"");
var pane=pdEl&&pdEl.querySelector('[data-pane="learned"]');
var box=pane&&pane.querySelector(".pd-list");
if(!box||!projChiTiet){veDrawer();return;}
box.innerHTML=noteRowsHtml(projChiTiet);
wireNoteRows(pane);
veSoTab();
}

function wireNoteRows(pane){
var notes=(projChiTiet||{}).notes||[];
pane.querySelectorAll(".pd-nrow").forEach(function(row){
var n=notes.filter(function(x){return x.id===row.dataset.id;})[0];
if(!n)return;
row.querySelector(".pd-nedit").onclick=function(){editNote(n);};
row.querySelector(".pd-ndel").onclick=function(){removeNote(n);};
});
}

function wireLearned(){
var pane=pdEl.querySelector('[data-pane="learned"]');
if(!pane)return;
wireNoteRows(pane);
var box=pane.querySelector(".pd-nin");
pane.querySelector(".pd-nadd").onclick=function(){addNote();};

box.onkeydown=function(e){
if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();addNote();}
};
}

function noteUrl(suffix){
return "/projects/" + encodeURIComponent((projChiTiet||{}).id||"")+ "/notes" +(suffix||"");
}

async function addNote(){
var pane=pdEl&&pdEl.querySelector('[data-pane="learned"]');
var box=pane&&pane.querySelector(".pd-nin");
var text=box?box.value.trim():"";
if(!text){if(box)box.focus();return;}
var r=await post(noteUrl(""),{text:text,kind:pane.querySelector(".pd-nkind").value});
if(!r||!r.ok){noteMsg(pdT("proj.err_note")+((r&&r.error)?": " + r.error:""));return;}
box.value="";
noteMsg("");
await reloadNotes();
box.focus();
}

async function editNote(n){
var text=prompt(pdT("proj.note_edit_q"),n.text||"");
if(text==null||!text.trim()||text.trim()===n.text)return;
var r=await post(noteUrl("/" + encodeURIComponent(n.id)+ "/update"),{text:text.trim()});
if(!r||!r.ok){noteMsg(pdT("proj.err_note")+((r&&r.error)?": " + r.error:""));return;}
noteMsg("");
await reloadNotes();
}

async function removeNote(n){
if(!confirm(pdT("proj.confirm_remove_note")))return;
await post(noteUrl("/" + encodeURIComponent(n.id)+ "/delete"),{});
await reloadNotes();
}



async function editAssetDescription(m,isFile){
var text=prompt(pdT("proj.desc_q"),m.description||"");
if(text==null||text.trim()===(m.description||""))return;

var r=await pdPost("/describe",{kind:isFile?"file":"link",ref:isFile?m.path:m.url,
description:text.trim()});
if(!r||!r.ok){alert(pdT("proj.err_desc")+((r&&r.error)?": " + r.error:""));return;}
await napLaiChiTiet();
veLaiDanhSach();
}




function icoFile(ten){
var e=(String(ten).split(".").pop()||"").toLowerCase();
if(["png","jpg","jpeg","gif","webp","svg","bmp"].indexOf(e)>=0)return "image";
if(["md","txt","csv","json","yaml","yml","log"].indexOf(e)>=0)return "file-text";
return "file";
}



function isFolderRow(f){return !!(f&&(f.dir|| /\/$/.test(String(f.path||""))));}
function folderPath(p){return String(p==null?"":p).replace(/\/+$/,"")+ "/";}






function nutSao(o){
if(!o.sao)return "";
var title=o.saoTitle||pdT("common.copy_path");
return '<button class="pd-row-act pd-sao" type="button" data-sao="' + esc(o.sao)+ '" title="' +
esc(title + ": " + o.sao)+ '">' + ic("copy")+ "</button>";
}

function hangMuc(o){


if(o.tuDong){
return '<div class="pd-row' +(o.mat?" mat":"")+ '" data-path="' + esc(o.duong||"")+ '">' +
'<span class="pd-row-ico">' + ic(o.icon)+ "</span>" +
(o.moDuoc
?'<button class="pd-row-body mo-duoc" type="button" title="' +
esc(pdT("proj.open_file"))+ '">'
:'<span class="pd-row-body">')+
'<span class="pd-row-name">' +(o.tenHtml||esc(o.ten))+ "</span>" +
'<span class="pd-row-sub">' +(o.subHtml||esc(o.sub||""))+ "</span>" +
(o.moDuoc?"</button>":"</span>")+
nutSao(o)+
"</div>";
}
return '<div class="pd-row' +(o.mat?" mat":"")+ '" data-id="' + esc(o.id)+ '" data-kind="' +
(o.kind==="link"?"link":"file")+ '">' +
'<span class="pd-row-ico">' + ic(o.icon)+ "</span>" +




(o.moDuoc
?'<button class="pd-row-body mo-duoc" type="button" title="' +
esc(o.moTitle||pdT("proj.open_file"))+ '">'
:'<span class="pd-row-body">')+
'<span class="pd-row-name">' + esc(o.ten)+ "</span>" +
'<span class="pd-row-sub">' +(o.subHtml||esc(o.sub||""))+ "</span>" +
(o.desc?'<span class="pd-row-desc">' + esc(o.desc)+ "</span>":"")+
(o.moDuoc?"</button>":"</span>")+
nutSao(o)+
(o.descEditable
?'<button class="pd-row-act pd-desc' +(o.desc?" on":"")+ '" type="button" title="' +
esc(pdT("proj.desc_edit"))+ '">' + ic("pencil")+ "</button>"
:"")+
'<button class="pd-row-act pd-ghim' +(o.pinned?" on":"")+ '" type="button" title="' +
esc(o.pinned?pdT("proj.pin_off"):o.ghimTitle)+ '">' + ic("pin")+ "</button>" +
'<button class="pd-row-act pd-go" type="button" title="' + esc(pdT(pdK("remove")))+ '">' +
ic("x")+ "</button>" +


(o.xoaDuoc
?'<button class="pd-row-act pd-xoa" type="button" title="' +
esc(pdT("proj.delete_file"))+ '">' + ic("trash-2")+ "</button>"
:"")+
"</div>";
}





function moFile(f){
if(isFolderRow(f)){openFolderRow(f);return;}
var ten=f.name||String(f.path||"").split("/").pop();
closeProjDrawer();
try{
if(typeof window.JavisOpenNoteAt==="function"&&window.JavisOpenNoteAt(f.path,ten))return;
}catch(e){}
if(typeof window.JavisEditFile==="function"){window.JavisEditFile(f.path);return;}
if(typeof window.JavisOpenFiles==="function")window.JavisOpenFiles(f.path);
}




async function openFolderRow(f){
var duong=String(f.brain_path||f.path||"");
closeProjDrawer();
if(!f.brain_path){
try{
var d=await(await fetch("/files/list?brain=" + encodeURIComponent(brain()))).json();
var home=d&&d.home?String(d.home).replace(/\/+$/,"")+ "/":"";
if(home&&duong.indexOf(home)===0)duong=duong.slice(home.length);
}catch(e){}
}
if(typeof window.JavisOpenFiles==="function")window.JavisOpenFiles(folderPath(duong));
}

function linkAnchor(l){
return '<a href="' + esc(l.url)+ '" target="_blank" rel="noopener noreferrer">' + esc(l.url)+ "</a>";
}




function dsFileHtml(p){
var fs=p.files||[],ls=p.links||[];
var laCuoc=pdLaCuoc();


var descOk=pdCheDo==="project"||pdCheDo==="agent";

var tay=function(x){return !laCuoc||x.manual;};
var veFile=function(f){


var con=!laCuoc||f.exists !==false;
var dir=isFolderRow(f);
return hangMuc({id:f.id,kind:"file",ten:f.label||f.name||f.path,
sub:con?(laCuoc?(f.brain_path||f.path):f.path):pdT("cts.file_gone"),


sao:f.brain_path||f.path,


icon:dir?"folder":f.image?"image":icoFile(f.name||f.path),pinned:!!f.pinned,
ghimTitle:pdT(dir?"proj.pin_on_dir":"proj.pin_on"),
moTitle:dir?pdT("proj.open_dir"):"",
desc:f.description||"",descEditable:descOk,
moDuoc:con,xoaDuoc:con&&!dir,mat:!con});
};
var veLink=function(l){
return hangMuc({id:l.id,kind:"link",ten:l.label||l.url,icon:"link",pinned:!!l.pinned,
ghimTitle:pdT("proj.pin_link_on"),subHtml:linkAnchor(l),
desc:l.description||"",descEditable:descOk,
sao:l.url,saoTitle:pdT("common.copy_link")});
};
var veTuDongFile=function(f){
return hangMuc({tuDong:true,duong:f.path,ten:f.label||f.name,
sub:f.exists?f.brain_path:pdT("cts.file_gone"),
sao:f.brain_path||f.path,
icon:f.image?"image":icoFile(f.name),
moDuoc:!!f.exists,mat:!f.exists});
};
var veTuDongLink=function(l){
return hangMuc({tuDong:true,icon:"link",tenHtml:linkAnchor(l),
sub:l.vai==="user"?pdT("cts.from_you"):pdT("cts.from_javis"),
sao:l.url,saoTitle:pdT("common.copy_link")});
};
if(!fs.length&&!ls.length)return '<div class="pd-empty">' + esc(pdT(pdK("files_empty")))+ "</div>";
var hang=fs.filter(tay).map(function(f){return{pinned:!!f.pinned,html:veFile(f)};})
.concat(ls.filter(tay).map(function(l){return{pinned:!!l.pinned,html:veLink(l)};}));
var ghim=hang.filter(function(h){return h.pinned;});
var thuong=hang.filter(function(h){return !h.pinned;});
var html=function(h){return h.html;};
var ds="";
if(ghim.length)ds +=nhomHtml(pdT("proj.pinned_group"))+ ghim.map(html).join("");
if(thuong.length)ds +=(ghim.length||laCuoc
?nhomHtml(pdT(laCuoc?"cts.added_group":"proj.other_group")):"")+ thuong.map(html).join("");
var tuDong=fs.filter(function(f){return !tay(f);}).map(veTuDongFile)
.concat(ls.filter(function(l){return !tay(l);}).map(veTuDongLink));
if(tuDong.length)ds +=nhomHtml(pdT("cts.auto_group"))+ tuDong.join("");
return ds;
}

function nhomHtml(nhan){return '<div class="pd-group">' + esc(nhan)+ "</div>";}




function coGhimDuoc(p){
if(!pdLaCuoc())return true;
return((p||{}).files||[]).some(function(f){return f.manual;});
}

function paneFile(p){



return '<div class="pd-pane" data-pane="files">' +
'<div class="pd-list">' + dsFileHtml(p)+ "</div>" +
'<button class="pd-add" type="button">' + ic("plus")+ " " + esc(pdT("proj.add_doc"))+ "</button>" +
(pdFormFile?formFile():"")+
(coGhimDuoc(p)
?'<div class="pd-note">' + ic("info")+ "<span>" + esc(pdT(pdK("pin_note")))+ "</span></div>"
:"")+
ghiChuCuoi()+
"</div>";
}


function veLaiDanhSach(){
var p=pdDuLieu();
if(!pdEl||!p)return;
var pane=pdEl.querySelector('[data-pane="files"]');
var box=pane&&pane.querySelector(".pd-list");
if(!box){veDrawer();return;}
box.innerHTML=dsFileHtml(p);
noiHang(pane);
veSoTab();
}

function veSoTab(){

var dem=tabsHienTai().map(function(t){return t.n||"";});
pdEl.querySelectorAll(".pd-tab").forEach(function(b,i){
var n=b.querySelector(".pd-tab-n");
if(!dem[i]){if(n)n.remove();return;}
if(n){n.textContent=String(dem[i]);return;}
b.insertAdjacentHTML("beforeend",' <span class="pd-tab-n">' + dem[i]+ "</span>");
});
}


function noiHang(pane){
var p=pdDuLieu()||{};
pane.querySelectorAll(".pd-row").forEach(function(row){
var laFile=row.dataset.kind !=="link";


var sao=row.querySelector(".pd-sao");
if(sao)sao.onclick=function(ev){
ev.stopPropagation();
if(window.JavisCopy)window.JavisCopy(sao.dataset.sao,sao);
};

if(!row.dataset.id){
var mo=row.querySelector(".pd-row-body.mo-duoc");
if(mo)mo.onclick=function(){moFile({path:row.dataset.path});};
return;
}
var ds=laFile?(p.files||[]):(p.links||[]);
var m=ds.filter(function(x){return x.id===row.dataset.id;})[0];
if(!m)return;
var moBtn=row.querySelector(".pd-row-body.mo-duoc");
if(moBtn)moBtn.onclick=function(){moFile(m);};
var descBtn=row.querySelector(".pd-desc");
if(descBtn)descBtn.onclick=function(){editAssetDescription(m,laFile);};
row.querySelector(".pd-ghim").onclick=function(){laFile?ghimFile(m):ghimLink(m);};
row.querySelector(".pd-go").onclick=function(){laFile?goFile(m):goLink(m);};
var xoa=row.querySelector(".pd-xoa");
if(xoa)xoa.onclick=function(){xoaHanFile(m);};
});
}

function formFile(){
return '<div class="pd-form">' +
'<div class="pd-modes">' +
'<button class="pd-mode' +(pdFileMode==="search"?" on":"")+ '" data-mode="search" type="button">' +
ic("search")+ " " + esc(pdT("proj.mode_search"))+ "</button>" +
'<button class="pd-mode' +(pdFileMode==="upload"?" on":"")+ '" data-mode="upload" type="button">' +
ic("upload-cloud")+ " " + esc(pdT("proj.mode_upload"))+ "</button>" +
'<button class="pd-mode' +(pdFileMode==="link"?" on":"")+ '" data-mode="link" type="button">' +
ic("link")+ " " + esc(pdT("proj.mode_link"))+ "</button>" +
"</div>" +
(pdFileMode==="search"
?'<input class="pd-in pd-fsearch" placeholder="' + esc(pdT("proj.search_ph"))+ '">' +
'<div class="pd-results"><div class="pd-empty">' + esc(pdT("proj.search_hint"))+ "</div></div>"
:pdFileMode==="link"
?'<input class="pd-in pd-lurl" placeholder="' + esc(pdT("proj.link_url_ph"))+ '">' +
'<input class="pd-in pd-llabel" placeholder="' + esc(pdT("proj.link_label_ph"))+ '">' +
'<div class="pd-fmsg" role="status" hidden></div>' +
'<div class="pd-frow">' +
'<button class="pd-ok" type="button">' + esc(pdT("proj.add"))+ "</button>" +
'<button class="pd-huy" type="button">' + esc(pdT("proj.cancel"))+ "</button>" +
"</div>" +
'<div class="pd-note pd-up-note">' + ic("info")+ "<span>" + esc(pdT("proj.link_note"))+ "</span></div>"
:'<input type="file" class="pd-file" multiple hidden>' +
'<button class="pd-drop" type="button">' + ic("upload-cloud")+ " " + esc(pdT("proj.dropzone"))+ "</button>" +
'<div class="pd-note pd-up-note">' + ic("info")+ "<span>" + esc(pdT("proj.upload_dest"))+ "</span></div>")+
"</div>";
}

function noiFile(){
var pane=pdEl.querySelector('[data-pane="files"]');
if(!pane)return;
pane.querySelector(".pd-add").onclick=function(){pdFormFile=!pdFormFile;veDrawer();};
noiHang(pane);
pane.querySelectorAll(".pd-mode").forEach(function(b){
b.onclick=function(){pdFileMode=b.dataset.mode;veDrawer();};
});
noiFormLink(pane);
var o=pane.querySelector(".pd-fsearch");
if(o){
o.focus();
var timer=null;
o.oninput=function(){
clearTimeout(timer);
var q=o.value.trim();
timer=setTimeout(function(){timFile(q,pane);},280);
};
}
var drop=pane.querySelector(".pd-drop");
var inp=pane.querySelector(".pd-file");
if(drop&&inp){


drop.onclick=function(){inp.click();};
inp.onchange=function(){
if(inp.files&&inp.files.length)taiLenNhieu(inp.files,drop);
inp.value="";
};
}
}

async function timFile(q,pane){
var box=pane.querySelector(".pd-results");
if(!box)return;
if(!q){box.innerHTML='<div class="pd-empty">' + esc(pdT("proj.search_hint"))+ "</div>";return;}
box.innerHTML='<div class="pd-empty">' + esc(pdT("proj.searching"))+ "…</div>";
var items=[];
try{

var d=await(await fetch("/files/search?brain=" + encodeURIComponent(brain())+
"&mode=name&include_dirs=true&limit=20&q=" + encodeURIComponent(q))).json();
items=d.items||[];
}catch(e){}
if(!items.length){box.innerHTML='<div class="pd-empty">' + esc(pdT("proj.search_none"))+ "</div>";return;}
box.innerHTML=items.map(function(it){


var dir=it.type==="dir",duong=dir?folderPath(it.path):it.path;
return '<div class="pd-res" data-path="' + esc(duong)+ '" data-name="' + esc(it.name)+ '">' +
'<span class="pd-res-ico">' + ic(dir?"folder":icoFile(it.name))+ "</span>" +
'<span class="pd-res-n"><b>' + esc(it.name)+ "</b><i>" + esc(duong)+ "</i></span>" +
'<button class="pd-res-add" type="button"></button></div>';
}).join("");
veNutKetQua();
}







function veNutKetQua(){
var p=pdDuLieu();
var box=pdEl&&pdEl.querySelector(".pd-results");
if(!box||!p)return;
var theoDuong={};


(p.files||[]).forEach(function(f){if(f.id)theoDuong[f.path]=f;});
box.querySelectorAll(".pd-res").forEach(function(r){
var b=r.querySelector(".pd-res-add");
if(!b)return;
var f=theoDuong[r.dataset.path];
b.disabled=false;
b.classList.toggle("go",!!f);
b.textContent=f?pdT("proj.remove_short"):pdT("proj.add");
b.title=f?pdT("proj.remove"):"";
b.onclick=f
?function(){goNhanhFile(f,b);}
:function(){themFile(r.dataset.path,r.dataset.name,b);};
});
}

async function themFile(duong,ten,nut){
if(nut)nut.disabled=true;
var r=await pdPost("/files",{path:duong,name:ten||""});
if(!r||!r.ok){
alert(pdT("proj.err_add_file")+ ": " +((r&&r.error)||""));
if(nut)nut.disabled=false;
return;
}
await napLaiChiTiet();
napLaiChip();
veLaiDanhSach();
veNutKetQua();
}



async function goNhanhFile(f,nut){
if(nut)nut.disabled=true;
await pdPost("/files/" + encodeURIComponent(f.id)+ "/delete",{});
await napLaiChiTiet();
napLaiChip();
veLaiDanhSach();
veNutKetQua();
}










async function taiLenNhieu(files,drop){
var ds=[].slice.call(files);
if(!ds.length)return;
var cu=drop.innerHTML;
drop.disabled=true;
var loi=[];
for(var i=0;i < ds.length;i++){


drop.innerHTML=ic("loader")+ " " + esc(pdT("proj.uploading"))+ "… " +
(i + 1)+ "/" + ds.length;
var e=await taiLenMot(ds[i]);
if(e)loi.push(ds[i].name + ": " + e);
}
drop.disabled=false;drop.innerHTML=cu;

if(loi.length)alert(pdT("proj.err_upload")+ ":\n" + loi.join("\n"));
}


async function taiLenMot(file){
var up=null;
try{
var fd=new FormData();
fd.append("file",file);fd.append("brain",brain());fd.append("folder","sources");
up=await(await fetch("/files/upload",{method:"POST",body:fd})).json();
}catch(e){}
if(!up||!up.ok)return(up&&up.error)||"?";
await themFile(up.path,up.name,null);
return "";
}

async function ghimFile(f){
await pdPost("/files/" + encodeURIComponent(f.id)+ "/pin",
{pinned:f.pinned?"0":"1"});
await napLaiChiTiet();
veLaiDanhSach();
}






async function xoaHanFile(f){
var ten=f.name||f.path;
if(!confirm(pdT("proj.confirm_delete_file",{ten:ten})))return;
var r=await post("/files/delete",{brain:brain(),path:f.path});
if(!r||!r.ok){alert(pdT("proj.err_delete_file")+ ": " +((r&&r.error)||""));return;}
await pdPost("/files/" + encodeURIComponent(f.id)+ "/delete",{});
await napLaiChiTiet();
napLaiChip();
veLaiDanhSach();
}

async function goFile(f){
if(!confirm(pdT(pdK("confirm_remove_file"),{ten:f.label||f.name||f.path})))return;
await pdPost("/files/" + encodeURIComponent(f.id)+ "/delete",{});
await napLaiChiTiet();
napLaiChip();
veLaiDanhSach();
}


function noiFormLink(pane){
var u=pane.querySelector(".pd-lurl");
if(!u)return;
u.focus();
var lb=pane.querySelector(".pd-llabel");
var them=function(){themLink(u.value,lb.value);};
pane.querySelector(".pd-ok").onclick=them;
pane.querySelector(".pd-huy").onclick=function(){pdFormFile=false;veDrawer();};
[u,lb].forEach(function(o){
o.onkeydown=function(e){if(e.key==="Enter"){e.preventDefault();them();}};
o.oninput=function(){baoFormLink("");};
});
}




function baoFormLink(chu,loi){
var m=pdEl&&pdEl.querySelector('[data-pane="files"] .pd-fmsg');
if(!m)return;
m.textContent=chu||"";
m.hidden=!chu;
m.classList.toggle("loi",!!loi);
}




function chuanHoaUrl(u){
if(/^[a-z][a-z0-9+.-]*:/i.test(u)&&!/^[^\/:]+\.[^\/:]+:\d/.test(u))return u;
return /^[^\s\/]+\.[^\s\/]+/.test(u)?"https://" + u.replace(/^\/+/,""):u;
}

function nhayHang(id){
var row=pdEl&&pdEl.querySelector('[data-pane="files"] .pd-row[data-id="' + id + '"]');
if(!row)return;
row.classList.remove("nhay");
void row.offsetWidth;
row.classList.add("nhay");
if(row.scrollIntoView)row.scrollIntoView({block:"nearest"});
}

async function themLink(url,nhan){
var u=chuanHoaUrl((url||"").trim());
var pane=pdEl&&pdEl.querySelector('[data-pane="files"]');
var o=pane&&pane.querySelector(".pd-lurl");
if(!u){baoFormLink(pdT("proj.link_need_url"),true);if(o)o.focus();return;}
var co=((pdDuLieu()||{}).links||[]).filter(function(l){return l.manual !==false&&l.url===u;})[0];
if(co){
baoFormLink(pdT("proj.link_dup",{ten:co.label||co.url}),false);
nhayHang(co.id);
return;
}
var r=await pdPost("/links",{url:u,label:(nhan||"").trim()});
if(!r||!r.ok){baoFormLink(pdT("proj.err_add_link")+ ": " +((r&&r.error)||""),true);return;}
await napLaiChiTiet();
napLaiChip();


veLaiDanhSach();
var pane=pdEl.querySelector('[data-pane="files"]');
var u=pane&&pane.querySelector(".pd-lurl");
var lb=pane&&pane.querySelector(".pd-llabel");
if(u){u.value="";u.focus();}
if(lb)lb.value="";
baoFormLink(pdT("proj.link_added"),false);
if(r.id)nhayHang(r.id);
}

async function ghimLink(l){
await pdPost("/links/" + encodeURIComponent(l.id)+ "/pin",
{pinned:l.pinned?"0":"1"});
await napLaiChiTiet();
veLaiDanhSach();
}

async function goLink(l){
if(!confirm(pdT(pdK("confirm_remove_link"),{ten:l.label||l.url})))return;
await pdPost("/links/" + encodeURIComponent(l.id)+ "/delete",{});
await napLaiChiTiet();
napLaiChip();
veLaiDanhSach();
}


var menuEl=null;
function closeMenu(){
if(menuEl&&menuEl.parentNode)menuEl.parentNode.removeChild(menuEl);
menuEl=null;
}
function placeMenu(anchor){
document.body.appendChild(menuEl);
var rc=anchor.getBoundingClientRect();
var w=menuEl.offsetWidth,h=menuEl.offsetHeight;
menuEl.style.left=Math.max(8,Math.min(rc.left,window.innerWidth - w - 8))+ "px";
var top=rc.bottom + 4;
if(top + h > window.innerHeight - 8)top=Math.max(8,rc.top - h - 4);
menuEl.style.top=top + "px";
}
function openMenu(anchor,rows){
closeMenu();
menuEl=document.createElement("div");
menuEl.className="cs-menu";
rows.forEach(function(r){
if(r.sep){menuEl.appendChild(el('<div class="cs-menu-sep"></div>'));return;}

var iHtml=r.icon?iconHtml(r.icon):"";
var row=el('<div class="cs-menu-row' +(r.on?" on":"")+ '">' +
'<button class="cs-menu-main" type="button">' +
(iHtml?'<span class="cs-menu-ico">' + iHtml + '</span>':'')+
'<span class="cs-menu-lbl' +(r.wrap?" nhieu-dong":"")+ '">' + esc(r.label)+ '</span>' +



(r.pinIcon?'<span class="cs-menu-pin">' + ic(r.pinIcon)+ '</span>':'')+
(r.right?'<span class="cs-menu-right">' + esc(r.right)+ '</span>':'')+ '</button>' +
'<span class="cs-menu-acts"></span></div>');
row.querySelector(".cs-menu-main").onclick=function(){closeMenu();r.run();};
var acts=row.querySelector(".cs-menu-acts");
(r.acts||[]).forEach(function(a){
var b=el('<button class="cs-menu-act" type="button" title="' + esc(a.title)+ '">' + ic(a.icon)+ '</button>');
b.onclick=function(ev){ev.stopPropagation();if(!a.giuMo)closeMenu();a.run();};
acts.appendChild(b);
});
menuEl.appendChild(row);
});
placeMenu(anchor);
}







function tenIcon(){
try{return(window.Icons&&window.Icons.names&&window.Icons.names())||[];}
catch(e){return[];}
}


function iconHtml(name){
var n=String(name||"").trim();
if(!n)return "";
try{if(!(window.Icons&&window.Icons.has(n)))return "";}catch(e){return "";}
return ic(n,{title:n});
}
function pickIcon(anchor,cur,onPick){
closeMenu();
menuEl=document.createElement("div");
menuEl.className="cs-menu cs-ico";
var head=el('<div class="cs-ico-head">' +
'<input class="cs-ico-in" placeholder="' + esc(window.t("sess.icon_ph"))+ '">' +
'<button class="cs-ico-clear" type="button">' + esc(window.t("sess.icon_clear"))+ '</button></div>');
var grid=el('<div class="cs-ico-grid"></div>');
var tenAll=tenIcon();

function ve(loc){
var q=String(loc||"").trim().toLowerCase();
var ds=q?tenAll.filter(function(n){return n.indexOf(q)!==-1;}):tenAll;
grid.innerHTML="";
if(!ds.length){
grid.appendChild(el('<div class="cs-ico-empty">' + esc(window.t("sess.icon_none",{q:q}))+ '</div>'));
return;
}
ds.forEach(function(n){
var b=el('<button class="cs-ico-b' +(n===cur?" on":"")+ '" type="button" title="' +
esc(n)+ '">' + ic(n)+ "</button>");
b.onclick=function(){closeMenu();onPick(n);};
grid.appendChild(b);
});
}

head.querySelector(".cs-ico-in").oninput=function(ev){ve(ev.currentTarget.value);};
head.querySelector(".cs-ico-clear").onclick=function(){closeMenu();onPick("");};
menuEl.appendChild(head);
menuEl.appendChild(grid);
ve("");
placeMenu(anchor);
try{head.querySelector(".cs-ico-in").focus();}catch(e){}
}



document.addEventListener("mousedown",function(e){
if(menuEl&&!menuEl.contains(e.target))closeMenu();
},true);
document.addEventListener("keydown",function(e){if(e.key==="Escape")closeMenu();});



var PAGE=20,shown=PAGE,lastBrain=null;



var cached=null;


var archView=false,archCount=0;

async function fetchList(){
var b=brain(),p=kenhLoc?"":curProject(),arch=archView;
var r=await fetch("/sessions?brain=" + encodeURIComponent(b)+ "&limit=" +(shown + 1)+
(p?"&project=" + encodeURIComponent(p):"")+
(kenhLoc?"&channel=" + encodeURIComponent(kenhLoc)+(kenhLoc.indexOf("agent:")===0?"&bots=1":""):"")+
(arch?"&archived=1":""));
var data=await r.json();
archCount=Number(data.archived_count)||0;


cached={brain:b,project:p,kenh:kenhLoc,arch:arch,items:data.sessions||[]};
return cached;
}











function mount(container,opts){
if(!container)return;
var o=opts||{};
side=container;
shown=PAGE;
archView=false;
lastBrain=brain();
kenhLoc=o.kenh||"";
hamTaoMoi=typeof o.onNew==="function"?o.onNew:null;
hamTrangTri=typeof o.trangTri==="function"?o.trangTri:null;
var gonNhe=!!o.chiHoiThoai;
if(gonNhe){
side.classList.add("cside-gon");
side.innerHTML=
'<div class="cside-pane on" data-pane="chat">' +
'<button class="cside-new" type="button" data-i18n="sess.new_chat">' + esc(window.t("sess.new_chat"))+ '</button>' +


'<input class="cside-search" data-i18n-ph="sess.search_ph_kenh" placeholder="' + esc(window.t("sess.search_ph_kenh"))+ '">' +
'<div class="cside-list"></div>' +
'</div>';
listEl=side.querySelector(".cside-list");
ganTaiTruoc(listEl);
ganChanLuuTru();
searchEl=side.querySelector(".cside-search");
projBar=null;
cayEl=null;
noiODoTimVaNutMoi();
loadList();
return;
}
side.classList.remove("cside-gon");
side.innerHTML=
'<div class="cside-tabs">' +




'<button class="cside-tab" data-tab="chat" type="button">' + ic("message-circle")+ ' <span data-i18n="sess.tab_chat">' + esc(window.t("sess.tab_chat"))+ '</span></button>' +
'<button class="cside-tab" data-tab="files" type="button">' + ic("folder-tree")+ ' <span data-i18n="sess.tab_files">' + esc(window.t("sess.tab_files"))+ '</span></button>' +
'</div>' +
'<div class="cside-pane" data-pane="chat">' +
'<button class="cside-new" type="button" data-i18n="sess.new_chat">' + esc(window.t("sess.new_chat"))+ '</button>' +
'<div class="cside-proj"></div>' +
'<input class="cside-search" data-i18n-ph="sess.search_ph" placeholder="' + esc(window.t("sess.search_ph"))+ '">' +
'<div class="cside-list"></div>' +
'</div>' +
'<div class="cside-pane" data-pane="files"></div>';
listEl=side.querySelector(".cside-list");
ganTaiTruoc(listEl);
ganChanLuuTru();
searchEl=side.querySelector(".cside-search");
projBar=side.querySelector(".cside-proj");
cayEl=side.querySelector('[data-pane="files"]');
noiODoTimVaNutMoi();
side.querySelectorAll(".cside-tab").forEach(function(b){
b.onclick=function(){chonTab(b.dataset.tab);};
});
renderProjBar();
loadProjects();
loadList();
chonTab(tabDaLuu());
}


function noiODoTimVaNutMoi(){
var nut=side.querySelector(".cside-new");
if(nut)nut.onclick=function(){
if(hamTaoMoi){hamTaoMoi();return;}
if(window.JavisSessions)window.JavisSessions.new();
closeDrawerIfNarrow();
};
if(!searchEl)return;
searchEl.oninput=function(){
clearTimeout(searchTimer);
var q=searchEl.value.trim();
searchTimer=setTimeout(function(){q?doSearch(q):loadList();},280);
};
}










function chonTab(tab){
if(!side||!side.querySelector(".cside-tab"))return;
tabHienTai=tab==="files"?"files":"chat";
try{localStorage.setItem(TAB_KEY,tabHienTai);}catch(e){}
side.querySelectorAll(".cside-tab").forEach(function(b){
b.classList.toggle("active",b.dataset.tab===tabHienTai);
});
side.querySelectorAll(".cside-pane").forEach(function(p){
p.classList.toggle("on",p.dataset.pane===tabHienTai);
});
if(!window.JavisVaultPanel)return;
if(tabHienTai==="files"&&cayEl)window.JavisVaultPanel.borrow(cayEl);
else window.JavisVaultPanel.giveBack();
}

function refresh(){
if(!side)return;
var b=brain();
if(b !==lastBrain){
lastBrain=b;shown=PAGE;archView=false;


if(projBar){renderProjBar();loadProjects();}


}

clearTimeout(refreshTimer);
refreshTimer=setTimeout(function(){
var q=searchEl&&searchEl.value.trim();
q?doSearch(q):loadList();
},150);
}




function closeDrawerIfNarrow(){
if(window.innerWidth >=860)return;
var page=document.getElementById("chatPage");
if(page)page.classList.remove("side-open");
}




function ganTaiTruoc(el){
if(!el||el._taiTruoc)return;
el._taiTruoc=true;
var hen=null;
var sidCua=function(e){
var it=e.target&&e.target.closest?e.target.closest("[data-sid]"):null;
return it?it.getAttribute("data-sid"):"";
};
var tai=function(sid){
try{if(sid&&window.JavisSessions&&window.JavisSessions.prefetch)window.JavisSessions.prefetch(sid);}catch(e){}
};
el.addEventListener("pointerover",function(e){
var sid=sidCua(e);
clearTimeout(hen);
if(sid)hen=setTimeout(function(){tai(sid);},80);
},{passive:true});
el.addEventListener("pointerdown",function(e){clearTimeout(hen);tai(sidCua(e));},{passive:true});
}



function chiToDongDangMo(){
if(!side||!listEl||brain()!==lastBrain)return false;
if(searchEl&&searchEl.value.trim())return false;
var cur=currentId();
if(!cur)return false;
var rows=listEl.querySelectorAll(".cside-item[data-sid]"),found=false;
for(var i=0;i < rows.length;i++){if(rows[i].getAttribute("data-sid")===cur){found=true;break;}}
if(!found)return false;
for(var j=0;j < rows.length;j++)rows[j].classList.toggle("active",rows[j].getAttribute("data-sid")===cur);
return true;
}

function openSession(id){
if(window.JavisSessions)window.JavisSessions.open(id);
closeDrawerIfNarrow();
}

async function loadList(){
if(!listEl)return;


if(!listEl.querySelector(".cside-item")){
if(cached&&cached.brain===brain()&&cached.kenh===kenhLoc&&cached.arch===archView&&
cached.project===(kenhLoc?"":curProject())&&cached.items.length){
renderList(cached.items.slice(0,shown),cached.items.length > shown);
}else{
listEl.innerHTML='<div class="cside-empty pg-loading">' + esc(window.t("sess.loading"))+ '</div>';
}
}
try{

var c=await fetchList();
renderList(c.items.slice(0,shown),c.items.length > shown);
}catch(e){

if(!listEl.querySelector(".cside-item"))listEl.innerHTML='<div class="cside-empty">' + esc(window.t("sess.load_err"))+ '</div>';
}
}




var ENGINE_BADGE={
"cli":"Claude","claude-code":"Claude","anthropic-api":"Anthropic",
"codex":"Codex","openai-oauth":"Codex","openai":"OpenAI",
"grok-cli":"Grok","antigravity-cli":"Antigravity",
"openrouter":"OpenRouter","gemini":"Gemini","groq":"Groq","deepseek":"DeepSeek","ollama":"Ollama",
};
function engineBadge(engine){
var id=String(engine||"").trim();
return ENGINE_BADGE[id.toLowerCase()]||id.slice(0,10);
}

function renderList(items,hasMore){
veChanLuuTru();
if(!items.length){
listEl.innerHTML=archView
?'<div class="cside-empty">' + esc(window.t("sess.arch_empty"))+ '</div>'
:'<div class="cside-empty">' + esc(window.t("sess.empty1"))+ '<br>' + esc(window.t("sess.empty2"))+ '</div>';
if(archView)listEl.insertBefore(dauLuuTru(),listEl.firstChild);
return;
}

var keepScroll=listEl.scrollTop;
listEl.innerHTML="";
if(archView)listEl.appendChild(dauLuuTru());
var cur=currentId(),lastGroup=null;
var pins=items.filter(function(s){return s.pinned;});
items.forEach(function(s){


var g=s.pinned?window.t("sess.grp_pinned"):groupOf(s.updated_at||0);
if(g !==lastGroup){
var head=el('<div class="cside-group">' + g + '</div>');

if(s.pinned&&pins.length > 1&&window.JavisReorder){
var rb=el('<button type="button" class="cside-reorder" title="' + esc(window.t("reorder.title_pins"))+
'" aria-label="' + esc(window.t("reorder.title_pins"))+ '">' + ic("arrow-up-down")+ '</button>');
rb.onclick=function(ev){ev.stopPropagation();reorderPins(pins);};
head.appendChild(rb);
}
listEl.appendChild(head);
lastGroup=g;
}
var eng=engineBadge(s.engine);








var rawCh=(s.channel||"").toString();
var laBot=rawCh.indexOf("bot:")===0;
var ch=(kenhLoc&&rawCh===kenhLoc)?"":rawCh.split("@")[0];
var chLabel=(kenhLoc&&laBot)?window.t("sess.bot_badge")
:(ch==="telegram"?"TG":(ch&&ch !=="web"?ch.slice(0,8):""));
var isRun=!!(window.JavisRunning&&window.JavisRunning.has(s.id));






var tt={};
if(hamTrangTri){try{tt=hamTrangTri(s)||{};}catch(e){tt={};}}







var pid=(!kenhLoc&&s.project_id&&s.project_id !==curProject())?String(s.project_id):"";
var pTag=projById(pid);
var chuaDoc=!!s.unread;
if(chuaDoc&&s.id===cur&&chatOnScreen()){chuaDoc=false;s.unread=false;markRead(s.id);}


var item=el('<div class="cside-item' +(s.id===cur?" active":"")+(isRun?" running":"")+(s.pinned?" ghim":"")+(chuaDoc?" has-unread":"")+(s.archived?" archived":"")+ '">' +
'<div class="ci-title">' +(chuaDoc?'<span class="ci-unread" role="img" title="' + esc(window.t("sess.unread"))+ '" aria-label="' + esc(window.t("sess.unread"))+ '"></span>':'')+
(isRun?'<span class="ci-run" title="' + esc(window.t("sess.running"))+ '">' + ic("loader",{cls:"ic-spin"})+ '</span> ':'')+
(s.pinned?'<span class="ci-pin" title="' + esc(window.t("sess.grp_pinned"))+ '">' + ic("pin")+ '</span>':'')+
(tt.dau||"")+
esc(s.title||s.preview||window.t("sess.untitled"))+ '</div>' +
'<div class="ci-meta"><span>' + fmtT(s.updated_at)+ '</span>' +
(pid?'<span class="ci-proj" data-pid="' + esc(pid)+ '"' +
(pTag?' title="' + esc(window.t("sess.proj_tag_title",{ten:pTag.name||""}))+ '"':'')+ '>' +
projTagHtml(pid)+ '</span>':'')+
(tt.meta||"")+
(chLabel?'<span class="ci-badge">' + esc(chLabel)+ '</span>':'')+
(eng?'<span class="ci-badge">' + esc(eng)+ '</span>':'')+
'<span>' + esc(window.t("sess.msgs",{count:s.msg_count||0}))+ '</span>' +
nutBaCham()+
'</div></div>');



item.onclick=function(e){
var hit=e.target&&e.target.closest?e.target.closest(".ci-more"):null;
if(hit){e.stopPropagation();toggleMenuDong(item,s,false);return;}
if(item._nhanGiu){item._nhanGiu=false;return;}
openSession(s.id);
};
ganMenuDong(item,s);
item.setAttribute("data-sid",s.id);
listEl.appendChild(item);
});

try{if(window.JavisGithubRepos&&window.JavisGithubRepos.decorate)window.JavisGithubRepos.decorate(listEl);}catch(e){}


if(hasMore){
var cuoi=el('<div class="cside-more pg-loading">' + esc(window.t("sess.loading_more"))+ '</div>');
listEl.appendChild(cuoi);
theoDoiCuoiDanhSach(cuoi);
}
listEl.scrollTop=keepScroll;
if(_sm&&_sm.list)danhDauDongMo();


try{
if(window.JavisSessions&&window.JavisSessions.prefetchMany){
window.JavisSessions.prefetchMany(items.slice(0,8).map(function(s){return s.id;}));
}
}catch(e){}
}

async function doSearch(q){
if(!listEl)return;
listEl.innerHTML='<div class="cside-empty">' + esc(window.t("sess.searching"))+ '</div>';
try{
var r=await fetch("/sessions/search?q=" + encodeURIComponent(q)+ "&brain=" + encodeURIComponent(brain())+
(kenhLoc?"&channel=" + encodeURIComponent(kenhLoc)+(kenhLoc.indexOf("agent:")===0?"&bots=1":""):"")+ "&limit=40");
var data=await r.json();
var hits=data.results||[];
if(!hits.length){listEl.innerHTML='<div class="cside-empty">' + esc(window.t("sess.no_result"))+ '</div>';return;}
listEl.innerHTML="";
hits.forEach(function(h){
var snip=esc(h.snippet||"").replace(/&gt;&gt;&gt;/g,"<b>").replace(/&lt;&lt;&lt;/g,"</b>");

var s={id:h.session_id,title:h.title,pinned:!!h.pinned,archived:!!h.archived,
project_id:h.project_id||"",channel:h.channel||"",unread:false,timKiem:q};
var item=el('<div class="cside-item' +(h.pinned?" ghim":"")+(h.archived?" archived":"")+ '">' +
'<div class="ci-title">' +(h.pinned?'<span class="ci-pin" title="' + esc(window.t("sess.grp_pinned"))+ '">' + ic("pin")+ '</span>':'')+
esc(h.title||window.t("sess.untitled"))+ '</div>' +
'<div class="ci-snip">' + snip + '</div>' +
'<div class="ci-meta"><span>' + fmtT(h.ts)+ '</span>' +
(h.archived?'<span class="ci-arch-tag">' + ic("archive")+ esc(window.t("sess.arch_title"))+ '</span>':'')+
nutBaCham()+
'</div></div>');
item.onclick=function(e){
var hit=e.target&&e.target.closest?e.target.closest(".ci-more"):null;
if(hit){e.stopPropagation();toggleMenuDong(item,s,false);return;}
if(item._nhanGiu){item._nhanGiu=false;return;}
openSession(s.id);
};
ganMenuDong(item,s);
item.setAttribute("data-sid",h.session_id);
listEl.appendChild(item);
});
}catch(e){listEl.innerHTML='<div class="cside-empty">' + esc(window.t("sess.search_err"))+ '</div>';}
}


async function xoaHan(s){
var r={};
try{r=await(await fetch("/sessions/" + encodeURIComponent(s.id)+ "/delete",{method:"POST"})).json();}
catch(e){r={error:String(e)};}
if(r&&r.error)return r;
if(s.id===currentId()&&window.JavisSessions)window.JavisSessions.new();
cached=null;
taiLaiSau(s);
return{ok:true};
}

async function renSession(s){
var t=prompt(window.t("sess.rename_q"),s.title||s.preview||"");
if(t==null)return;
try{
var fd=new FormData();fd.append("title",t);
await fetch("/sessions/" + encodeURIComponent(s.id)+ "/rename",{method:"POST",body:fd});
}catch(e){}
quenPhienProj();
renderProjChip();
refresh();
}


async function togglePin(s,q){
await post("/sessions/" + encodeURIComponent(s.id)+ "/pin",{pinned:s.pinned?"0":"1"});
cached=null;
if(q)doSearch(q);else loadList();
}
function taiLaiSau(s){
var q=(s&&s.timKiem)||(searchEl&&searchEl.value.trim());
if(q)doSearch(q);else loadList();
}


async function luuTru(s,on){
var r=await post("/sessions/" + encodeURIComponent(s.id)+ "/archive",{archived:on?"1":"0"});
if(r&&r.error)return r;
cached=null;
if(s.id===currentId()){quenPhienProj();renderProjChip();}
taiLaiSau(s);
return{ok:true};
}





var _sm=null;
var SM_PHONE="(max-width: 640px)";
function smPhone(){try{return window.matchMedia(SM_PHONE).matches;}catch(e){return false;}}
function smEl(){return document.getElementById("csRowMenu");}
function nutBaCham(){
return '<button class="ci-more" type="button" aria-haspopup="menu" aria-expanded="false" title="' +
esc(window.t("sess.more_acts"))+ '" aria-label="' + esc(window.t("sess.more_acts"))+ '">' + ic("ellipsis")+ '</button>';
}
function dongCuaMenu(){
if(!_sm||!listEl)return null;
var rows=listEl.querySelectorAll(".cside-item[data-sid]");
for(var i=0;i < rows.length;i++)if(rows[i].getAttribute("data-sid")===_sm.s.id)return rows[i];
return null;
}
function danhDauDongMo(){
if(!listEl)return;
listEl.querySelectorAll(".cside-item").forEach(function(x){
var on=!!(_sm&&x.getAttribute("data-sid")===_sm.s.id);
x.classList.toggle("menu-on",on);
var b=x.querySelector(".ci-more");
if(b)b.setAttribute("aria-expanded",String(on));
});
}
function toggleMenuDong(row,s,kb){
if(_sm&&_sm.s.id===s.id)return dongMenuDong(true);
moMenuDong(row,s,kb);
}
function moMenuDong(row,s,kb){
dongMenuDong(false);
closeMenu();
_sm={s:s,view:"main",err:"",kb:!!kb,list:true};
danhDauDongMo();
veMenuDong(true);
theoDoiNgoaiMenu();
}
function dongMenuDong(refocus){
var m=smEl(),bg=document.getElementById("csRowMenuBg");
if(m)m.parentNode.removeChild(m);
if(bg)bg.parentNode.removeChild(bg);
if(!_sm)return;
var row=refocus?dongCuaMenu():null;
_sm=null;
danhDauDongMo();
var b=row&&row.querySelector(".ci-more");
if(b&&b.focus)b.focus();
}
function ganMenuDong(item,s){

item.oncontextmenu=function(e){e.preventDefault();moMenuDong(item,s,false);};

var hen=null;
item.addEventListener("touchstart",function(){
clearTimeout(hen);


item._nhanGiu=false;
hen=setTimeout(function(){item._nhanGiu=true;moMenuDong(item,s,false);},550);
},{passive:true});
["touchmove","touchend","touchcancel"].forEach(function(ev){
item.addEventListener(ev,function(){clearTimeout(hen);},{passive:true});
});
var b=item.querySelector(".ci-more");
if(b)b.onkeydown=function(e){
if(e.key==="Enter"||e.key===" "||e.key==="ArrowDown"){e.preventDefault();e.stopPropagation();toggleMenuDong(item,s,true);}
};
}
function smItem(act,icon,key,o){
o=o||{};
return '<button type="button" class="ht-rm-it' +(o.on?" on":"")+(o.danger?" danger":"")+ '" role="menuitem" data-act="' + esc(act)+ '"' +
(o.more?' aria-haspopup="menu"':"")+ '>' +
'<span class="ht-rm-ic">' + ic(icon)+ '</span>' +
'<span class="ht-rm-t"><span>' + esc(o.label||window.t(key))+ '</span></span>' +
(o.more?'<span class="ht-rm-end">' + ic("chevron-right")+ '</span>':o.on?'<span class="ht-rm-end">' + ic("check")+ '</span>':"")+
'</button>';
}
function smSep(){return '<div class="ht-rm-sep" role="separator"></div>';}
function noiDungMenu(s){
var v=_sm.view;
if(v==="proj"){
var h=smItem("back","chevron-left","sess.move_to");
if(s.project_id)h +=smItem("move:","x","sess.move_none");
h +=smSep();
projects.forEach(function(p){
h +=smItem("move:" + p.id,p.icon&&window.Icons&&window.Icons.has&&window.Icons.has(p.icon)?p.icon:"folder","",
{label:p.name||"",on:s.project_id===p.id});
});
if(!projects.length)h +=smItem("newproj","plus","sess.proj_new");
return h;
}
if(v==="del"){
return '<div class="cs-rm-del"><p>' + esc(window.t("sess.del_ask",{ten:s.title||s.preview||window.t("sess.untitled")}))+ '</p>' +
'<div class="cs-rm-btns">' +
'<button type="button" class="ht-rm-it cs-rm-b" data-act="del_no">' + esc(window.t("common.cancel"))+ '</button>' +
(s.archived?"":'<button type="button" class="ht-rm-it cs-rm-b" data-act="archive">' + esc(window.t("sess.archive"))+ '</button>')+
'<button type="button" class="ht-rm-it cs-rm-b cs-rm-red" data-act="del_yes">' + esc(window.t("sess.del_forever"))+ '</button>' +
'</div></div>';
}
if(s.archived){
return smItem("restore","archive-restore","sess.arch_back")+
smItem("export","download","sess.export_md")+ smSep()+
smItem("delete","trash-2","sess.del_forever",{danger:true});
}
var h2=smItem("pin",s.pinned?"pin-off":"pin",s.pinned?"proj.pin_off":"sess.pin_top");
if(!kenhLoc)h2 +=smItem("proj","folder","sess.move_to",{more:true});
h2 +=smItem("rename","pencil","sess.rename")+ smSep()+
smItem("share","share-2","sess.share_link")+
smItem("export","download","sess.export_md");
if(s.unread)h2 +=smItem("read","mail-open","sess.mark_read");
else if(s.id !==currentId())h2 +=smItem("unread","mail","sess.mark_unread");
h2 +=smSep()+ smItem("archive","archive","sess.archive")+
smItem("delete","trash-2","common.delete",{danger:true});
return h2;
}
function veMenuDong(focusFirst){
if(!_sm)return;
var phone=smPhone(),m=smEl(),s=_sm.s;
if(!m){
m=document.createElement("div");
m.id="csRowMenu";
m.addEventListener("click",onMenuDongClick);
m.addEventListener("keydown",onMenuDongKey);
document.body.appendChild(m);
}
if(phone&&!document.getElementById("csRowMenuBg")){
var bg=document.createElement("div");
bg.id="csRowMenuBg";
bg.className="ht-rsheet-bg";
bg.onclick=function(){dongMenuDong(false);};
document.body.insertBefore(bg,m);
}
var ten=s.title||s.preview||window.t("sess.untitled");
m.className="ht-rmenu cs-rmenu" +(phone?" ht-rsheet":"");
m.setAttribute("role","menu");
m.setAttribute("aria-label",ten);
m.innerHTML=(phone?'<div class="ht-rsheet-h"><span class="ht-rsheet-grip" aria-hidden="true"></span><b>' + esc(ten)+ '</b></div>':"")+
noiDungMenu(s)+(_sm.err?'<div class="ht-rm-err" role="alert">' + ic("triangle-alert")+ ' <span>' + esc(_sm.err)+ '</span></div>':"");
datMenuDong();
if(focusFirst){
var first=m.querySelector(".ht-rm-it");
if(first&&(_sm.kb||phone))first.focus();
else{m.tabIndex=-1;m.focus();}
}
}

function datMenuDong(){
var m=smEl();
if(!m||!_sm)return;
if(m.classList.contains("ht-rsheet")){m.style.left=m.style.top="";return;}
var row=dongCuaMenu(),a=row?(row.querySelector(".ci-more")||row):null;
if(!a)return;
var r=a.getBoundingClientRect(),vw=window.innerWidth,vh=window.innerHeight;
var w=m.offsetWidth,h=m.offsetHeight;
var left=Math.max(8,Math.min(r.right - w,vw - w - 8));
var top=r.bottom + 4;
if(top + h > vh - 8&&r.top - h - 4 >=8)top=r.top - h - 4;
top=Math.max(8,Math.min(top,vh - h - 8));
m.style.left=left + "px";
m.style.top=top + "px";
}
var _smNgoai=false;
function theoDoiNgoaiMenu(){
if(_smNgoai)return;
_smNgoai=true;
document.addEventListener("mousedown",function(ev){
if(!_sm)return;
var m=smEl();
if(m&&m.contains(ev.target))return;
var more=ev.target.closest&&ev.target.closest(".ci-more");
var row=more&&more.closest(".cside-item");
if(row&&row.getAttribute("data-sid")===_sm.s.id)return;
if(ev.target.id==="csRowMenuBg")return;
dongMenuDong(false);
},true);
document.addEventListener("scroll",function(){if(_sm)datMenuDong();},true);
window.addEventListener("resize",function(){if(_sm)veMenuDong(false);});
}
function onMenuDongKey(e){
var m=smEl();
if(!m)return;
if(e.key==="Escape"){e.preventDefault();e.stopPropagation();return dongMenuDong(true);}
if(e.key==="Tab"){dongMenuDong(false);return;}
var its=[].slice.call(m.querySelectorAll(".ht-rm-it"));
if(!its.length)return;
var i=its.indexOf(document.activeElement);
if(e.key==="ArrowDown"){e.preventDefault();its[(i + 1)%its.length].focus();}
else if(e.key==="ArrowUp"){e.preventDefault();its[(i - 1 + its.length)%its.length].focus();}
else if(e.key==="Home"){e.preventDefault();its[0].focus();}
else if(e.key==="End"){e.preventDefault();its[its.length - 1].focus();}
else if(e.key==="ArrowRight"&&document.activeElement&&document.activeElement.dataset.act==="proj"){e.preventDefault();document.activeElement.click();}
else if(e.key==="ArrowLeft"&&_sm&&_sm.view !=="main"){e.preventDefault();_sm.view="main";_sm.kb=true;veMenuDong(true);}
}
async function onMenuDongClick(e){
var b=e.target.closest&&e.target.closest(".ht-rm-it");
if(!b||!_sm)return;
e.stopPropagation();
var act=b.dataset.act,s=_sm.s,mine=_sm;
_sm.err="";
var ketQua=function(r){
if(r&&r.error){if(_sm===mine){_sm.err=window.t("sess.act_err",{err:r.error});veMenuDong(false);}return;}
if(_sm===mine)dongMenuDong(false);
};
if(act==="proj"){_sm.view="proj";_sm.kb=true;return veMenuDong(true);}
if(act==="back"||act==="del_no"){_sm.view="main";_sm.kb=true;return veMenuDong(true);}
if(act==="delete"){_sm.view="del";return veMenuDong(true);}
if(act==="newproj"){dongMenuDong(false);return newProject();}
if(act.indexOf("move:")===0){dongMenuDong(false);return moveTo(s,act.slice(5));}
if(act==="rename"){dongMenuDong(false);return doiTenTaiDong(s);}
if(act==="share"){
var row=dongCuaMenu(),nut=row&&row.querySelector(".ci-more");
dongMenuDong(false);
return moChiaSeHoiThoai(nut||document.body,s.id);
}
if(act==="export"){
dongMenuDong(false);
if(window.JavisLenh&&window.JavisLenh.xuatHoiThoai)window.JavisLenh.xuatHoiThoai(s.id);
return;
}
if(act==="pin"){dongMenuDong(false);return togglePin(s,s.timKiem);}
if(act==="read"){dongMenuDong(false);markRead(s.id);clearDot(s.id);return;}
if(act==="unread"){
return ketQua(await post("/sessions/" + encodeURIComponent(s.id)+ "/unread",{}).then(function(r){
cached=null;taiLaiSau(s);return r;
}));
}
if(act==="archive")return ketQua(await luuTru(s,true));
if(act==="restore")return ketQua(await luuTru(s,false));
if(act==="del_yes")return ketQua(await xoaHan(s));
}


function doiTenTaiDong(s){
var row=null;
if(listEl)listEl.querySelectorAll(".cside-item[data-sid]").forEach(function(x){if(x.getAttribute("data-sid")===s.id)row=x;});
if(!row)return renSession(s);
var cu=s.title||s.preview||"";
row.classList.add("renaming");
row.innerHTML='<div class="ci-ren"><input class="ci-ren-in" maxlength="120" value="' + esc(cu)+ '" aria-label="' + esc(window.t("sess.rename"))+ '">' +
'<button type="button" class="ci-ren-b" data-ren="x">' + esc(window.t("common.cancel"))+ '</button>' +
'<button type="button" class="ci-ren-b ci-ren-ok" data-ren="ok">' + esc(window.t("sess.save"))+ '</button></div>';
row.onclick=function(e){e.stopPropagation();};
row.oncontextmenu=null;
var o=row.querySelector(".ci-ren-in");
var xong=false;
var huy=function(){if(xong)return;xong=true;taiLaiSau(s);};
var luu=async function(){
if(xong)return;
var t=o.value.trim();
if(!t||t===cu)return huy();
xong=true;
try{
var fd=new FormData();fd.append("title",t);
await fetch("/sessions/" + encodeURIComponent(s.id)+ "/rename",{method:"POST",body:fd});
}catch(e){}
quenPhienProj();
renderProjChip();
cached=null;
taiLaiSau(s);
};
row.querySelector('[data-ren="ok"]').onclick=luu;
row.querySelector('[data-ren="x"]').onclick=huy;
o.onkeydown=function(e){
if(e.key==="Enter"){e.preventDefault();luu();}
else if(e.key==="Escape"){e.preventDefault();huy();}
};
o.focus();
o.select();
}


var chanEl=null;
function ganChanLuuTru(){
var pane=listEl&&listEl.parentNode;
if(!pane)return;
chanEl=el('<button class="cside-arch" type="button" hidden>' + ic("archive")+ '<span class="t">' +
esc(window.t("sess.arch_title"))+ '</span><span class="n"></span>' + ic("chevron-right")+ '</button>');
chanEl.onclick=function(){moLuuTru(true);};
pane.insertBefore(chanEl,listEl.nextSibling);
}
function veChanLuuTru(){
if(!chanEl)return;
chanEl.hidden=archView||!archCount;
chanEl.querySelector(".t").textContent=window.t("sess.arch_title");
chanEl.querySelector(".n").textContent=archCount?String(archCount):"";
}
function dauLuuTru(){
var h=el('<div class="cside-arch-top"><button class="cside-arch-back" type="button" title="' + esc(window.t("sess.arch_leave"))+
'" aria-label="' + esc(window.t("sess.arch_leave"))+ '">' + ic("chevron-left")+ '</button><b>' +
esc(window.t("sess.arch_title"))+ '</b><span class="n">' +(archCount||"")+ '</span></div>');
h.querySelector(".cside-arch-back").onclick=function(){moLuuTru(false);};
return h;
}
function moLuuTru(on){
archView=!!on;
shown=PAGE;
cached=null;
if(searchEl&&searchEl.value)searchEl.value="";
if(listEl){listEl.innerHTML="";listEl.scrollTop=0;}
loadList();
}


var _cuoiObs=null,_dangTaiThem=false;
function theoDoiCuoiDanhSach(node){
if(!("IntersectionObserver" in window)){
node.onclick=function(){shown +=PAGE;loadList();};
return;
}
if(_cuoiObs&&_cuoiObs.root !==listEl){_cuoiObs.disconnect();_cuoiObs=null;}
if(!_cuoiObs){
_cuoiObs=new IntersectionObserver(function(ents){
if(_dangTaiThem||!ents.some(function(x){return x.isIntersecting;}))return;
_dangTaiThem=true;
shown +=PAGE;
Promise.resolve(loadList()).then(function(){_dangTaiThem=false;},function(){_dangTaiThem=false;});
},{root:listEl,rootMargin:"120px"});
}
_cuoiObs.disconnect();
_cuoiObs.observe(node);
}

function moveMenu(anchor,s){
var rows=[{
label:window.t("sess.move_none"),on:!s.project_id,
run:function(){moveTo(s,"");},
}];
if(projects.length)rows.push({sep:true});
projects.forEach(function(p){
rows.push({
label:p.name,
icon:p.icon||"folder",
on:s.project_id===p.id,
run:function(){moveTo(s,p.id);},
});
});
if(!projects.length){
rows.push({sep:true});
rows.push({label:window.t("sess.proj_new"),run:function(){newProject();}});
}
openMenu(anchor,rows);
}

async function moveTo(s,pid){
await post("/sessions/" + encodeURIComponent(s.id)+ "/project",
{project_id:pid,brain:brain()});
await loadProjects();
quenPhienProj();
renderProjChip();
cached=null;
loadList();
}

window.JavisChatSide={mount:mount,refresh:refresh,tab:chonTab,
chip:renderProjChip,moKhung:openProjDrawer,
moKhungCuoc:openCuocDrawer,


moKhungAgent:openAgentDrawer,


moTaiLieu:openTaiLieuCongSu,


menu:openMenu,dongMenu:closeMenu};



window.JavisProjects={
current:curProject,
claim:function(sid){
var p=curProject();
if(!sid||!p||p==="none")return;
post("/sessions/" + encodeURIComponent(sid)+ "/project",
{project_id:p,brain:brain()});
},
};


window.addEventListener("javis:sessions-changed",function(e){


markCurrentRead();


if(e&&e.detail&&e.detail.reason==="open"&&chiToDongDangMo())return;
refresh();
});
document.addEventListener("visibilitychange",markCurrentRead);

window.addEventListener("javis:session-read",function(e){
var sid=e&&e.detail&&e.detail.session_id;
if(sid)clearDot(sid);
});



window.addEventListener("javis:sessions-changed",function(){
quenPhienProj();
renderProjChip();
});
document.addEventListener("keydown",function(e){
if(e.key==="Escape"&&pdEl&&pdEl.classList.contains("on"))closeProjDrawer();
});


window.addEventListener("javis:i18n",function(){


if(side){
renderProjBar();
var q=searchEl&&searchEl.value.trim();
if(q)doSearch(q);
else loadList();
}
var dangMo=!!(pdEl&&pdEl.classList.contains("on"));
var laCuoc=pdLaCuoc();
var ag=pdLaAgent()?{slug:(agentTS||{}).slug,name:(agentTS||{}).name}:null;
var id=projChiTiet&&projChiTiet.id;
if(pdEl&&pdEl.parentNode)pdEl.parentNode.removeChild(pdEl);
pdEl=null;
document.body.classList.remove("pd-open");


if(dangMo&&laCuoc)openCuocDrawer();
else if(dangMo&&ag&&ag.slug)openAgentDrawer(ag.slug,ag.name);
else if(dangMo&&id)openProjDrawer(id);
renderProjChip();
});

function bindGlobal(){
var gs=document.getElementById("graphSource");
if(gs)gs.addEventListener("change",refresh);





setTimeout(function(){
fetchList().catch(function(){});
loadProjects();
},1500);
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",bindGlobal);
else bindGlobal();
})();
