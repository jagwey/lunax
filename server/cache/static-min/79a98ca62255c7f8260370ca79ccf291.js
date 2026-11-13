


















(function(){
"use strict";

function tw(key,vars){
var s=(typeof window !=="undefined"&&window.t)?window.t(key,vars):key;
if(vars){
s=String(s).replace(/\{(\w+)\}/g,function(m,name){
return Object.prototype.hasOwnProperty.call(vars,name)?String(vars[name]):m;
});
}
return s;
}



function addToConnCount(key,n){
var cnt=document.getElementById("connCount");
if(!cnt)return 0;
cnt.setAttribute("data-" + key,String(n));
var total=0;
for(var i=0;i < cnt.attributes.length;i++){
if(cnt.attributes[i].name.indexOf("data-")===0)total +=parseInt(cnt.attributes[i].value,10)||0;
}
cnt.textContent=tw("cs.cn_account_n",{so:total});
return total;
}
function esc(t){
return String(t==null?"":t).replace(/[&<>"']/g,function(c){
return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
});
}
var ic=function(n){return(typeof window !=="undefined"&&window.ic)?window.ic(n):"";};
function infoBtn(){var J=typeof window !=="undefined"&&window.JavisInfo;return J?J.btn(tw("info.more")):"";}
function infoBody(html){
var J=typeof window !=="undefined"&&window.JavisInfo;
return J?J.body(html):'<div class="info-body">' + html + "</div>";
}
function icon(name){
return typeof window !=="undefined"&&typeof window.ic==="function"?window.ic(name):"";
}

var GUIDE={full:["31-messenger.md","31-messenger.md"],steps:["31-messenger-tung-buoc.md","31-messenger-step-by-step.md"]};
function guideUrl(which){
var vi=typeof window !=="undefined"&&window.JavisI18n&&window.JavisI18n.lang()==="vi";
var g=GUIDE[which];
return "https://github.com/blogminhquy/javis-os/blob/main/docs/" +(vi?g[0]:"en/" + g[1]);
}
function guideLink(which,key){
return '<a class="msc-guide" href="' + esc(guideUrl(which))+ '" target="_blank" rel="noopener">' + esc(tw(key))+ " ↗</a>";
}
function brain(){
try{return(window.currentBrainPath&&window.currentBrainPath())||"";}catch(e){return "";}
}


function checklistHtml(chk){
var items=(chk&&chk.items)||[];
if(!items.length)return "";
return '<div class="msc-checks">' + items.map(function(i){
var cls=i.ok===true?"ok":(i.ok===false?"bad":"warn");
var mark=icon(i.ok===true?"check":(i.ok===false?"x":"triangle-alert"));
return '<div class="msc-row ' + cls + '"><span class="msc-mark">' + mark + "</span>"
+ '<div class="msc-row-main"><div class="msc-row-label">' + esc(i.label)
+(i.detail?' <span class="msc-row-detail">' + esc(i.detail)+ "</span>":"")+ "</div>"
+(i.ok !==true&&i.fix?'<div class="msc-row-fix">' + esc(i.fix)+ "</div>":"")
+ "</div></div>";
}).join("")+ "</div>";
}

function summaryHtml(chk){
if(!chk||!chk.items)return "";
var bad=chk.items.filter(function(i){return i.ok===false;}).length;
return '<div class="msc-sum ' +(bad?"bad":"ok")+ '">'
+ esc(bad?tw("msc.sum_bad",{n:bad}):tw("msc.sum_ok"))+ "</div>";
}





var META_APPS=[["facebook",true],["messenger",true],["instagram",true],["threads",true]];
function appsHtml(size){
var I=typeof window !=="undefined"&&window.Icons;
if(!I||!I.kenh)return "";
return '<span class="msc-apps">' + META_APPS.map(function(x){
var name=I.kenhNhan?I.kenhNhan(x[0]):x[0];
return '<span class="msc-app' +(x[1]?"":" soon")+ '" title="' + esc(x[1]?name:tw("msc.app_soon",{app:name}))+ '">'
+ I.kenh(x[0],{size:size||"18px"})+ "</span>";
}).join("")+ "</span>";
}

function pageLogo(size){
var I=typeof window !=="undefined"&&window.Icons;
return I&&I.kenh?I.kenh("facebook",{size:size}):ic("message-circle");
}

function accountHtml(a){
var bots=(a.bots||[]);
var botTxt=bots.length
?bots.map(function(b){return esc(b.name)+(b.enabled?"":" (" + esc(tw("msc.bot_off"))+ ")");}).join(", ")
:esc(tw("msc.no_bot"));
return '<div class="lv-card msc-acc" data-id="' + esc(a.id)+ '">'
+ '<div class="lv-top"><div class="lv-name"><span class="lv-ic">' + pageLogo("20px")+ "</span><b>"
+ esc(a.page_name||a.label||a.page_id)+ "</b></div></div>"
+ '<div class="lv-meta">Page ID ' + esc(a.page_id)+(a.app_id?" · App ID " + esc(a.app_id):"")
+ " · " + esc(tw("msc.bots"))+ ": " + botTxt + "</div>"
+ '<div class="si-field msc-field msc-cmt-row"><label>' + esc(tw("msc.cmt_label"))+ infoBtn()+ "</label>"
+ infoBody(esc(tw("msc.cmt_how")))
+ commentSelect(a.comments||"inbox","data-act-mode")+ "</div>"
+ igRowHtml(a.instagram||{})
+ '<div class="lv-actions"><button class="s-btn-ghost" type="button" data-act="check">' + esc(tw("msc.check"))+ "</button>"
+ '<button class="s-btn-ghost" type="button" data-act="repair">' + esc(tw("msc.repair"))+ "</button>"
+ '<button class="s-btn-ghost" type="button" data-act="renew">' + esc(tw("msc.renew"))+ "</button>"
+ '<button class="s-btn-ghost msc-del" type="button" data-act="remove">' + esc(tw("msc.remove"))+ "</button></div>"
+ '<div class="msc-slot"></div></div>';
}


function igRowHtml(ig){
var I=typeof window !=="undefined"&&window.Icons;
var logoIg=I&&I.kenh?I.kenh("instagram",{size:"18px"}):"";
if(!ig.id){
return '<div class="lv-meta msc-ig-none">' + logoIg + " " + esc(tw("msc.ig_none"))+ infoBtn()+ "</div>"
+ infoBody(esc(tw("msc.ig_none_how")));
}
return '<div class="si-field msc-field msc-ig-row"><label>' + logoIg + " Instagram "
+(ig.username?"@" + esc(ig.username):esc(ig.id))+ "</label>"
+ '<select class="js-input msc-ig" data-act-ig="1">'
+ '<option value="1"' +(ig.on?" selected":"")+ ">" + esc(tw("msc.ig_on"))+ "</option>"
+ '<option value="0"' +(ig.on?"":" selected")+ ">" + esc(tw("msc.ig_off"))+ "</option></select></div>";
}


var FIELD_TEXT={
page_id:["msc.f_page_id","msc.f_page_id_how"],
app_id:["msc.f_app_id","msc.f_app_id_how"],
app_secret:["msc.f_app_secret","msc.f_app_secret_how"],
token:["msc.f_token","msc.f_token_how"],
};
function field(key,type,ph){
var txt=FIELD_TEXT[key];
return '<div class="si-field msc-field"><label>' + esc(tw(txt[0]))+ infoBtn()+ "</label>"
+ infoBody(esc(tw(txt[1])))
+ '<input class="js-input" data-f="' + key + '" type="' + type + '" autocomplete="off" spellcheck="false"'
+(ph?' placeholder="' + esc(ph)+ '"':"")+ "></div>";
}


var CMT_TEXT={off:"msc.cmt_off",inbox:"msc.cmt_inbox",reply:"msc.cmt_reply"};
function commentSelect(value,attr){
return '<select class="js-input msc-cmt" ' + attr + '="1">' +["inbox","reply","off"].map(function(k){
return '<option value="' + k + '"' +(k===value?" selected":"")+ ">" + esc(tw(CMT_TEXT[k]))+ "</option>";
}).join("")+ "</select>";
}


function copyRow(labelKey,howKey,value){
return '<div class="si-field msc-field msc-copy"><label>' + esc(tw(labelKey))+ infoBtn()+ "</label>"
+ infoBody(esc(tw(howKey)))
+ '<div class="msc-copy-row"><input class="js-input" type="text" readonly value="' + esc(value||"")+ '">'
+ '<button class="s-btn-ghost" type="button" data-copy="' + esc(value||"")+ '">' + esc(tw("msc.copy"))+ "</button></div></div>";
}

function formHtml(setup,preset){
var https=setup&&setup.https;
return '<div class="msc-form">'
+ '<div class="msc-form-head"><b>' + esc(tw("msc.form_head"))+ "</b>" + infoBtn()+ guideLink("full","msc.guide")+ "</div>"
+ infoBody(esc(tw("msc.form_how_login")))
+(https?"":'<div class="msc-warn">' + esc(tw("msc.need_https"))+ infoBtn()+ "</div>"
+ infoBody(esc(tw("msc.need_https_how"))))
+ copyRow("msc.redirect","msc.redirect_how",setup&&setup.oauth_redirect)
+ copyRow("msc.privacy","msc.privacy_how",setup&&setup.privacy_url)


+ copyRow("msc.webhook","msc.webhook_how",setup&&setup.webhook_url)
+ copyRow("msc.verify","msc.verify_how",setup&&setup.verify_token)
+ '<div class="msc-grid">'
+ field("app_id","text","987654321098765")
+ field("app_secret","password","")
+ "</div>"
+ '<div class="si-field msc-field"><label>' + esc(tw("msc.cmt_label"))+ infoBtn()+ "</label>"
+ infoBody(esc(tw("msc.cmt_how")))
+ commentSelect("inbox","data-f-cmt")+ "</div>"


+ '<label class="msc-ig-tick"><input type="checkbox" data-f-ig="1"> ' + esc(tw("msc.ig_tick"))+ "</label>"
+ infoBtn()+ infoBody(esc(tw("msc.ig_tick_how")))
+ '<div class="lv-form-act"><button class="s-btn" type="button" data-f="login"' +(https?"":" disabled")+ ">"
+ esc(tw("msc.login"))+ "</button>"
+ '<button class="s-btn-ghost" type="button" data-f="cancel">' + esc(tw("msc.cancel"))+ "</button>"
+ '<span class="lv-msg" role="status" data-f="login-msg"></span></div>'
+ '<div class="msc-pick"></div>'

+ '<button class="s-btn-ghost msc-manual-toggle" type="button" data-f="manual">' + esc(tw("msc.manual"))+ "</button>"
+ '<div class="msc-manual" hidden>'
+ '<div class="msc-form-head"><b>' + esc(tw("msc.manual_head"))+ "</b>" + infoBtn()+ guideLink("steps","msc.guide_steps")+ "</div>"
+ infoBody(esc(tw("msc.form_how")))
+ '<div class="msc-grid">'
+ field("page_id","text","123456789012345")
+ field("token","password","EAA...")
+ "</div>"
+ '<div class="si-field msc-field"><label>' + esc(tw("msc.f_label"))+ "</label>"
+ '<input class="js-input" data-f="label" type="text" autocomplete="off" value="' + esc(preset&&preset.label||"")+ '"></div>'
+ '<div class="lv-form-act"><button class="s-btn" type="button" data-f="go"' +(https?"":" disabled")+ ">"
+ esc(tw("msc.connect"))+ "</button>"
+ '<span class="lv-msg" role="status" data-f="go-msg"></span></div></div>'
+ '<div class="msc-slot"></div></div>';
}


function pickHtml(pages){
if(!pages||!pages.length)return "";
return '<div class="msc-pick-list"><div class="msc-form-head"><b>' + esc(tw("msc.pick_head",{n:pages.length}))+ "</b></div>"
+ pages.map(function(pg){
return '<label class="msc-pick-row"><input type="checkbox" data-page="' + esc(pg.id)+ '" checked>'
+(pg.picture?'<img class="msc-pick-pic" alt="" src="' + esc(pg.picture)+ '">':'<span class="msc-pick-pic">' + logo("20px")+ "</span>")
+ '<span class="msc-pick-name"><b>' + esc(pg.name||pg.id)+ '</b><span class="lv-meta">Page ID ' + esc(pg.id)
+(pg.ig_username?" · Instagram @" + esc(pg.ig_username):"")+ "</span></span></label>";
}).join("")
+ '<div class="lv-form-act"><button class="s-btn" type="button" data-f="finish">' + esc(tw("msc.finish"))+ "</button>"
+ '<span class="lv-msg" role="status" data-f="finish-msg"></span></div></div>';
}


function resultsHtml(results){
return(results||[]).map(function(r){
return '<div class="msc-result"><div class="msc-form-head"><b>' + esc(r.page_name||r.page_id)+ "</b></div>"
+(r.ok?summaryHtml(r.check)+ checklistHtml(r.check)
+(r.repair_errors&&r.repair_errors.length?'<div class="lv-note">' + r.repair_errors.map(esc).join("<br>")+ "</div>":"")
:'<div class="lv-note">' + esc(r.error||tw("msc.err_net"))+ "</div>")+ "</div>";
}).join("");
}

async function api(url,body){
try{
var r=await fetch(url,body===undefined?undefined:{
method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
return await r.json();
}catch(e){return{ok:false,error:tw("msc.err_net")};}
}

function logo(size){
var I=typeof window !=="undefined"&&window.Icons;

return I&&I.kenh?I.kenh("meta",{size:size}):ic("message-circle");
}



function catCard(category){
return '<div class="cat-card msc-cat" data-cat="' + esc(category||"")+ '">'
+ '<div class="cat-ico">' + logo("28px")+ "</div>"
+ '<div class="cat-name">' + esc(tw("msc.head"))+ ' <span class="prov-kind">' + esc(tw("msc.badge"))+ "</span>"
+ infoBtn()+ "</div>"
+ appsHtml("18px")
+ '<div class="cat-desc j-clamp2">' + esc(tw("msc.card_desc"))+ "</div>"
+ infoBody(esc(tw("msc.intro")))
+ '<div class="msc-cat-act"><button class="gcard-btn" type="button" data-msc-open="1">' + esc(tw("msc.add"))+ "</button>"
+ '<button class="gcard-btn ghost" type="button" data-th-open="1">' + esc(tw("th.add"))+ "</button></div></div>";
}


var TH_COPY=[["th.redirect","th.redirect_how","redirect_url"],["th.uninstall","th.uninstall_how","uninstall_url"],
["th.delete","th.delete_how","delete_url"],["th.webhook","th.webhook_how","webhook_url"],
["th.verify","th.verify_how","verify_token"]];

function thFormHtml(ts){
var https=ts&&ts.https;
return '<div class="msc-form th-form">'
+ '<div class="msc-form-head"><b>' + esc(tw("th.form_head"))+ "</b>" + infoBtn()+ "</div>"
+ infoBody(esc(tw("th.form_how")))
+(https?"":'<div class="msc-warn">' + esc(tw("msc.need_https"))+ "</div>")
+ TH_COPY.map(function(x){return copyRow(x[0],x[1],ts&&ts[x[2]]);}).join("")
+ '<div class="msc-grid">'
+ '<div class="si-field msc-field"><label>' + esc(tw("th.f_app_id"))+ infoBtn()+ "</label>" + infoBody(esc(tw("th.f_app_id_how")))
+ '<input class="js-input" data-th="app_id" type="text" autocomplete="off" spellcheck="false"></div>'
+ '<div class="si-field msc-field"><label>' + esc(tw("th.f_app_secret"))+ "</label>"
+ '<input class="js-input" data-th="app_secret" type="password" autocomplete="off" spellcheck="false"></div>'
+ "</div>"
+ '<div class="si-field msc-field"><label>' + esc(tw("th.cmt_label"))+ infoBtn()+ "</label>" + infoBody(esc(tw("th.cmt_how")))
+ commentSelect("inbox","data-th-cmt")+ "</div>"
+ '<div class="lv-form-act"><button class="s-btn" type="button" data-th="login"' +(https?"":" disabled")+ ">"
+ esc(tw("th.login"))+ "</button>"
+ '<span class="lv-msg" role="status" data-th="msg"></span></div>'
+ '<div class="msc-slot"></div></div>';
}

function thAccHtml(a){
var bots=(a.bots||[]);
var botTxt=bots.length
?bots.map(function(b){return esc(b.name)+(b.enabled?"":" (" + esc(tw("msc.bot_off"))+ ")");}).join(", ")
:esc(tw("msc.no_bot"));
var I=typeof window !=="undefined"&&window.Icons;
return '<div class="lv-card msc-acc th-acc" data-id="' + esc(a.id)+ '">'
+ '<div class="lv-top"><div class="lv-name"><span class="lv-ic">' +(I&&I.kenh?I.kenh("threads",{size:"20px"}):"")
+ "</span><b>" + esc(a.username?"@" + a.username:(a.label||a.user_id))+ "</b></div></div>"
+ '<div class="lv-meta">Threads · ' + esc(tw("msc.bots"))+ ": " + botTxt + "</div>"
+ '<div class="si-field msc-field"><label>' + esc(tw("th.cmt_label"))+ "</label>"
+ commentSelect(a.comments||"inbox","data-th-mode")+ "</div>"
+ '<div class="lv-actions"><button class="s-btn-ghost" type="button" data-act="th_check">' + esc(tw("msc.check"))+ "</button>"
+ '<button class="s-btn-ghost" type="button" data-act="th_renew">' + esc(tw("th.relogin"))+ "</button>"
+ '<button class="s-btn-ghost msc-del" type="button" data-act="remove">' + esc(tw("msc.remove"))+ "</button></div>"
+ '<div class="msc-slot"></div></div>';
}

async function openThreadsForm(){
var M=typeof window !=="undefined"&&window.JavisConnModal;
if(!M)return;
if(!thSetup)await load();
var m=M.open(M.head(esc(tw("th.dialog_head")))+ '<div class="conn-form">' + thFormHtml(thSetup||{})+ "</div>",640);
var form=m.querySelector(".th-form");
wireCopy(form);
form.querySelector('[data-th="login"]').onclick=function(){thLogin(form);};
}



async function thLogin(form){
var msg=form.querySelector('[data-th="msg"]');
var btn=form.querySelector('[data-th="login"]');
var appId=(form.querySelector('[data-th="app_id"]').value||"").trim();
var secret=(form.querySelector('[data-th="app_secret"]').value||"").trim();
if(!appId||!secret){msg.textContent=tw("th.need_app");return;}
var win=null;
try{win=window.open("about:blank","_blank");}catch(e){win=null;}
btn.disabled=true;
msg.textContent=tw("msc.working");
var r=await api("/threads/oauth/start",{app_id:appId,app_secret:secret,brain:brain(),
comments:form.querySelector("[data-th-cmt]").value});
if(!r.ok){
btn.disabled=false;
msg.textContent=r.error||tw("msc.err_net");
if(win)try{win.close();}catch(e){}
return;
}
form.querySelector('[data-th="app_secret"]').value="";
if(win){try{win.location.href=r.url;}catch(e){win=null;}}
msg.innerHTML=esc(tw("th.waiting"))+(win?"":' <a href="' + esc(r.url)+ '" target="_blank" rel="noopener">'
+ esc(tw("th.open"))+ "</a>");
var until=Date.now()+ 15*60*1000;
while(Date.now()< until&&form.isConnected){
await sleep(2000);
var st=await api("/threads/oauth/result?state=" + encodeURIComponent(r.state));
if(!st||st.status==="pending"||st.status==="ready")continue;
btn.disabled=false;
if(st.status !=="saved"){msg.textContent=st.error||tw("msc.err_net");return;}
msg.textContent=tw("th.done",{user:(st.account&&st.account.username)||""});
await load();
return;
}
btn.disabled=false;
if(form.isConnected)msg.textContent=tw("msc.expired");
}


function groupHtml(accounts,threads){
accounts=accounts||[];
threads=threads||[];
if(!accounts.length&&!threads.length)return "";
var chips=(accounts.length?'<span class="cb-st-chip">' + esc(tw("msc.pages_n",{n:accounts.length}))+ "</span>":"")
+(threads.length?'<span class="cb-st-chip">' + esc(tw("th.n",{n:threads.length}))+ "</span>":"");
return '<div class="prov-card conn-card msc-group">'
+ '<div class="prov-head"><span class="conn-ico">' + logo("24px")+ "</span>"
+ '<div class="prov-info"><div class="prov-name">' + esc(tw("msc.head"))+ infoBtn()+ "</div>"
+ appsHtml("16px")
+ '<div class="prov-status j-clamp2">' + esc(tw("msc.card_desc"))+ "</div>"
+ infoBody(esc(tw("msc.intro")))+ "</div></div>"


+ '<button type="button" class="cb-st msc-more" data-msc-pages aria-haspopup="dialog"><span class="cb-st-chips">'
+ chips + "</span>"
+ '<span class="cb-st-more">' + esc(tw("msc.view"))+ " " + icon("chevron-right")+ "</span></button>"
+ '<div class="conn-accounts"><button class="conn-chip add" type="button" data-msc-open="1">＋ '
+ esc(tw("msc.add_more"))+ "</button>"
+ '<button class="conn-chip add" type="button" data-th-open="1">＋ Threads</button></div></div>';
}

var setup=null,host=null,thSetup=null;

async function load(){
var b=brain(),q=b?"?brain=" + encodeURIComponent(b):"";
var both=await Promise.all([api("/messenger/setup" + q),api("/threads/setup" + q)]);
setup=both[0];
thSetup=both[1]&&both[1].ok?both[1]:{accounts:[]};
if(!host)return setup;
if(!setup||!setup.ok){
host.innerHTML='<div class="lv-note">' + esc((setup&&setup.error)||tw("msc.err_net"))+ "</div>";
return setup;
}
var accounts=setup.accounts||[];
var threads=thSetup.accounts||[];
host.innerHTML=groupHtml(accounts,threads);

var total=addToConnCount("fb",accounts.length + threads.length);
var empty=document.querySelector("#connList > .mp-empty");
if(empty)empty.hidden=total > 0;
host.querySelectorAll("[data-msc-open]").forEach(function(b){b.onclick=function(){openForm(null);};});
host.querySelectorAll("[data-th-open]").forEach(function(b){b.onclick=function(){openThreadsForm();};});
var more=host.querySelector("[data-msc-pages]");
if(more)more.onclick=function(){openPages();};
return setup;
}


function openPages(){
var M=typeof window !=="undefined"&&window.JavisConnModal;
var accounts=(setup&&setup.accounts)||[];
var threads=(thSetup&&thSetup.accounts)||[];
if(!M||(!accounts.length&&!threads.length))return;
var m=M.open(M.head(esc(tw("msc.pages_head",{n:accounts.length + threads.length})))
+ '<div class="conn-form msc-list">' + accounts.map(accountHtml).join("")+ threads.map(thAccHtml).join("")+ "</div>",680);
m.querySelectorAll(".msc-acc").forEach(function(card){
card.querySelectorAll("[data-act]").forEach(function(btn){
btn.onclick=function(){act(card,card.dataset.id,btn.dataset.act);};
});
var igSel=card.querySelector("[data-act-ig]");
if(igSel)igSel.onchange=async function(){
var slot=card.querySelector(".msc-slot");
var r=await api("/messenger/instagram",{account_id:card.dataset.id,on:igSel.value==="1"});
slot.innerHTML='<div class="lv-meta">' + esc(r.ok?tw("msc.ig_saved"):(r.error||tw("msc.err_net")))+ "</div>";
if(r.ok)load();
};
var thSel=card.querySelector("[data-th-mode]");
if(thSel)thSel.onchange=async function(){
var slot=card.querySelector(".msc-slot");
var r=await api("/threads/comments",{account_id:card.dataset.id,mode:thSel.value});
slot.innerHTML='<div class="lv-meta">' + esc(r.ok?tw("msc.cmt_saved"):(r.error||tw("msc.err_net")))+ "</div>";
if(r.ok)load();
};
var sel=card.querySelector("[data-act-mode]");
if(sel)sel.onchange=async function(){
var slot=card.querySelector(".msc-slot");
var r=await api("/messenger/comments",{account_id:card.dataset.id,mode:sel.value});
slot.innerHTML='<div class="lv-meta">' + esc(r.ok?tw("msc.cmt_saved"):(r.error||tw("msc.err_net")))+ "</div>";
if(r.ok)load();
};
});
}

function sleep(ms){return new Promise(function(res){setTimeout(res,ms);});}

function wireCopy(root){
root.querySelectorAll("[data-copy]").forEach(function(b){
b.onclick=function(){
var v=b.getAttribute("data-copy")||"";
try{navigator.clipboard.writeText(v);b.textContent=tw("msc.copied");}catch(e){}
setTimeout(function(){b.textContent=tw("msc.copy");},1500);
};
});
}



async function login(form){
var msg=form.querySelector('[data-f="login-msg"]');
var btn=form.querySelector('[data-f="login"]');
var appId=(form.querySelector('[data-f="app_id"]').value||"").trim();
var secret=(form.querySelector('[data-f="app_secret"]').value||"").trim();
if(!appId||!secret){msg.textContent=tw("msc.need_app");return;}
var win=null;
try{win=window.open("about:blank","_blank");}catch(e){win=null;}
btn.disabled=true;
msg.textContent=tw("msc.working");
var igBox=form.querySelector("[data-f-ig]");
var r=await api("/messenger/oauth/start",{app_id:appId,app_secret:secret,brain:brain(),
instagram:!!(igBox&&igBox.checked)});
if(!r.ok){
btn.disabled=false;
msg.textContent=r.error||tw("msc.err_net");
if(win)try{win.close();}catch(e){}
return;
}
form.querySelector('[data-f="app_secret"]').value="";
if(win){
try{win.location.href=r.url;}catch(e){win=null;}
}
msg.innerHTML=esc(tw("msc.waiting"))+(win?"":' <a href="' + esc(r.url)+ '" target="_blank" rel="noopener">'
+ esc(tw("msc.open_fb"))+ "</a>");
var until=Date.now()+ 15*60*1000;
while(Date.now()< until&&form.isConnected){
await sleep(2000);
var st=await api("/messenger/oauth/result?state=" + encodeURIComponent(r.state));
if(!st||st.status==="pending")continue;
btn.disabled=false;
if(st.status !=="ready"){msg.textContent=st.error||tw("msc.err_net");return;}
msg.textContent=tw("msc.signed_in");
var pick=form.querySelector(".msc-pick");
pick.innerHTML=pickHtml(st.pages);
var fin=pick.querySelector('[data-f="finish"]');
if(fin)fin.onclick=function(){finish(form,r.state);};
return;
}
btn.disabled=false;
if(form.isConnected)msg.textContent=tw("msc.expired");
}

async function finish(form,state){
var pick=form.querySelector(".msc-pick");
var fmsg=pick.querySelector('[data-f="finish-msg"]');
var ids=[];
pick.querySelectorAll("[data-page]").forEach(function(c){if(c.checked)ids.push(c.getAttribute("data-page"));});
if(!ids.length){fmsg.textContent=tw("msc.pick_none");return;}
var fin=pick.querySelector('[data-f="finish"]');
fin.disabled=true;
fmsg.textContent=tw("msc.working");
var r=await api("/messenger/oauth/finish",{state:state,page_ids:ids,
comments:form.querySelector("[data-f-cmt]").value});
fin.disabled=false;
if(!r.results){fmsg.textContent=r.error||tw("msc.err_net");return;}
var good=r.results.filter(function(x){return x.ok;}).length;
fmsg.textContent=tw("msc.finished",{n:good,total:r.results.length});
form.querySelector(".msc-slot").innerHTML=resultsHtml(r.results);
load();
}


async function openForm(preset){
var M=typeof window !=="undefined"&&window.JavisConnModal;
if(!M)return;
if(!setup)await load();
var m=M.open(M.head(esc(tw("msc.dialog_head")))+ '<div class="conn-form">' + formHtml(setup||{},preset)+ "</div>",640);
var form=m.querySelector(".msc-form");
wireCopy(form);
if(preset&&preset.page_id)form.querySelector('[data-f="page_id"]').value=preset.page_id;
if(preset&&preset.app_id)form.querySelector('[data-f="app_id"]').value=preset.app_id;
form.querySelector('[data-f="cancel"]').onclick=function(){M.close();};
form.querySelector('[data-f="login"]').onclick=function(){login(form);};
form.querySelector('[data-f="manual"]').onclick=function(){
var box=form.querySelector(".msc-manual");
box.hidden=!box.hidden;
};
form.querySelector('[data-f="go"]').onclick=async function(){
var v={};
["page_id","app_id","app_secret","token","label"].forEach(function(k){
v[k]=(form.querySelector('[data-f="' + k + '"]').value||"").trim();
});
v.brain=brain();
var msg=form.querySelector('[data-f="go-msg"]');
var go=form.querySelector('[data-f="go"]');
go.disabled=true;
msg.textContent=tw("msc.working");
var r=await api("/messenger/connect",v);
go.disabled=false;
if(!r.ok){msg.textContent=r.error||tw("msc.err_net");return;}

form.querySelector('[data-f="app_secret"]').value="";
form.querySelector('[data-f="token"]').value="";
msg.textContent=tw(r.updated?"msc.updated":"msc.saved");
form.querySelector(".msc-slot").innerHTML=summaryHtml(r.check)+ checklistHtml(r.check)
+(r.repair_errors&&r.repair_errors.length?'<div class="lv-note">' + r.repair_errors.map(esc).join("<br>")+ "</div>":"");
load();
};
setTimeout(function(){try{form.querySelector('[data-f="app_id"]').focus();}catch(e){}},30);
}



async function removePage(card,id){
var all=((setup&&setup.accounts)||[]).concat((thSetup&&thSetup.accounts)||[]);
var a=all.filter(function(x){return x.id===id;})[0]||{};
var name=a.page_name||(a.username?"@" + a.username:"")||a.label||a.page_id||"";
var bots=(a.bots||[]).map(function(b){return b.name;}).filter(Boolean);
if(!window.confirm(tw(bots.length?"msc.remove_q_bot":"msc.remove_q",{page:name,bot:bots.join(", ")})))return;
var slot=card.querySelector(".msc-slot");
slot.innerHTML='<div class="lv-meta">' + esc(tw("msc.working"))+ "</div>";
var r;
try{
var f=new FormData();
f.append("go_khoi_bot","1");
var res=await fetch("/channels/accounts/" + encodeURIComponent(id)+ "/delete",{method:"POST",body:f});
r=await res.json();
}catch(e){r={ok:false,error:tw("msc.err_net")};}
if(!r||!r.ok){slot.innerHTML='<div class="lv-note">' + esc((r&&r.error)||tw("msc.err_net"))+ "</div>";return;}
if(r.bot_tat)window.alert(tw("msc.removed_bot_off",{bot:r.bot_tat}));
await load();
var M=typeof window !=="undefined"&&window.JavisConnModal;
if(M)M.close();
if(((setup&&setup.accounts)||[]).length||((thSetup&&thSetup.accounts)||[]).length)openPages();
}

async function act(card,id,what){
if(what==="remove"){removePage(card,id);return;}
if(what==="th_renew"){openThreadsForm();return;}
if(what==="th_check"){
var sl=card.querySelector(".msc-slot");
sl.innerHTML='<div class="lv-meta">' + esc(tw("msc.working"))+ "</div>";
var rc=await api("/threads/check",{account_id:id});
sl.innerHTML=rc.ok?summaryHtml(rc.check)+ checklistHtml(rc.check):'<div class="lv-note">' + esc(rc.error||tw("msc.err_net"))+ "</div>";
return;
}
if(what==="renew"){
var a=((setup&&setup.accounts)||[]).filter(function(x){return x.id===id;})[0]||{};
openForm(a);
return;
}
var slot=card.querySelector(".msc-slot");
slot.innerHTML='<div class="lv-meta">' + esc(tw("msc.working"))+ "</div>";
var r=await api("/messenger/check",{account_id:id,repair:what==="repair"});
if(!r.ok){slot.innerHTML='<div class="lv-note">' + esc(r.error||tw("msc.err_net"))+ "</div>";return;}
slot.innerHTML=summaryHtml(r.check)+ checklistHtml(r.check)
+(r.repair_errors&&r.repair_errors.length?'<div class="lv-note">' + r.repair_errors.map(esc).join("<br>")+ "</div>":"");
}


function mount(el){
host=el||null;
if(host)load();
}

var api_={mount:mount,openForm:openForm,catCard:catCard,groupHtml:groupHtml,checklistHtml:checklistHtml,
summaryHtml:summaryHtml,accountHtml:accountHtml,formHtml:formHtml,addToConnCount:addToConnCount,
openPages:openPages,pickHtml:pickHtml,appsHtml:appsHtml,thFormHtml:thFormHtml,thAccHtml:thAccHtml,openThreadsForm:openThreadsForm,resultsHtml:resultsHtml,commentSelect:commentSelect,guideUrl:guideUrl,igRowHtml:igRowHtml};
if(typeof window !=="undefined")window.JavisMessenger=api_;
if(typeof module !=="undefined"&&module.exports)module.exports=api_;
})();
