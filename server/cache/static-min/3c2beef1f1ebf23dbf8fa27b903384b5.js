


















(function(){
"use strict";



var TRAN=50;




function tw(khoa,bien){
if(typeof window !=="undefined"&&window.t)return window.t(khoa,bien);
try{
var s=require("./i18n/vi.json")[khoa]||khoa;
return String(s).replace(/\{(\w+)\}/g,function(m,ten){
return(bien&&bien[ten]!=null)?String(bien[ten]):m;
});
}catch(e){return khoa;}
}

function esc(t){
return String(t==null?"":t)
.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
.replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}




var LOAI=[
[/^(bash|shell|run_shell_command|command_execution|local_shell_call|run_terminal_command|run_command|exec)$/,"app.step_v_run"],
[/^(read|read_file|view|view_file|notebookread|read_many_files|cat)$/,"app.step_v_read"],
[/^(write|write_file|create_file|write_to_file)$/,"app.step_v_write"],
[/^(edit|multiedit|notebookedit|str_replace|str_replace_editor|apply_patch|edit_file|replace|patch)$/,"app.step_v_edit"],
[/^(grep|search_file_content|grep_search|codebase_search)$/,"app.step_v_grep"],
[/^(glob|ls|list_directory|list_dir|find|find_by_name)$/,"app.step_v_find"],
[/^(webfetch|web_fetch|fetch|read_url_content|fetch_url)$/,"app.step_v_web"],
[/^(websearch|web_search|web_search_call|google_search|search_web)$/,"app.step_v_search"],
[/^(task|agent)$/,"app.step_v_agent"],
[/^(todowrite|todo_write|update_plan|todo_list|javis_plan|taskcreate|taskupdate)$/,"app.step_v_todo"],
[/^(skill|javis_use_skill)$/,"app.step_v_skill"]
];
function loaiCongCu(ten){
var t=String(ten||"").toLowerCase().trim();
for(var i=0;i < LOAI.length;i++)if(LOAI[i][0].test(t))return LOAI[i][1];
return "";
}

function tenGon(ten){
var t=String(ten||"").trim();
var m=t.match(/^mcp__[^_]+(?:_[^_]+)*?__(.+)$/);
return m?m[1]:t;
}







function nhanBuoc(ev){
var ten=String((ev&&ev.tool)||"").trim();
var ct=String((ev&&ev.detail)||"").replace(/\s+/g," ").trim();
var loai=loaiCongCu(tenGon(ten));
if(ct)return(loai?tw(loai):tenGon(ten)||tw("app.step_unknown"))+ ": " + ct;
if(loai)return tw(loai);
var noi=String((ev&&ev.content)||"").replace(/^[^\p{L}\p{N}]+/u,"").trim();
if(noi)return noi;
return ten||tw("app.step_unknown");
}

function chuanHoa(st){
var ds=(st&&Array.isArray(st.ds))?st.ds:[];
var so=(st&&typeof st.so==="number"&&isFinite(st.so))?st.so:ds.length;
var out={ds:ds,so:so};
if(st&&Array.isArray(st.plan)&&st.plan.length)out.plan=st.plan;
return out;
}






var PLAN_MAX=30;
var PLAN_ST={pending:"pending",active:"active",done:"done",
in_progress:"active",inprogress:"active",completed:"done",complete:"done"};
function planSt(v,dflt){
return PLAN_ST[String(v||"").toLowerCase()]||dflt;
}

function applyPlan(plan,op){
var cur=Array.isArray(plan)?plan:[];
if(!op||typeof op !=="object")return cur;
if(op.op==="set"&&Array.isArray(op.items)){
return op.items.slice(0,PLAN_MAX).map(function(x,i){
return{id:String(i + 1),text:String((x&&x.text)||""),st:planSt(x&&x.status,"pending")};
}).filter(function(x){return x.text;});
}
if(op.op==="add"&&op.text){
if(cur.length >=PLAN_MAX)return cur;

return cur.concat([{id:"",text:String(op.text),st:"pending",waiting:true}]);
}
if(op.op==="update"&&op.id !=null){
var id=String(op.id),hit=false;
var next=[];
cur.forEach(function(x){
if(x.id !==id){next.push(x);return;}
hit=true;
if(op.status==="deleted")return;
next.push({id:x.id,text:op.text?String(op.text):x.text,
st:planSt(op.status,x.st)});
});

return hit?next:cur;
}
return cur;
}


function planResult(plan,content){
var cur=Array.isArray(plan)?plan:[];
var m=String(content||"").match(/task\s*#\s*(\w+)/i);
if(!m)return cur;
for(var i=0;i < cur.length;i++){
if(cur[i].waiting){
var next=cur.slice();
next[i]={id:m[1],text:cur[i].text,st:cur[i].st};
return next;
}
}
return cur;
}


function planSummary(plan){
var ds=Array.isArray(plan)?plan:[];
var done=0,now="",next="";
ds.forEach(function(x){
if(x.st==="done")done++;
else if(x.st==="active"&&!now)now=x.text;
else if(!next)next=x.text;
});
return{n:ds.length,done:done,now:now||next};
}


function planLine(st){
var p=chuanHoa(st).plan;
if(!p)return "";
var s=planSummary(p);
var head=tw("app.plan_progress",{done:s.done,n:s.n});
return s.now&&s.done < s.n?head + ": " + s.now:head;
}




function nhan(st,ev){
var cu=chuanHoa(st);
var loai=ev&&ev.type;
var plan=cu.plan;
if(loai==="tool_call"){
var ds=cu.ds.concat([{tool:String((ev&&ev.tool)||""),label:nhanBuoc(ev),xong:false}]);
if(ds.length > TRAN)ds=ds.slice(ds.length - TRAN);
if(ev&&ev.plan)plan=applyPlan(plan,ev.plan);
return withPlan({ds:ds,so:cu.so + 1},plan);
}
if(loai==="tool_result"){
if(plan)plan=planResult(plan,ev&&ev.content);


for(var i=cu.ds.length - 1;i >=0;i--){
if(!cu.ds[i].xong){
var ds2=cu.ds.slice();
ds2[i]={tool:cu.ds[i].tool,label:cu.ds[i].label,xong:true};
return withPlan({ds:ds2,so:cu.so},plan);
}
}
return withPlan({ds:cu.ds,so:cu.so},plan);
}
return cu;
}

function withPlan(st,plan){
if(Array.isArray(plan)&&plan.length)st.plan=plan;
return st;
}



function tomTat(st){
var cu=chuanHoa(st);
return{hien:cu.ds.length > 0,so:cu.so,nhan:tw("app.steps_done",{n:cu.so})};
}

function icon(name){
return(typeof ic==="function")?ic(name):"";
}


function planHtml(plan,running){
var s=planSummary(plan);
var rows=plan.map(function(x){
var cls="plan-item plan-" + x.st +(running&&x.st==="active"?" plan-live":"");
var ico=x.st==="done"?"circle-check":x.st==="active"?"circle-dot":"circle";
return '<li class="' + cls + '">' + icon(ico)+ '<span class="plan-text">' + esc(x.text)+ "</span></li>";
}).join("");
return '<div class="plan-head">' + icon("list-checks")+ "<span>" +
esc(tw("app.plan_progress",{done:s.done,n:s.n}))+ "</span></div>" +
'<ul class="plan-list">' + rows + "</ul>";
}

function chevron(){
return(typeof ic==="function")?ic("chevron-down"):"›";
}

function taoKhoi(){
var el=document.createElement("div");
el.className="msg msg-steps steps-fold";
el.innerHTML=
'<button class="steps-sum" type="button">' + chevron()+
'<span class="steps-sum-text"></span><span class="steps-sum-now"></span></button>' +
'<div class="steps-plan" hidden></div>' +
'<div class="steps-list"></div>';
var nut=el.querySelector(".steps-sum");
if(nut){
nut.setAttribute("aria-label",tw("app.steps_toggle"));
nut.addEventListener("click",function(){
el.classList.toggle("steps-fold");

el._moTay=!el.classList.contains("steps-fold");
if(nut.setAttribute)nut.setAttribute("aria-expanded",el._moTay?"true":"false");
});
nut.setAttribute("aria-expanded","false");
}
return el;
}



function ve(el,st,dangChay){
if(!el)el=taoKhoi();

el._st=st;el._dangChay=!!dangChay;
var cu=chuanHoa(st);
var txt=el.querySelector(".steps-sum-text");
if(txt)txt.textContent=dangChay?tw("app.steps_running_n",{n:cu.so}):tomTat(cu).nhan;
var now=el.querySelector(".steps-sum-now");
if(now){
var cuoi=cu.ds.length?cu.ds[cu.ds.length - 1]:null;
now.textContent=(dangChay&&cuoi)?cuoi.label:"";
}
var pl=el.querySelector(".steps-plan");
if(pl){
if(cu.plan){pl.innerHTML=planHtml(cu.plan,!!dangChay);pl.hidden=false;}
else{pl.innerHTML="";pl.hidden=true;}
}
var ds=el.querySelector(".steps-list");
if(ds){
ds.innerHTML=cu.ds.map(function(b,i){
var song=dangChay&&i===cu.ds.length - 1&&!b.xong;
return '<div class="step' +(song?" step-live":"")+(b.xong?" step-done":"")+
'" title="' + esc(b.label)+ '">' + esc(b.label)+ "</div>";
}).join("");
}
el.classList.toggle("steps-fold",el._moTay !==true);
return el;
}

var API={nhan:nhan,tomTat:tomTat,taoKhoi:taoKhoi,ve:ve,nhanDong:nhanBuoc,TRAN:TRAN,
applyPlan:applyPlan,planResult:planResult,planSummary:planSummary,planLine:planLine,
planHtml:planHtml};
if(typeof window !=="undefined")window.JavisSteps=API;



if(typeof window !=="undefined"&&window.addEventListener){
window.addEventListener("javis:i18n",function(){
var ds=document.querySelectorAll(".msg-steps");
for(var i=0;i < ds.length;i++){
if(ds[i]._st){try{ve(ds[i],ds[i]._st,ds[i]._dangChay);}catch(e){}}
}
});
}
if(typeof module !=="undefined"&&module.exports)module.exports=API;




if(typeof document==="undefined"||typeof window==="undefined"||typeof fetch !=="function"||
typeof document.addEventListener !=="function")return;
var planTool={enabled:true,loaded:false};
function loadPlanTool(){
if(planTool.loaded)return;
planTool.loaded=true;
fetch("/chat/plan",{credentials:"same-origin"}).then(function(r){return r.ok?r.json():null;})
.then(function(d){if(d&&d.enabled===false)planTool.enabled=false;}).catch(function(){});
}
function setPlanTool(on){
var fd=new FormData();
fd.append("section","chat");
fd.append("data",JSON.stringify({plan_tool:!!on}));
return fetch("/settings",{method:"POST",body:fd,credentials:"same-origin"})
.then(function(r){return r.json();})
.then(function(d){if(d&&d.ok !==false)planTool.enabled=!!on;})
.catch(function(){});
}
function registerPlanMenu(){
if(!window.JavisComposerMenu||!window.JavisComposerMenu.register)return false;
loadPlanTool();
window.JavisComposerMenu.register({
id:"plan-tool",order:91,label:"app.plan_menu",
icon:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 5h8M13 12h8M13 19h8M3 17l2 2 4-4M3 7l2 2 4-4"/></svg>',
hint:function(){return tw(planTool.enabled?"app.plan_menu_on":"app.plan_menu_off");},
run:function(){setPlanTool(!planTool.enabled);},
});
return true;
}
if(!registerPlanMenu())document.addEventListener("DOMContentLoaded",registerPlanMenu);
})();
