

(function(){
var SESSION_COMMANDS=["new","reset","stop"];



var SYSTEM_COMMANDS=[
{cmd:"help",nhan:"lenh.help_name",mota:"lenh.help_desc"},
{cmd:"status",nhan:"lenh.status_name",mota:"lenh.status_desc"},
{cmd:"model",nhan:"lenh.model_name",mota:"lenh.model_desc"},
{cmd:"brain",nhan:"lenh.brain_name",mota:"lenh.brain_desc"},
{cmd:"retry",nhan:"lenh.retry_name",mota:"lenh.retry_desc"},
{cmd:"usage",nhan:"lenh.usage_name",mota:"lenh.usage_desc"},
{cmd:"tasks",nhan:"lenh.tasks_name",mota:"lenh.tasks_desc"},
{cmd:"compact",nhan:"lenh.compact_name",mota:"lenh.compact_desc"},
{cmd:"plan",nhan:"lenh.plan_name",mota:"lenh.plan_desc",needArg:true},
{cmd:"memory",nhan:"lenh.memory_name",mota:"lenh.memory_desc"},
{cmd:"export",nhan:"lenh.export_name",mota:"lenh.export_desc"},
{cmd:"goal",nhan:"lenh.goal_name",mota:"lenh.goal_desc",needArg:true},
];
var SYSTEM_NAMES=SYSTEM_COMMANDS.map(function(x){return x.cmd;});




function tw(khoa){
if(typeof window !=="undefined"&&window.t)return window.t(khoa);
try{return require("./i18n/vi.json")[khoa]||khoa;}catch(e){return khoa;}
}



var knownSkills=[];
var knownPartners=[];
function setKnownPartners(agents,workflows){knownPartners=buildMenu([],agents,workflows).filter(function(x){return x.kind==="agent"||x.kind==="workflow";});}
function setKnownSkills(list){
knownSkills=[];
(list||[]).forEach(function(s){
var slug=(typeof s==="string")?s:(s&&s.slug);
if(slug)knownSkills.push(String(slug).toLowerCase());
});
}
function isKnownSkill(cmd){return knownSkills.indexOf(String(cmd||"").toLowerCase())!==-1;}


function parseSlash(text){
if(typeof text !=="string")return null;
var m=text.match(/^\/([a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/);
if(!m)return null;
return{cmd:m[1].toLowerCase(),arg:(m[2]||"").trim()};
}








var MID_RE= /(^|\s)\/([a-zA-Z0-9_-]+)(?=\s|$)/g;
function parseSlashAnywhere(text){
if(typeof text !=="string")return null;
var head=parseSlash(text);
if(head)return head;
var hit=null,m;
MID_RE.lastIndex=0;
while((m=MID_RE.exec(text))!==null){
if(isKnownSkill(m[2])||knownPartners.some(function(x){return x.cmd===m[2].toLowerCase();}))hit=m;
}
if(!hit)return null;
var start=hit.index + hit[1].length;
var sau=start + 1 + hit[2].length;
var don=function(x){return x.trim().replace(/\s{2,}/g," ");};








return{cmd:hit[2].toLowerCase(),
arg:don(text.slice(0,start)+ " " + text.slice(sau)),
argGiuTen:don(text.slice(0,start)+ hit[2]+ text.slice(sau)),
giuaCau:true};
}





function laCongSu(cmd){return knownPartners.some(function(x){return x.cmd===String(cmd||"").toLowerCase();});}
function vungLenh(text){
if(typeof text !=="string"||text.indexOf("/")===-1)return null;
var dau=text.match(/^\/([a-zA-Z0-9_-]+)(?=\s|$)/);
if(dau){
var c=dau[1].toLowerCase();
if(classify(c)!=="skill"||isKnownSkill(c)||laCongSu(c))return{start:0,end:1 + dau[1].length};
}
var hit=null,m;
MID_RE.lastIndex=0;
while((m=MID_RE.exec(text))!==null){
if(m.index===0&&!m[1]&&dau)continue;
if(isKnownSkill(m[2])||laCongSu(m[2]))hit=m;
}
if(!hit)return null;
var st=hit.index + hit[1].length;
return{start:st,end:st + 1 + hit[2].length};
}




function cotLenh(items){
var dai=0;
(items||[]).forEach(function(it){dai=Math.max(dai,String(it&&it.cmd||"").length + 1);});
return Math.max(7,Math.min(dai,18));
}


function nhomCua(it){return(it.kind==="session"||it.kind==="system")?"cmd":it.kind;}

function classify(cmd){
if(SESSION_COMMANDS.indexOf(cmd)!==-1)return "session";
return SYSTEM_NAMES.indexOf(cmd)!==-1?"system":"skill";
}

















function buildSkillInvocation(cmd,arg,giuaCau){
var than=String(arg||"").trim()||"/" + cmd;
var dan=giuaCau
?"Người dùng có nhắc tên skill này trong câu. Dùng nó nếu phù hợp, còn lại cứ làm đúng "
+ "yêu cầu bên dưới."
:"Hãy dùng skill này để làm việc dưới đây.";
if(!isKnownSkill(cmd)){
dan +=" Brain không có skill tên này thì cứ xử lý yêu cầu bên dưới như bình thường.";
}
return "[SKILL: " + cmd + "\n" + dan + "]\n\n" + than;
}

function route(text){
var p=parseSlashAnywhere(text);
if(!p)return{type:"passthrough"};
if(classify(p.cmd)==="session")return{type:"session",cmd:p.cmd};


if(classify(p.cmd)==="system"&&!p.giuaCau)return{type:"system",cmd:p.cmd,arg:p.arg};
var partner=knownPartners.find(function(x){return x.cmd===p.cmd;});
if(partner)return{type:partner.kind,slug:partner.slug,message:p.arg};
return{type:"skill",cmd:p.cmd,
message:buildSkillInvocation(p.cmd,p.argGiuTen||p.arg,!!p.giuaCau)};
}



function sessionItems(){
return[
{kind:"session",cmd:"new",name:tw("top.new_chat"),desc:tw("slash.new_desc")},
{kind:"session",cmd:"reset",name:tw("slash.reset_name"),desc:tw("slash.reset_desc")},
{kind:"session",cmd:"stop",name:tw("slash.stop_name"),desc:tw("slash.stop_desc")},
];
}

function systemItems(){
return SYSTEM_COMMANDS.map(function(x){


return{kind:"system",cmd:x.cmd,needArg:!!x.needArg,name:tw(x.nhan),desc:tw(x.mota)};
});
}

function buildMenu(skills,agents,workflows){
var out=sessionItems().concat(systemItems());
[["agent",agents],["workflow",workflows]].forEach(function(group){
(group[1]||[]).forEach(function(x){
if(!x.slug||(group[0]==="workflow"&&x.status !=="active"))return;
out.push({kind:group[0],slug:x.slug,cmd:group[0]+ "-" + x.slug,name:x.name||x.slug,group:x.group||"",desc:x.role||x.description||""});
});
});
(skills||[]).forEach(function(s){
if(!s||!s.slug)return;


if(classify(String(s.slug).toLowerCase())!=="skill")return;
out.push({kind:"skill",cmd:s.slug,name:s.name||s.slug,group:s.group||"",desc:s.description||""});
});
return out;
}

function normalizeSearch(value){
return String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"")
.replace(/[đĐ]/g,"d").toLowerCase().replace(/[-_]+/g," ").replace(/\s+/g," ").trim();
}
function filterItems(items,query){
var q=normalizeSearch(query),words=q.split(" ").filter(Boolean);
if(!q)return(items||[]).slice();
return(items||[]).map(function(it,index){
var name=normalizeSearch(it.name),cmd=normalizeSearch(it.cmd);
var extra=normalizeSearch([it.desc,it.group,it.kind].join(" "));
var all=name + " " + cmd + " " + extra;
if(!words.every(function(word){return all.indexOf(word)!==-1;}))return null;
var score=name===q||cmd===q?0:name.indexOf(q)===0||cmd.indexOf(q)===0?1:name.indexOf(q)>=0||cmd.indexOf(q)>=0?2:3;
return{item:it,score:score,index:index};
}).filter(Boolean).sort(function(a,b){return a.score - b.score||a.index - b.index;})
.map(function(x){return x.item;});
}



function tokenAtCaret(text,caret){
if(typeof text !=="string")return null;
var pos=(typeof caret==="number")?caret:text.length;
var m=text.slice(0,pos).match(/(^|\s)\/([\p{L}\p{M}0-9_-]*)$/u);
if(!m)return null;
var start=m.index + m[1].length;
return{start:start,query:m[2],atHead:start===0};
}

var api={
parseSlash:parseSlash,
parseSlashAnywhere:parseSlashAnywhere,
tokenAtCaret:tokenAtCaret,
setKnownSkills:setKnownSkills,
setKnownPartners:setKnownPartners,
SESSION_COMMANDS:SESSION_COMMANDS,
SYSTEM_COMMANDS:SYSTEM_NAMES,
classify:classify,
buildSkillInvocation:buildSkillInvocation,
route:route,
vungLenh:vungLenh,
cotLenh:cotLenh,
nhomCua:nhomCua,
buildMenu:buildMenu,
filterItems:filterItems,
normalizeSearch:normalizeSearch,
};

if(typeof window !=="undefined")window.JavisSlash=api;
if(typeof module !=="undefined"&&module.exports)module.exports=api;


if(typeof window !=="undefined"&&typeof document !=="undefined"){
var box=null,items=[],active=0,skillsCache=null,cacheBrain=null,agentsCache=[],workflowsCache=[],loadedAt=0,inputSeq=0;

function ensureBox(){
if(box)return box;
box=document.createElement("div");
box.id="slashMenu";
box.className="slash-menu";
box.style.display="none";
document.body.appendChild(box);
return box;
}

async function loadSkills(){
var brain=(typeof window.currentBrainPath==="function")?window.currentBrainPath():"brain";
if(skillsCache&&cacheBrain===brain&&Date.now()- loadedAt < 5000)return skillsCache;
try{
var results=await Promise.all(["skills","agents","workflows"].map(async function(kind){
try{var r=await fetch("/" + kind + "?brain=" + encodeURIComponent(brain));if(!r.ok)return{};return await r.json();}catch(e){return{};}
}));
var d=results[0];agentsCache=results[1].agents||[];workflowsCache=results[2].workflows||[];
api.setKnownPartners(agentsCache,workflowsCache);loadedAt=Date.now();
skillsCache=(d&&d.skills)||[];
}catch(e){skillsCache=[];}
cacheBrain=brain;

api.setKnownSkills(skillsCache);
try{if(api.syncHighlight)api.syncHighlight();}catch(e){}
return skillsCache;
}

function hide(){inputSeq++;if(box)box.style.display="none";items=[];active=0;}

function positionBox(input){

var anchor=input.closest(".hud-voice")||input;
var rect=anchor.getBoundingClientRect();
box.style.left=rect.left + "px";
box.style.width=rect.width + "px";
box.style.bottom=(window.innerHeight - rect.top + 6)+ "px";
}

function esc(s){
return String(s==null?"":s).replace(/[&<>"]/g,function(c){
return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];
});
}




function tenNhom(g){
if(g==="agent")return tw("ws.tab_agent");
if(g==="workflow")return tw("ws.tab_workflow");
if(g==="skill")return tw("slash.grp_skill");
return tw("slash.grp_cmd");
}
function rows(){return box.querySelectorAll(".slash-item");}
function renderList(){
box.innerHTML="";
box.style.setProperty("--slash-cmdw",api.cotLenh(items)+ "ch");
var coTieuDe=!(tok&&tok.query),nhomTruoc=null;
items.forEach(function(it,i){
var g=api.nhomCua(it);
if(coTieuDe&&g !==nhomTruoc){
var h=document.createElement("div");
h.className="slash-head";
h.textContent=tenNhom(g);
box.appendChild(h);
}
nhomTruoc=g;
var row=document.createElement("div");
row.className="slash-item" +(i===active?" active":"");
row.setAttribute("role","option");
row.innerHTML='<span class="slash-cmd">/' + esc(it.cmd)+ '</span>' +
'<span class="slash-text"><span class="slash-name">' + esc(it.name)+ '</span>' +
(it.desc?'<span class="slash-desc">' + esc(it.desc)+ '</span>':'')+ '</span>' +
(!coTieuDe&&g !=="cmd"?'<span class="slash-kind">' + esc(tenNhom(g))+ '</span>':'');
row.addEventListener("mousedown",function(e){e.preventDefault();choose(i);});
box.appendChild(row);
});
}

var tok=null;

function choose(i){
var it=items[i];
if(!it)return;
var input=document.getElementById("chatInput");
var t=tok;
hide();
if(it.kind !=="session"&&!(it.kind==="system"&&!it.needArg)){


var val=input.value;
var end=t?t.start + 1 + t.query.length:val.length;
var ins="/" + it.cmd + " ";
input.value=t?(val.slice(0,t.start)+ ins + val.slice(end)):ins;
var caret=(t?t.start:0)+ ins.length;
input.focus();
try{input.setSelectionRange(caret,caret);}catch(e){}
input.dispatchEvent(new Event("input"));
}else{

input.value="";
if(typeof window.JavisSend==="function")window.JavisSend("/" + it.cmd);
}
}

async function onInput(){
var input=document.getElementById("chatInput");

tok=api.tokenAtCaret(input.value,input.selectionStart);
if(!tok){hide();return;}
ensureBox();
var seq=++inputSeq;
var skills=await loadSkills();
if(seq !==inputSeq||!api.tokenAtCaret(input.value,input.selectionStart))return;


var all=tok.atHead?buildMenu(skills,agentsCache,workflowsCache):buildMenu(skills,agentsCache,workflowsCache).filter(function(x){return x.kind !=="session"&&x.kind !=="system";});
items=filterItems(all,tok.query);
active=0;
if(!items.length){hide();return;}
positionBox(input);
renderList();
box.style.display="block";
}

function onKeydown(e){
if(!box||box.style.display==="none")return;
if(e.key==="ArrowDown"){e.preventDefault();active=(active + 1)%items.length;renderList();rows()[active].scrollIntoView({block:"nearest"});}
else if(e.key==="ArrowUp"){e.preventDefault();active=(active - 1 + items.length)%items.length;renderList();rows()[active].scrollIntoView({block:"nearest"});}
else if(e.key==="Enter"||e.key==="Tab"){e.preventDefault();e.stopImmediatePropagation();choose(active);}
else if(e.key==="Escape"){e.preventDefault();hide();}
}







var hl=null,hlKey="",hlLoop=0;
var CHEP=["fontFamily","fontSize","fontWeight","fontStyle","lineHeight","letterSpacing","wordSpacing",
"textIndent","textTransform","paddingTop","paddingRight","paddingBottom","paddingLeft","tabSize"];
function syncHl(){
var input=document.getElementById("chatInput");
if(!input)return;
var v=input.value,r=api.vungLenh(v);
if(!r){
input.classList.remove("has-cmd");
if(hl)hl.hidden=true;
hlKey="";
if(hlLoop){cancelAnimationFrame(hlLoop);hlLoop=0;}
return;
}
if(!hl){
hl=document.createElement("div");
hl.className="ci-hl";
hl.setAttribute("aria-hidden","true");
input.parentNode.insertBefore(hl,input);
}else if(hl.nextSibling !==input){
input.parentNode.insertBefore(hl,input);
}
var key=v + "|" + input.scrollTop + "|" + input.clientWidth + "|" + input.clientHeight + "|" + input.offsetTop;
if(key !==hlKey||hl.hidden){
hlKey=key;
var cs=getComputedStyle(input);
CHEP.forEach(function(p){hl.style[p]=cs[p];});
hl.style.top=input.offsetTop + "px";
hl.style.left=input.offsetLeft + "px";
hl.style.width=input.clientWidth + "px";
hl.style.height=input.clientHeight + "px";
hl.innerHTML=esc(v.slice(0,r.start))+ '<mark class="ci-cmd">' + esc(v.slice(r.start,r.end))+ "</mark>" +
esc(v.slice(r.end))+ "\n";
hl.hidden=false;
hl.scrollTop=input.scrollTop;
input.classList.add("has-cmd");
}
if(hlLoop)cancelAnimationFrame(hlLoop);
hlLoop=requestAnimationFrame(function(){hlLoop=0;syncHl();});
}
api.syncHighlight=syncHl;

api._initMenu=function(){
var input=document.getElementById("chatInput");
if(!input)return;
input.addEventListener("input",onInput);
input.addEventListener("input",syncHl);
input.addEventListener("scroll",syncHl);



input.addEventListener("keydown",onKeydown);
input.addEventListener("blur",function(){setTimeout(hide,120);});



loadSkills().catch(function(){});
};


if(document.getElementById("chatInput")){
api._initMenu();
}else{
document.addEventListener("DOMContentLoaded",api._initMenu);
}
}
})();
