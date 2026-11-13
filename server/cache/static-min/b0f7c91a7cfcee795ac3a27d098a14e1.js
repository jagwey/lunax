















(function(){
"use strict";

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

function infoBtn(){var J=typeof window !=="undefined"&&window.JavisInfo;return J?J.btn(tw("info.more")):"";}
function infoBody(html){
var J=typeof window !=="undefined"&&window.JavisInfo;
return J?J.body(html):'<div class="info-body">' + html + "</div>";
}


function brain(){
try{
if(typeof window !=="undefined"&&window.JavisSessions&&window.JavisSessions.brain)return window.JavisSessions.brain();
return(window.currentBrainPath&&window.currentBrainPath())||"brain";
}catch(e){return "brain";}
}



function toggleNoteKey(agent,session){
if(!agent||agent.status==="missing")return "resonance.a1_missing";
if(agent.status==="retired")return "resonance.a1_retired";
if(!agent.enabled)return "resonance.a1_off_note";
if(session==="needs_new_session")return "resonance.a1_needs_new_session";
return "resonance.a1_on_note";
}

function sub(text,cls){return '<div class="rsa-sub' +(cls?" " + cls:"")+ '">' + esc(text)+ "</div>";}



function supportHtml(support){
var s=support||{};
if(s.goal===false)return '<div class="rsa-warn">' + esc(tw("resonance.a1_engine_no_goal"))+ "</div>";

if(s.submit_tool)return '<div class="rsa-sub">' + esc(tw("resonance.a4_engine_submit"))+ "</div>";
return "";
}



function stateKey(row){
var r=row||{};
if(r.status==="missing")return "resonance.t0_state_missing";
if(r.status==="retired")return "resonance.t0_state_retired";
return r.enabled&&r.status==="active"?"resonance.t0_state_on":"resonance.t0_state_off";
}



function rowToggleHtml(row,opts){
if(!row||!row.slug)return "";
var o=opts||{};
var label=o.saving?tw("resonance.t0_saving"):tw(stateKey(row));
if(row.status==="missing"||row.status==="retired"){
return '<button type="button" class="ws-rs ws-rs-confirm" data-rs-open="' + esc(row.slug)+ '">' +
'<span class="ws-rs-text">' + esc(label)+ "</span></button>";
}
var on=!!row.enabled&&row.status==="active";


var aria=tw(stateKey(row))+ " · " + tw("resonance.t0_toggle_aria",{name:row.name||row.slug});


return '<label class="ws-rs ws-auto' +(on?" is-on":"")+(o.saving?" is-saving":"")+ '" title="' + esc(aria)+ '">' +
'<span class="ws-rs-text">' + esc(o.saving?label:tw("resonance.auto_label"))+ "</span>" +
'<span class="toggle toggle-sm"><input type="checkbox" class="ws-rs-toggle" data-rs="' + esc(row.slug)+ '"' +
' role="switch" aria-checked="' +(on?"true":"false")+ '" aria-label="' + esc(aria)+ '"' +(on?" checked":"")+
(o.saving||o.locked?" disabled":"")+ "><span></span></span></label>";
}




function missingByPack(rows){
var by={},order=[];
(rows||[]).forEach(function(r){
if(!r||r.status !=="missing"||!r.pack)return;
if(!by[r.pack]){by[r.pack]={pack:r.pack,name:r.pack_name||r.pack,n:0};order.push(r.pack);}
by[r.pack].n +=1;
});
return order.map(function(k){return by[k];}).filter(function(g){return g.n >=2;});
}




function packConfirmHtml(groups,saving){
var sv=saving||{};
return(groups||[]).map(function(g){
var busy=!!sv[g.pack];
return '<div class="ws-tag-note ws-pack-confirm" role="status">' +
'<span class="ws-pack-confirm-text">' + esc(tw("resonance.pack_confirm_text",{n:g.n,pack:g.name}))+
infoBtn()+ "</span>" + infoBody(sub(tw("resonance.pack_confirm_info")))+
'<button type="button" class="ws-btn primary ws-pack-confirm-btn" data-pack-confirm="' + esc(g.pack)+ '"' +
(busy?" disabled":"")+ ">" + esc(tw(busy?"resonance.t0_saving":"resonance.pack_confirm_btn"))+
"</button></div>";
}).join("");
}


function offConfirmText(row){
var n=Number((row||{}).goals_open||0);
if(!row||!row.enabled||n <=0)return "";
return tw("resonance.t0_off_confirm",{name:row.name||row.slug,n:n});
}






function panelHtml(row,session,goals,all){
var r=row||{status:"unregistered",enabled:false};
var on=!!r.enabled&&r.status==="active";




var html='<div class="rsa-head"><span class="rsa-title">' + esc(tw("resonance.a1_title"))+ infoBtn()+ "</span>" +
'<span class="rsa-state">' + esc(tw(stateKey(r)))+ "</span></div>";
var sup=supportHtml(r.support);
var supWarn=sup.indexOf("rsa-warn")>=0;
var noChat=!supWarn&&(r.support||{}).chat_output===false;
var nk=toggleNoteKey(r.status==="unregistered"?{status:"active",enabled:false}:r,session);
html +=infoBody(sub(tw("resonance.auto_desc"),"rsa-desc")+ sub(tw("resonance.t0_where"))+
sub(tw("resonance.auto_not_full"),"rsa-note")+ sub(tw(nk),"rsa-note")+
(noChat?sub(tw("resonance.a1_engine_no_chat_output")):supWarn?"":sup)+
(on?sub(tw("resonance.verify_note"),"rsa-note rsa-verify"):""));
if(on&&session==="needs_new_session"){
html +='<button type="button" class="ws-btn rsa-new-session">' + esc(tw("resonance.a1_open_new"))+ "</button>";
}
if(r.status==="missing"){
html +='<div class="rsa-acts"><button type="button" class="ws-btn rsa-confirm" data-same="1">' +
esc(tw("resonance.a1_confirm_same"))+ '</button><button type="button" class="ws-btn rsa-confirm" data-same="0">' +
esc(tw("resonance.a1_confirm_new"))+ "</button></div>";
}
if(supWarn)html +=sup;
var list=(goals||[]).filter(function(g){return g&&g.goal_id;});

if(list.length)html +='<div class="rsa-goals-title">' + esc(tw("resonance.a1_goals_title"))+ "</div>";
list.forEach(function(g){
html +='<div class="rs-card rsa-card" data-goal="' + esc(g.goal_id)+ '"></div>';
});
return html;
}







function settingsHtml(data,unassigned){
var d=data||{};
var agents=d.agents||[];

var html="";
var nOn=agents.filter(function(a){return a&&a.enabled&&a.status==="active";}).length;
html +=agents.length
?'<div class="opt-sub rsa-summary">' + esc(tw("resonance.t0_settings_summary",{n:nOn}))+ infoBtn()+ "</div>"
:'<div class="opt-sub">' + esc(tw("resonance.a1_settings_empty"))+ infoBtn()+ "</div>";
html +=infoBody('<div class="opt-sub">' + esc(tw("resonance.a1_settings_desc"))+ "</div>");
if(agents.length){
html +='<button type="button" class="ws-btn rsa-goto-ws">' + esc(tw("resonance.t0_settings_manage"))+ "</button>";
}
agents.forEach(function(a){
if(!a||a.status !=="missing")return;
html +='<div class="opt-sub rsa-warn">' + esc(a.name||a.slug)+ " " + esc(tw("resonance.a1_missing_short"))+
(a.goals_open?" · " + esc(tw("resonance.a1_goals_open",{n:a.goals_open})):"")+ "</div>";
});
(d.orphans||[]).forEach(function(o){
html +='<div class="opt-sub rsa-warn">' + esc(tw("resonance.a1_orphan",{slug:o.slug,n:o.goals_open||0}))+ "</div>";
});
var wait=(unassigned||[]).filter(function(g){return g&&g.goal_id;});
if(wait.length){
var live=agents.filter(function(a){return a.status==="active"&&a.agent_key;});
html +='<div class="popover-label rsa-wait-title">' + esc(tw("resonance.a1_unassigned_title"))+ infoBtn()+ "</div>" +
infoBody('<div class="opt-sub">' + esc(tw("resonance.a1_unassigned_desc"))+ "</div>");
wait.forEach(function(g){
html +='<div class="rsa-wait" data-goal="' + esc(g.goal_id)+ '" data-rev="' + esc(g.revision)+ '">' +
'<div class="rsa-wait-text">' + esc(g.understanding||g.goal_id)+ "</div>" +
'<select class="rsa-assign-pick"><option value="">' + esc(tw("resonance.a1_pick_agent"))+ "</option>" +
live.map(function(a){return '<option value="' + esc(a.agent_key)+ '">' + esc(a.name||a.slug)+ "</option>";}).join("")+
'</select><button type="button" class="ws-btn rsa-assign">' + esc(tw("resonance.a1_assign"))+ "</button></div>";
});
}
if(d.legacy_brain_switch)html +='<div class="opt-sub rsa-sub">' + esc(tw("resonance.a1_legacy_note"))+ "</div>";
return html;
}



function getJson(url){
return fetch(url,{credentials:"same-origin"}).then(function(r){
return r.json().then(function(j){return{code:r.status,j:j};});
});
}

function postJson(url,body){
return fetch(url,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},
body:JSON.stringify(body||{})}).then(function(r){
return r.json().then(function(j){return{code:r.status,j:j};});
});
}

function q(s){return encodeURIComponent(s);}

var S={host:null,slug:"",sessionId:"",onNewSession:null,ticket:0};


function currentSession(){
try{
var cur=window.JavisSessions&&window.JavisSessions.current&&window.JavisSessions.current();
if(cur)return String(cur);
}catch(e){}
return S.sessionId;
}



function mount(host,opts){
if(!host)return Promise.resolve();
var o=opts||{};
S.host=host;S.slug=String(o.slug||"");S.onNewSession=o.onNewSession||null;
S.sessionId=String(o.sessionId||"");
return refresh();
}



function refresh(){
var host=S.host;
if(!host||!S.slug)return Promise.resolve();
var t=++S.ticket;
var sid=currentSession();
S.lastSid=sid;
return getJson("/resonance/agents?brain=" + q(brain())+ "&slug=" + q(S.slug)+
(sid?"&session_id=" + q(sid):"")).then(function(res){
if(t !==S.ticket)return;
var session=(res.j&&res.j.session)||null;
var row=((res.j&&res.j.agents)||[]).filter(function(a){return a.slug===S.slug;})[0]||null;
var key=row&&row.agent_key;
var goalsP=key?getJson("/resonance/goals?brain=" + q(brain())+ "&agent_key=" + q(key))
:Promise.resolve({j:{goals:[]}});
return goalsP.then(function(gr){
if(t !==S.ticket)return;
var goals=(gr.j&&gr.j.goals)||[];
host.innerHTML=panelHtml(row,session,goals,(res.j&&res.j.agents)||[]);
wire(host,row);
if(window.JavisResonance){
goals.forEach(function(g){
var el=host.querySelector('.rsa-card[data-goal="' + g.goal_id + '"]');
if(el){el._goal=g;el.innerHTML=window.JavisResonance.viewHtml(g);}
});
}
});
}).catch(function(){
if(t===S.ticket)host.innerHTML='<div class="rsa-sub">' + esc(tw("resonance.unavailable"))+ "</div>";
});
}




function toggleAgent(slug,enabled){
function done(out){
try{window.dispatchEvent(new CustomEvent("javis:resonance-agents-changed"));}catch(e){}
return out;
}
return postJson("/resonance/agents/toggle?brain=" + q(brain()),{slug:slug,enabled:!!enabled})
.then(function(res){
if(res.code===200&&res.j&&res.j.ok)return done({ok:true,error:""});
return done({ok:false,error:String((res.j&&res.j.error)||tw("resonance.failed"))});
},function(){return done({ok:false,error:tw("resonance.failed")});});
}



function confirmPack(packId){
function done(out){
try{window.dispatchEvent(new CustomEvent("javis:resonance-agents-changed"));}catch(e){}
return out;
}
return postJson("/resonance/agents/confirm?brain=" + q(brain()),{pack:packId,same:true})
.then(function(res){
if(res.code===200&&res.j&&res.j.ok)return done({ok:true,error:"",confirmed:Number(res.j.confirmed)||0});
return done({ok:false,error:String((res.j&&res.j.error)||tw("resonance.failed"))});
},function(){return done({ok:false,error:tw("resonance.failed")});});
}

function wire(host,row){
var nb=host.querySelector(".rsa-new-session");
if(nb)nb.addEventListener("click",function(){

if(S.onNewSession)Promise.resolve(S.onNewSession()).then(function(){refresh();});
});
host.querySelectorAll(".rsa-confirm").forEach(function(b){
b.addEventListener("click",function(){
if(!row||!row.agent_key)return;
var same=b.getAttribute("data-same")==="1";
if(!same&&!window.confirm(tw("resonance.a1_confirm_new_q")))return;

postJson("/resonance/agents/confirm?brain=" + q(brain()),{agent_key:row.agent_key,same:same})
.then(function(){
try{window.dispatchEvent(new CustomEvent("javis:resonance-agents-changed"));}catch(e){}
refresh();
},function(){refresh();});
});
});
}


function settingsInit(){
var block=document.getElementById("resonanceBlock");
var host=document.getElementById("resonanceAgents");
if(!block||!host)return;
var busy=false;
function sync(){
if(busy)return;
busy=true;
var b=q(brain());
getJson("/resonance/agents?brain=" + b).then(function(res){
var data=res.j||{};
var p=data.unassigned?getJson("/resonance/goals?brain=" + b + "&unassigned=1"):Promise.resolve({j:{goals:[]}});
return p.then(function(gr){host.innerHTML=settingsHtml(data,(gr.j&&gr.j.goals)||[]);});
}).catch(function(){}).then(function(){busy=false;});
}
host.addEventListener("click",function(ev){

var go=ev.target&&ev.target.closest&&ev.target.closest(".rsa-goto-ws");

if(go){
try{
if(window.JavisWorkspace&&window.JavisWorkspace.openTab)window.JavisWorkspace.openTab("agent");
else window.JavisNav.go("workspace");
}catch(e){}
return;
}
var btn=ev.target&&ev.target.closest&&ev.target.closest(".rsa-assign");
if(!btn)return;
var row=btn.closest(".rsa-wait");
var pick=row&&row.querySelector(".rsa-assign-pick");
if(!pick||!pick.value)return;
btn.disabled=true;
postJson("/goals/" + q(row.getAttribute("data-goal"))+ "/assign?brain=" + q(brain()),
{agent_key:pick.value,expected_revision:Number(row.getAttribute("data-rev"))||0})
.then(function(res){
if(res.code !==200)row.insertAdjacentHTML("beforeend",'<div class="rsa-warn">' + esc((res.j&&res.j.error)||tw("resonance.failed"))+ "</div>");
sync();
}).catch(sync);
});
block.addEventListener("mouseenter",sync);
block.addEventListener("focusin",function(ev){if(!host.contains(ev.target))sync();});

window.addEventListener("javis:resonance-agents-changed",sync);
sync();
}

if(typeof document !=="undefined"&&document.addEventListener){
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",settingsInit);
else settingsInit();
}

if(typeof window !=="undefined"&&window.addEventListener){
window.addEventListener("javis:sessions-changed",function(){
if(S.host&&S.host.isConnected&&currentSession()!==S.lastSid)refresh();
});

window.addEventListener("javis:resonance-agents-changed",function(){
if(S.host&&S.host.isConnected)refresh();
});
}

var api={mount:mount,refresh:refresh,panelHtml:panelHtml,
rowToggleHtml:rowToggleHtml,stateKey:stateKey,offConfirmText:offConfirmText,toggleAgent:toggleAgent,
missingByPack:missingByPack,packConfirmHtml:packConfirmHtml,confirmPack:confirmPack,
settingsHtml:settingsHtml,toggleNoteKey:toggleNoteKey,supportHtml:supportHtml};
if(typeof window !=="undefined")window.JavisResonanceAgent=api;
if(typeof module !=="undefined"&&module.exports)module.exports=api;
})();
