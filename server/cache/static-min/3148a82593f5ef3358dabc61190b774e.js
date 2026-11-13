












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

var CAP_CHOICES=[0,2,4,6,10,20];

function budgetLine(b){
var x=b||{};
if(x.cap==null)return tw("lessons.budget_unlimited",{used:x.used||0});
return tw("lessons.budget_line",{used:x.used||0,cap:x.cap,reserved:x.reserved==null?2:x.reserved});
}


function partHtml(view,opts){
var o=opts||{},v=view||{};
var p=(v.parts&&v.parts.lessons)||null;
if(!p||p.error){
return p&&p.error?'<div class="pulse-sub">' + esc(tw("lessons.title"))+ '</div><div class="pulse-line pulse-err">' +
esc(tw("lessons.error_load"))+ "</div>":"";
}
var dis=o.busy?" disabled":"";
var b=p.budget||{};
var cur=b.cap==null?"unlimited":String(b.cap);
var choices=CAP_CHOICES.slice();
if(b.cap !=null&&choices.indexOf(Number(b.cap))< 0)choices.push(Number(b.cap));
choices.sort(function(x,y){return x - y;});
var html='<div class="lessons-part" data-slug="' + esc(p.slug||"")+ '" data-agent="' + esc(p.agent_key||"")+
'"><div class="pulse-sub">' + esc(tw("lessons.title"))+ infoBtn()+ "</div>" +
infoBody('<div class="pulse-line pulse-note">' + esc(tw("lessons.budget_note"))+ "</div>")+
'<div class="pulse-line">' + esc(budgetLine(b))+ "</div>" +
'<label class="lessons-budget"><span>' + esc(tw("lessons.budget_label"))+ '</span><select class="lessons-budget-sel" data-prev="' + esc(cur)+ '"' +
dis + ">" + choices.map(function(n){
return '<option value="' + n + '"' +(String(n)===cur?" selected":"")+ ">" + esc(String(n))+ "</option>";
}).join("")+ '<option value="unlimited"' +(cur==="unlimited"?" selected":"")+ ">" +
esc(tw("lessons.unlimited"))+ "</option></select></label>";
if(o.err)html +='<div class="pulse-line pulse-err" role="alert">' + esc(tw("lessons.error",{e:o.err}))+ "</div>";
else if(o.msg)html +='<div class="pulse-line pulse-ok" role="status">' + esc(o.msg)+ "</div>";
return html + "</div>";
}



function capHtml(view,opts){
var o=opts||{},v=view||{};
var p=(v.parts&&v.parts.lessons)||null;
if(!p||p.error)return "";
var b=p.budget||{};
var cur=b.cap==null?"unlimited":String(b.cap);
var choices=CAP_CHOICES.slice();
if(b.cap !=null&&choices.indexOf(Number(b.cap))< 0)choices.push(Number(b.cap));
choices.sort(function(x,y){return x - y;});
var html='<div class="lessons-part lessons-cap" data-compact="1" data-slug="' + esc(p.slug||"")+ '">' +
'<label class="lessons-budget"><span>' + esc(tw("lessons.cap_before"))+ '</span><select class="lessons-budget-sel" ' +
'data-prev="' + esc(cur)+ '">' + choices.map(function(n){
return '<option value="' + n + '"' +(String(n)===cur?" selected":"")+ ">" + esc(String(n))+ "</option>";
}).join("")+ '<option value="unlimited"' +(cur==="unlimited"?" selected":"")+ ">" +
esc(tw("lessons.cap_unlimited"))+ '</option></select><span>' + esc(tw("lessons.cap_after"))+ "</span></label>" +
'<div class="pulse-line pulse-note">' + esc(tw("lessons.cap_today",{used:b.used||0}))+ "</div>";
if(o.err)html +='<div class="pulse-line pulse-err" role="alert">' + esc(tw("lessons.error",{e:o.err}))+ "</div>";
else if(o.msg)html +='<div class="pulse-line pulse-ok" role="status">' + esc(o.msg)+ "</div>";
return html + "</div>";
}

function brainName(){
try{return(window.JavisSessions&&window.JavisSessions.brain())||"brain";}catch(e){return "brain";}
}


function post(url,body){
return fetch(url,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},
body:JSON.stringify(body||{})}).then(function(r){
return r.json().then(function(j){return{code:r.status,j:j};},function(){return{code:r.status,j:{}};});
});
}


function actionRequest(slug,brain,value){
return{url:"/agents/" + encodeURIComponent(slug)+ "/budget?brain=" + encodeURIComponent(brain||"brain"),
body:{daily_calls:value==="unlimited"?"unlimited":Number(value)}};
}

function redraw(box,view,o){
if(box.getAttribute&&box.getAttribute("data-compact")==="1"){box.outerHTML=capHtml(view,o);return;}
var part=box.closest?box.closest(".pulse-part"):null;
(part||box.parentNode||box).innerHTML=partHtml(view,o);
}

function setBudget(box,sel){
var slug=box.getAttribute("data-slug");
if(!slug)return;
var req=actionRequest(slug,brainName(),sel.value);
post(req.url,req.body).then(function(res){
if(res.code !==200||!res.j||res.j.ok !==true)throw res.j;
var lv=res.j.view&&res.j.view.name==="lessons"?res.j.view:null;
if(lv)redraw(box,{parts:{lessons:lv}},{msg:tw("lessons.done")});
}).catch(function(e){

sel.value=sel.getAttribute("data-prev");
var note=box.querySelector(".lessons-note");
if(!note){
note=document.createElement("div");
note.className="pulse-line pulse-err lessons-note";
note.setAttribute("role","alert");
box.appendChild(note);
}
note.textContent=tw("lessons.error",{e:(e&&e.error)||tw("lessons.error_generic")});
});
}

if(typeof document !=="undefined"&&document.addEventListener){
document.addEventListener("change",function(ev){
var s=ev.target;
if(!s||!s.classList||!s.classList.contains("lessons-budget-sel"))return;
var box=s.closest(".lessons-part");
if(box)setBudget(box,s);
});
}

var part={name:"lessons",render:function(view){return partHtml(view,{});},
compact:function(view){return capHtml(view,{});}};
if(typeof window !=="undefined"){
window.JavisPulseParts=window.JavisPulseParts||[];
if(!window.JavisPulseParts.some(function(x){return x&&x.name==="lessons";}))window.JavisPulseParts.push(part);
}
var apiOut={partHtml:partHtml,capHtml:capHtml,budgetLine:budgetLine,actionRequest:actionRequest,part:part};
if(typeof module !=="undefined"&&module.exports)module.exports=apiOut;
})();
