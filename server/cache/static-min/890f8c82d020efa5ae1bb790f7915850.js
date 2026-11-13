





(function(){
"use strict";




const LOC=()=>(window.JavisI18n&&JavisI18n.locale())||"vi-VN";


const _taiLaiKhiSan=()=>(window.JavisReloadWhenReady?window.JavisReloadWhenReady():location.reload());


const APP_VERSION="0.4.3";








const VIEW_ICON={


home:"neural-net",
chat:"message-circle",
settings:"settings",
workspace:"bot",

teams:"users",
chatbots:"headset",
conversations:"messages-square",
skills:"puzzle",
files:"folder-tree",
selfimprove:"repeat",

webhooks:"webhook",

learn:"brain-cog",
kanban:"square-kanban",

tasks:"list-checks",
terminal:"terminal",


coding:"code-xml",
models:"cpu",
channels:"send",
mcp:"plug",
plugins:"toolbox",
packs:"package",
logs:"scroll-text",
account:"circle-user",
usage:"chart-column",



pet:"javis-pet",


share:"share-2",

logins:"cookie",
};


const ICON=Object.fromEntries(
Object.entries(VIEW_ICON).map(([id,name])=>[id,ic(name)])
);



const GICON={
bo_nao:ic("brain"),
nang_luc:ic("lightbulb"),
viec:ic("clipboard-check"),
ket_noi:ic("link"),
he_thong:ic("sliders-horizontal"),
};

const COLLAPSE_ICON=ic("panel-left");








const WARN_ICON=ic("triangle-alert",{cls:"ic-warn"});





const UPD_WAIT_MS=10*60*1000;
const UPD_LONG_MS=45*1000;
const OK_ICON=ic("circle-check",{cls:"ic-ok"});
const CHECK_ICON=ic("check",{cls:"ic-ok"});
const SAVE_ICON=ic("save");
const X_ICON=ic("x");



const RAIL_ITEMS=[
"home","chat","settings","workspace","teams","skills","chatbots","conversations","files",
"terminal","coding","tasks","webhooks","learn","models","channels","mcp","plugins",
"packs","logs","account","usage","logins","pet","share",
].map(id=>({id,icon:ICON[id],get label(){return t(`page.${id}.label`);}}));




const RAIL_GROUPS=[






{id:"bo_nao",get label(){return t("nav.group.bo_nao");},icon:GICON.bo_nao,ids:["home","files","learn"]},





{id:"nang_luc",get label(){return t("nav.group.nang_luc");},icon:GICON.nang_luc,ids:["workspace","teams","conversations","skills","plugins","terminal"]},
{id:"viec",get label(){return t("nav.group.viec");},icon:GICON.viec,ids:["tasks","webhooks"]},
{id:"ket_noi",get label(){return t("nav.group.ket_noi");},icon:GICON.ket_noi,ids:["mcp","packs","channels","logins"]},
{id:"he_thong",get label(){return t("nav.group.he_thong");},icon:GICON.he_thong,ids:["models","settings","share","account"],foot:true},
];
const RAIL_BY_ID=Object.fromEntries(RAIL_ITEMS.map(i=>[i.id,i]));



const RAIL_TOP=["chat"];
















const RAIL_AN=new Set(["chatbots","usage","pet","logs","coding"]);

function railGroups(){
const seen=new Set(RAIL_TOP);
const top=RAIL_TOP.map(id=> RAIL_BY_ID[id]).filter(Boolean);
const groups=RAIL_GROUPS.map(g=>{
const items=(g.ids||[])
.map(id=>{seen.add(id);return RAIL_AN.has(id)?null:RAIL_BY_ID[id];})
.filter(Boolean);
return{label:g.label,icon:g.icon||"",foot:!!g.foot,items};
}).filter(g=> g.items.length);





const rest=RAIL_ITEMS.filter(i=> !seen.has(i.id)&&!RAIL_AN.has(i.id));
if(rest.length){
const foot=groups.find(g=> g.foot);
if(foot)foot.items.push(...rest);else groups.push({label:t("nav.group.khac"),foot:false,items:rest});
}

if(top.length)groups.unshift({label:"solo:" + RAIL_TOP.join(","),icon:"",foot:false,solo:true,items:top});
return groups;
}

function groupLabelOf(id){
if(RAIL_TOP.includes(id))return "";
if(["pet","usage","logs","runtime"].includes(id))id="settings";
const g=RAIL_GROUPS.find(gr=>(gr.ids||[]).includes(id));
return g?g.label:(RAIL_GROUPS[0]&&RAIL_GROUPS[0].label)||"";
}








const VIEW_META=Object.fromEntries(["home","chat","settings","workspace","teams","skills","files","terminal","coding","tasks","webhooks","chatbots","conversations","learn","models","channels","mcp","plugins","packs","logs","account","usage","pet","share","logins"].map(id=>[id,{
icon:VIEW_ICON[id],
get label(){
const rieng=t(`page.${id}.title`);
return rieng===`page.${id}.title`?t(`page.${id}.label`):rieng;
},
get sub(){
const v=t(`page.${id}.sub`);
return v===`page.${id}.sub`?"":v;
},
}]));


const STUDIO_PAGES=["skills"];

let _settings=null;
let _renderGen=0;
let _fmPending=null;
let _fmSauKhiDong=null;
let graphEnabled=true;
const isNarrow=()=> window.matchMedia("(max-width: 860px)").matches;




const liteMode=()=> !graphEnabled;

const esc=(s)=>(s||"").toString().replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");


const _infoLabel=()=>(typeof window.t==="function"?window.t("info.more"):"i");
function infoBtn(){const J=typeof window !=="undefined"&&window.JavisInfo;return J?J.btn(_infoLabel()):"";}
function infoBody(html){
const J=typeof window !=="undefined"&&window.JavisInfo;
return J?J.body(html):'<div class="info-body">' + html + "</div>";
}
function infoPair(html){
const J=typeof window !=="undefined"&&window.JavisInfo;
return J?J.pair(html,_infoLabel()):'<div class="info-body">' + html + "</div>";
}










const safeHref=(u)=>{
const s=(u||"").toString().trim();
if(/^https?:\/\//i.test(s))return s;
if(/^\/(?!\/)/.test(s))return s;
return "#";
};
const _shield=(on)=> on
?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V5l8-3z"/><path d="M9 12l2 2 4-4"/></svg>'
:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V5l8-3z"/></svg>';
const body=()=> document.getElementById("cviewBody");






















function pager(box,items,perPage,renderPage,emptyHtml,opts){
if(!box)return;
const all=items||[];
if(!all.length){box.innerHTML=emptyHtml||`<div class="dim" style="color:var(--text3)">${window.t("common.none")}</div>`;return;}
const pages=Math.max(1,Math.ceil(all.length / perPage));
let page=(opts&&opts.page)||0;
const draw=()=>{
page=Math.min(Math.max(0,page),pages - 1);
if(opts&&typeof opts.onPage==="function")opts.onPage(page);
const nav=pages > 1?`<div class="jv-pager">
          <button class="s-btn-ghost" data-pg="prev"${page===0?" disabled":""}>← ${window.t("cs.pager_prev")}</button>
          <span class="jv-pager-n">${window.t("cs.pager_info",{trang:page + 1,tong:pages,so:all.length})}</span>
          <button class="s-btn-ghost" data-pg="next"${page >=pages - 1?" disabled":""}>${window.t("cs.pager_next")} →</button>
        </div>`:"";
const ruot=renderPage(all.slice(page*perPage,page*perPage + perPage));
if(ruot&&ruot.nodeType){
box.innerHTML="";
box.appendChild(ruot);
if(nav)box.insertAdjacentHTML("beforeend",nav);
}else{
box.innerHTML=(ruot||"")+ nav;
}
const p=box.querySelector('[data-pg="prev"]'),n=box.querySelector('[data-pg="next"]');
if(p)p.onclick=()=>{page--;draw();};
if(n)n.onclick=()=>{page++;draw();};
};
draw();
}


window.JavisPager=pager;


function recomputeGraph(){



const active=window.Alpine?Alpine.store("nav").active:"home";
if(active==="home"){try{if(window.JavisCockpit)window.JavisCockpit.veManChinh();}catch(e){}}
const g=window.__javisGraph;
if(!g)return;
const studioOpen=!!document.getElementById("studio")?.classList.contains("open");
const shouldRun=!liteMode()&&active==="home"&&!studioOpen;
if(shouldRun)g.wake();else g.pause();
}
window.JavisRecomputeGraph=recomputeGraph;




let _pageLeave=null;



let _leaveGuard=null;
function _leaveOk(){
let msg="";
try{msg=_leaveGuard?_leaveGuard():"";}catch(e){msg="";}
if(!msg)return true;
if(!confirm(msg))return false;
_leaveGuard=null;
return true;
}
if(typeof window !=="undefined"){
window.JavisLeaveGuard={
set(fn){_leaveGuard=typeof fn==="function"?fn:null;},
clear(fn){if(!fn||_leaveGuard===fn)_leaveGuard=null;},
ok:_leaveOk,
};
window.addEventListener("beforeunload",(e)=>{
let msg="";
try{msg=_leaveGuard?_leaveGuard():"";}catch(er){msg="";}
if(msg){e.preventDefault();e.returnValue=msg;}
});
}






const TRANG_GOP={runtime:"usage",agents:"workspace",workflows:"workspace",kanban:"tasks",selfimprove:"tasks"};
const TRANG_CUOI_KEY="javis_last_page";
function khoiPhucTrang(){
let id="home";
try{
const saved=localStorage.getItem(TRANG_CUOI_KEY);
const resolved=TRANG_GOP[saved]||saved;
if(resolved==="chat"||resolved==="workspace")id=resolved;
}catch(e){}
const store=Alpine.store("nav");
store.openGroup=groupLabelOf(id)||groupLabelOf("home");
navigateTo(id,true);
}
function navigateTo(id){

if(id==="chatbots"){
if(window.JavisConversations&&window.JavisConversations.chonTab)window.JavisConversations.chonTab("bot",true);
else _tabHoiThoaiCho="bot";
id="conversations";
}
if(id==="selfimprove"){try{localStorage.setItem("javis.nv.view","rep");}catch(e){}}
id=TRANG_GOP[id]||id;
const store=Alpine.store("nav");
const oldTab={pet:"pet",usage:"usage",logs:"updates"}[id];
let tab=oldTab||(id==="settings"?arguments[2]||"general":null);
if(tab&&!["general","voice","pet","usage","updates"].includes(tab))tab="general";
if(oldTab)id="settings";
if(store.active===id&&(!tab||store.settingsTab===tab))return;

if(window.JavisLeaveGuard&&!window.JavisLeaveGuard.ok())return;
const swap=()=>{
const leave=_pageLeave;_pageLeave=null;
if(leave){try{leave();}catch(e){}}


store.active=id;
if(tab)store.settingsTab=tab;


if(id==="chat"||id==="workspace"){
try{localStorage.setItem(TRANG_CUOI_KEY,id);}catch(e){}
}


if(id==="home"||id==="chat")refreshModelUi();

document.body.classList.toggle("in-console",id !=="home");

if(id !=="settings")parkQuickSet(true);
if(id !=="home")renderPage(id);
recomputeGraph();
};


const skipVT=arguments[1]===true||id==="chat"||store.active==="chat";
if(document.startViewTransition&&!skipVT)document.startViewTransition(swap);
else swap();
}




function openFilesAt(fullPath){
const raw=String(fullPath==null?"":fullPath);
const clean=raw.replace(/^\.?\//,"").replace(/\/+$/,"");
const i=clean.lastIndexOf("/");
const base=i >=0?clean.slice(i + 1):clean;
const parent=i >=0?clean.slice(0,i):"";
const isDir= /\/$/.test(raw)||(base !==""&&base.indexOf(".")< 0);
_fmPending=isDir?{dir:clean,file:""}:{dir:parent,file:base};
const active=window.Alpine?Alpine.store("nav").active:"";
if(active==="files")renderPage("files");
else navigateTo("files");
}
if(typeof window !=="undefined")window.JavisOpenFiles=openFilesAt;








function openVaultPath(fullPath){
fullPath=_goFileUri(fullPath);
const raw=String(fullPath==null?"":fullPath);
const clean=raw.replace(/^\.?\//,"").replace(/\/+$/,"");
const base=clean.split("/").pop();

const laThuMuc= /\/$/.test(raw)||!base||base.indexOf(".")< 0;
const duoi=base.indexOf(".")>=0?"." + base.split(".").pop().toLowerCase():"";
if(!laThuMuc&&VT_TEXT_EXTS.includes(duoi)){


if(!isNarrow()&&typeof window.JavisOpenNote==="function"){
window.JavisOpenNote(clean);return;
}
if(typeof window.JavisEditFile==="function"){window.JavisEditFile(clean);return;}
}





if(!laThuMuc&&VT_IMG_EXTS.includes(duoi)&&window.JavisLightbox){
window.JavisLightbox.open(_vtRaw(clean),base);return;
}
openFilesAt(fullPath);
}
if(typeof window !=="undefined")window.JavisOpenVaultPath=openVaultPath;



function moCongSu(spec){
const m= /^(agent|workflow):([^:]+)(?::(.+))?$/.exec(String(spec==null?"":spec).trim());
if(!m||!window.JavisWorkspace)return false;
window.JavisWorkspace.openCommand(m[1],m[2]).then((ok)=>{
if(ok&&m[3]&&window.JavisSessions)window.JavisSessions.open(m[3]);
});
return true;
}
if(typeof window !=="undefined")window.JavisOpenCongSu=moCongSu;







function _goFileUri(p){
const s=String(p==null?"":p);
if(!/^file:/i.test(s))return p;
if(typeof window.JavisFileRef==="function"){
const r=window.JavisFileRef(s);
if(r&&r.path)return r.path;
}
return s.replace(/^file:(?:\/\/[^/\\]*)?/i,"").replace(/^\/+/,"");
}
if(typeof window !=="undefined")window.JavisOpenNote=function(brainRel){
brainRel=_goFileUri(brainRel);
if(!brainRel)return;



if(isNarrow()){
if(window.JavisToast)window.JavisToast(window.t("cs.note_mobile_off"));
else alert(window.t("cs.note_mobile_off_alert"));
return;
}
const ceilingRel=_vtHome?_vtHome + "/" + brainRel:brainRel;
const name=brainRel.split("/").pop();
const ext=name.includes(".")?"." + name.split(".").pop().toLowerCase():".md";
openNote(ceilingRel,{name:name,ext:ext,type:"file"});




try{_vtRevealInTree(ceilingRel);}catch(e){}
};




if(typeof window !=="undefined")window.JavisOpenNoteAt=function(ceilRel,name){
if(!ceilRel)return false;


if(isNarrow())return false;
const ed=document.getElementById("noteEditor");
if(!ed)return false;


if(!ed.hidden&&_neOpenRel&&_neOpenRel===ceilRel){
if(document.body.classList.contains("on-chat"))_borrowNoteEditor();
try{ed.scrollIntoView({block:"nearest"});}catch(e){}
try{(document.getElementById("neWys")||document.getElementById("neText")).focus();}catch(e){}
return true;
}


const fileName=String(ceilRel).split("/").pop();
const ext=fileName.includes(".")?"." + fileName.split(".").pop().toLowerCase():".md";
openNote(ceilRel,{name:name||fileName,ext:ext,type:"file"});
try{_vtRevealInTree(ceilRel);}catch(e){}
return true;
};


if(typeof window !=="undefined")window.JavisRevealInTree=(path)=> _vtRevealInTree(path);





const NHOM_TRANG={
workspace:["congviec"],teams:["congviec","teams"],packs:["packs"],plugins:["packs"],mcp:["packs"],
conversations:["hoithoai"],chatbots:["hoithoai"],usage:["usage"],webhooks:["webhooks"],
tasks:["nhiemvu"],
};


document.addEventListener("pointerover",(e)=>{
const b=e.target&&e.target.closest?e.target.closest(".rail-item[data-page]"):null;
const nhom=b&&NHOM_TRANG[b.dataset.page];
if(nhom&&window.JavisNapCham&&!window.JavisNapCham.daXong(nhom))window.JavisNapCham.cho(nhom);
},{passive:true});

let _tabHoiThoaiCho="";

const _goiNhom=(nhom,fn)=>(window.JavisNapCham?window.JavisNapCham.goi(nhom,fn):Promise.resolve(fn()));




const REDRAW_PAGES=new Set(["learn","skills","plugins","mcp","packs","channels","logins","models","settings",
"usage","share","account","webhooks"]);
let _pageTouched=false,_redrawTimer=0;
["click","keydown","input","change"].forEach((ev)=> document.addEventListener(ev,(e)=>{
const cv=document.getElementById("cview");
if(cv&&e.target&&cv.contains(e.target))_pageTouched=true;
},true));
window.addEventListener("javis:page-data",(e)=>{
const id=e&&e.detail&&e.detail.page;
if(!id||!REDRAW_PAGES.has(id)||!window.Alpine||Alpine.store("nav").active !==id)return;
clearTimeout(_redrawTimer);
_redrawTimer=setTimeout(()=>{
const cv=document.getElementById("cview"),focused=document.activeElement;
if(Alpine.store("nav").active !==id||_pageTouched)return;
if(cv&&focused&&cv.contains(focused)&& /^(INPUT|TEXTAREA|SELECT)$/.test(focused.tagName))return;
const top=body()?body().scrollTop:0;
const leave=_pageLeave;_pageLeave=null;
if(leave){try{leave();}catch(err){}}
Promise.resolve(renderPage(id)).then(()=>{const b=body();if(b&&top)b.scrollTop=top;}).catch(()=>{});
},120);
});

async function renderPage(id){
let el=body();
if(!el)return;

try{if(window.JavisFetchGop&&window.JavisFetchGop.pageStart)window.JavisFetchGop.pageStart(id);}catch(e){}
_pageTouched=false;

parkQuickSet();




const fresh=el.cloneNode(false);el.parentNode.replaceChild(fresh,el);el=fresh;



el.removeAttribute("data-localdrop");


const cv=document.getElementById("cview");
if(cv)cv.classList.toggle("cview-hoi-thoai",id==="conversations"||id==="chatbots");

if(cv)cv.classList.toggle("cview-nv",id==="tasks");


if(cv)cv.classList.toggle("cview-tk",id==="account"||id==="webhooks");
_renderGen++;


const nhomCan=NHOM_TRANG[id];
if(nhomCan&&window.JavisNapCham){
const gen=_renderGen;


el.innerHTML=`<div class="pg-loading pg-page">${esc(window.t("common.loading"))}</div>`;
await window.JavisNapCham.cho(nhomCan);
if(gen !==_renderGen)return;
el.innerHTML="";
if(id==="conversations"&&_tabHoiThoaiCho){
try{if(window.JavisConversations&&window.JavisConversations.chonTab)window.JavisConversations.chonTab(_tabHoiThoaiCho,true);}catch(e){}
}
_tabHoiThoaiCho="";
}
if(id==="chat")return renderChat(el);
if(id==="workspace")return renderWorkspace(el);
if(STUDIO_PAGES.includes(id))return renderStudioPage(el,id);
if(id==="settings")return renderSettingsPage(el);
if(id==="pet")return renderPetPage(el);
if(id==="share")return renderSharePage(el);
if(id==="models")return renderModels(el);
if(id==="mcp")return renderConnect(el);
if(id==="plugins")return renderPlugins(el);


if(id==="packs"){
if(window.JavisPacks)return window.JavisPacks.render(el);
el.innerHTML=placeholder("packs",window.t("cs.mod_not_ready",{ten:"packs.js"}));
return;
}
if(id==="channels")return renderChannels(el);
if(id==="account")return renderAccount(el);
if(id==="files")return renderFiles(el);
if(id==="coding")return renderCoding(el);
if(CODE_PAGES.includes(id))return renderCode(el,id);
if(id==="tasks"){

if(!window.JavisTasks){
el.innerHTML=placeholder("tasks",window.t("cs.mod_not_ready",{ten:"tasks.js"}));
return;
}
_pageLeave=()=>{try{window.JavisTasks.unmount();}catch(e){}};
return window.JavisTasks.mount(el);
}
if(id==="webhooks")return renderWebhooks(el);
if(id==="logins"){

if(window.JavisLoginVault)return window.JavisLoginVault.mount(el);
el.innerHTML=placeholder("logins",window.t("cs.mod_not_ready",{ten:"login-vault.js"}));
return;
}
if(id==="chatbots")return renderChatbots(el);
if(id==="teams"){



if(!window.JavisTeams){
el.innerHTML=placeholder("teams",window.t("cs.mod_not_ready",{ten:"teams.js"}));
return;
}
el.classList.add("cview-flush");
document.body.classList.add("on-teams");
_pageLeave=()=>{
el.classList.remove("cview-flush");
document.body.classList.remove("on-teams");
try{if(window.JavisTeams.leave)window.JavisTeams.leave();}catch(e){}
};
return window.JavisTeams.render(el);
}
if(id==="conversations")return renderConversations(el);
if(id==="learn")return renderLearn(el);
if(id==="logs")return renderLogs(el);
if(id==="usage")return renderUsage(el);
el.innerHTML=placeholder(id);
}



const LOAI_KHO={skills:"skill",plugins:"tool",mcp:"connector"};
const TEN_CUA_BAN={get skills(){return window.t("store.tab_skills");},
get plugins(){return window.t("store.tab_plugins");},
get mcp(){return window.t("store.tab_mcp");}};









function hangTabKho(id,cucBo){
const kind=LOAI_KHO[id];
if(!kind)return null;
const row=document.createElement("div");
row.className="cat-filter";
row.style.margin="0 0 14px";
const ds=(cucBo&&cucBo.length)?cucBo
:[{nhan:TEN_CUA_BAN[id]||window.t("store.tab_mine"),chon:true}];







row.innerHTML=ds.map((x,i)=>
`<button class="tab-kho${x.chon?" on":""}" data-tab-cb="${i}">${esc(x.nhan)}</button>`).join("")
+ `<button class="tab-kho" data-mo-kho="${kind}">${ic("package")} Javis Store</button>`;
row.querySelectorAll("[data-tab-cb]").forEach(b=> b.onclick=()=>{
const f=ds[Number(b.dataset.tabCb)];
if(f&&f.bam)f.bam();
});
const nut=row.querySelector("[data-mo-kho]");



nut.onclick=()=> _goiNhom("packs",()=>{
if(window.JavisPacks&&window.JavisPacks.moKho){
window.JavisPacks.moKho(kind,id,VIEW_META[id]?VIEW_META[id].label:id);
}else{const s=window.Alpine&&Alpine.store("nav");if(s&&s.go)s.go("packs");}
});
return row;
}


function renderStudioPage(el,id){
el.innerHTML=`<div class="stab-panel" id="panel-${id}"></div>`;
const tab=hangTabKho(id);
if(tab)el.insertBefore(tab,el.firstChild);
const fn=window.JavisStudio&&window.JavisStudio[id];
if(fn){try{fn();}catch(e){el.innerHTML=placeholder(id,window.t("cs.err_load")+ e.message);}}
else el.innerHTML=placeholder(id,window.t("cs.mod_not_ready",{ten:"studio.js"}));
}



const CODE_PAGES=["terminal"];









function renderCode(el,id){
const fn=window.JavisCode&&window.JavisCode.render;
if(!fn){el.innerHTML=placeholder(id,window.t("cs.mod_not_ready",{ten:"code-term.js"}));return;}
_pageLeave=()=>{
el.classList.remove("cview-flush");
try{window.JavisCode.roi();}catch(e){}
};
try{fn(el,id);}catch(e){el.innerHTML=placeholder(id,window.t("cs.err_load")+ e.message);}
}



function renderChatbots(el){
const fn=window.JavisChatbots&&window.JavisChatbots.render;
if(fn){try{fn(el);}catch(e){el.innerHTML=placeholder("chatbots",window.t("cs.err_load")+ e.message);}}
else el.innerHTML=placeholder("chatbots",window.t("cs.mod_not_ready",{ten:"chatbots.js"}));
}


function renderConversations(el){
const fn=window.JavisConversations&&window.JavisConversations.render;
if(fn){try{fn(el);}catch(e){el.innerHTML=placeholder("conversations",window.t("cs.err_load")+ e.message);}}
else el.innerHTML=placeholder("conversations",window.t("cs.mod_not_ready",{ten:"conversations.js"}));
}







function renderCoding(el){
if(!window.JavisCoding){el.innerHTML=placeholder("coding",window.t("cs.mod_not_ready",{ten:"coding.js"}));return;}
_injectChatCss();
if(_chatSlots.length)_returnChatNodes();
document.body.classList.add("on-chat");
window.JavisCoding.render(el,{borrow:_borrowChatNodes});


_pageLeave=()=>{
try{if(window.JavisCoding.roi)window.JavisCoding.roi();}catch(e){}
_returnChatNodes();
};
}


function renderWorkspace(el){
if(!window.JavisWorkspace){el.innerHTML=placeholder("workspace",window.t("cs.mod_not_ready",{ten:"workspace.js"}));return;}
_injectChatCss();
if(_chatSlots.length)_returnChatNodes();
document.body.classList.add("on-chat");
window.JavisWorkspace.render(el,{borrow:_borrowChatNodes});



_pageLeave=()=>{
try{if(window.JavisWorkspace.roi)window.JavisWorkspace.roi();}catch(e){}
_returnChatNodes();
};
}

function placeholder(id,note){
const m=VIEW_META[id]||{};
return `<div class="cview-placeholder">
      <div class="ph-ico">${ic(m.icon||"sparkles",{cls:"ic-xl"})}</div>
      <div><b>${esc(m.label||id)}</b> - ${window.t("cs.ph_dev")}</div>
      <div style="max-width:380px;font-size:14px;opacity:.7">${esc(note||window.t("cs.ph_note"))}</div>
    </div>`;
}




let _uzCss=false;
function _injectUsageCss(){
if(_uzCss)return;_uzCss=true;
const css=`
    .uz-wrap{max-width:840px}
    .uz-cards{display:flex;gap:14px;flex-wrap:wrap;margin-bottom:24px}
    .uz-card{flex:1 1 150px;background:var(--glass);border:1px solid var(--glass-brd);border-radius:12px;padding:14px 16px}
    .uz-card .uz-k{font-size:12px;color:var(--text3);letter-spacing:.3px}
    .uz-card .uz-v{font-size:23px;font-weight:700;color:var(--text);margin-top:4px;font-variant-numeric:tabular-nums}
    .uz-card .uz-sub{font-size:12px;color:var(--text2);margin-top:4px}
    .uz-card.accent .uz-v{color:var(--accent)}
    .uz-sec-h{font-size:12px;color:var(--text3);text-transform:uppercase;letter-spacing:1px;margin:0 0 12px;font-weight:600}
    .uz-chart{display:flex;align-items:flex-end;gap:5px;height:150px;padding:6px 2px 0}
    .uz-bar-col{flex:1 1 0;display:flex;align-items:flex-end;justify-content:center;height:100%;min-width:0;cursor:default}
    .uz-bar{width:64%;max-width:24px;background:linear-gradient(180deg,var(--accent),var(--accent-ink));border-radius:4px 4px 0 0;transition:opacity .15s;min-height:3px}
    .uz-bar.empty{background:rgba(255,255,255,.07)}
    .uz-bar-col:hover .uz-bar{opacity:.75}
    .uz-xlabels{display:flex;gap:5px;border-top:1px solid var(--glass-brd);padding-top:5px;margin-bottom:26px}
    .uz-xl{flex:1 1 0;text-align:center;font-size:9.5px;color:var(--text3);white-space:nowrap;overflow:hidden}
    .uz-tbl{width:100%;border-collapse:collapse;font-size:13.5px}
    .uz-tbl th{text-align:left;color:var(--text3);font-weight:600;font-size:12px;padding:6px 10px;border-bottom:1px solid var(--glass-brd)}
    .uz-tbl td{padding:8px 10px;border-bottom:1px solid var(--surface-2);font-variant-numeric:tabular-nums}
    .uz-tbl td.num{text-align:right;color:var(--link-ink)}
    .uz-tbl .uz-prov{color:var(--text)}
    .uz-tbl .uz-mdl{color:var(--text3);font-size:12px}
    .uz-note{margin-top:20px;font-size:12px;color:var(--text3);line-height:1.55;max-width:640px}`;
const s=document.createElement("style");s.textContent=css;document.head.appendChild(s);
}
const _uzTok=(n)=>{n=+n||0;if(n >=1e6)return(n / 1e6).toFixed(n >=1e7?0:1)+ "M";if(n >=1e3)return(n / 1e3).toFixed(n >=1e4?0:1)+ "k";return "" + n;};
const _uzCost=(c)=>(+c > 0?"$" +(+c).toFixed(+c < 0.01?4:2):"-");
const _UZ_PROV={cli:"Claude Code",codex:"ChatGPT",openrouter:"OpenRouter",openai:"OpenAI","anthropic-api":"Anthropic"};
const _uzModel=(m)=>(m||"").split("/").pop().replace(/^(claude-|gpt-)/,"").slice(0,26);

async function renderUsage(el){



if(!window.JavisUsage&&window.JavisNapCham)await window.JavisNapCham.cho("usage");
if(window.JavisUsage&&window.JavisUsage.render){try{return window.JavisUsage.render(el);}catch(e){}}
_injectUsageCss();
el.innerHTML=`<div class="uz-wrap"><div class="cview-placeholder" style="min-height:200px"><div class="ph-ico">${ic("loader",{cls:"ic-xl ic-spin"})}</div><div class="dim">${window.t("cs.uz_loading")}</div></div></div>`;
let d;
try{d=await(await fetch("/usage")).json();}
catch(e){el.innerHTML=`<div class="uz-wrap"><div class="cview-placeholder"><div class="ph-ico">${ic("chart-column",{cls:"ic-xl ic-dim"})}</div><div>${window.t("cs.uz_err")}</div></div></div>`;return;}
const daily=d.daily||[];
const today=d.today||{items:[],total:{in:0,out:0,cost:0,turns:0}};
const all=d.all_time||{items:[],total:{in:0,out:0,cost:0,turns:0}};
const tt=today.total,at=all.total;

const orCard=(d.openrouter&&d.openrouter.remaining !=null)
?`<div class="uz-card"><div class="uz-k">${window.t("cs.uz_or_left")}</div><div class="uz-v" style="color:var(--green)">$${(+d.openrouter.remaining).toFixed(2)}</div><div class="uz-sub">${window.t("cs.uz_used")} $${(+(d.openrouter.used||0)).toFixed(2)}</div></div>`:"";
const cards=`<div class="uz-cards">
      <div class="uz-card accent"><div class="uz-k">${window.t("cs.uz_today")}</div><div class="uz-v">${_uzTok(tt.in + tt.out)}</div><div class="uz-sub">${_uzTok(tt.in)}↑ ${_uzTok(tt.out)}↓ · ${window.t("cs.uz_turns",{count:tt.turns||0})}${tt.cost > 0?" · $" + tt.cost.toFixed(2):""}</div></div>
      <div class="uz-card"><div class="uz-k">${window.t("cs.uz_total")}</div><div class="uz-v">${_uzTok(at.in + at.out)}</div><div class="uz-sub">${_uzTok(at.in)}↑ ${_uzTok(at.out)}↓${at.cost > 0?" · $" + at.cost.toFixed(2):""}</div></div>
      ${orCard}
    </div>`;

const maxv=Math.max(1,...daily.map(x=> x.in + x.out));
const bars=daily.map(x=>{
const v=x.in + x.out,h=v > 0?Math.max(3,Math.round(v / maxv*100)):0;
const tip=`${x.day}: ${_uzTok(v)} token${x.cost > 0?" · $" + x.cost.toFixed(2):""} · ${window.t("cs.uz_turns",{count:x.turns||0})}`;
return `<div class="uz-bar-col" title="${esc(tip)}"><div class="uz-bar ${v > 0?"":"empty"}" style="height:${h}%"></div></div>`;
}).join("");
const xlabels=daily.map(x=> `<div class="uz-xl">${esc(x.day.slice(8))}</div>`).join("");
const chart=daily.length?`<div class="uz-sec-h">${window.t("cs.uz_chart_head",{so:daily.length})}</div>
      <div class="uz-chart">${bars}</div><div class="uz-xlabels">${xlabels}</div>`:"";

const scope=today.items.length?window.t("cs.uz_scope_today"):window.t("cs.uz_scope_all");
const items=today.items.length?today.items:all.items;
const rows=items.length?items.map(i=> `<tr>
        <td><span class="uz-prov">${esc(_UZ_PROV[i.provider]||i.provider)}</span> <span class="uz-mdl">${esc(_uzModel(i.model))}</span></td>
        <td class="num">${_uzTok(i.in)}</td><td class="num">${_uzTok(i.out)}</td>
        <td class="num">${i.turns||0}</td><td class="num">${_uzCost(i.cost)}</td></tr>`).join("")
:`<tr><td colspan="5" style="padding:16px;color:var(--text3)">${window.t("cs.uz_no_turns")}</td></tr>`;
const table=`<div class="uz-sec-h">${window.t("cs.uz_by_provider",{pv:scope})}${infoBtn()}</div>
      <table class="uz-tbl"><thead><tr><th>${window.t("cs.uz_th_provider")}</th><th style="text-align:right">${window.t("cs.uz_th_in")}</th><th style="text-align:right">${window.t("cs.uz_th_out")}</th><th style="text-align:right">${window.t("cs.uz_th_turns")}</th><th style="text-align:right">${window.t("cs.uz_th_cost")}</th></tr></thead><tbody>${rows}</tbody></table>`;

el.innerHTML=`<div class="uz-wrap">${cards}${chart}${table}
      ${infoBody(esc(window.t("cs.uz_note")))}
    </div>`;
}




let _clCss=false;
function _injectChangelogCss(){
if(_clCss)return;_clCss=true;
const css=`
    .cl-wrap{max-width:820px;margin:0 auto}
    .upd-card{margin-bottom:24px;padding:18px;border:1px solid rgba(255,107,43,.28);border-radius:16px;background:linear-gradient(135deg,rgba(255,107,43,.08),rgba(124,58,237,.05))}
    .upd-card .gcard-btn{width:auto}
    .upd-title{display:flex;align-items:center;justify-content:space-between;gap:12px}
    .upd-name{font-family:var(--font);font-size:17px;font-weight:700;color:var(--text)}
    .upd-changes{display:none;margin:10px 0;padding:10px 12px;border-left:3px solid var(--accent);background:rgba(120,140,160,.08);border-radius:7px;font-size:13px;line-height:1.55}
    /* Lý do máy này không có nút cập nhật. Có lệnh để copy nên phải cho ngắt dòng và cho bôi
       đen cả cụm - dòng lệnh mà đứt mất một chữ là chạy ra lỗi khó hiểu hơn cả lúc chưa có. */
    .upd-why{margin-top:8px;line-height:1.6;font-size:13.5px}
    /* Cách gỡ khi lệnh trên báo lỗi: cần có mặt, nhưng phải nhạt hơn lệnh chính để mắt đi đúng
       thứ tự - làm trước, chỉ đọc phần này khi vấp. */
    .upd-why-sub{margin-top:8px;padding-top:8px;border-top:1px solid var(--surface-3);
      font-size:12.5px;color:var(--text2)}
    .upd-why code{display:inline-block;margin:3px 0;padding:2px 7px;border-radius:6px;
      background:var(--surface-2);border:1px solid var(--glass-brd);user-select:all;
      overflow-wrap:anywhere;word-break:break-word}
    .upd-progress{display:none;margin-top:10px}
    .upd-rollback{display:none;margin-top:10px;padding:10px;border:1px solid var(--red);border-radius:8px;background:rgba(200,80,80,.08);font-size:13px;line-height:1.6}
    .cl-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:6px}
    .cl-cur{font-size:15px;color:var(--text)}
    .cl-badge{padding:3px 11px;border-radius:20px;font-size:13px;font-weight:600;border:1px solid rgba(255,255,255,.14)}
    .cl-badge.up{background:rgba(120,180,255,.14);border-color:rgba(120,180,255,.5);color:var(--link-ink)}
    .cl-badge.ok{background:rgba(44,122,75,.15);border-color:var(--green);color:var(--green)}
    .cl-note{font-size:14px;color:var(--text3);margin:2px 0 18px}
    .cl-note code{background:var(--surface-2);padding:1px 6px;border-radius:5px}
    .cl-rel{position:relative;padding:0 0 6px 22px;border-left:2px solid rgba(120,180,255,.22);margin-left:6px}
    .cl-rel:last-child{border-left-color:transparent}
    .cl-rel:before{content:"";position:absolute;left:-8px;top:5px;width:12px;height:12px;border-radius:50%;background:var(--panel-solid);border:2px solid rgba(120,180,255,.5)}
    .cl-rel.cur:before{background:var(--green);border-color:var(--green);box-shadow:0 0 0 4px rgba(63,220,134,.14)}
    .cl-rel.new:before{background:var(--link-ink);border-color:var(--link-ink)}
    .cl-rtop{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px}
    .cl-ver{font-size:18px;font-weight:700;color:var(--text)}
    .cl-date{font-size:13px;color:var(--text3)}
    .cl-tag{font-size:12px;padding:2px 9px;border-radius:12px;font-weight:600}
    .cl-tag.cur{background:rgba(63,220,134,.16);color:var(--green)}
    .cl-tag.new{background:rgba(120,180,255,.16);color:var(--link-ink)}
    .cl-sec{margin:0 0 12px}
    .cl-sec h4{margin:8px 0 5px;font-size:14px;color:var(--text3);font-weight:600}
    .cl-sec ul{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:5px}
    .cl-sec li{font-size:14.5px;color:var(--text);line-height:1.5;padding-left:24px;position:relative}
    /* Đoạn mã trong dòng nhật ký thường là đường dẫn dài (07%20-%20Wiki/...). Không cho ngắt
       thì trên điện thoại nó đẩy ngang cả trang, mà trang đọc chữ thì tuyệt đối không được
       cuộn ngang. */
    .cl-sec li code,.upd-changes code{background:var(--surface-2);padding:1px 5px;border-radius:5px;
      font-size:.9em;overflow-wrap:anywhere;word-break:break-word}
    .cl-sec li strong{font-weight:650}
    .cl-sec li:before{position:absolute;left:0;top:0}
    .cl-sec li:before{content:"";display:inline-block;width:1em;height:1em;vertical-align:-.14em;background-color:currentColor;mask-position:center;mask-size:contain;mask-repeat:no-repeat;-webkit-mask-position:center;-webkit-mask-size:contain;-webkit-mask-repeat:no-repeat}
    .cl-sec.feat li:before{mask-image:var(--ic-sparkles);-webkit-mask-image:var(--ic-sparkles)}
    .cl-sec.fix li:before{mask-image:var(--ic-wrench);-webkit-mask-image:var(--ic-wrench)}
    .cl-sec.imp li:before{mask-image:var(--ic-zap);-webkit-mask-image:var(--ic-zap)}
    .cl-sec.sec li:before{mask-image:var(--ic-lock);-webkit-mask-image:var(--ic-lock)}
    .cl-sec.doc li:before{mask-image:var(--ic-book-open);-webkit-mask-image:var(--ic-book-open)}
    .cl-sec.other li:before{mask-image:none;content:"•";width:auto;height:auto;background:none}
    .cl-empty{color:var(--text3);font-size:15px}
    .cl-pager{display:flex;align-items:center;justify-content:center;gap:14px;margin:24px 0 6px;padding-top:16px;border-top:1px solid rgba(255,255,255,.07)}
    .cl-pg{background:var(--surface-2);border:1px solid var(--hairline);color:var(--text);font-size:13.5px;font-weight:600;padding:7px 15px;border-radius:9px;cursor:pointer;transition:background .15s,border-color .15s,color .15s}
    .cl-pg:hover:not(:disabled){background:rgba(120,180,255,.14);border-color:rgba(120,180,255,.45);color:var(--text)}
    .cl-pg:disabled{opacity:.32;cursor:default}
    .cl-pg-info{font-size:13px;color:var(--text3);min-width:130px;text-align:center}`;
const s=document.createElement("style");s.textContent=css;document.head.appendChild(s);
}
function _clSecClass(title){
const t=(title||"").toLowerCase();
if(t.includes("thêm")||t.includes("mới"))return "feat";
if(t.includes("sửa")||t.includes("lỗi")||t.includes("fix"))return "fix";
if(t.includes("cải thiện")||t.includes("improve"))return "imp";
if(t.includes("bảo mật")||t.includes("security"))return "sec";
if(t.includes("tài liệu")||t.includes("doc"))return "doc";
return "other";
}







let _clData=null;
const _clPages=new Map();
const _clInflight=new Map();
const CL_PAGE_SIZE=20;

function _clReset(){
_clData=null;_clPages.clear();_clInflight.clear();
}



function _clFetchPage(offset,refresh){
if(!refresh&&_clPages.has(offset))return Promise.resolve(_clPages.get(offset));
if(_clInflight.has(offset))return _clInflight.get(offset);
const p=(async()=>{
const q=`/changelog?offset=${offset}&limit=${CL_PAGE_SIZE}` +(refresh?"&refresh=1":"");
const r=await fetch(q,{cache:"no-store"});
const d=await r.json();
_clData={
current:d.current,latest:d.latest,update_available:d.update_available,

total:(d.total==null?(d.releases||[]).length:d.total),
};
const rels=d.releases||[];
_clPages.set(offset,rels);
return rels;
})();
_clInflight.set(offset,p);
p.catch(()=>{}).then(()=> _clInflight.delete(offset));
return p;
}












function _clInline(s){
return esc(String(s==null?"":s)).replace(
/`([^`]+)`|\*\*([^*]+)\*\*/g,
(_m,ma,dam)=> ma !=null?"<code>" + ma + "</code>":"<strong>" + dam + "</strong>");
}
function _clRelHtml(rel){
const cls=rel.is_current?"cur":(rel.installed?"":"new");
const tag=rel.is_current?`<span class="cl-tag cur">${window.t("cs.cl_current")}</span>`
:(!rel.installed?`<span class="cl-tag new">${window.t("cs.cl_new")}</span>`:"");
const secs=(rel.sections||[]).map(s=>{
const items=(s.items||[]).map(it=> `<li>${_clInline(it)}</li>`).join("");
return `<div class="cl-sec ${_clSecClass(s.title)}"><h4>${esc(s.title)}</h4><ul>${items}</ul></div>`;
}).join("");
return `<div class="cl-rel ${cls}">
      <div class="cl-rtop"><span class="cl-ver">v${esc(rel.version)}</span>${rel.date?`<span class="cl-date">${esc(rel.date)}</span>`:""}${tag}</div>
      ${secs||`<div class="cl-empty">${window.t("cs.cl_no_detail")}</div>`}
    </div>`;
}

async function _clRenderPage(el,page){
const total0=_clData?_clData.total:0;
const pages0=Math.max(1,Math.ceil((total0||1) / CL_PAGE_SIZE));
const want=Math.min(Math.max(0,page|0),pages0 - 1);
const offset=want*CL_PAGE_SIZE;
if(!_clPages.has(offset)){

el.innerHTML=`<div class="cl-note">${window.t("cs.cl_loading")}</div>`;
try{await _clFetchPage(offset);}
catch(e){el.innerHTML=`<div class="cl-empty">${window.t("cs.cl_load_err")}</div>`;return;}
}
_clDrawPage(el,want);
}

function _clDrawPage(el,page){
const d=_clData;if(!d)return;
const cur=d.current||"?";
const upBadge=d.update_available
?`<span class="cl-badge up">${window.t("cs.cl_badge_new",{ver:esc(d.latest)})}</span>`
:`<span class="cl-badge ok">${window.t("cs.cl_badge_ok")}</span>`;
const upNote=d.update_available
?`<div class="cl-note">${window.t("cs.cl_upnote_a")} <b>Redeploy</b> ${window.t("cs.cl_upnote_b")} <code>docker compose up -d --pull always</code>.</div>`
:"";
const total=d.total||0;
const pages=Math.max(1,Math.ceil(total / CL_PAGE_SIZE));
page=Math.min(Math.max(0,page|0),pages - 1);
const slice=_clPages.get(page*CL_PAGE_SIZE)||[];
const timeline=slice.length
?slice.map(_clRelHtml).join("")
:`<div class="cl-empty">${window.t("cs.cl_empty_a")} <code>CHANGELOG.md</code> ${window.t("cs.cl_empty_b")}</div>`;
const pager=pages > 1?`<div class="cl-pager">
      <button class="cl-pg" data-clpage="${page - 1}"${page===0?" disabled":""}>‹ ${window.t("cs.cl_newer")}</button>
      <span class="cl-pg-info">${window.t("cs.cl_pg_info",{trang:page + 1,tong:pages,so:total})}</span>
      <button class="cl-pg" data-clpage="${page + 1}"${page >=pages - 1?" disabled":""}>${window.t("cs.cl_older")} ›</button>
    </div>`:"";
el.innerHTML=`<div class="cl-wrap">
      <div class="cl-head"><span class="cl-cur">${window.t("cs.cl_installed")} <b>v${esc(cur)}</b></span>${upBadge}</div>
      ${upNote}
      ${timeline}
      ${pager}
    </div>`;
el.querySelectorAll(".cl-pg[data-clpage]").forEach(b=>{
if(b.disabled)return;
b.onclick=async()=>{
await _clRenderPage(el,parseInt(b.dataset.clpage,10)||0);
let n=el;while(n&&n.scrollHeight <=n.clientHeight + 1)n=n.parentElement;
if(n)n.scrollTop=0;
};
});
}

async function renderLogs(el){
_injectChangelogCss();


_clReset();
const myGen=_renderGen;
el.innerHTML=`<div class="cl-wrap">
      <section class="upd-card" aria-label="${window.t("cs.upd_aria")}">
        <div class="upd-title"><span class="upd-name">Javis OS</span><span class="gcard-tag" id="updVerTag">…</span></div>
        <div class="gcard-meta" id="updVerMeta">${window.t("cs.upd_checking")}</div>
        <div class="upd-changes" id="updVerChangelog"></div>
        <div class="js-actions">
          <button class="gcard-btn ghost" id="updVerCheck">${window.t("qs.recheck")}</button>
          <button class="gcard-btn" id="updVerUpdate" style="display:none">${ic("upload-cloud")} ${window.t("cs.upd_now")}</button>
        </div>
        <div class="upd-progress" id="updVerProgress"></div>
        <div class="gcard-meta" id="updVerStatus"></div>
        <div class="upd-rollback" id="updVerRollback"></div>
        ${window.JavisStar?window.JavisStar.theUngHo():""}
      </section>
      <div id="clTimeline"><div class="cl-note">${window.t("cs.cl_loading")}</div></div>
    </div>`;

const _snGo=el.querySelector(".sn-ho .sn-go");
if(_snGo)_snGo.onclick=()=> window.JavisStar.open();

wireUpdateManager(el,napTimeline);
await napTimeline();

async function napTimeline(){
try{




await _clFetchPage(0);
}catch(e){
if(myGen !==_renderGen)return;
const timeline=el.querySelector("#clTimeline");
if(timeline)timeline.innerHTML=`<div class="cl-empty">${window.t("cs.cl_load_err")}</div>`;
return;
}
if(myGen !==_renderGen)return;
const timeline=el.querySelector("#clTimeline");
if(timeline)await _clRenderPage(timeline,0);
}
}

const UPDATE_STEPS=[
["preparing","cs.upd_step_prepare"],["pulling","cs.upd_step_pull"],["installing","cs.upd_step_install"],
["restarting","cs.upd_step_restart"],["health_check","cs.upd_step_health"],["done","cs.upd_step_done"],
];

const updateModeLabel=(j)=> j.mode==="docker"?"Docker / VPS"
:j.mode==="windows"?"Windows"
:(j.platform==="mac"?"macOS":"Linux");









function _updVimSaoKhongCoNut(maLyDo){
if(maLyDo==="watchtower_off"){

return window.t("cs.upd_wt_a")+ " <b>" + window.t("cs.upd_wt_b")+ "</b>" + infoBtn()+ infoBody(window.t("cs.upd_wt_c")
+ "<br><code>curl -fsSLO https://raw.githubusercontent.com/blogminhquy/javis-os/main/docker-compose.yml</code>"
+ "<br><code>docker compose up -d --pull always</code><br>"
+ window.t("cs.upd_wt_d")
+ "<br><code>docker compose --profile update up -d</code><br>"
+ window.t("cs.upd_wt_e")
+ " <code>docker compose up -d --pull always</code>."



+ "<div class=\"upd-why-sub\">" + window.t("cs.upd_wt_f")+ " <code>no configuration file provided: not found</code> "
+ window.t("cs.upd_wt_g")+ "<br>"
+ "<code>docker ps --format '{{.Names}}\\t{{.Label \"com.docker.compose.project.working_dir\"}}'</code>"
+ "</div>");
}
if(maLyDo==="no_token"){
return window.t("cs.upd_nt_a")+ " <b>" + window.t("cs.upd_nt_b")+ "</b>" + infoBtn()
+ infoBody(window.t("cs.upd_nt_c")+ " <b>Redeploy</b> " + window.t("cs.upd_nt_d")
+ " <code>docker compose up -d --pull always</code>.");
}

return "↻ " + window.t("cs.upd_fb_a")+ " <b>Redeploy</b>" + window.t("cs.upd_fb_b")
+ " <code>docker compose up -d --pull always</code>.";
}

function wireUpdateManager(root,napLai){
const q=(id)=> root.querySelector("#" + id);
const progress=(phase,extra)=>{
const box=q("updVerProgress");if(!box)return;
box.style.display="";
const normalized=phase==="rolling_back"?"health_check":phase;
let at=UPDATE_STEPS.findIndex(x=> x[0]===normalized);if(at < 0)at=0;
box.innerHTML=`<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:13px">${
UPDATE_STEPS.map((s,i)=> `<span style="${i===at?"font-weight:600":"opacity:.7"}">${i < at?OK_ICON:(i===at?ic("loader",{cls:"ic-spin"}):ic("circle",{cls:"ic-dim"}))} ${esc(window.t(s[1]))}</span>`).join('<span style="opacity:.4"> → </span>')
}</div>${phase==="rolling_back"?`<div style="margin-top:6px;color:var(--red)">↩ ${window.t("cs.upd_rolling")}</div>`:""}${extra?`<div style="margin-top:6px;opacity:.85">${esc(extra)}</div>`:""}`;
};
const loadChanges=async()=>{
const box=q("updVerChangelog");if(!box)return;


let rels=[];try{rels=await _clFetchPage(0);}catch(e){return;}
const fresh=rels.filter(r=> !r.installed).slice(0,2);
if(!fresh.length){box.style.display="none";return;}
box.style.display="";
box.innerHTML="<b>" + window.t("cs.upd_whatsnew")+ "</b>" + fresh.map(r=>{
const items=(r.sections||[]).flatMap(s=> s.items||[]).slice(0,3);
return `<div style="margin-top:5px">v${esc(r.version)}${r.date?" · " + esc(r.date):""}</div><ul style="margin:2px 0 0 16px;padding:0">${items.map(it=> `<li>${_clInline(it)}</li>`).join("")}</ul>`;
}).join("");
};
const loadVersion=async()=>{
const tag=q("updVerTag"),meta=q("updVerMeta"),update=q("updVerUpdate"),changes=q("updVerChangelog");
if(!tag||!meta||!update)return;
meta.textContent=window.t("cs.upd_checking");
let j={};try{j=await(await fetch("/version",{cache:"no-store"})).json();}
catch(e){meta.innerHTML=WARN_ICON + " " + window.t("cs.upd_check_err");return;}
tag.textContent="v" +(j.current||"?");
root.dataset.currentVersion=j.current||"";
root.dataset.previousVersion=j.previous_version||"";
root.dataset.updateMode=j.mode||"";
if(changes){changes.style.display="none";changes.innerHTML="";}
const mode=updateModeLabel(j)||j.mode||"";
if(j.update_available){
const base=`🆕 ${window.t("cs.upd_have_new")} <b>v${esc(j.latest)}</b> ${window.t("cs.upd_running",{ver:esc(j.current)})} · ${esc(mode)}`;
if(j.can_self_update){meta.innerHTML=base;update.style.display="";}
else{
meta.innerHTML=base + '<div class="upd-why">' + _updVimSaoKhongCoNut(j.self_update_off)+ "</div>";
update.style.display="none";
}
loadChanges();
}else{
meta.innerHTML=j.latest?`${OK_ICON} ${window.t("cs.upd_latest",{ver:esc(j.current)})} · ${esc(mode)}`:`v${esc(j.current)} · ${esc(mode)}${j.error?" · " + window.t("cs.upd_nocompare"):""}`;
update.style.display="none";
}
};




const check=q("updVerCheck");
if(check)check.onclick=async()=>{



_clReset();
try{await _clFetchPage(0,true);}catch(e){}
await loadVersion();
if(typeof napLai==="function")await napLai();
};
const update=q("updVerUpdate");
if(update)update.onclick=async()=>{
if(!confirm(window.t("cs.upd_confirm")))return;
const status=q("updVerStatus"),rollback=q("updVerRollback");
const oldCur=root.dataset.currentVersion||"";
update.disabled=true;if(rollback){rollback.style.display="none";rollback.innerHTML="";}
progress("preparing",window.t("cs.upd_preparing"));status.textContent="";
let resp;try{resp=await(await fetch("/update",{method:"POST"})).json();}
catch(e){resp={ok:true};}
if(resp&&resp.ok===false){
update.disabled=false;q("updVerProgress").style.display="none";
status.innerHTML=WARN_ICON + " " + esc(resp.error||window.t("cs.upd_failed"))+(resp.manual?" " + window.t("cs.upd_run")+ " <code>" + esc(resp.manual)+ "</code>":"");
return;
}
status.innerHTML=ic("loader",{cls:"ic-spin"})+ " " + window.t("cs.upd_running_now");
window.__javisUpdating=true;
const t0=Date.now();
let longNote=false;
const poll=setInterval(async()=>{
const waited=Date.now()- t0;
if(waited >=UPD_LONG_MS&&!longNote){
longNote=true;
status.innerHTML=ic("loader",{cls:"ic-spin"})+ " " + window.t("cs.upd_pulling_long");
}
let state=null;try{state=await(await fetch("/update/status",{cache:"no-store"})).json();}catch(e){}
if(state&&state.state&&state.state.phase){
const phase=state.state.phase,result=state.state.result;
const stash=state.state.stashed?ic("package")+ " " + window.t("cs.upd_stashed"):"";
progress(phase,stash);
if(result==="success"){clearInterval(poll);status.innerHTML=OK_ICON + " " + window.t("cs.upd_done_reload");setTimeout(_taiLaiKhiSan,1500);return;}
if(result==="rolled_back"){clearInterval(poll);window.__javisUpdating=false;status.innerHTML="↩ " + window.t("cs.upd_rb_a")+ " <b>" + window.t("cs.upd_rb_b")+ "</b>.";update.disabled=false;return;}
if(["pull_failed","rollback_failed","error"].includes(result)){
clearInterval(poll);window.__javisUpdating=false;q("updVerProgress").style.display="none";
status.innerHTML=WARN_ICON + " " + esc(state.state.error||window.t("cs.upd_err"))+ " " + window.t("cs.upd_see")+ " <code>update.log</code>.";update.disabled=false;return;
}
}
try{
const v=await(await fetch("/version",{cache:"no-store"})).json();
const docker=root.dataset.updateMode==="docker";
if((docker||!(state&&state.state&&state.state.phase))&&v.update_available===false&&v.current&&v.current !==oldCur){
clearInterval(poll);status.innerHTML=OK_ICON + " " + window.t("cs.upd_done_reload");setTimeout(_taiLaiKhiSan,1500);return;
}
}catch(e){}
if(waited >=UPD_WAIT_MS){
clearInterval(poll);window.__javisUpdating=false;
status.innerHTML=WARN_ICON + " " + window.t("cs.upd_timeout");
if(rollback&&root.dataset.updateMode==="docker"){
const prev=root.dataset.previousVersion||"";
rollback.style.display="";
rollback.innerHTML="<b>" + window.t("cs.upd_rb_docker")+ "</b><br><code>docker compose pull && docker compose up -d</code>" +(prev?`<br>${window.t("cs.upd_pin_a")} <code>ghcr.io/blogminhquy/javis-os:${esc(prev)}</code> ${window.t("cs.upd_pin_b")}`:"");
}
update.disabled=false;
}
},3000);
};
loadVersion();
}

const fbrain=()=>(window.currentBrainPath?currentBrainPath():"brain");






function _dlGo(url){
const a=document.createElement("a");
a.href=url;a.rel="noopener";a.style.display="none";
document.body.appendChild(a);a.click();
setTimeout(()=> a.remove(),0);
}
const _dlFileUrl=(rel)=> `/files/raw?brain=${encodeURIComponent(fbrain())}&path=${encodeURIComponent(rel)}&dl=1`;
const _dlZipUrl=(rel)=> `/files/zip?brain=${encodeURIComponent(fbrain())}&path=${encodeURIComponent(rel)}`;
const _dlFile=(rel)=> _dlGo(_dlFileUrl(rel));


async function _dlFolder(rel,name){
let d={};
try{
const r=await fetch(_dlZipUrl(rel)+ "&probe=1");
d=await r.json().catch(()=>({}));
}catch(e){alert(window.t("cs.dl_read_err")+ e.message);return;}
if(d.error){alert(d.error);return;}
if(!d.files){alert(window.t("cs.dl_empty",{ten:name}));return;}
const mb=(d.bytes||0) / 1048576;
if(mb > 200&&!confirm(window.t("cs.dl_confirm",{ten:name,so:d.files,mb:mb.toFixed(0)})))return;
_dlGo(_dlZipUrl(rel));
}




function _humanSize(n){if(n < 1024)return n + " B";if(n < 1048576)return(n / 1024).toFixed(1)+ " KB";return(n / 1048576).toFixed(1)+ " MB";}
function _fileIcon(ext){
return ic(_fileIconName(ext));
}
function _fileIconName(ext){
if([".md",".txt"].includes(ext))return "file-text";
if([".png",".jpg",".jpeg",".gif",".webp",".svg",".bmp"].includes(ext))return "image";
if([".json",".yaml",".yml",".toml",".ini",".env"].includes(ext))return "settings";
if([".js",".ts",".py",".sh",".bat",".css",".html"].includes(ext))return "file-code";
if([".mp3",".wav",".ogg"].includes(ext))return "file-audio";
if(ext===".pdf")return "file-type";
return "file";
}
let _fmCss=false;
function _injectExtraCss(){
if(_fmCss)return;_fmCss=true;
const css=`
    .fm-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}
    .fm-crumb{flex:1;min-width:160px;font-size:15px;color:var(--text3)}
    .fm-crumb a{color:var(--link-ink);cursor:pointer;text-decoration:none} .fm-crumb a:hover{text-decoration:underline}
    .fm-actions{display:flex;gap:6px;flex-wrap:wrap}
    .fm-search-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:14px}
    .fm-search{flex:1 1 360px;max-width:700px;margin:0;padding:8px 11px;border-radius:10px}
    .fm-search input{font-size:14px}
    .fm-search-modes{margin:0;flex:none}
    .fm-search-meta{min-width:130px;color:var(--text3);font-size:12px}
    .fm-search-row{cursor:pointer}
    .fm-search-main{flex:1;min-width:0}
    .fm-search-name{display:flex;align-items:center;gap:8px;color:var(--text);font-size:15px}
    .fm-search-path,.fm-search-snip{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .fm-search-path{margin-top:2px;color:var(--text3);font-size:12px}
    .fm-search-snip{margin-top:3px;color:var(--text3);font-size:12px}
    .fm-search-kind{flex:none;color:var(--text3);font-size:11px;border:1px solid var(--hairline);border-radius:99px;padding:2px 7px}
    .fm-search-row .fm-row-act{opacity:1}
    .fm-uplabel{cursor:pointer}
    .fm-list{display:flex;flex-direction:column;border:1px solid var(--hairline);border-radius:10px;overflow:hidden}
    .fm-row{display:flex;align-items:center;gap:10px;padding:9px 12px;border-bottom:1px solid var(--surface-2);cursor:default}
    .fm-row:last-child{border-bottom:none} .fm-row:hover{background:rgba(120,180,255,.06)}
    .fm-ico{flex:none} .fm-name{flex:1;color:var(--text);font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .fm-row.is-dir .fm-ico,.fm-row.is-dir .fm-name{cursor:pointer}
    .fm-row.fm-target{box-shadow:inset 3px 0 0 var(--link-ink);background:rgba(120,180,255,.10);animation:fmFlash 1.7s ease}
    @keyframes fmFlash{0%,45%{background:rgba(120,180,255,.42)}100%{background:rgba(120,180,255,.10)}}
    .fm-size{color:var(--text3);font-size:13px;min-width:60px;text-align:right}
    .fm-row-act{display:flex;gap:5px;opacity:.6;transition:.15s} .fm-row:hover .fm-row-act,.fm-row:focus-within .fm-row-act{opacity:1}
    @media(hover:none){.fm-row-act{opacity:1}}
    .fm-row-act button{background:var(--surface-2);border:1px solid var(--hairline);color:var(--text3);cursor:pointer;font-size:13px;padding:3px 9px;border-radius:6px;white-space:nowrap} .fm-row-act button:hover{color:var(--text-hi);border-color:rgba(120,180,255,.5)}
    .fm-row-act button.danger:hover{color:var(--red);border-color:rgba(255,120,120,.5)}
    /* Mở file trong trang Tệp tin: trình sửa DÍNH vào đúng khung của trang, không popup nữa.
       Cùng một node #noteEditor mà trang Trò chuyện vẫn mượn - một trình sửa, một trải nghiệm. */
    .fm-edit{display:none;position:relative;min-height:0}
    .fm-page.edit-on{display:flex;flex-direction:column;height:100%}
    .fm-page.edit-on>.fm-browse{display:none}
    .fm-page.edit-on>.fm-edit{display:flex;flex:1 1 auto}
    .fm-edit>.note-editor:not(.ne-full){position:static;inset:auto;z-index:auto;flex:1 1 auto;min-height:0;border:1px solid var(--hairline);border-radius:12px;overflow:hidden}
    .fm-miss{margin-bottom:12px;padding:11px 13px;border:1px solid rgba(224,160,74,.45);border-radius:10px;background:rgba(224,160,74,.08);color:var(--warn-ink);font-size:13px;line-height:1.55}
    .fm-miss b{color:var(--text)}
    .fm-miss-hits{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
    .fm-miss-hits button{background:var(--surface-2);border:1px solid var(--hairline);color:var(--text2);cursor:pointer;font-size:12.5px;padding:4px 9px;border-radius:6px}
    .fm-miss-hits button:hover{color:var(--text-hi);border-color:var(--link-ink)}
    .fm-fix{margin-bottom:12px;padding:12px 14px;border:1px solid rgba(224,160,74,.45);border-radius:10px;background:rgba(224,160,74,.08);color:var(--text2);font-size:13px;line-height:1.6}
    .fm-fix.xong{border-color:rgba(63,220,134,.45);background:rgba(63,220,134,.08)}
    .fm-fix b{color:var(--text)}
    .fm-fix code{background:var(--surface-2);border-radius:4px;padding:1px 5px;font-size:12px}
    .fm-fix-list{margin:9px 0 2px;max-height:190px;overflow:auto;border:1px solid var(--hairline);border-radius:8px}
    .fm-fix-row{display:flex;align-items:center;gap:8px;padding:5px 10px;border-bottom:1px solid var(--surface-2);font-size:12.5px;color:var(--text3)}
    .fm-fix-row:last-child{border-bottom:none}
    .fm-fix-row span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text2)}
    .fm-fix-row em{flex:none;font-style:normal;font-size:11.5px;opacity:.8}
    .fm-fix-act{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
    @media(max-width:700px){.fm-fix-row em{display:none}}
    .si-grid{display:flex;flex-direction:column;gap:14px;max-width:640px}
    .si-field label{display:block;font-size:14px;color:var(--text3);margin-bottom:5px}
    .si-field select,.si-field input,.si-field textarea{width:100%;padding:8px 10px;border-radius:8px;border:1px solid var(--hairline);background:var(--field-bg);color:var(--text);font-size:15px;outline:none}
    .si-field textarea{min-height:80px;resize:vertical;font-family:inherit}
    .si-row{display:flex;gap:10px;flex-wrap:wrap}
    .si-chip{padding:7px 14px;border-radius:20px;border:1px solid var(--hairline);background:var(--surface-2);color:var(--text);cursor:pointer;font-size:14px}
    .si-chip.sel{border-color:var(--accent);background:rgba(255,138,60,.15);color:var(--accent-ink)}
    .si-level-note{flex-basis:100%;margin-top:6px;font-size:14px;line-height:1.45;color:var(--text2)}
    .si-level-note.is-full{color:var(--warn-ink, var(--text))}
    @media (pointer:coarse){.si-level-note{font-size:16px}}
    .si-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:4px}
    .si-status{margin-top:16px;padding:12px 14px;border-radius:10px;background:var(--surface-1);border:1px solid rgba(255,255,255,.07);font-size:15px;color:var(--text)}
    .si-log{margin-top:16px} .si-log .le{padding:10px 12px;border-left:2px solid rgba(120,180,255,.4);background:rgba(255,255,255,.02);margin-bottom:8px;border-radius:0 8px 8px 0;font-size:14px;white-space:pre-wrap;color:var(--text2)}
    .kn-health{display:grid;grid-template-columns:repeat(4,minmax(130px,1fr));gap:10px;margin:16px 0}
    .kn-kpi{padding:13px 14px;border:1px solid var(--hairline);border-radius:11px;background:var(--surface-1)}
    .kn-kpi b{display:block;font-size:22px;color:var(--text);margin-top:4px}.kn-kpi span{font-size:12px;color:var(--text3)}
    /* MỘT cột. Trước đây là lưới 2 cột, và nó chống lại chính thứ nó bày ra: khu Cần bạn xử
       lý nằm cột phải bị bóp còn ~1/3 bề ngang, nên mỗi việc kẹt phải cuộn trong một ô hẹp để
       đọc hết lý do - trong khi hai khu bên trái thường trống trơn. Xếp dọc thì mọi khu đều
       được cả bề ngang, và thứ tự đọc đúng thứ tự cần làm. */
    .kn-layout{display:flex;flex-direction:column;gap:14px;align-items:stretch}
    .kn-panel{border:1px solid var(--hairline);border-radius:12px;background:rgba(255,255,255,.018);overflow:hidden}
    .kn-panel-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,.07)}
    .kn-panel-head b{font-size:14px;color:var(--text)}.kn-panel-head span{font-size:12px;color:var(--text3)}
    .kn-panel-head .kn-head-right{display:flex;align-items:center;gap:10px}
    .kn-wipe{background:none;border:none;padding:2px 4px;font:inherit;font-size:12px;color:var(--text3);
      cursor:pointer;border-radius:6px;text-decoration:underline;text-underline-offset:2px}
    .kn-wipe:hover{color:var(--red)}.kn-wipe[disabled]{opacity:.45;cursor:default;text-decoration:none}
    .kn-list{max-height:440px;overflow:auto}.kn-empty{padding:22px;text-align:center;color:var(--text3);font-size:13px}
    .kn-task{padding:12px 14px;border-bottom:1px solid rgba(255,255,255,.055);cursor:pointer;transition:.15s}
    .kn-task:last-child{border-bottom:none}.kn-task:hover{background:rgba(127,176,255,.055)}
    .kn-task-top{display:flex;gap:9px;align-items:flex-start}.kn-task-title{flex:1;color:var(--text);font-size:14px;font-weight:600;line-height:1.35}
    .kn-pill{flex:none;border-radius:99px;padding:2px 7px;font-size:10px;border:1px solid var(--hairline);color:var(--text3)}
    .kn-task-meta{display:flex;gap:7px;flex-wrap:wrap;margin-top:5px;color:var(--text3);font-size:11px}
    .kn-ask{margin-top:8px;padding:9px 10px;border:1px solid rgba(127,176,255,.35);border-radius:10px;background:rgba(127,176,255,.06);cursor:default}
    .kn-ask-q{color:var(--text);font-size:14px;line-height:1.45;white-space:pre-wrap}
    .kn-ask-row{display:flex;gap:6px;align-items:flex-end;margin-top:8px}
    .kn-ask-input{flex:1;min-width:0;resize:vertical;min-height:40px;padding:8px 10px;border-radius:8px;border:1px solid var(--hairline);background:var(--surface-1);color:var(--text);font:inherit;font-size:16px;line-height:1.4}
    .kn-ask-send{flex:none;padding:9px 12px;border-radius:8px;border:1px solid var(--link-ink);background:rgba(127,176,255,.14);color:var(--text-hi);font-size:14px;cursor:pointer}
    .kn-ask-send[disabled]{opacity:.5;cursor:default}
    .kn-qa{padding:8px 0;border-bottom:1px solid var(--surface-2)}.kn-qa b{color:var(--text)}
    .kn-badge{border-radius:99px;padding:1px 7px;border:1px solid var(--hairline);color:var(--text2)}
    .kn-badge.ok{border-color:rgba(63,220,134,.45);color:var(--green)}.kn-badge.warn{border-color:rgba(224,160,74,.5);color:var(--warn-ink)}
    .kn-hint{margin:0 0 12px;padding:11px 13px;border:1px solid rgba(127,176,255,.35);border-radius:10px;background:rgba(127,176,255,.06);color:var(--text);font-size:14px;line-height:1.5}
    .kn-more{display:block;margin:6px auto 10px;background:none;border:none;padding:4px 8px;font:inherit;font-size:13px;color:var(--link-ink);cursor:pointer;text-decoration:underline;text-underline-offset:2px}.kn-more[hidden]{display:none}
    .kn-follow-note{margin-top:6px;font-size:13px}
    .kn-task-calm{color:var(--text2);font-size:13px}.kn-tech{margin-top:8px;font-size:12px}.kn-tech summary{cursor:pointer;color:var(--text3)}
    .kn-task-result{margin-top:6px;color:var(--text3);font-size:12px;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
    .kn-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.kn-actions button{padding:3px 8px;border-radius:6px;border:1px solid var(--hairline);background:var(--surface-1);color:var(--text2);font-size:11px;cursor:pointer}.kn-actions button:hover{border-color:var(--link-ink);color:var(--text-hi)}.kn-actions button.danger{color:var(--red)}.kn-actions button.danger:hover{border-color:var(--red);color:var(--red)}
    .kn-dot{width:8px;height:8px;border-radius:50%;display:inline-block;margin-right:6px}.kn-dot.live{background:var(--green);box-shadow:0 0 0 4px rgba(63,220,134,.12)}.kn-dot.off{background:var(--text3)}
    .kn-drawer-backdrop{position:fixed;z-index:10000;inset:0;background:rgba(3,7,16,.58);backdrop-filter:blur(2px);opacity:0;pointer-events:none;transition:opacity .2s}.kn-drawer-backdrop.open{opacity:1;pointer-events:auto}
    .kn-drawer{position:fixed;z-index:10001;top:0;right:0;width:min(520px,94vw);height:100vh;height:100dvh;background:var(--bg2);border-left:1px solid rgba(127,176,255,.25);box-shadow:-20px 0 60px rgba(0,0,0,.45);transform:translateX(105%);transition:transform .2s;display:flex;flex-direction:column}
    .kn-drawer.open{transform:translateX(0)}.kn-drawer-head{position:sticky;top:0;z-index:2;padding:12px 12px 12px 17px;border-bottom:1px solid var(--hairline);background:var(--bg2);display:flex;align-items:center;gap:10px}.kn-drawer-head b{flex:1;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.kn-drawer-head button{width:36px;height:36px;display:grid;place-items:center;background:rgba(255,255,255,.035);border:1px solid var(--hairline);border-radius:8px;color:var(--text2);font-size:22px;line-height:1;cursor:pointer}.kn-drawer-head button:hover{border-color:var(--link-ink);color:var(--text-hi)}
    .kn-drawer-body{padding:16px 17px;overflow:auto;color:var(--text2);font-size:13px;line-height:1.5}.kn-detail-block{margin-top:16px}.kn-detail-block h4{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:var(--text3);margin:0 0 7px}.kn-event{padding:8px 0;border-bottom:1px solid var(--surface-2)}
    @media(max-width:850px){.fm-search-tools{align-items:stretch}.fm-search{flex-basis:100%;max-width:none}.fm-search-meta{width:100%;min-width:0}.fm-search-kind{display:none}.kn-health{grid-template-columns:repeat(2,1fr)}.kn-list{max-height:none}}`;
const st=document.createElement("style");st.textContent=css;document.head.appendChild(st);
}



function _fmRoiTrang(){
_neHideLocationSide();
document.body.classList.remove("on-files");
_fmSauKhiDong=null;
_returnNoteEditor();
}

async function renderFiles(el){
_injectExtraCss();
let cur="";



if(document.getElementById("fmEdit"))_fmRoiTrang();
document.body.classList.add("on-files");
_pageLeave=_fmRoiTrang;
el.innerHTML=`<div class="fm-page">
      <div class="cview-section fm-browse">
      <div class="fm-search-tools">
        <div class="vault-search fm-search">
          <span class="vs-ico">${ic("search")}</span>
          <input id="fmSearch" type="search" placeholder="${window.t("cs.fm_search_ph")}" spellcheck="false" autocomplete="off">
          <button class="vs-clear" id="fmSearchClear" title="${window.t("cs.fm_search_clear")}" hidden>${X_ICON}</button>
        </div>
        <div class="vault-modes fm-search-modes" aria-label="${window.t("cs.fm_search_scope")}">
          <button class="vs-chip active" id="fmSearchName" data-mode="name" title="${window.t("cs.fm_search_by_name")}">${window.t("vault.mode_name")}</button>
          <button class="vs-chip" id="fmSearchContent" data-mode="content" title="${window.t("cs.fm_search_in_content")}">${window.t("vault.mode_content")}</button>
        </div>
        <div class="fm-search-meta" id="fmSearchMeta">${window.t("cs.fm_meta_all")}</div>
      </div>
      <div class="fm-bar">
        <div class="fm-crumb" id="fmCrumb"></div>
        <div class="fm-actions">
          <button class="s-btn-ghost" id="fmUp">↑ ${window.t("cs.fm_up")}</button>
          <button class="s-btn-ghost" id="fmHome" title="${window.t("cs.fm_home_title")}">${ic("house")} Brain</button>
          <button class="s-btn-ghost" id="fmNewDir">+ ${window.t("cs.fm_new_dir")}</button>
          <button class="s-btn-ghost" id="fmNewFile">+ File</button>
          <label class="s-btn-ghost fm-uplabel">⤒ ${window.t("cs.fm_upload")}<input type="file" id="fmUpload" hidden multiple></label>
          <button class="s-btn-ghost" id="fmZipCur" title="${window.t("cs.fm_zip_title")}">⤓ ${window.t("cs.fm_zip_btn")}</button>
          <button class="s-btn-ghost" id="fmRefresh">↻</button>
        </div>
      </div>
      <div id="fmFix"></div>
      <div id="fmMiss"></div>
      <div id="fmList" class="fm-list"><div class="pg-loading">${esc(window.t("common.loading"))}</div></div>
      </div>
      <div class="fm-edit" id="fmEdit"></div>
    </div>`;
const listEl=el.querySelector("#fmList"),crumbEl=el.querySelector("#fmCrumb");
const searchInput=el.querySelector("#fmSearch"),searchClear=el.querySelector("#fmSearchClear");
const searchMeta=el.querySelector("#fmSearchMeta"),missEl=el.querySelector("#fmMiss");
const fixEl=el.querySelector("#fmFix");
const TEXT_EDIT_EXTS=VT_TEXT_EXTS;
const IMG_EXTS=[".png",".jpg",".jpeg",".gif",".webp",".bmp",".ico"];

const rawUrl=(rel,dl)=> `/files/raw?brain=${encodeURIComponent(fbrain())}&path=${encodeURIComponent(rel)}${dl?"&dl=1":""}`;
let searchMode="name",searchTimer=null,searchSeq=0;
let homeRel="";

function resetSearchUi(){
if(searchTimer)clearTimeout(searchTimer);
searchTimer=null;searchSeq++;
searchInput.value="";
searchClear.hidden=true;
searchMeta.textContent=searchMode==="content"?window.t("cs.fm_meta_scan"):window.t("cs.fm_meta_all");
}


let upTarget=null;
async function load(path){

resetSearchUi();
missEl.innerHTML="";
listEl.innerHTML=`<div class="pg-loading">${esc(window.t("common.loading"))}</div>`;
const qp=(path===undefined||path===null)?"":`&path=${encodeURIComponent(path)}`;
let resp,d;
try{resp=await fetch(`/files/list?brain=${encodeURIComponent(fbrain())}${qp}`);d=await resp.json().catch(()=>({}));}
catch(e){listEl.innerHTML=`<div class="empty" style="padding:20px;color:var(--red)">${window.t("cs.fm_conn_err")} ${esc(e.message)}</div>`;return null;}
if(!resp.ok||d.error){
const msg=d.error||(resp.status===404
?window.t("cs.fm_err_404")
:resp.status===401?window.t("cs.fm_err_401")
:window.t("cs.fm_err_server",{ma:resp.status}));
listEl.innerHTML=`<div class="empty" style="padding:20px;color:var(--red)">${WARN_ICON} ${esc(msg)}</div>`;


const lui=String(path||"");
if(resp.status===400&&lui.includes("/")){
const ten=lui.split("/").pop();
const d2=await load(lui.slice(0,lui.lastIndexOf("/")));
if(d2)revealFile(ten);
return d2;
}
return null;
}
cur=d.path||"";upTarget=d.parent;homeRel=d.home||homeRel;
const upBtn=el.querySelector("#fmUp");if(upBtn)upBtn.style.display=(upTarget===null||upTarget===undefined)?"none":"";
crumb(d.root);
const items=d.items||[];
if(!items.length)listEl.innerHTML=`<div class="empty" style="padding:20px;text-align:center;color:var(--text3)">${window.t("cs.fm_empty_dir")}</div>`;
else{listEl.innerHTML="";items.forEach(it=> listEl.appendChild(row(it)));}


if(d.missing)khongThayFile(d.missing,d.home);
return d;
}



const trongBrain=(p,home)=>{
const h=String(home||"").replace(/\/+$/,"");
const s=String(p||"");
return h&&s.indexOf(h + "/")===0?s.slice(h.length + 1):s;
};
async function khongThayFile(missing,home){
const ten=String(missing).split("/").pop()||missing;
missEl.innerHTML=`<div class="fm-miss">${WARN_ICON} ${window.t("cs.fm_miss_a")} <b>${esc(trongBrain(missing,home))}</b> ${window.t("cs.fm_miss_b")}
        <span id="fmMissWait">${window.t("cs.fm_miss_wait")}</span>
        <div class="fm-miss-hits" id="fmMissHits"></div></div>`;
let items=[];
try{
const r=await fetch(`/files/search?brain=${encodeURIComponent(fbrain())}&q=${encodeURIComponent(ten)}&mode=name&limit=8`);
items=((await r.json())||{}).items||[];
}catch(e){}
const wait=missEl.querySelector("#fmMissWait"),hits=missEl.querySelector("#fmMissHits");
if(!wait||!hits)return;
if(!items.length){wait.textContent=window.t("cs.fm_miss_none");return;}
wait.textContent=items.length===1?window.t("cs.fm_miss_one"):window.t("cs.fm_miss_many");
items.forEach(it=>{
const b=document.createElement("button");
b.innerHTML=`${_fileIcon(it.ext||"")} ${esc(trongBrain(it.path,home)||it.name)}`;
b.onclick=()=> moTrongTrang(it.path,{name:it.name,ext:it.ext||"",type:"file"});
hits.appendChild(b);
});
}





async function soiMdHong(){
let items=[];
try{
const r=await fetch(`/files/md-hong?brain=${encodeURIComponent(fbrain())}`);
if(!r.ok)return;
items=((await r.json())||{}).items||[];
}catch(e){return;}
if(!items.length||!fixEl.isConnected)return;
veBangSua(items);
}
function veBangSua(items){
const n=items.length;
fixEl.innerHTML=`<div class="fm-fix">${WARN_ICON}
        <b>${window.t("cs.fm_fix_head",{so:n})}</b>${infoBtn()}
        ${infoBody(`${window.t("cs.fm_fix_why_a")} <code>---</code> ${window.t("cs.fm_fix_why_b")}
        <code>* * *</code> ${window.t("cs.fm_fix_why_c")}`)}
        <div class="fm-fix-list" id="fmFixList"></div>
        <div class="fm-fix-act">
          <button class="s-btn" id="fmFixGo">${window.t("cs.fm_fix_go",{so:n})}</button>
          <button class="s-btn-ghost" id="fmFixNo">${window.t("cs.fm_fix_later")}</button>
        </div></div>`;
const ds=fixEl.querySelector("#fmFixList");
items.slice(0,12).forEach(it=>{
const d=document.createElement("div");
d.className="fm-fix-row";
d.innerHTML=`${_fileIcon(".md")} <span>${esc(trongBrain(it.path,homeRel))}</span><em>${esc(it.mo_ta||"")}</em>`;
ds.appendChild(d);
});
if(n > 12){
const d=document.createElement("div");
d.className="fm-fix-row";d.textContent=window.t("cs.fm_fix_more",{so:n - 12});
ds.appendChild(d);
}
fixEl.querySelector("#fmFixNo").onclick=()=>{fixEl.innerHTML="";};
fixEl.querySelector("#fmFixGo").onclick=async(ev)=>{
const b=ev.currentTarget;b.disabled=true;b.textContent=window.t("cs.fm_fixing");
let d={};
try{
const fd=new FormData();
fd.append("brain",fbrain());
fd.append("paths",JSON.stringify(items.map(x=> x.path)));
d=await(await fetch("/files/md-hong/sua",{method:"POST",body:fd})).json();
}catch(e){d={error:e.message};}
const xong=(d.da_sua||[]).length,hong=(d.loi||[]).length;


fixEl.innerHTML=`<div class="fm-fix${hong||d.error?"":" xong"}">${hong||d.error?WARN_ICON:CHECK_ICON}
          ${d.error?`${window.t("cs.fm_fix_err")} ${esc(d.error)}`
:`${window.t("cs.fm_fix_done_a")} <b>${xong} file</b>.${hong?` ${window.t("cs.fm_fix_done_b")} <b>${hong} file</b> ${window.t("cs.fm_fix_done_c")}`:" " + window.t("cs.fm_fix_done_d")}`}
        </div>`;
if(xong)load(cur);
};
}
function crumb(rootName){
const parts=cur?cur.split("/"):[];let acc="";
let html=`<a data-p="">${ic("house")} ${esc(rootName||"brain")}</a>`;
parts.forEach(p=>{acc=acc?acc + "/" + p:p;html +=` / <a data-p="${esc(acc)}">${esc(p)}</a>`;});
crumbEl.innerHTML=html;
crumbEl.querySelectorAll("a").forEach(a=> a.onclick=()=> load(a.dataset.p));
}
function setSearchMode(mode){
if(searchTimer)clearTimeout(searchTimer);
searchTimer=null;
searchMode=mode==="content"?"content":"name";
el.querySelector("#fmSearchName").classList.toggle("active",searchMode==="name");
el.querySelector("#fmSearchContent").classList.toggle("active",searchMode==="content");
searchInput.placeholder=searchMode==="content"
?window.t("cs.fm_ph_content")
:window.t("cs.fm_ph_name");
if(searchInput.value.trim())runSearch();
else searchMeta.textContent=searchMode==="content"?window.t("cs.fm_meta_scan"):window.t("cs.fm_meta_all");
searchInput.focus();
}
async function runSearch(){
searchTimer=null;
const q=searchInput.value.trim();
searchClear.hidden=!q;
if(!q){await load(cur);return;}
if(searchMode==="content"&&q.length < 2){
searchSeq++;
listEl.innerHTML=`<div class="empty" style="padding:20px;text-align:center;color:var(--text3)">${window.t("cs.fm_min2")}</div>`;
searchMeta.textContent=window.t("cs.fm_min2_meta");
return;
}
const seq=++searchSeq;
listEl.innerHTML=`<div class="empty" style="padding:20px;text-align:center;color:var(--text3)">${window.t("cs.fm_searching")}</div>`;
searchMeta.textContent=searchMode==="content"?window.t("cs.fm_scanning"):window.t("cs.fm_by_name");
let resp,d;
try{
resp=await fetch(`/files/search?brain=${encodeURIComponent(fbrain())}&q=${encodeURIComponent(q)}&mode=${searchMode}&limit=100`);
d=await resp.json().catch(()=>({}));
}catch(e){
if(seq !==searchSeq)return;
listEl.innerHTML=`<div class="empty" style="padding:20px;color:var(--red)">${window.t("cs.fm_search_err")} ${esc(e.message)}</div>`;
searchMeta.textContent=window.t("cs.fm_search_failed");
return;
}
if(seq !==searchSeq)return;
if(!resp.ok||d.error){
listEl.innerHTML=`<div class="empty" style="padding:20px;color:var(--red)">${WARN_ICON} ${esc(d.error||window.t("cs.fm_search_cant"))}</div>`;
searchMeta.textContent=window.t("cs.fm_search_failed");
return;
}
const items=d.items||[];
searchMeta.textContent=window.t("cs.fm_results",{so:items.length,kieu:searchMode==="content"?window.t("cs.fm_kind_content"):window.t("cs.fm_kind_name")});
if(!items.length){
listEl.innerHTML=`<div class="empty" style="padding:24px;text-align:center;color:var(--text3)">${window.t("cs.fm_no_match",{q:esc(q)})}</div>`;
return;
}
listEl.innerHTML="";
items.forEach(it=> listEl.appendChild(searchRow(it)));
}
function searchRow(it){
const div=document.createElement("div");div.className="fm-row fm-search-row";
const target={name:it.name,ext:it.ext||"",type:"file",size:0};
const editable=TEXT_EDIT_EXTS.includes(target.ext);
const viewable=IMG_EXTS.includes(target.ext)||target.ext===".pdf";
const match=it.match==="content"
?`${window.t("cs.fm_in_content")}${it.line?" · " + window.t("cs.fm_line",{so:it.line}):""}`
:window.t("cs.fm_match_name");
div.innerHTML=`<span class="fm-ico">${_fileIcon(target.ext)}</span>
        <span class="fm-search-main">
          <span class="fm-search-name">${esc(it.name)}</span>
          <span class="fm-search-path">${esc(it.path||"")}</span>
          ${it.snippet?`<span class="fm-search-snip">${esc(it.snippet)}</span>`:""}
        </span>
        <span class="fm-search-kind">${esc(match)}</span>
        <span class="fm-row-act"><button data-act="open">${window.t("cs.fm_open")}</button><button data-act="dl" title="${window.t("cs.fm_dl_title")}">⤓ ${window.t("cs.fm_dl")}</button><button data-act="loc">${window.t("cs.fm_loc")}</button></span>`;
const openHit=()=>{
if(editable||viewable)moTrongTrang(it.path,target);
else window.open(rawUrl(it.path),"_blank");
};
div.querySelector(".fm-search-main").onclick=openHit;
div.querySelector(".fm-ico").onclick=openHit;
div.querySelector('[data-act="open"]').onclick=(e)=>{e.stopPropagation();openHit();};
div.querySelector('[data-act="dl"]').onclick=(e)=>{e.stopPropagation();_dlFile(it.path);};
div.querySelector('[data-act="loc"]').onclick=async(e)=>{
e.stopPropagation();
const parts=String(it.path||"").split("/");
const name=parts.pop()||it.name;
await load(parts.join("/"));
revealFile(name);
};
return div;
}
function row(it){
const div=document.createElement("div");div.className="fm-row" +(it.type==="dir"?" is-dir":"");
const rel=cur?cur + "/" + it.name:it.name;
const editable=it.type==="file"&&TEXT_EDIT_EXTS.includes(it.ext);
const viewable=it.type==="file"&&(IMG_EXTS.includes(it.ext)||it.ext===".pdf");
let acts="";
if(editable)acts +=`<button data-act="edit" title="${window.t("cs.fm_edit_title")}">${window.t("common.edit")}</button>`;
else if(viewable)acts +=`<button data-act="view" title="${window.t("cs.fm_view_title")}">${window.t("cs.fm_view")}</button>`;
else if(it.type==="file")acts +=`<button data-act="open" title="${window.t("cs.fm_open_tab_title")}">${window.t("cs.fm_open")}</button>`;
acts +=`<button data-act="ren" title="${window.t("cs.fm_rename_title")}">${window.t("cs.fm_rename")}</button>`;

acts +=it.type==="dir"
?`<button data-act="zip" title="${window.t("cs.fm_zipfolder_title")}">⤓ Zip</button>`
:`<button data-act="dl" title="${window.t("cs.fm_dl_title")}">⤓ ${window.t("cs.fm_dl")}</button>`;
acts +=`<button data-act="del" class="danger" title="${window.t("common.delete")}">${window.t("common.delete")}</button>`;
div.innerHTML=`<span class="fm-ico">${it.type==="dir"?ic("folder"):_fileIcon(it.ext)}</span>
        <span class="fm-name">${esc(it.name)}</span>
        <span class="fm-size">${it.type==="dir"?"":_humanSize(it.size)}</span>
        <span class="fm-row-act">${acts}</span>`;

const nameGo=it.type==="dir"?()=> load(rel)
:(editable||viewable)?()=> moTrongTrang(rel,it)
:()=> window.open(rawUrl(rel),"_blank");
div.querySelector(".fm-name").onclick=nameGo;div.querySelector(".fm-ico").onclick=nameGo;
div.querySelectorAll("[data-act]").forEach(b=> b.onclick=(e)=>{
e.stopPropagation();const a=b.dataset.act;
if(a==="edit"||a==="view")moTrongTrang(rel,it);
else if(a==="open")window.open(rawUrl(rel),"_blank");
else if(a==="dl")_dlFile(rel);
else if(a==="zip")_dlFolder(rel,it.name);
else if(a==="ren")doRename(rel,it.name);
else if(a==="del")doDelete(rel,it.name);
});
return div;
}






function moTrongTrang(rel,it){
const slot=el.querySelector("#fmEdit");
if(!slot){window.open(rawUrl(rel),"_blank");return;}
const ten=(it&&it.name)||String(rel).split("/").pop();


const duoi=(it&&it.ext)||(ten.includes(".")?"." + ten.split(".").pop().toLowerCase():"");
_fmSauKhiDong=()=>{load(cur);};
_borrowNoteEditor(slot);
openNote(rel,{name:ten,ext:duoi,type:"file"});
}
async function doRename(rel,oldname){
const nn=prompt(window.t("cs.fm_new_name"),oldname);if(!nn||nn===oldname)return;
const fd=new FormData();fd.append("brain",fbrain());fd.append("path",rel);fd.append("newname",nn);
await fetch("/files/rename",{method:"POST",body:fd});load(cur);
}
async function doDelete(rel,name){
if(!confirm(window.t("cs.fm_del_confirm",{ten:name})))return;
const fd=new FormData();fd.append("brain",fbrain());fd.append("path",rel);
await fetch("/files/delete",{method:"POST",body:fd});load(cur);
}
searchInput.oninput=()=>{
searchClear.hidden=!searchInput.value;
if(searchTimer)clearTimeout(searchTimer);
searchTimer=setTimeout(runSearch,260);
};
searchInput.onkeydown=(e)=>{
if(e.key==="Enter"){e.preventDefault();if(searchTimer)clearTimeout(searchTimer);runSearch();}
else if(e.key==="Escape"&&searchInput.value){e.stopPropagation();load(cur);}
};
searchClear.onclick=()=> load(cur);
el.querySelector("#fmSearchName").onclick=()=> setSearchMode("name");
el.querySelector("#fmSearchContent").onclick=()=> setSearchMode("content");
el.querySelector("#fmUp").onclick=()=>{if(upTarget !==null&&upTarget !==undefined)load(upTarget);};
el.querySelector("#fmHome").onclick=()=> load(undefined);
el.querySelector("#fmRefresh").onclick=()=> load(cur);
el.querySelector("#fmZipCur").onclick=async(e)=>{
const b=e.currentTarget,old=b.textContent;
b.textContent=window.t("cs.fm_zipping");b.disabled=true;
try{await _dlFolder(cur,cur.split("/").pop()||"brain");}
finally{b.textContent=old;b.disabled=false;}
};
el.querySelector("#fmNewDir").onclick=async()=>{
const n=prompt(window.t("cs.fm_ask_dir"));if(!n)return;
const fd=new FormData();fd.append("brain",fbrain());fd.append("path",cur);fd.append("name",n);
await fetch("/files/mkdir",{method:"POST",body:fd});load(cur);
};
el.querySelector("#fmNewFile").onclick=async()=>{
const n=prompt(window.t("cs.fm_ask_file"));if(!n)return;
const fd=new FormData();fd.append("brain",fbrain());fd.append("path",(cur?cur + "/":"")+ n);fd.append("content","");
await fetch("/files/write",{method:"POST",body:fd});load(cur);
};
el.querySelector("#fmUpload").onchange=async(e)=>{
for(const f of e.target.files){
const fd=new FormData();fd.append("file",f);fd.append("brain",fbrain());fd.append("path",cur);
await fetch("/files/upload",{method:"POST",body:fd});
}
load(cur);
};

function revealFile(name){
let hit=null;
listEl.querySelectorAll(".fm-row").forEach(r=>{
r.classList.remove("fm-target");
const nm=r.querySelector(".fm-name");
if(nm&&nm.textContent===name)hit=r;
});
if(!hit)return;
hit.classList.add("fm-target");
try{hit.scrollIntoView({block:"center",behavior:"smooth"});}catch(e){}
}


async function openVaultTarget(brainRelDir,fileName){
let home="";
try{const d=await(await fetch(`/files/list?brain=${encodeURIComponent(fbrain())}`)).json();home=d.home||"";}
catch(e){}
const full=brainRelDir?(home?home + "/" + brainRelDir:brainRelDir):(home||undefined);
const d=await load(full);



if(d&&d.focus){revealFile(d.focus);moTrongTrang(cur?cur + "/" + d.focus:d.focus,{name:d.focus});return;}
if(!fileName)return;
revealFile(fileName);

if(!listEl.querySelector(".fm-row.fm-target"))khongThayFile(brainRelDir?brainRelDir + "/" + fileName:fileName);
}
const pend=_fmPending;_fmPending=null;
if(pend)openVaultTarget(pend.dir,pend.file);
else load();
soiMdHong();
}











let _ctTimer=null;
async function veCongCuTuyChon(host){
clearTimeout(_ctTimer);_ctTimer=null;
let d={tools:[]};
try{d=await(await fetch("/tools/optional")).json();}catch(e){return;}
if(!d.ok||!(d.tools||[]).length)return;
host.innerHTML="";
let dangCai=false;

(d.tools||[]).forEach(ct=>{
if(ct.trang_thai==="dang_cai")dangCai=true;
const mau={san_sang:"var(--green)",dang_cai:"var(--warn-ink)",chua_cai:"var(--text3)"}[ct.trang_thai]||"var(--text3)";
const nhan={san_sang:window.t("cs.ct_san_sang"),dang_cai:window.t("cs.ct_dang_cai"),chua_cai:window.t("cs.ct_chua_cai")}[ct.trang_thai]||ct.trang_thai;
const cham=ct.trang_thai==="chua_cai"?"○":"●";
const card=document.createElement("div");
card.className="wf-card" +(ct.trang_thai==="san_sang"?"":" off");
const dl=ct.dung_luong?" · " + esc(ct.dung_luong)
:(ct.trang_thai==="chua_cai"&&ct.dung_luong_uoc?" · " + esc(ct.dung_luong_uoc):"");
card.innerHTML=
'<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">'
+ '<div style="min-width:0">'

+ '<div style="font-weight:600">' + esc(ct.ten)+((ct.mo_ta||"").length > 100?infoBtn():"")+ '</div>'
+ '<div class="j-clamp2" style="color:var(--text3);font-size:13px;margin-top:3px">' + esc(ct.mo_ta)+ '</div>'
+((ct.mo_ta||"").length > 100?infoBody(esc(ct.mo_ta)):"")
+ '<div style="color:var(--text3);font-size:12.5px;margin-top:6px;word-break:break-all">' + esc(ct.ly_do||"")+ dl + '</div>'
+(ct.tien_do&&ct.trang_thai==="dang_cai"
?'<div style="color:var(--warn-ink);font-size:12.5px;margin-top:5px">' + esc(ct.tien_do)+ '</div>':"")
+(ct.loi?'<div style="color:var(--red);font-size:12.5px;margin-top:5px">' + esc(ct.loi)+ '</div>':"")
+ '</div>'
+ '<div style="display:flex;flex-direction:column;align-items:flex-end;gap:7px;flex-shrink:0">'
+ '<span style="color:' + mau + ';font-size:12.5px;white-space:nowrap">' + cham + ' ' + esc(nhan)+ '</span>'
+ '<span class="ct-nut"></span>'
+ '</div></div>';
const oNut=card.querySelector(".ct-nut");
if(ct.trang_thai==="dang_cai"){
oNut.innerHTML='<span style="color:var(--text3);font-size:12px">…</span>';
}else if(ct.go_duoc){
const b=document.createElement("button");
b.className="s-btn ghost";b.textContent=window.t("cs.ct_go");
b.onclick=async()=>{
if(!confirm(window.t("cs.ct_xac_nhan_go")))return;
b.disabled=true;
try{
await fetch("/tools/optional/remove",{
method:"POST",headers:{"Content-Type":"application/json"},
body:JSON.stringify({id:ct.id})
});
}catch(e){}
veCongCuTuyChon(host);
};
oNut.appendChild(b);
}else if(ct.trang_thai==="chua_cai"){
const b=document.createElement("button");
b.className="s-btn";b.textContent=window.t(ct.loi?"cs.ct_cai_lai":"cs.ct_cai");
b.onclick=async()=>{
b.disabled=true;b.textContent=window.t("cs.ct_dang_cai");
try{
await fetch("/tools/optional/install",{
method:"POST",headers:{"Content-Type":"application/json"},
body:JSON.stringify({id:ct.id})
});
}catch(e){}
veCongCuTuyChon(host);
};
oNut.appendChild(b);
}
host.appendChild(card);
});


if(dangCai)_ctTimer=setTimeout(()=> veCongCuTuyChon(host),2000);
}







let _plStatus="all";
function _injectPluginCss(){
if(document.getElementById("pl-css"))return;
const css=`
    .pl-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 6px}
    .pl-search{flex:1 1 300px;max-width:560px;display:flex;align-items:center;gap:8px;height:42px;padding:0 10px 0 12px;border:1px solid var(--hairline);border-radius:10px;background:var(--field-bg);color:var(--text3)}
    .pl-search:focus-within{border-color:var(--accent-line)}
    .pl-search input{flex:1;min-width:0;height:100%;border:0;outline:0;background:transparent;color:var(--text);font-size:16px}
    .pl-search input::-webkit-search-cancel-button{display:none}
    .pl-clear{flex:none;width:30px;height:30px;border:0;border-radius:8px;background:var(--surface-2);color:var(--text2);cursor:pointer;display:flex;align-items:center;justify-content:center}
    .pl-clear[hidden]{display:none}
    .pl-seg{display:flex;gap:3px;padding:3px;border-radius:10px;background:var(--surface-2);flex-wrap:wrap}
    .pl-seg button{height:36px;padding:0 12px;border:0;border-radius:8px;background:transparent;color:var(--text2);font-size:14px;font-weight:500;cursor:pointer;white-space:nowrap}
    .pl-seg button.sel{background:var(--panel-solid);color:var(--text);box-shadow:var(--shadow-1)}
    .pl-seg button .n{margin-left:5px;color:var(--text3);font-variant-numeric:tabular-nums}
    .pl-seg button.err{color:var(--red)}
    .pl-sum{font-size:13px;color:var(--text3);margin:0 0 14px}
    .pl-zipw{display:flex;align-items:center;gap:4px;margin-left:auto}
    .pl-zip{display:inline-flex;align-items:center;gap:6px;height:42px;font-size:16px;white-space:nowrap}
    .pl-group{display:flex;align-items:baseline;gap:8px;margin:18px 0 8px;font-size:14px;font-weight:600;color:var(--text2)}
    .pl-group:first-child{margin-top:4px}
    .pl-group .n{font-weight:500;color:var(--text3);font-variant-numeric:tabular-nums}
    .cview-section .pl-group > .n{order:0;flex-basis:auto}   /* the phone rule for section titles drops a span to its own line */
    .pl-group .pl-goto{margin-left:auto;font-size:13.5px;font-weight:500;min-height:32px;white-space:nowrap}
    .pl-card.noright{padding-right:14px}
    .pl-list{display:flex;flex-direction:column;gap:8px}
    .pl-card{display:flex;align-items:flex-start;gap:8px;padding:12px 6px 12px 14px;border:1px solid var(--hairline);border-radius:12px;background:var(--panel-bg)}
    .pl-card:hover{border-color:var(--accent-line)}
    .pl-card.err{border-color:var(--danger-line)}
    .pl-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}
    .pl-card.off .pl-main{opacity:.6}
    .pl-nm{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:15px;font-weight:600;color:var(--text)}
    .pl-nm .ic{color:var(--text3)}
    .pl-slug{font-size:12.5px;font-weight:400;color:var(--text3)}
    .pl-badge{font-size:11.5px;font-weight:600;padding:1px 8px;border-radius:999px;border:1px solid var(--hairline);color:var(--text2)}
    .pl-ds{font-size:14px;line-height:1.5;color:var(--text2)}
    .pl-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12.5px;color:var(--text3)}
    .pl-chip{padding:2px 8px;border-radius:6px;background:var(--surface-2);color:var(--text2)}
    .pl-st{padding:2px 8px;border-radius:999px;font-weight:500}
    .pl-st.warn{background:var(--warn-wash);color:var(--warn-ink)}
    .pl-st.bad{background:var(--danger-wash);color:var(--red)}
    .pl-err{font-size:13px;color:var(--red);word-break:break-word}
    .pl-act{border:0;background:transparent;padding:2px 4px;font-size:12.5px;color:var(--link-ink);cursor:pointer;text-decoration:none}
    .pl-act:hover{text-decoration:underline}
    .pl-act.del{color:var(--red)}
    .pl-right{flex:none;display:flex;align-items:center;min-height:44px}
    .pl-right .s-btn-ghost{white-space:nowrap}
    .pl-sw{flex:none;display:flex;align-items:center;justify-content:center;width:56px;height:44px;padding:0;border:0;background:transparent;cursor:pointer}
    .pl-sw:focus-visible{outline:2px solid var(--accent-solid);outline-offset:2px;border-radius:8px}
    .pl-tr{position:relative;display:block;width:40px;height:22px;border-radius:999px;background:var(--surface-3);transition:background .15s}
    .pl-kn{position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(28,26,36,.3);transition:left .15s}
    .pl-sw[aria-checked="true"] .pl-tr{background:var(--accent-solid)}
    .pl-sw[aria-checked="true"] .pl-kn{left:20px}
    .pl-sw:disabled{opacity:.5;cursor:wait}
    .pl-empty{padding:18px;text-align:center;color:var(--text3);font-size:14px}
    .pl-empty button{margin-left:6px}
    @media (max-width: 860px){
      .pl-search{flex-basis:100%;max-width:none}
      .pl-seg{width:100%}
      .pl-seg button{flex:1 1 auto;padding:0 8px}
      .pl-zipw{margin-left:0}
      .pl-ds,.pl-nm{font-size:16px}
      .pl-card{padding:12px 2px 12px 12px}
      .pl-card.noright{padding-right:12px}
    }`;
const st=document.createElement("style");st.id="pl-css";st.textContent=css;document.head.appendChild(st);
}

async function renderPlugins(el){
_injectExtraCss();
_injectPluginCss();
const myGen=_renderGen;
el.innerHTML=`<div class="cview-section"><div class="empty pg-loading">${esc(t("common.loading"))}</div></div>`;

const SRC={bundled:[window.t("cs.pl_src_bundled"),"var(--green)"],pack:[window.t("cs.pl_src_pack"),"var(--accent, #7c5cff)"],user:[window.t("cs.pl_src_user"),"var(--link-ink)"],vault:[window.t("cs.pl_src_vault"),"var(--warn-ink)"]};
const MM={readonly:window.t("cs.pl_mm_readonly"),safe:window.t("cs.pl_mm_safe"),full:window.t("cs.pl_mm_full")};


const GROUPS=[["mine","cs.pl_grp_mine"],["pack","cs.pl_grp_pack"],["bundled","cs.pl_grp_bundled"]];
const groupOf=(p)=> p.source==="bundled"?"bundled":p.source==="pack"?"pack":"mine";
const stateOf=(p)=> p.error?"err":p.enabled?"on":"off";
const TOOLS_SHOWN=4;
const ui={q:"",data:null,refocus:""};


const haystack=(p)=> _vtNoAccent([p.name,p.slug,p.description,p.author,
(p.tools||[]).join(" "),(p.hooks||[]).join(" ")].join(" "));
const matches=(p,words)=>{const h=haystack(p);return words.every(w=> h.includes(w));};

function card(p){
const div=document.createElement("div");
const state=stateOf(p);
div.className="pl-card" +(state==="off"?" off":"")+(state==="err"?" err":"");
div.dataset.slug=p.slug;

const dongDai=(p.description||"").length > 100;
const tools=(p.tools||[]).map(x=>[x,"wrench"]).concat((p.hooks||[]).map(h=>[h,"webhook"]));
const chips=tools.slice(0,TOOLS_SHOWN).map(([x,icn])=> `<span class="pl-chip">${ic(icn)} ${esc(x)}</span>`).join("")
+(tools.length > TOOLS_SHOWN?`<span class="pl-chip" title="${esc(tools.slice(TOOLS_SHOWN).map(x=> x[0]).join(", "))}">+${tools.length - TOOLS_SHOWN}</span>`:"");
const stChip=p.error?`<span class="pl-st bad">${WARN_ICON} ${esc(window.t("app.err_low"))}</span>`
:p.gated?`<span class="pl-st warn">${WARN_ICON} ${esc(window.t("cs.pl_st_gated"))}</span>`
:(p.enabled&&!p.loaded)?`<span class="pl-st warn">${esc(window.t("cs.pl_st_idle"))}</span>`:"";

const badge=p.source==="vault"?`<span class="pl-badge" style="color:${SRC.vault[1]}">${esc(SRC.vault[0])}</span>`:"";
const meta=[MM[p.min_mode]?esc(window.t("cs.pl_minmode",{muc:MM[p.min_mode]})):"",
p.version?`v${esc(p.version)}`:""].filter(Boolean).join(" · ");
const acts=(p.page?`<a class="pl-act" href="${esc(safeHref(p.page))}" target="_blank" rel="noopener">${esc(window.t("cs.pl_open_page"))} ↗</a>`:"")
+(p.removed?`<button type="button" class="pl-act undel">${esc(window.t("store.reinstall"))}</button>`:"")
+(p.source !=="pack"&&!p.removed?`<button type="button" class="pl-act del">${esc(window.t("proj.remove_short"))}</button>`:"");



const right=p.source==="pack"||p.removed?""
:`<button type="button" class="pl-sw" role="switch" aria-checked="${p.enabled?"true":"false"}" title="${esc(window.t(p.enabled?"studio.tog_on":"studio.tog_off"))}" aria-label="${esc(window.t("cs.pl_sw_aria",{ten:p.name}))}"><span class="pl-tr"><span class="pl-kn"></span></span></button>`;
if(!right)div.classList.add("noright");
div.innerHTML=`
        <div class="pl-main">
          <div class="pl-nm">${ic("puzzle")} <span>${esc(p.name)}</span> <span class="pl-slug">${esc(p.slug)}</span>${badge}${dongDai?infoBtn():""}</div>
          ${p.description?`<div class="pl-ds j-clamp2">${esc(p.description)}</div>`:""}${dongDai?infoBody(esc(p.description)):""}
          <div class="pl-meta">${stChip}${chips}${meta?`<span>${meta}</span>`:""}${acts}</div>
          ${p.error?`<div class="pl-err">${esc(p.error)}</div>`:""}
        </div>
        ${right?`<div class="pl-right">${right}</div>`:""}`;


const doiGo=async(go)=>{
const fd=new FormData();
fd.append("slug",p.slug);fd.append("removed",go?"1":"0");fd.append("brain",fbrain());
let r={};try{r=await(await fetch("/plugins/remove",{method:"POST",body:fd})).json();}catch(e){r={error:e.message};}
if(r&&r.error)alert(r.error);
load();
};
const nutDel=div.querySelector(".del");
if(nutDel)nutDel.onclick=()=>{
if(confirm(window.t("cs.pl_del_confirm",{ten:p.name})))doiGo(true);
};
const nutUn=div.querySelector(".undel");
if(nutUn)nutUn.onclick=()=> doiGo(false);
const sw=div.querySelector(".pl-sw");
if(sw)sw.onclick=async()=>{
sw.disabled=true;
ui.refocus=p.slug;
const fd=new FormData();
fd.append("slug",p.slug);fd.append("enabled",p.enabled?"0":"1");fd.append("brain",fbrain());
let r={};try{r=await(await fetch("/plugins/toggle",{method:"POST",body:fd})).json();}catch(e){r={error:e.message};}
if(r&&r.error)alert(r.error);
else if(r&&r.note)alert(r.note);
load();
};
return div;
}



function drawList(){
const host=document.getElementById("plCards");
const d=ui.data;
if(!host||!d)return;
const plugins=(d.plugins||[]).slice()
.sort((a,b)=>(a.name||"").localeCompare(b.name||"",LOC()));
const words=_vtNoAccent(ui.q).split(/\s+/).filter(Boolean);
const live=plugins.filter(p=> !p.removed);
const found=words.length?live.filter(p=> matches(p,words)):live;
const cnt={all:found.length,on:0,off:0,err:0};
found.forEach(p=>{cnt[stateOf(p)]++;});
if(_plStatus==="err"&&!cnt.err)_plStatus="all";
const shown=_plStatus==="all"?found:found.filter(p=> stateOf(p)===_plStatus);

const seg=document.getElementById("plSeg");
if(seg){
const opts=[["all","cs.pl_f_all"],["on","cs.pl_f_on"],["off","cs.pl_f_off"]].concat(cnt.err?[["err","cs.pl_f_err"]]:[]);
seg.innerHTML=opts.map(([k,key])=> `<button type="button" data-st="${k}" class="${_plStatus===k?"sel":""}${k==="err"?" err":""}" aria-pressed="${_plStatus===k}">${esc(window.t(key))}<span class="n">${cnt[k]}</span></button>`).join("");
seg.querySelectorAll("[data-st]").forEach(b=>{b.onclick=()=>{_plStatus=b.dataset.st;drawList();};});
}
const sum=document.getElementById("plSum");
if(sum)sum.textContent=window.t("cs.pl_summary",{count:live.length,on:live.filter(p=> p.enabled).length});

host.innerHTML="";
if(!live.length){
host.innerHTML=`<div class="empty">${esc(window.t("cs.pl_empty_a"))} ${esc(d.global_dir||window.t("cs.pl_dir_fallback"))} ${esc(window.t("cs.pl_empty_b"))}</div>`;
}else if(!shown.length){
const box=document.createElement("div");
box.className="pl-empty";
box.innerHTML=esc(words.length?window.t("cs.pl_no_match",{q:ui.q.trim()}):window.t("cs.pl_no_match_f"))
+(words.length?` <button type="button" class="s-btn-ghost">${esc(window.t("cs.pl_clear"))}</button>`:"");
const b=box.querySelector("button");
if(b)b.onclick=()=> setQuery("");
host.appendChild(box);
}else{
GROUPS.forEach(([g,key])=>{
const items=shown.filter(p=> groupOf(p)===g);
if(!items.length)return;
const h=document.createElement("h3");
h.className="pl-group";
h.innerHTML=`${esc(window.t(key))} <span class="n">${items.length}</span>`
+(g==="pack"?`<button type="button" class="pl-act pl-goto" data-goto-packs="1">${esc(window.t("cs.pl_manage_store"))} →</button>`:"");


const nutGoto=h.querySelector("[data-goto-packs]");
if(nutGoto)nutGoto.onclick=()=>{
const s=window.Alpine&&Alpine.store("nav");
if(s&&s.go)s.go("packs");
};
const list=document.createElement("div");
list.className="pl-list";
items.forEach(p=> list.appendChild(card(p)));
host.appendChild(h);host.appendChild(list);
});
}

const daGo=plugins.filter(p=> p.removed&&(!words.length||matches(p,words)));
const det=document.getElementById("plRemoved");
if(det){
det.hidden=!daGo.length;
det.querySelector(".pl-rm-n").textContent=window.t("cs.pl_removed_n",{count:daGo.length});
const hostGo=det.querySelector("#plGo");
hostGo.innerHTML="";
const list=document.createElement("div");
list.className="pl-list";
daGo.forEach(p=> list.appendChild(card(p)));
hostGo.appendChild(list);
}
if(ui.refocus){
const sw=host.querySelector(`.pl-card[data-slug="${CSS.escape(ui.refocus)}"] .pl-sw`);
ui.refocus="";
if(sw)sw.focus({preventScroll:true});
}
}

function setQuery(q){
ui.q=q;
const inp=document.getElementById("plSearch");
if(inp&&inp.value !==q)inp.value=q;
const x=document.getElementById("plClear");
if(x)x.hidden=!q;
drawList();
}


function buildShell(d){
const wrap=document.createElement("div");
wrap.className="cview-section";




wrap.innerHTML=`<div id="ctTuyChon" style="margin-bottom:22px" hidden></div>`
+ `<div id="plGate"></div>`
+ `<div class="pl-bar">`
+ `<label class="pl-search">${ic("search")}<input type="search" id="plSearch" autocomplete="off" spellcheck="false" placeholder="${esc(window.t("cs.pl_search_ph"))}" aria-label="${esc(window.t("cs.pl_search_ph"))}">`
+ `<button type="button" class="pl-clear" id="plClear" aria-label="${esc(window.t("cs.pl_clear"))}" title="${esc(window.t("cs.pl_clear"))}" hidden>${ic("x")}</button></label>`
+ `<div class="pl-seg" id="plSeg" role="group" aria-label="${esc(window.t("cs.pl_filter_aria"))}"></div>`


+ `<div class="pl-zipw"><button type="button" class="s-btn-ghost pl-zip" id="plZip">${ic("file-up")} ${esc(window.t("plzip.btn"))}</button>${infoBtn()}</div>`
+ `</div>`
+ infoBody(esc(window.t("plzip.btn_info")))

+ `<div class="pl-sum"><span id="plSum"></span>${infoBtn()}</div>${infoBody(`${esc(window.t("cs.pl_dir_a"))} <code>${esc(d.global_dir||"")}</code> ${esc(window.t("cs.pl_dir_b"))} <code>plugin.yaml</code> + <code>plugin.py</code>${esc(window.t("cs.pl_dir_c"))}<br>${esc(window.t("cs.pl_intro_a"))} <b>tool</b> ${esc(window.t("cs.pl_intro_b"))} <b>hook</b> ${esc(window.t("cs.pl_intro_c"))}`)}`
+ `<div id="plCards"></div>`
+ `<details id="plRemoved" style="margin-top:22px" hidden><summary style="cursor:pointer;color:var(--text3)">◆ ${esc(window.t("cs.pl_removed_head"))} <span class="pl-rm-n" style="opacity:.7"></span></summary><div id="plGo" style="margin-top:10px"></div></details>`;
const oCt=wrap.querySelector("#ctTuyChon");
oCt.innerHTML=`<h3 style="margin:0 0 4px;font-size:15px">${esc(window.t("cs.ct_head"))}</h3>`
+ `<p style="color:var(--text3);font-size:13px;max-width:720px;margin:0 0 10px">${esc(window.t("cs.ct_intro"))}</p>`
+ `<div id="ctCards"></div>`;
const ctCards=oCt.querySelector("#ctCards");
veCongCuTuyChon(ctCards).then(()=>{oCt.hidden=!ctCards.children.length;});
const inp=wrap.querySelector("#plSearch");
inp.addEventListener("input",()=> setQuery(inp.value));
inp.addEventListener("keydown",(e)=>{if(e.key==="Escape"&&inp.value){e.preventDefault();setQuery("");}});
wrap.querySelector("#plClear").onclick=()=>{setQuery("");inp.focus();};
const zip=wrap.querySelector("#plZip");


zip.onclick=()=>{
if(!window.JavisPacks||!window.JavisPacks.caiPluginZip)return;
window.JavisPacks.caiPluginZip({
brain:fbrain(),maxMb:(ui.data&&ui.data.zip_max_mb)||25,

xong:(r)=>{
_plStatus="all";
setQuery("");
if(r&&r.kind==="plugin"&&r.slug)ui.refocus=r.slug;
load();
},
});
};
el.innerHTML="";
const tab=hangTabKho("plugins");
if(tab)el.appendChild(tab);
el.appendChild(wrap);
}

async function load(){
if(myGen !==_renderGen)return;
let d={plugins:[]};
try{d=await(await fetch(`/plugins?brain=${encodeURIComponent(fbrain())}`)).json();}catch(e){}
if(myGen !==_renderGen)return;
const first=!ui.data;
ui.data=d;
if(first||!document.getElementById("plCards"))buildShell(d);
const gate=document.getElementById("plGate");
if(gate)gate.innerHTML=(!d.user_gate)?`<div style="margin-bottom:14px;padding:11px 13px;border:1px solid rgba(224,160,74,.5);border-radius:10px;background:rgba(224,160,74,.08);color:var(--warn-ink);font-size:13px;line-height:1.55"><b>${WARN_ICON} ${esc(window.t("cs.pl_gate_head"))}</b>${infoBtn()}${infoBody(`${esc(window.t("cs.pl_gate_a"))} <code>JAVIS_ENABLE_USER_PLUGINS=false</code> ${esc(window.t("cs.pl_gate_b"))}`)}</div>`:"";
drawList();
}
load();
}






const WH_TAB_KEY="javis.webhooks.tab";
async function renderWebhooks(el){
_injectExtraCss();
const myGen=_renderGen;
if(!window.JavisWebhooks){
el.innerHTML=placeholder("webhooks",window.t("cs.mod_not_ready",{ten:"webhooks.js"}));
return;
}

let whTab="hooks";
try{if(localStorage.getItem(WH_TAB_KEY)==="tokens")whTab="tokens";}catch(e){}
el.innerHTML=`
      <div class="wh-tabs-page">
        <div class="ach-tabs tabs-top" role="tablist" aria-label="${esc(t("page.webhooks.label"))}">
          <button type="button" role="tab" data-wh-tab="hooks" aria-controls="whPanelHooks" aria-selected="${whTab==="hooks"}" tabindex="${whTab==="hooks"?0:-1}">${ic("webhook")}<span>Webhook</span></button>
          <button type="button" role="tab" data-wh-tab="tokens" aria-controls="whPanelTokens" aria-selected="${whTab==="tokens"}" tabindex="${whTab==="tokens"?0:-1}">${ic("key-round")}<span>${esc(t("cs.ac_tk_head"))}</span></button>
        </div>
        <div id="whPanelHooks" role="tabpanel" ${whTab==="hooks"?"":"hidden"}><div class="cview-section"><div id="whSection"></div></div></div>
        <div id="whPanelTokens" role="tabpanel" ${whTab==="tokens"?"":"hidden"}></div>
      </div>`;
let tokensDrawn=false;
const showWhTab=(key)=>{
try{localStorage.setItem(WH_TAB_KEY,key);}catch(e){}
el.querySelectorAll("[data-wh-tab]").forEach(b=>{
const on=b.dataset.whTab===key;
b.setAttribute("aria-selected",String(on));
b.tabIndex=on?0:-1;
});
el.querySelector("#whPanelHooks").hidden=key !=="hooks";
el.querySelector("#whPanelTokens").hidden=key !=="tokens";
if(key==="tokens"&&!tokensDrawn){tokensDrawn=true;renderTokenPanel(el.querySelector("#whPanelTokens"));}
};
el.querySelectorAll("[data-wh-tab]").forEach(b=>{b.onclick=()=> showWhTab(b.dataset.whTab);});
showWhTab(whTab);
let brains=[];
try{
const d=await(await fetch("/brains")).json();
brains=(d.brains||[]).map(b=>({name:b.label||b.name,path:b.path,is_default:b.is_default}));
}catch(e){}
if(myGen !==_renderGen)return;

_pageLeave=()=>{try{window.JavisWebhooks.unmount();}catch(e){}};
window.JavisWebhooks.mount(el.querySelector("#whSection"),{brains:()=> brains,current:()=> fbrain()});
}




async function renderLearn(el){
_injectExtraCss();
el.innerHTML=`<div class="cview-section"><div class="empty pg-loading">${esc(t("common.loading"))}</div></div>`;
let cfg={};
try{cfg=await(await fetch("/learn/config")).json();}catch(e){}
const caps=cfg.capabilities||{};
const MODES=[
["dry-run",window.t("cs.ln_mode_dry"),window.t("cs.ln_mode_dry_desc")],
["suggest",window.t("cs.ln_mode_suggest"),window.t("cs.ln_mode_suggest_desc")],
["auto",window.t("cs.ln_mode_auto"),window.t("cs.ln_mode_auto_desc")],
];
const modeChips=MODES.map(([v,l])=> `<button class="si-chip ${cfg.mode===v?"sel":""}" data-mode="${v}">${l}</button>`).join("");
const modeDesc=(MODES.find(m=> m[0]===cfg.mode)||MODES[0])[2];
const capRow=[["memory",window.t("cs.ln_cap_memory")],["wiki",window.t("cs.ln_cap_wiki")],["skill",window.t("cs.ln_cap_skill")],
["agent",window.t("cs.ln_cap_agent")],["workflow",window.t("cs.ln_cap_workflow")],["task",window.t("cs.ln_cap_task")]]
.map(([k,l])=> `<button class="si-chip ${caps[k]?"sel":""}" data-cap="${k}">${caps[k]?"● ":"○ "}${l}</button>`).join("");
const gitWarn=cfg.git_available?"":`<div class="dim" style="color:var(--text3);font-size:13px;margin-top:6px">ℹ ${esc(window.t("cs.ln_gitwarn_a"))} <code>git</code>${infoBtn()}</div>${infoBody(esc(window.t("cs.ln_gitwarn_b")))}`;

el.innerHTML=`<div class="cview-section">
      <div class="si-grid">
        <div class="si-field"><label for="lnEnableNote">${esc(window.t("cs.ln_enable_label"))}${infoBtn()}</label>${infoBody(`${esc(window.t("cs.ln_intro_a"))} <b>${esc(window.t("cs.ln_intro_b"))}</b>${esc(window.t("cs.ln_intro_c"))} <b>${esc(window.t("cs.ln_intro_d"))}</b>, <b>${esc(window.t("cs.ln_intro_f"))}</b>, <b>${esc(window.t("cs.ln_intro_g"))}</b>, <b>${esc(window.t("cs.ln_intro_h"))}</b> ${esc(window.t("cs.ln_intro_i"))} <b>${esc(window.t("cs.ln_intro_j"))}</b> ${esc(window.t("cs.ln_intro_k"))} <b>${esc(window.t("cs.ln_intro_l"))}</b> ${esc(window.t("cs.ln_intro_m"))} <b>${esc(window.t("cs.ln_intro_n"))}</b>${esc(window.t("cs.ln_intro_o"))} <b>${esc(window.t("cs.ln_intro_p"))}</b>.`)}
          <button class="si-chip ${cfg.enabled?"sel":""}" id="lnEnabled">${cfg.enabled?"● " + esc(window.t("cs.ln_on")):"○ " + esc(window.t("cs.ln_off"))}</button>
          <div class="dim" id="lnEnableNote" style="font-size:13px;margin-top:6px;color:var(--text3)">${esc(window.t("cs.ln_enable_note"))}</div></div>
        <div class="si-field"><label>${esc(window.t("cs.ln_mode_label"))}</label><div class="si-row" id="lnModes">${modeChips}</div>
          <div class="dim" id="lnModeDesc" style="font-size:14px;margin-top:6px;color:var(--text3)">${esc(modeDesc)}</div>${gitWarn}</div>
        <div class="si-field"><label for="lnCaps">${esc(window.t("cs.ln_caps_label"))}${infoBtn()}</label><div class="si-row" id="lnCaps">${capRow}</div>
          ${infoBody(esc(window.t("cs.ln_caps_note")))}</div>
        <div class="si-field"><label>${esc(window.t("cs.ln_curator_label"))}</label>
          <button class="si-chip ${(cfg.curator||{}).enabled?"sel":""}" id="lnCurator">${(cfg.curator||{}).enabled?"● " + esc(window.t("settings.tag_on")):"○ " + esc(window.t("settings.tag_off"))}</button>
          <div class="dim" style="font-size:13px;margin-top:6px;color:var(--text3)">${esc(window.t("cs.ln_curator_note"))}</div></div>
        <div class="si-actions">
          <button class="s-btn" id="lnSave">${SAVE_ICON} ${esc(window.t("cs.ln_save_cfg"))}</button>
          <button class="s-btn-ghost" id="lnRun">▶ ${esc(window.t("cs.ln_run_now"))}</button>
          <button class="s-btn-ghost" id="lnCuratorRun">${ic("brush-cleaning")} ${esc(window.t("cs.ln_curator_now"))}</button>
          <button class="s-btn-ghost" id="lnStop">■ ${esc(window.t("cs.ln_stop"))}</button>
          <button class="s-btn-ghost" id="lnUndo" style="color:var(--warn-ink)">↶ ${esc(window.t("cs.ln_undo"))}</button>
        </div>
      </div>
      <div class="si-status" id="lnMetrics"></div>

      <div class="si-log" id="lnBackupBox">
        <h3 style="font-size:15px;color:var(--text)">⇅ ${esc(window.t("cs.bk_head"))}${infoBtn()}</h3>
        ${infoBody(`<p style="margin:0 0 8px">${esc(window.t("cs.bk_p_a"))} <b>${esc(window.t("cs.bk_p_b"))}</b> ${esc(window.t("cs.bk_p_c"))} <b>${esc(window.t("cs.bk_p_d"))}</b>${esc(window.t("cs.bk_p_e"))} <code>.conflict-*</code> ${esc(window.t("cs.bk_p_f"))} <a href="https://github.com/blogminhquy/javis-os/blob/main/docs/18-sao-luu-github.md" target="_blank" style="color:var(--link-ink)">docs/18-sao-luu-github.md</a>.</p>
        <ol style="line-height:1.7;margin:0;padding-left:20px">
          <li>${esc(window.t("cs.bk_li1_a"))} <b>Private</b> ${esc(window.t("cs.bk_li1_b"))} <code>javis-brain-backup</code>.</li>
          <li>${esc(window.t("cs.bk_li2_a"))} <b>Fine-grained tokens</b> ${esc(window.t("cs.bk_li2_b"))} <b>Contents: Read and write</b> ${esc(window.t("cs.bk_li2_c"))} <code>github_pat_...</code>).</li>
          <li>${esc(window.t("cs.bk_li3_a"))} <b>${esc(window.t("cs.bk_test_short"))}</b>${esc(window.t("cs.bk_li3_b"))} <b>${esc(window.t("cs.bk_sync_now"))}</b>${esc(window.t("cs.bk_li3_c"))}</li>
        </ol>`)}
        <div style="max-width:680px;margin:0 0 12px;color:var(--text3);font-size:13.5px;line-height:1.6">
          <b style="color:var(--text)">${esc(window.t("cs.bk_media_head"))}</b>${infoBtn()}</div>
        ${infoBody(`${esc(window.t("cs.bk_media_a"))} (<code>.md .txt .html .csv .json .canvas .py</code>…). <b>${esc(window.t("cs.bk_media_b"))}</b>; ${esc(window.t("cs.bk_media_c"))}<p>${esc(window.t("cs.bk_media_d"))} <b>${esc(window.t("cs.bk_media_e"))}</b>${esc(window.t("cs.bk_media_f"))}</p><p>${esc(window.t("cs.bk_media_g"))} <b>${esc(window.t("cs.bk_media_h"))}</b> ${esc(window.t("cs.bk_media_i"))}</p>`)}
        <div class="si-grid">
          <div class="si-field"><label for="bkRepo">${esc(window.t("cs.bk_repo_label"))}</label><input id="bkRepo" placeholder="${esc(window.t("cs.bk_repo_ph"))}">
            <div class="dim" id="bkWarn" style="font-size:16px;margin-top:6px;color:var(--warn-ink)">${WARN_ICON} ${esc(window.t("cs.bk_warn"))}</div></div>
          <div class="si-field"><label>${esc(window.t("cs.bk_token_label"))}</label><input id="bkToken" type="password" placeholder="${esc(window.t("cs.bk_token_ph"))}"></div>
          <div class="si-row" style="gap:14px;flex-wrap:wrap">
            <div class="si-field"><label>${esc(window.t("cs.bk_branch"))}</label><input id="bkBranch" value="main" style="max-width:120px"></div>
            <div class="si-field"><label>${esc(window.t("cs.bk_interval"))}</label><input type="number" id="bkInterval" min="1" value="6" style="max-width:120px"></div>
            <div class="si-field"><label>${esc(window.t("cs.bk_auto"))}</label><button class="si-chip" id="bkAuto">○ ${esc(window.t("settings.tag_off"))}</button></div>
            <div class="si-field"><label for="bkAnhRow">${esc(window.t("cs.bk_images"))}${infoBtn()}</label><button class="si-chip" id="bkAnh">○ ${esc(window.t("settings.tag_off"))}</button></div>
          </div>
          ${infoBody(`${esc(window.t("cs.bk_img_a"))} <b>${esc(window.t("cs.bk_img_b"))}</b> ${esc(window.t("cs.bk_img_c"))} <b>${esc(window.t("cs.bk_img_d"))}</b>${esc(window.t("cs.bk_img_e"))} <b>${esc(window.t("cs.bk_img_f"))}</b> ${esc(window.t("cs.bk_img_g"))}`)}
          <div class="si-actions">
            <button class="s-btn-ghost" id="bkTest">${ic("plug")} ${esc(window.t("cs.bk_test_conn"))}</button>
            <button class="s-btn" id="bkNow">⇅ ${esc(window.t("cs.bk_sync_now"))}</button>
            <button class="s-btn-ghost" id="bkSave">${SAVE_ICON} ${esc(window.t("cs.ln_save_cfg"))}</button>
          </div>
          <div class="dim" id="bkStatus" style="font-size:13px;color:var(--text3)"></div>
        </div>
      </div>

      <div class="si-log"><h3 style="font-size:15px;color:var(--text)">${esc(window.t("improve.auto_title"))}${infoBtn()}</h3>${infoBody(esc(window.t("cs.ln_chat_note")))}<div id="lnChat"><div class="pg-loading">${esc(window.t("common.loading"))}</div></div></div>
      <div class="si-log"><h3 style="font-size:15px;color:var(--text)">${esc(window.t("cs.ln_review_head"))}</h3><div id="lnReview"><div class="pg-loading">${esc(window.t("common.loading"))}</div></div></div>
      <div class="si-log"><h3 style="font-size:15px;color:var(--text)">${esc(window.t("cs.ln_log_head"))}</h3><div id="lnLog"><div class="pg-loading">${esc(window.t("common.loading"))}</div></div></div>
    </div>`;

let cur={enabled:!!cfg.enabled,mode:cfg.mode||"dry-run",
caps:{memory:!!caps.memory,wiki:!!caps.wiki,skill:!!caps.skill,
agent:!!caps.agent,workflow:!!caps.workflow,task:!!caps.task},
curator:!!(cfg.curator||{}).enabled};
const modeDescEl=el.querySelector("#lnModeDesc");
el.querySelectorAll("#lnModes .si-chip").forEach(c=> c.onclick=()=>{
cur.mode=c.dataset.mode;
el.querySelectorAll("#lnModes .si-chip").forEach(x=> x.classList.toggle("sel",x===c));
modeDescEl.textContent=(MODES.find(m=> m[0]===cur.mode)||MODES[0])[2];
});
el.querySelectorAll("#lnCaps .si-chip").forEach(c=> c.onclick=()=>{
const k=c.dataset.cap;cur.caps[k]=!cur.caps[k];
c.classList.toggle("sel",cur.caps[k]);
c.textContent=(cur.caps[k]?"● ":"○ ")+ c.textContent.slice(2);
});
const curBtn=el.querySelector("#lnCurator");
curBtn.onclick=()=>{cur.curator=!cur.curator;curBtn.classList.toggle("sel",cur.curator);curBtn.textContent=cur.curator?"● " + window.t("settings.tag_on"):"○ " + window.t("settings.tag_off");};
const enBtn=el.querySelector("#lnEnabled");
enBtn.onclick=async()=>{
if(!cur.enabled){
enBtn.textContent=window.t("cs.ln_gitinit");
let r={};try{r=await(await fetch("/learn/enable",{method:"POST",body:(()=>{const f=new FormData();f.append("brain",fbrain());return f;})()})).json();}catch(e){}
cur.enabled=true;el.querySelector("#lnEnableNote").textContent=r.note||window.t("cs.ln_enabled_ok");
}else{
cur.enabled=false;
const f=new FormData();f.append("enabled","0");f.append("brain",fbrain());
await fetch("/learn/config",{method:"POST",body:f});
}
enBtn.classList.toggle("sel",cur.enabled);enBtn.textContent=cur.enabled?"● " + window.t("cs.ln_on"):"○ " + window.t("cs.ln_off");
};

async function save(){
const f=new FormData();
f.append("enabled",cur.enabled?"1":"0");f.append("mode",cur.mode);
f.append("cap_memory",cur.caps.memory?"1":"0");
f.append("cap_wiki",cur.caps.wiki?"1":"0");
f.append("cap_skill",cur.caps.skill?"1":"0");
f.append("cap_agent",cur.caps.agent?"1":"0");
f.append("cap_workflow",cur.caps.workflow?"1":"0");
f.append("cap_task",cur.caps.task?"1":"0");
f.append("curator_enabled",cur.curator?"1":"0");
f.append("brain",fbrain());
return(await fetch("/learn/config",{method:"POST",body:f})).json();
}
el.querySelector("#lnSave").onclick=async()=>{const b=el.querySelector("#lnSave");b.textContent=window.t("settings.saving");await save();b.innerHTML=CHECK_ICON + " " + window.t("proj.instr_saved");setTimeout(()=> b.innerHTML=SAVE_ICON + " " + window.t("cs.ln_save_cfg"),1500);};
const brainForm=()=>{const f=new FormData();f.append("brain",fbrain());return f;};
el.querySelector("#lnRun").onclick=async()=>{
const b=el.querySelector("#lnRun");b.disabled=true;b.textContent=window.t("cs.ln_learning");
await save();await fetch("/learn/run-now",{method:"POST",body:brainForm()});
setTimeout(()=>{b.disabled=false;b.textContent="▶ " + window.t("cs.ln_run_now");loadAll();},2500);
};
el.querySelector("#lnCuratorRun").onclick=async()=>{
const b=el.querySelector("#lnCuratorRun");b.disabled=true;b.textContent=window.t("cs.ln_cleaning");
await fetch("/learn/curator-now",{method:"POST",body:brainForm()});
setTimeout(()=>{b.disabled=false;b.innerHTML=ic("brush-cleaning")+ " " + window.t("cs.ln_curator_now");loadAll();},2500);
};
el.querySelector("#lnStop").onclick=async()=>{await fetch("/learn/stop",{method:"POST"});};
el.querySelector("#lnUndo").onclick=async()=>{
if(!confirm(window.t("cs.ln_undo_confirm")))return;
const b=el.querySelector("#lnUndo");b.disabled=true;b.textContent=window.t("cs.ln_undoing");
let r={};try{r=await(await fetch("/learn/undo",{method:"POST",body:brainForm()})).json();}catch(e){r={error:e.message};}
b.disabled=false;b.textContent="↶ " + window.t("cs.ln_undo");
alert(r.ok?(window.t("cs.ln_undo_ok")+(r.subject||r.reverted)):(window.t("cs.ln_undo_err")+(r.error||"?")));
loadAll();
};


async function loadChat(){
const box=el.querySelector("#lnChat");
let d={};try{d=await(await fetch(`/auto-learning?brain=${encodeURIComponent(fbrain())}`)).json();}catch(e){}
if(!d.ok){box.innerHTML="";return;}
const st=d.stats||{},open=Object.values(st.mistakes||{}).reduce((a,b)=> a + b,0);
const head=`<div class="dim" style="color:var(--text3)">${esc(window.t("improve.auto_stats").replace("{p}",st.pending||0).replace("{m}",open))}</div>`;
const rows=(d.history||[]).slice(0,10);
if(!rows.length){box.innerHTML=head + `<div class="dim" style="color:var(--text3)">${esc(window.t("improve.auto_empty"))}</div>`;return;}
const KIND={skill:window.t("improve.auto_kind_skill"),agent:window.t("improve.auto_kind_agent"),
workflow:window.t("improve.auto_kind_workflow")};
const STATE={undone:window.t("improve.auto_undone"),applied:window.t("improve.auto_applied"),
proposed:window.t("improve.auto_proposed"),running:window.t("improve.auto_running"),
failed:window.t("improve.auto_failed"),skipped:window.t("improve.auto_skipped"),
kept:window.t("improve.auto_kept")};
box.innerHTML=head + rows.map(r=>{
const what=(KIND[r.kind]||r.kind)+ " " + r.slug +(r.kind==="workflow"?" #" +(r.step + 1):"");
const state=r.undone_at?"undone":r.applied?"applied":r.proposed?"proposed":r.state==="running"?"running"
:r.state==="failed"?"failed":r.state==="skipped"?"skipped":"kept";
const act=r.proposed?`<button class="s-btn-ghost" data-al-apply="${esc(r.id)}">${esc(window.t("improve.auto_apply"))}</button>`
:(r.applied&&!r.undone_at)?`<button class="s-btn-ghost" data-al-undo="${esc(r.id)}">${esc(window.t("improve.auto_undo"))}</button>`:"";
return `<div class="le">${esc(new Date(r.started_at*1000).toLocaleString())} · <b>${esc(what)}</b> · ${esc(STATE[state])} ${act}</div>`;
}).join("");
const post=async(id,verb)=>{
await fetch(`/auto-learning/${encodeURIComponent(id)}/${verb}?brain=${encodeURIComponent(fbrain())}`,{method:"POST",
headers:{"Content-Type":"application/json"},body:JSON.stringify({event_key:`ln-${verb}-${id}`})});
loadChat();
};
box.querySelectorAll("[data-al-apply]").forEach(b=> b.onclick=()=> post(b.dataset.alApply,"apply"));
box.querySelectorAll("[data-al-undo]").forEach(b=> b.onclick=()=> post(b.dataset.alUndo,"undo"));
}
async function loadMetrics(){
let m={};try{m=await(await fetch(`/learn/metrics?brain=${encodeURIComponent(fbrain())}`)).json();}catch(e){}
el.querySelector("#lnMetrics").innerHTML=
`<b>${esc(window.t("cs.ln_m_head"))}</b> · ${esc(window.t("cs.ln_m_facts"))}: <b>${m.facts??"?"}</b> · Wiki: <b>${m.wiki??"?"}</b> · MEMORY.md: ${(m.memory_bytes||0)}B` +
` · ${esc(window.t("cs.ln_m_fork"))}: ${m.fork_today??0} · ${esc(window.t("cs.ln_m_token"))}: ${m.token_today??0} · ${esc(window.t("cs.ln_m_commit"))}: ${m.learn_commits??0}`;
}


async function loadReview(){
let d={commits:[]};try{d=await(await fetch(`/learn/review?brain=${encodeURIComponent(fbrain())}&limit=60`)).json();}catch(e){}
const box=el.querySelector("#lnReview");
if(!d.git_repo){box.innerHTML=`<div class="dim" style="color:var(--warn-ink)">${esc(window.t("cs.ln_no_git"))}</div>`;return;}
pager(box,d.commits||[],6,(rows)=> rows.map(c=>{
const when=c.ts?new Date(c.ts*1000).toLocaleString():"";
const files=(c.files||[]).slice(0,6).map(f=> `<code style="font-size:11px">${esc(f)}</code>`).join(" ");
return `<div class="le"><b>${esc(c.subject)}</b> <span class="dim" style="color:var(--text3)">${esc(c.hash)} · ${esc(when)}</span><br>${files}</div>`;
}).join(""),`<div class="dim" style="color:var(--text3)">${esc(window.t("cs.ln_no_commit"))}</div>`);
}
async function loadLog(){
let d={entries:[]};try{d=await(await fetch(`/learn/log?brain=${encodeURIComponent(fbrain())}&limit=200`)).json();}catch(e){}
pager(el.querySelector("#lnLog"),d.entries||[],10,
(rows)=> rows.map(e=> `<div class="le">${esc(e)}</div>`).join(""),
`<div class="dim" style="color:var(--text3)">${esc(window.t("cs.ln_no_learn_log"))}</div>`);
}

let bkAutoOn=false,bkAnhOn=false;
const bkAutoBtn=el.querySelector("#bkAuto");
bkAutoBtn.onclick=()=>{bkAutoOn=!bkAutoOn;bkAutoBtn.classList.toggle("sel",bkAutoOn);bkAutoBtn.textContent=bkAutoOn?"● " + window.t("settings.tag_on"):"○ " + window.t("settings.tag_off");};
const bkAnhBtn=el.querySelector("#bkAnh");
bkAnhBtn.onclick=()=>{bkAnhOn=!bkAnhOn;bkAnhBtn.classList.toggle("sel",bkAnhOn);bkAnhBtn.textContent=bkAnhOn?"● " + window.t("settings.tag_on"):"○ " + window.t("settings.tag_off");};
async function bkSaveCfg(){
const f=new FormData();
f.append("repo_url",el.querySelector("#bkRepo").value.trim());
const tk=el.querySelector("#bkToken").value.trim();
if(tk&&!tk.startsWith("••••"))f.append("token",tk);
f.append("branch",el.querySelector("#bkBranch").value.trim()||"main");
f.append("interval_hours",el.querySelector("#bkInterval").value||"6");
f.append("enabled",bkAutoOn?"1":"0");
f.append("sync_images",bkAnhOn?"1":"0");
return(await fetch("/backup/config",{method:"POST",body:f})).json();
}
el.querySelector("#bkSave").onclick=async()=>{const b=el.querySelector("#bkSave");b.textContent=window.t("settings.saving");await bkSaveCfg();b.innerHTML=CHECK_ICON + " " + window.t("proj.instr_saved");setTimeout(()=> b.innerHTML=SAVE_ICON + " " + window.t("cs.ln_save_cfg"),1500);loadBackup();};
el.querySelector("#bkTest").onclick=async()=>{
const b=el.querySelector("#bkTest");b.disabled=true;b.textContent=window.t("cs.bk_checking");await bkSaveCfg();
let r={};try{r=await(await fetch("/backup/test",{method:"POST"})).json();}catch(e){r={error:e.message};}
b.disabled=false;b.innerHTML=ic("plug")+ " " + window.t("cs.bk_test_conn");
el.querySelector("#bkStatus").innerHTML=r.ok?`<span style="color:var(--green)">${CHECK_ICON} ${esc(window.t("cs.bk_test_ok"))}</span>`:`<span style="color:var(--red)">${ic("circle-x")} ${esc(r.error||window.t("cs.bk_conn_err"))}</span>`;
};
el.querySelector("#bkNow").onclick=async()=>{
const b=el.querySelector("#bkNow");b.disabled=true;b.textContent=window.t("cs.bk_syncing");await bkSaveCfg();
let r={};try{r=await(await fetch("/backup/now",{method:"POST",body:brainForm()})).json();}catch(e){r={error:e.message};}
b.disabled=false;b.textContent="⇅ " + window.t("cs.bk_sync_now");
if(r.ok){
const bits=[];
if(r.applied)bits.push(window.t("cs.bk_applied",{so:r.applied}));
if(r.deleted)bits.push(window.t("cs.bk_deleted",{so:r.deleted}));
if(r.pushed)bits.push(window.t("cs.bk_pushed"));
if(r.restored)bits.push(window.t("cs.bk_restored"));
const cf=(r.conflicts||[]).length
?` · <span style="color:var(--warn-ink)">${WARN_ICON} ${esc(window.t("cs.bk_conflicts",{so:r.conflicts.length}))} (${esc(window.t("cs.bk_see"))} ${esc(r.conflicts.slice(0,3).map(c=> c.path).join(", "))}${r.conflicts.length > 3?"...":""})</span>`:"";


const mq=r.media_bo_qua
?`<div style="color:var(--text3);font-size:12.5px;margin-top:3px">${esc(window.t("cs.bk_skipped",{so:r.media_bo_qua}))}${r.media_bytes?" (" + _humanSize(r.media_bytes)+ ")":""} ${esc(bkAnhOn?window.t("cs.bk_skip_why_img"):window.t("cs.bk_skip_why_txt"))}${esc(window.t("cs.bk_skip_tail"))}</div>`:"";
el.querySelector("#bkStatus").innerHTML=`<span style="color:var(--green)">${CHECK_ICON} ${esc(window.t("cs.bk_sync_done"))}${bits.length?" - " + esc(bits.join(", ")):" - " + esc(window.t("cs.bk_synced_same"))}.</span>${cf}${mq}`;
}else{
el.querySelector("#bkStatus").innerHTML=`<span style="color:var(--red)">${ic("circle-x")} ${esc(r.error||window.t("app.err_low"))}</span>`;
}
};
async function loadBackup(){
let s={};try{s=await(await fetch(`/backup/status?brain=${encodeURIComponent(fbrain())}`)).json();}catch(e){return;}
el.querySelector("#bkRepo").value=s.repo_url||"";
el.querySelector("#bkBranch").value=s.branch||"main";
el.querySelector("#bkInterval").value=s.interval_hours||6;
if(s.token_set&&!el.querySelector("#bkToken").value)el.querySelector("#bkToken").placeholder=window.t("cs.bk_token_saved_ph");
bkAutoOn=!!s.enabled;bkAutoBtn.classList.toggle("sel",bkAutoOn);bkAutoBtn.textContent=bkAutoOn?"● " + window.t("settings.tag_on"):"○ " + window.t("settings.tag_off");
bkAnhOn=!!s.sync_images;bkAnhBtn.classList.toggle("sel",bkAnhOn);bkAnhBtn.textContent=bkAnhOn?"● " + window.t("settings.tag_on"):"○ " + window.t("settings.tag_off");
const when=s.last_backup?new Date(s.last_backup*1000).toLocaleString():window.t("cs.bk_never");
const gitNote=s.has_git?"":" · " + WARN_ICON + " " + window.t("cs.bk_no_git");
const brainsNote=s.brains_count !=null?` · ${window.t("cs.bk_brains_count",{so:s.brains_count})}`:"";
el.querySelector("#bkStatus").innerHTML=`${esc(window.t("cs.bk_last"))} ${esc(when)}${s.last_status?" · " + esc(s.last_status):""}${brainsNote}${gitNote}`;
}

function loadAll(){loadMetrics();loadChat();loadReview();loadLog();loadBackup();}
loadAll();
}

async function freshSettings(){


try{
const ctrl=new AbortController();
const t=setTimeout(()=> ctrl.abort(),6000);
const r=await fetch("/settings",{signal:ctrl.signal});
clearTimeout(t);
_settings=await r.json();
}catch(e){}
return _settings||{};
}


async function renderOverview(el){
el.innerHTML=`<div class="pg-loading pg-page">${esc(t("common.loading"))}</div>`;
const s=await freshSettings();
const m=s.model||{};



const _mainP=(m.providers||[]).find(p=> p.id===(m.main||{}).provider)||{};
const eng=(_mainP.label||(m.main||{}).provider||"-")
+(_mainP.kind==="api"?" " + window.t("cs.ov_eng_api"):_mainP.kind?" " + window.t("cs.ov_eng_cli"):"");
const curModel=(m.main||{}).model||window.t("cs.ov_model_default");
const tg=s.telegram||{};
const dash=s.dashboard||{};
const gOn=dash.graph_enabled !==false;
el.innerHTML=`
      <div class="cview-section">
        <h3>${esc(window.t("cs.ov_version"))}</h3>
        <div class="gcard" style="max-width:640px">
          <div class="gcard-top"><span class="gcard-name">Javis OS</span><span class="gcard-tag" id="ovVerTag">…</span></div>
          <div class="gcard-meta" id="ovVerMeta">${esc(window.t("cs.ov_checking"))}</div>
          <div id="ovVerChangelog" style="display:none;margin:8px 0;padding:8px 10px;border-left:3px solid var(--accent,var(--accent));background:rgba(120,140,160,.08);border-radius:6px;font-size:13px;line-height:1.6"></div>
          <div class="js-actions">
            <button class="gcard-btn ghost" id="ovVerCheck">${esc(window.t("cs.ov_recheck"))}</button>
            <button class="gcard-btn" id="ovVerUpdate" style="display:none">${ic("upload-cloud")} ${esc(window.t("cs.ov_update_now"))}</button>
          </div>
          <div id="ovVerProgress" style="display:none;margin-top:10px"></div>
          <div class="gcard-meta" id="ovVerStatus"></div>
          <div id="ovVerRollback" style="display:none;margin-top:10px;padding:10px;border:1px solid var(--red);border-radius:8px;background:rgba(200,80,80,.08);font-size:13px;line-height:1.6"></div>
        </div>
      </div>
      <div class="cview-section">
        <h3>${esc(window.t("nav.group.he_thong"))}</h3>
        <div class="cgrid">
          <div class="gcard"><div class="gcard-top"><span class="gcard-name">Engine</span></div><div class="gcard-meta">${esc(eng)}</div></div>
          <div class="gcard"><div class="gcard-top"><span class="gcard-name">Model</span></div><div class="gcard-meta">${esc(curModel)}</div></div>
          <div class="gcard"><div class="gcard-top"><span class="gcard-name">Workspace</span></div><div class="gcard-meta">${esc(s.workspace_name||"Javis OS")}</div></div>
          <div class="gcard"><div class="gcard-top"><span class="gcard-name">Telegram</span></div><div class="gcard-meta">${tg.enabled?"● " + esc(window.t("settings.tag_on")):"○ " + esc(window.t("settings.tag_off"))}${tg.chat_id?" · " + esc(tg.chat_id):""}</div></div>
        </div>
      </div>
      <div class="cview-section">
        <h3>${esc(window.t("cs.ov_perf"))}</h3>
        <div class="cgrid">
          <div class="gcard">
            <div class="gcard-top"><span class="gcard-name">${esc(window.t("cs.ov_graph"))}</span><span class="gcard-tag">${gOn?esc(window.t("cs.st_on_low")):esc(window.t("cs.st_off_low"))}</span></div>
            <div class="gcard-meta">${esc(window.t("cs.ov_graph_desc"))}</div>
            <div class="js-actions">
              <button class="gcard-btn ${gOn?"ghost":""}" id="ovGraphToggle">${gOn?esc(window.t("cs.ov_graph_off")):esc(window.t("cs.ov_graph_on"))}</button>
            </div>
          </div>
        </div>
      </div>
      <div class="cview-section" id="ovAutostartSec" style="display:none">
        <h3>${esc(window.t("cs.ov_autostart"))}</h3>
        <div class="cgrid">
          <div class="gcard">
            <div class="gcard-top"><span class="gcard-name">${esc(window.t("cs.ov_autostart_name"))}</span><span class="gcard-tag" id="ovAutoTag">…</span></div>
            <div class="gcard-meta" id="ovAutoMeta">${esc(window.t("cs.ov_checking2"))}</div>
            <button class="gcard-btn" id="ovAutoToggle" style="display:none"></button>
            <div class="gcard-meta" id="ovAutoStatus" style="margin-top:8px"></div>
          </div>
        </div>
      </div>
      <div class="cview-section">
        <h3>${esc(window.t("cs.ov_struct"))}</h3>
        <div class="cgrid">
          <div class="gcard">
            <div class="gcard-top"><span class="gcard-name">${esc(window.t("cs.ov_migrate_name"))}</span></div>
            <div class="gcard-meta">${esc(window.t("cs.ov_migrate_desc_a"))} <code>agents/ workflows/ memory/ skills/</code> ${esc(window.t("cs.ov_migrate_desc_b"))}</div>
            <button class="gcard-btn" id="ovMigrate">${esc(window.t("cs.ov_migrate_btn"))}</button>
            <div class="gcard-meta" id="ovMigrateResult" style="margin-top:8px"></div>
          </div>
        </div>
      </div>`;

const modeLbl=(j)=> j.mode==="docker"?"Docker / VPS"
:j.mode==="windows"?"Windows"
:(j.platform==="mac"?"macOS":"Linux");
const UPD_STEPS=[
{key:"preparing",label:window.t("cs.upd_step_prepare")},
{key:"pulling",label:window.t("cs.upd_step_pull")},
{key:"installing",label:window.t("cs.upd_step_install")},
{key:"restarting",label:window.t("cs.upd_step_restart")},
{key:"health_check",label:window.t("cs.upd_step_health")},
{key:"done",label:window.t("cs.upd_step_done")},
];
function updStepIndex(phase){
if(phase==="rolling_back")return 4;
const i=UPD_STEPS.findIndex(s=> s.key===phase);
return i < 0?0:i;
}
function renderProgress(phase,extra){
const box=document.getElementById("ovVerProgress");
if(!box)return;
box.style.display="";
const at=updStepIndex(phase);
const dots=UPD_STEPS.map((s,i)=>{
const mark=i < at?OK_ICON:(i===at?ic("loader",{cls:"ic-spin"}):ic("circle",{cls:"ic-dim"}));
const w=i===at?"font-weight:600":"opacity:.7";
return `<span style="${w}">${mark} ${esc(s.label)}</span>`;
}).join('<span style="opacity:.4"> → </span>');
box.innerHTML=`<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:13px">${dots}</div>`
+(phase==="rolling_back"?`<div style="margin-top:6px;color:var(--red)">↩ ${esc(window.t("cs.upd_rolling"))}</div>`:"")
+(extra?`<div style="margin-top:6px;opacity:.85">${esc(extra)}</div>`:"");
}
async function ovLoadVersion(){
const tag=document.getElementById("ovVerTag");
const meta=document.getElementById("ovVerMeta");
const upd=document.getElementById("ovVerUpdate");
const cl=document.getElementById("ovVerChangelog");
if(!tag)return;
meta.textContent=window.t("cs.upd_checking");
let j={};
try{j=await(await fetch("/version",{cache:"no-store"})).json();}
catch(e){meta.innerHTML=WARN_ICON + " " + esc(window.t("cs.ov_check_net"));return;}
tag.textContent="v" +(j.current||"?");
window._ovVerCur=j.current||"";
window._ovVerPrev=j.previous_version||"";
window._ovVerMode=j.mode||"";
const ml=modeLbl(j)||j.mode||"";
if(cl){cl.style.display="none";cl.innerHTML="";}
if(j.update_available){
const base="🆕 " + esc(window.t("cs.upd_have_new"))+ " <b>v" + esc(j.latest)+ "</b> " + esc(window.t("cs.upd_running",{ver:j.current}))+ " · " + esc(ml);
if(j.can_self_update){
meta.innerHTML=base;
upd.style.display="";
ovLoadChangelogSnippet(j.current);
}else{
meta.innerHTML=base + '<div style="margin-top:8px;line-height:1.55">↻ ' + esc(window.t("cs.ov_rd_a"))+ ' <b>Redeploy</b>' + esc(window.t("cs.ov_rd_b"))+ ' <b>Redeploy</b> ' + esc(window.t("cs.ov_rd_c"))+ ' <code>docker compose up -d --pull always</code>. ' + esc(window.t("cs.ov_rd_d"))+ ' <code>:' + esc(j.previous_version||window.t("cs.ov_rd_oldver"))+ '</code> ' + esc(window.t("cs.ov_rd_e"))+ '</div>';
upd.style.display="none";
ovLoadChangelogSnippet(j.current);
}
}else if(j.latest){
meta.innerHTML=OK_ICON + " " + esc(window.t("cs.upd_latest",{ver:j.current}))+ " · " + esc(ml);
upd.style.display="none";
}else{
meta.innerHTML="v" + esc(j.current)+ " · " + esc(ml)+(j.error?" · " + esc(window.t("cs.upd_nocompare")):"");
upd.style.display="none";
}
}
async function ovLoadChangelogSnippet(current){
const cl=document.getElementById("ovVerChangelog");
if(!cl)return;
let d={};
try{d=await(await fetch("/changelog",{cache:"no-store"})).json();}
catch(e){return;}
const fresh=(d.releases||[]).filter(r=> !r.installed).slice(0,3);
if(!fresh.length)return;
cl.style.display="";
cl.innerHTML="<b>" + esc(window.t("cs.upd_whatsnew"))+ "</b><br>" + fresh.map(r=>{
const items=(r.sections||[]).flatMap(s=> s.items||[]).slice(0,4);
return "<div style='margin-top:4px'>v" + esc(r.version)+(r.date?" · " + esc(r.date):"")+ "</div>"
+ "<ul style='margin:2px 0 0 16px;padding:0'>" + items.map(it=> "<li>" + esc(it)+ "</li>").join("")+ "</ul>";
}).join("");
}
const verCheck=document.getElementById("ovVerCheck");
if(verCheck)verCheck.onclick=ovLoadVersion;
const verUpd=document.getElementById("ovVerUpdate");
if(verUpd)verUpd.onclick=async()=>{
if(!confirm(window.t("cs.ov_upd_confirm")))return;
const st=document.getElementById("ovVerStatus");
const rb=document.getElementById("ovVerRollback");
const oldCur=window._ovVerCur||"";
verUpd.disabled=true;
if(rb){rb.style.display="none";rb.innerHTML="";}
renderProgress("preparing",window.t("cs.upd_preparing"));
st.textContent="";
let resp;
try{resp=await(await fetch("/update",{method:"POST"})).json();}
catch(e){resp={ok:true,_dropped:true};}
if(resp&&resp.ok===false){
verUpd.disabled=false;
renderProgress("preparing","");
document.getElementById("ovVerProgress").style.display="none";
st.innerHTML=WARN_ICON + " " + esc(resp.error||window.t("cs.upd_failed"))+(resp.manual?" " + esc(window.t("cs.upd_run"))+ " <code>" + esc(resp.manual)+ "</code>":"");
return;
}
st.innerHTML=ic("loader",{cls:"ic-spin"})+ " " + esc(window.t("cs.upd_running_now"));
window.__javisUpdating=true;
const t0=Date.now();
let longNote=false;
const poll=setInterval(async()=>{
const waited=Date.now()- t0;
if(waited >=UPD_LONG_MS&&!longNote){
longNote=true;
st.innerHTML=ic("loader",{cls:"ic-spin"})+ " " + esc(window.t("cs.upd_pulling_long"));
}

let s=null;
try{s=await(await fetch("/update/status",{cache:"no-store"})).json();}catch(e){s=null;}
if(s&&s.state&&s.state.phase){
const ph=s.state.phase,res=s.state.result;
const stashNote=s.state.stashed?ic("package")+ " " + window.t("cs.ov_stashed"):"";
renderProgress(ph,stashNote);
if(res==="success"){clearInterval(poll);st.innerHTML=OK_ICON + " " + esc(window.t("cs.upd_done_reload"));setTimeout(_taiLaiKhiSan,1500);return;}
if(res==="rolled_back"){clearInterval(poll);window.__javisUpdating=false;renderProgress("done",stashNote);st.innerHTML="↩ " + esc(window.t("cs.upd_rb_a"))+ " <b>" + esc(window.t("cs.upd_rb_b"))+ "</b>. " + esc(window.t("cs.upd_see"))+ " <code>update.log</code>.";verUpd.disabled=false;return;}
if(res==="pull_failed"||res==="rollback_failed"||res==="error"){
clearInterval(poll);window.__javisUpdating=false;
const pb=document.getElementById("ovVerProgress");if(pb)pb.style.display="none";
st.innerHTML=WARN_ICON + " " + esc(s.state.error||window.t("cs.upd_err"))+ " " + esc(window.t("cs.upd_see"))+ " <code>update.log</code>.";
verUpd.disabled=false;return;
}
}

try{
const v=await(await fetch("/version",{cache:"no-store"})).json();
const flipOk=(window._ovVerMode==="docker")||!(s&&s.state&&s.state.phase);
if(flipOk&&v&&v.update_available===false&&v.current&&v.current !==oldCur){
clearInterval(poll);st.innerHTML=OK_ICON + " " + esc(window.t("cs.upd_done_reload"));setTimeout(_taiLaiKhiSan,1500);return;
}
}catch(e){}
if(waited >=UPD_WAIT_MS){
clearInterval(poll);window.__javisUpdating=false;
st.innerHTML=WARN_ICON + " " + esc(window.t("cs.upd_timeout"));
if(rb&&window._ovVerMode==="docker"){
const prev=window._ovVerPrev||"";
rb.style.display="";
rb.innerHTML="<b>" + esc(window.t("cs.ov_rb_head"))+ "</b><br>" + esc(window.t("cs.ov_rb_pin"))
+ "<br><code>docker compose pull && docker compose up -d</code>"
+(prev?"<br>" + esc(window.t("cs.ov_rb_img"))+ " <code>ghcr.io/blogminhquy/javis-os:" + esc(prev)+ "</code> " + esc(window.t("cs.upd_pin_b")):"");
}
verUpd.disabled=false;
}
},3000);
};
ovLoadVersion();


async function ovLoadAutostart(){
const sec=document.getElementById("ovAutostartSec");
if(!sec)return;
let j={};
try{j=await(await fetch("/autostart",{cache:"no-store"})).json();}
catch(e){sec.style.display="none";return;}
if(!j.supported){sec.style.display="none";return;}
sec.style.display="";
const on=!!j.enabled;


document.getElementById("ovAutoTag").textContent=
on?(j.ly_do?window.t("cs.ov_auto_broken"):window.t("cs.ov_auto_on")):window.t("cs.ov_auto_off");
const meta=document.getElementById("ovAutoMeta");
meta.innerHTML=on
?esc(window.t("cs.ov_auto_meta_on_a"))+ " <code>localhost:7777</code> " + esc(window.t("cs.ov_auto_meta_on_b"))
:esc(window.t("cs.ov_auto_meta_off"));
if(j.ly_do)meta.innerHTML +='<br><span class="dim">' + WARN_ICON + " " + esc(j.ly_do)+ "</span>";
const btn=document.getElementById("ovAutoToggle");
btn.style.display="";
btn.disabled=false;




const hong=on&&!!j.ly_do;
btn.textContent=window.t(hong?"cs.ov_auto_btn_fix":on?"cs.ov_auto_btn_off":"cs.ov_auto_btn_on");
btn.onclick=async()=>{
btn.disabled=true;
const st=document.getElementById("ovAutoStatus");
st.textContent=window.t("settings.saving");
const fd=new FormData();fd.append("enabled",(on&&!hong)?"0":"1");
let r={};
try{r=await(await fetch("/autostart",{method:"POST",body:fd})).json();}
catch(e){r={ok:false,error:e.message};}
if(r.ok){st.textContent="";ovLoadAutostart();}
else{st.innerHTML=Icons.warn(r.error||window.t("app.err_cap"));btn.disabled=false;}
};
}
ovLoadAutostart();

const btn=document.getElementById("ovGraphToggle");
if(btn)btn.onclick=async()=>{
btn.disabled=true;
const next=!(s.dashboard&&s.dashboard.graph_enabled !==false);
await saveSetting("dashboard",{graph_enabled:next});
graphEnabled=next;
recomputeGraph();
renderOverview(el);
};
const mig=document.getElementById("ovMigrate");
if(mig)mig.onclick=async()=>{
const brain=(window.currentBrainPath?currentBrainPath():"brain");
if(!confirm(window.t("cs.ov_mig_confirm")))return;
mig.disabled=true;mig.textContent=window.t("cs.ov_mig_running");
const fd=new FormData();fd.append("brain",brain);
let r={};
try{r=await(await fetch("/brain/migrate",{method:"POST",body:fd})).json();}catch(e){r={ok:false,error:e.message};}
const res=document.getElementById("ovMigrateResult");
if(r.ok)res.innerHTML=`${OK_ICON} ${(r.moved||[]).length?esc(window.t("cs.ov_mig_moved"))+ " " + esc(r.moved.join(", ")):esc(window.t("cs.ov_mig_nothing"))}` +((r.skipped||[]).length?`<br><span class="dim">${esc(window.t("cs.ov_mig_skipped"))} ${esc(r.skipped.join("; "))}</span>`:"");
else res.innerHTML=WARN_ICON + " " + esc(window.t("app.err_cap"))+ ": " + esc(r.error||window.t("cs.ov_unknown"));
mig.disabled=false;mig.textContent=window.t("cs.ov_migrate_btn");
};
}







let _modelTab="cloud";

async function renderModels(el){
const tab=(k,ico,nhan)=>
`<button class="mtab${_modelTab===k?" act":""}" data-mtab="${k}" type="button">` +
ic(ico)+ " " + esc(nhan)+ "</button>";
el.innerHTML=
'<div class="mtabs">' +
tab("cloud","globe",t("models.tab_cloud"))+
tab("local","cpu",t("models.tab_local"))+
'</div><div class="mtab-pane" id="mTabPane"></div>';
el.querySelectorAll(".mtab").forEach((b)=>{
b.onclick=()=>{_modelTab=b.dataset.mtab;renderModels(el);};
});
const pane=el.querySelector("#mTabPane");
if(_modelTab==="local")await renderModelsLocalTab(pane);
else await renderModelsCloudTab(pane);
}






const OL_LENH={
linux:"curl -fsSL https://ollama.com/install.sh | sh",
mac:"brew install ollama",
windows:"winget install Ollama.Ollama",
};


function olLenhCai(st){
const lenh=OL_LENH[st.host_platform]||OL_LENH.linux;
return st.host_platform==="mac"?lenh + "   # " + t("ol.mac_hint"):lenh;
}











function olLenhNghe(st){
const host=(st&&st.docker_gateway?st.docker_gateway:"0.0.0.0")+ ":11434";
return "sudo mkdir -p /etc/systemd/system/ollama.service.d\n" +
"printf '[Service]\\nEnvironment=\"OLLAMA_HOST=" + host + "\"\\n' | sudo tee /etc/systemd/system/ollama.service.d/override.conf\n" +
"sudo systemctl daemon-reload && sudo systemctl restart ollama";
}





const OL_LENH_TIM_CONG="docker exec javis ip route | grep default";

function olGb(n){return(Math.round((n||0)*10) / 10)+ " GB";}

async function renderModelsLocalTab(el){
el.innerHTML=`<div class="pg-loading pg-page">${esc(t("common.loading"))}</div>`;
let st={};
try{st=await(await fetch("/ollama-local/status")).json();}catch(e){st={};}
if(!st.reachable)return olVeChuaNoi(el,st);
return olVeDaNoi(el,st);
}

function olVeChuaNoi(el,st){
const lenh=olLenhCai(st);


const xa=st.deploy_mode==="docker";
const lenhNghe=olLenhNghe(st);
el.innerHTML=
'<div class="gcard ol-empty">' +
'<div class="ol-empty-ico">' + ic("cpu",{cls:"ic-xl"})+ "</div>" +

'<div class="ol-empty-title">' + esc(t("ol.title"))+ infoBtn()+ "</div>" +
infoBody('<div class="ol-empty-desc">' + esc(t("ol.desc"))+ "</div>" +
(xa?'<div class="ol-note">' + ic("info")+ "<span>" + esc(t("ol.note_docker"))+ "</span></div>" +
'<div class="ol-note ol-warn">' + ic("triangle-alert")+ "<span>" + esc(t("ol.dk_cham"))+ "</span></div>"
:""))+
(xa?"":'<div class="ol-note">' + ic("info")+ "<span>" + esc(t("ol.note_native"))+ "</span></div>")+
(xa

?'<div class="ol-step">' + esc(t("ol.dk_title"))+ "</div>" +
'<div class="ol-buoc">1. ' + esc(t("ol.dk_b1"))+ "</div>" +
'<div class="ol-buoc">2. ' + esc(t("ol.dk_b2"))+ "</div>" +
'<div class="ol-cmd"><code>' + esc(lenh)+ "</code>" +
'<button class="gcard-btn ol-copy" type="button">' + ic("copy")+ " " + esc(t("common.copy"))+ "</button></div>" +
'<div class="ol-buoc">3. ' + esc(t("ol.dk_b3"))+ "</div>" +
'<div class="ol-cmd"><code>' + esc(lenhNghe)+ "</code>" +
'<button class="gcard-btn ol-copy2" type="button">' + ic("copy")+ " " + esc(t("common.copy"))+ "</button>" + infoBtn()+ "</div>" +

infoBody('<div class="ol-note ol-warn">' + ic("shield")+ "<span>" + esc(t("ol.dk_canh_bao"))+ "</span></div>")+
'<div class="ol-step">' + esc(t("ol.dk_b4"))+ "</div>"
:'<div class="ol-step">1. ' + esc(t("ol.step_install"))+ "</div>" +
'<div class="ol-cmd"><code>' + esc(lenh)+ "</code>" +
'<button class="gcard-btn ol-copy" type="button">' + ic("copy")+ " " + esc(t("common.copy"))+ "</button></div>" +
'<div class="ol-step">2. ' + esc(t("ol.step_endpoint"))+ "</div>")+




'<div class="ol-row">' +
'<input class="ol-in ol-ep" placeholder="' + esc(window.t("cs.ol_ep_ph"))+ '"' +
(st.goi_y_endpoint?' value="' + esc(st.goi_y_endpoint)+ '"':"")+ ">" +
'<button class="gcard-btn primary ol-noi" type="button">' + esc(t("ol.connect"))+ "</button>" +
"</div>" +



(xa&&!st.goi_y_endpoint
?'<div class="ol-note ol-warn">' + ic("triangle-alert")+ "<span>" +
esc(t("ol.dk_khong_do_duoc"))+ "</span></div>" +
'<div class="ol-cmd"><code>' + esc(OL_LENH_TIM_CONG)+ "</code>" +
'<button class="gcard-btn ol-copy3" type="button">' + ic("copy")+ " " +
esc(t("common.copy"))+ "</button></div>"
:"")+
(st.error?'<div class="ol-err">' + ic("triangle-alert")+ "<span>" + esc(st.error)+ "</span>" +(xa?infoBtn():"")+ "</div>":"")+



(st.error&&xa?infoBody('<div class="ol-note">' + ic("terminal")+ "<span>" + esc(t("ol.dk_chan_doan"))+ "</span></div>"):"")+
"</div>";
const cop3=el.querySelector(".ol-copy3");
if(cop3)cop3.onclick=()=>{
try{navigator.clipboard.writeText(OL_LENH_TIM_CONG);}catch(e){}
};
const cop=el.querySelector(".ol-copy2");
if(cop)cop.onclick=()=>{
try{navigator.clipboard.writeText(lenhNghe);}catch(e){}
};
const inp=el.querySelector(".ol-ep");
const noi=async()=>{
const v=(inp.value||inp.placeholder||"").trim();
if(!v)return;
const b=el.querySelector(".ol-noi");
b.disabled=true;b.textContent=t("ol.connecting");
const fd=new FormData();fd.append("endpoint",v);
let r={};
try{r=await(await fetch("/ollama-local/endpoint",{method:"POST",body:fd})).json();}
catch(e){r={error:String(e)};}
if(r.reachable){



if(r.canh_bao_cong_khai)alert(t("ol.canh_bao_cong_khai"));
return renderModelsLocalTab(el);
}
b.disabled=false;b.textContent=t("ol.connect");
alert((r.error||t("ol.err_connect")));

renderModelsLocalTab(el);
};
el.querySelector(".ol-noi").onclick=noi;
inp.onkeydown=(e)=>{if(e.key==="Enter"){e.preventDefault();noi();}};
el.querySelector(".ol-copy").onclick=()=>{
try{navigator.clipboard.writeText(lenh);}catch(e){}
};
}

async function olVeDaNoi(el,st){
el.innerHTML=
'<div class="gcard ol-conn">' +
'<span class="ol-dot on"></span>' +
'<div class="grow"><div class="ol-conn-name">' + esc(t("ol.connected"))+ "</div>" +
'<div class="ol-conn-ep">' + esc(st.endpoint)+ "</div></div>" +
'<button class="gcard-btn ol-doi" type="button">' + esc(t("ol.change_ep"))+ "</button>" +
"</div>" +
'<div class="ol-sect" id="olSpecs"></div>' +
'<div class="ol-sect" id="olRec"></div>' +
'<div class="ol-sect" id="olInst"></div>' +
'<div class="ol-sect" id="olSearch"></div>';
el.querySelector(".ol-doi").onclick=async()=>{
if(!confirm(t("ol.confirm_change")))return;
const fd=new FormData();fd.append("endpoint","");
try{await fetch("/ollama-local/endpoint",{method:"POST",body:fd});}catch(e){}
renderModelsLocalTab(el);
};
await Promise.all([olVeSpecs(el),olVeGoiY(el),olVeDaCai(el)]);
olVeTimKiem(el);
}

async function olVeSpecs(el){
const host=el.querySelector("#olSpecs");
let d={};
try{d=await(await fetch("/ollama-local/specs")).json();}catch(e){return;}
const sp=d.specs||{};
const tu=sp.source==="auto";
const chip=(ico,nhan)=> '<span class="ol-chip">' + ic(ico)+ esc(nhan)+ "</span>";
let than="";
if(sp.source==="unknown"){


than=infoBody('<div class="ol-note">' + ic("triangle-alert")+ "<span>" + esc(t("ol.specs_unknown"))+ "</span></div>");
}else{
than='<div class="ol-chips">' +
chip("cpu",t("ol.ram")+ ": " + olGb(sp.ram_gb))+
(sp.has_gpu?chip("zap",sp.vram_gb?"GPU " + olGb(sp.vram_gb):(sp.gpu_name||"GPU"))
:chip("circle",t("ol.no_gpu")))+
chip(tu?"circle-check":"pencil",tu?t("ol.specs_auto"):t("ol.specs_manual"))+
"</div>";
}
host.innerHTML='<h3 class="ol-h">' + ic("cpu")+ " " + esc(t("ol.specs_title"))+(sp.source==="unknown"?infoBtn():"")+ "</h3>" + than +
'<div class="ol-row ol-specs-form">' +
'<input class="ol-in ol-ram" type="number" min="0" step="1" placeholder="' + esc(t("ol.ram_ph"))+ '" value="' +(sp.ram_gb||"")+ '">' +
'<input class="ol-in ol-vram" type="number" min="0" step="1" placeholder="' + esc(t("ol.vram_ph"))+ '" value="' +(sp.vram_gb||"")+ '">' +
'<button class="gcard-btn ol-luu-specs" type="button">' + esc(t("ol.save_specs"))+ "</button>" +
"</div>" +
'<div class="ol-hint">' + esc(t("ol.specs_hint"))+ "</div>";
host.querySelector(".ol-luu-specs").onclick=async()=>{
const ram=parseFloat(host.querySelector(".ol-ram").value||"0");
const vram=parseFloat(host.querySelector(".ol-vram").value||"0");
const fd=new FormData();
fd.append("ram_gb",ram);fd.append("vram_gb",vram);
fd.append("has_gpu",vram > 0?"1":"0");
try{await fetch("/ollama-local/specs",{method:"POST",body:fd});}catch(e){}
await olVeSpecs(el);
await olVeGoiY(el);
};
}

function olTheModel(m,ctx){
const nut=m.installed
?'<span class="ol-done">' + ic("circle-check")+ " " + esc(t("ol.installed"))+ "</span>"
:'<button class="gcard-btn primary ol-tai" type="button" data-model="' + esc(m.name)+ '">' +
ic("download")+ " " + esc(t("ol.pull"))+ "</button>";
return '<div class="ol-card" data-model="' + esc(m.name)+ '">' +
'<div class="ol-card-top"><span class="ol-card-name">' + esc(m.name)+ "</span>" +
'<span class="ol-card-size">' + olGb(m.size_gb)+ "</span></div>" +
'<div class="ol-card-desc">' + esc(m.description||"")+ "</div>" +
(m.note?'<div class="ol-card-note">' + esc(m.note)+ "</div>":"")+
'<div class="ol-tags">' +(m.tags||[]).map(x=> '<span class="ol-tag">' + esc(x)+ "</span>").join("")+ "</div>" +
'<div class="ol-card-act">' + nut + "</div>" +
"</div>";
}

function olNoiNutTai(host,xong){
host.querySelectorAll(".ol-tai").forEach((b)=>{
b.onclick=()=> olTai(b,xong);
});
}



function olTai(btn,xong){
const the=btn.closest(".ol-card")||btn.parentElement;
const model=btn.dataset.model;
const act=btn.parentElement;
act.innerHTML=
'<div class="ol-prog"><div class="ol-prog-track"><div class="ol-prog-fill"></div></div>' +
'<div class="ol-prog-lbl"><span class="ol-prog-txt">' + esc(t("ol.pulling"))+ "</span>" +
'<button class="gcard-btn ol-huy" type="button">' + esc(t("ol.cancel"))+ "</button></div></div>";
const fill=act.querySelector(".ol-prog-fill");
const txt=act.querySelector(".ol-prog-txt");
const ctrl=new AbortController();
act.querySelector(".ol-huy").onclick=()=>{ctrl.abort();};

const fd=new FormData();fd.append("model",model);
fetch("/ollama-local/pull",{method:"POST",body:fd,signal:ctrl.signal})
.then(async(r)=>{
const reader=r.body.getReader();
const dec=new TextDecoder();
let dem="";
for(;;){
const{done,value}=await reader.read();
if(done)break;
dem +=dec.decode(value,{stream:true});
const dong=dem.split("\n");
dem=dong.pop();
for(const d of dong){
if(!d.startsWith("data: "))continue;
let mo={};
try{mo=JSON.parse(d.slice(6));}catch(e){continue;}
if(mo.status==="__done__")continue;
if(mo.status==="error"){txt.textContent=mo.error||t("ol.err_pull");continue;}
if(mo.total){
const pc=Math.round((mo.completed||0) / mo.total*100);
fill.style.width=pc + "%";
txt.textContent=t("ol.pulling")+ " " + pc + "%";
}else if(mo.status){
txt.textContent=mo.status;
}
}
}
if(typeof xong==="function")xong();
})
.catch(()=>{


act.innerHTML='<button class="gcard-btn primary ol-tai" type="button" data-model="' +
esc(model)+ '">' + ic("download")+ " " + esc(t("ol.pull"))+ "</button>";
olNoiNutTai(act,xong);
});
}

async function olVeGoiY(el){
const host=el.querySelector("#olRec");
if(!host)return;
let d={};
try{d=await(await fetch("/ollama-local/recommended")).json();}catch(e){return;}
const ds=d.models||[];
host.innerHTML='<h3 class="ol-h">' + ic("sparkles")+ " " + esc(t("ol.rec_title"))+
'<span class="ol-h-sub">' + esc(t("ol.rec_sub"))+ "</span></h3>" +
(ds.length?'<div class="ol-grid">' + ds.map(m=> olTheModel(m)).join("")+ "</div>"
:'<div class="ol-empty-line">' + esc(t("ol.rec_none"))+ "</div>")+
(d.catalog_source==="builtin"
?'<div class="ol-hint">' + esc(t("ol.catalog_builtin"))+ "</div>":"");
olNoiNutTai(host,()=>{olVeGoiY(el);olVeDaCai(el);});
}

async function olVeDaCai(el,vuaDat){
const host=el.querySelector("#olInst");
if(!host)return;
let d={};
try{d=await(await fetch("/ollama-local/installed")).json();}catch(e){return;}
const ds=d.models||[];


let main={};
try{main=((await freshSettings()).model||{}).main||{};}catch(e){}
const laChinh=(ten)=> main.provider==="ollama-local"&&main.model===ten;




const chatDuoc=(m)=>(m&&typeof m.chat_duoc==="boolean")
?m.chat_duoc:!/embed/i.test((m&&m.name)||"");
host.innerHTML='<h3 class="ol-h">' + ic("database")+ " " + esc(t("ol.inst_title"))+
'<span class="ol-h-sub">' + ds.length + "</span></h3>" +
(vuaDat?'<div class="ol-hint ol-ok">' + esc(t("ol.set_main_ok",{ten:vuaDat}))+ "</div>":"")+
(ds.length?'<div class="ol-list">' + ds.map(m=>
'<div class="ol-row-item">' +
'<span class="ol-row-ico">' + ic("cpu")+ "</span>" +
'<span class="grow"><span class="ol-row-name">' + esc(m.name)+
(laChinh(m.name)?'<span class="ol-badge ol-badge-main">' + esc(t("ol.is_main"))+ "</span>":"")+
(m.loaded?'<span class="ol-badge">' + esc(t("ol.loaded"))+ "</span>":"")+ "</span>" +
'<span class="ol-row-meta">' + olGb(m.size_gb)+ "</span></span>" +


(!chatDuoc(m)
?'<span class="ol-row-note">' + ic("info")+ " " + esc(t("ol.embed_note"))+ "</span>"
:(laChinh(m.name)?""
:'<button class="gcard-btn primary ol-main" type="button" data-model="' + esc(m.name)+ '">' +
ic("star")+ " " + esc(t("ol.use_main"))+ "</button>"))+
'<button class="gcard-btn ol-go" type="button" data-model="' + esc(m.name)+ '">' +
ic("trash-2")+ " " + esc(t("ol.remove"))+ "</button>" +
"</div>").join("")+ "</div>"
:'<div class="ol-empty-line">' + esc(t("ol.inst_none"))+ "</div>");
host.querySelectorAll(".ol-main").forEach((b)=>{
b.onclick=async()=>{
b.disabled=true;
await saveSetting("model",{main:{provider:"ollama-local",model:b.dataset.model}});
olVeDaCai(el,b.dataset.model);
};
});
host.querySelectorAll(".ol-go").forEach((b)=>{
b.onclick=async()=>{
if(!confirm(t("ol.confirm_remove",{ten:b.dataset.model})))return;
const fd=new FormData();fd.append("model",b.dataset.model);
try{await fetch("/ollama-local/delete",{method:"POST",body:fd});}catch(e){}
olVeDaCai(el);olVeGoiY(el);
};
});
}

function olVeTimKiem(el){
const host=el.querySelector("#olSearch");
if(!host)return;
const chip=(k,nhan)=> '<button class="ol-fchip" data-cap="' + k + '" type="button">' + esc(nhan)+ "</button>";
host.innerHTML='<h3 class="ol-h">' + ic("search")+ " " + esc(t("ol.find_title"))+ "</h3>" +
'<div class="ol-row"><input class="ol-in ol-q" placeholder="' + esc(t("ol.find_ph"))+ '"></div>' +
'<div class="ol-chips ol-filters">' + chip("",t("ol.cap_all"))+ chip("tools","tools")+
chip("thinking","thinking")+ chip("vision","vision")+ chip("embedding","embedding")+ "</div>" +
'<div class="ol-grid ol-kq"></div>';
const kq=host.querySelector(".ol-kq");
const o=host.querySelector(".ol-q");
let cap="";
let timer=null;
const chay=async()=>{
const p=new URLSearchParams({q:o.value.trim(),capability:cap});
let d={};
try{d=await(await fetch("/ollama-local/search?" + p)).json();}catch(e){return;}
const ds=d.models||[];
kq.innerHTML=ds.length?ds.map(m=> olTheModel(m)).join("")
:'<div class="ol-empty-line">' + esc(t("ol.find_none"))+ "</div>";
olNoiNutTai(kq,()=>{olVeDaCai(el);chay();});
};
o.oninput=()=>{clearTimeout(timer);timer=setTimeout(chay,300);};
host.querySelectorAll(".ol-fchip").forEach((b)=>{
b.onclick=()=>{
cap=b.dataset.cap;
host.querySelectorAll(".ol-fchip").forEach(x=> x.classList.toggle("on",x===b));
chay();
};
});
host.querySelector('.ol-fchip[data-cap=""]').classList.add("on");
chay();
}




const GW_CARDS=["openai-compat","anthropic-compat"];
const GW_TEXT={
"openai-compat":{add:"models.adv_add_note",base:"models.oc_base_ph",key:"models.oc_key_ph",needKey:false},
"anthropic-compat":{add:"models.ac_add_note",base:"models.ac_base_ph",key:"models.ac_key_ph",needKey:true},
};
const isGw=(pid)=> GW_CARDS.indexOf(pid)>=0;

async function renderModelsCloudTab(el){
el.innerHTML=`<div class="pg-loading pg-page">${esc(t("common.loading"))}</div>`;
const s=await freshSettings();
const m=s.model||{};
const providers=m.providers||[];


















let claudeSt=null;
try{
const ac=new AbortController();
const hen=setTimeout(()=> ac.abort(),2500);
try{claudeSt=await(await fetch("/claude/status",{signal:ac.signal})).json();}
finally{clearTimeout(hen);}
}catch(e){}
const claudeOn=!!(claudeSt&&claudeSt.connected);


const provOn=(p)=>(p.id==="anthropic-cli"?claudeOn:!!p.configured);
const provList=providers.map((p,i)=>({p,i}))
.sort((a,b)=>(provOn(b.p)- provOn(a.p))||(a.i - b.i))
.map(x=> x.p);




const R=m.routing||{};
MODEL_DEFAULTS=R.defaults||{};
const pById=(id)=> providers.find(p=> p.id===id);
const claudeP=pById("anthropic-cli")||{};
const claudeOut=!!(claudeSt&&!claudeSt.connected&&!claudeSt.unknown&&!claudeSt.cli_missing
&&!(claudeP.auth_mode==="api_key"&&claudeP.auth_api_key_set));
const order=(R.order||[]).filter(id=> pById(id)&&!(id==="anthropic-cli"&&claudeOut));
const connList=order.map(pById);
const offList=provList.filter(p=> order.indexOf(p.id)< 0);
const prof=(id)=>(R.profiles||{})[id]||{model:"",reasoning:"off"};
const multiKey=R.multi_key||[];
const accts=m.accounts||{};
ACCT_NAMES={};
ACCT_ITEMS={};
ACCT_KEYED={"anthropic-cli":claudeP.auth_mode==="api_key"};
PLAN_CLI.forEach(pid=>{
const l=accts[pid]||[];
ACCT_ITEMS[pid]=l;
const a=l.find(x=> x.main||x.id==="main");
if(a&&a.label)ACCT_NAMES[pid]=a.label;
});
const bgCfg=R.background||{provider:"anthropic-cli",model:"",reasoning:"off"};
const bgP=pById(bgCfg.provider)||{};
const bgUse=R.bg_in_use||null;
const ui=el._ordUi||(el._ordUi={showOff:false,set:false});


const showOff=ui.set?ui.showOff:!connList.length;

const KEYFIELD={"openrouter":"openrouter_key","anthropic-api":"anthropic_api_key","openai":"openai_api_key","gemini":"gemini_api_key","groq":"groq_api_key","deepseek":"deepseek_api_key","ollama":"ollama_key","openai-compat":"openai_compat_key","anthropic-compat":"anthropic_compat_key"};

const effName=(v)=> t((window.JavisEffortSlider&&window.JavisEffortSlider.LABEL_KEY[v])||"eff.off");
const FAST_BOLT='<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"/></svg>';
const ORD_GRIP='<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>';
const ORD_SWAP='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v16M7 4L3.5 7.5M7 4l3.5 3.5M17 20V4M17 20l-3.5-3.5M17 20l3.5-3.5"/></svg>';
const chatLive=(p,ord)=> !!ord&&ord.idx > 0&&R.chat_in_use===p.id;
const ordGrip=(p,ord)=> ord&&connList.length > 1
?`<button type="button" class="ord-grip" aria-label="${esc(t("models.ord_drag",{ten:p.label}))}">${ORD_GRIP}</button>`:"";



const isBg=(p)=> bgCfg.provider===p.id;
const ordBadges=(p,ord)=> !ord?"":`<div class="ord-badges-m">${ord.idx===0
?`<span class="prov-badge">${ic("star")}MAIN</span>`
:`<span class="ord-pos">${esc(t("models.ord_backup",{n:ord.idx}))}</span>`}${chatLive(p,ord)
?`<span class="prov-badge ord-live">${ic("zap")}${esc(t("models.ord_live"))}</span>`:""}${isBg(p)
?`<span class="prov-badge ord-bgb">${ic("workflow")}${esc(t("models.badge_bg"))}</span>`:""}</div>`;


const fastOk=(pid,model)=> !!(window.JavisModelBar&&window.JavisModelBar.fastNote
&&window.JavisModelBar.fastNote(pid,model).supported);
const effChip=(pid,level)=>{
const model=pid==="__bg"?bgCfg.model:prof(pid).model;
const prov=pid==="__bg"?bgCfg.provider:pid;
return `<button type="button" class="cp-eff ord-echip" data-ordpop="eff" aria-expanded="false" title="${esc(t("eff.head"))}"><span class="ord-etxt">${esc(effName(level))}</span><span class="cp-eff-fast ord-fast" data-ok="${fastOk(prov,model)?1:0}"${m.fast===true&&fastOk(prov,model)?"":" hidden"}>${FAST_BOLT}</span><span class="mb-caret">▾</span></button>`;
};
const ordChips=(p,ord)=>{
if(!ord)return "";
const pr=prof(p.id);
return `<div class="ord-chips" data-p="${esc(p.id)}">
          <button type="button" class="mb-chip ord-mchip" data-ordpop="model" aria-expanded="false" title="${esc(t("models.change_model"))}">${ic("cpu")}<span class="ord-mtxt">${esc(pr.model||defName(p.id))}</span>${ic("chevron-up",{cls:"ord-up"})}</button>
          ${effChip(p.id,pr.reasoning)}
          ${ordBadges(p,ord)}
        </div>`;
};


const cardMenuBtn=(p,ord)=> ord
?`<button type="button" class="ord-ib ord-cmenu" data-cmenu="${esc(p.id)}" aria-haspopup="dialog" aria-label="${esc(t("models.card_menu",{ten:p.label}))}">${ic("ellipsis")}</button>`:"";


const limitedAt=R.limited||{};
const limitLine=(p,ord)=>{
const u=ord&&limitedAt[p.id];
if(!u)return "";
const gio=new Date(u*1000).toLocaleString([],{hour:"2-digit",minute:"2-digit",day:"2-digit",month:"2-digit"});
return `<div class="ord-limit">${WARN_ICON} <span>${esc(t("models.limited_until",{gio}))}</span>
          <button type="button" class="gcard-btn ghost" data-retry="${esc(p.id)}">${esc(t("models.retry_now"))}</button></div>`;
};
const cardOpen=(p,ord)=> `<div class="prov-card${(ord?ord.idx===0:p.is_main)?" main":""}${ord?" ord-card":""}${chatLive(p,ord)?" ord-inuse":""}"${ord?` data-dnd="prov" data-p="${esc(p.id)}"`:` data-offp="${esc(p.id)}"`}>`;

const nowS=Date.now() / 1000;
const acctReady=(a)=> a.enabled&&!(a.resting_until > nowS);
const ST_IC={ready:"circle-check",rest:"clock",off:"pause"};
const acctList=(p)=>{
const list=accts[p.id]||[];
const n=list.length;
const cur=list.find(acctReady);
const useChat=R.chat_in_use===p.id,useBg=!!bgUse&&bgUse.provider===p.id;
const rows=list.map((a,i)=>{
const isCur=!!cur&&cur.id===a.id;
const st=!a.enabled?t("models.acct_off"):a.resting_until > nowS
?t("models.acct_rest",{gio:new Date(a.resting_until*1000).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})})
:t("models.acct_ready");
const cls=!a.enabled?"off":a.resting_until > nowS?"rest":"ready";
const pills=(isCur&&useChat?`<span class="ord-pill chat">${esc(t("models.acct_chat"))}</span>`:"")
+(isCur&&useBg?`<span class="ord-pill bg">${esc(t("models.acct_bg"))}</span>`:"");
return `<li class="ord-acct${a.enabled?"":" off"}${isCur&&useChat?" inuse":isCur&&useBg?" inuse-bg":""}" data-dnd="acct:${esc(p.id)}" data-id="${esc(a.id)}">
            <span class="ord-ai">${ic("key-round")}</span>
            <span class="ord-atxt"><span class="ord-aname">${esc(a.label)}</span>
              <span class="ord-ast ${cls}">${ic(ST_IC[cls])}${a.key?esc(a.key)+ " · ":""}${esc(st)}</span>${pills}</span>
            <span class="ord-actl">
              <button type="button" class="ord-ib" data-acct-menu="1" aria-haspopup="dialog" aria-label="${esc(t("models.acct_menu",{ten:a.label}))}">${ic("ellipsis")}</button>
            </span>
          </li>`;
}).join("");
return `<ol class="ord-accts" data-p="${esc(p.id)}">${rows}</ol>`;
};
const multiPlan=R.multi_plan||[];
const planReady=(a)=> a.enabled&&a.signed_in&&!(a.resting_until > nowS);
const ordStatus=(p)=>{
if(multiPlan.indexOf(p.id)>=0){
const pl=accts[p.id]||[];
return pl.length > 1?" · " + t("models.pacct_keys",{ok:pl.filter(planReady).length,n:pl.length}):"";
}
if(multiKey.indexOf(p.id)< 0)return "";
const list=accts[p.id]||[];
return " · " + t("models.ord_keys",{ok:list.filter(acctReady).length,n:list.length});
};


const planAccts=(p,ord)=>{
if(!ord||multiPlan.indexOf(p.id)< 0)return "";
if(p.id==="anthropic-cli"&&p.auth_mode==="api_key")return "";
const list=accts[p.id]||[];
const n=list.length;
const cur=list.find(planReady);
const useChat=R.chat_in_use===p.id,useBg=!!bgUse&&bgUse.provider===p.id;
const rows=n < 2?"":list.map((a,i)=>{
const isCur=!!cur&&cur.id===a.id;
const name=a.label||(a.main?t("models.pacct_main"):t("models.pacct_n",{n:i + 1}));
const st=!a.enabled?t("models.acct_off"):!a.signed_in?t("models.pacct_out"):a.resting_until > nowS
?t("models.acct_rest",{gio:new Date(a.resting_until*1000).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})})
:t("models.pacct_ok");
const cls=!a.enabled?"off":!a.signed_in?"off":a.resting_until > nowS?"rest":"ready";
const pills=(isCur&&useChat?`<span class="ord-pill chat">${esc(t("models.acct_chat"))}</span>`:"")
+(isCur&&useBg?`<span class="ord-pill bg">${esc(t("models.acct_bg"))}</span>`:"");
return `<li class="ord-acct${a.enabled?"":" off"}${isCur&&useChat?" inuse":isCur&&useBg?" inuse-bg":""}" data-dnd="pacct:${esc(p.id)}" data-id="${esc(a.id)}">
            <span class="ord-ai">${ic("user")}</span>
            <span class="ord-atxt"><span class="ord-aname">${esc(name)}</span>
              <span class="ord-ast ${cls}">${ic(ST_IC[cls])}${esc(st)}</span>${pills}</span>
            <span class="ord-actl">
              <button type="button" class="ord-ib" data-acct-menu="1" aria-haspopup="dialog" aria-label="${esc(t("models.acct_menu",{ten:name}))}">${ic("ellipsis")}</button>
            </span>
          </li>`;
}).join("");

return n > 1?`<div class="ord-pacct" data-p="${esc(p.id)}">
          <div class="prov-auth-title">${esc(t("models.pacct_h"))}${infoBtn()}</div>${infoBody(esc(t("models.pacct_note")))}
          <ol class="ord-accts">${rows}</ol>
        </div>`:"";
};





const logoTile=(p,on)=>{
const L=window.JavisProviderLogos,svg=L?L.svg(p.id):"";
return `<span class="prov-logo${svg?"":" ic-tile"}">${svg||ic("key-round")}<span class="prov-dot${limitedAt[p.id]?" rest":on?" on":""}"></span></span>`;
};

const PLAN_TAG={"openai-oauth":"models.tag_chatgpt","grok-cli":"models.tag_xai","antigravity-cli":"models.tag_google",
"anthropic-cli":"models.tag_claude"};
const kindTag=(p)=>{
if(p.id==="anthropic-cli"&&p.auth_mode==="api_key")return t("models.tag_api");
if(PLAN_TAG[p.id])return p.plan?t("models.tag_plan",{goi:p.plan}):t(PLAN_TAG[p.id]);
if(isGw(p.id))return t("models.tag_keys",{n:(accts[p.id]||[]).length||(p.configured?1:0)});
return t(p.id==="ollama-local"?"models.tag_addr":"models.tag_api");
};



const ordActs=(p,ord,o)=>{
if(!ord)return "";
o=o||{};
const canDisc=!(p.id==="anthropic-cli"&&p.auth_mode==="api_key");
return `<div class="ord-acts">
          ${isBg(p)?"":`<button type="button" class="ord-act" data-setbg="${esc(p.id)}">${ic("workflow")}<span>${esc(t("models.use_bg"))}</span></button>`}
          ${o.check?`<button type="button" class="ord-act" ${o.check}="1">${ic("refresh-cw")}<span>${esc(t("models.check_short"))}</span></button>`:""}
          ${o.add==="plan"?`<button type="button" class="ord-act" data-addacc="${esc(p.id)}">${ic("user-plus")}<span>${esc(t("models.pacct_add"))}</span></button>`:""}
          ${o.add==="key"?`<button type="button" class="ord-act" data-addkey="${esc(p.id)}">${ic("plus")}<span>${esc(t("models.acct_add"))}</span></button>`:""}
          ${canDisc?`<button type="button" class="ord-act danger" data-disccard="${esc(p.id)}">${ic("log-out")}<span>${esc(t("models.disconnect"))}</span></button>`:""}
        </div>`;
};
const statusIc=(p,on)=> limitedAt[p.id]?ic("clock"):on?ic("circle-check"):"";
const provHead=(p,on,kindLabel,statusText,withInfo,ord)=> `
        <div class="prov-head${ord?" ord-head":""}">
          ${ordGrip(p,ord)}
          ${logoTile(p,on)}
          <div class="prov-info">
            <div class="prov-name">${esc(p.label)} <span class="prov-kind">${esc(kindTag(p))}</span>${withInfo?infoBtn():""}</div>
            <div class="prov-status ${limitedAt[p.id]&&ord?"rest":on?"on":""}">${statusIc(p,on)}<span>${statusIc(p,on)?String(statusText).replace(/^●\s*/,""):statusText}${ord?esc(ordStatus(p)):""}</span></div>
          </div>
          ${cardMenuBtn(p,ord)}
        </div>${ordChips(p,ord)}${limitLine(p,ord)}`;



const cliSetup=(p,ten)=>{
if(p.cli_found)return "";
if(p.tu_cai==="installing"){
return `<div class="prov-steps"><div>${ic("loader",{cls:"ic-spin"})} ${esc(t("models.cli_auto_installing",{ten}))}</div></div>`;
}
const head=p.tu_cai==="failed"?t("models.cli_auto_failed",{ten}):t("models.cli_install");
return `<div class="prov-steps"><div>${esc(head)}<br><code>${esc(p.cai_lenh||"")}</code></div></div>`;
};
const provCard=(p,ord)=>{
const on=p.configured;






const cliWarn=(ten)=>{
if(p.cli_found !==false)return "";
const signedIn=on&&p.kind==="oauth";

const firstKey=signedIn?"models.cliw_on"
:(p.auth_mode==="api_key"?"models.cliw_off_key":"models.cliw_off");
const how=p.docker
?`<div>${esc(t("models.cliw_docker"))}</div>`
:`<div>${esc(t("models.cliw_manual"))}</div>
             <div class="prov-cmd"><code>${esc(p.cai_lenh||"")}</code></div>
             <div>${esc(t(p.kind==="cli"?"models.cliw_after":"models.cliw_after_plain"))}</div>
             <details class="prov-help"><summary>${esc(t("models.cliw_help_q"))}</summary>
               <div>${esc(t("models.cliw_help",{env:p.cli_env||""}))}</div></details>`;
return `<div class="prov-note warn" id="cliWarn-${ten}">
            <div>${WARN_ICON} <b>${esc(t("models.cli_missing"))} <code>${ten}</code></b></div>
            <div>${esc(t(firstKey))}</div>
            ${how}
          </div>`;
};
if(p.kind==="oauth"){
const st=on
?t("models.st_connected")+ esc(acctLine(p.id,[p.plan]))+ " · " + p.models.length + " model"
:t("models.st_not_connected")+ " · " + p.models.length + " model";
return `${cardOpen(p,ord)}
          ${provHead(p,on,"Device code",st,false,ord)}
          ${cliWarn("codex")}
          ${on?planAccts(p,ord):""}
          ${ordActs(p,ord,{add:on&&ord&&multiPlan.indexOf(p.id)>=0?"plan":""})}
          <div class="prov-action" style="flex-wrap:wrap">
            ${on&&ord?"":on
?`<button class="gcard-btn ghost" data-oauth-disc="1">${esc(t("models.disconnect"))}</button>`
:`${acctNameField(p.id)}<button class="gcard-btn" data-oauth-login="1">${esc(t("models.login_gpt"))}</button>
                 <button class="gcard-btn ghost" data-oauth-browser="1">${esc(t("models.via_browser"))}</button>`}
            <span id="oauthMsg" class="gcard-meta" style="margin-left:10px;flex:1;min-width:220px"></span>
          </div>
        </div>`;
}
if(p.id==="grok-cli"){




const dn=p.dang_nhap||{};
const st=on
?t("models.st_logged_in")+ esc(acctLine(p.id,[p.account,p.plan]))+ " · " + p.models.length + " model"
:(p.cli_found?t("models.st_cli_no_login"):t("models.st_no_cli",{ten:"Grok Build CLI"}));
return `${cardOpen(p,ord)}
          ${provHead(p,on,"MCP/skill",st,true,ord)}
          ${infoBody(esc(t("models.grok_note")))}
          ${cliSetup(p,"Grok Build")}
          <div id="grokBox" class="prov-steps" style="display:none"></div>
          ${on?planAccts(p,ord):""}
          ${ordActs(p,ord,{check:"data-grokcheck",add:on&&multiPlan.indexOf(p.id)>=0?"plan":""})}
          <div class="prov-action" style="flex-wrap:wrap">
            ${on&&ord?"":on
?`<button class="gcard-btn ghost" data-grokcheck="1">${esc(t("qs.recheck"))}</button>
                 <button class="gcard-btn ghost" data-grokdisc="1">${esc(t("models.disconnect"))}</button>`
:`${acctNameField(p.id)}<button class="gcard-btn" data-groklogin="1">${esc(t("auth.submit"))}</button>
                 <button class="gcard-btn ghost" data-grokcheck="1">${esc(t("qs.recheck"))}</button>`}
            <span id="grokMsg" class="gcard-meta" style="margin-left:10px;flex:1;min-width:200px">${on?"":esc(p.auth_error||"")}</span>
          </div>
        </div>`;
}
if(p.id==="antigravity-cli"){








const dn=p.dang_nhap||{};
const off=!!p.javis_off;
const st=on
?t("models.st_logged_in")+ esc(acctNameTag(p.id))+(p.auth_method?" · " + esc(p.auth_method):"")
+ " · " + p.models.length + " model"
:off?t("models.agy_off")
:(p.cli_found?t("models.st_cli_no_login"):t("models.st_no_cli",{ten:"Antigravity CLI"}));
return `${cardOpen(p,ord)}
          ${provHead(p,on,"MCP/skill",st,true,ord)}
          ${infoBody(esc(t("models.agy_note")))}
          ${cliSetup(p,"Antigravity CLI")}
          ${on||off?"":`<div class="prov-steps">
            <div><b>${esc(t("models.agy_login"))}</b> <code>${esc(dn.dang_nhap||"agy")}</code>${dn.ghi_chu||dn.cuu_ho?infoBtn():""}</div>
            ${dn.ghi_chu||dn.cuu_ho?infoBody(esc(dn.ghi_chu||"")+(dn.cuu_ho?`<div>${esc(dn.cuu_ho)}</div>`:"")):""}
            <div>${esc(t("models.agy_done"))}</div>
          </div>`}
          ${off?`<div class="ord-offnote">${ic("info")}<span>${esc(t("models.agy_off_note"))}</span></div>`:""}
          ${on?planAccts(p,ord):""}
          ${ordActs(p,ord,{check:"data-agycheck",add:on&&multiPlan.indexOf(p.id)>=0?"plan":""})}
          <div class="prov-action" style="flex-wrap:wrap">
            ${off
?`<button class="gcard-btn" data-agyon="1">${ic("plug-zap")} ${esc(t("models.reconnect"))}</button>`
:on&&ord?"":`${on?"":acctNameField(p.id)}<button class="gcard-btn ghost" data-agycheck="1">${esc(t("qs.recheck"))}</button>
                 ${on?`<button class="gcard-btn ghost" data-agydisc="1">${esc(t("models.disconnect"))}</button>`:""}`}
            <span id="agyMsg" class="gcard-meta" style="margin-left:10px;flex:1;min-width:200px">${on||off?"":esc(p.auth_error||"")}</span>
          </div>
        </div>`;
}
if(p.kind==="cli"){



const byKey=p.auth_mode==="api_key";
return `${cardOpen(p,ord)}
          <div class="prov-head${ord?" ord-head":""}">
            ${ordGrip(p,ord)}
            ${logoTile(p,p.cli_found !==false)}
            <div class="prov-info">
              <div class="prov-name">${esc(p.label)} <span class="prov-kind">${esc(kindTag(p))}</span></div>
              <div class="prov-status" id="cliStatus">${esc(p.cli_found===false
?t("models.st_no_cli",{ten:"Claude Code"}):t("models.checking"))}</div>
            </div>
            ${cardMenuBtn(p,ord)}
          </div>${ordChips(p,ord)}${limitLine(p,ord)}
          ${cliWarn("claude")}
          <div id="cliAction"></div>
          <div class="prov-note" id="cliUpd"></div>
          <div class="prov-auth">
            <div class="prov-auth-title">${esc(t("models.auth_title"))}${infoBtn()}</div>
            ${p.auth_warning?`<div class="prov-auth-warn">${WARN_ICON} ${esc(t("models.auth_warn_short"))}</div>`:""}
            ${infoBody(`<div class="prov-auth-note">${esc(t("models.auth_note"))}</div>
              <div class="prov-auth-note"><b>${esc(t("models.auth_key"))}</b> ${esc(t("models.auth_key_d"))}</div>
              ${p.auth_warning?`<div class="prov-auth-warn">${WARN_ICON} ${esc(p.auth_warning)}</div>`:""}`)}
            <label class="prov-auth-opt"><input type="radio" name="claudeAuth" value="subscription" ${byKey?"":"checked"}>
              <span><b>${esc(t("models.auth_sub"))}</b> ${esc(t("models.auth_sub_d"))}</span></label>
            <label class="prov-auth-opt"><input type="radio" name="claudeAuth" value="api_key" ${byKey?"checked":""}>
              <span><b>${esc(t("models.auth_key"))}</b>
              ${p.auth_api_key_set?"":` <i>${esc(t("models.auth_key_none"))}</i>`}</span></label>
          </div>
          ${planAccts(p,ord)}
          ${ordActs(p,ord,{check:"data-cccheck",add:ord&&multiPlan.indexOf(p.id)>=0&&!byKey?"plan":""})}
        </div>`;
}
const masked=(m[KEYFIELD[p.id]]||"").slice(-4);


if(ord&&isGw(p.id)){
const gws=accts[p.id]||[];
const ready=gws.filter(g=> g.enabled&&!(g.resting_until > nowS));
const rows=gws.map((g)=>{
const cls=!g.enabled?"off":g.resting_until > nowS?"rest":"ready";
const st=cls==="off"?t("models.acct_off"):cls==="rest"
?t("models.acct_rest",{gio:new Date(g.resting_until*1000).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})})
:t("models.acct_ready");
const live=!!ready[0]&&ready[0].id===g.id&&R.chat_in_use===p.id;
return `<li class="ord-acct${g.enabled?"":" off"}${live?" inuse":""}" data-dnd="adv:${esc(p.id)}" data-id="${esc(g.id)}">
              <span class="ord-ai">${ic("key-round")}</span>
              <span class="ord-atxt"><span class="ord-aname">${esc(g.label)}</span>
                <span class="ord-ast ${cls}">${ic(ST_IC[cls])}${esc(g.host)}${g.key?" · " + esc(g.key):""} · ${esc(st)}</span></span>
              <span class="ord-actl"><button type="button" class="ord-ib" data-adv-menu="1" aria-haspopup="dialog" aria-label="${esc(t("models.acct_menu",{ten:g.label}))}">${ic("ellipsis")}</button></span>
            </li>`;
}).join("");
return `${cardOpen(p,ord)}
          ${provHead(p,on,"",esc(t("models.adv_status",{ok:ready.length,n:gws.length})),true,ord)}
          ${infoBody(esc(t("models.adv_note")))}
          <ol class="ord-accts" data-p="${esc(p.id)}">${rows}</ol>
          ${ordActs(p,ord,{add:"key"})}
        </div>`;
}
if(p.id==="openai-compat"){



return `${cardOpen(p,ord)}
          ${provHead(p,on,"MCP Javis",(on?t("models.st_connected"):t("models.st_not_connected"))+ " · " + p.models.length + " model",true,ord)}
          ${infoBody(esc(t("models.oc_note")))}
          <div class="prov-action" style="flex-wrap:wrap">
            <input class="js-input" id="ocLabel" spellcheck="false" style="flex:1 1 100%" placeholder="${esc(t("models.adv_label_ph"))}">
            <input class="js-input" id="ocBase" inputmode="url" spellcheck="false" style="flex:1 1 100%" value="${esc(m.openai_compat_base||"")}" placeholder="${esc(t("models.oc_base_ph"))}">
            <input class="js-input" id="ocModels" spellcheck="false" autocomplete="off" style="flex:1 1 100%;display:none" placeholder="${esc(t("models.adv_models_ph"))}">
            <input class="js-input" id="ocKey" type="password" style="flex:1" placeholder="${on&&masked?esc(t("models.key_change_ph",{duoi:masked})):esc(t("models.oc_key_ph"))}">
            <button class="gcard-btn" id="ocSave">${on?esc(t("common.save")):esc(t("models.connect"))}</button>
            ${on?`<button class="gcard-btn ghost" data-disc="${p.id}">${esc(t("models.disconnect"))}</button>`:""}
            <span id="ocMsg" class="gcard-meta" style="flex:1 1 100%"></span>
          </div>
        </div>`;
}
if(p.id==="anthropic-compat"){


const typed=(m.anthropic_compat_models||[]).join(", ");
return `${cardOpen(p,ord)}
          ${provHead(p,on,"MCP Javis",(on?t("models.st_connected"):t("models.st_not_connected"))+ " · " + p.models.length + " model",true,ord)}
          ${infoBody(esc(t("models.ac_note")))}
          <div class="prov-action" style="flex-wrap:wrap">
            <input class="js-input" id="acLabel" spellcheck="false" style="flex:1 1 100%" placeholder="${esc(t("models.adv_label_ph"))}">
            <input class="js-input" id="acBase" inputmode="url" spellcheck="false" style="flex:1 1 100%" value="${esc(m.anthropic_compat_base||"")}" placeholder="${esc(t("models.ac_base_ph"))}">
            <input class="js-input" id="acModels" list="acModelSug" spellcheck="false" autocomplete="off" style="flex:1 1 100%${typed?"":";display:none"}" value="${esc(typed)}" placeholder="${esc(t("models.ac_models_ph"))}">
            <datalist id="acModelSug"></datalist>
            <input class="js-input" id="acKey" type="password" style="flex:1" placeholder="${on&&masked?esc(t("models.key_change_ph",{duoi:masked})):esc(t("models.ac_key_ph"))}">
            <button class="gcard-btn" id="acSave">${on?esc(t("common.save")):esc(t("models.connect"))}</button>
            ${on?`<button class="gcard-btn ghost" data-disc="${p.id}">${esc(t("models.disconnect"))}</button>`:""}
            <span id="acMsg" class="gcard-meta" style="flex:1 1 100%"></span>
          </div>
        </div>`;
}
return `${cardOpen(p,ord)}
        ${provHead(p,on,p.kind==="cli"?"MCP/skill":"MCP Javis",(on?t("models.st_connected"):t("models.st_not_connected"))+ " · " + p.models.length + " model",false,ord)}
        ${ord&&multiKey.indexOf(p.id)>=0?acctList(p):p.needs_key
?`<div class="prov-action">${!on&&multiKey.indexOf(p.id)>=0?acctNameField(p.id):""}<input class="js-input" id="pk-${p.id}" type="password" placeholder="${on?esc(t("models.key_change_ph",{duoi:masked})):esc(t("models.key_ph"))}"><button class="gcard-btn" data-pk="${p.id}">${on?esc(t("models.key_change")):esc(t("models.connect"))}</button>${on&&!ord?`<button class="gcard-btn ghost" data-disc="${p.id}">${esc(t("models.disconnect"))}</button>`:""}</div>`
:`<div class="prov-note">${esc(t("models.no_key_note"))}</div>`}
        ${ordActs(p,ord,{add:ord&&multiKey.indexOf(p.id)>=0?"key":""})}
      </div>`;
};

const swapRow=(i)=> `<div class="ord-swap-row"><button type="button" class="ord-swap" data-swap="${i}" aria-label="${esc(t("models.ord_swap_aria",{a:connList[i - 1].label,b:connList[i].label}))}">${ORD_SWAP} ${esc(t("models.ord_swap"))}</button></div>`;
const bgName=bgCfg.model||defName(bgCfg.provider);

const bgAuto=!!bgCfg.auto;
const bgAutoSub=bgAuto?t("models.bg_auto_sub",{nha:bgP.label||bgCfg.provider,
nhe:bgCfg.light||defName(bgCfg.provider),giua:bgName}):"";
const useP=bgUse?(pById(bgUse.provider)||{}):{};
const bgLine=!bgUse?`<div class="aux-note warn">${WARN_ICON} ${esc(t("models.bg_none"))}</div>`
:bgUse.step !=="background"?`<div class="aux-note">${esc(t("models.bg_using",{bg:bgName,
dung:(useP.label||bgUse.provider)+ " · " +(bgUse.model||defName(bgUse.provider))}))}</div>`:"";
const moreHtml=offList.length?`<div class="cview-section${connList.length?"":" ord-first"}">
        ${connList.length?"":`<div class="prov-note warn">${WARN_ICON} ${esc(t("models.ord_empty"))}</div>`}
        <button type="button" class="ord-more" id="ordMore" aria-controls="ordOff" aria-expanded="${showOff?"true":"false"}">
          <span class="ord-stack">${offList.filter(p=> window.JavisProviderLogos&&window.JavisProviderLogos.has(p.id)).slice(0,3)
.map(p=> `<span class="prov-logo mini">${window.JavisProviderLogos.svg(p.id)}</span>`).join("")||`<span class="prov-logo mini ic-tile">${ic("plug")}</span>`}</span>
          <span class="ord-more-t"><b>${esc(t("models.connect_more"))}</b><span>${esc(offList.slice(0,4).map(p=> p.label).join(", ")
+(offList.length > 4?" " + t("models.connect_more_n",{n:offList.length - 4}):""))}</span></span>
          ${ic("chevron-down",{cls:"ord-more-c"})}
        </button>
        <div class="prov-list ord-off" id="ordOff" ${showOff?"":"hidden"}>${offList.map(p=> provCard(p,null)).join("")}</div>
      </div>`:"";
el.innerHTML=`
      ${connList.length?"":moreHtml}
      ${connList.length?`<div class="cview-section">
        <h3>◆ ${esc(t("models.h_order"))} <span style="opacity:.5">${esc(t("models.h_order_sub"))}</span>${infoBtn()}</h3>
        ${infoBody(esc(t("models.order_note")))}
        <div class="prov-list ord-list">${connList.map((p,i)=>(i?swapRow(i):"")+ provCard(p,{idx:i})).join("")}</div>
      </div>`:""}
      <div class="cview-section">
        <h3>◆ ${esc(t("models.h_aux"))} <span style="opacity:.5">${esc(t("models.h_aux_sub"))}</span>${infoBtn()}</h3>
        ${infoBody(esc(t("models.bg_note")))}
        <div class="gcard aux-card">
          <div class="aux-now">
            <span class="prov-logo ic-tile aux-ic">${ic("cpu")}</span>
            <div class="aux-now-txt">
              <div class="aux-now-model">${esc(bgAuto?t("models.bg_auto"):bgName)}</div>
              <div class="aux-now-prov">${esc(bgAuto?bgAutoSub:(bgP.label||bgCfg.provider))}</div>
            </div>
            <div class="aux-now-act ord-chips" data-p="__bg">
              ${effChip("__bg",bgCfg.reasoning)}
              <button type="button" class="gcard-btn" id="auxChange" aria-expanded="false">${esc(t("models.change_model"))}</button>
            </div>
          </div>
          ${order.indexOf(bgCfg.provider)< 0?`<div class="aux-note warn">${WARN_ICON} ${esc(t("models.bg_not_conn"))}</div>`:""}
          ${bgLine}
        </div>
      </div>
      ${connList.length?moreHtml:""}`;

bindOrderCards(el,{order,connList,offList,prof,accts,bgCfg,effName,multiKey,multiPlan,limited:limitedAt,
fast:m.fast===true,kindTag,
again:()=> renderModelsCloudTab(el)});


el.querySelectorAll('input[name="claudeAuth"]').forEach((r)=>{
r.onchange=async()=>{
if(!r.checked)return;
await saveSetting("model",{claude_auth:r.value});
renderModelsCloudTab(el);
};
});
el.querySelectorAll(".gcard-btn[data-pk]").forEach(b=>{
b.onclick=async()=>{
const pid=b.dataset.pk;
const inp=document.getElementById("pk-" + pid);
const val=(inp&&inp.value||"").trim();
const name=takeAcctName(el,pid);
if(name===null)return;
if(!val){if(inp)inp.focus();return;}
b.disabled=true;b.textContent=t("settings.saving");
await saveSetting("model",name?{[KEYFIELD[pid]]:val,key_label:name}:{[KEYFIELD[pid]]:val});
renderModelsCloudTab(el);
};
});
const ocSave=document.getElementById("ocSave");
if(ocSave)ocSave.onclick=async()=>{
const base=(document.getElementById("ocBase").value||"").trim();
const key=(document.getElementById("ocKey").value||"").trim();
const msg=document.getElementById("ocMsg");
if(!/^https?:\/\//i.test(base)){msg.textContent=t("models.oc_need_base");document.getElementById("ocBase").focus();return;}
ocSave.disabled=true;ocSave.textContent=t("settings.checking");


let r;
const lab=((document.getElementById("ocLabel")||{}).value||"").trim();
const models=((document.getElementById("ocModels")||{}).value||"").trim();
try{r=await postJson("/provider/openai-compat/connect",{base:base,key:key,models:models,label:lab},60000);}catch(e){r={ok:false,error:String(e)};}
if(!r||!r.ok){
ocSave.disabled=false;ocSave.textContent=t("models.connect");
msg.innerHTML=WARN_ICON + " " + esc((r&&r.error)||t("app.err_cap"));
if(r&&r.need_models){
const box=document.getElementById("ocModels");
if(box){box.style.display="";box.focus();}
}
return;
}
forgetModelLists();
await freshSettings();
renderModelsCloudTab(el);
};
const acSave=document.getElementById("acSave");
if(acSave)acSave.onclick=async()=>{
const base=(document.getElementById("acBase").value||"").trim();
const key=(document.getElementById("acKey").value||"").trim();
const models=(document.getElementById("acModels").value||"").trim();
const msg=document.getElementById("acMsg");
if(!/^https?:\/\//i.test(base)){msg.textContent=t("models.oc_need_base");document.getElementById("acBase").focus();return;}
acSave.disabled=true;acSave.textContent=t("settings.checking");

let r;
const lab=((document.getElementById("acLabel")||{}).value||"").trim();
try{r=await postJson("/provider/anthropic-compat/connect",{base:base,key:key,models:models,label:lab},60000);}catch(e){r={ok:false,error:String(e)};}
if(!r||!r.ok){
acSave.disabled=false;acSave.textContent=t("models.connect");
msg.innerHTML=WARN_ICON + " " + esc((r&&r.error)||t("app.err_cap"));


if(r&&r.need_models){
const box=document.getElementById("acModels"),dl=document.getElementById("acModelSug");
if(dl)dl.innerHTML=(r.suggest||[]).map(x=> `<option value="${esc(x)}"></option>`).join("");
if(box){box.style.display="";box.focus();}
}
return;
}
forgetModelLists();
await freshSettings();
renderModelsCloudTab(el);
};
el.querySelectorAll(".gcard-btn[data-disc]").forEach(b=>{
b.onclick=async()=>{
b.disabled=true;b.textContent=t("models.disconnecting");
await saveSetting("model",{clear_key:b.dataset.disc});
renderModelsCloudTab(el);
};
});
const ol=el.querySelector("[data-oauth-login]");

const named=(pid,go)=> async()=>{
const name=takeAcctName(el,pid);
if(name===null)return;
try{await savePlanName(pid,name);}catch(e){}
go();
};
if(ol)ol.onclick=named("openai-oauth",()=> startOauthLogin(el));
const ob=el.querySelector("[data-oauth-browser]");
if(ob)ob.onclick=named("openai-oauth",()=> startOauthBrowser(el));
const agk=el.querySelector("[data-agycheck]");
if(agk)agk.onclick=async()=>{
const msg=el.querySelector("#agyMsg");

const name=takeAcctName(el,"antigravity-cli");
if(name===null)return;
try{await savePlanName("antigravity-cli",name);}catch(e){}
agk.disabled=true;const cu2=agk.textContent;agk.textContent=t("models.trying");
if(msg)msg.textContent=t("models.testing");
let r=null;


const _br=window.currentBrainPath?currentBrainPath():"brain";
try{r=await(await fetch(`/antigravity/check?brain=${encodeURIComponent(_br)}`,
{method:"POST"})).json();}
catch(e){r={ok:false,error:t("common.net_err")};}
agk.disabled=false;agk.textContent=cu2;



const mcpTxt=(r&&r.mcp)
?(r.mcp.ok?" · " + esc(t("models.mcp_ok"))
:(r.mcp.hub_bat===false?" · " + esc(t("models.mcp_off"))
:" · <b>" + esc(t("models.mcp_fail"))+ "</b>"))
:"";
if(r&&r.ok){
if(msg)msg.innerHTML=OK_ICON + " " + esc(t("models.works"))+ mcpTxt;
_daHoiModel.delete("antigravity-cli");
setTimeout(()=> renderModelsCloudTab(el),700);
}else if(msg)msg.innerHTML=Icons.warn((r&&r.error)||t("models.not_works"))+ mcpTxt;
};
const agd=el.querySelector("[data-agydisc]");
if(agd)agd.onclick=()=> disconnectCard(el,"antigravity-cli",agd);
const agon=el.querySelector("[data-agyon]");
if(agon)agon.onclick=async()=>{
const msg=el.querySelector("#agyMsg");
agon.disabled=true;agon.textContent=t("models.trying");
let r=null;
try{r=await(await fetch("/antigravity/reconnect",{method:"POST"})).json();}
catch(e){r={ok:false,error:t("common.net_err")};}
_daHoiModel.delete("antigravity-cli");
if(r&&r.connected){renderModelsCloudTab(el);return;}
agon.disabled=false;agon.textContent=t("models.reconnect");
if(msg)msg.innerHTML=Icons.warn((r&&r.error)||t("models.not_works"));
setTimeout(()=> renderModelsCloudTab(el),1500);
};

const gkl=el.querySelector("[data-groklogin]");
if(gkl)gkl.onclick=async()=>{
const msg=el.querySelector("#grokMsg"),box=el.querySelector("#grokBox");
const name=takeAcctName(el,"grok-cli");
if(name===null)return;
try{await savePlanName("grok-cli",name);}catch(e){}
gkl.disabled=true;const cu=gkl.textContent;gkl.textContent=t("models.opening");
if(msg)msg.textContent=t("models.grok_ask");
let r=null;
try{r=await(await fetch("/grok/login-start",{method:"POST"})).json();}
catch(e){r={ok:false,error:t("common.net_err")};}
gkl.disabled=false;gkl.textContent=cu;
if(!r||!r.ok){if(msg)msg.innerHTML=Icons.warn((r&&r.error)||t("models.cant_open"));return;}
if(r.xong){renderModelsCloudTab(el);return;}


if(box){
box.style.display="";
box.innerHTML=`<div>${esc(t("models.grok_open"))}<br><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.url)}</a></div>`
+(r.code?`<div>${esc(t("models.grok_code"))} <code>${esc(r.code)}</code></div>`:"")
+ `<div>${esc(t("models.grok_back"))}</div>`;
}
if(msg)msg.textContent=t("models.wait_browser");



const veLog=(d,xong)=>{
if(!box||!d||!d.nhat_ky||!d.nhat_ky.length)return;
const dong=d.nhat_ky.filter(x=> !/^\[/.test(x));
const cuoi=dong.length?dong[dong.length - 1]:"";
let h=box.querySelector("#grokLog");
if(!h){
h=document.createElement("div");
h.id="grokLog";h.className="gcard-meta";h.style.marginTop="6px";
box.appendChild(h);
}
h.innerHTML=xong
?`${esc(t("models.grok_log"))}<br><code style="white-space:pre-wrap">${esc(d.nhat_ky.slice(-8).join("\n"))}</code>`
:(cuoi?`Grok CLI: <code>${esc(cuoi.slice(0,160))}</code>`:"");
};


const han=Date.now()+ 300000;
const quay=async()=>{
let d=null;
try{d=await(await fetch("/grok/login-poll")).json();}catch(e){}
if(d&&d.connected){_daHoiModel.delete("grok-cli");renderModelsCloudTab(el);return;}
if(Date.now()> han){
if(msg)msg.innerHTML=Icons.warn(t("models.timeout_login"));
veLog(d,true);
return;
}
if(d&&!d.dang_cho){
if(msg)msg.innerHTML=Icons.warn(d.error||t("models.login_incomplete"));
veLog(d,true);
return;
}
veLog(d,false);
setTimeout(quay,2000);
};
setTimeout(quay,2000);
};
const gkd=el.querySelector("[data-grokdisc]");
if(gkd)gkd.onclick=async()=>{
gkd.disabled=true;gkd.textContent=t("models.disconnecting");
try{await fetch("/grok/logout",{method:"POST"});}catch(e){}
_daHoiModel.delete("grok-cli");
renderModelsCloudTab(el);
};
const gkc=el.querySelector("[data-grokcheck]");
if(gkc)gkc.onclick=async()=>{
const msg=el.querySelector("#grokMsg");
gkc.disabled=true;const cu3=gkc.textContent;gkc.textContent=t("models.trying");
if(msg)msg.textContent=t("models.testing");
let r=null;


const _br2=window.currentBrainPath?currentBrainPath():"brain";
try{r=await(await fetch(`/grok/check?brain=${encodeURIComponent(_br2)}`,
{method:"POST"})).json();}
catch(e){r={ok:false,error:t("common.net_err")};}
gkc.disabled=false;gkc.textContent=cu3;


const mcpTxt2=(r&&r.mcp)
?(r.mcp.co_javis?" · " + esc(t("models.mcp_ok"))
:(r.mcp.hub_bat===false?" · " + esc(t("models.mcp_off"))
:" · <b>" + esc(t("models.mcp_fail"))+ "</b>"))
:"";
if(r&&r.ok){
if(msg)msg.innerHTML=OK_ICON + " " + esc(t("models.works"))+ mcpTxt2;
_daHoiModel.delete("grok-cli");
setTimeout(()=> renderModelsCloudTab(el),700);
}else if(msg){
msg.innerHTML=Icons.warn((r&&r.error)||t("models.not_works"))+ mcpTxt2;


const cd=r&&r.chan_doan,box2=el.querySelector("#grokBox");
if(cd&&box2){
box2.style.display="";
const fs=(cd.files||[]).map(x=> x.ten).join(", ")||t("models.diag_empty");
box2.innerHTML=`<div class="gcard-meta">${esc(t("models.diag_intro"))}<br>`
+ `binary <code>${esc(cd.cli_path||t("models.diag_missing"))}</code><br>`
+ `${esc(t("models.diag_dir"))} <code>${esc(cd.home||"")}</code> - ${esc(cd.home_ton_tai?t("models.diag_yes"):t("models.diag_no_have"))}<br>`
+ `${esc(t("models.diag_files"))} <code>${esc(fs)}</code><br>`
+ `${esc(t("models.diag_token"))} <b>${esc(cd.co_token?t("models.diag_yes"):t("models.diag_no"))}</b>`
+(cd.khoa_cap_cao&&cd.khoa_cap_cao.length
?`<br>${esc(t("models.diag_keys"))} <code>${esc(cd.khoa_cap_cao.slice(0,20).join(", "))}</code>`:"")
+(cd.nhat_ky&&cd.nhat_ky.length
?`<br>${esc(t("models.diag_last"))}<br><code style="white-space:pre-wrap">${esc(cd.nhat_ky.slice(-8).join("\n"))}</code>`:"")
+ `</div>`;
}
}
};
const od=el.querySelector("[data-oauth-disc]");
if(od)od.onclick=async()=>{
od.disabled=true;od.textContent=t("models.disconnecting");
try{await fetch("/oauth/openai/disconnect",{method:"POST"});}catch(e){}
_daHoiModel.delete("openai-oauth");
renderModelsCloudTab(el);
};
refreshClaudeCard(el);
hoiModelConNo(el,provList);
}








const _daHoiModel=new Set();
async function hoiModelConNo(el,provList){
const rong=(provList||[]).filter(p=> p.configured&&!(p.models||[]).length
&&!_daHoiModel.has(p.id));
if(!rong.length)return;
let coThem=false;
for(const p of rong){
_daHoiModel.add(p.id);
try{
const r=await(await fetch("/provider/models?provider=" + encodeURIComponent(p.id)+ "&refresh=1")).json();

if(r&&r.live&&r.models&&r.models.length)coThem=true;
else if(r&&r.error){
const box=el.querySelector("#oauthMsg");
if(box&&p.kind==="oauth"&&!box.textContent.trim())box.innerHTML=Icons.warn(r.error);
}
}catch(e){}
}
if(coThem&&el.isConnected)renderModelsCloudTab(el);
}





let MODEL_DEFAULTS={};


let ACCT_NAMES={};
let ACCT_ITEMS={};
let ACCT_KEYED={};
const acctNameField=(pid)=> `<input class="js-input prov-acname" data-acname="${esc(pid)}" maxlength="60" autocomplete="off"
    spellcheck="false" placeholder="${esc(t("models.acname_ph"))}" value="${esc(ACCT_NAMES[pid]||"")}">`;

function takeAcctName(el,pid){
const inp=el.querySelector(`[data-acname="${pid}"]`);
if(!inp)return "";
const v=inp.value.trim();
if(!v){
inp.classList.add("need");
inp.placeholder=t("models.acname_need");
inp.focus();
return null;
}
inp.classList.remove("need");
return v;
}
async function savePlanName(pid,name){
if(!name||name===ACCT_NAMES[pid])return;
const items=(ACCT_ITEMS[pid]&&ACCT_ITEMS[pid].length?ACCT_ITEMS[pid]:[{id:"main",label:"",enabled:true}])
.map(a=>({id:a.id,label:a.id==="main"?name:(a.label||""),enabled:a.enabled !==false}));
ACCT_NAMES[pid]=name;
await saveSetting("model",{accounts:{provider:pid,items:items}});
}

const acctNameTag=(pid)=> ACCT_NAMES[pid]?" · " + ACCT_NAMES[pid]:"";



const acctInUse=(pid)=>{
const nowS=Date.now() / 1000;
const l=ACCT_KEYED[pid]?[]:(ACCT_ITEMS[pid]||[]);
const cur=l.length > 1?l.find(a=> a.enabled&&a.signed_in&&!(a.resting_until > nowS)):null;
return cur&&!(cur.main||cur.id==="main")?cur:null;
};

const acctLine=(pid,own)=>{
const cur=acctInUse(pid);
if(!cur)return acctNameTag(pid)+(own||[]).filter(Boolean).map(x=> " · " + x).join("");
const no=(ACCT_ITEMS[pid]||[]).indexOf(cur)+ 1;
return[cur.label||t("models.pacct_n",{n:no}),cur.email,cur.plan].filter(Boolean).map(x=> " · " + x).join("");
};

const PLAN_CLI=["anthropic-cli","openai-oauth","grok-cli","antigravity-cli"];
const defName=(pid)=> MODEL_DEFAULTS[pid]?t("models.mp_default_is",{m:MODEL_DEFAULTS[pid]})
:PLAN_CLI.indexOf(pid)>=0?t("models.mp_default_cli"):t("models.mp_default");

function bindOrderCards(el,c){
const MO=window.JavisModelsOrder;
const save=async(patch)=>{await saveSetting("model",patch);c.again();};
const items=(pid)=>(c.accts[pid]||[]).map(a=>({id:a.id,label:a.label,enabled:!!a.enabled}));

const saveAcc=(pid,list,removed)=> save({accounts:{provider:pid,items:list,removed:removed||[]}});

el.querySelectorAll(".ord-swap[data-swap]").forEach(b=> b.onclick=()=>{
b.disabled=true;
save({order:MO.swapAt(c.order,Number(b.dataset.swap))});
});
MO.bindDrag(el,{onDrop:(key,from,to)=>{
if(key==="prov")save({order:MO.move(c.order,from,to)});
else if(key.indexOf("acct:")===0)saveAcc(key.slice(5),MO.move(items(key.slice(5)),from,to));
else if(key.indexOf("pacct:")===0)saveAcc(key.slice(6),MO.move(items(key.slice(6)),from,to));
else if(key.indexOf("adv:")===0)save({adv_keys:{provider:key.slice(4),items:MO.move(items(key.slice(4)),from,to)}});
}});







let openPop=null;
const closePop=()=>{
if(!openPop)return;
const o=openPop;
openPop=null;
if(o.slider)o.slider.destroy();
if(o.onClose)o.onClose();
o.el.remove();
if(o.back)o.back.remove();
if(o.btn)o.btn.setAttribute("aria-expanded","false");
};

const phone=()=> window.matchMedia("(max-width: 600px)").matches;
const shell=(wrap,cls,title,sub,logo)=>{
const back=document.createElement("div");
back.className="ord-sheet-back";
const pop=document.createElement("div");
pop.className="ord-pop ord-sheet " + cls;
pop.setAttribute("aria-modal","true");
pop.innerHTML=`<div class="ord-sheet-grab" aria-hidden="true"></div>
        <div class="ord-sheet-head">${logo||""}<b>${esc(title)}${sub?`<small>${esc(sub)}</small>`:""}</b>
          <button type="button" class="ord-sheet-x" aria-label="${esc(t("common.close"))}">${X_ICON}</button></div>
        <div class="ord-sheet-body"></div>`;
document.body.appendChild(back);
document.body.appendChild(pop);
pop.querySelector(".ord-sheet-x").onclick=()=> closePop();
return{pop:pop,body:pop.querySelector(".ord-sheet-body"),sheet:true,back:back};
};
el._ordClose=closePop;


MO._closeOwner=el;
if(!MO._closeBound){
MO._closeBound=true;
document.addEventListener("pointerdown",(e)=>{
const o=MO._closeOwner;
if(o&&o._ordClose&&!(e.target.closest&&e.target.closest(".ord-chips, .ord-pop")))o._ordClose();
},true);
document.addEventListener("keydown",(e)=>{const o=MO._closeOwner;if(e.key==="Escape"&&o&&o._ordClose)o._ordClose();});
}
const opened=(btn,sh,slider,onClose)=>{
openPop={el:sh.pop,btn:btn||null,slider:slider||null,back:sh.back||null,onClose:onClose||null};
if(btn)btn.setAttribute("aria-expanded","true");
};
const cardOf=(pid)=> c.connList.concat(c.offList||[]).find(p=> p.id===pid)||{id:pid,label:pid};
const logoOf=(pid)=>{
const L=window.JavisProviderLogos,s=L?L.svg(pid):"";
return `<span class="prov-logo sm${s?"":" ic-tile"}">${s||ic("key-round")}</span>`;
};


const menuSheet=(btn,title,groups,sub,logo)=>{
closePop();
const sh=shell(null,"ord-msheet",title,sub,logo);
sh.pop.setAttribute("role","dialog");
sh.pop.setAttribute("aria-label",title);
const flat=[];
sh.body.innerHTML=groups.map(g=>(g||[]).filter(Boolean)).filter(g=> g.length).map(g=> `<div class="ord-mgrp">${g.map(m=>{
flat.push(m);
return `<button type="button" class="ord-mi${m.danger?" danger":""}${m.tone?" " + m.tone:""}" data-mi="${flat.length - 1}"${m.sel?' aria-current="true"':""}><span class="ord-mic">${ic(m.ic)}</span><span class="ord-mt">${esc(m.label)}${m.sub?`<span class="ord-ms">${esc(m.sub)}</span>`:""}</span></button>`;
}).join("")}</div>`).join("");
sh.body.onclick=(e)=>{
const b=e.target.closest(".ord-mi[data-mi]");
if(!b)return;
const m=flat[Number(b.dataset.mi)];
if(m.sel)return;
closePop();
m.run();
};
opened(btn,sh);
return sh;
};

const confirmSheet=(btn,title,text,okLabel,okIcon,run)=>{
closePop();
const sh=shell(null,"ord-msheet",title);
sh.pop.setAttribute("role","alertdialog");
sh.pop.setAttribute("aria-label",title);
sh.body.innerHTML=`<p class="ord-cq">${esc(text)}</p>
        <div class="ord-btns"><button type="button" class="ord-btn" data-cf="no">${esc(t("models.keep"))}</button>
          <button type="button" class="ord-btn red" data-cf="yes">${ic(okIcon)}${esc(okLabel)}</button></div>`;
sh.body.onclick=(e)=>{
const b=e.target.closest("[data-cf]");
if(!b)return;
closePop();
if(b.dataset.cf==="yes")run();
};
opened(btn,sh);
};


const formSheet=(btn,title,sub,fields,okLabel,onSave,note)=>{
closePop();
const sh=shell(null,"ord-msheet",title,sub);
sh.pop.setAttribute("role","dialog");
sh.pop.setAttribute("aria-label",title);
sh.body.innerHTML=`<div class="ord-sform">${fields.map(x=> `<input class="js-input" data-f="${x.f}"${x.type?` type="${x.type}" autocomplete="off"`:""}${x.mode?` inputmode="${x.mode}" spellcheck="false"`:""} placeholder="${esc(x.ph)}" value="${esc(x.value||"")}">`).join("")}
        ${note?`<div class="ord-offnote">${ic("info")}<span>${esc(note)}</span></div>`:""}
        <div class="ord-sfmsg gcard-meta"></div>
        <div class="ord-btns"><button type="button" class="ord-btn" data-sf="cancel">${esc(t("common.cancel"))}</button>
          <button type="button" class="ord-btn pri" data-sf="save">${ic("check")}${esc(okLabel)}</button></div></div>`;
const box=(f)=> sh.body.querySelector(`[data-f="${f}"]`);
const val=(f)=>((box(f)||{}).value||"").trim();
sh.body.onclick=async(e)=>{
const b=e.target.closest("[data-sf]");
if(!b)return;
if(b.dataset.sf==="cancel"){closePop();return;}
b.disabled=true;
const err=await onSave(val,box);
if(err){
b.disabled=false;
if(err !==true)sh.body.querySelector(".ord-sfmsg").innerHTML=WARN_ICON + " " + esc(err);
return;
}
closePop();
};
opened(btn,sh);
if(!phone()){const f=sh.body.querySelector("input");if(f)f.focus();}
return sh;
};
const need=(box,f)=>{const x=box(f);if(x)x.focus();return true;};


const addKeySheet=(btn,pid)=> formSheet(btn,t("models.acct_add"),cardOf(pid).label,[
{f:"label",ph:t("models.acct_label_ph")},
{f:"key",ph:t("models.acct_key_ph"),type:"password"},
],t("common.save"),(v,box)=>{
if(!v("key"))return need(box,"key");
const l=items(pid);
l.push({label:v("label")||t("models.acct_n",{n:l.length + 1}),enabled:true,key:v("key")});
saveAcc(pid,l);
},t("models.acct_add_note"));
el.querySelectorAll("[data-addkey]").forEach(b=> b.onclick=()=>(isGw(b.dataset.addkey)
?advSheet(b,null,b.dataset.addkey):addKeySheet(b,b.dataset.addkey)));




const advSheet=(btn,g,ADV)=> formSheet(btn,t(g?"models.adv_edit":"models.acct_add"),g?g.label:cardOf(ADV).label,[
{f:"label",ph:t("models.adv_label_ph"),value:g?g.label:""},
{f:"base",ph:t(GW_TEXT[ADV].base),mode:"url",value:g?g.base:""},
{f:"key",ph:g&&g.key?t("models.key_change_ph",{duoi:g.key.slice(-4)}):t(GW_TEXT[ADV].key),type:"password"},
{f:"models",ph:t("models.adv_models_ph"),value:g?(g.models||[]).join(", "):""},
],t(g?"common.save":"models.connect"),async(v,box)=>{
if(!/^https?:\/\//i.test(v("base"))){box("base").focus();return t("models.oc_need_base");}
if(!g&&GW_TEXT[ADV].needKey&&!v("key"))return need(box,"key");
let r;
try{
r=await postJson("/provider/" + ADV + "/connect",{id:g?g.id:"",add:!g,label:v("label"),
base:v("base"),key:v("key"),models:v("models")},60000);
}catch(e){r={ok:false,error:String(e)};}
if(!r||!r.ok){
if(r&&r.need_models)box("models").focus();
return(r&&r.error)||t("app.err_cap");
}
forgetModelLists();
setTimeout(c.again,0);
},t(GW_TEXT[ADV].add));
el.querySelectorAll('.ord-acct[data-dnd^="adv:"]').forEach(li=>{
const id=li.dataset.id,ADV=li.dataset.dnd.slice(4);
const idx=()=> items(ADV).findIndex(a=> a.id===id);
li.querySelector("[data-adv-menu]").onclick=(ev)=>{
const btn=ev.currentTarget,g=(c.accts[ADV]||[]).find(x=> x.id===id)||{};
const i=idx(),n=items(ADV).length;
const saveAdv=(list,removed)=> save({adv_keys:{provider:ADV,items:list,removed:removed||[]}});
menuSheet(btn,g.label||id,[[
{ic:g.enabled?"pause":"play",label:t(g.enabled?"models.acct_disable":"models.acct_enable"),
sub:g.enabled?t("models.acct_disable_d"):"",run:()=>{
const l=items(ADV);
l[idx()].enabled=!l[idx()].enabled;
saveAdv(l);
}},
{ic:"pencil",label:t("models.adv_edit"),sub:t("models.adv_edit_d"),run:()=> advSheet(btn,g,ADV)},
i > 0&&{ic:"arrow-up",label:t("models.move_up"),run:()=> saveAdv(MO.move(items(ADV),idx(),idx()- 1))},
i < n - 1&&{ic:"arrow-down",label:t("models.move_down"),run:()=> saveAdv(MO.move(items(ADV),idx(),idx()+ 1))},
],[
{ic:"trash-2",label:t("models.acct_rm"),danger:true,run:()=> confirmSheet(btn,t("models.rm_t",{ten:g.label}),
t(n > 1?"models.acct_rm_q":"models.acct_rm_last_q",{ten:g.label}),t("models.acct_rm"),"trash-2",()=>{
if(n > 1){const l=items(ADV);l.splice(idx(),1);saveAdv(l,[id]);}
else disconnectCard(el,ADV,null,cardOf(ADV).label,true);
})},
]],g.host);
};
});
el.querySelectorAll('.ord-acct[data-dnd^="acct:"]').forEach(li=>{
const pid=li.dataset.dnd.slice(5),id=li.dataset.id;
const idx=()=> items(pid).findIndex(a=> a.id===id);
li.querySelector("[data-acct-menu]").onclick=(ev)=>{
const btn=ev.currentTarget,a=items(pid)[idx()]||{},i=idx(),n=items(pid).length;
const name=a.label||t("models.acct_n",{n:i + 1});
menuSheet(btn,name,[[
{ic:a.enabled?"pause":"play",label:t(a.enabled?"models.acct_disable":"models.acct_enable"),
sub:a.enabled?t("models.acct_disable_d"):"",run:()=>{
const l=items(pid);
l[idx()].enabled=!l[idx()].enabled;
saveAcc(pid,l);
}},
{ic:"pencil",label:t("models.acct_rename"),run:()=> formSheet(btn,t("models.acct_rename"),name,
[{f:"label",ph:t("models.acct_label_ph"),value:a.label}],t("common.save"),(v,box)=>{
if(!v("label"))return need(box,"label");
const l=items(pid);
l[idx()].label=v("label");
saveAcc(pid,l);
})},
{ic:"key-round",label:t("models.acct_rekey"),sub:t("models.acct_rekey_d"),run:()=> formSheet(btn,
t("models.acct_rekey"),name,[{f:"key",ph:t("models.acct_key_ph"),type:"password"}],t("common.save"),(v,box)=>{
if(!v("key"))return need(box,"key");
const l=items(pid);
l[idx()].key=v("key");
saveAcc(pid,l);
})},
i > 0&&{ic:"arrow-up",label:t("models.move_up"),run:()=> saveAcc(pid,MO.move(items(pid),idx(),idx()- 1))},
i < n - 1&&{ic:"arrow-down",label:t("models.move_down"),run:()=> saveAcc(pid,MO.move(items(pid),idx(),idx()+ 1))},
],[
{ic:"trash-2",label:t("models.acct_rm"),danger:true,run:()=> confirmSheet(btn,t("models.rm_t",{ten:name}),
t(n > 1?"models.acct_rm_q":"models.acct_rm_last_q",{ten:name}),t("models.acct_rm"),"trash-2",()=>{
const l=items(pid);
l.splice(idx(),1);
saveAcc(pid,l);
})},
]],cardOf(pid).label);
};
});



const needLabel=(box)=>{
const inp=box.querySelector('[data-f="label"]');
if(!inp||inp.value.trim())return true;
inp.classList.add("need");
inp.placeholder=t("models.acname_need");
inp.focus();
return false;
};

const renamePlan=(btn,pid,id,name,label)=> formSheet(btn,t("models.acct_rename"),name,
[{f:"label",ph:t("models.pacct_label_ph"),value:label||""}],t("common.save"),(v,box)=>{
if(!v("label"))return need(box,"label");
const l=items(pid),x=l.find(a=> a.id===id);
if(x)x.label=v("label");
saveAcc(pid,l);
});
async function planLogin(pid,box){
const msg=box.querySelector(".ord-addmsg"),step=box.querySelector(".ord-pstep");
const go=box.querySelector("[data-pacct-go]");

const done=()=>{delete box.dataset.acc;closePop();c.again();};
if(!box.dataset.re&&!needLabel(box))return;
go.disabled=true;
msg.textContent=t("models.opening");
let r;
try{
r=await postJson("/plan-accounts/login-start",{provider:pid,account_id:box.dataset.re||"",
label:box.querySelector('[data-f="label"]').value.trim()},60000);
}catch(e){r={ok:false,error:String(e)};}
go.disabled=false;
msg.textContent="";
if(!r||!r.ok){msg.innerHTML=WARN_ICON + " " + esc((r&&r.error)||t("app.err_cap"));return;}
if(r.connected){done();return;}
box.dataset.acc=r.account_id;
go.hidden=true;
step.innerHTML=`<div>${esc(t("models.pacct_open"))}</div>
        <div class="ord-plink"><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.url)}</a></div>`
+(r.code?`<div>${esc(t("models.pacct_code"))} <code class="ord-pcode">${esc(r.code)}</code></div>`:"")
+(r.needs_code
?`<div class="prov-action" style="margin-top:0"><input class="js-input" data-f="code" autocomplete="off" placeholder="${esc(t("models.pacct_paste"))}">
              <button type="button" class="gcard-btn" data-pacct-code="1">${esc(t("models.pacct_confirm"))}</button></div>`
:`<div class="gcard-meta">${ic("loader",{cls:"ic-spin"})} ${esc(t("models.pacct_wait"))}</div>`);
if(r.needs_code){
const btn=step.querySelector("[data-pacct-code]");
btn.onclick=async()=>{
const code=step.querySelector('[data-f="code"]').value.trim();
if(!code){step.querySelector('[data-f="code"]').focus();return;}
btn.disabled=true;
let d;
try{d=await postJson("/plan-accounts/login-code",{provider:pid,account_id:r.account_id,code:code},60000);}
catch(e){d={ok:false,error:String(e)};}
btn.disabled=false;
if(d&&d.ok){done();return;}
msg.innerHTML=WARN_ICON + " " + esc((d&&d.error)||t("app.err_cap"));
};
return;
}

const han=Date.now()+ 15*60*1000;
const tick=async()=>{
if(!box.isConnected||box.dataset.acc !==r.account_id)return;
let d=null;
try{
d=await(await fetch("/plan-accounts/login-poll?provider=" + encodeURIComponent(pid)
+ "&account_id=" + encodeURIComponent(r.account_id))).json();
}catch(e){}
if(d&&d.connected){done();return;}
if(d&&d.ok===false&&d.error){msg.innerHTML=WARN_ICON + " " + esc(d.error);return;}
if(Date.now()< han)setTimeout(tick,3000);
else msg.innerHTML=WARN_ICON + " " + esc(t("models.timeout_login"));
};
setTimeout(tick,3000);
}

const planSheet=(btn,pid,reId,reLabel)=>{
if(pid==="antigravity-cli")return agySheet(btn,reId,reLabel);
closePop();
const sh=shell(null,"ord-msheet",t(reId?"models.pacct_relogin":"models.pacct_add"),cardOf(pid).label,logoOf(pid));
sh.pop.setAttribute("role","dialog");
sh.body.innerHTML=`<div class="ord-addbox ord-sform" data-pacct-box="${esc(pid)}">
          <input class="js-input" data-f="label" placeholder="${esc(t("models.pacct_label_ph"))}" value="${esc(reLabel||"")}">
          <div class="ord-offnote">${ic("info")}<span>${esc(t("models.pacct_warn"))} ${esc(t("models.pacct_warn2"))}</span></div>
          <div class="ord-pstep"></div>
          <span class="gcard-meta ord-addmsg"></span>
          <div class="ord-btns"><button type="button" class="ord-btn" data-pacct-cancel="1">${esc(t("common.cancel"))}</button>
            <button type="button" class="ord-btn pri" data-pacct-go="${esc(pid)}">${ic("external-link")}${esc(t("models.pacct_get_link"))}</button></div>
        </div>`;
const box=sh.body.querySelector(".ord-addbox");
if(reId)box.dataset.re=reId;
box.querySelector("[data-pacct-go]").onclick=()=> planLogin(pid,box);
box.querySelector("[data-pacct-cancel]").onclick=()=> closePop();
opened(btn,sh,null,()=>{
if(box.dataset.acc)postJson("/plan-accounts/login-cancel",{provider:pid,account_id:box.dataset.acc}).catch(()=>{});
});
if(reId)planLogin(pid,box);
};



const agySheet=(btn,reId,reLabel)=>{
const pid="antigravity-cli";
closePop();
const sh=shell(null,"ord-msheet",t(reId?"models.pacct_relogin":"models.agy_acc_add"),cardOf(pid).label,logoOf(pid));
sh.pop.setAttribute("role","dialog");
sh.body.innerHTML=`<div class="ord-addbox ord-sform" data-pacct-box="${pid}">
          <input class="js-input" data-f="label" placeholder="${esc(t("models.agy_acc_label_ph"))}" value="${esc(reLabel||"")}">
          <div class="ord-mgrp ord-steps">
            <div class="ord-mi"><span class="ord-mic">${ic("terminal")}</span><span class="ord-mt">${esc(t("models.agy_step1"))}<span class="ord-ms">${esc(t("models.agy_step1_d"))}</span></span></div>
            <div class="ord-mi"><span class="ord-mic">${ic("log-in")}</span><span class="ord-mt">${esc(t("models.agy_step2"))}<span class="ord-ms">${esc(t("models.agy_step2_d"))}</span></span></div>
            <div class="ord-mi"><span class="ord-mic">${ic("circle-check")}</span><span class="ord-mt">${esc(t("models.agy_step3"))}<span class="ord-ms">${esc(t("models.agy_step3_d"))}</span></span></div>
          </div>
          <div class="ord-pstep"></div>
          <div class="ord-offnote">${ic("info")}<span>${esc(t("models.agy_acc_note"))}</span></div>
          <span class="gcard-meta ord-addmsg"></span>
          <div class="ord-btns"><button type="button" class="ord-btn" data-pacct-cancel="1">${esc(t("common.cancel"))}</button>
            <button type="button" class="ord-btn pri" data-pacct-go="${pid}">${ic("terminal")}${esc(t("models.agy_open_term"))}</button></div>
        </div>`;
const box=sh.body.querySelector(".ord-addbox");
if(reId)box.dataset.re=reId;
const msg=box.querySelector(".ord-addmsg"),step=box.querySelector(".ord-pstep");
box.querySelector("[data-pacct-cancel]").onclick=()=> closePop();
box.querySelector("[data-pacct-go]").onclick=async(ev)=>{
const go=ev.currentTarget;
if(!box.dataset.re&&!needLabel(box))return;
go.disabled=true;
let r;
try{
r=await postJson("/plan-accounts/login-start",{provider:pid,account_id:box.dataset.re||"",
label:box.querySelector('[data-f="label"]').value.trim()},30000);
}catch(e){r={ok:false,error:String(e)};}
go.disabled=false;
if(!r||!r.ok||!r.terminal){msg.innerHTML=WARN_ICON + " " + esc((r&&r.error)||t("app.err_cap"));return;}
box.dataset.acc=r.account_id;
let copied=false;
try{await navigator.clipboard.writeText(r.terminal);copied=true;}catch(e){}
step.innerHTML=`<div>${esc(t(copied?"models.agy_copied":"models.agy_copy_this"))}</div><code class="ord-cmd">${esc(r.terminal)}</code>`;
go.hidden=true;


const job={live:true};
const han=Date.now()+ 15*60*1000;
const tick=async()=>{
if(!job.live)return;
let d=null;
try{
d=await(await fetch("/plan-accounts/login-poll?provider=" + pid + "&account_id=" + encodeURIComponent(r.account_id))).json();
}catch(e){}
if(d&&d.connected){
job.live=false;
delete box.dataset.acc;
if(box.isConnected)closePop();
if(el.isConnected)c.again();
return;
}
if(Date.now()< han)setTimeout(tick,3000);
else{job.live=false;if(box.isConnected)msg.innerHTML=WARN_ICON + " " + esc(t("models.timeout_login"));}
};
setTimeout(tick,3000);
box._job=job;


step.insertAdjacentHTML("beforeend",`<button type="button" class="ord-btn pri" data-open-term="1">${ic("terminal")}${esc(t("models.agy_open_term"))}</button>`);
step.querySelector("[data-open-term]").onclick=()=>{
delete box.dataset.acc;
closePop();
try{window.JavisNav.go("terminal");}catch(e){}
};
};
opened(btn,sh,null,()=>{
if(!box.dataset.acc)return;
if(box._job)box._job.live=false;
postJson("/plan-accounts/login-cancel",{provider:pid,account_id:box.dataset.acc}).catch(()=>{});
});
};
el.querySelectorAll("[data-addacc]").forEach(b=> b.onclick=()=> planSheet(b,b.dataset.addacc));
el.querySelectorAll('.ord-acct[data-dnd^="pacct:"]').forEach(li=>{
const pid=li.dataset.dnd.slice(6),id=li.dataset.id;
const idx=()=> items(pid).findIndex(a=> a.id===id);
li.querySelector("[data-acct-menu]").onclick=(ev)=>{
const btn=ev.currentTarget,a=(c.accts[pid]||[]).find(x=> x.id===id)||{};
const i0=idx(),n=items(pid).length;
const name=a.label||(a.main?t("models.pacct_main"):t("models.pacct_n",{n:i0 + 1}));
const rows=[{ic:a.enabled?"pause":"play",label:t(a.enabled?"models.acct_disable":"models.acct_enable"),
sub:a.enabled?t("models.acct_disable_d"):"",run:()=>{
const l=items(pid);
l[idx()].enabled=!l[idx()].enabled;
saveAcc(pid,l);
}}];

rows.push({ic:"pencil",label:t("models.acct_rename"),run:()=> renamePlan(btn,pid,id,name,a.label)});
if(!a.main)rows.push({ic:"log-in",label:t("models.pacct_relogin"),run:()=> planSheet(btn,pid,id,a.label||"")});
if(i0 > 0)rows.push({ic:"arrow-up",label:t("models.move_up"),run:()=> saveAcc(pid,MO.move(items(pid),idx(),idx()- 1))});
if(i0 < n - 1)rows.push({ic:"arrow-down",label:t("models.move_down"),run:()=> saveAcc(pid,MO.move(items(pid),idx(),idx()+ 1))});
menuSheet(btn,name,[rows,a.main?[]:[{ic:"trash-2",label:t("models.acct_rm"),danger:true,run:()=>
confirmSheet(btn,t("models.rm_t",{ten:name}),t("models.pacct_rm_q",{ten:name}),t("models.acct_rm"),"trash-2",()=>{
const l=items(pid),i=idx();
const gone=l.splice(i,1)[0];
saveAcc(pid,l,[gone.id]);
})}]],cardOf(pid).label);
};
});



const more=el.querySelector("#ordMore");
const showOff=(open)=>{
const box=el.querySelector("#ordOff");
if(!box)return null;
box.hidden=!open;
el._ordUi.showOff=open;
el._ordUi.set=true;
if(more)more.setAttribute("aria-expanded",String(open));
return box;
};
if(more)more.onclick=()=>{
const box=showOff(el.querySelector("#ordOff").hidden);
if(box&&!box.hidden)more.scrollIntoView({block:"start",behavior:"smooth"});
};

el.querySelectorAll("[data-ordpop]").forEach(btn=> btn.onclick=()=>{
const was=!!openPop&&openPop.btn===btn;
closePop();
if(was)return;
const wrap=btn.closest(".ord-chips"),pid=wrap.dataset.p,isBg=pid==="__bg";
const cur=isBg?c.bgCfg:c.prof(pid);
const curProv=isBg?c.bgCfg.provider:pid;
if(btn.dataset.ordpop==="eff"){
const S=window.JavisEffortSlider;
const label=isBg?t("models.h_aux"):((c.connList.find(p=> p.id===pid)||{}).label||pid);
const sh=shell(wrap,"eff-pop",t("models.eff_title"),label);
sh.pop.setAttribute("role","dialog");
sh.pop.setAttribute("aria-label",t("eff.head"));
const locked=S.isLocked(curProv,cur.model);
let tm=0;


const fn=(window.JavisModelBar&&window.JavisModelBar.fastNote)?window.JavisModelBar.fastNote(curProv,cur.model)
:{supported:false,note:"fast.none"};
const slider=S.mount(sh.body,{value:cur.reasoning,locked:locked,lockedValue:locked?S.lockedLevel(cur.model):"",
fast:{supported:fn.supported,on:c.fast,title:()=> "Fast mode\n" + t(fn.note),onToggle:async(on)=>{
c.fast=on;
el.querySelectorAll(".ord-echip .ord-fast").forEach(x=>{x.hidden=!(on&&x.dataset.ok==="1");});
await saveSetting("model",{fast:on});
window.dispatchEvent(new CustomEvent("javis:fast-changed",{detail:{on:on}}));
}},
onChange:(v)=>{
cur.reasoning=v;
btn.querySelector(".ord-etxt").textContent=c.effName(v);
clearTimeout(tm);
tm=setTimeout(()=> saveSetting("model",isBg?{auxiliary:{reasoning:v}}
:{profile:{provider:pid,reasoning:v}}),300);
}});
opened(btn,sh,slider);
if(slider.focus&&!phone())slider.focus();
return;
}


const label=(c.connList.find(p=> p.id===pid)||{}).label||pid;
const sh=shell(wrap,"mb-pop",label);
const pop=sh.pop;
pop.setAttribute("role","listbox");
sh.body.innerHTML=`<input class="mb-search" type="search" enterkeyhint="search" placeholder="${esc(t("mpick.search_ph"))}">`
+ `<div class="ord-mlist"></div>`;
const ML=window.JavisModelList;
let ids=ML?ML.peek(pid):[],q="";
const row=(id)=>{
const on=id===(cur.model||"");
return `<div class="mb-item${on?" cur":""}" role="option" tabindex="0" aria-selected="${on}" data-m="${esc(id)}"><span class="tick">${on?ic("check",{cls:"ic-ok"}):""}</span><span class="ord-mname">${esc(id||defName(pid))}</span></div>`;
};
const draw=()=>{
const box=sh.body.querySelector(".ord-mlist");
if(ids==null){box.innerHTML=`<div class="mb-empty pg-loading">${esc(t("mpick.loading"))}</div>`;return;}
const f=q.trim().toLowerCase();
const hit=(id)=> !f||(id||defName(pid)).toLowerCase().includes(f);
const now=cur.model||"";
const rest=ids.filter(id=> id&&id !==now).sort((a,b)=> a.localeCompare(b));
const top=[""].concat(now?[now]:[]).filter(hit);
const all=rest.filter(hit);
box.innerHTML=!top.length&&!all.length?`<div class="mb-empty">${esc(t("mpick.no_match"))}</div>`
:top.map(row).join("")+(all.length?`<div class="mb-prov ord-msec"><span>${esc(t("models.sheet_all"))}</span></div>`
+ all.slice(0,200).map(row).join(""):"");
};
draw();
opened(btn,sh);
if(ids==null&&ML)ML.models(pid).then(x=>{ids=x;if(openPop&&openPop.el===pop)draw();});
const inp=sh.body.querySelector(".mb-search");
inp.oninput=()=>{q=inp.value;draw();};
sh.body.onclick=(e)=>{
const it=e.target.closest(".mb-item[data-m]");
if(!it)return;
const mid=it.dataset.m;
closePop();
btn.querySelector(".ord-mtxt").textContent=mid||defName(pid);
save({profile:{provider:pid,model:mid}});
};
sh.body.onkeydown=(e)=>{if(e.key==="Enter"&&e.target.classList.contains("mb-item"))e.target.click();};

if(!phone())inp.focus();
});



const auxChg=el.querySelector("#auxChange");
if(auxChg)auxChg.onclick=()=>{
if(!window.JavisModelList){
closePop();
openModelPicker(c.connList,{provider:c.bgCfg.provider,model:c.bgCfg.model},c.again,{
title:t("models.aux_title"),
note:t("models.aux_note2"),
save:(prov,mod)=> saveSetting("model",{auxiliary:{provider:prov,model:mod}}),
});
return;
}
const was=!!openPop&&openPop.btn===auxChg;
closePop();
if(was)return;
const sh=shell(auxChg.closest(".ord-chips"),"mb-pop ord-bgpop",t("models.h_aux"));
const pop=sh.pop;
pop.setAttribute("role","listbox");
pop.setAttribute("aria-label",t("models.h_aux"));
opened(auxChg,sh);
const st={expanded:c.bgCfg.provider,filter:""};
const draw=async()=>{
const o={providers:c.connList,connectedOnly:true,expanded:st.expanded,filter:st.filter,noWait:true,
selected:c.bgCfg.auto?{provider:"",model:""}:{provider:c.bgCfg.provider,model:c.bgCfg.model},
searchId:"ordBgSearch"};
const html=await window.JavisModelList.render(o);
if(!openPop||openPop.el !==pop)return;
const typing=document.activeElement&&document.activeElement.id==="ordBgSearch";

const autoRow=`<div class="mb-item ${c.bgCfg.auto?"cur":""}" data-bgauto="1" role="option"><span class="tick">`
+ `${c.bgCfg.auto?ic("check",{cls:"ic-ok"}):""}</span><span>${esc(t("models.bg_auto_pick"))}</span></div>`;
sh.body.innerHTML=autoRow + html;
const inp=sh.body.querySelector("#ordBgSearch");
if(inp){
inp.oninput=()=>{st.filter=inp.value;draw();};
if(typing){inp.focus();inp.setSelectionRange(inp.value.length,inp.value.length);}
}
if(o.cho.length)Promise.all(o.cho).then(()=>{if(openPop&&openPop.el===pop)draw();});
};
sh.body.onclick=(e)=>{
if(e.target.closest("[data-goto]")){closePop();return;}
if(e.target.closest("[data-bgauto]")){closePop();save({auxiliary:{auto:true}});return;}
const it=e.target.closest(".mb-item[data-model]");
if(it){closePop();save({auxiliary:{provider:it.dataset.prov,model:it.dataset.model}});return;}
const h=e.target.closest(".mb-prov[data-prov]");
if(h&&h.dataset.prov){st.expanded=st.expanded===h.dataset.prov?"":h.dataset.prov;draw();}
};
draw();
};


const retry=async(pid)=>{
const fd=new FormData();
fd.append("provider",pid);
try{await fetch("/routing/retry",{method:"POST",body:fd});}catch(e){}
c.again();
};
el.querySelectorAll("[data-retry]").forEach(b=> b.onclick=()=>{b.disabled=true;retry(b.dataset.retry);});


const setBg=(pid)=> save({auxiliary:{provider:pid,model:c.prof(pid).model||""}});
el.querySelectorAll("[data-setbg]").forEach(b=> b.onclick=()=>{b.disabled=true;setBg(b.dataset.setbg);});
el.querySelectorAll("[data-cccheck]").forEach(b=> b.onclick=()=> refreshClaudeCard(el,true));


const discSheet=(btn,pid)=>{
const p=cardOf(pid);
const q=pid==="anthropic-cli"?t("models.cc_logout_confirm")
:t(pid==="antigravity-cli"?"models.agy_disc_q":"models.disc_q",{ten:p.label});
confirmSheet(btn,t("models.disc_t",{ten:p.label}),q,t("models.disconnect"),"log-out",
()=> disconnectCard(el,pid,btn,p.label,true));
};
el.querySelectorAll("[data-disccard]").forEach(b=> b.onclick=()=> discSheet(b,b.dataset.disccard));


el.querySelectorAll("[data-cmenu]").forEach(b=> b.onclick=()=>{
const pid=b.dataset.cmenu,p=cardOf(pid);
const i=c.order.indexOf(pid),n=c.order.length;
const card=b.closest(".prov-card");
const q=(sel)=> card&&card.querySelector(sel);
const chip=(k)=>()=>{const x=q(`.ord-chips[data-p="${pid}"] [data-ordpop="${k}"]`);if(x)x.click();};
const pr=c.prof(pid);
const check=q("[data-agycheck], [data-grokcheck]");
const until=c.limited[pid]?new Date(c.limited[pid]*1000).toLocaleString([],{hour:"2-digit",minute:"2-digit",day:"2-digit",month:"2-digit"}):"";
menuSheet(b,p.label,[
[{ic:"cpu",label:t("models.change_model").replace(/\s*▾$/,""),sub:pr.model||defName(pid),run:chip("model")},
{ic:"gauge",label:t("models.eff_title"),sub:c.effName(pr.reasoning),run:chip("eff")}],
[c.limited[pid]&&{ic:"rotate-cw",label:t("models.retry_now"),sub:t("models.retry_now_d",{gio:until}),tone:"warn",run:()=> retry(pid)}],
[c.bgCfg.provider===pid
?{ic:"workflow",label:t("models.bg_running"),sub:t("models.bg_d"),tone:"bgsel",sel:true}
:{ic:"workflow",label:t("models.use_bg"),sub:t("models.bg_d"),run:()=> setBg(pid)}],
[i > 0&&{ic:"star",label:t("models.make_main"),sub:t("models.make_main_d"),tone:"acc",run:()=> save({order:MO.move(c.order,i,0)})},
i > 1&&{ic:"arrow-up",label:t("models.move_up"),run:()=> save({order:MO.move(c.order,i,i - 1)})},
i >=0&&i < n - 1&&{ic:"arrow-down",label:t("models.move_down"),run:()=> save({order:MO.move(c.order,i,i + 1)})}],
[q("[data-addkey]")&&{ic:"key-round",label:t("models.acct_add"),sub:t("models.acct_add_d"),run:()=>(isGw(pid)?advSheet(b,null,pid):addKeySheet(b,pid))},
q("[data-addacc]")&&{ic:"user-plus",label:t("models.pacct_add"),sub:t("models.pacct_add_d"),run:()=> planSheet(b,pid)},

PLAN_CLI.indexOf(pid)>=0&&(c.accts[pid]||[]).length < 2&&!(pid==="anthropic-cli"&&p.auth_mode==="api_key")
&&{ic:"pencil",label:t("models.acname_edit"),sub:ACCT_NAMES[pid]||t("models.acname_none"),
run:()=> renamePlan(b,pid,"main",p.label,ACCT_NAMES[pid])},
pid==="anthropic-cli"?{ic:"refresh-cw",label:t("qs.recheck"),sub:t("models.check_d"),run:()=> refreshClaudeCard(el,true)}
:check&&{ic:"refresh-cw",label:t("qs.recheck"),sub:t("models.check_d"),run:()=> check.click()}],

[!(pid==="anthropic-cli"&&p.auth_mode==="api_key")&&{ic:"log-out",label:t("models.disconnect_full"),sub:t("models.disc_d"),
danger:true,run:()=> discSheet(b,pid)}],
],i===0?"MAIN · " + c.kindTag(p):t("models.ord_backup",{n:i})+ " · " + c.kindTag(p),logoOf(pid));
});
}





const DISC_URL={"anthropic-cli":"/claude/logout","openai-oauth":"/oauth/openai/disconnect",
"grok-cli":"/grok/logout","antigravity-cli":"/antigravity/logout"};

async function disconnectCard(el,pid,btn,label,sure){
const q=pid==="anthropic-cli"?t("models.cc_logout_confirm")
:t(pid==="antigravity-cli"?"models.agy_disc_q":"models.disc_q",{ten:label||pid});
if(!sure&&!window.confirm(q))return;
if(btn){btn.disabled=true;btn.textContent=t("models.disconnecting");}
try{
if(DISC_URL[pid])await fetch(DISC_URL[pid],{method:"POST"});
else if(pid==="ollama-local"){
const fd=new FormData();
fd.append("endpoint","");
await fetch("/ollama-local/endpoint",{method:"POST",body:fd});
}else await saveSetting("model",{clear_key:pid});
}catch(e){}
_daHoiModel.delete(pid);
if(el.isConnected)renderModelsCloudTab(el);
}

async function refreshClaudeCard(el,ep){
const st=el.querySelector("#cliStatus"),act=el.querySelector("#cliAction");
if(!st||!act){el._cliRedrawn=false;return;}
let d;
try{d=await(await fetch("/claude/status" +(ep?"?refresh=1":""))).json();}
catch(e){el._cliRedrawn=false;st.textContent=t("models.cant_check");return;}
veCapNhatClaude(el,d);



const hasBox=!!el.querySelector("#cliWarn-claude");
if(hasBox !==!!d.cli_missing&&!el._cliRedrawn){
el._cliRedrawn=true;
renderModelsCloudTab(el);
return;
}
el._cliRedrawn=false;
if(d.cli_missing){


st.className="prov-status";
st.textContent=t("models.st_no_cli",{ten:"Claude Code"});
act.innerHTML=`<div class="prov-action">
          <button class="gcard-btn ghost" id="cliRecheck">${esc(t("models.recheck"))}</button></div>`;
el.querySelector("#cliRecheck").onclick=()=> refreshClaudeCard(el,true);
return;
}




if(!d.connected&&d.unknown){
st.className="prov-status";
st.textContent=t("models.st_unknown");
act.innerHTML=`<div class="prov-action">
          <button class="gcard-btn ghost" id="cliRecheck">${esc(t("models.recheck"))}</button>
          <button class="gcard-btn ghost" id="cliLogin">${esc(t("models.login_claude"))}</button></div>
        <div id="cliMsg" class="prov-msg">${d.error?esc(d.error):""}</div>
        <div class="prov-steps">
          ${esc(t("models.cli_unk1"))} <b>${esc(t("models.cli_unk2"))}</b>
          ${esc(t("models.cli_unk3"))}
        </div>`;
el.querySelector("#cliRecheck").onclick=()=> refreshClaudeCard(el,true);
el.querySelector("#cliLogin").onclick=()=> startClaudeLogin(el);
return;
}
if(d.connected){
st.className="prov-status on";
st.textContent=t("models.st_connected")+ acctLine("anthropic-cli",[d.email,d.plan])
+(d.stale?" · " + t("models.st_stale"):"");

if(act.closest&&act.closest(".ord-card")){act.innerHTML="";return;}
act.innerHTML=`<div class="prov-action"><button class="gcard-btn ghost" id="cliLogout">${esc(t("models.disconnect"))}</button></div>`;
el.querySelector("#cliLogout").onclick=async()=>{


if(!confirm(t("models.cc_logout_confirm")))return;
const b=el.querySelector("#cliLogout");b.disabled=true;b.textContent=t("models.disconnecting");
try{await fetch("/claude/logout",{method:"POST"});}catch(e){}
refreshClaudeCard(el);
};
}else{


st.className="prov-status";
st.textContent=t("models.st_no_login");
act.innerHTML=`<div class="prov-action">
          ${acctNameField("anthropic-cli")}<button class="gcard-btn" id="cliLogin">${esc(t("models.login_claude"))}</button>
          <button class="gcard-btn ghost" id="cliRecheck">${esc(t("models.recheck"))}</button>${infoBtn()}</div>
        <div id="cliMsg" class="prov-msg">${d.error?Icons.warn(d.error):""}</div>
        ${infoBody(`${esc(t("models.cli_login_note"))}
          <div class="prov-cmd"><code>claude auth login --claudeai</code></div>`)}`;
el.querySelector("#cliLogin").onclick=()=> startClaudeLogin(el);
el.querySelector("#cliRecheck").onclick=()=> refreshClaudeCard(el,true);
}
}





function veCapNhatClaude(el,d){
const box=el.querySelector("#cliUpd");
if(!box)return;


box.style.display=d.cli_missing?"none":"";
if(d.cli_missing){box.innerHTML="";return;}

if(d.cap_nhat_docker){box.innerHTML=`<div>Claude Code${infoBtn()}</div>${infoBody(esc(t("models.cc_upd_docker")))}`;return;}
const cn=d.cap_nhat||{};


const envOff=!!d.auto_update_env_off,autoOn=d.auto_update !==false&&!envOff;
const parts=[];
if(cn.sau)parts.push(t("models.cc_upd_ver",{v:cn.sau}));
if(cn.ts)parts.push(t("models.cc_upd_last",{luc:new Date(cn.ts*1000).toLocaleString(LOC(),{dateStyle:"short",timeStyle:"short"})}));


const sdk=d.sdk||{};
const sdkRun=sdk.loaded||sdk.installed;
if(sdkRun)parts.push(t("models.cc_sdk_ver",{v:sdkRun}));
const sdkWait=sdk.restart_needed&&sdk.installed?`<div>${esc(t("models.cc_sdk_restart",{v:sdk.installed}))}</div>`:"";
box.innerHTML=`${parts.length?`<div>${esc(parts.join(" · "))}</div>`:""}${sdkWait}
      <div class="cc-auto-row" style="display:flex;align-items:center;gap:10px;margin-top:8px;font-size:16px">
        <label for="cliAutoUpd" style="flex:1;cursor:pointer">${esc(t("models.cc_auto_label"))}${infoBtn()}</label>
        <label class="toggle"><input type="checkbox" id="cliAutoUpd"${autoOn?" checked":""}${envOff?" disabled":""}><span></span></label>
      </div>
      ${infoBody(esc(t("models.cc_auto_info")))}
      ${envOff?`<div>${esc(t("models.cc_auto_env_off"))}</div>`:""}
      <div class="prov-action">
        <button class="gcard-btn ghost" id="cliUpdBtn">${esc(t("models.cc_upd_btn"))}</button>
      </div>
      <div id="cliUpdMsg" class="prov-msg"></div>`;
const btn=box.querySelector("#cliUpdBtn"),msg=box.querySelector("#cliUpdMsg");
const sw=box.querySelector("#cliAutoUpd");
if(sw)sw.onchange=async()=>{
const want=!!sw.checked;
sw.disabled=true;
const r=await saveSetting("model",{claude_auto_update:want});
sw.disabled=false;
if(!r||r.ok===false){
sw.checked=!want;
msg.innerHTML=Icons.warn(t("models.cc_auto_save_fail"));
return;
}
msg.textContent=t(want?"models.cc_auto_on_done":"models.cc_auto_off_done");
};
btn.onclick=async()=>{
btn.disabled=true;
msg.textContent=t("models.cc_upd_running");
let r;
try{r=await(await fetch("/claude/update",{method:"POST"})).json();}
catch(e){btn.disabled=false;msg.textContent=t("common.net_err");return;}
btn.disabled=false;

const sk=r.sdk||{};
const sdkNote=sk.changed?" " + t("models.cc_sdk_done",{truoc:sk.from||"?",sau:sk.to||""})
:(sk.ok===false&&!sk.docker&&sk.error?" " + t("models.cc_sdk_fail")+ " " + sk.error:"");
if(!r.ok){msg.innerHTML=Icons.warn(t("models.cc_upd_fail")+ " " +(r.error||"")+ sdkNote);return;}
if(!r.doi){msg.textContent=t("models.cc_upd_same",{v:r.sau||""})+ sdkNote;return;}
const moi=(r.model_moi||[]).join(", ");
msg.innerHTML=CHECK_ICON + " " + esc(t("models.cc_upd_done",{truoc:r.truoc||"?",sau:r.sau})
+(moi?" " + t("models.cc_upd_new",{ds:moi}):"")+ sdkNote);
};
}

async function startClaudeLogin(el){
const name=takeAcctName(el,"anthropic-cli");
if(name===null)return;
try{await savePlanName("anthropic-cli",name);}catch(e){}
const act=el.querySelector("#cliAction");
const msg=el.querySelector("#cliMsg");
if(msg)msg.textContent=t("models.getting_link");
let r;
try{r=await(await fetch("/claude/login-start",{method:"POST"})).json();}
catch(e){if(msg)msg.textContent=t("common.net_err");return;}
if(!r.ok){if(msg)msg.innerHTML=Icons.warn(r.error||t("models.cant_start"));return;}
if(act)act.innerHTML=`
      <div class="prov-note" style="line-height:1.7">
        <b>1)</b> ${esc(t("models.cli_s1"))}<br>
        <a href="${esc(safeHref(r.url))}" target="_blank" rel="noopener" style="color:var(--link-ink);word-break:break-all">${esc(r.url||t("models.no_link"))}</a><br>
        <b>2)</b> ${esc(t("models.cli_s2"))}
        <div class="gcard-meta">${esc(t("models.cli_s2_nocode"))}</div>
        <div class="prov-action prov-code">
          <input class="js-input" id="cliCode" placeholder="${esc(t("models.code_ph"))}"
            autocomplete="one-time-code" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">
          <button class="gcard-btn" id="cliCodeBtn">${esc(t("models.code_send"))}</button>
        </div>
        <span id="cliMsg2" class="gcard-meta"></span>
      </div>`;
const m2=el.querySelector("#cliMsg2");
let stopped=false,busy=false,timer=0;
const t0=Date.now();




const stop=()=>{
stopped=true;clearTimeout(timer);
window.removeEventListener("focus",now);document.removeEventListener("visibilitychange",now);
};
const poll=async()=>{
if(stopped||busy)return;
clearTimeout(timer);
if(!el.isConnected){stop();return;}
if(Date.now()- t0 > 10*60*1000){stop();if(m2)m2.textContent=t("models.timeout_retry");return;}
busy=true;
let d=null;try{d=await(await fetch("/claude/login-poll")).json();}catch(e){}
busy=false;
if(stopped)return;
if(d&&d.connected){stop();refreshClaudeCard(el);return;}
if(d&&d.ended){stop();if(m2)m2.innerHTML=Icons.warn(d.error||t("models.login_incomplete"));return;}
timer=setTimeout(poll,2000);
};
const now=()=>{if(!document.hidden)poll();};
window.addEventListener("focus",now);
document.addEventListener("visibilitychange",now);
timer=setTimeout(poll,2000);




const cb=el.querySelector("#cliCodeBtn");
const ci=el.querySelector("#cliCode");
const link=act?act.querySelector("a[href]"):null;
if(link&&ci)link.addEventListener("click",()=> setTimeout(()=> ci.focus(),300));
if(ci&&cb)ci.addEventListener("keydown",(e)=>{if(e.key==="Enter"){e.preventDefault();cb.click();}});
if(cb)cb.onclick=async()=>{
const code=((ci&&ci.value)||"").replace(/\s+/g,"");
if(!code){if(m2)m2.textContent=t("models.code_empty");if(ci)ci.focus();return;}
if(ci)ci.value=code;
if(m2)m2.textContent=t("models.confirming");
cb.disabled=true;
const fd=new FormData();fd.append("code",code);
let rr;
try{rr=await(await fetch("/claude/login-code",{method:"POST",body:fd})).json();}
catch(e){cb.disabled=false;if(m2)m2.textContent=t("common.net_err");return;}
cb.disabled=false;
if(rr.ok){stop();refreshClaudeCard(el);}
else if(m2)m2.innerHTML=Icons.warn(rr.error||t("models.code_wrong"));
};
}


async function startOauthLogin(el){
const msg=el.querySelector("#oauthMsg");
if(msg)msg.textContent=t("models.initing");
let d;
try{d=await(await fetch("/oauth/openai/start",{method:"POST"})).json();}
catch(e){if(msg)msg.textContent=t("models.server_err");return;}
if(d.error){if(msg)msg.textContent=t("models.err")+ " " + d.error;return;}
try{window.open(d.verification_uri,"_blank");}catch(e){}
if(msg)msg.innerHTML=`${esc(t("models.oauth_open"))} <a href="${esc(safeHref(d.verification_uri))}" target="_blank">${esc(d.verification_uri)}</a> ${esc(t("models.oauth_enter"))} <b style="font-size:1.15em;letter-spacing:1px">${esc(d.user_code)}</b> <span style="opacity:.6">${esc(t("models.oauth_wait"))}</span>`;
const iv=Math.max(2,(d.interval||5))*1000;
const t0=Date.now();
const poll=async()=>{
if(Date.now()- t0 > 16*60*1000){if(msg)msg.textContent=t("models.expired");return;}
let p;
try{p=await(await fetch("/oauth/openai/poll",{method:"POST"})).json();}
catch(e){setTimeout(poll,iv);return;}
if(p.status==="connected"){
if(msg)msg.innerHTML=CHECK_ICON + " " + esc(t("models.oauth_done"));
_daHoiModel.delete("openai-oauth");
renderModelsCloudTab(el);return;
}
if(p.status==="error"){if(msg)msg.textContent=t("models.err")+ " " +(p.error||"");return;}
setTimeout(poll,iv);
};
setTimeout(poll,iv);
}


async function startOauthBrowser(el){
const msg=el.querySelector("#oauthMsg");
if(msg)msg.textContent=t("models.initing");
let d;
try{d=await(await fetch("/oauth/openai/browser/start",{method:"POST"})).json();}
catch(e){if(msg)msg.textContent=t("models.server_err");return;}
if(d.error){if(msg)msg.textContent=t("models.err")+ " " + d.error;return;}
if(!d.authorize_url){if(msg)msg.textContent=t("models.no_feature");return;}
try{window.open(d.authorize_url,"_blank");}catch(e){}
if(msg)msg.innerHTML=
`${esc(t("models.br_1"))} <a href="${esc(safeHref(d.authorize_url))}" target="_blank">${esc(t("models.br_link"))}</a>. `
+ `${esc(t("models.br_2"))}`
+ `<div style="display:flex;gap:6px;margin-top:6px">`
+ `<input id="oauthCb" class="js-input" placeholder="${esc(t("models.cb_ph"))}" style="flex:1;min-width:180px">`
+ `<button class="gcard-btn" id="oauthCbBtn">${esc(t("models.confirm"))}</button></div>`
+ `<div id="oauthCbMsg" class="gcard-meta" style="margin-top:4px;opacity:.75"></div>`;
const btn=el.querySelector("#oauthCbBtn");
if(btn)btn.onclick=async()=>{
const cb=(el.querySelector("#oauthCb").value||"").trim();
const m2=el.querySelector("#oauthCbMsg");
if(!cb){if(m2)m2.textContent=t("models.cb_first");return;}
btn.disabled=true;if(m2)m2.textContent=t("models.confirming");
let p;
try{
p=await(await fetch("/oauth/openai/browser/finish",{
method:"POST",headers:{"Content-Type":"application/json"},
body:JSON.stringify({callback:cb}),
})).json();
}catch(e){if(m2)m2.textContent=t("common.net_err");btn.disabled=false;return;}
if(p.status==="connected"){
if(msg)msg.innerHTML=CHECK_ICON + " " + esc(t("models.oauth_done"));
_daHoiModel.delete("openai-oauth");
renderModelsCloudTab(el);return;
}
if(m2)m2.innerHTML=Icons.warn(p.error||t("models.not_yet"));
btn.disabled=false;
};
}


function openModelPicker(providers,main,onDone,opts){


opts=opts||{};
const SAVE=opts.save||((prov,mod)=> saveSetting("model",{main:{provider:prov,model:mod}}));
let filterQ="";
let modal=document.getElementById("modelPicker");
if(!modal){modal=document.createElement("div");modal.id="modelPicker";modal.className="mp-overlay";document.body.appendChild(modal);}
let selProv=main.provider||(providers[0]&&providers[0].id);


let selModel=(selProv===main.provider)?(main.model||null):null;
const liveCache={};
let loadingProv=null;

const modelsFor=(pid)=>(liveCache[pid]&&liveCache[pid].models)||(providers.find(x=> x.id===pid)||{}).models||[];
const tagFor=(pid)=>{
if(loadingProv===pid&&!liveCache[pid])return " · " + t("models.mp_loading_tag");
if(!liveCache[pid])return "";
return liveCache[pid].live?" · live":" · catalog";
};

async function ensureModels(pid){
if(liveCache[pid]){draw();return;}
loadingProv=pid;draw();
let res=null;
try{
const force=pid==="openai-oauth"?"&refresh=1":"";
res=await(await fetch("/provider/models?provider=" + encodeURIComponent(pid)+ force)).json();
}catch(e){}
const stat=(providers.find(x=> x.id===pid)||{}).models||[];
liveCache[pid]=(res&&res.models&&res.models.length)
?{models:res.models,live:!!res.live}


:{models:stat,live:false,error:(res&&res.error)||""};
if(loadingProv===pid)loadingProv=null;
if(pid===selProv){
const ms=liveCache[pid].models;
if(!selModel||ms.indexOf(selModel)< 0)
selModel=(pid===main.provider&&ms.indexOf(main.model)>=0)?main.model:(ms[0]||null);
}
draw();
}

const draw=()=>{
const models=modelsFor(selProv);
modal.innerHTML=`
        <div class="mp-box">
          <div class="mp-head">
            <div><div class="mp-title">${esc(opts.title||"SET MAIN MODEL")}</div><div class="mp-sub">${esc(t("models.mp_current"))} ${esc(main.model||defName(main.provider))} · ${esc(main.provider||"")}</div></div>
            <button class="mp-x" data-act="close">${X_ICON}</button>
          </div>
          <input class="mp-filter" placeholder="${esc(t("models.mp_filter"))}" value="${esc(filterQ)}">
          <div class="mp-body">
            <div class="mp-provs">${providers.map(p=> `
              <button class="mp-prov ${p.id===selProv?"active":""}" data-prov="${p.id}">
                <div class="mp-prov-l">${esc(p.label)}</div>
                <div class="mp-prov-c">${esc(p.id)}${p.id===main.provider?" · " + esc(t("models.mp_using")):""}${esc(tagFor(p.id))}${p.configured?"":" · " + WARN_ICON + " " + esc(t("models.mp_need_conn"))}</div>
              </button>`).join("")}</div>
            <div class="mp-models">${models.length?models.map(mod=> `
              <button class="mp-model ${mod===selModel?"sel":""}" data-mod="${esc(mod)}">${esc(mod)}${(selProv===main.provider&&mod===main.model)?` <span class="mp-cur">${esc(t("models.mp_using"))}</span>`:""}</button>`).join("")
:(loadingProv===selProv?'<div class="mp-empty">' + esc(t("models.mp_loading"))+ '</div>'
:'<div class="mp-empty">' + esc((liveCache[selProv]&&liveCache[selProv].error)
||t("models.mp_empty"))+ '</div>')}</div>
          </div>
          <div class="mp-foot">
            <span class="mp-note">${esc(opts.note||t("models.mp_note"))}</span>
            <div><button class="mp-btn" data-act="close">${esc(t("common.cancel"))}</button><button class="mp-btn primary" data-act="switch" ${selModel?"":"disabled"}>${esc(opts.title?t("models.mp_pick"):"Switch")}</button></div>
          </div>
        </div>`;
modal.querySelectorAll(".mp-prov").forEach(b=> b.onclick=()=>{
selProv=b.dataset.prov;
const ms=modelsFor(selProv);
selModel=(selProv===main.provider&&ms.indexOf(main.model)>=0)?main.model:(liveCache[selProv]?(ms[0]||null):null);
ensureModels(selProv);
});
modal.querySelectorAll(".mp-model").forEach(b=> b.onclick=()=>{selModel=b.dataset.mod;draw();});
modal.querySelectorAll('[data-act="close"]').forEach(b=> b.onclick=()=> modal.classList.remove("open"));
const applyFilter=()=>{
const q=filterQ.toLowerCase();
modal.querySelectorAll(".mp-prov,.mp-model").forEach(x=>{x.style.display=(!q||x.textContent.toLowerCase().includes(q))?"":"none";});
};
modal.querySelector(".mp-filter").oninput=(e)=>{filterQ=e.target.value||"";applyFilter();};
applyFilter();
const sw=modal.querySelector('[data-act="switch"]');
if(sw)sw.onclick=async()=>{
if(!selModel)return;
sw.disabled=true;sw.textContent=t("settings.saving");
await SAVE(selProv,selModel);
modal.classList.remove("open");
if(onDone)onDone();
};
};
ensureModels(selProv);
modal.classList.add("open");
}


async function postJson(url,obj,timeoutMs){


const ctl=timeoutMs?new AbortController():null;
const timer=ctl?setTimeout(()=> ctl.abort(),timeoutMs):null;
try{
const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},
body:JSON.stringify(obj||{}),signal:ctl?ctl.signal:undefined});
return await r.json();
}catch(e){
return{ok:false,error:(ctl&&e&&e.name==="AbortError")
?t("common.timeout",{s:Math.round(timeoutMs / 1000)})
:String(e)};
}finally{if(timer)clearTimeout(timer);}
}

const PERM_META={
readonly:{key:"cs.cn_perm_readonly",color:"var(--link-ink)"},
safe:{key:"cs.cn_perm_safe",color:"var(--warn-ink)"},
full:{key:"cs.cn_perm_full",color:"var(--red)"},
};



const AUTH_BADGE={apikey:"cs.cn_auth_apikey",qr:"cs.cn_auth_qr",oauth:"cs.cn_auth_oauth",none:"cs.cn_auth_none"};
let _connPoll=null;

function closeConnModal(){
const m=document.getElementById("connectModal");


if(m){m.classList.remove("open");m.onclick=null;}
if(_connPoll){clearInterval(_connPoll);_connPoll=null;}
}




function connModal(html,maxw,pkm){
let m=document.getElementById("connectModal");
if(!m){m=document.createElement("div");m.id="connectModal";document.body.appendChild(m);}


m.className="mp-overlay open" +(pkm?" pkm-lop":"");



m.innerHTML='<div class="mp-box' +(pkm?" pkm":"")
+(pkm?'"':'" style="max-width:' +(maxw||520)+ 'px"')+ '>'
+(pkm?'<div class="pkm-nam"></div>':"")+ html + '</div>';
m.querySelectorAll('[data-act="close"]').forEach(b=> b.onclick=closeConnModal);





m.onclick=pkm?(e)=>{if(e.target===m)closeConnModal();}:null;
return m;
}
function mHead(title){
return '<div class="mp-head"><div class="mp-title">' + title + '</div><button class="mp-x" data-act="close">' + X_ICON + '</button></div>';
}
function permChip(p){
const m=PERM_META[p]||PERM_META.full;
return '<span class="perm-chip" style="color:' + m.color + ';border-color:' + m.color + '55">' + esc(window.t(m.key))+ '</span>';
}
function iconInner(con){






const src=(con&&con.icon)||"plug";
if(/^(https?:|\/)/.test(src)){
return '<img class="ico-img" src="' + esc(src)+ '" alt="" loading="lazy">';
}
return Icons.has(src)?ic(src):esc(src);
}
function connChip(c){
return '<button class="conn-chip' +(c.enabled?"":" off")+ '" data-conn="' + c.id + '">'
+ '<span class="cdot' +(c.enabled?" on":"")+ '">●</span> ' + esc(c.label||c.name||"?")
+(c.is_default?' <span class="cstar">' + ic("star",{cls:"ic-fill"})+ '</span>':"")+ " " + permChip(c.perm)+ '</button>';
}








function _lucNao(ts){
const s=Math.max(0,Math.floor(Date.now() / 1000 - Number(ts||0)));
if(s < 60)return window.t("noti.ago_now");
if(s < 3600)return window.t("noti.ago_min",{count:Math.floor(s / 60)});
if(s < 86400)return window.t("noti.ago_hour",{count:Math.floor(s / 3600)});
return window.t("noti.ago_day",{count:Math.floor(s / 86400)});
}

let _healthTimer=null;
async function refreshConnHealth(el,conns,byId){
if(!document.body.contains(el)){clearInterval(_healthTimer);_healthTimer=null;return;}
let h={};
try{h=(await(await fetch("/connect/health")).json()).health||{};}catch(e){return;}
el.querySelectorAll(".conn-chip[data-conn]").forEach(chip=>{
const dot=chip.querySelector(".cdot");
if(!dot)return;
if(chip.classList.contains("off")){chip.title=window.t("cs.cn_h_off");return;}
const rec=h[chip.dataset.conn];
dot.classList.remove("hok","herr","hunk");
if(!rec){dot.classList.add("hunk");chip.title=window.t("cs.cn_h_unchecked");return;}
const when=rec.checked_at?" · " + window.t("cs.cn_h_checked")+ " " + _lucNao(rec.checked_at):"";
if(rec.ok){
dot.classList.add("hok");
chip.title=window.t("cs.cn_h_ok",{so:rec.tools||0})+ when;
}else if(rec.kind==="starting"){

dot.classList.add("hunk");
chip.title=(rec.message||window.t("cs.cn_h_unchecked"))+ when;
}else{
dot.classList.add("herr");
chip.title=(rec.message||window.t("app.err_cap"))+ when;
}
});

el.querySelectorAll(".conn-fix").forEach(b=> b.remove());
(conns||[]).forEach(c=>{
const rec=h[c.id];
if(!rec||rec.ok||rec.kind !=="auth"||!c.enabled)return;
const chip=el.querySelector('.conn-chip[data-conn="' + c.id + '"]');
if(!chip)return;
const fix=document.createElement("button");
fix.className="conn-chip conn-fix";
fix.innerHTML=ic("repeat")+ " " + esc(window.t("cs.cn_reconnect"))+ " " + esc(c.label||"");
fix.onclick=()=> reconnectAccount(el,c,byId[c.connector_id]);
chip.after(fix);
});
}


function reconnectAccount(el,c,con){


if((c.connector_id||"custom")==="custom"&&c.auth !=="oauth"){closeConnModal();return openMcpForm(el,c);}
if((c.auth||"")==="oauth"||(con&&con.auth_type==="oauth")){
postJson("/connect/oauth/start",{id:c.id}).then(r=>{
if(!r||r.ok===false){alert(window.t("cs.cn_signin_fail")+ " " +((r&&r.error)||window.t("cs.cn_error_low")));return;}
window.open(r.url,"_blank");

window.addEventListener("focus",()=> renderConnect(el),{once:true});
});
return;
}
openReKey(el,c,con);
}
function openReKey(el,c,con){
const flds=(con&&con.fields)||[];
const rows=flds.map(f=>
'<label class="mcp-lb">' + esc(f.label||f.key)
+ '<input class="js-input" data-rk="' + esc(f.key)+ '" placeholder="' + esc(window.t("cs.cn_keep_old_ph"))+ '"'
+((/secret|password|token|key/i.test(f.key))?' type="password"':"")+ '></label>').join("");
const m=connModal(mHead(esc(window.t("cs.cn_rekey_head"))+ " " + esc(c.label||""))
+ '<div class="conn-form"><div class="mp-note">' + esc(window.t("cs.cn_rekey_note"))+ '</div>'
+(rows||'<div class="mp-note">' + esc(window.t("cs.cn_rekey_nofield"))+ '</div>')
+ '<div class="mp-note" id="rkErr" style="color:var(--red)"></div></div>'
+ '<div class="mp-foot"><button class="mp-btn" data-act="close">' + esc(window.t("common.cancel"))+ '</button>'
+(rows?'<button class="mp-btn primary" id="rkGo">' + esc(window.t("cs.cn_save_check"))+ '</button>':"")+ '</div>');
const go=m.querySelector("#rkGo");
if(go)go.onclick=async()=>{
const fields={};
m.querySelectorAll("[data-rk]").forEach(i=>{if(i.value.trim())fields[i.dataset.rk]=i.value.trim();});
if(!Object.keys(fields).length){m.querySelector("#rkErr").textContent=window.t("cs.cn_no_new_value");return;}
go.disabled=true;go.textContent=window.t("settings.checking");
await postJson("/connect/update",{id:c.id,fields:fields});
const r=await postJson("/connect/health/check",{id:c.id});
if(r&&r.ok){closeConnModal();renderConnect(el);return;}
go.disabled=false;go.textContent=window.t("cs.cn_save_check");
m.querySelector("#rkErr").innerHTML=Icons.warn((r&&r.message)||window.t("cs.cn_still_fail"));
};
}
function connectorCard(con,conns){
const chips=conns.map(connChip).join("")
+ '<button class="conn-chip add" data-addacc="' + esc(con.id)+ '">＋ ' + esc(window.t("cs.cn_add_account"))+ '</button>';

const dai=(con.description||"").length > 100;
return '<div class="prov-card conn-card">'
+ '<div class="prov-head"><span class="conn-ico">' + iconInner(con)+ '</span>'
+ '<div class="prov-info"><div class="prov-name">' + esc(con.name||con.id)+(dai?infoBtn():"")+ '</div>'
+ '<div class="prov-status j-clamp2">' + esc(con.description||"")+ '</div>'
+(dai?infoBody(esc(con.description)):"")
+(con.guide_url?'<a class="cat-doc" href="' + esc(safeHref(con.guide_url))
+ '" target="_blank" rel="noopener">' + esc(window.t("cs.cn_guide_github"))+ ' ↗</a>':"")
+ '</div></div>'
+ '<div class="conn-accounts">' + chips + '</div>'
+ '</div>';
}



function nhanDanhMuc(x){
const i=window.JavisI18n;
return i&&typeof i.catLabel==="function"?i.catLabel(x):(x||"");
}


const GROUP_META={
google:{name:"Google",icon:'<span class="gico">G</span>',category:"Văn phòng",
desc_key:"cs.cn_g_google"},


cloudflare:{name:"Cloudflare",icon:iconInner({icon:"/static/logos/cloudflare.jpg"}),desc_key:"cs.cn_g_cloudflare"},
};
function catSolo(cat){return cat.filter(c=> !c.group);}
function groupCards(cat,conns){
const byGroup={};
cat.forEach(c=>{if(c.group)(byGroup[c.group]=byGroup[c.group]||[]).push(c);});
return Object.keys(byGroup).map(g=>{
const meta=Object.assign({name:g,icon:ic("plug"),category:byGroup[g][0].category||"Khác",desc:""},
GROUP_META[g]||{});
const ids=byGroup[g].map(c=> c.id);
const nConn=(conns||[]).filter(x=> ids.includes(x.connector_id)).length;
const gDesc=meta.desc_key?window.t(meta.desc_key):(meta.desc||"");
const dai=gDesc.length > 100;
return '<div class="cat-card" data-cat="' + esc(meta.category)+ '">'
+ '<div class="cat-ico">' + meta.icon + '</div>'
+ '<div class="cat-name">' + esc(meta.name)+ ' <span class="prov-kind">' + esc(window.t("cs.cn_services",{so:byGroup[g].length}))+ '</span>'
+(nConn?' <span class="prov-kind" style="color:var(--green)">' + esc(window.t("cs.cn_linked_n",{so:nConn}))+ '</span>':"")+(dai?infoBtn():"")+ '</div>'
+ '<div class="cat-desc j-clamp2">' + esc(gDesc)+ '</div>'
+(dai?infoBody(esc(gDesc)):"")
+ '<button class="gcard-btn" data-groupopen="' + esc(g)+ '">' + esc(window.t("cs.cn_pick_service"))+ '</button>'
+ '</div>';
}).join("");
}
function openGroupPicker(el,g,items,ctx,isFirst){
const meta=GROUP_META[g]||{name:g};
const rows=items.map(c=>{
const acc=(ctx.conns||[]).filter(x=> x.connector_id===c.id);
const badge=c.auth_type==="oauth"?esc(window.t("cs.cn_signin_with",{ten:meta.name}))
:esc(window.t(c.auth_type==="qr"?"cs.cn_auth_qr":"cs.cn_auth_apikey"));
const short=(c.name||c.id).replace(/^Google\s+/,"");
return '<button class="conn-menu-btn gp-row" data-gp="' + esc(c.id)+ '">'
+ '<span class="gp-ico">' + iconInner(c)+ '</span>'
+ '<span class="gp-main"><span class="gp-name">' + esc(short)
+(c.status==="beta"?' <span class="prov-kind" style="color:var(--warn-ink)">beta</span>':"")
+(acc.length?' <span class="prov-kind" style="color:var(--green)">' + esc(window.t("cs.cn_linked_n",{so:acc.length}))+ '</span>':"")
+ '</span><span class="mp-note">' + esc(c.group_line||c.description||"")+ '</span></span>'
+ '<span class="prov-kind">' + badge + '</span></button>';
}).join("");
const m=connModal(mHead(esc(meta.name.toUpperCase())+ " - " + esc(window.t("cs.cn_pick_service_head")))
+ '<div class="conn-menu">' + rows + '</div>'
+ '<div class="mp-foot"><span class="mp-note">' + esc(window.t("cs.cn_reuse_note"))+ '</span>'
+ '<button class="mp-btn" data-act="close">' + esc(window.t("common.close"))+ '</button></div>',560);
m.querySelectorAll("[data-gp]").forEach(b=> b.onclick=()=>{
const con=items.find(x=> x.id===b.dataset.gp);
closeConnModal();
openAddFlow(el,con,isFirst,ctx);
});
}

function catalogCard(con){
const soon=con.status==="soon";
const dai=(con.description||"").length > 100;
const badge='<span class="prov-kind">' + esc(AUTH_BADGE[con.auth_type]?window.t(AUTH_BADGE[con.auth_type]):(con.auth_type||""))+ '</span>'
+(con.status==="beta"?' <span class="prov-kind" style="color:var(--warn-ink)">beta</span>':"")
+(soon?' <span class="prov-kind">' + esc(window.t("cs.cn_soon_badge"))+ '</span>':"");



const nutGo=con.id==="custom"?""
:'<button class="cat-x" data-coreoff="' + esc(con.id)+ '" title="' + esc(window.t("cs.cn_core_off_title"))+ '">'
+ ic("x")+ '</button>';
return '<div class="cat-card' +(soon?" soon":"")+ '" data-cat="' + esc(con.category||"Khác")+ '">'
+ nutGo
+ '<div class="cat-ico">' + iconInner(con)+ '</div>'
+ '<div class="cat-name">' + esc(con.name)+ ' ' + badge +(dai?infoBtn():"")+ '</div>'
+ '<div class="cat-desc j-clamp2">' + esc(con.description||"")+ '</div>'
+(dai?infoBody(esc(con.description)):"")
+(soon
?'<button class="gcard-btn" disabled style="opacity:.5">' + esc(window.t("cs.cn_soon_btn"))+ '</button>'
+(con.guide_url?' <a class="cat-doc" href="' + esc(safeHref(con.guide_url))+ '" target="_blank" rel="noopener">docs ↗</a>':"")
:'<button class="gcard-btn" data-connect="' + esc(con.id)+ '">' + esc(window.t("models.connect"))+ '</button>'
+(con.guide_url?' <a class="cat-doc" href="' + esc(safeHref(con.guide_url))
+ '" target="_blank" rel="noopener">' + esc(window.t("cs.cn_guide"))+ ' ↗</a>':""))
+ '</div>';
}




async function nhacCongCuThieu(m,con){
const o=m&&m.querySelector("#ctNhac");
if(!o)return;
const dau=((con.command||"")+ " " +(con.args||[]).join(" ")).toLowerCase();
if(dau.indexOf("playwright")< 0)return;
let d=null;
try{d=await(await fetch("/tools/optional")).json();}catch(e){return;}
const ct=((d&&d.tools)||[]).find(x=> x.id==="browser");
if(!ct||ct.trang_thai==="san_sang")return;
o.innerHTML='<div class="conn-risk">' + WARN_ICON + ' ' + esc(window.t("cs.ct_nhac_browser"))
+ ' <a href="#" id="ctDiToi">' + esc(window.t("cs.ct_toi_trang"))+ ' ↗</a></div>';
const a=o.querySelector("#ctDiToi");
if(a)a.onclick=(e)=>{
e.preventDefault();
try{m.remove();}catch(err){}
try{Alpine.store("nav").go("plugins");}catch(err){}
};
}

function openAddFlow(el,con,isFirst,ctx){
if(!con)return;
if(con.id==="custom")return openMcpForm(el);
if(con.auth_type==="qr")return openQrFlow(el,con,isFirst);
if(con.auth_type==="oauth")return openOauthFlow(el,con,ctx);
openApikeyFlow(el,con,isFirst,ctx);
}




function fieldsHtml(con,rows){
return(con.fields||[]).map(f=>
'<label class="mcp-lb">' + esc(f.label||f.key)
+(f.multiline
?'<textarea class="js-input" data-f="' + esc(f.key)+ '" rows="' + rows + '" placeholder="' + esc(f.placeholder||"")+ '">' + esc(f.default||"")+ '</textarea>'
:'<input class="js-input" data-f="' + esc(f.key)+ '" placeholder="' + esc(f.placeholder||"")+ '" value="' + esc(f.default||"")+ '">')
+ '</label>').join("");
}

function openApikeyFlow(el,con,isFirst,ctx){
const hasSteps=con.steps&&con.steps.length;
const fields=fieldsHtml(con,5);
const m=connModal(mHead(esc(window.t("cs.cn_connect_head"))+ " " + esc((con.name||"").toUpperCase()))
+ '<div class="conn-form">'

+(con.risk?'<div class="conn-risk">' + WARN_ICON + ' ' + esc(con.risk)+ '</div>':"")



+ '<div id="ctNhac"></div>'

+(hasSteps?stepsHtml(con)
:(con.guide?'<div class="conn-guide">' + esc(con.guide)+(con.guide_url?' <a href="' + esc(safeHref(con.guide_url))+ '" target="_blank" rel="noopener">' + esc(window.t("cs.cn_guide"))+ ' ↗</a>':"")+ '</div>':""))
+ oauthWizard(con)
+ reuseHtml(reuseDonors(con,ctx))
+ jsonDropHtml(con)
+ fields
+ '<label class="mcp-lb">' + esc(window.t("cs.cn_label_long"))+ '<input class="js-input" id="cLabel"></label>'
+ '</div>'
+ '<div class="mp-foot"><span class="mp-note" id="cErr"></span><div><button class="mp-btn" data-act="close">' + esc(window.t("common.cancel"))+ '</button><button class="mp-btn primary" id="cGo">' + esc(window.t("models.connect"))+ '</button></div></div>');
wireWizCommon(m);wireJsonDrop(m);wireReuse(m);
nhacCongCuThieu(m,con);
m.querySelector("#cGo").onclick=async()=>{
const fieldsVal={};
m.querySelectorAll("[data-f]").forEach(inp=>{fieldsVal[inp.dataset.f]=inp.value.trim();});
const missing=missingField(m,con);
const err=m.querySelector("#cErr"),go=m.querySelector("#cGo");
if(missing){err.textContent=window.t("cs.cn_missing")+ " " + missing;return;}
go.disabled=true;go.textContent=window.t("cs.cn_checking_key");err.textContent="";
const r=await postJson("/connect/add",{connector_id:con.id,fields:fieldsVal,
label:m.querySelector("#cLabel").value.trim(),reuse_from:m._reuseFrom||"",
force:!!m._forceAdd});
if(!r.ok){
err.textContent=r.error||window.t("app.err_cap");


if(r.can_force){m._forceAdd=true;go.textContent=window.t("cs.cn_force_add");}
else{go.textContent=window.t("models.connect");}
go.disabled=false;return;
}
m.querySelector(".conn-form").innerHTML='<div class="conn-ok">' + CHECK_ICON + ' ' + esc(window.t("cs.cn_added"))+ ' <b>' + esc(r.label||con.name)+ '</b> (' + esc(window.t("cs.cn_tools_n",{so:r.tools||0}))+ ')'
+(isFirst?'<div class="conn-hint">' + esc(window.t("cs.cn_hint_pos"))+ '</div>':"")+ '</div>';
go.style.display="none";
setTimeout(()=>{closeConnModal();renderConnect(el);},1600);
};
}



async function moiGoiDiKem(el,pack){
if(pack&&!window.JavisPacks&&window.JavisNapCham)await window.JavisNapCham.cho("packs");
if(!pack||!window.JavisPacks||typeof window.JavisPacks.caiGoiKho !=="function")return "";
return window.JavisPacks.caiGoiKho(pack,{batSan:true,sauKhiCai:()=> renderConnect(el)});
}

function openQrFlow(el,con,isFirst){
const risk=con.risk?'<div class="conn-risk">' + WARN_ICON + ' ' + esc(con.risk)+ '</div>':"";
const guide=con.guide
?'<div class="conn-guide">' + esc(con.guide)
+(con.guide_url?' <a href="' + esc(safeHref(con.guide_url))
+ '" target="_blank" rel="noopener">' + esc(window.t("cs.cn_guide_full"))+ ' ↗</a>':"")
+ '</div>'
:"";
const m=connModal(mHead(esc(window.t("cs.cn_connect_head"))+ " " + esc((con.name||"").toUpperCase()))
+ '<div class="conn-form">' + risk + guide
+ '<label class="mcp-lb">' + esc(window.t("cs.cn_label_short"))+ '<input class="js-input" id="qLabel"></label>'
+ '<button class="mp-btn primary" id="qGo">' + esc(window.t(con.risk?"cs.cn_qr_risk":"cs.cn_qr_show"))+ '</button>'
+ '<div id="qrZone"></div></div>'
+ '<div class="mp-foot"><span class="mp-note" id="qErr"></span><button class="mp-btn" data-act="close">' + esc(window.t("common.close"))+ '</button></div>');
m.querySelector("#qGo").onclick=async()=>{
const err=m.querySelector("#qErr");
err.textContent="";
const r=await postJson("/connect/zalo/start",{label:m.querySelector("#qLabel").value.trim()});
if(!r.ok){err.textContent=r.error||window.t("app.err_cap");return;}
m.querySelector("#qGo").style.display="none";
const zone=m.querySelector("#qrZone");
zone.innerHTML='<div class="mp-note" style="margin-top:8px">' + esc(window.t("cs.cn_qr_booting"))+ '</div>';
_connPoll=setInterval(async()=>{
let st;
try{st=await(await fetch("/connect/zalo/status?sid=" + encodeURIComponent(r.sid))).json();}catch(e){return;}
if(st.state==="qr"&&st.qr){
zone.innerHTML='<img class="qr-img" src="' + st.qr + '"><div class="mp-note">' + esc(window.t("cs.cn_qr_howto"))+ '</div>';
}else if(st.state==="done"){
clearInterval(_connPoll);_connPoll=null;
zone.innerHTML='<div class="conn-ok">' + CHECK_ICON + ' ' + esc(window.t("cs.cn_signed_in"))+ ' <b>' + esc(st.label||"Zalo")+ '</b>'
+(isFirst?'<div class="conn-hint">' + esc(window.t("cs.cn_hint_zalo"))+ '</div>':"")+ '</div>';
setTimeout(()=>{
closeConnModal();renderConnect(el);



moiGoiDiKem(el,con.companion_pack);
},1800);
}else if(st.state==="error"){
clearInterval(_connPoll);_connPoll=null;
zone.innerHTML="";
err.textContent=st.error||window.t("cs.cn_signin_err");
m.querySelector("#qGo").style.display="";
}
},1500);
};
}



function oauthWizard(con){

if(con.steps&&con.steps.length)return "";
const s=con.setup||{};
const hasLinks=Array.isArray(s.links)&&s.links.length;
if(!hasLinks&&!s.redirect)return "";
let h='<div class="conn-wizard">';
if(hasLinks){
h +='<div class="wiz-links">' + s.links.map(l=>
'<button type="button" class="mp-btn wiz-open" data-url="' + esc(l.url)+ '">' + esc(l.label)+ ' ↗</button>'
).join("")+ '</div>';
}
if(s.redirect){
h +='<label class="mcp-lb">' + esc(window.t("cs.cn_redirect_lbl"))+ '<div class="wiz-copy"><input class="js-input" id="wizRedirect" readonly value="' + esc(_redirectUri())+ '">'
+ '<button type="button" class="mp-btn wiz-copy-btn" id="wizCopy">' + esc(window.t("cs.cn_copy"))+ '</button></div></label>';
}
return h + '</div>';
}


function _redirectUri(){



return location.origin.replace("://127.0.0.1","://localhost")+ "/connect/oauth/callback";
}
function redirectCopyBox(){
const uri=_redirectUri();
return '<div class="wiz-copy"><input class="js-input" readonly value="' + esc(uri)+ '">'
+ '<button type="button" class="mp-btn wiz-copy-btn">' + esc(window.t("cs.cn_copy"))+ '</button></div>';
}


function domainCopyBox(){
const host=location.hostname==="127.0.0.1"?"localhost":location.hostname;
return '<div class="wiz-copy"><input class="js-input" readonly value="' + esc(host)+ '">'
+ '<button type="button" class="mp-btn wiz-copy-btn">' + esc(window.t("cs.cn_copy"))+ '</button></div>';
}
function stepsHtml(con){
const st=con.steps||[];
if(!st.length)return "";
return '<ol class="conn-steps">' + st.map(s=>
'<li>' + esc(s.text)
+(s.link?' <button type="button" class="mp-btn wiz-open step-link" data-url="' + esc(s.link)+ '">' + esc(s.link_label||window.t("cs.cn_open_page"))+ ' ↗</button>':"")
+(s.copy==="redirect"?redirectCopyBox():s.copy==="domain"?domainCopyBox():"")
+ '</li>').join("")+ '</ol>';
}
function wireWizCommon(m){
m.querySelectorAll(".wiz-open").forEach(b=>{b.onclick=()=> window.open(b.dataset.url,"_blank","noopener");});
m.querySelectorAll(".wiz-copy-btn").forEach(btn=> btn.onclick=async()=>{
const inp=btn.parentElement.querySelector("input");
if(!inp)return;
try{await navigator.clipboard.writeText(inp.value);}
catch(e){inp.select();try{document.execCommand("copy");}catch(_){}}
btn.innerHTML=esc(window.t("cs.ac_copied"))+ " " + CHECK_ICON;
setTimeout(()=>{btn.textContent=window.t("cs.cn_copy");},1400);
});
}
function hasClientFields(con){
const ks=(con.fields||[]).map(f=> f.key);
return ks.includes("client_id")&&ks.includes("client_secret");
}
function jsonDropHtml(con){


if(!hasClientFields(con)||con.group !=="google")return "";
return '<div class="json-drop" id="jsonDrop"><span id="jdMsg">' + ic("file-code")+ ' ' + esc(window.t("cs.cn_jsondrop"))+ '</span>'
+ '<input type="file" accept=".json,application/json" style="display:none"></div>';
}
function wireJsonDrop(m){
const z=m.querySelector("#jsonDrop");
if(!z)return;
const file=z.querySelector('input[type="file"]');
const msg=z.querySelector("#jdMsg");
const fill=(txt)=>{
let c=null;
try{const d=JSON.parse(txt);c=d.web||d.installed||d;}catch(e){}
if(!c||!c.client_id){
z.classList.remove("ok");z.classList.add("bad");
msg.innerHTML=WARN_ICON + " " + esc(window.t("cs.cn_json_bad"));
return;
}
const idI=m.querySelector('[data-f="client_id"]'),scI=m.querySelector('[data-f="client_secret"]');
if(idI)idI.value=c.client_id||"";
if(scI)scI.value=c.client_secret||"";
z.classList.remove("bad");z.classList.add("ok");
msg.innerHTML=CHECK_ICON + " " + esc(window.t("cs.cn_json_ok"))+ " (" + esc((c.client_id||"").slice(0,28))+ "…)"
+(c.client_secret?"":" " + esc(window.t("cs.cn_json_nosecret")));
};
z.onclick=()=> file.click();
file.onchange=()=>{if(file.files[0])file.files[0].text().then(fill);};
z.ondragover=(e)=>{e.preventDefault();z.classList.add("over");};
z.ondragleave=()=> z.classList.remove("over");
z.ondrop=(e)=>{
e.preventDefault();z.classList.remove("over");
const f=e.dataTransfer.files&&e.dataTransfer.files[0];
if(f)f.text().then(fill);
};
}
function reuseDonors(con,ctx){
if(!ctx||!con.group||!hasClientFields(con))return[];
return(ctx.conns||[]).filter(x=>{
const cc=(ctx.byId||{})[x.connector_id]||{};
return cc.group===con.group&&hasClientFields(cc);
});
}
function reuseHtml(donors){
if(!donors.length)return "";
return '<div class="reuse-row"><span class="mp-note">' + esc(window.t("cs.cn_reuse_row"))+ '</span>'
+ '<select class="js-input" id="reuseSel">' + donors.map(d=>
'<option value="' + esc(d.id)+ '">' + esc(d.label||d.id)+ '</option>').join("")+ '</select>'
+ '<button type="button" class="mp-btn" id="reuseBtn">' + esc(window.t("cs.cn_reuse_btn"))+ '</button></div>';
}
function wireReuse(m){
const btn=m.querySelector("#reuseBtn");
if(!btn)return;
btn.onclick=()=>{
m._reuseFrom=m.querySelector("#reuseSel").value;
["client_id","client_secret"].forEach(k=>{
const i=m.querySelector('[data-f="' + k + '"]');
if(i){i.value="";i.placeholder=window.t("cs.cn_reuse_ph");i.disabled=true;}
});
btn.innerHTML=CHECK_ICON + " " + esc(window.t("cs.cn_reuse_ok"));btn.disabled=true;
};
}

function missingField(m,con){
let missing="";
m.querySelectorAll("[data-f]").forEach(inp=>{
const k=inp.dataset.f,v=inp.value.trim();
const fd=(con.fields||[]).find(x=> x.key===k)||{};
const reused=m._reuseFrom&&(k==="client_id"||k==="client_secret");
if(!v&&!fd.optional&&!reused)missing=fd.label||k;
});
return missing;
}

function openOauthFlow(el,con,ctx){



const hasSteps=con.steps&&con.steps.length;
const fields=fieldsHtml(con,4);
const m=connModal(mHead(esc(window.t("cs.cn_connect_head"))+ " " + esc((con.name||"").toUpperCase()))
+ '<div class="conn-form">'

+(con.risk?'<div class="conn-risk">' + WARN_ICON + ' ' + esc(con.risk)+ '</div>':"")
+(hasSteps?stepsHtml(con)
:'<div class="conn-guide">' + esc(con.guide||window.t("cs.cn_oauth_guide"))
+(con.guide_url?' <a href="' + esc(safeHref(con.guide_url))+ '" target="_blank" rel="noopener">' + esc(window.t("cs.cn_guide"))+ ' ↗</a>':"")+ '</div>')
+ oauthWizard(con)
+ reuseHtml(reuseDonors(con,ctx))
+ jsonDropHtml(con)
+ fields
+ '<button class="mp-btn primary" id="oGo">' + esc(window.t(fields?"cs.cn_oauth_save_open":"cs.cn_oauth_open"))+ '</button></div>'
+ '<div class="mp-foot"><span class="mp-note" id="oErr"></span><button class="mp-btn" data-act="close">' + esc(window.t("common.close"))+ '</button></div>');
wireWizCommon(m);wireJsonDrop(m);wireReuse(m);
m.querySelector("#oGo").onclick=async()=>{
const err=m.querySelector("#oErr"),go=m.querySelector("#oGo");
const fieldsVal={};
m.querySelectorAll("[data-f]").forEach(inp=>{fieldsVal[inp.dataset.f]=inp.value.trim();});
const missing=missingField(m,con);
if(missing){err.textContent=window.t("cs.cn_missing")+ " " + missing;return;}
go.disabled=true;err.textContent="";
const r=await postJson("/connect/oauth/start",{connector_id:con.id,fields:fieldsVal,
reuse_from:m._reuseFrom||""});
go.disabled=false;
if(!r.ok){err.textContent=r.error||window.t("app.err_cap");return;}
window.open(r.url,"_blank");
err.textContent=window.t("cs.cn_oauth_after");
};
}

function openPermPicker(el,c,con){
const DESC={readonly:"cs.cn_pd_readonly",safe:"cs.cn_pd_safe",full:"cs.cn_pd_full"};
const opts=["readonly","safe","full"].map(p=>
'<button class="conn-menu-btn" data-p="' + p + '">' + permChip(p)+ ' <span class="mp-note">' + esc(window.t(DESC[p]))+ '</span></button>').join("");
const m=connModal(mHead(esc(window.t("cs.cn_perm_head"))+ " " + esc(c.label||""))+ '<div class="conn-menu">' + opts + '</div>'
+ '<div class="mp-foot"><button class="mp-btn" data-act="close">' + esc(window.t("common.cancel"))+ '</button></div>');
m.querySelectorAll("[data-p]").forEach(b=> b.onclick=async()=>{
const p=b.dataset.p;
if(p==="full")return openFullAck(el,c,con);
await postJson("/connect/update",{id:c.id,perm:p});
closeConnModal();renderConnect(el);
});
}
function openFullAck(el,c,con){
const text=(con&&con.risk)?con.risk:window.t("cs.cn_full_risk");
const m=connModal(mHead(WARN_ICON + " " + esc(window.t("cs.cn_full_head")))
+ '<div class="conn-form"><div class="conn-risk">' + esc(text)+ '</div>'
+ '<label style="display:flex;gap:8px;align-items:center;cursor:pointer;font-size:14px"><input type="checkbox" id="ackChk"> ' + esc(window.t("cs.cn_full_ack"))+ '</label></div>'
+ '<div class="mp-foot"><button class="mp-btn" data-act="close">' + esc(window.t("common.cancel"))+ '</button><button class="mp-btn primary" id="ackGo" disabled>' + esc(window.t("cs.cn_full_btn"))+ '</button></div>');
m.querySelector("#ackChk").onchange=(e)=>{m.querySelector("#ackGo").disabled=!e.target.checked;};
m.querySelector("#ackGo").onclick=async()=>{
await postJson("/connect/update",{id:c.id,perm:"full"});
closeConnModal();renderConnect(el);
};
}

function openAccountMenu(el,c,con){
const m=connModal(mHead(esc(c.label||window.t("cs.cn_account_fallback")))
+ '<div class="conn-menu">'
+((c.connector_id||"custom")==="custom"
?'<button class="conn-menu-btn" data-m="edit">' + ic("settings")+ ' ' + esc(window.t("cs.mf_menu_edit"))+ '</button>':"")
+ '<button class="conn-menu-btn" data-m="test">' + ic("rotate-cw")+ ' ' + esc(window.t("cs.cn_menu_test"))+ '</button>'
+ '<button class="conn-menu-btn" data-m="rekey">' + ic("repeat")+ ' ' + esc(window.t("cs.cn_menu_rekey"))+ '</button>'
+ '<button class="conn-menu-btn" data-m="default"' +(c.is_default?" disabled":"")+ '>' + ic("star")+ ' ' + esc(window.t("cs.cn_menu_default"))+ '</button>'
+ '<button class="conn-menu-btn" data-m="rename">' + ic("pencil")+ ' ' + esc(window.t("cs.fm_rename"))+ '</button>'
+ '<button class="conn-menu-btn" data-m="perm">' + ic("shield")+ ' ' + esc(window.t("cs.cn_menu_perm"))+ ' (' + esc(PERM_META[c.perm]?window.t(PERM_META[c.perm].key):c.perm)+ ')</button>'
+ '<button class="conn-menu-btn" data-m="deny">' + ic("ban")+ ' ' + esc(window.t("cs.cn_menu_deny"))+((c.deny_tools||[]).length?" (" + c.deny_tools.length + ")":"")+ '</button>'
+(con&&con.cred_dir?'<button class="conn-menu-btn" data-m="relogin">' + ic("key")
+ ' ' + esc(window.t("cs.cn_menu_relogin"))+ '</button>':"")
+ '<button class="conn-menu-btn" data-m="audit">' + ic("scroll")+ ' ' + esc(window.t("cs.cn_menu_audit"))+ '</button>'
+ '<button class="conn-menu-btn" data-m="toggle">' + esc(c.enabled?"○ " + window.t("cs.cn_menu_pause"):"● " + window.t("cs.cn_menu_resume"))+ '</button>'
+ '<button class="conn-menu-btn danger" data-m="del">' + ic("trash-2")+ ' ' + esc(window.t("cs.cn_menu_del"))+ '</button>'
+ '</div><div class="mp-foot"><span class="mp-note" id="cmNote"></span><button class="mp-btn" data-act="close">' + esc(window.t("common.close"))+ '</button></div>');
const note=m.querySelector("#cmNote");
m.querySelectorAll("[data-m]").forEach(b=> b.onclick=async()=>{
const act=b.dataset.m;
if(act==="test"){
note.textContent=window.t("cs.cn_testing");
const r=await postJson("/connect/test",{id:c.id});
note.innerHTML=r.ok?CHECK_ICON + " OK - " + esc(window.t("cs.cn_tools_n",{so:r.tools||0}))+(r.label?" (" + esc(r.label)+ ")":""):WARN_ICON + " " + esc(r.error||window.t("cs.cn_error_low"));
}else if(act==="edit"){
closeConnModal();openMcpForm(el,c);
}else if(act==="rekey"){
closeConnModal();reconnectAccount(el,c,con);
}else if(act==="default"){
await postJson("/connect/default",{id:c.id});closeConnModal();renderConnect(el);
}else if(act==="rename"){
const v=prompt(window.t("cs.fm_new_name"),c.label||"");if(v===null)return;
await postJson("/connect/update",{id:c.id,label:v.trim()});closeConnModal();renderConnect(el);
}else if(act==="perm"){
openPermPicker(el,c,con);
}else if(act==="deny"){
const v=prompt(window.t("cs.cn_deny_prompt"),(c.deny_tools||[]).join(", "));
if(v===null)return;
await postJson("/connect/update",{id:c.id,deny_tools:v.split(",").map(x=> x.trim()).filter(Boolean)});
closeConnModal();renderConnect(el);
}else if(act==="relogin"){



if(!confirm(window.t("cs.cn_relogin_confirm",{ten:c.label||""})))return;
note.textContent=window.t("cs.cn_deleting");
const r=await postJson("/connect/relogin",{id:c.id});
note.innerHTML=(r&&r.ok?CHECK_ICON:WARN_ICON)+ " " + esc((r&&(r.message||r.error))||window.t("app.err_cap"));
}else if(act==="audit"){
openAuditModal(c);
}else if(act==="toggle"){
await postJson("/connect/toggle",{id:c.id});closeConnModal();renderConnect(el);
}else if(act==="del"){
closeConnModal();openPurgeModal(el,c,con);
}
});
}

function _dungLuong(b){
b=Number(b||0);
if(!b)return "";
if(b < 1024)return b + " B";
if(b < 1024*1024)return Math.round(b / 1024)+ " KB";
return(b / 1024 / 1024).toFixed(1)+ " MB";
}




function pgDau(tieuDe,phu,con){
return '<div class="pkm-dau">'
+ '<span class="pkm-ico">' + iconInner(con||{icon:"plug"})+ '</span>'
+ '<div class="pkm-chu"><div class="pkm-ten">' + tieuDe + '</div>'
+(phu?'<div class="pkm-phu">' + phu + '</div>':"")+ '</div>'
+ '<button class="mp-x" data-act="close" title="' + esc(window.t("common.close"))+ '">'
+ X_ICON + '</button></div>';
}




function pgChan(hop,html){
if(!hop)return null;
const cu=hop.querySelector(".pkm-chan");
if(cu)cu.remove();
const el=document.createElement("div");
el.className="pkm-chan";
el.innerHTML=html;
hop.appendChild(el);
el.querySelectorAll('[data-act="close"]').forEach(b=> b.onclick=closeConnModal);
return el;
}

function pgPhu(ten,dichVu){
return esc(ten||"")
+(dichVu?' <span class="pkm-nhe">· ' + esc(dichVu)+ '</span>':"");
}

async function openPurgeModal(el,c,con){










let d;
connModal(pgDau(esc(window.t("cs.cn_pg_head")),pgPhu(c.label,con&&con.name),con)
+ '<div class="pkm-than" id="pgBody"><div class="pkm-danh"><div class="pkm-quay"></div>'
+ '<div>' + esc(window.t("cs.cn_pg_checking"))+ '</div></div></div>',0,true);
try{d=await(await fetch("/connect/purge-plan?id=" + encodeURIComponent(c.id))).json();}
catch(e){d={ok:false,error:String(e)};}
const body=document.getElementById("pgBody");
if(!body)return;
const hop=body.parentNode;



function cut(mau,chu){
body.innerHTML='<div class="pkm-canh ' + mau + '">'
+ '<div class="pkm-canh-tieu">' + ic("triangle-alert")
+ esc(window.t("cs.cn_pg_head"))+ '</div><div>' + esc(chu)+ '</div></div>';
pgChan(hop,'<button class="mp-btn" data-act="close">'
+ esc(window.t("common.close"))+ '</button>');
}
if(!d||!d.ok){cut("do",(d&&d.error)||window.t("cs.cn_pg_read_err"));return;}
if(d.busy){cut("vang",window.t("cs.cn_pg_busy"));return;}

const muc=(d.items||[]).map(function(i){
const co=_dungLuong(i.bytes);
return '<li>' + esc(i.label)+(i.n > 1?' <b>&times;' + i.n + '</b>':"")
+(co?' <span class="pkm-nhe">(' + co + ')</span>':"")
+(i.note?'<div class="pkm-o-phu">' + esc(i.note)+ '</div>':"")
+ '</li>';
}).join("");



const nang=!!d.warning;
body.innerHTML=
(nang?'<div class="pkm-canh vang"><div class="pkm-canh-tieu">' + ic("triangle-alert")
+ esc(window.t("cs.cn_pg_warn_head"))+ '</div><div>' + esc(d.warning)
+ '</div></div>':"")
+ '<div class="pkm-canh do"><div class="pkm-canh-tieu">' + ic("trash-2")
+ esc(window.t("cs.cn_pg_lost"))+ '</div><ul class="pkm-mat">' + muc + '</ul></div>'


+ '<button class="pkm-gat" id="pgAudit" type="button" aria-pressed="false">'
+ '<span><span class="pkm-gat-t">' + esc(window.t("cs.cn_pg_audit"))+ '</span>'
+ '<span class="pkm-gat-s">' + esc(window.t("cs.cn_pg_audit_note"))+ '</span></span>'
+ '<span class="pkm-cong"><span></span></span></button>'
+(nang?'<div class="pkm-canh do"><div class="pkm-canh-tieu">' + ic("pen-line")
+ esc(window.t("cs.cn_pg_type_a"))+ ' ' + esc(d.label)+ ' '
+ esc(window.t("cs.cn_pg_type_b"))+ '</div>'
+ '<input class="mp-input" id="pgName" placeholder="'
+ esc(window.t("cs.cn_pg_type_ph"))+ '"></div>':"");

pgChan(hop,'<span class="mp-note" id="pgNote"></span>'
+ '<button class="mp-btn" data-act="close">' + esc(window.t("common.cancel"))+ '</button>'
+ '<button class="mp-btn danger" id="pgTrash">'
+ esc(window.t(nang?"cs.cn_pg_trash":"cs.cn_menu_del"))+ '</button>'
+(nang?'<button class="mp-btn danger" id="pgHard">'
+ esc(window.t("cs.cn_pg_hard"))+ '</button>':""));

const gat=document.getElementById("pgAudit");
if(gat)gat.onclick=()=> gat.setAttribute("aria-pressed",
gat.getAttribute("aria-pressed")==="true"?"false":"true");

const note=document.getElementById("pgNote");
async function chay(hard){
note.textContent=window.t("cs.cn_deleting");
const r=await postJson("/connect/delete",{
id:c.id,hard:!!hard,
purge_audit:!!(gat&&gat.getAttribute("aria-pressed")==="true")
});
if(!r||!r.ok){
note.innerHTML=WARN_ICON + " " + esc((r&&r.error)||window.t("app.err_cap"));
return;
}
closeConnModal();
renderConnect(el);
}
const nutTrash=document.getElementById("pgTrash");
if(nutTrash)nutTrash.onclick=()=> chay(false);
const nutHard=document.getElementById("pgHard");
if(nutHard)nutHard.onclick=()=>{
const v=(document.getElementById("pgName")||{}).value||"";
if(v.trim()!==(d.label||"").trim()){
note.innerHTML=WARN_ICON + " " + esc(window.t("cs.cn_pg_name_mismatch"));
return;
}
chay(true);
};
}

async function openAuditModal(c){
const m=connModal(mHead(esc(window.t("cs.cn_audit_head"))+ " " + esc(c.label||""))+ '<div class="conn-audit" id="audBody">' + esc(window.t("common.loading"))+ '</div>'
+ '<div class="mp-foot"><button class="mp-btn" data-act="close">' + esc(window.t("common.close"))+ '</button></div>',640);
let d;
try{d=await(await fetch("/connect/audit?limit=80&id=" + encodeURIComponent(c.id))).json();}catch(e){d={entries:[]};}
const rows=(d.entries||[]).map(e=>
'<div class="aud-row' +(e.ok?"":" bad")+ '"><span class="aud-ts">' + esc((e.ts||"").replace("T"," "))+ '</span> '
+ esc(e.tool||"")+ ' <span class="mp-note">' + esc(e.mode||"")+ "/" + esc(e.cls||"")+ " · " +(e.ms||0)+ "ms</span>"
+(e.ok?"":'<div class="aud-err">' + esc(e.err||"")+ '</div>')+ '</div>').join("");
m.querySelector("#audBody").innerHTML=rows||'<div class="mp-note">' + esc(window.t("cs.cn_audit_empty"))+ '</div>';
}


function ambientName(name){
const n=String(name||"");
if(/^claude\.ai /i.test(n))return n.slice(10);
if(n.startsWith("plugin:"))return n.split(":").pop()||n;
return n;
}
function ambientHost(s){
const u=s.url||"";
if(!u)return s.command||"";
try{return new URL(u).host;}catch(e){return u;}
}
function ambientCard(s,kind){
const ok=s.connected;
const host=ambientHost(s);
return '<div class="prov-card amb-card' +(ok?"":" amb-off")+ '" title="' + esc(s.name)+ '">'
+ '<div class="prov-head"><span class="prov-shield ' +(ok?"on":"")+ '">' + _shield(ok)+ '</span>'
+ '<div class="prov-info"><div class="prov-name">' + esc(ambientName(s.name))
+ ' <span class="prov-kind">' + esc(kind||"claude code")+ '</span></div>'
+ '<div class="prov-status ' +(ok?"on":"")+ '">'
+(ok?ic("circle",{cls:"ic-fill ic-ok"})+ " " + esc(window.t("cs.cn_amb_ok"))
:WARN_ICON + " " + esc(s.status))
+(host?' <span class="amb-host">· ' + esc(host)+ '</span>':"")
+ '</div></div></div></div>';
}


function ambientList(list,kind,emptyKey){
if(!list.length)return '<div class="mp-empty">' + esc(window.t(emptyKey))+ '</div>';
const on=list.filter(s=> s.connected);
const off=list.filter(s=> !s.connected);
return on.map(s=> ambientCard(s,kind)).join("")
+(on.length?"":'<div class="mp-empty">' + esc(window.t("cs.cn_amb_none_ok"))+ '</div>')
+(off.length
?'<div class="amb-hidden"><span>' + esc(window.t("cs.cn_amb_off_n",{count:off.length}))+ '</span>'
+ '<button class="mp-btn" type="button" data-amb-show>' + esc(window.t("cs.cn_amb_show"))+ '</button></div>'
+ '<div class="amb-off-list" hidden>' + off.map(s=> ambientCard(s,kind)).join("")+ '</div>'
:"");
}


let _mcpTab="danoi";

async function renderConnect(el){
el.innerHTML=`<div class="pg-loading pg-page">${esc(t("common.loading"))}</div>`;
let d;
try{d=await(await fetch("/connect/catalog")).json();}catch(e){el.innerHTML=placeholder("mcp",window.t("cs.cn_load_err"));return;}
const cat=d.catalog||[];
const conns=d.connections||[];
const byId={};
cat.forEach(c=> byId[c.id]=c);
byId.custom={id:"custom",name:window.t("cs.cn_custom_name"),icon:"star",category:"Khác",
description:window.t("cs.cn_custom_desc"),auth_type:"apikey"};
const st=await freshSettings();
const main=(st.model&&st.model.main)||{};
const provs=(st.model&&st.model.providers)||[];




const MCP_PROVIDERS=["anthropic-cli","openrouter","openai","anthropic-api","gemini","groq","deepseek","ollama","ollama-local","openai-compat","anthropic-compat"];
const mainLabel=(provs.find(p=> p.id===main.provider)||{}).label||main.provider||"-";
let warn="";


if(main.provider !=="openai-oauth"&&!MCP_PROVIDERS.includes(main.provider)){
warn=`<div class="gcard" style="border:1px solid var(--warn-ink);background:rgba(185,130,31,.10);max-width:740px;margin-bottom:14px"><div class="gcard-meta" style="opacity:1">${WARN_ICON} ${esc(window.t("cs.cn_w_notool_a"))} <b>${esc(mainLabel)}</b> ${esc(window.t("cs.cn_w_notool_b"))} <b>Models</b>.</div></div>`;
}
const groups={};
conns.forEach(c=>{const k=c.connector_id||"custom";(groups[k]=groups[k]||[]).push(c);});
const connectedHtml=Object.keys(groups).map(cid=>
connectorCard(byId[cid]||{id:cid,name:cid,icon:"plug"},groups[cid])).join("");
const cats=Array.from(new Set(cat.map(c=> c.category||"Khác")));
const removed=d.removed||[];
const orphans=d.orphans||[];











const moCoiKho=orphans.filter(o=> !o.co_trong_kho);
const banMoCoi=orphans.length
?'<div class="conn-guide" style="border-left:3px solid var(--warn,#e0a33e);padding-left:10px;margin-bottom:12px">'
+ WARN_ICON + ' <b>' + esc(window.t("cs.cn_orphan_head",{count:orphans.length}))+ '</b> '
+ orphans.map(o=> esc(o.label)).join(", ")+ '. '
+(orphans.some(o=> o.co_trong_kho)
?esc(window.t("cs.cn_orphan_local"))+ ' ':"")
+(moCoiKho.length

?infoBtn()+ infoBody(esc(window.t("cs.cn_orphan_store")))


+ '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px">'
+ Array.from(new Set(moCoiKho.map(o=> o.connector_id))).map(cid=>
'<button class="gcard-btn" style="width:auto;flex:none" data-mocoi="' + esc(cid)
+ '">' + esc(window.t("cs.cn_orphan_btn",{ten:cid}))+ '</button>').join("")
+ '</div>'
:"")
+ '</div>'
:"";


const banDiKem=(d.companions||[]).filter(c=> c.state !=="installed").map(c=>
'<div class="conn-guide" style="border-left:3px solid var(--warn,#e0a33e);padding-left:10px;margin-bottom:12px">'
+ WARN_ICON + ' ' + esc(window.t(c.state==="disabled"?"cs.cn_companion_disabled":"cs.cn_companion_missing",
{ten:c.name,goi:c.pack}))
+ '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;align-items:center">'
+ '<button class="gcard-btn" style="width:auto;flex:none" data-dikem="' + esc(c.pack)+ '" data-dikem-tt="' + esc(c.state)+ '">'
+ esc(window.t(c.state==="disabled"?"cs.cn_companion_enable":"cs.cn_companion_install"))+ '</button>'
+ '<span class="mp-note" data-dikem-note="' + esc(c.pack)+ '"></span></div></div>').join("");
const khuDaGo=removed.length
?'<details class="cview-section"><summary><h3 style="display:inline">◆ ' + esc(window.t("cs.cn_removed_head"))+ ' '
+ '<span style="opacity:.5">' + esc(window.t("cs.cn_removed_n",{count:removed.length}))+ '</span></h3></summary>'
+ '<div class="gcard-meta" style="max-width:740px;margin-top:10px">' + esc(window.t("cs.cn_removed_desc"))+ '</div>'
+ '<div class="prov-list" style="margin-top:12px">'
+ removed.map(r=> '<div class="prov-row"><div class="prov-ico">' + iconInner(r)+ '</div>'
+ '<div class="prov-main"><div class="prov-name">' + esc(r.name)+ '</div>'
+ '<div class="prov-meta">' + esc(nhanDanhMuc(r.category))+ '</div></div>'
+ '<button class="gcard-btn" data-coreon="' + esc(r.id)+ '">' + esc(window.t("store.reinstall"))+ '</button></div>').join("")
+ '</div></details>'
:"";
el.innerHTML=warn + banMoCoi + banDiKem






+ '<div id="mcpTabDaNoi"' +(_mcpTab==="danoi"?"":" hidden")+ '>'
+ '<div class="cview-section"><h3>◆ ' + esc(window.t("cs.cn_connected_head"))+ ' <span style="opacity:.5" id="connCount" data-n="' + conns.length + '">' + esc(window.t("cs.cn_account_n",{so:conns.length}))+ '</span>' + infoBtn()+ '</h3>'
+ infoBody(esc(window.t("cs.cn_intro")))
+(conns.length > 3?'<input class="js-input conn-search" id="connQ" type="search" placeholder="' + esc(window.t("cs.cn_conn_search_ph"))+ '">':"")
+ '<div class="gcard-meta" style="max-width:740px">'
+ '<label style="cursor:pointer"><input type="checkbox" id="mcpStrict" ' +(d.strict?"checked":"")+ '> ' + esc(window.t("cs.cn_strict"))+ '</label></div>'

+ '<div class="prov-list" id="mcpGithub" style="margin-top:12px"></div>'
+ '<div class="prov-list" id="connList" style="margin-top:12px">' +(connectedHtml||'<div class="mp-empty">' + esc(window.t("cs.cn_empty_a"))+ ' <b>' + esc(window.t("cs.cn_tab_sanco"))+ '</b> ' + esc(window.t("cs.cn_empty_b"))+ '</div>')+ '</div>'


+ '<div class="prov-list" id="mcpMessenger"></div>'
+ '<div class="mp-empty" id="connNone" hidden>' + esc(window.t("cs.cn_conn_search_none"))+ '</div></div>'


+ '<div class="conn-guide" style="border:1px dashed var(--border);border-radius:12px;'
+ 'padding:14px 16px;margin-top:14px;display:flex;flex-wrap:wrap;align-items:center;gap:12px">'
+ '<span style="flex:1;min-width:240px">' + esc(window.t("cs.cn_more_services"))+ '</span>'
+ '<button class="mp-btn" id="mcpDiSanCo">' + esc(window.t("cs.cn_tab_sanco"))+ '</button>'
+ '<button class="mp-btn primary" id="mcpDiKho">Javis Store</button></div>'
+ '<details class="cview-section amb-details" id="ambWrap"><summary><h3 style="display:inline">◆ ' + esc(window.t("cs.cn_amb_head"))+ ' <span style="opacity:.5">' + esc(window.t("cs.cn_amb_hint"))+ '</span></h3></summary>'
+ '<div class="gcard-meta" style="max-width:740px;margin-top:10px">' + esc(window.t("cs.cn_amb_desc_a"))+ ' <code>codex mcp</code>' + esc(window.t("cs.cn_amb_desc_b"))+ '</div>'
+ '<div class="prov-list" id="mcpAmbient" style="margin-top:12px"><div class="mp-empty">' + esc(window.t("cs.cn_amb_click"))+ '</div></div>'
+ '<div class="prov-list" id="mcpAmbientCodex" style="margin-top:12px"></div></details>'
+ '</div>'
+ '<div id="mcpTabSanCo"' +(_mcpTab==="sanco"?"":" hidden")+ '>'
+ '<div class="cview-section"><h3>◆ ' + esc(window.t("cs.cn_tab_sanco"))+ '</h3>'
+ '<div class="cat-tools"><input class="js-input" id="catQ" placeholder="' + esc(window.t("cs.cn_search_ph"))+ '" style="max-width:220px">'
+ '<span class="cat-filter"><button class="cat-chip on" data-catf="">' + esc(window.t("studio.all"))+ '</button>' + cats.map(x=> '<button class="cat-chip" data-catf="' + esc(x)+ '">' + esc(nhanDanhMuc(x))+ '</button>').join("")+ '</span></div>'
+ '<div class="cat-grid" id="catGrid">' + catalogCard(byId.custom)+ groupCards(cat,conns)


+(window.JavisMessenger&&window.JavisMessenger.catCard
?window.JavisMessenger.catCard((cat.find(c=> c.id==="zalo")||{}).category||""):"")
+ catSolo(cat).map(catalogCard).join("")+ '</div></div>'


+ '</div>';


const doiTab=(v)=>{
_mcpTab=v;
const a=document.getElementById("mcpTabDaNoi");
const b=document.getElementById("mcpTabSanCo");
if(a)a.hidden=v !=="danoi";
if(b)b.hidden=v !=="sanco";
el.querySelectorAll("[data-tab-cb]").forEach((x,i)=>
x.classList.toggle("on",i===(v==="danoi"?0:1)));

try{el.scrollTop=0;}catch(e){}
};
const tabKho=hangTabKho("mcp",[
{nhan:window.t("cs.cn_connected_head"),chon:_mcpTab==="danoi",bam:()=> doiTab("danoi")},
{nhan:window.t("cs.cn_tab_sanco"),chon:_mcpTab==="sanco",bam:()=> doiTab("sanco")},
]);
if(tabKho)el.insertBefore(tabKho,el.firstChild);

window.JavisConnModal={open:connModal,head:mHead,close:closeConnModal};
if(window.JavisMessenger)window.JavisMessenger.mount(document.getElementById("mcpMessenger"));
if(window.JavisGithubRepos)window.JavisGithubRepos.mount(document.getElementById("mcpGithub"));
el.querySelectorAll("#catGrid [data-msc-open]").forEach(b=> b.onclick=()=>{
if(window.JavisMessenger&&window.JavisMessenger.openForm)window.JavisMessenger.openForm(null);
});
el.querySelectorAll("#catGrid [data-th-open]").forEach(b=> b.onclick=()=>{
if(window.JavisMessenger&&window.JavisMessenger.openThreadsForm)window.JavisMessenger.openThreadsForm();
});
const nutSanCo=document.getElementById("mcpDiSanCo");
if(nutSanCo)nutSanCo.onclick=()=> doiTab("sanco");


el.querySelectorAll("[data-dikem]").forEach(b=> b.onclick=async()=>{
const pack=b.dataset.dikem;
const note=el.querySelector('[data-dikem-note="' + pack + '"]');
if(b.dataset.dikemTt==="disabled"){
const r=await postJson("/packs/toggle",{id:pack,enabled:true});
if(r&&r.ok)renderConnect(el);
else if(note)note.textContent=(r&&r.error)||window.t("app.err_cap");
return;
}
const kq=await moiGoiDiKem(el,pack);
if(kq==="khong_co"&&note)note.textContent=window.t("cs.cn_companion_unavail",{goi:pack});
else if(kq==="da_cai"||kq==="da_tat")renderConnect(el);
});
el.querySelectorAll("[data-mocoi]").forEach(b=> b.onclick=()=>{
if(window.JavisPacks&&window.JavisPacks.moKho){
window.JavisPacks.moKho("connector","mcp",
VIEW_META.mcp?VIEW_META.mcp.label:window.t("page.mcp.label"),b.dataset.mocoi);
}
});
const nutKho=document.getElementById("mcpDiKho");
if(nutKho)nutKho.onclick=()=>{
if(window.JavisPacks&&window.JavisPacks.moKho){
window.JavisPacks.moKho("connector","mcp",VIEW_META.mcp?VIEW_META.mcp.label:window.t("page.mcp.label"));
}
};
document.getElementById("mcpStrict").onchange=(e)=> postJson("/mcp/strict",{strict:e.target.checked});



el.querySelectorAll("[data-coreoff]").forEach(b=> b.onclick=async(ev)=>{
ev.stopPropagation();
const con=byId[b.dataset.coreoff]||{};
if(!window.JavisPacks&&window.JavisNapCham)await window.JavisNapCham.cho("packs");
if(!window.JavisPacks||!window.JavisPacks.goApp){alert(window.t("cs.cn_reload_retry"));return;}
const r=await window.JavisPacks.goApp(con.name||b.dataset.coreoff,b.dataset.coreoff);
if(r.ok)renderConnect(el);
else if(!r.huy)alert(r.error);
});
el.querySelectorAll("[data-coreon]").forEach(b=> b.onclick=async()=>{
const r=await postJson("/connect/core-toggle",{id:b.dataset.coreon,off:false});
if(r&&r.ok)renderConnect(el);
else alert((r&&r.error)||window.t("cs.cn_reinstall_err"));
});

clearInterval(_healthTimer);
refreshConnHealth(el,conns,byId);
_healthTimer=setInterval(()=> refreshConnHealth(el,conns,byId),60000);
const isFirst=conns.length===0;
const ctx={conns:conns,byId:byId};
el.querySelectorAll("[data-connect]").forEach(b=> b.onclick=()=> openAddFlow(el,byId[b.dataset.connect],isFirst,ctx));
el.querySelectorAll("[data-addacc]").forEach(b=> b.onclick=()=> openAddFlow(el,byId[b.dataset.addacc],false,ctx));
el.querySelectorAll("[data-groupopen]").forEach(b=> b.onclick=()=>
openGroupPicker(el,b.dataset.groupopen,cat.filter(c=> c.group===b.dataset.groupopen),ctx,isFirst));
el.querySelectorAll("[data-conn]").forEach(b=> b.onclick=()=>{
const c=conns.find(x=> x.id===b.dataset.conn);
if(c)openAccountMenu(el,c,byId[c.connector_id]);
});
const applyFilter=()=>{
const q=(document.getElementById("catQ").value||"").toLowerCase();
const onChip=el.querySelector(".cat-chip.on");
const cf=onChip?(onChip.dataset.catf||""):"";
el.querySelectorAll("#catGrid .cat-card").forEach(card=>{
const okQ=!q||card.textContent.toLowerCase().includes(q);
const okC=!cf||card.dataset.cat===cf;
card.style.display=(okQ&&okC)?"":"none";
});
};
document.getElementById("catQ").oninput=applyFilter;


function filterConnected(){
const qEl=document.getElementById("connQ");
const q=qEl?qEl.value.trim().toLowerCase():"";
let hits=0;
el.querySelectorAll("#connList .conn-card").forEach(card=>{
const okQ=!q||card.textContent.toLowerCase().includes(q);
card.style.display=okQ?"":"none";
if(okQ)hits++;
});
el.querySelectorAll("#ambWrap .amb-card").forEach(card=>{
const okQ=!q||(card.textContent + " " +(card.title||"")).toLowerCase().includes(q);
card.style.display=okQ?"":"none";
if(okQ&&q&&!card.classList.contains("amb-off"))hits++;
});


const msg=document.getElementById("mcpMessenger");
if(msg){
const okM=!q||msg.textContent.toLowerCase().includes(q);
msg.style.display=okM?"":"none";
if(okM&&q&&msg.textContent.trim())hits++;
}
const tab=document.getElementById("mcpTabDaNoi");
if(tab)tab.classList.toggle("searching",!!q);
const none=document.getElementById("connNone");
if(none)none.hidden=!q||hits > 0;
}
const connQ=document.getElementById("connQ");
if(connQ)connQ.oninput=()=>{
const w=document.getElementById("ambWrap");
if(connQ.value.trim()&&w&&!w.open)w.open=true;
filterConnected();
};
el.querySelectorAll(".cat-chip").forEach(ch=> ch.onclick=()=>{
el.querySelectorAll(".cat-chip").forEach(x=> x.classList.remove("on"));
ch.classList.add("on");
applyFilter();
});

const ambWrap=document.getElementById("ambWrap");
if(ambWrap)ambWrap.addEventListener("toggle",()=>{
if(!ambWrap.open||ambWrap._loaded)return;
ambWrap._loaded=true;
const box=document.getElementById("mcpAmbient");
if(box)box.innerHTML='<div class="mp-empty">' + esc(window.t("cs.cn_amb_loading"))+ '</div>';
fetch("/mcp/ambient").then(r=> r.json()).then(a=>{
if(box){
const list=a.servers||[];
box.innerHTML=ambientList(list,"claude code","cs.cn_amb_none_claude");
}
const cbox=document.getElementById("mcpAmbientCodex");
if(cbox){
const clist=a.codex_servers||[];
cbox.innerHTML=ambientList(clist,"codex","cs.cn_amb_none_codex");
}
ambWrap.querySelectorAll("[data-amb-show]").forEach(btn=> btn.onclick=()=>{
const rest=btn.parentNode.nextElementSibling;
if(rest)rest.hidden=!rest.hidden;
btn.textContent=window.t(rest&&!rest.hidden?"cs.cn_amb_hide":"cs.cn_amb_show");
});
filterConnected();
}).catch(()=>{
ambWrap._loaded=false;
["mcpAmbient","mcpAmbientCodex"].forEach(id=>{const b=document.getElementById(id);if(b)b.innerHTML='<div class="mp-empty">' + esc(window.t("cs.cn_load_err"))+ '</div>';});
});
});
}












function openMcpForm(el,server){
const P=window.JavisMcpParse;
let editId=server?server.id:"";
let savedEndpointUrl=server?(server.url||""):"";


let dangOauth=!!(server&&server.auth==="oauth");
const eyeBtn='<button type="button" class="mcpf-eye" data-eye title="' + esc(window.t("cs.mf_show"))+ '">' + ic("eye")+ '</button>';
const dongKey=(ten,daLuu)=>{
const phV=daLuu?window.t("cs.mf_saved_ph"):window.t("cs.mf_key_val_ph");
return '<div class="mcpf-dong">'
+ '<input class="js-input mcpf-k" list="mcpfGoiY" autocomplete="off" spellcheck="false" value="' + esc(ten||"")+ '" placeholder="' + esc(window.t("cs.mf_key_name_ph"))+ '">'
+ '<span class="mcpf-gt"><input class="js-input mcpf-v" type="password" autocomplete="new-password" spellcheck="false" data-daluu="' +(daLuu?"1":"")+ '" placeholder="' + esc(phV)+ '">' + eyeBtn + '</span>'
+ '<button type="button" class="mcpf-xoa" data-xoa title="' + esc(window.t("cs.mf_remove_row"))+ '">' + ic("x")+ '</button>'
+ '<div class="mcpf-nhac" hidden></div></div>';
};
const m=connModal(pgDau(esc(window.t(server?"cs.mf_edit_head":"cs.mf_add_head")),
server?pgPhu(server.label||server.name,""):esc(window.t("cs.mf_sub")),{icon:"plug"})
+ '<div class="pkm-than mcpf">'
+(server?"":
'<div class="mcpf-dan"><label class="mcpf-nhan" for="mfDan">' + ic("clipboard-paste")+ esc(window.t("cs.mf_paste_lbl"))+ '</label>'
+ '<textarea class="js-input" id="mfDan" rows="3" spellcheck="false" placeholder="' + esc(window.t("cs.mf_paste_ph"))+ '"></textarea>'
+ '<div class="mcpf-dan-kq" id="mfDanKq">' + esc(window.t("cs.mf_paste_hint"))+ '</div></div>')
+ '<label class="mcpf-nhan" for="mfTen">' + esc(window.t("cs.mf_name"))+ '</label>'
+ '<input class="js-input" id="mfTen" placeholder="' + esc(window.t("cs.mf_name_ph"))+ '">'
+ '<div class="mcpf-nhan">' + esc(window.t("cs.mf_kind"))+ '</div>'
+ '<div class="mcpf-kieu" role="tablist">'
+ '<button type="button" data-kieu="url">' + ic("link")+ '<span><b>' + esc(window.t("cs.mf_kind_url"))+ '</b><small>' + esc(window.t("cs.mf_kind_url_d"))+ '</small></span></button>'
+ '<button type="button" data-kieu="stdio">' + ic("terminal")+ '<span><b>' + esc(window.t("cs.mf_kind_cmd"))+ '</b><small>' + esc(window.t("cs.mf_kind_cmd_d"))+ '</small></span></button></div>'
+ '<div id="mfUrlKhoi"><label class="mcpf-nhan" for="mfUrl">' + esc(window.t("cs.mf_url"))+ '</label>'
+ '<input class="js-input" id="mfUrl" inputmode="url" spellcheck="false" placeholder="' + esc(window.t("cs.mf_url_ph"))+ '">'
+ '<details class="mcpf-nc"><summary>' + esc(window.t("cs.mf_adv"))+ '</summary>'
+ '<label class="mcpf-nhan" for="mfGiao">' + esc(window.t("cs.mf_proto"))+ '</label>'
+ '<select class="js-input" id="mfGiao"><option value="http">' + esc(window.t("cs.mf_proto_http"))+ '</option><option value="sse">SSE</option></select></details></div>'
+ '<div id="mfCmdKhoi" hidden><label class="mcpf-nhan" for="mfCmd">' + esc(window.t("cs.mf_cmd"))+ '</label>'
+ '<input class="js-input" id="mfCmd" spellcheck="false" placeholder="' + esc(window.t("cs.mf_cmd_ph"))+ '"></div>'
+ '<div class="mcpf-nhan" id="mfKeyNhan"></div>'
+ '<div class="mcpf-goi-y" id="mfKeyGoiY"></div>'
+ '<div id="mfDongUrl" class="mcpf-ds"></div><div id="mfDongCmd" class="mcpf-ds" hidden></div>'
+ '<button type="button" class="mp-btn mcpf-them" id="mfThemDong">' + ic("plus")+ esc(window.t("cs.mf_add_row"))+ '</button>'
+ '<datalist id="mcpfGoiY">' +(P?P.HEADER_GOI_Y:[]).map(h=> '<option value="' + esc(h)+ '">').join("")+ '</datalist>'
+ '<div id="mfKq"></div>'
+ '</div>',0,true);
m.onclick=null;
const hop=m.querySelector(".mp-box");
const $=(s)=> m.querySelector(s);
const chan=pgChan(hop,'<span class="mp-note" id="mfErr"></span>'
+ '<button class="mp-btn" data-act="close">' + esc(window.t("common.cancel"))+ '</button>'
+ '<button class="mp-btn primary" id="mfLuu">' + esc(window.t("cs.mf_save_test"))+ '</button>');
let kieu="url";

const box=()=> $(kieu==="url"?"#mfDongUrl":"#mfDongCmd");

function ganDong(box){
box.querySelectorAll(".mcpf-dong").forEach(d=>{
d.querySelector("[data-xoa]").onclick=()=>{d.remove();capNhatGoiY();};
d.querySelector("[data-eye]").onclick=()=>{
const v=d.querySelector(".mcpf-v");v.type=v.type==="password"?"text":"password";
};
const k=d.querySelector(".mcpf-k"),v=d.querySelector(".mcpf-v"),n=d.querySelector(".mcpf-nhac");
const soat=()=>{
const thieu=kieu==="url"&&P&&P.thieuBearer(k.value,v.value);
n.hidden=!thieu;
if(thieu)n.textContent=window.t("cs.mf_bearer_hint");
};
k.oninput=soat;v.oninput=soat;
});
}
function veDong(cap){
box().innerHTML=cap.map(x=> dongKey(x[0],x[1])).join("");
ganDong(box());
}
function docDong(){
return Array.from(box().querySelectorAll(".mcpf-dong")).map(d=>({
k:d.querySelector(".mcpf-k").value.trim(),v:d.querySelector(".mcpf-v").value.trim(),
daLuu:!!d.querySelector(".mcpf-v").dataset.daluu,
}));
}
function capNhatGoiY(){
const ncc=kieu==="url"&&P?P.nhaCungCap($("#mfUrl").value.trim()):null;

const HINT_NCC={composio:"cs.mf_hint_composio"};
$("#mfKeyGoiY").textContent=ncc&&HINT_NCC[ncc.ten]?window.t(HINT_NCC[ncc.ten],{h:ncc.header})
:window.t(kieu==="url"?"cs.mf_hint_header":"cs.mf_hint_env");
}
function datKieu(k){
kieu=k;
m.querySelectorAll("[data-kieu]").forEach(b=> b.setAttribute("aria-pressed",b.dataset.kieu===k?"true":"false"));
$("#mfUrlKhoi").hidden=k !=="url";
$("#mfCmdKhoi").hidden=k !=="stdio";
$("#mfDongUrl").hidden=k !=="url";
$("#mfDongCmd").hidden=k !=="stdio";
if(!box().children.length)veDong([["",false]]);
$("#mfKeyNhan").textContent=window.t(k==="url"?"cs.mf_keys_header":"cs.mf_keys_env");
capNhatGoiY();
}
m.querySelectorAll("[data-kieu]").forEach(b=> b.onclick=()=> datKieu(b.dataset.kieu));
$("#mfThemDong").onclick=()=>{
box().insertAdjacentHTML("beforeend",dongKey("",false));
ganDong(box());
const ds=box().querySelectorAll(".mcpf-k");ds[ds.length - 1].focus();
};
$("#mfUrl").oninput=()=>{
if(P)$("#mfGiao").value=P.doanTransport($("#mfUrl").value.trim());
capNhatGoiY();
};


function napNhap(d,daLuuKeys){
if(d.name&&!$("#mfTen").value.trim())$("#mfTen").value=d.name;
const la=d.transport==="stdio"?"stdio":"url";
datKieu(la);
if(la==="url"){$("#mfUrl").value=d.url||"";$("#mfGiao").value=d.transport==="sse"?"sse":"http";}
else $("#mfCmd").value=P?P.ghepLenh(d.command,d.args):[d.command].concat(d.args||[]).join(" ");
const bang=la==="url"?(d.headers||{}):(d.env||{});
const cap=Object.keys(bang).map(k=>[k,!!(daLuuKeys&&daLuuKeys.includes(k))]);
veDong(cap.length?cap:[["",false]]);

box().querySelectorAll(".mcpf-dong").forEach(r=>{
const k=r.querySelector(".mcpf-k").value;
if(bang[k])r.querySelector(".mcpf-v").value=bang[k];
});
capNhatGoiY();
}

if(server){
const la=server.transport==="stdio"?"stdio":(server.transport||"http");
napNhap({name:server.label||server.name,transport:la,url:server.url||"",
command:server.command||"",args:server.args||[],
headers:Object.fromEntries((server.header_keys||[]).map(k=>[k,""])),
env:Object.fromEntries((server.env_keys||[]).map(k=>[k,""]))},
(server.header_keys||[]).concat(server.env_keys||[]));
}else{
datKieu("url");
const dan=$("#mfDan"),kq=$("#mfDanKq");
const thuDoc=()=>{
const txt=dan.value.trim();
if(!txt){kq.className="mcpf-dan-kq";kq.textContent=window.t("cs.mf_paste_hint");return;}
const d=P?P.docCauHinh(txt):null;
if(!d){kq.className="mcpf-dan-kq loi";kq.textContent=window.t("cs.mf_paste_bad");return;}
$("#mfTen").value="";
napNhap(d);
const n=Object.keys(d.transport==="stdio"?d.env:d.headers).length;
kq.className="mcpf-dan-kq ok";
kq.textContent=window.t(d.transport==="stdio"?"cs.mf_paste_ok_cmd":"cs.mf_paste_ok_url",{so:n});

const trong=Array.from(box().querySelectorAll(".mcpf-v")).find(i=> !i.value);
if(trong)trong.focus();
};
dan.oninput=()=>{clearTimeout(dan._t);dan._t=setTimeout(thuDoc,250);};
}

function baoKq(mau,tieu,chu){
$("#mfKq").innerHTML='<div class="pkm-canh ' + mau + '"><div class="pkm-canh-tieu">'
+ ic(mau==="tin"?"circle-check":"triangle-alert")+ esc(tieu)+ '</div>'
+(chu?'<div>' + esc(chu)+ '</div>':"")+ '</div>';
$("#mfKq").scrollIntoView({block:"nearest",behavior:"smooth"});
}

const luu=$("#mfLuu"),err=$("#mfErr");
luu.onclick=async()=>{
err.textContent="";$("#mfKq").innerHTML="";
const name=$("#mfTen").value.trim();
if(!name){err.textContent=window.t("cs.cn_mcp_need_name");$("#mfTen").focus();return;}
if(dangOauth&&kieu !=="url"){
err.textContent=window.t("cs.mf_oauth_origin_locked");return;
}
const body={name:name,transport:kieu==="url"?$("#mfGiao").value:"stdio"};
const dong=docDong().filter(x=> x.k);
const bang={};
for(const x of dong){
if(!x.v&&!x.daLuu){err.textContent=window.t("cs.mf_need_val",{k:x.k});return;}
bang[x.k]=x.v;
}
if(kieu==="url"){
body.url=$("#mfUrl").value.trim();
if(!/^https?:\/\//i.test(body.url)){err.textContent=window.t("cs.mf_need_url");$("#mfUrl").focus();return;}

if(dangOauth){
let sameOrigin=false;
try{
const currentEndpoint=new URL(savedEndpointUrl);
const updatedEndpoint=new URL(body.url);
sameOrigin=currentEndpoint.origin===updatedEndpoint.origin
&&!updatedEndpoint.username&&!updatedEndpoint.password;
}catch(_){}
if(!sameOrigin){
err.textContent=window.t("cs.mf_oauth_origin_locked");
$("#mfUrl").focus();return;
}
}
body.auth=dangOauth?"oauth":"header";body.headers=bang;
if(editId)body.env={};
}else{
const tok=P?P.tachLenh($("#mfCmd").value):$("#mfCmd").value.trim().split(/\s+/).filter(Boolean);
if(!tok.length){err.textContent=window.t("cs.mf_need_cmd");$("#mfCmd").focus();return;}
body.command=tok[0];body.args=tok.slice(1);body.auth="env";body.env=bang;
body.url="";
if(editId)body.headers={};
}
luu.disabled=true;luu.textContent=window.t("settings.saving");
let r;
if(editId){body.id=editId;body.prune=true;r=await postJson("/mcp/update",body);}
else{
r=await postJson("/mcp/add",body);


if(r&&r.ok&&r.id){
editId=r.id;
box().querySelectorAll(".mcpf-v").forEach(i=>{if(i.value){i.dataset.daluu="1";}});
}
}
if(!r||!r.ok){
luu.disabled=false;luu.textContent=window.t("cs.mf_save_test");
err.textContent=(r&&r.error)||window.t("app.err_cap");return;
}
savedEndpointUrl=body.url||"";
luu.textContent=window.t("cs.cn_testing");
let t;
try{t=await postJson("/connect/test",{id:editId});}catch(e){t={ok:false,error:String(e)};}
try{await postJson("/connect/health/check",{id:editId});}catch(e){}
luu.disabled=false;luu.textContent=window.t("cs.mf_save_test");
if(t&&t.ok){
baoKq("tin",window.t("cs.mf_ok",{so:t.tools||0}),"");
chan.querySelector("#mfLuu").textContent=window.t("common.close");
chan.querySelector("#mfLuu").onclick=()=>{closeConnModal();renderConnect(el);};
return;
}


const canOauth=kieu==="url"&& /\b401\b|unauthori[sz]ed/i.test((t&&t.error)||"");
baoKq("do",window.t("cs.mf_fail_head"),((t&&t.error)||"")+ " "
+ window.t(canOauth?"cs.mf_oauth_hint":"cs.mf_fail_tail"));
if(canOauth){
const ob=document.createElement("button");
ob.type="button";ob.className="mp-btn primary";ob.style.marginTop="8px";
ob.innerHTML=ic("external-link")+ esc(window.t("cs.mf_oauth_btn"));
ob.onclick=async()=>{

const w=window.open("","_blank");
ob.disabled=true;
const syncAuth=async()=>{
try{
const data=await(await fetch("/mcp/list")).json();
const current=(data.servers||[]).find(c=> c.id===editId);
if(current)dangOauth=current.auth==="oauth";
}catch(e){}
};
try{
const updated=await postJson("/mcp/update",{id:editId,auth:"oauth"});
if(!updated||updated.ok===false){
throw new Error((updated&&updated.error)||window.t("cs.cn_error_low"));
}
dangOauth=true;
const r=await postJson("/connect/oauth/start",{id:editId});
if(!r||r.ok===false){


if(r&&r.auth)dangOauth=r.auth==="oauth";
else await syncAuth();
if(w)w.close();
baoKq("do",window.t("cs.cn_signin_fail"),(r&&r.error)||window.t("cs.cn_error_low"));
return;
}
if(w)w.location=r.url;else window.open(r.url,"_blank");
baoKq("tin",window.t("cs.cn_oauth_after"),"");

window.addEventListener("focus",async()=>{
let t2;
try{t2=await postJson("/connect/test",{id:editId});}catch(e){t2=null;}
if(t2&&t2.ok){
baoKq("tin",window.t("cs.mf_ok",{so:t2.tools||0}),"");
chan.querySelector("#mfLuu").textContent=window.t("common.close");
chan.querySelector("#mfLuu").onclick=()=>{closeConnModal();renderConnect(el);};
}
},{once:true});
}catch(e){
await syncAuth();
if(w)w.close();
baoKq("do",window.t("cs.cn_signin_fail"),String(e));
}finally{
ob.disabled=false;
}
};
$("#mfKq .pkm-canh").appendChild(ob);
}
chan.querySelector('[data-act="close"]').textContent=window.t("common.close");
chan.querySelector('[data-act="close"]').onclick=()=>{closeConnModal();renderConnect(el);};
};
setTimeout(()=>{const f=$("#mfDan")||$("#mfTen");if(f)f.focus();},50);
}














const ADMIN_CH=[
{key:"telegram",set:"telegram",api:"/telegram",title:"Telegram",
fields:[["token",true,"123456:ABC..."]],allowKey:"chat_id",openAllow:true},
{key:"zalo",set:"zalo_bot",api:"/zalo-bot",title:"Zalo",
fields:[["token",true,"123456789:abc-xyz"]],allowKey:"chat_id",queue:true},
{key:"lark",set:"lark",api:"/lark",title:"Lark / Feishu",tab:"Lark",guide:"lark",
fields:[["domain","select",["lark","feishu"]],["app_id",false,"cli_a1b2c3..."],["app_secret",true,""]],
allowKey:"allow",queue:true},
{key:"discord",set:"discord",api:"/discord",title:"Discord",guide:"discord",
fields:[["bot_token",true,"MTIz..."]],allowKey:"allow",queue:true},
{key:"slack",set:"slack",api:"/slack",title:"Slack",guide:"slack",
fields:[["bot_token",true,"xoxb-..."],["app_token",true,"xapp-..."]],allowKey:"allow",queue:true},
{key:"whatsapp",set:"whatsapp",api:"/whatsapp",title:"WhatsApp",guide:"whatsapp",
fields:[["phone_number_id",false,"123456789012345"],["access_token",true,"EAA..."],["app_secret",true,""]],
allowKey:"allow",queue:true,webhook:true},
];

const DOC_GUIDE={slack:"29-slack-whatsapp.md",whatsapp:"29-slack-whatsapp.md",
discord:"30-discord-lark.md",lark:"30-discord-lark.md"};
const docGuideUrl=(k)=> "https://github.com/blogminhquy/javis-os/blob/main/docs/"
+((window.JavisI18n&&window.JavisI18n.lang()==="vi")?"":"en/")+ DOC_GUIDE[k];
const ACH_TAB_KEY="javis.adminChannelTab";

const ACH_PILL={setup:"ach.pill_setup",off:"ach.pill_off",run:"ach.pill_run",
start:"ach.pill_start",err:"ach.pill_err",stop:"ach.pill_stop"};


function achState(def,d){
d=d||{};
const configured=(def.key==="telegram"||def.key==="zalo")?!!d.token_set:!!d.configured;
let state="stop";
if(!configured)state="setup";
else if(!d.enabled)state="off";
else if(d.status==="polling")state="run";
else if(d.status==="starting")state="start";
else if(d.status==="error"||d.status==="conflict")state="err";
return{state,configured,on:!!d.enabled,ids:d.chat_ids||d.allow_ids||[],d};
}


function achLine(def,st){
const d=st.d;
const tr=(k,p)=> esc(window.t(k,p));
let line;
if(st.state==="setup")line=ic("circle",{cls:"ic-dim"})+ " " + tr("ach.st_setup_line");
else if(st.state==="off")line=ic("circle",{cls:"ic-dim"})+ " " + tr("ach.st_off_line");
else if(st.state==="start")line=ic("loader",{cls:"ic-spin"})+ " " + tr("cs.ch_st_starting");
else if(st.state==="err"){
line=WARN_ICON + " " +(d.status==="conflict"
?"409: " + esc(d.last_error||window.t("cs.ch_tg_st_conflict"))+ " " + tr("cs.ch_tg_st_conflict2")
:tr("cs.ch_st_boterr")+ " " + esc(d.last_error||""));
}else if(st.state==="run"){
const n=st.ids.length;
const who=n?tr("cs.ch_n_ids",{count:n})
:(def.openAllow?"<b>" + tr("cs.ch_st_everyone")+ "</b>":tr("cs.ch_zl_st_noallow"));
line=ic("circle",{cls:"ic-fill ic-ok"})+ " " + tr("ach.st_run_line")
+(d.bot_name?" (" + esc(d.bot_name)+ ")":"")+ " - " + who + ".";
}else line=ic("circle",{cls:"ic-dim"})+ " " + tr("cs.ch_st_stopped");

if(d.loi_danh_tinh&&d.loi_danh_tinh !==d.last_error)line +="<br>" + WARN_ICON + " " + esc(d.loi_danh_tinh);
else if(st.state !=="err"&&d.last_error&&st.on)line +="<br>" + WARN_ICON + " " + esc(d.last_error);
return line;
}

async function achFetch(def){
try{return await(await fetch(def.api + "/status")).json();}catch(e){return null;}
}

async function renderChannels(el){
el.innerHTML=`<div class="pg-loading pg-page">${esc(t("common.loading"))}</div>`;
const[s,...stats]=await Promise.all([freshSettings(),...ADMIN_CH.map(achFetch)]);
const state={};
ADMIN_CH.forEach((def,i)=>{state[def.key]=achState(def,stats[i]);});
let cur="";
try{cur=localStorage.getItem(ACH_TAB_KEY)||"";}catch(e){}
if(!ADMIN_CH.some(c=> c.key===cur)){

const live=ADMIN_CH.find(c=>["run","err","start"].includes(state[c.key].state));
cur=live?live.key:"telegram";
}
el.innerHTML=`
      <div class="ach">
        <div class="ach-intro">${infoPair(`${esc(window.t("ach.intro"))} <a href="#" data-ach-go="chatbots">${esc(window.t("ach.intro_link"))} →</a>`)}</div>
        <div class="ach-tabs" role="tablist" aria-label="${esc(t("page.channels.title"))}">
          ${ADMIN_CH.map(c=> `<button type="button" role="tab" id="ach-tab-${c.key}" data-ach-tab="${c.key}"
            aria-controls="ach-panel" aria-selected="${c.key===cur}" tabindex="${c.key===cur?0:-1}">
            ${Icons.kenh(c.key,{size:"18px"})}<span>${esc(c.tab||c.title)}</span><i class="ach-dot st-${state[c.key].state}" aria-hidden="true"></i></button>`).join("")}
        </div>
        <section id="ach-panel" class="ach-panel" role="tabpanel" tabindex="0"></section>
      </div>`;
const go=el.querySelector("[data-ach-go]");
if(go)go.onclick=(e)=>{e.preventDefault();navigateTo("chatbots");};
const keys=ADMIN_CH.map(c=> c.key);
const panel=el.querySelector("#ach-panel");
const select=(key,focus)=>{
cur=key;
try{localStorage.setItem(ACH_TAB_KEY,key);}catch(e){}
el.querySelectorAll("[data-ach-tab]").forEach(b=>{
const on=b.dataset.achTab===key;
b.setAttribute("aria-selected",String(on));
b.tabIndex=on?0:-1;
if(on&&focus){b.focus({preventScroll:true});b.scrollIntoView({block:"nearest",inline:"nearest"});}




if(on&&!focus){
const bar=b.parentElement;
const reveal=()=>{
if(!bar.clientWidth)return false;
const off=b.getBoundingClientRect().left - bar.getBoundingClientRect().left;
if(off < 0||off + b.offsetWidth > bar.clientWidth)bar.scrollLeft +=off - 12;
return true;
};
if(!reveal()&&window.ResizeObserver){
const ro=new ResizeObserver(()=>{if(reveal())ro.disconnect();});
ro.observe(bar);
}
}
});
panel.setAttribute("aria-labelledby","ach-tab-" + key);
achPanel(panel,ADMIN_CH.find(c=> c.key===key),s,state,el);
};
el.querySelectorAll("[data-ach-tab]").forEach(btn=>{
btn.onclick=()=> select(btn.dataset.achTab,true);
btn.onkeydown=e=>{
const i=keys.indexOf(btn.dataset.achTab);
const next=e.key==="ArrowRight"?(i + 1)%keys.length
:e.key==="ArrowLeft"?(i + keys.length - 1)%keys.length
:e.key==="Home"?0:e.key==="End"?keys.length - 1:-1;
if(next >=0){e.preventDefault();select(keys[next],true);}
};
});
select(cur,false);
}

function achPanel(panel,def,s,stateMap,root){
const c=s[def.set]||{};
const st=stateMap[def.key];
const id=(f)=> `ach_${def.key}_${f}`;
const tr=(k,p)=> esc(window.t(k,p));
const lbl=(f)=> window.t(`ach.${def.key}_${f}`);
const fields=def.fields.map(([f,kind,ph])=>{
if(kind==="select"){
const v=c[f]||ph[0];
return `<label class="js-lbl" for="${id(f)}">${esc(lbl(f))}</label>
          <select class="js-input" id="${id(f)}">${ph.map(o=> `<option value="${o}" ${o===v?"selected":""}>${esc(window.t(`ach.${def.key}_${f}_${o}`))}</option>`).join("")}</select>`;
}
const secret=kind===true;
const isSet=secret&&!!(c[f + "_set"]||(f==="token"&&c.token_set));
const val=secret?"":esc(c[f]||"");
const pholder=esc(isSet?window.t("ach.secret_keep"):ph);
return `<label class="js-lbl" for="${id(f)}">${esc(lbl(f))}${isSet?' <span class="ach-saved">' + ic("check")+ " " + tr("ach.saved_badge")+ "</span>":""}</label>
        <input class="js-input" id="${id(f)}" type="${secret?"password":"text"}" value="${val}" placeholder="${pholder}" autocomplete="off" spellcheck="false">`;
}).join("");
const guideLink=DOC_GUIDE[def.guide]
?` <a href="${docGuideUrl(def.guide)}" target="_blank" rel="noopener">${tr("cs.oc_guide_link")} ↗</a>`:"";
const allowVal=def.allowKey==="chat_id"?(c.chat_id||""):(c.allow||"");
panel.innerHTML=`
      <div class="ach-card">
        <div class="ach-head">
          <div class="ach-name">${Icons.kenh(def.key,{size:"26px"})}<b>${esc(def.title)}</b>${infoBtn()}
            <span class="ach-pill st-${st.state}" id="${id("pill")}">${esc(window.t(ACH_PILL[st.state]))}</span></div>
          <label class="ach-switch" title="${tr("ach.switch_title")}">
            <input type="checkbox" role="switch" id="${id("on")}" ${st.on?"checked":""}>
            <span class="ach-track" aria-hidden="true"></span>
            <span class="ach-sw-lbl">${tr("ach.switch_label")}</span>
          </label>
        </div>
        <div class="ach-status" id="${id("status")}" role="status">${achLine(def,st)}</div>
        ${infoBody(tr(`ach.${def.key}_intro`))}

        <div class="ach-step">
          <h4><span class="ach-num">1</span>${tr("ach.step_connect")}${infoBtn()}</h4>
          ${infoBody(tr(`ach.${def.key}_guide`)+ guideLink)}
          ${fields}
          ${def.webhook?`<div class="ach-hook" id="${id("hook")}"></div>`:""}
        </div>

        <div class="ach-step">
          <h4><span class="ach-num">2</span>${tr("ach.step_who")}${infoBtn()}</h4>
          ${infoBody(tr(`ach.${def.key}_who`))}
          <label class="js-lbl" for="${id("allow")}">${esc(lbl("allow"))}</label>
          <input class="js-input" id="${id("allow")}" value="${esc(allowVal)}" placeholder="${esc(window.t(`ach.${def.key}_allow_ph`))}" autocomplete="off" spellcheck="false">
          ${def.key==="telegram"?`<label class="js-lbl" for="${id("owner")}">${tr("ach.telegram_owner")}${infoBtn()}</label>
          <select class="js-input" id="${id("owner")}">${[""].concat(String(allowVal||"").split(/[\s,]+/).filter(Boolean)).map(v=>
`<option value="${esc(v)}" ${v===(c.owner_chat_id||"")?"selected":""}>${esc(v||window.t("ach.telegram_owner_auto"))}</option>`).join("")}</select>
          ${infoBody(tr("ach.telegram_owner_hint"))}`:""}
          <div id="${id("cho")}"></div>
        </div>

        <div class="ach-actions">
          <button class="gcard-btn ghost" id="${id("test")}">${tr("cs.ch_send_test")}</button>
          <button class="gcard-btn ach-primary" id="${id("save")}">${tr(st.on?"ach.save_on":"ach.save_off")}</button>
        </div>
        <div class="ach-msg" id="${id("msg")}" role="status"></div>
      </div>`;

const $id=(f)=> document.getElementById(id(f));
const msg=$id("msg");
const sw=$id("on");

function paint(stNew){
stateMap[def.key]=stNew;
const pill=$id("pill");
if(!pill)return;
pill.className="ach-pill st-" + stNew.state;
pill.textContent=window.t(ACH_PILL[stNew.state]);
$id("status").innerHTML=achLine(def,stNew);
sw.checked=stNew.on;
$id("save").textContent=window.t(stNew.on?"ach.save_on":"ach.save_off");

const test=$id("test");
test.disabled=stNew.state !=="run";
test.title=test.disabled?window.t("ach.test_need_run"):"";
const dot=root.querySelector(`#ach-tab-${def.key} .ach-dot`);
if(dot)dot.className="ach-dot st-" + stNew.state;

const cho=$id("cho");
const q=(def.queue&&stNew.d.cho)||[];
cho.innerHTML=q.length
?'<div class="ach-queue"><b>' + tr("cs.ch_zl_wait_head")+ "</b>" +
q.map(g=> `<div class="zl-cho" data-cid="${esc(g.chat_id)}">
              <div><b>${esc(g.ten||g.chat_id)}</b> <span class="dim">${tr("cs.ch_zl_code")} ${esc(g.ma)}</span></div>
              <div class="dim">${tr("cs.ch_zl_sent_n",{count:Number(g.lan)||1})} ${tr("cs.ch_zl_verify")}</div>
              <div class="js-actions"><button class="gcard-btn zl-ok">${tr("cs.ch_zl_allow")}</button><button class="gcard-btn ghost zl-bo">${tr("cs.ch_zl_skip")}</button></div>
            </div>`).join("")+ "</div>"
:"";
cho.querySelectorAll(".zl-cho").forEach(n=>{
const cid=n.dataset.cid;
const send=async(on)=>{
const f=new FormData();f.append("chat_id",cid);f.append("on",on?"1":"0");
try{await fetch(def.api + "/allow",{method:"POST",body:f});}catch(e){}
const inp=$id("allow");
if(on&&inp)inp.value=inp.value?inp.value + ", " + cid:cid;
refresh();
};
n.querySelector(".zl-ok").onclick=()=> send(true);
n.querySelector(".zl-bo").onclick=()=> send(false);
});
const hook=$id("hook");
const d=stNew.d;
if(hook&&d.webhook_url){
hook.innerHTML=`<b>${tr("cs.oc_wa_hook_url")}</b> <code>${esc(d.webhook_url)}</code><br>`
+ `<b>${tr("cs.oc_wa_hook_token")}</b> <code>${esc(d.verify_token||"")}</code><br>`
+ tr("cs.oc_wa_hook_field")
+(d.https?"":"<br>" + WARN_ICON + " " + tr("cs.oc_wa_need_https"));
}
}

async function refresh(){
const d=await achFetch(def);
if(!d)return;
const stNew=achState(def,d);
paint(stNew);


if(msg.dataset.cho==="1"&&stNew.state !=="start"){msg.textContent="";msg.dataset.cho="";}
}
paint(st);


function collect(){
const data={};
def.fields.forEach(([f,kind])=>{
const v=$id(f).value.trim();
if(v||kind !==true)data[f]=v;
});
data[def.allowKey]=$id("allow").value.trim();

if(def.key==="telegram"&&$id("owner"))data.owner_chat_id=$id("owner").value.trim();
return data;
}

function missingField(data){
for(const[f,kind]of def.fields){
if(kind==="select")continue;
const saved=kind===true&&!!(c[f + "_set"]||(f==="token"&&c.token_set));
if(!data[f]&&!saved&&!(kind===false&&c[f]))return f;
}
return "";
}

$id("save").onclick=async()=>{
const data=collect();
const miss=missingField(data);
if(miss){
msg.innerHTML=WARN_ICON + " " + tr("ach.need_field",{field:lbl(miss)});
$id(miss).focus();
return;
}
data.enabled=true;
msg.textContent=window.t("settings.saving");
const r=await saveSetting(def.set,data);
if(!r.ok){msg.innerHTML=WARN_ICON + " " + tr("cs.ch_save_err");return;}

def.fields.forEach(([f,kind])=>{if(kind===true&&data[f]){c[f + "_set"]=true;if(f==="token")c.token_set=true;$id(f).value="";$id(f).placeholder=window.t("ach.secret_keep");}});
msg.innerHTML=OK_ICON + " " + tr("cs.ch_saved_starting");
msg.dataset.cho="1";
paint(achState(def,Object.assign({},stateMap[def.key].d,{enabled:true,status:"starting",
token_set:true,configured:true})));
setTimeout(refresh,1800);
setTimeout(refresh,5000);
};

sw.onchange=async()=>{
const want=sw.checked;
if(want&&!stateMap[def.key].configured){
sw.checked=false;
msg.innerHTML=WARN_ICON + " " + tr("ach.need_connect_first");
const first=def.fields.find(([,k])=> k !=="select");
if(first)$id(first[0]).focus();
return;
}
sw.disabled=true;
msg.textContent=window.t("settings.saving");
const r=await saveSetting(def.set,{enabled:want});
sw.disabled=false;
if(!r.ok){sw.checked=!want;msg.innerHTML=WARN_ICON + " " + tr("cs.ch_save_err");return;}
msg.innerHTML=OK_ICON + " " + tr(want?"ach.turned_on":"ach.turned_off");
msg.dataset.cho=want?"1":"";
paint(achState(def,Object.assign({},stateMap[def.key].d,{enabled:want,status:want?"starting":"stopped"})));
setTimeout(refresh,1800);
};

$id("test").onclick=async()=>{
msg.textContent=window.t("cs.ch_sending_test");
try{
const r=await(await fetch(def.api + "/test",{method:"POST"})).json();
msg.innerHTML=r.ok
?(r.total > 1?`${OK_ICON} ${tr("cs.ch_test_sent_n",{sent:Number(r.sent)||0,tong:Number(r.total)||0})}` +(r.error?" " + tr("app.err_cap")+ ": " + esc(r.error):""):OK_ICON + " " + tr("cs.ch_test_sent"))
:Icons.warn(r.error||window.t("cs.ch_no_bot_cfg"));
}catch(e){msg.innerHTML=WARN_ICON + " " + tr("cs.ch_net_err");}
};
}


async function renderAccount(el){
el.innerHTML=`<div class="pg-loading pg-page">${esc(t("common.loading"))}</div>`;
const s=await freshSettings();
const auth=s.auth||{};

let acTab="account";
try{if(localStorage.getItem(AC_TAB_KEY)==="security")acTab="security";}catch(e){}
el.innerHTML=`
      <div class="ach ac-page">
      <div class="ach-tabs tabs-top" role="tablist" aria-label="${esc(t("page.account.label"))}">
        <button type="button" role="tab" data-ac-tab="account" aria-controls="acPanelAccount" aria-selected="${acTab==="account"}" tabindex="${acTab==="account"?0:-1}">${ic("user")}<span>${esc(t("sec.tab_account"))}</span></button>
        <button type="button" role="tab" data-ac-tab="security" aria-controls="acPanelSecurity" aria-selected="${acTab==="security"}" tabindex="${acTab==="security"?0:-1}">${ic("shield")}<span>${esc(t("sec.tab_security"))}</span><i class="ach-dot" id="secTabDot" aria-hidden="true"></i></button>
      </div>
      <div id="acPanelAccount" role="tabpanel" ${acTab==="account"?"":"hidden"}>
      <div class="cview-section">
        <h3>Workspace</h3>
        <div class="gcard" style="max-width:560px">
          <label class="js-lbl">${esc(window.t("cs.ac_ws_name"))}</label>
          <input class="js-input" id="acWs" value="${esc(s.workspace_name||"Javis OS")}">
          <button class="gcard-btn" id="acWsSave">${esc(window.t("common.save"))}</button>
          <div class="gcard-meta" id="acWsStatus"></div>
        </div>
      </div>
      <div class="cview-section">
        <h3>${esc(window.t("cs.ac_login_head"))}</h3>
        <div class="gcard" style="max-width:560px">
          <div class="gcard-meta" id="acAuthMeta">${auth.has_password?ic("lock")+ " " + esc(window.t("cs.ac_pw_set"))+ " <b>" + esc(auth.username||"admin")+ "</b>":esc(window.t("cs.ac_pw_none"))}</div>
          <label class="js-lbl">${esc(window.t("common.account"))}</label><input class="js-input" id="acUser" value="${esc(auth.username||"")}" placeholder="${esc(window.t("cs.ac_user_ph"))}">
          ${auth.has_password?'<label class="js-lbl">' + esc(window.t("cs.ac_cur_pw"))+ '</label><input class="js-input" id="acCur" type="password" placeholder="' + esc(window.t("cs.ac_cur_pw_ph"))+ '" autocomplete="current-password">':""}
          <label class="js-lbl">${esc(window.t(auth.has_password?"cs.ac_new_pw":"cs.ac_pw"))}</label><input class="js-input" id="acPass" type="password" autocomplete="new-password" placeholder="${esc(window.t(auth.has_password?"cs.ac_new_pw_ph":"cs.ac_pw_ph"))}">
          <label class="js-lbl">${esc(window.t(auth.has_password?"cs.ac_new_pw2":"cs.ac_pw2"))}</label><input class="js-input" id="acPass2" type="password" autocomplete="new-password" placeholder="${esc(window.t("cs.ac_pw2_ph"))}">
          <div class="js-actions">
            <button class="gcard-btn" id="acSave">${esc(window.t(auth.has_password?"cs.ac_change_pw":"cs.ac_set_pw"))}</button>
            ${auth.has_password?'<button class="gcard-btn ghost" id="acLogout">' + esc(window.t("cs.ac_logout"))+ '</button><button class="gcard-btn ghost" id="acDisable">' + esc(window.t("cs.ac_disable"))+ '</button>':""}
          </div>
          <div class="gcard-meta" id="acStatus"></div>
        </div>
      </div>
      </div>
      <div id="acPanelSecurity" role="tabpanel" ${acTab==="security"?"":"hidden"}>
        <div class="cview-section">
          <div class="gcard sec-card" style="max-width:560px" id="secOverview"><div class="gcard-meta pg-loading">${esc(t("common.loading"))}</div></div>
        </div>
        ${auth.has_password?`
        <div class="cview-section">
          <h3>${esc(window.t("cs.ac_2fa_head"))} <span style="opacity:.5">${esc(window.t("cs.ac_2fa_sub"))}</span></h3>
          <div class="gcard tfa-card" style="max-width:560px" id="tfaCard">
            <div class="gcard-meta" id="tfaHead">${esc(window.t("settings.checking"))}</div>
            <div id="tfaBody"></div>
            <div class="gcard-meta" id="tfaStatus"></div>
          </div>
        </div>`:""}
        <div class="cview-section">
          <h3 id="secDevHead">${esc(t("sec.devices_head"))}${infoBtn()}</h3>
          ${infoBody(esc(t("sec.devices_info")))}
          <div class="gcard" style="max-width:560px">
            <div id="secSessions" class="sec-list"></div>
            <div class="js-actions"><button class="gcard-btn ghost" id="secRevokeOthers">${esc(t("sec.revoke_others"))}</button></div>
            <div class="gcard-meta" id="secSessStatus"></div>
          </div>
        </div>
        <div class="cview-section">
          <h3>${esc(t("sec.log_head"))}${infoBtn()}</h3>
          ${infoBody(esc(t("sec.log_info")))}
          <div class="gcard" style="max-width:560px">
            <div class="sec-filters" role="group" aria-label="${esc(t("sec.log_head"))}">
              ${[["all",t("sec.filter_all")],["login",t("sec.filter_login")],["change",t("sec.filter_change")],["warn",t("sec.filter_warn")]].map(([f,label])=> `<button type="button" class="sec-chip" data-sec-filter="${f}" aria-pressed="${f==="all"}">${esc(label)}</button>`).join("")}
            </div>
            <div id="secLog" class="sec-list"></div>
          </div>
        </div>
      </div>
      </div>`;
el.querySelectorAll("[data-ac-tab]").forEach(b=>{
b.onclick=()=>{
const key=b.dataset.acTab;
try{localStorage.setItem(AC_TAB_KEY,key);}catch(e){}
el.querySelectorAll("[data-ac-tab]").forEach(x=>{
const on=x.dataset.acTab===key;
x.setAttribute("aria-selected",String(on));
x.tabIndex=on?0:-1;
});
document.getElementById("acPanelAccount").hidden=key !=="account";
document.getElementById("acPanelSecurity").hidden=key !=="security";
if(key==="security")renderSecurity();
};
});
renderSecurity();
const wsStatus=document.getElementById("acWsStatus");
document.getElementById("acWsSave").onclick=async()=>{
wsStatus.textContent=window.t("settings.saving");
const r=await saveSetting("general",{workspace_name:document.getElementById("acWs").value.trim()});
wsStatus.innerHTML=r.ok?OK_ICON + " " + esc(window.t("cs.ac_saved")):WARN_ICON + " " + esc(window.t("cs.ac_err_dot"));
const wn=document.getElementById("workspaceName");if(wn)wn.textContent=document.getElementById("acWs").value.trim()||"Javis OS";
};
const acStatus=document.getElementById("acStatus");



document.getElementById("acSave").onclick=async()=>{
const user=document.getElementById("acUser").value.trim()||"admin";
const pass=document.getElementById("acPass").value;

const pass2=document.getElementById("acPass2").value;
const curEl=document.getElementById("acCur");
if(auth.has_password){
const cur=curEl?curEl.value:"";
if(!cur){acStatus.innerHTML=WARN_ICON + " " + esc(window.t("cs.ac_need_cur"));return;}
if(pass&&pass.length < 8){acStatus.innerHTML=WARN_ICON + " " + esc(window.t("cs.ac_pw_min_new"));return;}
if(pass !==pass2){acStatus.innerHTML=WARN_ICON + " " + esc(window.t("cs.ac_pw_mismatch"));return;}
if(!pass&&user===(auth.username||"")){acStatus.innerHTML=WARN_ICON + " " + esc(window.t("cs.ac_nochange"));return;}
acStatus.textContent=window.t("settings.saving");
const fd=new FormData();
fd.append("current_password",cur);fd.append("username",user);
if(pass)fd.append("password",pass);
try{
const r=await(await fetch("/auth/password",{method:"POST",body:fd})).json();
if(!r.ok){acStatus.innerHTML=Icons.warn(r.error||window.t("cs.ac_err_dot"));return;}


auth.username=r.username||user;
if(curEl)curEl.value="";
document.getElementById("acPass").value="";
document.getElementById("acPass2").value="";
document.getElementById("acUser").value=auth.username;
const meta=document.getElementById("acAuthMeta");
if(meta)meta.innerHTML=ic("lock")+ " " + esc(window.t("cs.ac_pw_set"))+ " <b>" + esc(auth.username)+ "</b>";
acStatus.innerHTML=OK_ICON + " " + esc(window.t(pass?"cs.ac_pw_changed":"cs.ac_user_changed"));
}catch(e){acStatus.innerHTML=WARN_ICON + " " + esc(window.t("cs.ch_net_err"));}
return;
}
if(!pass||pass.length < 8){acStatus.innerHTML=WARN_ICON + " " + esc(window.t("cs.ac_pw_min"));return;}
if(pass !==pass2){acStatus.innerHTML=WARN_ICON + " " + esc(window.t("cs.ac_pw_mismatch"));return;}
acStatus.textContent=window.t("settings.saving");

const fd=new FormData();fd.append("username",user);fd.append("password",pass);
try{const r=await(await fetch("/auth/setup",{method:"POST",body:fd})).json();acStatus.innerHTML=r.ok?OK_ICON + " " + esc(window.t("cs.ac_saved_acc")):Icons.warn(r.error||window.t("cs.ac_err_dot"));if(r.ok)renderAccount(el);}
catch(e){acStatus.innerHTML=WARN_ICON + " " + esc(window.t("cs.ch_net_err"));}
};
const lo=document.getElementById("acLogout");
if(lo)lo.onclick=async()=>{
await fetch("/auth/logout",{method:"POST"});

try{if(window.JavisChatCache)await window.JavisChatCache.clear();}catch(e){}
location.reload();
};
const dis=document.getElementById("acDisable");


if(dis){
fetch("/auth/status").then(r=> r.json()).then(a=>{if(a.require_login)dis.hidden=true;}).catch(()=>{});
dis.onclick=async()=>{
const curEl=document.getElementById("acCur");
if(!window.__javisDisableLogin){acStatus.innerHTML=Icons.warn(window.t("cs.ac_err_dot"));return;}
const r=await window.__javisDisableLogin(curEl?curEl.value:"");
if(r.ok){renderAccount(el);return;}
if(r.error)acStatus.innerHTML=Icons.warn(r.error);
};
}
renderTfa(el);
}




const AC_TAB_KEY="javis.account.tab";
const SEC_EVENT_GROUP={
login_ok:"login",login_new_network:"login",login_fail:"login",login_2fa_fail:"login",
login_recovery_code:"login",login_locked:"login",logout:"login",sessions_revoked:"login",
setup:"change",username_changed:"change",password_changed:"change","2fa_enabled":"change",
"2fa_disabled":"change","2fa_recovery_regenerated":"change",token_created:"change",token_revoked:"change",
login_disabled:"change",env_account_created:"change",env_account_reset:"change",env_2fa_reset:"change",
auth_changed_outside:"change",agent_secret_blocked:"change",
};
let _secFilter="all";

function secDevice(ua){
ua=String(ua||"");
if(!ua)return t("sec.dev_unknown");
const has=(k)=> ua.toLowerCase().includes(k.toLowerCase());
const br=[["Edg/","Edge"],["OPR/","Opera"],["Zalo","Zalo"],["Chrome/","Chrome"],["Firefox/","Firefox"],
["Safari/","Safari"],["curl/","curl"],["python","Python"]].find(([k])=> has(k));
const os=[["iPhone","iPhone"],["iPad","iPad"],["Android","Android"],["Windows","Windows"],
["Mac OS","macOS"],["Linux","Linux"]].find(([k])=> ua.includes(k));
return[br&&br[1],os&&os[1]].filter(Boolean).join(" · ")||ua.slice(0,40);
}
const secWhen=(ts)=>{
if(!(Number(ts)> 0))return "";
const d=new Date(Number(ts)*1000);
const other=d.getFullYear()!==new Date().getFullYear();
if(String(LOC()).startsWith("vi")){
const p2=(n)=> String(n).padStart(2,"0");
return `${p2(d.getHours())}:${p2(d.getMinutes())} ${p2(d.getDate())}/${p2(d.getMonth()+ 1)}${other?"/" + d.getFullYear():""}`;
}
const o={day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"};
if(other)o.year="numeric";
return d.toLocaleString(LOC(),o);
};

const SEC_DETAIL={
"unknown username":"sec.d_unknown_user","wrong password":"sec.d_wrong_pw","password":"sec.d_pw",
"password+2fa":"sec.d_pw_2fa","setup":"sec.d_setup",
};
const secDetail=(v)=>(SEC_DETAIL[v]?t(SEC_DETAIL[v]):(v||""));

async function renderSecurity(){
const box=document.getElementById("secOverview");
if(!box)return;
let d;
try{d=await(await fetch("/auth/security")).json();}
catch(e){box.innerHTML=`<div class="gcard-meta">${WARN_ICON} ${esc(t("cs.ch_net_err"))}</div>`;return;}
if(!d||!d.ok){box.innerHTML=`<div class="gcard-meta">${WARN_ICON} ${esc((d&&d.error)||t("sec.read_err"))}</div>`;return;}
const rows=[];
const row=(ok,label,value)=> rows.push(`<div class="sec-row ${ok===false?"sec-bad":ok===null?"sec-warn":""}">
      <span class="sec-ico">${ok===false?WARN_ICON:ok===null?ic("triangle-alert"):OK_ICON}</span>
      <span class="sec-lbl">${esc(label)}</span><span class="sec-val">${value}</span></div>`);
if(d.outside_change)row(false,t("sec.ov_outside"),esc(secWhen(d.outside_change.ts)));
if(!d.has_password)row(false,t("sec.ov_password"),esc(t("sec.ov_password_none")));
row(d.totp_broken?false:d.totp_enabled?true:(d.public?false:null),t("sec.ov_2fa"),
esc(t(d.totp_broken?"sec.ov_2fa_broken":d.totp_enabled?"sec.ov_on":"sec.ov_off")));
const ss=d.sessions||[];
row(true,t("sec.ov_devices"),`<b>${ss.length}</b>`);
const last=d.last_login;
row(true,t("sec.ov_last"),last?esc([secWhen(last.ts),last.ip,secDevice(last.ua)].filter(Boolean).join(" · ")):esc(t("sec.none")));
row(d.fails_7d > 0?null:true,t("sec.ov_fails"),`<b>${Number(d.fails_7d||0)}</b>`);
row(true,t("sec.ov_tokens"),`<b>${Number(d.tokens||0)}</b>`);
if(d.env_password_set)row(null,t("sec.ov_env_pw"),esc(t("sec.ov_env_pw_v")));
if(d.reset_2fa_env_set)row(null,t("sec.ov_env_reset"),esc(t("sec.ov_env_reset_v")));
box.innerHTML=rows.join("")+ `<div class="gcard-meta">${infoPair(esc(t("sec.ov_info")))}</div>`;
const dot=document.getElementById("secTabDot");
const bad=!!d.outside_change||d.totp_broken||(d.public&&!d.totp_enabled);
if(dot)dot.className="ach-dot " +(bad?"st-err":d.totp_enabled?"st-run":"st-start");


const sb=document.getElementById("secSessions");
if(sb){
sb.innerHTML=ss.length?ss.map(x=> `<div class="sec-item">
          <div class="sec-item-main"><b>${esc(secDevice(x.ua))}</b>${x.current?` <span class="sec-tag">${esc(t("sec.this_device"))}</span>`:""}
            <span class="sec-meta">${esc([x.last_ip||x.ip,t("sec.last_active")+ " " + secWhen(x.last),t("sec.signed_in")+ " " + secWhen(x.created)].filter(Boolean).join(" · "))}</span></div>
          ${x.current?"":`<button class="gcard-btn ghost sec-end" data-id="${esc(x.id)}">${esc(t("sec.end_one"))}</button>`}
        </div>`).join(""):`<div class="gcard-meta">${esc(t("sec.no_devices"))}</div>`;
sb.querySelectorAll(".sec-end").forEach(b=>{
b.onclick=async()=>{
const fd=new FormData();fd.append("id",b.dataset.id||"");
try{await fetch("/auth/sessions/revoke",{method:"POST",body:fd});}catch(e){}
renderSecurity();
};
});
}
const ro=document.getElementById("secRevokeOthers");
if(ro){
ro.disabled=ss.filter(x=> !x.current).length===0;
ro.onclick=async()=>{
if(!confirm(t("sec.revoke_others_confirm")))return;
const st=document.getElementById("secSessStatus");
const fd=new FormData();fd.append("others","1");
try{
const r=await(await fetch("/auth/sessions/revoke",{method:"POST",body:fd})).json();
if(st)st.innerHTML=r.ok?OK_ICON + " " + esc(t("sec.revoked_n",{n:Number(r.ended||0)})):Icons.warn(r.error||t("cs.ac_err_dot"));
}catch(e){if(st)st.innerHTML=WARN_ICON + " " + esc(t("cs.ch_net_err"));}
renderSecurity();
};
}


const paintLog=()=>{
const lb=document.getElementById("secLog");
if(!lb)return;
const evs=(d.events||[]).filter(e=> _secFilter==="all"
||(_secFilter==="warn"?e.level !=="info":SEC_EVENT_GROUP[e.event]===_secFilter));
lb.innerHTML=evs.length?evs.slice(0,100).map(e=>{
const key="sec.ev." + e.event;
const name=t(key)===key?e.event:t(key);
const meta=[secWhen(e.ts),e.ip,e.ua?secDevice(e.ua):"",e.user,secDetail(e.detail)].filter(Boolean).join(" · ");
return `<div class="sec-item sec-lv-${esc(e.level||"info")}">
          <div class="sec-item-main"><b>${e.level==="info"?"":WARN_ICON + " "}${esc(name)}</b><span class="sec-meta">${esc(meta)}</span></div></div>`;
}).join(""):`<div class="gcard-meta">${esc(t("sec.log_empty"))}</div>`;
};
document.querySelectorAll("[data-sec-filter]").forEach(b=>{
b.setAttribute("aria-pressed",String(b.dataset.secFilter===_secFilter));
b.onclick=()=>{
_secFilter=b.dataset.secFilter;
document.querySelectorAll("[data-sec-filter]").forEach(x=> x.setAttribute("aria-pressed",String(x===b)));
paintLog();
};
});
paintLog();
}





async function renderTfa(rootEl){
const head=document.getElementById("tfaHead");
const body=document.getElementById("tfaBody");
const st=document.getElementById("tfaStatus");
if(!head||!body)return;
let a={};
try{a=await(await fetch("/auth/status")).json();}catch(e){
head.innerHTML=WARN_ICON + " " + esc(window.t("cs.tfa_read_err"));return;
}
const bao=(m,loi)=>{if(st)st.innerHTML=(loi?WARN_ICON:OK_ICON)+ " " + esc(m);};





if(a.totp_broken){
head.innerHTML=WARN_ICON + " <b>" + esc(window.t("cs.tfa_broken_a"))+ "</b> " + esc(window.t("cs.tfa_broken_b"))
+ " <code>.secret_key</code> " + esc(window.t("cs.tfa_broken_c"))
+ " <b>" + esc(window.t("cs.tfa_broken_d"))+ "</b>. "
+ esc(window.t("cs.tfa_broken_e"));
body.innerHTML=`<div class="js-actions"><button class="gcard-btn" id="tfaOn">${esc(window.t("cs.tfa_reenable"))}</button></div>`;
const nutBatLai=document.getElementById("tfaOn");
if(nutBatLai)nutBatLai.onclick=async()=>{
const r=await(await fetch("/auth/2fa/start",{method:"POST"})).json();
if(!r.ok){bao(r.error||window.t("cs.tfa_start_err"),true);return;}
batLuong2Fa(body,r,bao,rootEl);
};
return;
}

if(a.totp_enabled){
const con=Number(a.totp_recovery_left||0);
head.innerHTML=ic("shield")+ " <b>" + esc(window.t("cs.tfa_on_a"))+ "</b> " + esc(window.t("cs.tfa_on_b"))
+ ` ${esc(window.t("cs.tfa_rec_pre"))} <b>${con}</b> ${esc(window.t("cs.tfa_rec_left"))}`
+(con <=2?' <span class="tfa-warn">' + esc(window.t("cs.tfa_rec_low"))+ '</span>':"");
body.innerHTML=`
        <label class="js-lbl">${esc(window.t("cs.tfa_pw_lbl"))}</label>
        <input class="js-input" id="tfaPw" type="password" placeholder="${esc(window.t("cs.ac_cur_pw_ph"))}">
        <label class="js-lbl">${esc(window.t("cs.tfa_code_lbl"))}</label>
        <input class="js-input" id="tfaCode" inputmode="numeric" placeholder="${esc(window.t("cs.tfa_code_ph"))}">
        <div class="js-actions">
          <button class="gcard-btn" id="tfaRegen">${esc(window.t("cs.tfa_regen"))}</button>
          <button class="gcard-btn ghost" id="tfaOff">${esc(window.t("cs.tfa_off"))}</button>
        </div>`;
document.getElementById("tfaRegen").onclick=async()=>{
const pw=document.getElementById("tfaPw").value;
if(!pw){bao(window.t("cs.tfa_need_pw"),true);return;}
const fd=new FormData();fd.append("password",pw);
const r=await(await fetch("/auth/2fa/recovery",{method:"POST",body:fd})).json();
if(!r.ok){bao(r.error||window.t("cs.ac_err_dot"),true);return;}
hienMaKhoiPhuc(body,r.recovery,window.t("cs.tfa_regen_note"));
bao(window.t("cs.tfa_regen_ok"));
};
document.getElementById("tfaOff").onclick=async()=>{
if(!confirm(window.t("cs.tfa_off_confirm")))return;
const fd=new FormData();
fd.append("password",document.getElementById("tfaPw").value);
fd.append("code",document.getElementById("tfaCode").value.trim());
const r=await(await fetch("/auth/2fa/disable",{method:"POST",body:fd})).json();
if(!r.ok){bao(r.error||window.t("cs.ac_err_dot"),true);return;}
renderTfa(rootEl);
};
return;
}



head.innerHTML=a.totp_suggested
?ic("shield")+ " <b>" + esc(window.t("cs.tfa_sug_a"))+ "</b> " + esc(window.t("cs.tfa_sug_b"))
:ic("shield")+ " " + esc(window.t("cs.tfa_off_note"));
body.innerHTML=`<div class="js-actions"><button class="gcard-btn" id="tfaOn">${esc(window.t("cs.tfa_on_btn"))}</button></div>`;
document.getElementById("tfaOn").onclick=async()=>{
const r=await(await fetch("/auth/2fa/start",{method:"POST"})).json();
if(!r.ok){bao(r.error||window.t("cs.tfa_start_err"),true);return;}
batLuong2Fa(body,r,bao,rootEl);
};
}



function batLuong2Fa(body,r,bao,rootEl){
body.innerHTML=`
      <div class="tfa-steps">
        <div class="tfa-step"><b>1.</b> ${esc(window.t("cs.tfa_s1"))}</div>
        <div class="tfa-qr">${r.qr_svg||'<div class="gcard-meta">' + esc(window.t("cs.tfa_no_qr"))+ '</div>'}</div>
        <div class="tfa-step"><b>2.</b> ${esc(window.t("cs.tfa_s2"))}
          <code class="tfa-secret">${esc(r.secret)}</code></div>
        <div class="tfa-step"><b>3.</b> ${esc(window.t("cs.tfa_s3"))}</div>
        <input class="js-input" id="tfaVerify" inputmode="numeric" placeholder="${esc(window.t("cs.tfa_code6_ph"))}">
        <div class="js-actions">
          <button class="gcard-btn" id="tfaConfirm">${esc(window.t("cs.tfa_confirm"))}</button>
          <button class="gcard-btn ghost" id="tfaCancel">${esc(window.t("common.cancel"))}</button>
        </div>
      </div>`;
const inp=document.getElementById("tfaVerify");
inp.focus();
const xacNhan=async()=>{
const fd=new FormData();fd.append("code",inp.value.trim());
const d=await(await fetch("/auth/2fa/enable",{method:"POST",body:fd})).json();
if(!d.ok){bao(d.error||window.t("cs.tfa_bad_code"),true);inp.select();return;}

hienMaKhoiPhuc(body,d.recovery,window.t("cs.tfa_saved_note"));
bao(window.t("cs.tfa_enabled_ok"));
};
document.getElementById("tfaConfirm").onclick=xacNhan;
inp.addEventListener("keydown",(e)=>{if(e.key==="Enter")xacNhan();});
document.getElementById("tfaCancel").onclick=()=> renderTfa(rootEl);
}

function hienMaKhoiPhuc(body,ds,loiNhan){
body.innerHTML=`
      <div class="tfa-rec">
        <div class="tfa-rec-note">${esc(loiNhan)}</div>
        <div class="tfa-rec-grid">${(ds||[]).map(m=> `<code>${esc(m)}</code>`).join("")}</div>
        <div class="js-actions">
          <button class="gcard-btn" id="tfaCopy">${esc(window.t("cs.tfa_copy_all"))}</button>
          <button class="gcard-btn ghost" id="tfaDone">${esc(window.t("cs.tfa_done"))}</button>
        </div>
      </div>`;
document.getElementById("tfaCopy").onclick=async()=>{
try{await navigator.clipboard.writeText((ds||[]).join("\n"));}catch(e){}
document.getElementById("tfaCopy").textContent=window.t("cs.ac_copied");
};
document.getElementById("tfaDone").onclick=()=> location.reload();
}




function renderTokenPanel(box){
if(!box)return;
box.innerHTML=`
      <div class="cview-section">
        <div class="gcard-meta tk-intro">${infoPair(`${esc(window.t("cs.ac_tk_intro_a"))} <b>Javis CLI</b> ${esc(window.t("cs.ac_tk_intro_b"))}`)}</div>
        <div class="gcard" style="max-width:560px">
          <label class="js-lbl">${esc(window.t("cs.ac_tk_name"))}</label>
          <input class="js-input" id="tkName" placeholder="${esc(window.t("cs.ac_tk_name_ph"))}">
          <label class="js-lbl">${esc(window.t("cs.ac_tk_scope"))}</label>
          <select class="js-input" id="tkScope">
            <option value="chat">${esc(window.t("cs.ac_tk_scope_chat"))}</option>
            <option value="full">${esc(window.t("cs.ac_tk_scope_full"))}</option>
          </select>
          <div class="js-actions"><button class="gcard-btn" id="tkCreate">${esc(window.t("cs.ac_tk_create"))}</button></div>
          <div class="gcard-meta" id="tkStatus"></div>
          <div id="tkNew"></div>
          <div id="tkList" class="tk-list"></div>
          <div class="tk-docs">
            <a href="https://github.com/blogminhquy/javis-os/blob/main/docs/24-cli-terminal.md" target="_blank" rel="noopener">${esc(window.t("cs.ac_doc_cli"))} ↗</a>
            <a href="https://github.com/blogminhquy/javis-os/blob/main/docs/14-bao-mat-tai-khoan.md" target="_blank" rel="noopener">${esc(window.t("cs.ac_doc_sec"))} ↗</a>
          </div>
        </div>
      </div>
`;
renderTokens();
document.getElementById("tkCreate").onclick=async()=>{
const st=document.getElementById("tkStatus");
st.textContent=window.t("cs.ac_creating");
const fd=new FormData();
fd.append("name",document.getElementById("tkName").value.trim());
fd.append("scope",document.getElementById("tkScope").value);
let r;
try{r=await(await fetch("/auth/tokens",{method:"POST",body:fd})).json();}
catch(e){st.innerHTML=WARN_ICON + " " + esc(window.t("cs.ch_net_err"));return;}
if(!r.ok){st.innerHTML=Icons.warn(r.error||window.t("cs.ac_tk_fail"));return;}
st.textContent="";
document.getElementById("tkName").value="";


document.getElementById("tkNew").innerHTML=`
        <div class="tk-new">
          <div class="tk-new-hd">${OK_ICON} ${esc(window.t("cs.ac_tk_new_hd"))}</div>
          <code class="tk-code" id="tkRaw">${esc(r.token||"")}</code>
          <div class="js-actions">
            <button class="gcard-btn" id="tkCopy">Copy</button>
            <button class="gcard-btn ghost" id="tkHide">${esc(window.t("cs.ac_tk_hide"))}</button>
          </div>
          <div class="gcard-meta">${esc(window.t("cs.ac_tk_paste"))} <code>javis login ${esc(location.origin)} --token &lt;token&gt;</code></div>
          <div class="gcard-meta">${esc(window.t("cs.ac_tk_nocli"))} <code>pip install javis-cli</code> · <a class="tk-doclink" href="https://github.com/blogminhquy/javis-os/blob/main/docs/24-cli-terminal.md" target="_blank" rel="noopener">${esc(window.t("cs.ac_tk_seedoc"))} ↗</a></div>
        </div>`;
document.getElementById("tkCopy").onclick=()=>{
const c=document.getElementById("tkCopy");
try{navigator.clipboard.writeText(r.token||"");c.textContent=window.t("cs.ac_copied");}
catch(e){c.textContent=window.t("cs.ac_copy_manual");}
};
document.getElementById("tkHide").onclick=()=>{document.getElementById("tkNew").innerHTML="";};
renderTokens();
};
}



async function renderTokens(){
const box=document.getElementById("tkList");
if(!box)return;
let d;
try{d=await(await fetch("/auth/tokens")).json();}
catch(e){box.innerHTML=`<div class="gcard-meta">${WARN_ICON} ${esc(window.t("cs.tk_read_err"))}</div>`;return;}
const ds=d.tokens||[];
if(!ds.length){box.innerHTML='<div class="gcard-meta">' + esc(window.t("cs.tk_empty"))+ '</div>';return;}
box.innerHTML=ds.map(t=>{
const dung=Number(t.last_used_at)> 0
?window.t("cs.tk_last_used")+ " " + new Date(Number(t.last_used_at)*1000).toLocaleString(LOC())
:window.t("cs.tk_never_used");
const pv=window.t(t.scope==="chat"?"cs.tk_scope_chat":"cs.tk_scope_full");
return `<div class="tk-row">
        <div class="tk-info">
          <b>${esc(t.name||window.t("cs.tk_noname"))}</b>
          <span class="tk-meta"><code>${esc(t.prefix||"")}…</code> · ${esc(pv)} · ${esc(dung)}</span>
        </div>
        <button class="gcard-btn ghost tk-del" data-id="${esc(t.id||"")}">${esc(window.t("cs.tk_revoke"))}</button>
      </div>`;
}).join("");
box.querySelectorAll(".tk-del").forEach(b=>{
b.onclick=async()=>{
if(!confirm(window.t("cs.tk_revoke_confirm")))return;
const fd=new FormData();fd.append("id",b.dataset.id||"");
try{await fetch("/auth/tokens/revoke",{method:"POST",body:fd});}catch(e){}
renderTokens();
};
});
}





let _toastTimer=0;
function toast(text,isError){
const old=document.getElementById("csToast");
if(old)old.remove();
clearTimeout(_toastTimer);
const n=document.createElement("div");
n.id="csToast";
n.className="mp-toast";
n.setAttribute("role",isError?"alert":"status");
if(isError)n.style.background="var(--danger, #b42318)";
n.textContent=String(text||"");
document.body.appendChild(n);
_toastTimer=setTimeout(()=> n.remove(),isError?5000:2500);
}

async function saveSetting(section,dataObj){
const fd=new FormData();
fd.append("section",section);
fd.append("data",JSON.stringify(dataObj));
let res;
try{res=await(await fetch("/settings",{method:"POST",body:fd})).json();}
catch(e){res={ok:false};}



if(section==="model"){forgetModelLists();refreshModelUi();}
return res;
}




function forgetModelLists(){
try{if(window.JavisModelList)window.JavisModelList.clearCache();}catch(e){}
}



function refreshModelUi(){
try{if(window.initModelBar)window.initModelBar();}catch(e){}


try{if(window.JavisStudio&&window.JavisStudio.quenForm)window.JavisStudio.quenForm();}catch(e){}
}
if(typeof window !=="undefined")window.JavisRefreshModelUi=refreshModelUi;



function parkQuickSet(resetDrafts=false){
const qs=document.getElementById("quickSet");
const holder=document.getElementById("quickSetHolder");
if(qs&&resetDrafts){
delete qs.dataset.generalReady;
qs.querySelectorAll("[data-settings-ready]").forEach(node=> delete node.dataset.settingsReady);
}
if(qs&&holder&&qs.parentNode !==holder)holder.appendChild(qs);
}










async function renderTfaRow(){
const row=document.getElementById("setTfaRow");
if(!row)return;
let a={};
try{a=await(await fetch("/auth/status")).json();}catch(e){row.hidden=true;return;}


if(a.needs_setup){
row.hidden=false;
row.innerHTML=`${ic("shield")} ${esc(window.t("cs.ac_2fa_head"))}: <b>${esc(window.t("cs.tfa_row_needpw_a"))}</b> ${esc(window.t("cs.tfa_row_needpw_b"))}`;
return;
}
const con=Number(a.totp_recovery_left||0);
row.hidden=false;


row.innerHTML=a.totp_broken
?`${ic("shield")} ${esc(window.t("cs.ac_2fa_head"))}: <b class="tfa-low">${esc(window.t("cs.tfa_row_broken"))}</b>`
+ ` ${esc(window.t("cs.tfa_row_broken_b"))}`
+ ` <button class="s-btn" data-settings-go="account" data-ac-open="security">${esc(window.t("cs.tfa_row_fix"))}</button>`
:a.totp_enabled
?`${ic("shield")} ${esc(window.t("cs.ac_2fa_head"))}: <b class="tfa-on">${esc(window.t("cs.tfa_row_on"))}</b>`
+ ` · ${esc(window.t("cs.tfa_row_left",{so:con}))}`
+(con <=2?` <b class="tfa-low">${esc(window.t("cs.tfa_row_low"))}</b>`:"")
+ ` <button class="s-btn-ghost" data-settings-go="account" data-ac-open="security">${esc(window.t("cs.tfa_row_manage"))}</button>`
:`${ic("shield")} ${esc(window.t("cs.ac_2fa_head"))}: <b class="tfa-off">${esc(window.t("cs.tfa_row_off"))}</b>`
+ ` ${esc(window.t("cs.tfa_off_note2"))}`
+ ` <button class="s-btn" data-settings-go="account" data-ac-open="security">${esc(window.t("cs.tfa_row_enable"))}</button>`;
}








const OPENAI_TTS_VOICES=["alloy","ash","ballad","coral","echo","fable","nova","onyx","sage","shimmer","verse"];
const LIVE_API_NAMES={gemini:"Gemini",openai:"OpenAI","gpt-live":"GPT-Live"};

const CALL_REASON={
auto_api:"settings.vc_reason_auto_api",auto_basic:"settings.vc_reason_auto_basic",
chosen_unavailable:"settings.vc_reason_chosen_unavailable",
};
const CHATGPT_DETAIL={
no_cli:"settings.vc_detail_no_cli",no_login:"settings.vc_detail_no_login",old_cli:"settings.vc_detail_old_cli",
quota:"settings.vc_detail_quota",
};

async function renderVoiceCard(){
const gen=_renderGen;
const $=(id)=> document.getElementById(id);
if(!$("voiceCard"))return;
let o=null;
try{o=await(await fetch("/voice/options?brains=0",{cache:"no-store"})).json();}catch(e){o=null;}
if(gen !==_renderGen)return;
if(!o||!o.ok){$("vcNow").textContent=t("settings.v2_load_fail");return;}
const call=o.call||{},tts=o.tts||{},v=o.voice||{};
const opt=(val,label,cur)=> `<option value="${esc(val)}"${val===cur?" selected":""}>${esc(label)}</option>`;



const engineName=call.engine==="chatgpt"?"ChatGPT Live"
:call.engine==="api"?t("call.engine_api",{provider:LIVE_API_NAMES[call.live_provider]||"API"})
:t("call.engine_basic");

const parts=[];
if(call.engine==="basic"&&o.voice_brain&&o.voice_brain.id)parts.push(t("settings.vc_now_brain",{brain:o.voice_brain.label}));
if(CALL_REASON[call.reason])parts.push(t(CALL_REASON[call.reason]));
if(call.engine !=="chatgpt"&&["auto","chatgpt"].includes(call.setting||"auto")&&CHATGPT_DETAIL[call.detail])parts.push(t(CHATGPT_DETAIL[call.detail]));
const nowExtra=parts.join(" ");

const luuGiong=async(data)=>{
const st=$("vcStatus");
st.textContent=t("settings.saving");
const r=await saveSetting("voice",data);
st.textContent=r&&r.ok?t("settings.vc_saved"):t("settings.save_failed");
_settings=null;
try{if(window.JavisVoiceMode)window.JavisVoiceMode.refresh();}catch(e){}
return r;
};


const sel=$("vcVoice"),tryBtn=$("vcTry");
const edgeSel=$("voiceSel");
const basic=call.engine==="basic";
const VC=window.JavisVoiceCatalog||{gioiCua:()=> "n",tenDep:(x)=> x,nhomTheoGioi:(d)=>({f:[],m:[],n:d||[]}),
lechGioi:()=> null,giongCungGioi:()=> ""};
const tenGioi=(g)=> g==="f"?t("settings.vc_g_f"):g==="m"?t("settings.vc_g_m"):"";

const nhanGiong=(x)=> VC.tenDep(x)+(tenGioi(VC.gioiCua(x))?" · " + tenGioi(VC.gioiCua(x)):"");
const theoGioi=(ds,cur,val=(x)=> x)=>{
const g=VC.nhomTheoGioi(ds);
const nhom=(k,label)=> g[k].length
?`<optgroup label="${esc(label)}">${g[k].map(x=> opt(val(x),nhanGiong(x),cur)).join("")}</optgroup>`:"";
return nhom("f",t("settings.vc_grp_f"))+ nhom("m",t("settings.vc_grp_m"))+ nhom("n",t("settings.vc_grp_other"));
};



const readSel=basic?sel:$("vcReadVoice");

const edgeNow=tts.edge_voice||(edgeSel?edgeSel.value:"");
const basicVoice=tts.provider==="openai"?"openai:" +(tts.openai_voice||"alloy")
:tts.provider==="elevenlabs"?"elevenlabs":"edge:" + edgeNow;
const basicList=()=>{
const edgeOpts=edgeSel?Array.from(edgeSel.options).map(x=> opt("edge:" + x.value,x.textContent,basicVoice)).join(""):"";
const oaOn=tts.openai_key_set||tts.provider==="openai";
return `<optgroup label="${esc(t("settings.vc_group_edge"))}">${edgeOpts}</optgroup>`
+(oaOn?`<optgroup label="OpenAI">${OPENAI_TTS_VOICES.map(x=> opt("openai:" + x,nhanGiong(x),basicVoice)).join("")}</optgroup>`:"")
+ `<optgroup label="ElevenLabs">${opt("elevenlabs",t("settings.vc_eleven_opt"),basicVoice)}</optgroup>`;
};
let liveVoices=[];
if(call.engine==="chatgpt"){
const p=(o.live_providers||[]).find(x=> x.id==="chatgpt")||{};
liveVoices=p.voices||[];
sel.innerHTML=theoGioi(liveVoices,o.chatgpt_voice||p.default_voice);
}else if(call.engine==="api"){
const p=(o.live_providers||[]).find(x=> x.id===call.live_provider)||{};
liveVoices=p.voices||[];
const cur=liveVoices.includes(v.live_voice)?v.live_voice:(p.default_voice||liveVoices[0]||"");
sel.innerHTML=theoGioi(liveVoices,cur);
}


readSel.innerHTML=basicList();
$("vcReadRow").hidden=basic;

$("vcVoiceLbl").textContent=basic?t("settings.vc_voice"):t("settings.vc_voice_call");
$("vcVoiceSub").textContent=basic?t("settings.vc_voice_sub_basic"):t("settings.vc_voice_sub_live",{engine:engineName});
tryBtn.hidden=call.engine==="api";
$("vcVoiceNote").hidden=!(basic&&readSel.value.startsWith("edge:"));
$("vcRateRow").hidden=!basic;
$("vcOpenaiNote").hidden=!!tts.openai_key_set;
$("vcEleven").hidden=readSel.value !=="elevenlabs";
$("vcElKeySet").hidden=!tts.elevenlabs_key_set;
$("vcElVoice").value=tts.elevenlabs_voice||"";



const chuChon=(s)=>{const o2=Array.from(s.options||[]).find(x=> x.value===s.value);return o2?o2.textContent:"";};
const capNhatNghe=()=>{
const docLbl=chuChon(readSel);
$("vcNow").innerHTML=(basic
?`<div>${esc(t("settings.vc_hear_basic",{voice:docLbl}))}</div>`
:`<div>${esc(t("settings.vc_hear_call",{engine:engineName,voice:chuChon(sel)}))}</div>`
+ `<div>${esc(t("settings.vc_hear_read",{voice:docLbl}))}</div>`)
+(nowExtra?`<div class="vc-now-why">${esc(nowExtra)}</div>`:"");
const lech=basic?null:VC.lechGioi(sel.value,readSel.value.startsWith("edge:")?readSel.value.slice(5):readSel.value);
const box=$("vcMismatch");
const doiSang=lech?VC.giongCungGioi(liveVoices,lech.doc):"";
box.hidden=!(lech&&doiSang);
if(lech&&doiSang){
$("vcMismatchTxt").textContent=t("settings.vc_mismatch",{call:tenGioi(lech.goi).toLowerCase(),read:tenGioi(lech.doc).toLowerCase()});
const fix=$("vcMismatchFix");
fix.textContent=t("settings.vc_mismatch_fix",{voice:nhanGiong(doiSang)});
fix.onclick=()=>{sel.value=doiSang;sel.onchange();};
}
};


const daLuu=(el,r)=>{
if(!el)return;
el.textContent=r&&r.ok===false?t("settings.save_failed"):t("settings.vc_saved_short");
el.classList.toggle("bad",!!(r&&r.ok===false));
el.classList.add("on");
clearTimeout(el._tm);
el._tm=setTimeout(()=> el.classList.remove("on"),2600);
};
const savedEl=(s)=> s===sel?$("vcVoiceSaved"):$("vcReadSaved");
const pickReading=async(val)=>{
$("vcVoiceNote").hidden=!(basic&&val.startsWith("edge:"));
$("vcEleven").hidden=val !=="elevenlabs";
let r={ok:true};
if(val.startsWith("edge:")){


if(edgeSel){edgeSel.value=val.slice(5);edgeSel.dispatchEvent(new Event("change"));}
r=await luuGiong({tts_provider:"edge",edge_voice:val.slice(5)});
tts.provider="edge";tts.edge_voice=val.slice(5);
}else if(val.startsWith("openai:")){
r=await luuGiong({tts_provider:"openai",openai_tts_voice:val.slice(7)});
tts.provider="openai";
}else{
r=await luuGiong({tts_provider:"elevenlabs"});
tts.provider="elevenlabs";
if(!tts.elevenlabs_key_set)$("vcElKey").focus();
else loadElevenVoices();
}
daLuu(savedEl(readSel),r);
capNhatNghe();
};
sel.onchange=async()=>{
const val=sel.value;
if(call.engine==="chatgpt"||call.engine==="api"){
const r=await luuGiong(call.engine==="chatgpt"?{chatgpt_voice:val}:{live_voice:val});
daLuu(savedEl(sel),r);
capNhatNghe();
return;
}
await pickReading(val);
};
if(!basic)readSel.onchange=()=> pickReading(readSel.value);
capNhatNghe();


tryBtn.onclick=()=>{
try{
if(window._vcSample)window._vcSample.pause();
if(call.engine==="chatgpt"){
window._vcSample=new Audio("/static/voices/" + encodeURIComponent(sel.value)+ ".mp3");
window._vcSample.play().catch(()=>{});
}else if(window.JavisVoiceSample)window.JavisVoiceSample();
}catch(e){}
};
$("vcReadTry").onclick=()=>{try{if(window.JavisVoiceSample)window.JavisVoiceSample();}catch(e){}};




const liveBox=$("vcLiveBox");
if(liveBox){
liveBox.hidden=call.engine !=="api";
$("vcLiveProactive").value=v.live_proactive===false?"off":"on";
$("vcLiveTurn").value=v.live_turn||"normal";
$("vcLiveProactive").onchange=()=> luuGiong({live_proactive:$("vcLiveProactive").value==="on"});
$("vcLiveTurn").onchange=()=> luuGiong({live_turn:$("vcLiveTurn").value});
}

$("vcEngine").value=call.setting||"auto";
$("vcEngine").onchange=async()=>{
await luuGiong({call_engine:$("vcEngine").value});
renderVoiceCard();
};







const brainBox=$("vcBrainBox");
if(brainBox)brainBox.hidden=!basic;
const brainSel=$("vcBrain");
const choices=o.brain_choices||[];
const brainCur=v.mode==="standard"?"main":(v.brain_provider||"auto");
const autoPick=choices.find(b=> b.id===o.brain_auto);
brainSel.innerHTML=opt("auto",autoPick?t("settings.vc_brain_auto_pick",{brain:autoPick.label}):t("settings.vc_brain_auto"),brainCur)
+ opt("main",t("settings.vc_brain_main"),brainCur)
+ choices.map(b=> opt(b.id,b.available?b.label:t("settings.vc_brain_unavailable",{brain:b.label}),brainCur)).join("");
brainSel.onchange=async()=>{
const val=brainSel.value;
const provider=val==="auto"||val==="main"?"":val;
if(val==="main")await luuGiong({mode:"standard",brain_provider:""});
else await luuGiong({mode:"fast",brain_provider:provider});
renderVoiceCard();
};




const modelRow=$("vcBrainModelRow"),modelSel=$("vcBrainModel");
const modelFor=brainCur==="main"?"":brainCur==="auto"?(o.brain_auto||""):brainCur;
let curModel=((v.brain_models||{})[modelFor])||"";
const fillModels=(list,loading)=>{
const pick=choices.find(b=> b.id===modelFor)||{};
const def=pick.default_model?t("settings.vc_brain_model_default_named",{model:pick.default_model}):t("settings.vc_brain_model_default");
const ids=list.map(m=> m.id);

const missing=curModel&&!ids.includes(curModel)
?opt(curModel,loading?curModel:t("settings.vc_brain_model_missing",{model:curModel}),curModel):"";
modelSel.innerHTML=opt("",def,curModel)+ missing
+ list.map(m=> opt(m.id,m.label||m.id,curModel)).join("")
+(loading?`<option value="" disabled>${esc(t("settings.vc_brain_model_loading"))}</option>`:"");
};
modelRow.hidden=!modelFor;
if(modelFor&&basic){
fillModels([],true);
modelSel.onchange=()=>{curModel=modelSel.value;return luuGiong({brain_model_for:modelFor,brain_model:curModel});};

fetch("/voice/brain-models?provider=" + encodeURIComponent(modelFor),{cache:"no-store"})
.then(r=> r.json()).catch(()=> null)
.then(ml=>{if(gen===_renderGen)fillModels((ml&&ml.ok&&ml.models)||[],false);});
}


$("vcElKey").onchange=async()=>{
const key=$("vcElKey").value.trim();
if(!key)return;
const r=await luuGiong({elevenlabs_key:key});
if(r&&r.ok){$("vcElKey").value="";tts.elevenlabs_key_set=true;$("vcElKeySet").hidden=false;loadElevenVoices();}
};
$("vcElVoice").onchange=()=> luuGiong({elevenlabs_voice:$("vcElVoice").value.trim()});

const elSel=$("vcElVoiceSel"),elMsg=$("vcElVoiceMsg");
function loadElevenVoices(){
if(!tts.elevenlabs_key_set)return;
elMsg.textContent=t("settings.vc_el_loading");
fetch("/voice/elevenlabs/voices",{cache:"no-store"}).then(r=> r.json()).catch(()=> null).then(d=>{
if(gen !==_renderGen)return;
if(!d||!d.ok||!(d.voices||[]).length){
elSel.hidden=true;$("vcElVoice").hidden=false;
elMsg.textContent=(d&&d.error)||t("settings.vc_el_load_fail");
return;
}
const cur=tts.elevenlabs_voice||"";
const row=(x)=> opt(x.id,[x.name,[x.gender,x.accent].filter(Boolean).join(", ")].filter(Boolean).join(" · "),cur);
const mine=d.voices.filter(x=> x.category !=="premade"),premade=d.voices.filter(x=> x.category==="premade");
const known=d.voices.some(x=> x.id===cur);
elSel.innerHTML=(cur&&!known?opt(cur,t("settings.vc_el_custom",{id:cur}),cur):"")
+(mine.length?`<optgroup label="${esc(t("settings.vc_el_mine"))}">${mine.map(row).join("")}</optgroup>`:"")
+(premade.length?`<optgroup label="${esc(t("settings.vc_el_premade"))}">${premade.map(row).join("")}</optgroup>`:"");
if(!cur)elSel.value=d.voices[0].id;
elSel.hidden=false;$("vcElVoice").hidden=true;elMsg.textContent="";
});
}
elSel.onchange=()=>{tts.elevenlabs_voice=elSel.value;$("vcElVoice").value=elSel.value;return luuGiong({elevenlabs_voice:elSel.value});};
const EL_MODEL_LABEL={
eleven_flash_v2_5:"settings.vc_el_model_flash",eleven_v3:"settings.vc_el_model_v3",
eleven_turbo_v2_5:"settings.vc_el_model_turbo",eleven_multilingual_v2:"settings.vc_el_model_v2",
};
const elModels=(tts.elevenlabs_models||[]).filter(m=> m.id);
const elModelCur=tts.elevenlabs_model||"eleven_flash_v2_5";
$("vcElModel").innerHTML=elModels.map(m=> opt(m.id,EL_MODEL_LABEL[m.id]?t(EL_MODEL_LABEL[m.id]):m.id,elModelCur)).join("");
$("vcElModel").onchange=()=> luuGiong({elevenlabs_model:$("vcElModel").value});
if(!$("vcEleven").hidden)loadElevenVoices();



const le=o.last_error||{},elErr=$("v2LastErr");
elErr.hidden=!le.error;
if(le.error){
const phut=Math.max(0,Math.round((Date.now() / 1000 - Number(le.at||0)) / 60));
elErr.innerHTML=WARN_ICON + " " + esc(t("settings.v2_last_error",
{brain:le.label||le.provider||"?",error:le.error,min:phut}));
}
}





















const SHARE_PER_PAGE=20;

const SHARE_SEARCH_MIN=1;

async function renderSharePage(el){
const gen=_renderGen;
const state={query:"",filter:"all",sort:"new",page:0};
try{
const saved=JSON.parse(localStorage.getItem("javis.share.view")||"{}");
if(["all","file","chat","unseen"].indexOf(saved.filter)>=0)state.filter=saved.filter;
if(["new","views","recent"].indexOf(saved.sort)>=0)state.sort=saved.sort;
}catch(e){}
el.innerHTML=`<div class="pg-loading pg-page">${esc(t("common.loading"))}</div>`;
let links=[];
try{
const r=await fetch("/share/list");
const d=await r.json();
links=(d&&d.items)||[];
}catch(e){
el.innerHTML=`<div class="settings-page"><div class="settings-card compact"><p>${esc(t("app.err_net"))}</p></div></div>`;
return;
}
if(gen !==_renderGen)return;
const stats=(m)=> m.stats||{views:0,visitors:0,last:0,week:0,days:[]};
const num=(n)=> Number(n||0).toLocaleString();
draw();

function remember(){
try{localStorage.setItem("javis.share.view",JSON.stringify({filter:state.filter,sort:state.sort}));}catch(e){}
}

function plain(x){
return String(x||"").normalize("NFD").replace(/[̀-ͯ]/g,"")
.replace(/[đĐ]/g,"d").toLowerCase();
}

function visible(){
const words=plain(state.query).trim().split(/\s+/).filter(Boolean);
let out=links.filter((m)=>{
if(state.filter==="file"&&m.loai==="hoi_thoai")return false;
if(state.filter==="chat"&&m.loai !=="hoi_thoai")return false;
if(state.filter==="unseen"&&stats(m).views > 0)return false;
if(!words.length)return true;
const hay=plain((m.ten||"")+ " " +(m.path||"")+ " " +(m.slug||""));
return words.every((w)=> hay.indexOf(w)>=0);
});
const by={
new:(a,b)=>(b.tao_luc||0)-(a.tao_luc||0),
views:(a,b)=> stats(b).views - stats(a).views||(b.tao_luc||0)-(a.tao_luc||0),
recent:(a,b)=>(stats(b).last||0)-(stats(a).last||0)||(b.tao_luc||0)-(a.tao_luc||0),
}[state.sort];
return out.slice().sort(by);
}

function draw(){
if(!links.length){
el.innerHTML=`<div class="settings-page"><div class="settings-card compact">
          <p>${esc(t("share.empty"))}</p></div></div>`;
return;
}
const JI=window.JavisInfo;
const infoBtn=()=>(JI?JI.btn(t("info.more")):"");
const infoBody=(h)=>(JI?JI.body(h):'<div class="info-body">' + h + "</div>");
const total=links.reduce((s,m)=> s + stats(m).views,0);
const week=links.reduce((s,m)=> s + stats(m).week,0);
const showSearch=links.length > SHARE_SEARCH_MIN;
const chip=(v,key)=> `<button type="button" class="share-chip${state.filter===v?" on":""}" data-share-filter="${v}" aria-pressed="${state.filter===v}">${esc(t(key))}</button>`;
const opt=(v,key)=> `<option value="${v}"${state.sort===v?" selected":""}>${esc(t(key))}</option>`;
el.innerHTML=`<div class="settings-page"><div class="settings-card share-card">
        <div class="share-sum">
          <span class="share-stat"><b class="share-total">${links.length}</b> ${esc(t("share.live_links"))}</span>
          <span class="share-stat">${ic("eye")}<b>${num(total)}</b> ${esc(t("share.views"))}</span>
          <span class="share-stat">${ic("trending-up")}<b>${num(week)}</b> ${esc(t("share.in_7_days"))}</span>
          ${infoBtn()}
        </div>
        ${infoBody(esc(t("share.warn"))+ "<br><br>" + esc(t("share.stats_info")))}
        ${showSearch?`<input id="shareSearch" class="share-search" type="search" spellcheck="false"
          autocomplete="off" placeholder="${esc(t("share.search_ph"))}" value="${esc(state.query)}">`:""}
        <div class="share-tools">
          <div class="share-chips" role="group">${chip("all","share.f_all")}${chip("file","share.f_file")}${chip("chat","share.f_chat")}${chip("unseen","share.f_unseen")}</div>
          <label class="share-sort">${ic("arrow-up-down")}<select id="shareSort" aria-label="${esc(t("share.sort"))}">${opt("new","share.s_new")}${opt("views","share.s_views")}${opt("recent","share.s_recent")}</select></label>
        </div>
        <div class="share-count" id="shareCount"></div>
        <div class="share-list" id="shareList"></div>
      </div></div>`;
drawList();
const box=el.querySelector("#shareSearch");

if(box)box.oninput=()=>{state.query=box.value;state.page=0;drawList();};
el.querySelectorAll("[data-share-filter]").forEach((b)=>{
b.onclick=()=>{state.filter=b.dataset.shareFilter;state.page=0;remember();draw();};
});
const sel=el.querySelector("#shareSort");
if(sel)sel.onchange=()=>{state.sort=sel.value;state.page=0;remember();drawList();};
}


function drawList(){
const box=el.querySelector("#shareList");
if(!box)return;
const rows=visible();
const count=el.querySelector("#shareCount");
if(count)count.textContent=(state.query.trim()||state.filter !=="all")
?t("share.count",{so:rows.length,tong:links.length}):"";
const empty=`<div class="share-empty">${esc(t("share.no_match"))}</div>`;
const P=(typeof window !=="undefined"&&window.JavisPager)||null;
if(P){
P(box,rows,SHARE_PER_PAGE,(page)=> page.map(row).join(""),empty,
{page:state.page,onPage:(p)=>{state.page=p;}});
}else{
box.innerHTML=rows.length?rows.map(row).join(""):empty;
}


box.onclick=(e)=>{
const b=e&&e.target&&e.target.closest
?e.target.closest("[data-share-revoke],[data-share-copy],[data-share-qr],[data-share-edit]"):null;
if(!b||b.disabled)return undefined;
if(b.dataset.shareRevoke)return revoke(b);
if(b.dataset.shareCopy)return copy(b);
if(b.dataset.shareQr)return qr(b.dataset.shareQr);
return edit(b.dataset.shareEdit);
};
}

function ago(sec){
const s=Math.max(0,Date.now() / 1000 - sec);
if(s < 60)return t("share.ago_now");
if(s < 3600)return t("share.ago_min",{n:Math.floor(s / 60)});
if(s < 86400)return t("share.ago_hour",{n:Math.floor(s / 3600)});
if(s < 30*86400)return t("share.ago_day",{n:Math.floor(s / 86400)});
return when(sec);
}
function when(sec){
try{return new Date(sec*1000).toLocaleDateString();}catch(e){return "";}
}

function spark(days){
const top=Math.max.apply(null,(days||[]).concat([0]));
if(!top)return "";
return `<span class="share-spark" title="${esc(t("share.chart"))}" aria-hidden="true">${days.map((n)=>
`<i style="height:${n?Math.max(12,Math.round((n / top)*100)):4}%"${n?"":' class="z"'}></i>`).join("")}</span>`;
}

function row(m){
const url=location.origin + m.url;
const name=m.ten||String(m.path||"").split("/").pop()||m.path;
const st=stats(m);
const chat=m.loai==="hoi_thoai";
const where=chat?ic("messages-square")+ " " + esc(t("share.chat_label")):esc(m.path||"");
const seen=st.views
?`<span class="share-views">${ic("eye")}<b>${num(st.views)}</b></span>`
+ `<span>${esc(t("share.visitors",{n:num(st.visitors)}))}</span>`
+ `<span>${esc(t("share.week",{n:num(st.week)}))}</span>`
+(st.last?`<span>${esc(t("share.last_seen",{t:ago(st.last)}))}</span>`:"")
:`<span class="share-views none">${ic("eye-off")}${esc(t("share.never"))}</span>`;
const b=(attr,val,icon,key,cls)=> `<button type="button" class="share-ib${cls?" " + cls:""}" ${attr}="${esc(val)}" aria-label="${esc(t(key)+ ": " + name)}" title="${esc(t(key))}">${ic(icon)}</button>`;
return `<div class="share-row" data-token="${esc(m.token)}">
        <div class="share-info">
          <div class="share-name">${esc(name)}</div>
          <div class="share-path">${where}${m.tao_luc?" · " + esc(when(m.tao_luc)):""}</div>
          <a class="share-url" href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a>
          <div class="share-meta">${seen}${spark(st.days)}</div>
        </div>
        <div class="share-acts">
          <a class="share-ib" href="${esc(url)}" target="_blank" rel="noopener" aria-label="${esc(t("share.a_open")+ ": " + name)}" title="${esc(t("share.a_open"))}">${ic("external-link")}</a>
          ${b("data-share-copy",url,"copy","share.a_copy")}
          ${b("data-share-qr",m.token,"qr-code","share.a_qr")}
          ${b("data-share-edit",m.token,"pencil","share.a_edit")}
          ${b("data-share-revoke",m.token,"trash-2","share.a_revoke","bad")}
        </div>
      </div>`;
}

function copy(b){
const url=b.dataset.shareCopy;
const done=()=>{
b.innerHTML=ic("check");
b.classList.add("ok");
b.title=t("common.copied");
setTimeout(()=>{b.innerHTML=ic("copy");b.classList.remove("ok");b.title=t("share.a_copy");},1400);
};
writeClipboard(url,done);
}

function copyText(url,b){
writeClipboard(url,()=>{
const was=b.innerHTML;
b.innerHTML=ic("check")+ " " + esc(t("common.copied"));
setTimeout(()=>{b.innerHTML=was;},1400);
});
}
function writeClipboard(url,done){

if(navigator.clipboard&&window.isSecureContext){
navigator.clipboard.writeText(url).then(done).catch(()=>{});
}else{
const o=document.createElement("textarea");
o.value=url;document.body.appendChild(o);o.select();
try{document.execCommand("copy");done();}catch(e){}
o.remove();
}
}



function qr(token){
const m=links.find((x)=> x.token===token);
if(!m)return;
const url=location.origin + m.url;
const src=(fmt,dl)=> "/share/qr?token=" + encodeURIComponent(token)+ "&origin=" + encodeURIComponent(location.origin)
+ "&fmt=" + fmt +(dl?"&dl=1":"");
const dlg=document.createElement("div");
dlg.className="share-dlg-wrap";
dlg.innerHTML=`<div class="share-dlg-scrim" data-dlg="close"></div>
        <div class="share-dlg share-qr-dlg" role="dialog" aria-modal="true" aria-label="${esc(t("share.qr_title"))}">
          <div class="share-dlg-h"><b>${esc(m.ten||t("share.qr_title"))}</b>
            <button type="button" class="share-ib" data-dlg="close" aria-label="${esc(t("common.cancel"))}">${ic("x")}</button></div>
          <img class="share-qr-img" src="${esc(src("svg"))}" alt="${esc(t("share.qr_title")+ ": " + url)}" width="240" height="240">
          <div class="share-qr-url">${esc(url)}</div>
          <div class="share-dlg-acts">
            <button type="button" class="gcard-btn ghost" data-dlg="copy">${ic("copy")} ${esc(t("share.a_copy"))}</button>
            <a class="gcard-btn" data-dlg="png" href="${esc(src("png",true))}" download>${ic("download")} ${esc(t("share.qr_png"))}</a>
          </div>
        </div>`;
document.body.appendChild(dlg);
const close=()=>{document.removeEventListener("keydown",onKey);dlg.remove();};
const onKey=(e)=>{if(e.key==="Escape")close();};
document.addEventListener("keydown",onKey);
dlg.querySelectorAll('[data-dlg="close"]').forEach((x)=>{x.onclick=close;});
const cp=dlg.querySelector('[data-dlg="copy"]');
if(cp)cp.onclick=()=> copyText(url,cp);
}


function edit(token){
const m=links.find((x)=> x.token===token);
if(!m)return;
const dlg=document.createElement("div");
dlg.className="share-dlg-wrap";
dlg.innerHTML=`<div class="share-dlg-scrim" data-dlg="close"></div>
        <div class="share-dlg" role="dialog" aria-modal="true" aria-label="${esc(t("share.edit_title"))}">
          <div class="share-dlg-h"><b>${esc(t("share.edit_title"))}</b>
            <button type="button" class="share-ib" data-dlg="close" aria-label="${esc(t("common.cancel"))}">${ic("x")}</button></div>
          <label class="share-fld"><span>${esc(t("share.f_name"))}</span>
            <input type="text" data-dlg-name="1" maxlength="120" value="${esc(m.ten||"")}" placeholder="${esc(t("share.f_name_ph"))}"></label>
          <label class="share-fld"><span>${esc(t("share.f_slug"))}</span>
            <span class="share-slug"><span class="share-slug-pre">/s/</span>
            <input type="text" data-dlg-slug="1" maxlength="64" spellcheck="false" autocapitalize="off" autocomplete="off" value="${esc(m.slug||"")}" placeholder="${esc(t("share.f_slug_ph"))}"></span></label>
          <div class="share-dlg-note">${esc(t("share.slug_note"))}</div>
          <div class="share-dlg-note">${esc(t("share.token_url"))}: <span class="share-tok">${esc(location.origin +(m.token_url||"/s/" + m.token))}</span></div>
          <div class="share-dlg-err" data-dlg-err="1" role="alert"></div>
          <div class="share-dlg-acts">
            <button type="button" class="gcard-btn ghost" data-dlg="close">${esc(t("common.cancel"))}</button>
            <button type="button" class="gcard-btn" data-dlg="save">${esc(t("common.save"))}</button>
          </div>
        </div>`;
document.body.appendChild(dlg);
const nameIn=dlg.querySelector("[data-dlg-name]");
const slugIn=dlg.querySelector("[data-dlg-slug]");
const err=dlg.querySelector("[data-dlg-err]");
const close=()=>{document.removeEventListener("keydown",onKey);dlg.remove();};
const onKey=(e)=>{
if(e.key==="Escape")close();
else if(e.key==="Enter"&&e.target&&e.target.tagName==="INPUT")save();
};
document.addEventListener("keydown",onKey);
dlg.querySelectorAll('[data-dlg="close"]').forEach((x)=>{x.onclick=close;});
const saveBtn=dlg.querySelector('[data-dlg="save"]');
if(saveBtn)saveBtn.onclick=()=> save();
if(nameIn&&nameIn.focus)nameIn.focus();
async function save(){
if(saveBtn)saveBtn.disabled=true;
try{
const r=await(await fetch("/share/rename",{
method:"POST",headers:{"Content-Type":"application/json"},
body:JSON.stringify({token,nhan:nameIn?nameIn.value:m.ten,slug:slugIn?slugIn.value:m.slug}),
})).json();
if(r&&r.ok){
m.ten=r.ten;m.slug=r.slug||"";if(r.url)m.url=r.url;
close();
drawList();
return;
}
if(err)err.textContent=(r&&r.error)||t("share.rename_fail");
}catch(e){
if(err)err.textContent=t("share.rename_fail");
}
if(saveBtn)saveBtn.disabled=false;
}
}

async function revoke(b){
const token=b.dataset.shareRevoke;
const m=links.find((x)=> x.token===token);
if(!window.confirm(t("share.revoke_ask",{ten:(m&&m.ten)||token})))return;
b.disabled=true;
try{
await fetch("/share/revoke",{
method:"POST",headers:{"Content-Type":"application/json"},
body:JSON.stringify({token}),
});
links=links.filter((x)=> x.token !==token);


draw();
}catch(e){b.disabled=false;}
}
}

async function renderPetPage(el){
const gen=_renderGen;
parkQuickSet();
el.innerHTML=`<div class="pg-loading pg-page">${esc(t("common.loading"))}</div>`;
const s=await freshSettings();
if(gen !==_renderGen)return;



el.innerHTML='<div class="settings-page"><div class="settings-group-body pet-page-body" id="petPageBody"></div>' +
'<div class="settings-group-body pet-page-body" id="petMenuBody"></div></div>';
renderPetCard(el.querySelector("#petPageBody"),(s.dashboard||{}).pet);


if(window.JavisPetMenu)window.JavisPetMenu.renderSettings(el.querySelector("#petMenuBody"));
}

function renderPetCard(host,tuMayChu){
if(!host)return;
const P=window.JavisPet;
if(!P){
host.innerHTML=`<div class="settings-card compact"><p>${esc(t("settings.pet_missing"))}</p></div>`;
return;
}
if(tuMayChu)P.hydrate(tuMayChu);







const OPTS_ED={size:true,vanh:true,image:true};
const ve=()=>{
const cur=P.get();




const JI=window.JavisInfo;
const infoBtn=()=>(JI?JI.btn(t("info.more")):"");
const infoBody=(h)=>(JI?JI.body(h):'<div class="info-body">' + h + "</div>");
host.innerHTML=`<div class="settings-card"><div class="pet-editor" data-pet-editor>${P.editorHtml(cur,OPTS_ED)}</div></div>
      <div class="settings-card">
        <div class="settings-card-head"><b>${esc(t(cur.enabled?"settings.pet_state_on":"settings.pet_state_off"))}${infoBtn()}</b></div>
        ${infoBody(esc(t("settings.pet_desc"))+ "<br>" + esc(t("settings.pet_hint")))}
        <div class="js-actions">
          <button class="gcard-btn" id="setPetSave">${SAVE_ICON} ${esc(t("settings.pet_save"))}</button>
          <button class="gcard-btn ${cur.enabled?"ghost":""}" id="setPetToggle">${esc(cur.enabled?t("settings.pet_off"):t("settings.pet_on"))}</button>
          <button class="gcard-btn ghost" id="setPetReset">${esc(t("settings.pet_reset"))}</button>
        </div>
        <div class="gcard-meta" id="setPetStatus"></div>
      </div>`;




const stt=host.querySelector("#setPetStatus");
host.querySelector("#setPetSave").onclick=async(e)=>{
const nut=e.currentTarget;
nut.disabled=true;
stt.textContent=t("settings.pet_saving");
const r=await P.luu();
nut.disabled=false;
if(r.ok){stt.innerHTML=OK_ICON + " " + esc(t("settings.pet_saved"));return;}


stt.innerHTML=Icons.warn(t("settings.pet_save_fail")+(r.lech.length?" (" + r.lech.join(", ")+ ")":""));
};
host.querySelector("#setPetToggle").onclick=()=>{P.setEnabled(!cur.enabled);ve();};
host.querySelector("#setPetReset").onclick=()=>{P.setCfg({shape:"star",palette:"cam",size:72,side:"right",pos:0.62,eye:"den",eyeSize:1,enabled:true,image:"",favicon:true});ve();};
P.editorBind(host.querySelector("[data-pet-editor]"),cur,(patch,tam)=> P.setCfg(patch,tam),OPTS_ED);
};
ve();
}





function themeNowText(T){
const at=T.nextChange();
if(!at)return t("settings.theme.now_flat");
const light=T.isLight();
return t("settings.theme.now_auto",{
cur:t(light?"settings.theme.cur_light":"settings.theme.cur_dark"),
next:t(light?"settings.theme.cur_dark":"settings.theme.cur_light"),
at,
});
}
function renderThemeBox(box){
const T=window.javisTheme;
if(!box||!T||!T.mode)return;
const mode=T.mode();
const sch=T.schedule();

const segBtn=(v,lb,d)=> `<button type="button" class="seg-btn ${mode===v?"sel":""}" data-theme-mode="${v}"
      aria-pressed="${mode===v}"><span class="seg-lb">${esc(lb)}</span>
      <span class="seg-d">${esc(d)}</span></button>`;
const now=mode==="auto"?themeNowText(T):"";

const JI=window.JavisInfo;
const infoBtn=()=>(JI?JI.btn(t("info.more")):"");
const infoBody=(h)=>(JI?JI.body(h):'<div class="info-body">' + h + "</div>");


box.innerHTML=`
      <div class="popover-label">${esc(t("settings.theme.title"))}${infoBtn()}</div>
      ${infoBody(esc(t("settings.theme.hint")))}
      <div class="seg" role="group" aria-label="${esc(t("settings.theme.title"))}">
        ${segBtn("dark",t("settings.theme.dark"),t("settings.theme.dark_d"))}
        ${segBtn("light",t("settings.theme.light"),t("settings.theme.light_d"))}
        ${segBtn("auto",t("settings.theme.auto"),t("settings.theme.auto_d"))}
      </div>
      ${mode==="auto"?`
      <div class="qs-field">
        <label class="qs-lbl" for="vpThemeLight">${esc(t("settings.theme.light_from"))}</label>
        <input type="time" class="js-input" id="vpThemeLight" value="${esc(sch.light)}">
      </div>
      <div class="qs-field">
        <label class="qs-lbl" for="vpThemeDark">${esc(t("settings.theme.dark_from"))}</label>
        <input type="time" class="js-input" id="vpThemeDark" value="${esc(sch.dark)}">
      </div>
      <div class="qs-hint" role="status">${esc(now)}</div>`:""}`;
box.querySelectorAll("[data-theme-mode]").forEach(b=>{
b.onclick=()=> T.setMode(b.dataset.themeMode);
});
const inL=box.querySelector("#vpThemeLight");
const inD=box.querySelector("#vpThemeDark");
const saveSch=()=>{
if(!T.setSchedule(inL.value,inD.value)){toast(t("settings.theme.bad_time"),true);return;}

const st=box.querySelector("[role=status]");
if(st)st.textContent=themeNowText(T);
};
if(inL)inL.onchange=saveSch;
if(inD)inD.onchange=saveSch;
}


window.addEventListener("javis-theme-change",()=>{
const box=document.getElementById("vpThemeBox");
if(!box||box.contains(document.activeElement)&&document.activeElement.type==="time")return;
renderThemeBox(box);
});

async function renderSettingsPage(el){
const tabs=["general","voice","pet","usage","updates"];
const tab=Alpine.store("nav").settingsTab||"general";
el.innerHTML=`<div class="settings-tabs-page">
      <div class="settings-tabs" role="tablist" aria-label="${esc(t("page.settings.label"))}">
        ${tabs.map(id=> `<button type="button" role="tab" id="settings-tab-${id}"
          data-settings-tab="${id}" aria-controls="settings-panel" aria-selected="${id===tab}"
          tabindex="${id===tab?0:-1}">${esc(t(`settings.tab.${id}`))}</button>`).join("")}
      </div>
      <section id="settings-panel" class="settings-tab-content" role="tabpanel"
        aria-labelledby="settings-tab-${tab}" tabindex="0" data-settings-tab="${tab}"></section>
    </div>`;
const select=(id)=>{
navigateTo("settings",true,id);
const btn=document.getElementById("settings-tab-" + id);
if(btn){btn.focus({preventScroll:true});btn.scrollIntoView({block:"nearest",inline:"nearest"});}
};
el.querySelectorAll("[role=tab]").forEach(btn=>{
btn.onclick=()=> select(btn.dataset.settingsTab);
btn.onkeydown=e=>{
const i=tabs.indexOf(btn.dataset.settingsTab);
const next=e.key==="ArrowRight"?(i + 1)%tabs.length
:e.key==="ArrowLeft"?(i + tabs.length - 1)%tabs.length
:e.key==="Home"?0:e.key==="End"?tabs.length - 1:-1;
if(next >=0){e.preventDefault();select(tabs[next]);}
};
});
const panel=el.querySelector("#settings-panel");
try{
if(tab==="pet")await renderPetPage(panel);
else if(tab==="usage")await renderUsage(panel);
else if(tab==="updates")await renderLogs(panel);
else await renderSettings(panel,tab);
}catch(e){
if(panel.isConnected)panel.innerHTML=`<div class="cview-placeholder">${esc(t("app.err_net"))}</div>`;
}
}



function uiLangChoices(s){
return(s&&(s.ui_lang_list||s.lang_list))||[];
}




function uiLangForServer(ma,s){
const full=(s&&s.lang_list)||[];
if(full.some(l=> l.ma===ma))return ma;
return full.some(l=> l.ma==="en")?"en":ma;
}

async function renderSettings(el,tab="general"){
const gen=_renderGen;
parkQuickSet();
el.innerHTML=`<div class="pg-loading pg-page">${esc(t("common.loading"))}</div>`;
const s=await freshSettings();
if(gen !==_renderGen)return;
const model=s.model||{};
const telegram=s.telegram||{};
const dashboard=s.dashboard||{};
const graphOn=dashboard.graph_enabled !==false;
const stripC2pa=!!((s.image||{}).strip_c2pa);
const mainProviderId=model.main?.provider||(model.engine==="openrouter"?"openrouter":"anthropic-cli");
const mainProvider=(model.providers||[]).find(p=> p.id===mainProviderId);
const engine=mainProvider?.label||({"openrouter":"OpenRouter","openai":"OpenAI API","openai-oauth":"ChatGPT OAuth","anthropic-cli":"Claude CLI"}[mainProviderId]||mainProviderId);
const currentModel=model.main?.model||(mainProviderId==="openrouter"?model.openrouter_model:model.claude_model)||t("common.default");
const opt=(val,label,cur)=> `<option value="${esc(val)}"${val===cur?" selected":""}>${esc(label)}</option>`;



const lc=s.locale||{};
const langs=(s.lang_list||[]);
const replyLang=lc.reply_lang||"auto";
const uiLang=(window.JavisI18n&&JavisI18n.lang())||"vi";


const tzName=lc.tz||(s.locale_fmt&&s.locale_fmt.tz)||"Asia/Ho_Chi_Minh";


const langHtml=`
      <div class="qs-block">
        <div class="popover-label">${esc(t("settings.grp_lang"))}</div>
        <div class="qs-field">
          <label class="qs-lbl" for="vpUiLang">${esc(t("settings.ui_lang.title"))}${infoBtn()}</label>
          <select class="js-input" id="vpUiLang">
            ${uiLangChoices(s).map(l=> opt(l.ma,l.ten,uiLang)).join("")}
          </select>
        </div>
        ${infoBody(`${esc(t("settings.ui_lang.hint"))}
          <b>${esc(t("settings.ui_lang.beta"))}</b>`)}
        <div class="qs-field">
          <label class="qs-lbl" for="vpReplyLang">${esc(t("settings.lang.title"))}${infoBtn()}</label>
          <select class="js-input" id="vpReplyLang">
            ${opt("auto",t("settings.lang.auto"),replyLang)}
            ${langs.map(l=> opt(l.ma,l.ten,replyLang)).join("")}
          </select>
        </div>
        ${infoBody(esc(t("settings.lang.hint")))}
        <div class="qs-field">
          <label class="qs-lbl" for="vpTz">${esc(t("settings.tz.title"))}${infoBtn()}</label>
          <select class="js-input" id="vpTz">
            ${window.JavisTz?JavisTz.options(tzName):opt(tzName,tzName,tzName)}
          </select>
        </div>
        ${infoBody(esc(t("settings.tz.hint")))}
        <div class="gcard-meta" id="vpTzNow"></div>
      </div>`;

el.innerHTML=`<div class="settings-page">
      <details class="settings-group" data-settings-section="general" open>
        <summary><span><b>${esc(t("settings.grp_system"))}</b><small>${esc(t("settings.grp_system_sub"))}</small></span><span class="settings-caret">${ic("chevron-down")}</span></summary>
        <div class="settings-group-body">
          <div class="settings-status-grid">
            <div><span>Engine</span><b>${esc(engine)}</b></div>
            <div><span>Model</span><b>${esc(currentModel)}</b></div>
            <div><span>Workspace</span><b>${esc(s.workspace_name||"Javis OS")}</b></div>
            <div><span>Telegram</span><b>${esc(telegram.enabled?t("settings.on"):t("settings.off"))}</b></div>
          </div>
          <div class="settings-links">
            <button data-settings-go="models"><span>◈</span><b>${esc(t("page.models.label"))}</b><small>${esc(t("settings.link_models_sub"))}</small></button>
            <button data-settings-go="channels"><span>${ic("send")}</span><b>${esc(t("page.channels.label"))}</b><small>${esc(t("settings.link_channels_sub"))}</small></button>
          </div>
        </div>
      </details>

      <details class="settings-group" data-settings-section="general" open>
        <summary><span><b>${esc(t("settings.grp_ui"))}</b><small>${esc(t("settings.grp_ui_sub"))}</small></span><span class="settings-caret">${ic("chevron-down")}</span></summary>
        <div class="settings-group-body settings-two-col">
          <div class="settings-card">
            <div class="settings-card-head"><b>${esc(t("settings.graph"))}</b><span class="gcard-tag">${esc(graphOn?t("settings.tag_on"):t("settings.tag_off"))}</span></div>
            <p>${esc(t("settings.graph_desc"))}</p>
            <div class="js-actions">
              <button class="gcard-btn ${graphOn?"ghost":""}" id="setGraphToggle">${esc(graphOn?t("settings.graph_off"):t("settings.graph_on"))}</button>
            </div>
          </div>
          <div class="settings-card">
            <div class="settings-card-head"><b>${esc(t("settings.migrate"))}${infoBtn()}</b></div>
            ${infoBody(esc(t("settings.migrate_desc")))}
            <button class="gcard-btn ghost" id="setBrainMigrate">${esc(t("settings.migrate_btn"))}</button>
            <div class="gcard-meta" id="setBrainMigrateResult"></div>
          </div>
          <div class="settings-card">
            <div class="settings-card-head"><b>${esc(t("settings.c2pa"))}${infoBtn()}</b><span class="gcard-tag">${esc(stripC2pa?t("settings.c2pa_stripping"):t("settings.c2pa_keeping"))}</span></div>
            ${infoBody(esc(t("settings.c2pa_desc")))}
            <div class="js-actions">
              <button class="gcard-btn ${stripC2pa?"ghost":""}" id="setC2paKeep">${esc(t("settings.c2pa_keep"))}</button>
              <button class="gcard-btn ${stripC2pa?"":"ghost"}" id="setC2paStrip">${esc(t("settings.c2pa_strip"))}</button>
            </div>
            <div class="gcard-meta" id="setC2paMeta">${esc(stripC2pa
?t("settings.c2pa_meta_strip")
:t("settings.c2pa_meta_keep"))}</div>
          </div>
        </div>
      </details>

      <div class="cs-host"></div>

      <details class="settings-group" data-settings-section="general" id="setAutostartSec" style="display:none">
        <summary><span><b>${esc(t("settings.grp_autostart"))}</b><small>${esc(t("settings.grp_autostart_sub"))}</small></span><span class="settings-caret">${ic("chevron-down")}</span></summary>
        <div class="settings-group-body">
          <div class="settings-card compact">
            <div class="settings-card-head"><b>${esc(t("settings.autostart"))}</b><span class="gcard-tag" id="setAutoTag">…</span></div>
            <p id="setAutoMeta">${esc(t("settings.checking"))}</p>
            <button class="gcard-btn ghost" id="setAutoToggle" style="display:none"></button>
            <div class="gcard-meta" id="setAutoStatus"></div>
          </div>
        </div>
      </details>
    </div>`;
const host=el.querySelector(".cs-host");
const qs=document.getElementById("quickSet");
if(qs&&host)host.appendChild(qs);


await renderTfaRow();
if(gen !==_renderGen)return;



if(window.__javisRefreshAuthRow){try{await window.__javisRefreshAuthRow();}catch(e){}}
if(gen !==_renderGen)return;
if(tab==="general"&&qs&&!qs.dataset.generalReady&&window.__javisRefreshExtras){
try{window.__javisRefreshExtras();qs.dataset.generalReady="true";}catch(e){}
}
const langHost=document.getElementById("replyLangHost");
if(langHost){
langHost.innerHTML=`<div class="qs-block" id="vpThemeBox"></div>` + langHtml;
renderThemeBox(document.getElementById("vpThemeBox"));
const sel=document.getElementById("vpReplyLang");
if(sel)sel.onchange=async()=>{
const r=await saveSetting("locale",{reply_lang:sel.value});
toast(r&&r.ok?t("settings.lang.saved"):t("settings.save_failed"),!(r&&r.ok));
};
const selTz=document.getElementById("vpTz");
const tzNow=document.getElementById("vpTzNow");
const showTzNow=()=>{
if(tzNow&&selTz&&window.JavisTz)tzNow.textContent=t("tz.now_there").replace("{time}",JavisTz.nowIn(selTz.value));
};
showTzNow();
if(selTz)selTz.onchange=async()=>{
const r=await saveSetting("locale",{tz:selTz.value});
if(r&&r.ok){showTzNow();toast(t("settings.tz.saved"));}
else{selTz.value=tzName;showTzNow();toast((r&&r.error)||t("settings.save_failed"),true);}
};
const selUi=document.getElementById("vpUiLang");
if(selUi)selUi.onchange=async()=>{



try{await JavisI18n.setLang(selUi.value);}catch(e){}
await saveSetting("locale",{ui_lang:uiLangForServer(selUi.value,s)});


refreshSettings();
};
}


if(tab==="voice")renderVoiceCard();

el.querySelectorAll("[data-settings-go]").forEach(btn=>{
btn.onclick=()=>{

if(btn.dataset.acOpen){try{localStorage.setItem(AC_TAB_KEY,btn.dataset.acOpen);}catch(e){}}
navigateTo(btn.dataset.settingsGo);
};
});
const refreshSettings=()=>{if(gen !==_renderGen)return;_settings=null;renderPage("settings");};
const graphToggle=document.getElementById("setGraphToggle");
if(graphToggle)graphToggle.onclick=async()=>{
graphToggle.disabled=true;
const next=!graphOn;
await saveSetting("dashboard",{graph_enabled:next});
graphEnabled=next;recomputeGraph();refreshSettings();
};


const setC2pa=async(strip)=>{
if(strip&&!confirm(window.t("cs.c2pa_confirm")))return;
await saveSetting("image",{strip_c2pa:!!strip});
refreshSettings();
};
const c2paKeep=document.getElementById("setC2paKeep");
const c2paStrip=document.getElementById("setC2paStrip");
if(c2paKeep)c2paKeep.onclick=()=> setC2pa(false);
if(c2paStrip)c2paStrip.onclick=()=> setC2pa(true);

const migrate=document.getElementById("setBrainMigrate");
if(migrate)migrate.onclick=async()=>{
if(!confirm(window.t("cs.st_mig_confirm")))return;
migrate.disabled=true;migrate.textContent=window.t("cs.ov_mig_running");
const fd=new FormData();fd.append("brain",fbrain());
let r={};try{r=await(await fetch("/brain/migrate",{method:"POST",body:fd})).json();}
catch(e){r={ok:false,error:e.message};}
const result=document.getElementById("setBrainMigrateResult");
if(result)result.innerHTML=r.ok
?`${OK_ICON} ${(r.moved||[]).length?esc(window.t("cs.ov_mig_moved"))+ " " +(r.moved||[]).map(esc).join(", "):esc(window.t("cs.st_mig_ok"))}${(r.skipped||[]).length?`<br><span class="dim">${esc(window.t("cs.ov_mig_skipped"))} ${(r.skipped||[]).map(esc).join("; ")}</span>`:""}`
:WARN_ICON + " " + esc(r.error||window.t("cs.st_mig_err"));
migrate.disabled=false;migrate.textContent=window.t("cs.ov_migrate_btn");
};

const loadAutostart=async()=>{
const section=document.getElementById("setAutostartSec");if(!section)return;
let j={};try{j=await(await fetch("/autostart",{cache:"no-store"})).json();}catch(e){return;}
if(gen !==_renderGen||!j.supported)return;
section.style.display="";section.open=true;
const on=!!j.enabled;
document.getElementById("setAutoTag").textContent=
on?(j.ly_do?window.t("cs.st_auto_broken"):window.t("cs.st_auto_on")):window.t("cs.st_auto_off");



document.getElementById("setAutoMeta").innerHTML=(on
?esc(window.t("cs.st_auto_meta_on_a"))+ " <code>localhost:7777</code> " + esc(window.t("cs.st_auto_meta_on_b"))
:esc(window.t("cs.st_auto_meta_off")))
+(j.ly_do?'<br><span class="dim">' + WARN_ICON + " " + esc(j.ly_do)+ "</span>":"");
const button=document.getElementById("setAutoToggle");

const hong=on&&!!j.ly_do;
button.style.display="";button.disabled=false;
button.textContent=window.t(hong?"cs.ov_auto_btn_fix":on?"cs.ov_auto_btn_off":"cs.ov_auto_btn_on");
button.onclick=async()=>{
button.disabled=true;document.getElementById("setAutoStatus").textContent=window.t("settings.saving");
const fd=new FormData();fd.append("enabled",(on&&!hong)?"0":"1");
let r={};try{r=await(await fetch("/autostart",{method:"POST",body:fd})).json();}catch(e){r={ok:false,error:e.message};}
if(gen !==_renderGen)return;
if(r.ok){document.getElementById("setAutoStatus").textContent="";loadAutostart();}
else{document.getElementById("setAutoStatus").innerHTML=WARN_ICON + " " + esc(r.error||window.t("app.err_cap"));button.disabled=false;}
};
};
if(tab==="general")loadAutostart();
}








const CHAT_NODE_IDS=["callBar","chatArea","bgStrip","goalBar","modelBar","hudVoice"];
let _chatSlots=[];

function _injectChatCss(){
if(document.getElementById("cp-css"))return;
const css=`
    body.on-chat .cview-head{ display:none; }
    body.on-chat .cview-body{ padding:0; overflow:hidden; }
    /* Ẩn hẳn THÂN HUD (metrics/graph/panels) khi ở tab chat. cview fade-in 200ms của Alpine
       + canvas WebGL bị đẩy lớp compositing có thể để lộ HUD phía sau (loé orb) lúc mở tab. Giữ
       .hud-top (thanh trên toàn cục) hiển thị. Rời tab (bỏ .on-chat) HUD tự hiện lại + graph thức. */
    body.on-chat .hud-body{ visibility:hidden; }
    .chatpage{ display:flex; height:100%; min-height:0; position:relative; }
    .chatpage-side{ width:var(--cp-side-w, 280px); flex:none; display:flex; flex-direction:column; gap:10px;
      min-height:0; padding:14px 12px; border-right:1px solid var(--glass-brd); background:var(--surface-1); }
    .chatpage-main{ flex:1 1 auto; min-width:0; display:flex; flex-direction:column; min-height:0; padding:14px 20px 16px; }
    .chatpage-bar{ display:flex; align-items:center; gap:10px; padding:0 4px 10px; flex:none; }
    /* Chip project lùi hẳn về mép phải: thanh này giờ chỉ còn hai nút bên trái, để chip
       dính ngay sau chúng thì nó trông như nút thứ ba chứ không phải nhãn của cuộc chat. */
    .chatpage-bar .proj-chip-host{ margin-left:auto; }
    .cp-ico-btn{ background:none; border:1px solid var(--border); color:var(--text2); border-radius:8px;
      padding:4px 10px; cursor:pointer; font-size:14px; line-height:1; }
    .cp-ico-btn:hover{ color:var(--accent); border-color:var(--accent); }
    .cp-ico-btn .ic{ vertical-align:-2px; }
    /* Thu gọn cột Hội thoại/Thư mục như sidebar (chủ yêu cầu 27/08): desktop thu về dải
       hẹp chỉ còn nút mở lại (.side-thu, có nhớ), màn hẹp giữ drawer như cũ. Nút thu nằm
       ngay góc panel (cùng icon panel-left với nút thu rail).
       0.243.0: the clock button on the title bar duplicated that corner button, so on a
       computer it is gone; on a phone the title bar keeps a panel-left button that opens the
       drawer, and the same corner button closes it. */
    .cp-side-toggle{ display:none; }
    .cside-thu-btn, .cside-expand{ display:none; }
    .chatpage-side .cside-tabs{ padding-right:34px; }
    .cside-thu-btn{ display:flex; align-items:center; justify-content:center;
      position:absolute; top:16px; right:10px; width:27px; height:27px; border-radius:7px;
      border:1px solid var(--border); background:none; color:var(--text3); cursor:pointer; }
    .cside-thu-btn:hover{ color:var(--accent); border-color:var(--accent); }
    @media (min-width:861px){
      .chatpage-side{ position:relative; }
      .chatpage.side-thu .chatpage-side{ width:46px; padding:14px 8px; align-items:center; overflow:hidden; }
      .chatpage.side-thu .chatpage-side > :not(.cside-expand){ display:none; }
      .chatpage.side-thu .chatpage-side > .cside-expand{ display:flex; align-items:center;
        justify-content:center; width:30px; height:30px; flex:none; border-radius:8px;
        border:1px solid var(--border); background:none; color:var(--text2); cursor:pointer; }
      .chatpage.side-thu .chatpage-side > .cside-expand:hover{ color:var(--accent); border-color:var(--accent); }
    }
    .cp-min{ display:inline-flex; align-items:center; gap:5px; font-family:var(--font); }
    /* 0.251.0: conversation name beside the collapse button. Quiet by default (no border, a hairline
       divider in front) so it reads as the page's heading rather than a third button. It shrinks
       before the chips on the right do. Hover shows a soft background and the pencil that says a
       click renames it. Long names end in an ellipsis. */
    .cp-conv-host{ flex:0 100 auto; min-width:0; display:flex; align-items:center; gap:8px; }
    .cp-conv-host:empty{ display:none; }
    .cp-conv-host::before{ content:""; flex:none; width:1px; height:18px; background:var(--border); }
    .cp-conv{ display:inline-flex; align-items:center; gap:6px; min-width:0; max-width:100%;
      background:none; border:0; border-radius:8px; padding:4px 8px; margin-left:-4px; cursor:pointer;
      color:var(--text); font:500 16px/1.3 var(--font); transition:background .15s ease;
      animation:cpConvIn .22s ease; }
    .cp-conv-t{ overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .cp-conv .ic{ flex:none; color:var(--text3); opacity:0; transition:opacity .15s ease; }
    .cp-conv:hover{ background:var(--surface-1); }
    .cp-conv:hover .ic, .cp-conv:focus-visible .ic{ opacity:1; }
    .cp-conv.is-new{ color:var(--text3); font-weight:400; cursor:default; }
    .cp-conv.is-new:hover{ background:none; }
    @keyframes cpConvIn{ from{ opacity:0; transform:translateY(2px); } to{ opacity:1; transform:none; } }
    @media (prefers-reduced-motion:reduce){ .cp-conv{ animation:none; } }
    .chatpage-slot{ flex:1 1 auto; min-height:0; display:flex; flex-direction:column; gap:10px; }
    /* Mở file từ tab Thư mục (desktop): trình sửa bên TRÁI, khung chat co thành CỘT PHẢI
       y như màn Javis - hội thoại ở trên, ô nhập dưới đáy cột (chủ chỉnh 27/08: bản xếp
       chồng dọc trước đó để chat nằm TRÊN trình sửa theo thứ tự DOM, nhìn ngược). Grid
       đặt chỗ theo ô nên thứ tự DOM không còn quyết định vị trí. Màn hẹp giữ lối cũ:
       trình sửa chiếm chỗ (luật display:none nằm trong khối @media 860px bên dưới),
       node chat còn nguyên nên đóng trình sửa là chat về đủ. */
    /* flex-direction COLUMN chứ không để mặc định row: trình sửa là MỘT khối xếp dọc trong
       khung này. Để row thì nó thành item của một hàng ngang, và item hàng ngang có
       min-width:auto = min-content -> nó TỪ CHỐI co lại, tràn sang phải đè lên cột hội thoại
       (lỗi chủ repo báo 27/08: chữ bên phải bị cắt mất mép trái). min-width:0 ở cả hai tầng
       là chốt thật của chuyện đó. */
    .chatpage-edit{ display:none; position:relative; flex:1 1 auto; min-height:0;
      flex-direction:column; min-width:0; }
    .chatpage-main.edit-on > .chatpage-edit{ display:flex; }
    .cedit-thu-btn, .cedit-expand{ display:none; }
    /* Icon panel-left lật gương = panel-right: bộ icon chưa đóng gói panel-right, và thêm
       icon mới cần chạy gen_icons (tải mạng) - lật CSS rẻ hơn mà cùng nghĩa. */
    .cedit-thu-btn svg, .cedit-expand svg{ transform:scaleX(-1); }
    @media (min-width:861px){
      /* Bản 0.47.5 nhét CẢ cụm nhập (file chip + thanh model + ô nhập) vào cột phải 340px
         nên chật cứng - chủ chỉnh lại: y như màn Javis, các thanh đó phải TRẢI DÀI TOÀN BỀ
         RỘNG dưới cùng (ở màn Javis chúng nằm NGOÀI .hud-body, vắt ngang đáy), chỉ có
         HỘI THOẠI đứng cột phải. Slot tan vào lưới bằng display:contents để từng con của
         nó tự nhận ô grid riêng. */
      .chatpage-main.edit-on{ display:grid; column-gap:14px;
        grid-template-columns:minmax(0,1fr) 340px;
        grid-template-rows:auto minmax(0,1fr) auto auto auto auto; }
      .chatpage-main.edit-on > .chatpage-bar{ grid-row:1; grid-column:1 / -1; }
      .chatpage-main.edit-on > .chatpage-edit{ grid-row:2; grid-column:1; min-width:0; }
      .chatpage-main.edit-on > .chatpage-slot{ display:contents; }
      .chatpage-main.edit-on > .chatpage-slot > *{ max-width:none; }
      .chatpage-main.edit-on > .chatpage-slot > .transcript{ grid-row:2; grid-column:2;
        min-height:0; overflow-y:auto; border-left:1px solid var(--border); padding-left:12px; }
      .chatpage-main.edit-on > .chatpage-slot > .bg-strip{ grid-row:3; grid-column:1 / -1; }
      .chatpage-main.edit-on > .chatpage-slot > .attach-bar{ grid-row:4; grid-column:1 / -1; }
      .chatpage-main.edit-on > .chatpage-slot > .model-bar{ grid-row:5; grid-column:1 / -1; }
      .chatpage-main.edit-on > .chatpage-slot > .hud-voice{ grid-row:6; grid-column:1 / -1; }
      /* Nút thu khung hội thoại phải - đè lên góc trên-phải cột hội thoại (grid cho phép
         hai item cùng ô; slot display:contents nên không dùng position:absolute được). */
      .chatpage-main.edit-on > .chatpage-slot > .cedit-thu-btn{ display:flex; grid-row:2;
        grid-column:2; justify-self:end; align-self:start; z-index:3; margin:2px 2px 0 0;
        align-items:center; justify-content:center; width:26px; height:26px; border-radius:7px;
        border:1px solid var(--border); background:var(--bg2); color:var(--text3); cursor:pointer; }
      .chatpage-main.edit-on > .chatpage-slot > .cedit-thu-btn:hover{ color:var(--accent); border-color:var(--accent); }
      /* Thu: chỉ CỘT HỘI THOẠI co vào phải - ô nhập vẫn trải dài dưới cùng. */
      .chatpage-main.edit-on.echat-thu{ grid-template-columns:minmax(0,1fr) 44px; }
      .chatpage-main.edit-on.echat-thu > .chatpage-slot > .transcript,
      .chatpage-main.edit-on.echat-thu > .chatpage-slot > .cedit-thu-btn{ display:none; }
      .chatpage-main.edit-on.echat-thu > .chatpage-slot > .cedit-expand{ display:flex; grid-row:2;
        grid-column:2; justify-self:center; align-self:start; align-items:center;
        justify-content:center; width:30px; height:30px; border-radius:8px;
        border:1px solid var(--border); background:none; color:var(--text2); cursor:pointer; }
      .chatpage-main.edit-on.echat-thu > .chatpage-slot > .cedit-expand:hover{ color:var(--accent); border-color:var(--accent); }
    }
    /* Trình sửa vốn là lớp nổi neo trong .hud-center; ở đây nó là một khối bình thường của
       cột chat, nên gỡ inset/z-index đi kẻo nó bung ra ngoài khung. TRỪ khi đang phóng to
       (.ne-full) - lúc đó nó cố ý phủ kín màn hình, và :not() giữ cho khối CSS này không
       vô hiệu hoá nút phóng to (hai selector cùng độ ưu tiên, khối này nạp sau nên thắng). */
    .chatpage-edit > .note-editor:not(.ne-full){ position:static; inset:auto; z-index:auto;
      flex:1 1 auto; min-height:0; min-width:0; border-radius:12px; }
    .chatpage-slot > *{ width:100%; max-width:900px; margin-left:auto; margin-right:auto; }
    .chatpage-slot .transcript{ flex:1 1 auto; min-height:0; max-height:none; background:transparent; }
    /* Khung nhập giữ NGUYÊN bộ mặt của thanh nhập ở màn Javis (--bg2 + bo 18px). Trước đây
       gõ cứng rgba(24,24,34,.6) nên tông sáng lòi ra một dải xám đen giữa nền giấy. */
    .chatpage-slot .hud-voice{ background:var(--bg2); border:1px solid var(--border); border-radius:24px; }
    .chatpage-slot .attach-bar{ flex:none; }
    /* Màn hẹp: cả hàng tiêu đề phải nằm gọn MỘT dòng. Trước đây tiêu đề "Trò chuyện với Javis"
       xuống bốn dòng và chữ "Thu nhỏ" xuống hai dòng, đẩy khung chat tụt hẳn xuống - chủ repo
       chụp lại đúng cảnh đó. Nay hàng này nhẹ hẳn: tiêu đề tĩnh và nhãn engine đều đã bỏ, chỉ
       còn hai nút (rút về icon) và chip project ở mép phải (tự cắt, xem style.css). */
    @media (max-width:860px){
      /* Màn hẹp không đủ chỗ xếp chồng trình sửa + chat → trình sửa chiếm chỗ như cũ. */
      .chatpage-main.edit-on > .chatpage-slot{ display:none; }
      .chatpage-bar{ gap:6px; min-width:0; }
      .cp-min span{ display:none; }
      .cp-min{ padding:4px 8px; }
      .cp-side-toggle{ display:inline-flex; align-items:center; padding:4px 8px; }
      .cside-thu-btn{ width:34px; height:34px; top:12px; }
      .chatpage-side .cside-tabs{ padding-right:42px; }
      .chatpage-side{ position:absolute; left:0; top:0; bottom:0; z-index:6; width:min(84vw,300px);
        transform:translateX(-105%); transition:transform .2s ease; box-shadow:10px 0 40px var(--shadow-veil); background:var(--bg); }
      .chatpage.side-open .chatpage-side{ transform:none; }
      /* NỀN MỜ. Ngăn kéo này trước đây mở ra mà không có nền, và đóng lại được đúng ba đường -
         cả ba đều TẮT khi mở một file để sửa: nút bật/tắt nằm trên thanh tiêu đề thì bị chính
         ngăn kéo (84vw) che, chạm vào khung chat thì khung chat đang bị ẩn nhường chỗ cho
         trình sửa, còn chạm một dòng hội thoại thì đang ở tab Thư mục làm gì có dòng nào.
         Kết quả: ngăn kéo dính cứng giữa màn hình, không cách nào đóng (chủ repo báo 01/09).
         Nền mờ vừa nói cho mắt biết "chạm ra ngoài là đóng", vừa là chỗ hứng cú chạm đó.
         z-index 5: trên nội dung, dưới chính ngăn kéo (6). */
      .chatpage.side-open::before{ content:""; position:absolute; inset:0; z-index:5;
        background:var(--scrim); }
      .chatpage-main{ padding:10px 12px 12px; }
    }`;
const st=document.createElement("style");st.id="cp-css";st.textContent=css;document.head.appendChild(st);
}










function _neoCuon(){
const ca=document.getElementById("chatArea");
if(!ca)return null;


if(ca.scrollHeight - ca.scrollTop - ca.clientHeight < 90)return{day:true};
const tren=ca.getBoundingClientRect().top;
for(let i=0;i < ca.children.length;i++){
const n=ca.children[i],r=n.getBoundingClientRect();
if(r.bottom > tren)return{day:false,node:n,lech:r.top - tren};
}
return{day:true};
}
function _thaCuon(neo){
if(!neo)return;
const dat=()=>{
const ca=document.getElementById("chatArea");
if(!ca)return;
if(neo.day||!neo.node||!neo.node.isConnected){ca.scrollTop=ca.scrollHeight;return;}
ca.scrollTop +=neo.node.getBoundingClientRect().top - ca.getBoundingClientRect().top - neo.lech;
};
dat();


try{requestAnimationFrame(dat);}catch(e){}
}

function _borrowChatNodes(into){
const neo=_neoCuon();
_chatSlots=[];
CHAT_NODE_IDS.forEach(id=>{
const n=document.getElementById(id);
if(!n)return;
_chatSlots.push({node:n,parent:n.parentNode,next:n.nextSibling});
into.appendChild(n);
});
_thaCuon(neo);
}















let _neSlot=null;

























let _narrowWatchOn=false;
function _watchNarrowOnce(){
if(_narrowWatchOn)return;
_narrowWatchOn=true;
try{
window.matchMedia("(max-width: 860px)").addEventListener("change",(e)=>{
if(e.matches)return;
document.querySelectorAll('[data-cot-trai-da-neo="1"].side-open').forEach((p)=> p.classList.remove("side-open"));
});
}catch(e){}
}
function _neoCotTrai(page,sideEl,slot){
if(!page||page.dataset.cotTraiDaNeo==="1")return function(){};
page.dataset.cotTraiDaNeo="1";
const hep=()=> window.matchMedia("(max-width: 860px)").matches;
const dong=()=>{if(hep())page.classList.remove("side-open");};



if(slot)slot.addEventListener("click",dong);
page.addEventListener("click",(e)=>{if(e.target===page)dong();});
if(sideEl)sideEl.addEventListener("click",(e)=>{if(e.target.closest(".cside-item"))dong();});
_watchNarrowOnce();
return function bat(){
if(hep()){page.classList.toggle("side-open");return;}
const thu=!page.classList.contains("side-thu");
page.classList.toggle("side-thu",thu);
try{localStorage.setItem("javis_chatside_thu",thu?"1":"0");}catch(e){}
};
}
if(typeof window !=="undefined")window.JavisNeoCotTrai=_neoCotTrai;







function _setSideFolded(page,folded){
page.classList.toggle("side-thu",folded);
try{localStorage.setItem("javis_chatside_thu",folded?"1":"0");}catch(e){}
}
function _addSideFoldButtons(page,sideEl){
if(!page||!sideEl)return;
sideEl.querySelectorAll(":scope > .cside-thu-btn, :scope > .cside-expand").forEach((n)=> n.remove());
const narrow=()=> window.matchMedia("(max-width: 860px)").matches;
const foldBtn=document.createElement("button");
foldBtn.className="cside-thu-btn";foldBtn.type="button";
foldBtn.title=window.t("cs.cp_side_collapse");foldBtn.dataset.i18nTitle="cs.cp_side_collapse";
foldBtn.setAttribute("aria-label",foldBtn.title);foldBtn.dataset.i18nAria="cs.cp_side_collapse";
foldBtn.innerHTML=ic("panel-left");
foldBtn.onclick=()=>{
if(narrow())page.classList.remove("side-open");
else _setSideFolded(page,true);
};
const openBtn=document.createElement("button");
openBtn.className="cside-expand";openBtn.type="button";
openBtn.title=window.t("cs.cp_side_expand");openBtn.dataset.i18nTitle="cs.cp_side_expand";
openBtn.setAttribute("aria-label",openBtn.title);openBtn.dataset.i18nAria="cs.cp_side_expand";
openBtn.innerHTML=ic("panel-left");
openBtn.onclick=()=> _setSideFolded(page,false);
sideEl.appendChild(foldBtn);sideEl.appendChild(openBtn);
}
if(typeof window !=="undefined")window.JavisSideFoldButtons=_addSideFoldButtons;

function _borrowNoteEditor(into){
const ed=document.getElementById("noteEditor");









into=into||document.querySelector("[data-ne-host]");
if(!ed||!into)return false;
if(!_neSlot)_neSlot={node:ed,parent:ed.parentNode,next:ed.nextSibling};
into.appendChild(ed);
const main=into.parentNode;
if(main&&main.classList)main.classList.add("edit-on");



try{
const _cp=document.getElementById("chatPage");
if(_cp&&window.matchMedia("(max-width: 860px)").matches)_cp.classList.remove("side-open");
}catch(e){}
return true;
}
function _returnNoteEditor(){
const s=_neSlot;if(!s||!s.parent)return;


const into=s.node.parentNode;
const main=into&&into.parentNode;
if(main&&main.classList)main.classList.remove("edit-on");
if(s.next&&s.next.parentNode===s.parent)s.parent.insertBefore(s.node,s.next);
else s.parent.appendChild(s.node);
_neSlot=null;


_neSyncFull();
}

let _vaultSlot=null;
function _borrowVaultPanel(into){
const n=document.querySelector(".hud-left");
if(!n||!into)return false;
if(_vaultSlot&&_vaultSlot.node===n){into.appendChild(n);return true;}
_vaultSlot={node:n,parent:n.parentNode,next:n.nextSibling};
into.appendChild(n);
try{renderVaultTree();}catch(e){}
return true;
}
function _returnVaultPanel(){
const s=_vaultSlot;if(!s||!s.parent)return;
if(s.next&&s.next.parentNode===s.parent)s.parent.insertBefore(s.node,s.next);
else s.parent.appendChild(s.node);
_vaultSlot=null;
}
if(typeof window !=="undefined"){
window.JavisVaultPanel={borrow:_borrowVaultPanel,giveBack:_returnVaultPanel};






function _navStore(){
try{return window.Alpine&&window.Alpine.store("nav");}catch(e){return null;}
}
window.JavisNav={

iconName(id){return VIEW_ICON[id]||"";},
has(id){return Object.prototype.hasOwnProperty.call(VIEW_META,id);},
go(id){const s=_navStore();if(s&&typeof s.go==="function")s.go(id);else navigateTo(id);},

openGroup(groupId){
const g=RAIL_GROUPS.find(gr=> gr.id===groupId);
const s=_navStore();
if(!g||!s)return false;
s.openGroup=g.label;
if(s.collapsed)s.toggleCollapsed();
return true;
},
setCollapsed(thu){
const s=_navStore();
if(!s)return false;
if(!!s.collapsed !==!!thu)s.toggleCollapsed();
return true;
},
groupIds(){return RAIL_GROUPS.map(g=> g.id).filter(Boolean);},


active(){const s=_navStore();return(s&&s.active)||"home";},



giuKhungChat(){return _chatSlots.length > 0&&TRANG_GIU_CHAT.includes(this.active());},
};
}



const TRANG_GIU_CHAT=["workspace","coding"];

function _returnChatNodes(){



_returnNoteEditor();
_returnVaultPanel();
const neo=_neoCuon();
for(let i=_chatSlots.length - 1;i >=0;i--){
const s=_chatSlots[i];
if(!s.parent)continue;
if(s.next&&s.next.parentNode===s.parent)s.parent.insertBefore(s.node,s.next);
else s.parent.appendChild(s.node);
}
_chatSlots=[];
document.body.classList.remove("on-chat");
_thaCuon(neo);
}

function renderChat(el){
_injectChatCss();


if(_chatSlots.length)_returnChatNodes();
document.body.classList.add("on-chat");
el.innerHTML=
'<div class="chatpage" id="chatPage">' +
'<aside class="chatpage-side" id="chatPageSide"></aside>' +
'<div class="chatpage-main">' +
'<div class="chatpage-bar">' +

'<button class="cp-ico-btn cp-side-toggle" type="button" data-i18n-title="cs.cp_side_open" data-i18n-aria="cs.cp_side_open" ' +
'title="' + esc(window.t("cs.cp_side_open"))+ '" aria-label="' + esc(window.t("cs.cp_side_open"))+ '">' + ic("panel-left")+ '</button>' +


'<button class="cp-ico-btn cp-min" type="button" id="cpMinBtn" data-i18n-title="cs.cp_min_title" data-i18n-aria="cs.cp_min_title" ' +
'title="' + esc(window.t("cs.cp_min_title"))+ '" aria-label="' + esc(window.t("cs.cp_min_title"))+ '">' +
ic("chevron-left")+ '<span data-i18n="cs.cp_min">' + esc(window.t("cs.cp_min"))+ '</span></button>' +

'<span class="cp-conv-host"></span>' +



'<span class="proj-chip-host"></span>' +
'</div>' +
'<div class="chatpage-slot" id="chatPageSlot"></div>' +

'<div class="chatpage-edit" id="chatPageEdit" data-ne-host></div>' +
'</div>' +
'</div>';
const page=el.querySelector("#chatPage");
const slot=el.querySelector("#chatPageSlot");
_borrowChatNodes(slot);


try{if(window.JavisChatSide)window.JavisChatSide.mount(el.querySelector("#chatPageSide"));}catch(e){}

try{if(window.JavisChatSide)window.JavisChatSide.chip();}catch(e){}




const sideEl=el.querySelector("#chatPageSide");
const datSideThu=(thu)=> _setSideFolded(page,thu);
try{if(localStorage.getItem("javis_chatside_thu")==="1")page.classList.add("side-thu");}catch(e){}
_addSideFoldButtons(page,sideEl);

if(sideEl&&window.JavisColResize){

const oSide={host:page,varName:"--cp-side-w",key:"javis_cp_side_w",min:220,max:560,edge:"right",
label:"common.resize_chatside",keep:420,total:()=> page.clientWidth,
collapse:{below:window.JavisColResize.FOLD_AT(220),run:()=> datSideThu(true)}};
window.JavisColResize.apply(oSide);
window.JavisColResize.attach(sideEl,oSide);
}
el.querySelector(".cp-side-toggle").onclick=_neoCotTrai(page,sideEl,slot);


const mainEl=el.querySelector(".chatpage-main");
if(mainEl&&slot){
const datEditThu=(thu)=>{
mainEl.classList.toggle("echat-thu",thu);
try{localStorage.setItem("javis_editchat_thu",thu?"1":"0");}catch(e){}
};
try{if(localStorage.getItem("javis_editchat_thu")==="1")mainEl.classList.add("echat-thu");}catch(e){}
const et=document.createElement("button");
et.className="cedit-thu-btn";et.type="button";
et.title=window.t("cs.cp_chat_collapse");et.dataset.i18nTitle="cs.cp_chat_collapse";et.innerHTML=ic("panel-left");
et.onclick=()=> datEditThu(true);
const em=document.createElement("button");
em.className="cedit-expand";em.type="button";
em.title=window.t("cs.cp_chat_expand");em.dataset.i18nTitle="cs.cp_chat_expand";em.innerHTML=ic("panel-left");
em.onclick=()=> datEditThu(false);
slot.appendChild(et);slot.appendChild(em);
}


el.querySelector("#cpMinBtn").onclick=()=> navigateTo("home");

const ca=document.getElementById("chatArea");if(ca)ca.scrollTop=ca.scrollHeight;
const ci=document.getElementById("chatInput");if(ci){try{ci.focus();}catch(e){}}

_pageLeave=_returnChatNodes;
}




document.addEventListener("alpine:init",()=>{
Alpine.store("nav",{
active:"home",
items:RAIL_ITEMS,
openGroup:groupLabelOf("home"),
collapsed:(()=>{try{return localStorage.getItem("javis_rail_collapsed")==="1";}catch(e){return false;}})(),
collapseIcon:COLLAPSE_ICON,



i18nTick:0,
get groups(){void this.i18nTick;return railGroups();},
get meta(){void this.i18nTick;return VIEW_META[this.active]||VIEW_META.home;},
isOpen(label){return this.openGroup===label;},
toggleGroup(label){this.openGroup=(this.openGroup===label)?null:label;},
toggleCollapsed(){
this.collapsed=!this.collapsed;
try{localStorage.setItem("javis_rail_collapsed",this.collapsed?"1":"0");}catch(e){}
},
go(id){
const item=RAIL_ITEMS.find(i=> i.id===id);
if(item&&item.launch){item.launch();recomputeGraph();return;}
const gl=groupLabelOf(id);if(gl)this.openGroup=gl;
navigateTo(id);
},
});
});






const VT_IMG_EXTS=[".png",".jpg",".jpeg",".gif",".webp",".bmp",".ico"];
const VT_FRAME_EXTS=[".pdf"];
const VT_TEXT_EXTS=[".md",".txt",".json",".yaml",".yml",".csv",".js",".ts",".py",
".html",".css",".toml",".ini",".log",".sh",".bat",".xml",".svg",".env"];
let _vtHome="";
let _vtCache=new Map();
let _vtActivePath=null;
let _vtWired=false;
let _vtIndex=null;
let _neSaveFn=null;
let _nePz=null;
function _neDropPz(){if(_nePz){try{_nePz.destroy();}catch(e){}_nePz=null;}}
let _neOpenRel="";
let _neLayNoiDung=null;
let _neGocText=null;

let _neAuto=null;
let _neMic=null;


function _neDropAssist(discard){
const auto=_neAuto,mic=_neMic;
_neAuto=null;_neMic=null;
if(mic){try{mic.destroy();}catch(e){}}
return auto?auto.close(discard):Promise.resolve(true);
}



let _neLichSu=[];
let _neViTri=-1;
let _neDangDiLichSu=false;
const NE_LICH_SU_MAX=50;
const _vtRaw=(rel,dl)=> `/files/raw?brain=${encodeURIComponent(fbrain())}&path=${encodeURIComponent(rel)}${dl?"&dl=1":""}`;
const _vtNoAccent=(s)=>(s||"").toString().normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[đĐ]/g,"d").toLowerCase();

async function _vtList(path){
const key=(path==null)?"\0home":path;
if(_vtCache.has(key))return _vtCache.get(key);
const qp=(path==null)?"":`&path=${encodeURIComponent(path)}`;
let items=[];
try{
const d=await(await fetch(`/files/list?brain=${encodeURIComponent(fbrain())}${qp}`)).json();
if(d&&!d.error){items=d.items||[];if(path==null&&d.home !=null)_vtHome=d.home;}
}catch(e){}
_vtCache.set(key,items);
return items;
}





async function _vtRebuildReExpand(revealDir,keepCache){
const tree=document.getElementById("vaultTree");if(!tree)return;


const wanted=new Map();
const want=(rel,pin)=>{const key=(pin==null?"":pin?"p:":"t:")+ rel;if(!wanted.has(key))wanted.set(key,{rel,pin});};
tree.querySelectorAll(".vt-branch > .vt-children:not(.vt-hidden)").forEach(box=>{
const node=box.previousElementSibling;
if(node&&node.dataset&&node.dataset.rel)want(node.dataset.rel,!!node.closest(".vt-pins"));
});
const fresh=!tree.querySelector(".vt-node");

if(revealDir !=null&&revealDir !==""){
let inner;
if(_vtHome&&revealDir.indexOf(_vtHome + "/")===0)inner=revealDir.slice(_vtHome.length + 1);
else if(!_vtHome)inner=revealDir;
else inner=(revealDir===_vtHome?"":revealDir);

const pins=window.JavisVaultPins;
pins.chain(inner,pins.current(fbrain()),_vtHome||"").forEach(rel=> want(rel,null));
}

if(!keepCache){_vtCache.clear();_vtIndex=null;}
await renderVaultTree({keepState:!fresh});
await _vtOpenPaths([...wanted.values()].sort((a,b)=> a.rel.split("/").length - b.rel.split("/").length));
}




async function _vtOpenPaths(list){
const tree=document.getElementById("vaultTree");if(!tree)return;
const escSel=(s)=>(window.CSS&&CSS.escape)?CSS.escape(s):s.replace(/"/g,'\\"');
for(const entry of list){
const rel=typeof entry==="string"?entry:entry.rel;
const pin=typeof entry==="string"?null:entry.pin;
const nodes=[...tree.querySelectorAll(`.vt-node[data-rel="${escSel(rel)}"]`)];
const node=(pin==null?null:nodes.find(n=> !!n.closest(".vt-pins")===pin))||nodes[0];
if(!node)continue;
const box=node.parentElement&&node.parentElement.querySelector(":scope > .vt-children");
if(box&&box.classList.contains("vt-hidden")){
node.click();
for(let i=0;i < 25&&(box.classList.contains("vt-hidden")||!box.children.length);i++)await new Promise(r=> setTimeout(r,30));
}
}
}

function _vtCreateMenu(button,rel,isDir){
_vtMenu(button,[
{icon:"file-text",label:window.t("cs.vt_create_file"),run:()=> _vtAddFile(rel,isDir)},
{icon:"folder",label:window.t("cs.vt_create_dir"),run:()=> _vtAddFolder(rel,isDir)},
]);
}





function _vtRowMenu(button,rel,it,isDir){
_vtMenu(button,[
{icon:"file-text",label:window.t(isDir?"cs.vt_create_file":"cs.vt_create_file_here"),run:()=> _vtAddFile(rel,isDir)},
{icon:"folder-plus",label:window.t(isDir?"cs.vt_create_dir":"cs.vt_create_dir_here"),run:()=> _vtAddFolder(rel,isDir)},
..._vtPinItems(rel,isDir),
{sep:true},
{icon:"download",label:window.t(isDir?"cs.fm_zip_btn":"common.download"),run:()=>{if(isDir)_dlFolder(rel,it.name);else _dlFile(rel);}},
{icon:"pencil",label:window.t("cs.fm_rename"),run:()=> _vtRename(rel,it.name)},
{icon:"trash-2",label:window.t("common.delete"),danger:true,run:()=> _vtDelete(rel,it.name,isDir)},
]);
}



function _vtPinItems(rel,isDir){
const pins=window.JavisVaultPins;
const path=isDir?pins.toBrain(rel,_vtHome||""):null;if(!path)return[];
const prefs=pins.current(fbrain());
const pinned=pins.has(prefs.pinned,path),keptOpen=pins.has(prefs.open,path);
return[
{sep:true},
{icon:pinned?"pin-off":"pin",label:window.t(pinned?"cs.vt_unpin":"cs.vt_pin"),run:()=> _vtTogglePref(rel,path,"pinned")},
{icon:keptOpen?"folder":"folder-open",label:window.t(keptOpen?"cs.vt_open_off":"cs.vt_open_on"),run:()=> _vtTogglePref(rel,path,"open")},
];
}

async function _vtTogglePref(rel,path,field){
const pins=window.JavisVaultPins,brain=fbrain();
const next=pins.toggled(pins.current(brain),field,path);
const turnedOn=pins.has(next[field],path);
const saving=pins.save(brain,next);
await _vtRebuildReExpand(field==="open"&&turnedOn?rel:null,true);
const tree=document.getElementById("vaultTree");
if(tree&&field==="pinned"&&turnedOn)tree.scrollTop=0;
if(!(await saving)){
alert(window.t("app.err_net"));
await _vtRebuildReExpand(null,true);
}
}



function _vtMenu(button,items){
document.getElementById("vtCreateMenu")?.remove();
const menu=document.createElement("div");
menu.id="vtCreateMenu";menu.className="vt-create-menu";
menu.setAttribute("popover","auto");
menu.setAttribute("role","menu");
menu.innerHTML=items.map((item,index)=> item.sep?'<hr>'
:`<button type="button" role="menuitem" data-i="${index}"${item.danger?' class="danger"':""}>${ic(item.icon)} ${esc(item.label)}</button>`).join("");
menu.querySelectorAll("button").forEach(item=>{
item.onclick=()=>{menu.remove();items[Number(item.dataset.i)].run();};
});
document.body.appendChild(menu);
menu.showPopover();
const rect=button.getBoundingClientRect(),w=menu.offsetWidth,h=menu.offsetHeight;
const below=rect.bottom + 4;
const top=below + h <=window.innerHeight - 8?below:rect.top - h - 4;
menu.style.left=Math.max(8,Math.min(rect.left,window.innerWidth - w - 8))+ "px";
menu.style.top=Math.max(8,Math.min(top,window.innerHeight - h - 8))+ "px";
menu.querySelector("button").focus();
menu.addEventListener("toggle",()=>{if(!menu.matches(":popover-open"))menu.remove();});
}

async function _vtAddFolder(rel,isDir){
const dir=isDir?rel:(rel.includes("/")?rel.slice(0,rel.lastIndexOf("/")):"");
const name=(prompt(window.t("cs.vt_new_dir"))||"").trim();
if(!name)return;
const fd=new FormData();fd.append("brain",fbrain());fd.append("path",dir);fd.append("name",name);
try{
const response=await fetch("/files/mkdir",{method:"POST",body:fd});
const result=await response.json().catch(()=>({}));
if(!response.ok||result.error)throw new Error(result.error||window.t("app.err_net"));
await _vtRevealInTree(dir?dir + "/" + name:name,true);
}catch(error){alert(error.message||window.t("app.err_net"));}
}

async function _vtAddFile(rel,isDir){

const dir=isDir?rel:(rel.includes("/")?rel.slice(0,rel.lastIndexOf("/")):"");
let n=prompt(window.t("cs.vt_new_file"));
if(!n)return;
if(!/\.[a-z0-9]+$/i.test(n))n +=".md";
const path=dir?dir + "/" + n:n;
const fd=new FormData();fd.append("brain",fbrain());fd.append("path",path);fd.append("content","");
try{await fetch("/files/write",{method:"POST",body:fd});}catch(e){}
await _vtRebuildReExpand(dir);
const ext="." + n.split(".").pop().toLowerCase();
openNote(path,{name:n,ext:ext,type:"file"});
}

async function _vtRename(rel,oldname){
const nn=prompt(window.t("cs.fm_new_name"),oldname);
if(!nn||nn===oldname)return;
const fd=new FormData();fd.append("brain",fbrain());fd.append("path",rel);fd.append("newname",nn);
try{await fetch("/files/rename",{method:"POST",body:fd});}catch(e){}
await _vtReloadPins();
await _vtRebuildReExpand(null);
}
async function _vtDelete(rel,name,isDir){
if(!confirm(window.t(isDir?"cs.vt_del_dir":"cs.vt_del_file",{ten:name})))return;
if(_vtActivePath===rel||(_neOpenRel&&(_neOpenRel===rel||_neOpenRel.startsWith(rel + "/"))))await _neDropAssist(true);
const fd=new FormData();fd.append("brain",fbrain());fd.append("path",rel);
try{await fetch("/files/delete",{method:"POST",body:fd});}catch(e){}
if(_vtActivePath===rel)closeNote();
await _vtReloadPins();
await _vtRebuildReExpand(null);
}


async function _vtReloadPins(){
const pins=window.JavisVaultPins,prefs=pins.current(fbrain());
if(prefs.pinned.length||prefs.open.length)await pins.load(fbrain(),true);
}



function _vtRowEl(it,parentPath,depth,pinnedFrom){
const rel=parentPath?parentPath + "/" + it.name:it.name;
const isDir=it.type==="dir";
const pins=window.JavisVaultPins;
const brainPath=isDir?pins.toBrain(rel,_vtHome||""):null;
const pinned=!!brainPath&&pins.has(pins.current(fbrain()).pinned,brainPath);
const wrap=document.createElement("div");wrap.className="vt-branch";
const node=document.createElement("div");
node.className="vt-node";node.dataset.rel=rel;node.dataset.name=it.name;
node.style.paddingLeft=(6 + depth*13)+ "px";
node.innerHTML=`<span class="vt-chev ${isDir?"":"leaf"}">▸</span>`
+ `<span class="vt-ico">${isDir?ic("folder"):_fileIcon(it.ext)}</span>`
+ `<span class="vt-name">${esc(it.name)}${pinnedFrom?` <span class="vt-from">${esc(pinnedFrom)}</span>`:""}</span>`
+(pinned?`<span class="vt-pinmark" title="${esc(window.t("cs.vt_pinned"))}">${ic("pin")}</span>`:"")
+ `<span class="vt-act"><button type="button" data-a="more" aria-haspopup="menu" title="${esc(window.t("cs.vt_more"))}" aria-label="${esc(window.t("cs.vt_more"))}">${ic("ellipsis")}</button></span>`;
if(!isDir&&rel===_vtActivePath)node.classList.add("active");
const more=node.querySelector('.vt-act button[data-a="more"]');
more.onclick=(e)=>{e.stopPropagation();_vtRowMenu(more,rel,it,isDir);};
wrap.appendChild(node);
if(isDir){
const childBox=document.createElement("div");childBox.className="vt-children vt-hidden";
wrap.appendChild(childBox);
let loaded=false;
node.onclick=async()=>{
const chev=node.querySelector(".vt-chev");
const willOpen=childBox.classList.contains("vt-hidden");
childBox.classList.toggle("vt-hidden",!willOpen);
chev.classList.toggle("open",willOpen);
if(willOpen&&!loaded){
loaded=true;
const kids=await _vtList(rel);
if(!kids.length)childBox.innerHTML=`<div class="vt-info" style="padding-left:${18 + depth*13}px">${esc(window.t("cs.vt_empty_dir"))}</div>`;
else kids.forEach(k=> childBox.appendChild(_vtRowEl(k,rel,depth + 1)));
}
};
}else{
node.onclick=()=> openNote(rel,it);
}
return wrap;
}



async function _vtBuildIndex(){
if(_vtIndex)return _vtIndex;
const SKIP=new Set([".git","node_modules","__pycache__",".obsidian",".trash",".venv"]);
if(!_vtHome&&!_vtCache.has(" home"))await _vtList(null);
const out=[];const queue=[_vtHome||""];let guard=0;
while(queue.length&&out.length < 3000&&guard < 600){
guard++;
const dir=queue.shift();
const items=await _vtList(dir);
for(const it of items){
const rel=dir?dir + "/" + it.name:it.name;
if(it.type==="dir"){
if(!it.name.startsWith(".")&&!SKIP.has(it.name)){
out.push({name:it.name,type:"dir",ext:"",path:rel,dir:dir});
queue.push(rel);
}
}
else out.push({name:it.name,ext:it.ext,path:rel,dir:dir});
}
}
_vtIndex=out;
return out;
}

function _vtRelHome(dir){
if(!dir)return "";
if(_vtHome&&dir===_vtHome)return "";
if(_vtHome&&dir.indexOf(_vtHome + "/")===0)return dir.slice(_vtHome.length + 1);
return dir;
}








async function _vtRevealInTree(path,isDir=false){
const p=String(path||"");
const dir=isDir?p:(p.includes("/")?p.slice(0,p.lastIndexOf("/")):(_vtHome||""));
const input=document.getElementById("vaultSearch");
if(input)input.value="";
const results=document.getElementById("vaultResults");if(results)results.hidden=true;
const clearBtn=document.getElementById("vaultSearchClear");if(clearBtn)clearBtn.hidden=true;
const tree=document.getElementById("vaultTree");if(tree)tree.hidden=false;
await _vtRebuildReExpand(dir);
_vtMarkActive(p);
const sel=(window.CSS&&CSS.escape)?CSS.escape(p):p.replace(/"/g,'\\"');
const node=tree&&tree.querySelector(`.vt-node[data-rel="${sel}"]`);
if(node&&node.scrollIntoView)node.scrollIntoView({block:"center"});
}

function _vtRenderResults(box,list,withSnippet){
box.innerHTML="";
list.forEach(it=>{
const el=document.createElement("div");el.className="vr-item";
const isDir=it.type==="dir";
const sub=withSnippet?(it.snippet||""):_vtRelHome(it.dir);
el.innerHTML=`<div class="vr-name"><span class="vt-ico">${isDir?ic("folder"):_fileIcon(it.ext)}</span><span class="vr-label" title="${esc(it.name)}">${esc(it.name)}</span>`
+ `<button class="vr-loc" type="button" title="${esc(window.t("cs.vt_loc_title"))}">${esc(window.t("cs.fm_loc"))}</button></div>`
+(sub?`<div class="vr-snip">${esc(sub)}</div>`:"");
el.onclick=()=> isDir?_vtRevealInTree(it.path,true):openNote(it.path,{name:it.name,ext:it.ext,type:"file"});
el.querySelector(".vr-loc").onclick=(e)=>{e.stopPropagation();_vtRevealInTree(it.path,isDir);};
box.appendChild(el);
});
}











async function _vtNameSearch(q){
const box=document.getElementById("vaultResults");if(!box)return;
box.innerHTML=`<div class="vr-empty">${esc(window.t("cs.vt_searching"))}</div>`;
let hits=null;
try{
const r=await fetch(`/files/search?brain=${encodeURIComponent(fbrain())}`
+ `&q=${encodeURIComponent(q)}&mode=name&include_dirs=true&limit=120`);
if(r.ok){
const d=await r.json().catch(()=>({}));


if(d&&!d.error)hits=(d.items||[]).map(it=>({
name:it.name,ext:it.ext,path:it.path,type:it.type||"file",
dir:String(it.path||"").includes("/")
?it.path.slice(0,it.path.lastIndexOf("/")):"",
}));
}
}catch(e){}
if(hits===null){
const idx=await _vtBuildIndex();
const nq=_vtNoAccent(q);
hits=idx.filter(f=> _vtNoAccent(f.name).includes(nq)).slice(0,120);
}
if(!hits.length){box.innerHTML=`<div class="vr-empty">${esc(window.t("cs.vt_no_name",{q:q}))}</div>`;return;}
_vtRenderResults(box,hits,false);
}

async function _vtSearchContent(q){
const box=document.getElementById("vaultResults");if(!box)return;
box.innerHTML=`<div class="vr-empty">${esc(window.t("cs.vt_searching"))}</div>`;
let resp,d={};
try{resp=await fetch(`/files/search?brain=${encodeURIComponent(fbrain())}&q=${encodeURIComponent(q)}&limit=60`);d=await resp.json().catch(()=>({}));}
catch(e){resp=null;}
if(!resp||resp.status===404){
box.innerHTML=`<div class="vr-empty">${esc(window.t("cs.vt_need_restart_a"))} <b>${esc(window.t("cs.vt_need_restart_b"))}</b> ${esc(window.t("cs.vt_need_restart_c"))} <b>${esc(window.t("cs.vt_need_restart_d"))}</b>.</div>`;
return;
}
if(!resp.ok){box.innerHTML=`<div class="vr-empty">${esc(window.t("cs.vt_search_err",{ma:resp.status}))}</div>`;return;}
const items=(d&&d.items)||[];
if(!items.length){box.innerHTML=`<div class="vr-empty">${esc(window.t("cs.vt_no_content",{q:q}))}</div>`;return;}
_vtRenderResults(box,items,true);
}





const _VT_DAILY_RE= /^(\d+\s*[-_.]\s*)?daily(\s*log)?$/i;

function _vtTodayDate(d){
d=d||new Date();
const p=(n)=> String(n).padStart(2,"0");
return d.getFullYear()+ "-" + p(d.getMonth()+ 1)+ "-" + p(d.getDate());
}
function _vtDailyFolder(items){
const found=(items||[]).find(it=> it&&it.type==="dir"&&_VT_DAILY_RE.test(String(it.name||"").trim()));
return found?found.name:"01 - Daily Log";
}
function _vtDailyTemplate(date){
const[y,m,d]=date.split("-").map(Number);
let weekday="";
try{weekday=new Date(y,m - 1,d).toLocaleDateString(LOC(),{weekday:"long"});}catch(e){}
weekday=weekday?weekday.charAt(0).toUpperCase()+ weekday.slice(1):"";
return "---\ntype: daily\ndate: " + date + "\ntags: [daily]\n---\n\n"
+ "# " + date +(weekday?" - " + weekday:"")+ "\n\n"
+ "## " + window.t("cs.vt_daily_tasks")+ "\n\n- [ ] \n\n"
+ "## " + window.t("cs.vt_daily_notes")+ "\n\n";
}



let _vtDailyOpening=false;
async function _vtOpenTodayNote(){
if(_vtDailyOpening)return;
_vtDailyOpening=true;
try{
const rootItems=await _vtList(null);
const folder=_vtDailyFolder(rootItems);
const date=_vtTodayDate();
const rel=(_vtHome?_vtHome + "/":"")+ folder + "/" + date + ".md";


let exists;
try{
const r=await fetch(`/files/read?brain=${encodeURIComponent(fbrain())}&path=${encodeURIComponent(rel)}`);
exists=r.status !==404;
}catch(e){alert(window.t("cs.vt_daily_fail"));return;}
if(!exists){
const fd=new FormData();
fd.append("brain",fbrain());fd.append("path",rel);fd.append("content",_vtDailyTemplate(date));
let ok=false;
try{const w=await fetch("/files/write",{method:"POST",body:fd});ok=w.ok;}catch(e){}
if(!ok){alert(window.t("cs.vt_daily_fail"));return;}
_vtCache.clear();_vtIndex=null;
try{await _vtRebuildReExpand((_vtHome?_vtHome + "/":"")+ folder);}catch(e){}
}
openNote(rel,{name:date + ".md",ext:".md",type:"file"},{inPlace:true});
try{_vtRevealInTree(rel);}catch(e){}
}finally{_vtDailyOpening=false;}
}


function _vtDailyKey(e){
const mac= /Mac|iPhone|iPad/.test(navigator.platform||"");
if(!(mac?e.metaKey:e.ctrlKey)||e.shiftKey||e.altKey||e.code !=="KeyD")return;
if(!(e.target&&e.target.closest&&e.target.closest("#noteEditor, .hud-left")))return;
e.preventDefault();
if(e.repeat)return;
_vtOpenTodayNote();
}
document.addEventListener("keydown",_vtDailyKey);

function _vtWire(){
if(_vtWired)return;_vtWired=true;
const input=document.getElementById("vaultSearch");
const clearBtn=document.getElementById("vaultSearchClear");
const chipName=document.getElementById("vsModeName");
const chipContent=document.getElementById("vsModeContent");
const tree=document.getElementById("vaultTree");
const results=document.getElementById("vaultResults");
if(!input||!tree)return;
let mode="name",t=null;
const apply=()=>{
const q=input.value.trim();
if(clearBtn)clearBtn.hidden=!q;
if(!q){results.hidden=true;tree.hidden=false;return;}
tree.hidden=true;results.hidden=false;
if(mode==="name")_vtNameSearch(q);else _vtSearchContent(q);
};
const deb=()=>{clearTimeout(t);t=setTimeout(apply,mode==="name"?150:280);};
input.addEventListener("input",deb);
input.addEventListener("keydown",(e)=>{
if(e.key==="Enter"){clearTimeout(t);apply();}
else if(e.key==="Escape"){input.value="";apply();}
});
if(clearBtn)clearBtn.onclick=()=>{input.value="";apply();input.focus();};
const setMode=(m)=>{mode=m;chipName.classList.toggle("active",m==="name");chipContent.classList.toggle("active",m==="content");apply();};
chipName.onclick=()=> setMode("name");
chipContent.onclick=()=> setMode("content");
const nf=document.getElementById("vtNewFile"),nd=document.getElementById("vtNewDir"),rf=document.getElementById("vtRefresh");
const dn=document.getElementById("vtDaily");
if(dn)dn.onclick=()=> _vtOpenTodayNote();
if(rf)rf.onclick=()=>{_vtCache.clear();_vtIndex=null;renderVaultTree();};
if(nf)nf.onclick=()=> _vtCreateMenu(nf,_vtHome||"",true);
if(nd)nd.onclick=async()=>{
const n=prompt(window.t("cs.vt_new_dir"));if(!n)return;
const fd=new FormData();fd.append("brain",fbrain());fd.append("path",_vtHome||"");fd.append("name",n);
await fetch("/files/mkdir",{method:"POST",body:fd});_vtCache.clear();renderVaultTree();
};



const vc=document.getElementById("vtCollapse"),ve=document.getElementById("vtExpand");
const datVaultThu=(thu)=>{
document.body.classList.toggle("vault-thu",thu);
try{localStorage.setItem("javis_vault_thu",thu?"1":"0");}catch(e){}
};
if(vc)vc.onclick=()=> datVaultThu(true);
if(ve)ve.onclick=()=> datVaultThu(false);
}






async function renderVaultTree(opts){
const tree=document.getElementById("vaultTree");if(!tree)return;
_vtWire();
tree.hidden=false;
const results=document.getElementById("vaultResults");if(results)results.hidden=true;
tree.innerHTML=`<div class="vt-info pg-loading">${esc(window.t("common.loading"))}</div>`;
const pins=window.JavisVaultPins,fresh=!(opts&&opts.keepState);
const[items,prefs]=await Promise.all([_vtList(null),pins.load(fbrain(),fresh)]);
tree.innerHTML="";
if(!items.length){tree.innerHTML=`<div class="vt-info">${esc(window.t("cs.vt_vault_empty"))}</div>`;return;}
const home=_vtHome||"";
const parts=pins.splitRoot(items,prefs,home);
if(parts.pinned.length){
const zone=document.createElement("div");zone.className="vt-pins";
parts.pinned.forEach(p=> zone.appendChild(_vtRowEl(p.item,p.parent,0,pins.toBrain(p.parent,home)||"")));
tree.appendChild(zone);
}
parts.rest.forEach(it=> tree.appendChild(_vtRowEl(it,home,0)));
if(fresh)await _vtOpenPaths(pins.openPlan(prefs,home));
}

function _vtMarkActive(rel){
_vtActivePath=rel;
const tree=document.getElementById("vaultTree");if(!tree)return;
tree.querySelectorAll(".vt-node.active").forEach(n=> n.classList.remove("active"));
if(rel){
const sel=(window.CSS&&CSS.escape)?CSS.escape(rel):rel.replace(/"/g,'\\"');
tree.querySelectorAll(`.vt-node[data-rel="${sel}"]`).forEach(n=> n.classList.add("active"));
}
}

function _neKeyHandler(e){
const ed=document.getElementById("noteEditor");if(!ed||ed.hidden)return;
if((e.ctrlKey||e.metaKey)&&(e.key==="s"||e.key==="S")){e.preventDefault();if(_neSaveFn)_neSaveFn();}



else if(e.altKey&&e.key==="ArrowLeft"){e.preventDefault();_neDiLichSu(-1);}
else if(e.altKey&&e.key==="ArrowRight"){e.preventDefault();_neDiLichSu(1);}




else if(e.key==="Escape"){
if(_neOTextNgoai(e.target))return;
e.preventDefault();e.stopPropagation();closeNote();
}
}






function _neOTextNgoai(el){
if(!el||_neTrongEditor(el))return false;
return !!(el.hasAttribute&&el.hasAttribute("data-esc"));
}



function _neTrongEditor(target){
const ed=document.getElementById("noteEditor");
return !!(ed&&!ed.hidden&&ed.contains(target));
}
document.addEventListener("mousedown",(e)=>{
if((e.button===3||e.button===4)&&_neTrongEditor(e.target))e.preventDefault();
});
document.addEventListener("auxclick",(e)=>{
if(!_neTrongEditor(e.target))return;
if(e.button===3){e.preventDefault();_neDiLichSu(-1);}
else if(e.button===4){e.preventDefault();_neDiLichSu(1);}
});




function _neSyncFull(){
const ed=document.getElementById("noteEditor");
document.body.classList.toggle("ne-full-on",
!!(ed&&!ed.hidden&&ed.classList.contains("ne-full")));
}

function closeNote(){
_neHideLocationSide();
const ed=document.getElementById("noteEditor");if(!ed)return;
_neDropPz();
ed.hidden=true;ed.classList.remove("ne-full");_neSyncFull();


_returnNoteEditor();
_neDropAssist();
document.getElementById("neBody").innerHTML="";document.getElementById("neActions").innerHTML="";

const _neSh=document.getElementById("neShare");
if(_neSh){_neSh.innerHTML="";_neSh.hidden=true;}
_neSaveFn=null;
_neOpenRel="";
_neLayNoiDung=null;_neGocText=null;


document.removeEventListener("keydown",_neKeyHandler,true);
_vtMarkActive(null);


if(typeof _fmSauKhiDong==="function"){const f=_fmSauKhiDong;_fmSauKhiDong=null;try{f();}catch(e){}}
try{recomputeGraph();}catch(e){}
}

async function _neRenameCur(rel,it){
const oldname=(it&&it.name)||rel.split("/").pop();
const nn=prompt(window.t("cs.fm_new_name"),oldname);
if(!nn||nn===oldname)return;
if(_neSaveFn){try{await _neSaveFn();}catch(e){}}
const fd=new FormData();fd.append("brain",fbrain());fd.append("path",rel);fd.append("newname",nn);
try{await fetch("/files/rename",{method:"POST",body:fd});}catch(e){}
await _vtRebuildReExpand(null);
const dir=rel.includes("/")?rel.slice(0,rel.lastIndexOf("/")):"";
const newRel=dir?dir + "/" + nn:nn;
const ext=nn.includes(".")?"." + nn.split(".").pop().toLowerCase():".md";


_neLichSu.forEach(n=>{if(n.rel===rel){n.rel=newRel;n.name=nn;n.ext=ext;}});
openNote(newRel,{name:nn,ext:ext,type:"file"});
}
async function _neDeleteCur(rel,it){
const name=(it&&it.name)||rel.split("/").pop();
if(!confirm(window.t("cs.vt_del_file",{ten:name})))return;
await _neDropAssist(true);
const fd=new FormData();fd.append("brain",fbrain());fd.append("path",rel);
try{await fetch("/files/delete",{method:"POST",body:fd});}catch(e){}

try{
const p=window.JavisPin&&window.JavisPin.get();
if(p&&p.rel===rel)window.JavisPin.clear();
}catch(e){}

const truoc=_neLichSu.slice(0,_neViTri + 1).filter(n=> n.rel !==rel).length;
_neLichSu=_neLichSu.filter(n=> n.rel !==rel);
_neViTri=Math.min(truoc - 1,_neLichSu.length - 1);
closeNote();
await _vtRebuildReExpand(null);
}
function _neHideLocationSide(){
const side=document.getElementById("neLocationSide");
if(side){_returnVaultPanel();side.remove();}
}

async function _neShowLocation(rel){
const editor=document.getElementById("noteEditor");
if(editor){editor.classList.remove("ne-full");_neSyncFull();}
const workspace=document.getElementById("wsPage");
const chat=document.getElementById("chatPage");
const files=document.getElementById("fmEdit");
if(workspace){


if(window.JavisNav&&window.JavisNav.go){
window.JavisNav.go("files");
await new Promise((r)=> setTimeout(r,350));
}
document.body.classList.remove("vault-thu");
}else if(chat){
window.JavisChatSide?.tab("files");
chat.classList.remove("side-thu");
chat.classList.add("side-open");
}else if(files){
let side=document.getElementById("neLocationSide");
if(!side){
side=document.createElement("aside");side.id="neLocationSide";
side.className="ne-location-side cside-pane";
const close=document.createElement("button");close.type="button";
close.className="ws-ico";close.innerHTML=X_ICON;
close.setAttribute("aria-label",window.t("common.close"));
close.onclick=_neHideLocationSide;
side.appendChild(close);files.prepend(side);
_borrowVaultPanel(side);
}
}else{
document.body.classList.remove("vault-thu");
}
await _vtRevealInTree(rel);
}

function _neCommonBtns(actions,rel,it){

const mk=(label,title,fn)=>{const b=document.createElement("button");b.innerHTML=label;if(title)b.title=title;b.onclick=fn;return b;};
const ed=document.getElementById("noteEditor");




const bSao=mk(ic("copy"),window.t("common.copy_path")+ ": " + rel,
()=>{if(window.JavisCopy)window.JavisCopy(rel,bSao);});
actions.appendChild(bSao);
const locationButton=mk(ic("folder")+ " " + esc(window.t("cs.ne_file_location")),window.t("cs.ne_file_location"),()=> _neShowLocation(rel));
locationButton.type="button";
actions.appendChild(locationButton);
actions.appendChild(mk(ic("pencil"),window.t("cs.ne_rename_file"),()=> _neRenameCur(rel,it)));
actions.appendChild(mk(ic("trash-2"),window.t("cs.ne_del_file"),()=> _neDeleteCur(rel,it)));



if(window.JavisShareBtn){
const hop=document.getElementById("neShare");
if(hop){hop.innerHTML="";hop.hidden=true;}
actions.appendChild(window.JavisShareBtn(fbrain(),rel,hop,""));
}
actions.appendChild(mk("↗",window.t("cs.ne_open_tab"),()=> window.open(_vtRaw(rel),"_blank")));
actions.appendChild(mk("⤓ " + esc(window.t("cs.fm_dl")),window.t("cs.fm_dl_title"),()=> _dlFile(rel)));
actions.appendChild(mk(ic("maximize"),window.t("cs.ne_zoom"),()=>{ed.classList.toggle("ne-full");_neSyncFull();}));
actions.appendChild(mk(X_ICON,window.t("cs.ne_close"),closeNote));
}
function _neRenderDownload(body,actions,rel,it){
body.className="ne-body";
body.innerHTML=`<div class="ne-dl"><div class="ne-dl-ico">${_fileIcon(it.ext)}</div>`
+ `<div>${esc(window.t("cs.ne_dl_note"))}<br><b>${esc(it.name)}</b></div>`
+ `<div><a href="${_vtRaw(rel,1)}">⤓ ${esc(window.t("cs.ne_dl_link"))}</a> &nbsp;·&nbsp; <a href="${_vtRaw(rel)}" target="_blank">↗ ${esc(window.t("cs.ne_open_tab"))}</a></div></div>`;
_neCommonBtns(actions,rel,it);
}





function _neRenderMissing(body,actions,rel,it,loi){
body.className="ne-body";
body.innerHTML=`<div class="ne-dl"><div class="ne-dl-ico">${_fileIcon(it.ext)}</div>`
+ `<div><b>${esc(loi||window.t("cs.ne_notfound"))}</b><br>`
+ `${esc(window.t("cs.ne_miss_a"))} <code>${esc(rel)}</code> ${esc(window.t("cs.ne_miss_b"))}<br>`
+ `${esc(window.t("cs.ne_miss_c"))}</div>`
+ `<div class="ne-hits" id="neMissHits"><span class="dim">${esc(window.t("cs.ne_miss_wait"))}</span></div></div>`;
const ed=document.getElementById("noteEditor");
actions.innerHTML="";
const b=document.createElement("button");
b.innerHTML=X_ICON;b.title=window.t("cs.ne_close");b.onclick=closeNote;
actions.appendChild(b);
if(ed)ed.classList.remove("ne-full");
_neSyncFull();
_neTimFileGan(String(rel).split("/").pop(),body.querySelector("#neMissHits"));
}



async function _neTimFileGan(ten,host){
if(!host||!ten)return;
let items=[];
try{
const r=await fetch(`/files/search?brain=${encodeURIComponent(fbrain())}&q=${encodeURIComponent(ten)}&mode=name&limit=8`);
items=((await r.json())||{}).items||[];
}catch(e){}
if(!host.isConnected)return;
if(!items.length){host.innerHTML=`<span class="dim">${esc(window.t("cs.ne_miss_none"))}</span>`;return;}
host.innerHTML=`<span class="dim">${esc(window.t(items.length===1?"cs.fm_miss_one":"cs.fm_miss_many"))}</span>`;
items.forEach(hit=>{
const b=document.createElement("button");
b.type="button";


const nhan=(_vtHome&&String(hit.path||"").indexOf(_vtHome + "/")===0)
?hit.path.slice(_vtHome.length + 1):(hit.path||hit.name);
b.innerHTML=`${_fileIcon(hit.ext||"")} ${esc(nhan)}`;
b.onclick=()=>{
openNote(hit.path,{name:hit.name,ext:hit.ext||"",type:"file"});
try{_vtRevealInTree(hit.path);}catch(e){}
};
host.appendChild(b);
});
}


let _tdPromise=null,_td=null;
function _ensureTurndown(){
if(window.TurndownService)return Promise.resolve();
if(_tdPromise)return _tdPromise;
const load=(src)=> new Promise((res)=>{const s=document.createElement("script");s.src=src;s.onload=res;s.onerror=res;document.head.appendChild(s);});
_tdPromise=load("https://unpkg.com/turndown@7.2.0/dist/turndown.js")
.then(()=> load("https://unpkg.com/turndown-plugin-gfm@1.0.2/dist/turndown-plugin-gfm.js"));
return _tdPromise;
}

function _mdFromHtml(html){
if(!window.TurndownService)return null;
if(!_td){
_td=new window.TurndownService({headingStyle:"atx",bulletListMarker:"-",codeBlockStyle:"fenced",emDelimiter:"*"});
try{if(window.turndownPluginGfm)_td.use(window.turndownPluginGfm.gfm);}catch(e){}
_td.addRule("wikilink",{filter:(n)=> n.nodeName==="A"&&n.getAttribute("data-vault-path")!=null,
replacement:(c,n)=>{
const p=n.getAttribute("data-vault-path");
const cls=n.getAttribute("class")||"";
if(n.querySelector&&n.querySelector("img"))return c;
if(cls.indexOf("jv-fcode")>=0)return c;
if(cls.indexOf("jv-wikilink")>=0){
const alias=n.getAttribute("data-wiki-alias");
return "[[" + p +(alias?"|" + alias:"")+ "]]";
}
return "[" +(c||p)+ "](" + p + ")";
}});



_td.addRule("wikiimg",{filter:(n)=> n.nodeName==="IMG"&&n.getAttribute("data-vault-path")!=null,
replacement:(c,n)=>{
const p=n.getAttribute("data-vault-path");
const size=n.getAttribute("data-img-size");
const alias=n.getAttribute("data-img-alias");
if(size)return "![[" + p + "|" + size + "]]";
if(n.getAttribute("data-img-wiki")==="1")return "![[" + p +(alias?"|" + alias:"")+ "]]";

return "![" +(n.getAttribute("alt")||"")+ "](" + p.replace(/ /g,"%20")+ ")";
}});




_td.addRule("jvfrontmatter",{filter:(n)=> n.nodeName==="DIV"&&n.classList.contains("jv-fm"),
replacement:(c,n)=>{
let t=n.getAttribute("data-fm")||"";
try{t=decodeURIComponent(t);}catch(e){}
return t.replace(/\s+$/,"");
}});
_td.addRule("jvdataview",{filter:(n)=> n.nodeName==="DIV"&&n.classList.contains("jv-dataview"),
replacement:(c,n)=>{
let q=n.getAttribute("data-dv-q")||"";
try{q=decodeURIComponent(q);}catch(e){}
return "\n\n```" +(n.getAttribute("data-dv-lang")||"dataview")+ "\n" + q + "\n```\n\n";
}});
_td.addRule("jvcodewrap",{filter:(n)=> n.nodeName==="DIV"&&n.classList.contains("code-wrap"),
replacement:(c,n)=>{
const pre=n.querySelector("pre.code-block");
let lang=(n.querySelector(".code-lang")||{textContent:""}).textContent.trim();
if(lang==="text")lang="";
return "\n\n```" + lang + "\n" +(pre?pre.textContent:"")+ "\n```\n\n";
}});
_td.addRule("jvartifact",{filter:(n)=> n.nodeName==="DIV"&&n.classList.contains("jv-art"),
replacement:(c,n)=>{
const art=window.JavisArtifacts&&window.JavisArtifacts.get&&window.JavisArtifacts.get(n.getAttribute("data-art"));
if(!art)return c;
return "\n\n```" +(art.lang||(art.type==="code"?"":art.type))+ "\n" + art.code + "\n```\n\n";
}});
}
try{return _td.turndown(html);}catch(e){return null;}
}





function _neBuildToolbar(host,ctx){
if(!host)return;
const EC=window.JavisEditorCmds;
if(!EC){host.innerHTML="";return;}
host.innerHTML="";
EC.CMDS.forEach((c)=>{
const b=document.createElement("button");b.type="button";
b.title=EC.btnTitle(c);



b.innerHTML=EC.btnHtml(c);
if(c.btn.style)b.style.cssText +=c.btn.style;
b.onmousedown=(e)=> e.preventDefault();

b.onclick=()=>{EC.run(c.id,ctx);if(ctx.onChange)ctx.onChange();};
host.appendChild(b);
});
}




function _neGanDemTu(host,doc,nguon){
if(!host||!window.JavisWordCount)return()=>{};
const el=document.createElement("span");
el.className="ne-count";
let lg="vi";
try{lg=window.JavisI18n.lang();}catch(e){}
const loc=lg==="en"?"en-US":"vi-VN";
const so=(n)=> Number(n||0).toLocaleString(loc);
const ve=()=>{
let r;
try{const d=doc();r=window.JavisWordCount.dem(d.text,{md:d.md});}catch(e){return;}
el.textContent=window.t("cs.ne_count",{words:so(r.words),chars:so(r.chars)});
el.title=window.t("cs.ne_count_title",{nospace:so(r.charsNoSpace)});
};
let timer=null;
const hen=()=>{clearTimeout(timer);timer=setTimeout(ve,250);};
(nguon||[]).forEach((n)=>{if(n)n.addEventListener("input",hen);});
host.appendChild(el);
ve();
return hen;
}



if(typeof window !=="undefined"){
window.JavisNoteEditor={
ensureTurndown:_ensureTurndown,
mdFromHtml:_mdFromHtml,
buildToolbar:_neBuildToolbar,
ganDemTu:_neGanDemTu,
};
}

















function _neVetMoi(lichSu,viTri,nut,max){
if(!nut||!nut.rel)return{lichSu,viTri};

if(viTri >=0&&lichSu[viTri]&&lichSu[viTri].rel===nut.rel){
const ra=lichSu.slice();ra[viTri]=nut;
return{lichSu:ra,viTri};
}


const ra=lichSu.slice(0,viTri + 1);
ra.push(nut);

while(ra.length > max)ra.shift();
return{lichSu:ra,viTri:ra.length - 1};
}

function _neDayLichSu(rel,it){
const nut={rel:rel||"",name:(it&&it.name)||String(rel||"").split("/").pop(),
ext:(it&&it.ext)||""};
const kq=_neVetMoi(_neLichSu,_neViTri,nut,NE_LICH_SU_MAX);
_neLichSu=kq.lichSu;_neViTri=kq.viTri;
}





function _neCoSuaChua(){
if(!_neSaveFn||!_neLayNoiDung||_neGocText==null)return false;
try{return _neLayNoiDung()!==_neGocText;}catch(e){return false;}
}

function _neVeNutLui(){
const host=document.getElementById("neNav");
if(!host)return;
const truoc=_neViTri > 0?_neLichSu[_neViTri - 1]:null;
const sau=_neViTri >=0&&_neViTri < _neLichSu.length - 1?_neLichSu[_neViTri + 1]:null;
host.innerHTML="";
[[truoc,-1,"chevron-left",window.t("cs.ne_back"),window.t("cs.ne_back_none"),"Alt+←"],
[sau,1,"chevron-right",window.t("cs.ne_fwd"),window.t("cs.ne_fwd_none"),"Alt+→"]]
.forEach(([dich,buoc,icon,nhan,khiTrong,phim])=>{
const b=document.createElement("button");
b.type="button";
b.innerHTML=ic(icon);
b.disabled=!dich;
b.title=dich?`${nhan}: ${dich.name} (${phim})`:`${khiTrong} (${phim})`;
b.setAttribute("aria-label",b.title);
b.onclick=()=> _neDiLichSu(buoc);
host.appendChild(b);
});
}

async function _neDiLichSu(buoc){
const dich=_neLichSu[_neViTri + buoc];
if(!dich)return;


if(_neCoSuaChua()&&(await _neSaveFn())===false)return;
_neViTri +=buoc;
_neDangDiLichSu=true;
openNote(dich.rel,{name:dich.name,ext:dich.ext,type:"file"});
try{_vtRevealInTree(dich.rel);}catch(e){}
}

async function openNote(rel,it,opts){
const ed=document.getElementById("noteEditor");if(!ed)return;
it=it||{};const ext=(it.ext||"").toLowerCase();



if(_neOpenRel&&_neOpenRel !==(rel||"")&&_neCoSuaChua()){
if((await _neSaveFn())===false)return;
}

await _neDropAssist();
const laLichSu=_neDangDiLichSu;
_neDangDiLichSu=false;
if(!laLichSu)_neDayLichSu(rel,it);
_neVeNutLui();






const daMo=!ed.hidden;
ed.hidden=false;
if(opts&&opts.full)ed.classList.add("ne-full");
else if(!daMo||(opts&&opts.inPlace))ed.classList.remove("ne-full");
_neSyncFull();
_neOpenRel=rel||"";
_neLayNoiDung=null;_neGocText=null;


if(document.body.classList.contains("on-chat"))_borrowNoteEditor();
else if(document.body.classList.contains("on-files"))_borrowNoteEditor(document.getElementById("fmEdit"));
document.removeEventListener("keydown",_neKeyHandler,true);
document.addEventListener("keydown",_neKeyHandler,true);
try{if(window.__javisGraph&&window.__javisGraph.pause)window.__javisGraph.pause();}catch(e){}
document.getElementById("neTitle").innerHTML=`<span class="vt-ico">${_fileIcon(ext)}</span>${esc(it.name||rel)}`;
const actions=document.getElementById("neActions");const body=document.getElementById("neBody");
_neDropPz();
actions.innerHTML="";body.innerHTML="";body.className="ne-body";_neSaveFn=null;

if(VT_IMG_EXTS.includes(ext)){
body.innerHTML=`<div class="ne-img"><img src="${_vtRaw(rel)}" alt="${esc(it.name||"")}" draggable="false"></div>`;

const pic=body.querySelector(".ne-img img");
pic.onload=()=>{
if(!window.JavisPanZoom||!pic.isConnected||!pic.naturalWidth)return;
_nePz=window.JavisPanZoom.attach(pic.parentNode,pic,{w:pic.naturalWidth,h:pic.naturalHeight});
};
_neCommonBtns(actions,rel,it);_vtMarkActive(null);return;
}





if(VT_FRAME_EXTS.includes(ext)){
body.innerHTML=`<div class="ne-pdf"><iframe class="ne-frame" src="${_vtRaw(rel)}"></iframe></div>` +
`<button type="button" class="pdf-float-close" title="${esc(window.t("cs.ne_close"))}" aria-label="${esc(window.t("cs.ne_close"))}">${X_ICON}</button>`;
body.querySelector(".pdf-float-close").onclick=closeNote;
_neCommonBtns(actions,rel,it);_vtMarkActive(null);return;
}
if(VT_TEXT_EXTS.includes(ext)){
body.innerHTML=`<div class="vt-info" style="padding:16px">${esc(window.t("cs.ne_opening"))}</div>`;
let resp,d={};
try{resp=await fetch(`/files/read?brain=${encodeURIComponent(fbrain())}&path=${encodeURIComponent(rel)}`);d=await resp.json().catch(()=>({}));}
catch(e){_neRenderDownload(body,actions,rel,it);return;}


if(resp.status===404){_neRenderMissing(body,actions,rel,it,d.error);return;}
if(!resp.ok||d.error||d.content==null){_neRenderDownload(body,actions,rel,it);return;}



try{if(window.JavisPin&&d.abs)window.JavisPin.set({name:d.name||it.name||rel,rel,abs:d.abs});}catch(e){}
const isMd=ext===".md";
if(isMd){try{await _ensureTurndown();}catch(e){}}
const wysOk=isMd&&!!window.TurndownService;
body.className="ne-body" +(isMd?(wysOk?" ne-md mode-wys":" ne-md mode-source"):" mode-source");
body.innerHTML=isMd
?`<div class="ne-fmt"></div><div class="ne-panes"><div class="ne-prev ne-wys" id="neWys" contenteditable="true" spellcheck="false"></div><div class="ne-src"><textarea id="neText" spellcheck="false"></textarea></div></div>`
:`<div class="ne-src"><textarea id="neText" spellcheck="false"></textarea></div>`;
const ta=document.getElementById("neText");ta.value=d.content||"";
let mdGetter=null;
let auto=null;
const pokeAuto=()=>{if(auto)auto.poke();};
let applyText=(txt)=>{ta.value=txt;};
let micTarget=()=>({kind:"ta",el:ta});
if(isMd){
const wys=document.getElementById("neWys");


const neThuMuc=rel.includes("/")?rel.slice(0,rel.lastIndexOf("/")):"";


wys.innerHTML=window.mdToHtml?window.mdToHtml(ta.value,null,{trinhSua:true,thuMuc:neThuMuc}):esc(ta.value);
let curMode=wysOk?"wys":"source";

wys.addEventListener("jv-task-toggle",()=>{if(_neSaveFn)_neSaveFn();});
const wysToSrc=()=>{const md=_mdFromHtml(wys.innerHTML);if(md !=null)ta.value=md;};
const srcToWys=()=>{wys.innerHTML=window.mdToHtml?window.mdToHtml(ta.value,null,{trinhSua:true,thuMuc:neThuMuc}):esc(ta.value);};
applyText=(txt)=>{ta.value=txt;srcToWys();if(demLai)demLai();};
micTarget=()=>(curMode==="wys"?{kind:"wys",el:wys}:{kind:"ta",el:ta});
let demLai=null;
_neBuildToolbar(body.querySelector(".ne-fmt"),{mode:()=> curMode,ta,wys,
onChange:()=>{if(demLai)demLai();pokeAuto();}});

demLai=_neGanDemTu(body.querySelector(".ne-fmt"),
()=>(curMode==="wys"?{text:wys.innerText,md:false}:{text:ta.value,md:true}),[ta,wys]);
mdGetter=()=>(curMode==="wys"?(_mdFromHtml(wys.innerHTML)!=null?_mdFromHtml(wys.innerHTML):ta.value):ta.value);
const seg=document.createElement("span");seg.className="ne-seg";
[[window.t("common.edit"),"mode-wys"],[window.t("cs.ne_source"),"mode-source"]].forEach(([lbl,cls])=>{
const b=document.createElement("button");b.textContent=lbl;b.classList.toggle("active",cls===(curMode==="wys"?"mode-wys":"mode-source"));
b.onclick=()=>{
const toSrc=cls==="mode-source";
if(toSrc&&curMode==="wys")wysToSrc();
else if(!toSrc&&curMode==="source")srcToWys();
curMode=toSrc?"source":"wys";
body.className="ne-body ne-md " + cls;
if(demLai)demLai();
seg.querySelectorAll("button").forEach(x=> x.classList.remove("active"));b.classList.add("active");
};
seg.appendChild(b);
});
actions.appendChild(seg);
}else{



try{
const hlLang=window.JavisCodeHL?window.JavisCodeHL.langFromPath(rel):"";
if(hlLang)window.JavisCodeHL.attach(ta,hlLang);
}catch(e){}

_neGanDemTu(actions,()=>({text:ta.value,md:false}),[ta]);

if(window.JavisHtmlPreview&&window.JavisHtmlPreview.isHtmlPath(rel))_neHtmlTabs(body,actions,ta,rel);
}
const saveBtn=document.createElement("button");saveBtn.innerHTML=SAVE_ICON + " " + esc(window.t("common.save"));saveBtn.title=window.t("cs.ne_save_title");


const getter=()=>(mdGetter?mdGetter():ta.value);
_neLayNoiDung=getter;
try{_neGocText=_neLayNoiDung();}catch(e){_neGocText=null;}


const write=async(content,o)=>{
const fd=new FormData();fd.append("brain",fbrain());fd.append("path",rel);fd.append("content",content);
try{
const r=await(await fetch("/files/write",{method:"POST",body:fd,keepalive:!!(o&&o.keepalive)})).json();
if(r.ok){
if(_neLayNoiDung===getter)_neGocText=content;
return true;
}
}catch(e){}
return false;
};

const paintSave=(st)=>{
saveBtn.classList.toggle("ne-saved",st==="saved");
saveBtn.classList.toggle("ne-save-err",st==="error");
saveBtn.innerHTML=st==="saved"?CHECK_ICON + " " + esc(window.t("cs.ne_saved"))
:st==="saving"?SAVE_ICON + " " + esc(window.t("cs.ne_saving"))
:st==="error"?WARN_ICON + " " + esc(window.t("cs.ne_save_err"))
:SAVE_ICON + " " + esc(window.t("common.save"));
saveBtn.title=window.t(st==="error"?"cs.ne_save_err_title":"cs.ne_save_title");
};
if(window.JavisAutosave){
auto=window.JavisAutosave.attach({
key:fbrain()+ "::" + rel,
original:d.content||"",
get:getter,
baseline:_neGocText,
save:write,
sources:[ta,document.getElementById("neWys")],
apply:applyText,
onStatus:paintSave,
onRestored:()=>{try{toast(window.t("cs.ne_draft_restored"));}catch(e){}},
});
_neAuto=auto;
_neSaveFn=()=> auto.flush();
}else{
_neSaveFn=async()=>{const ok=await write(getter());paintSave(ok?"saved":"error");return ok;};
}
saveBtn.onclick=()=> _neSaveFn();
actions.appendChild(saveBtn);


if(window.JavisEditorDictate&&(isMd||ext===".txt")){
_neMic=window.JavisEditorDictate.attach({
host:body.querySelector(".ne-fmt")||actions,
target:micTarget,
onChange:pokeAuto,
});
if(!body.querySelector(".ne-fmt"))actions.insertBefore(_neMic.button,saveBtn);
}
_neCommonBtns(actions,rel,it);
_vtMarkActive(isMd?rel:null);
if(!body.classList.contains("mode-preview"))ta.focus();
return;
}
_neRenderDownload(body,actions,rel,it);_vtMarkActive(null);
}



function _neHtmlTabs(body,actions,ta,rel){
const HP=window.JavisHtmlPreview;
const prev=document.createElement("div");
prev.className="ne-prev ne-html-prev";
body.appendChild(prev);
body.className="ne-body mode-preview";
let shown=null;
const draw=()=>{
if(shown===ta.value)return;
shown=ta.value;
HP.render(prev,ta.value,rel,(p)=> _vtRaw(p));
};
const seg=document.createElement("span");seg.className="ne-seg";
[["preview",window.t("crender.ap_preview")],["source",window.t("crender.ap_source")]].forEach(([mode,lbl])=>{
const b=document.createElement("button");b.type="button";b.textContent=lbl;
b.classList.toggle("active",mode==="preview");
b.onclick=()=>{
body.className="ne-body mode-" + mode;
seg.querySelectorAll("button").forEach(x=> x.classList.toggle("active",x===b));
if(mode==="preview")draw();else ta.focus();
};
seg.appendChild(b);
});
actions.insertBefore(seg,actions.firstChild);
draw();
}




window.addEventListener("javis:i18n",()=>{
try{
const st=window.Alpine&&Alpine.store("nav");
if(st)st.i18nTick++;
}catch(e){}




try{
const st=window.Alpine&&Alpine.store("nav");
if(st&&st.active==="workspace"&&window.JavisWorkspace
&&window.JavisWorkspace.dungKhiChuaCoTuDien&&window.JavisWorkspace.dungKhiChuaCoTuDien()){
renderPage("workspace");
}
}catch(e){}
try{window.JavisI18n&&JavisI18n.applyDom();}catch(e){}


try{
for(const id of["railLang","vpUiLang"]){
const sel=document.getElementById(id);
if(sel&&window.JavisI18n&&sel.value !==JavisI18n.lang())sel.value=JavisI18n.lang();
}
}catch(e){}
});

function initRailTooltip(){
const nav=document.querySelector(".rail-nav");if(!nav)return;
let tip=document.getElementById("railTip");
if(!tip){tip=document.createElement("div");tip.id="railTip";tip.className="rail-tip";document.body.appendChild(tip);}
let timer=null,cur=null;
const collapsed=()=> document.body.classList.contains("rail-collapsed");
nav.addEventListener("mouseover",(e)=>{
const btn=e.target.closest(".rail-item");if(!btn||!collapsed()||btn===cur)return;
cur=btn;
if(btn.hasAttribute("title")){btn.dataset.tip=btn.getAttribute("title");btn.removeAttribute("title");}
clearTimeout(timer);
timer=setTimeout(()=>{
const label=btn.dataset.tip||"";if(!label)return;
const r=btn.getBoundingClientRect();
tip.textContent=label;
tip.style.top=(r.top + r.height / 2)+ "px";
tip.style.left=(r.right + 8)+ "px";
tip.classList.add("show");
},90);
});
nav.addEventListener("mouseout",(e)=>{
const btn=e.target.closest(".rail-item");if(!btn)return;
if(e.relatedTarget&&btn.contains(e.relatedTarget))return;
clearTimeout(timer);tip.classList.remove("show");
if(btn.dataset.tip&&!btn.hasAttribute("title"))btn.setAttribute("title",btn.dataset.tip);
if(btn===cur)cur=null;
});
}








async function refreshEngineBanner(){
const b=document.getElementById("engineBanner");
if(!b)return;
let d;
try{
const r=await fetch("/connect/health",{cache:"no-store"});
if(!r.ok)return;
d=await r.json();
}catch(e){return;}
const dead=Object.entries(d.engines||{}).filter(([,rec])=> rec&&rec.ok===false);
if(!dead.length){b.hidden=true;return;}
b.innerHTML=WARN_ICON + " " + esc(window.t("cs.eng_nomodel"));


const[name,rec]=dead[0];
b.title=window.t("cs.eng_dead",{ten:name,loi:rec.message||window.t("cs.eng_noresp")})
+ " " + window.t("cs.eng_gotomodels");
b.hidden=false;
}

function boot(){
document.body.classList.add("has-rail");


try{if(localStorage.getItem("javis_vault_thu")==="1")document.body.classList.add("vault-thu");}catch(e){}


const cct=document.getElementById("chatColThu"),ccm=document.getElementById("chatColMo");
const datChatColThu=(thu)=>{
document.body.classList.toggle("chatcol-thu",thu);
try{localStorage.setItem("javis_chatcol_thu",thu?"1":"0");}catch(e){}
};
if(cct)cct.onclick=()=> datChatColThu(true);
if(ccm)ccm.onclick=()=> datChatColThu(false);
try{if(localStorage.getItem("javis_chatcol_thu")==="1")document.body.classList.add("chatcol-thu");}catch(e){}
refreshEngineBanner();
setInterval(refreshEngineBanner,90000);

const _eb=document.getElementById("engineBanner");
if(_eb)_eb.addEventListener("click",()=> navigateTo("models"));
const ver=document.getElementById("railVersion");
if(ver){


let verTam=APP_VERSION;
try{verTam=JSON.parse(document.getElementById("javis-fresh").textContent).version||APP_VERSION;}catch(e){}
ver.textContent="v" + verTam;
fetch("/version").then(r=> r.json()).then(d=>{if(d&&d.current)ver.textContent="v" + d.current;}).catch(()=>{});
}

const st=document.getElementById("studio");
if(st)new MutationObserver(recomputeGraph).observe(st,{attributes:true,attributeFilter:["class"]});


window.matchMedia("(max-width: 860px)").addEventListener("change",recomputeGraph);

const gs=document.getElementById("graphSource");
if(gs)gs.addEventListener("change",()=>{
const active=Alpine.store("nav").active;
if(active !=="home")renderPage(active);

_vtCache.clear();_vtIndex=null;_vtActivePath=null;renderVaultTree();

try{if(window.JavisPin)window.JavisPin.clear();}catch(e){}

_neLichSu=[];_neViTri=-1;_neVeNutLui();
});


renderVaultTree();
initRailTooltip();


khoiPhucTrang();

try{if(window.JavisBoot)window.JavisBoot.pageStarted();}catch(e){}


try{if(window.JavisCockpit&&window.JavisCockpit.firstPage)window.JavisCockpit.firstPage(Alpine.store("nav").active);}catch(e){}

freshSettings().then(async s=>{





try{
const I=window.JavisI18n;
const langs0=s.lang_list||[];
const srv=String((s.locale&&s.locale.ui_lang)||"");



const srvChon=srv&&(s.locale&&s.locale.ui_lang_nguon)!=="tu_dong";
if(I&&!I.daChon()){
if(srvChon&&langs0.some(l=> l.ma===srv)){
if(srv !==I.lang())await I.setLang(srv);
}else if(!srv&&uiLangChoices(s).some(l=> l.ma===I.lang())){



saveSetting("locale",{ui_lang:uiLangForServer(I.lang(),s),tu_dong:true});
}
}
}catch(e){}



try{
const wrap=document.getElementById("railLangWrap");
const sel=document.getElementById("railLang");
const langs=uiLangChoices(s);
if(wrap&&sel&&langs.length > 1){
const cur=(window.JavisI18n&&JavisI18n.lang())||"vi";
sel.innerHTML=langs.map(l=>
`<option value="${esc(l.ma)}"${l.ma===cur?" selected":""}>${esc(l.ten)}</option>`).join("");
sel.onchange=async()=>{


try{await JavisI18n.setLang(sel.value);}catch(e){}
saveSetting("locale",{ui_lang:uiLangForServer(sel.value,s)});
};
wrap.hidden=false;
}
}catch(e){}
graphEnabled=!(s.dashboard&&s.dashboard.graph_enabled===false);
recomputeGraph();



try{
const m= /^#open=(.+)$/.exec(location.hash||"");
if(m)openVaultPath(decodeURIComponent(m[1]));
const c= /^#cs=(.+)$/.exec(location.hash||"");
if(c)moCongSu(decodeURIComponent(c[1]));
}catch(e){}
});
}

if(window.Alpine&&Alpine.version)boot();
else document.addEventListener("alpine:initialized",boot);
})();
