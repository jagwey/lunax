










(function(){
"use strict";
var t=function(k,v){return(window.t?window.t(k,v):k);};

var nhom=function(ten,fn){return window.JavisNapCham?window.JavisNapCham.goi(ten,fn):fn();};

function infoBtn(){var J=typeof window !=="undefined"&&window.JavisInfo;return J?J.btn(t("info.more")):"";}
function infoBody(html){
var J=typeof window !=="undefined"&&window.JavisInfo;
return J?J.body(html):'<div class="info-body">' + html + "</div>";
}
var ic=function(n,o){return(window.ic?window.ic(n,o):"");};
function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c];});}
function khongDau(s){return String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/\u0111/g,"d").replace(/\u0110/g,"D").toLowerCase();}
function brain(){try{return window.JavisSessions?window.JavisSessions.brain():"brain";}catch(e){return "brain";}}
async function api(url,opt){var r=await fetch(url,opt);return r.json();}
function fd(o){var f=new FormData();Object.keys(o).forEach(function(k){f.append(k,o[k]);});return f;}

function avatar(a,size,state){return window.JavisAvatar?window.JavisAvatar.html(a,size,state):ic("bot");}
function agentOf(slug){return S.agents.find(function(a){return a.slug===slug||a.name===slug;})||{slug:slug||""};}



var opening=0,ready=false,active=false,pendingCommand=null,daTai=false;


var lanDung=0;



var dungKhiChuaCoTuDien=false;


var _phienTruoc=null;
function chatReady(value){
ready=value;
var input=document.getElementById("chatInput");
if(input)input.disabled=!value;
["plusBtn","sendBtn"].forEach(function(id){
var b=document.getElementById(id);
if(!b)return;
if(id==="plusBtn"){b.disabled=!value;return;}


b.dataset.wsLock=value?"":"1";
if(window.JavisSyncActiveUI)window.JavisSyncActiveUI();else b.disabled=!value;
});
var files=S.el&&S.el.querySelector("#wsFiles");if(files)files.disabled=!value;
var run=S.el&&S.el.querySelector("#wsRun");
if(run)run.disabled=!value;
}
function onChatState(state){
if(!active||!S.el||S.loai !=="agent")return;
S.el.querySelectorAll(".ws-id .agent-avatar, .aa-preview .agent-avatar, .ws-item.on .agent-avatar").forEach(function(el){el.dataset.state=state||"idle";});
}






function sapXep(ds,khoa){
return ds.slice().sort(function(a,b){

var sa=a.system?1:0,sb=b.system?1:0;
if(sa !==sb)return sb - sa;
var ga=a.pinned?1:0,gb=b.pinned?1:0;
if(ga !==gb)return gb - ga;
var ma=Number(a[khoa]||0),mb=Number(b[khoa]||0);
if(ma !==mb)return mb - ma;
return String(a.name||"").localeCompare(String(b.name||""),"vi");
});
}







var NHOM_MD="Chung";
var KHOA_THU="javis_ws_thu";
function nhomCua(x){return(String((x&&x.group)||"").trim())||NHOM_MD;}
function docThu(){
try{return JSON.parse(localStorage.getItem(KHOA_THU)||"{}")||{};}
catch(e){return{};}
}
function luuThu(){try{localStorage.setItem(KHOA_THU,JSON.stringify(S.thu));}catch(e){}}


function khoaThu(){return brain()+ "|" + S.loai;}
function daThu(g){return(S.thu[khoaThu()]||[]).indexOf(g)>=0;}
function latThu(g){
var ds=S.thu[khoaThu()]||(S.thu[khoaThu()]=[]);
var i=ds.indexOf(g);if(i >=0)ds.splice(i,1);else ds.push(g);
luuThu();
}











function gomNhom(ds,nhomLoc,nhomTrong,can){
var ra=[];


var he=(ds||[]).filter(function(x){return x.system;});
if(he.length){ra.push({he:true,nhom:"",items:he});ds=(ds||[]).filter(function(x){return !x.system;});}
if(typeof can==="function"){
var cho=(ds||[]).filter(function(x){return can(x);});
if(cho.length){ra.push({can:true,nhom:"",items:cho});ds=(ds||[]).filter(function(x){return !can(x);});}
}
var ghim=(ds||[]).filter(function(x){return x.pinned;});
var thuong=(ds||[]).filter(function(x){return !x.pinned;});
if(ghim.length)ra.push({ghim:true,nhom:"",items:ghim});
if(nhomLoc){
if(thuong.length)ra.push({ghim:false,nhom:nhomLoc,items:thuong,theoNhom:false,tieuDe:ra.length > 0});
return ra;
}
var theo={};
thuong.forEach(function(x){var g=nhomCua(x);(theo[g]=theo[g]||[]).push(x);});
(nhomTrong||[]).forEach(function(g){g=String(g||"").trim();if(g&&g !==NHOM_MD&&!theo[g])theo[g]=[];});
Object.keys(theo).sort(function(a,b){
if(a===NHOM_MD)return 1;if(b===NHOM_MD)return -1;
return a.localeCompare(b,"vi");
}).forEach(function(g){ra.push({ghim:false,nhom:g,items:theo[g],theoNhom:true,tieuDe:true});});
return ra;
}







var TAG_NONE=" none";


var TAG_AUTO=" auto";
function autoBat(rs,slug){var r=rs&&rs[slug];return !!(r&&r.enabled&&r.status==="active");}


function autoBlocked(rs,slug){var r=rs&&rs[slug];return !!(r&&(r.status==="missing"||r.status==="retired"));}

function coreAutoRow(x){
var r=S.rs[x.slug]||{};
return{slug:x.slug,name:x.name,enabled:true,status:"active",goals_open:r.goals_open||0};
}

function laLocGia(v){return v===TAG_NONE||v===TAG_AUTO;}
function tagsCua(x){
if(x&&Array.isArray(x.tags))return x.tags.map(String);

var g=String((x&&x.group)||"").trim();
return g&&g !==NHOM_MD?[g]:[];
}



function khoaTag(s){var v=String(s==null?"":s);try{v=v.normalize("NFC");}catch(e){}return v.toLowerCase();}
function tagCap(x){
var tg=tagsCua(x);
var ks=x&&Array.isArray(x.tag_keys)&&x.tag_keys.length===tg.length?x.tag_keys.map(String):null;
return tg.map(function(g,i){return{ten:g,key:ks?ks[i]:khoaTag(g)};});
}
function coTag(x,key){return tagCap(x).some(function(p){return p.key===key;});}

function laKhoa(ds,v){
var ra=null;
(ds||[]).some(function(x){return tagCap(x).some(function(p){if(p.key===v){ra=p.key;return true;}return false;});});
if(ra !=null)return ra;
(ds||[]).some(function(x){return tagCap(x).some(function(p){if(p.ten===v){ra=p.key;return true;}return false;});});
return ra !=null?ra:khoaTag(v);
}


function demTag(ds){
var m=new Map(),khong=0;
(ds||[]).forEach(function(x){
var cap=tagCap(x);
if(!cap.length)khong++;
cap.forEach(function(p){
if(!m.has(p.key))m.set(p.key,{ten:p.ten,key:p.key,n:0});
m.get(p.key).n++;
});
});
var ra=thuTuTag(Array.from(m.values()));
return{tags:ra,khong:khong};
}

function thuTuTag(ds){
var R=typeof window !=="undefined"&&window.JavisReorder;
return R?R.sortTags(ds,"tags_agents",function(g){return g.key;},function(g){return g.ten;})
:ds.sort(function(a,b){return a.ten.localeCompare(b.ten,"vi");});
}



function loc(ds,q,nhom,laTag,rs){
var nq=khongDau(q||"").trim();
var khoa=laTag&&nhom&&!laLocGia(nhom)?laKhoa(ds,nhom):null;
return ds.filter(function(x){
if(laTag){
if(nhom===TAG_NONE){if(tagsCua(x).length)return false;}
else if(nhom===TAG_AUTO){if(!autoBat(rs,x.slug))return false;}
else if(khoa !=null&&!coTag(x,khoa))return false;
}else if(nhom&&(x.group||"Chung")!==nhom)return false;
if(!nq)return true;
var text=khongDau([x.name,x.role,x.description,x.slug,laTag?tagsCua(x).join(" "):x.group].join(" "));
return nq.split(/\s+/).every(function(word){return text.indexOf(word)>=0;});
});
}
function bucMoi(i){return{i:i,agent:"",trang_thai:"cho",loi:""};}
function tienDoMoi(n){
var buoc=[];
for(var i=0;i < n;i++)buoc.push(bucMoi(i));
return{buoc:buoc,hien_tai:-1,trang_thai:"cho",cho_duyet:null,run_id:""};
}


function apDung(st,ev){
var i=Number(ev.i);
if(ev.type==="start"){
st.run_id=ev.run_id||"";
while(st.buoc.length < Number(ev.steps||0))st.buoc.push(bucMoi(st.buoc.length));
st.trang_thai="dang";
}else if(ev.type==="step_start"){
while(st.buoc.length <=i)st.buoc.push(bucMoi(st.buoc.length));
st.buoc[i].agent=ev.agent||st.buoc[i].agent;
st.buoc[i].trang_thai="dang";
st.hien_tai=i;st.trang_thai="dang";
}else if(ev.type==="step_done"){




if(st.buoc[i]&&st.buoc[i].trang_thai !=="loi")st.buoc[i].trang_thai="xong";
}else if(ev.type==="step_error"){



if(st.buoc[i]){st.buoc[i].trang_thai="loi";st.buoc[i].loi=ev.content||st.buoc[i].loi;}
}else if(ev.type==="wait_user"){
st.trang_thai="cho";
st.cho_duyet={node:ev.node||"",prompt:ev.prompt||"",task_id:ev.task_id||"",code:ev.code||""};
}else if(ev.type==="error"){
st.trang_thai="loi";


var k=isFinite(i)?i:st.hien_tai;
if(k >=0&&st.buoc[k]&&st.buoc[k].trang_thai !=="xong"){
st.buoc[k].trang_thai="loi";
st.buoc[k].loi=ev.content||st.buoc[k].loi;
}
}else if(ev.type==="stopped"){




st.trang_thai="dung";st.cho_duyet=null;
st.buoc.forEach(function(b){if(b.trang_thai==="dang")b.trang_thai="cho";});
}else if(ev.type==="done"){
st.trang_thai="xong";st.cho_duyet=null;



st.buoc.forEach(function(b){if(b.trang_thai !=="loi")b.trang_thai="xong";});
}
return st;
}
function phanTram(st){
if(!st.buoc.length)return 0;
if(st.trang_thai==="xong")return 100;
return Math.round(st.buoc.filter(function(b){return b.trang_thai==="xong";}).length / st.buoc.length*100);
}













var TAB_PHAI=["lichsu","viec","cai"];




var TRANG=20;
var S={loai:"agent",q:"",nhom:"",thu:docThu(),agents:[],workflows:[],chon:{agent:null,workflow:null},
el:null,tienDo:{},sessionCuaPhien:{},tabPhai:"lichsu",

rs:{},rsSaving:{},packSaving:{},

jc:{},

un:{},




tabCua:{agent:"lichsu",workflow:"cai"},
hien:TRANG,lanChay:{},
menu:null};




var _phienGanNhat={};
function khoaGanNhat(item){return brain()+ "|" + kenh(item);}

function danhSach(){return S.loai==="agent"?S.agents:S.workflows;}
function kenh(item){return(S.loai==="agent"?"agent:":"workflow:")+ item.slug;}
function dangChon(){var slug=S.chon[S.loai];return danhSach().find(function(x){return x.slug===slug;})||null;}
var VI_TRI_KEY="javis_workspace_view";
function docViTri(){
try{
var v=JSON.parse(localStorage.getItem(VI_TRI_KEY)||"null");
return v&&v.brain===brain()&&v.sessionId?v:null;
}catch(e){return null;}
}
function luuViTri(id){
var item=dangChon();
if(!id||!item)return;
try{localStorage.setItem(VI_TRI_KEY,JSON.stringify({
brain:brain(),kind:S.loai,slug:item.slug,sessionId:id,
mainSessionId:_phienTruoc,
}));}catch(e){}
}
function cacBuoc(item){return(item&&item.steps)||[];}


function heptLai(){try{return window.matchMedia("(max-width: 900px)").matches;}catch(e){return false;}}



function conDangXem(item){var x=dangChon();return !!(item&&x&&x.slug===item.slug);}











function resonanceMap(j,previous){
if(!j||!Array.isArray(j.agents))return previous||{};
var m={};
j.agents.forEach(function(a){if(a&&a.slug)m[a.slug]=a;});
return m;
}


async function loadResonance(){
var round=lanDung,b0=brain();
var j=await api("/resonance/agents?brain=" + encodeURIComponent(b0)).catch(function(){return null;});
if(round !==lanDung||b0 !==brain())return false;
S.rs=resonanceMap(j,S.rs);
return true;
}




var _demDang=false,_demLai=false;
async function loadJobCounts(){
var round=lanDung,b0=brain(),AJ=window.JavisAgentJobs;
if(!AJ||!AJ.loadCounts)return false;
if(_demDang){_demLai=true;return false;}
_demDang=true;
var c;
try{c=await AJ.loadCounts(b0);}finally{_demDang=false;}
if(_demLai){_demLai=false;setTimeout(henDemViec,0);}
if(round !==lanDung||b0 !==brain()||!c)return false;
S.jc=c;
return true;
}

var _henDem=null;




var _unDang=false,_unLai=false,_henUn=null;
async function loadUnread(){
var round=lanDung,b0=brain();
if(_unDang){_unLai=true;return false;}
_unDang=true;
var d=null;
try{d=await api("/agents/unread?brain=" + encodeURIComponent(b0));}catch(e){d=null;}finally{_unDang=false;}
if(_unLai){_unLai=false;setTimeout(henUnread,0);}
if(round !==lanDung||b0 !==brain()||!d||!d.ok)return false;
S.un=d.agents||{};
S.unBrain=b0;
S.agents.forEach(function(a){
var u=S.un[a.slug];
if(u&&Number(u.last_at)> Number(a.last_chat_at||0))a.last_chat_at=Number(u.last_at);
});
S.agents=sapXep(S.agents,"last_chat_at");
var cur=S.loai==="agent"?dangChon():null;
if(cur&&dangXemCongSu(cur.slug)&&S.un[cur.slug]&&S.un[cur.slug].n)daDoc(cur.slug);
return true;
}
function henUnread(){
if(!active||S.loai !=="agent")return;
if(_henUn)clearTimeout(_henUn);
_henUn=setTimeout(function(){
_henUn=null;
if(active&&S.loai==="agent")loadUnread().then(function(ok){if(ok&&active&&S.loai==="agent")veDanhSach();});
},800);
}

function dangXemCongSu(slug){
var c=S.loai==="agent"?dangChon():null;
return active&&!!c&&c.slug===slug&&!(typeof document !=="undefined"&&document.hidden);
}


function coTinChuaDoc(slug){
if(S.unBrain !==brain())return true;
var u=S.un[slug];
return !!(u&&Number(u.n)> 0);
}
function daDoc(slug){
if(S.un[slug])S.un[slug].n=0;
api("/agents/opened",{method:"POST",body:fd({brain:brain(),slug:slug})}).catch(function(){});
}
function tatDen(u){var m=Number((u&&u.muted_until)||0);return m===-1||m > Date.now() / 1000?m:0;}
function chuaDoc(slug){var u=S.un[slug];return u&&!dangXemCongSu(slug)?Number(u.n)||0:0;}

function tinHtml(x){
var n=chuaDoc(x.slug),tat=tatDen(S.un[x.slug]);
return(tat?'<span class="tm-muted" title="' + esc(t("ws.muted"))+ '" aria-label="' + esc(t("ws.muted"))+ '">' +
ic("bell-off")+ "</span>":"")+
(n?'<span class="notification-badge tm-unread' +(tat?" is-muted":"")+ '" title="' + esc(t("ws.unread_n",{n:n}))+
'">' +(n > 99?"99+":String(n))+ "</span>":"");
}
async function datTat(item,choice){
var r;
try{r=await api("/agents/mute",{method:"POST",body:fd({brain:brain(),slug:item.slug,choice:choice})});}
catch(e){r=null;}
if(!r||!r.ok){S.tagNote={loi:true,msg:t("ws.mute_err")};if(active)veTrai();return;}
S.tagNote=null;
S.un[item.slug]=S.un[item.slug]||{n:0,last_at:0};
S.un[item.slug].muted_until=r.muted_until;
if(active)veDanhSach();
}
function henDemViec(){


if(!active||S.loai !=="agent"||(typeof document !=="undefined"&&document.hidden))return;
if(_henDem)clearTimeout(_henDem);
_henDem=setTimeout(function(){
_henDem=null;
if(active&&S.loai==="agent")loadJobCounts().then(function(ok){if(ok&&active&&S.loai==="agent")veDanhSach();});
},800);
}



function doiAuto(slug,wantOn){
var row=S.rs[slug],RA=window.JavisResonanceAgent;
if(!RA||!row||S.rsSaving[slug])return false;
var question=wantOn?"":RA.offConfirmText(row);
if(question&&!window.confirm(question)){veDanhSach();return false;}
S.rsSaving[slug]=true;veDanhSach();
RA.toggleAgent(slug,wantOn).then(function(result){
afterToggle(slug,result);
if(active)veTrai();
});
return true;
}


function afterToggle(slug,result){
delete S.rsSaving[slug];
S.tagNote=result&&result.ok?null
:{loi:true,msg:t("resonance.t0_failed",{error:(result&&result.error)||""})};
}


function drawAutoState(){
if(S.el)veThanhNhom(S.el);
veDanhSach();
}

var listTimer=0;
function listSoon(){
if(listTimer)return;
listTimer=setTimeout(function(){listTimer=0;if(active&&S.el)veDanhSach();},0);
}
async function taiDanhSach(){
var lan=lanDung,b0=brain();
var b=encodeURIComponent(b0);




var r=await Promise.all([api("/agents?brain=" + b + "&prompt=0&system=1"),api("/workflows?brain=" + b)]);
if(lan !==lanDung||b0 !==brain())return false;
if(!r[0]||!Array.isArray(r[0].agents)||!r[1]||!Array.isArray(r[1].workflows)){
throw new Error((r[0]&&r[0].error)||(r[1]&&r[1].error)||"list");
}




loadResonance().then(function(ok){if(ok&&active&&S.loai==="agent"){if(S.el)veThanhNhom(S.el);listSoon();veAuto(dangChon());}});
loadJobCounts().then(function(ok){if(ok&&active&&S.loai==="agent")listSoon();});
loadUnread().then(function(ok){if(ok&&active&&S.loai==="agent")listSoon();});
S.agents=sapXep(r[0].agents,"last_chat_at");
S.workflows=sapXep(r[1].workflows.filter(function(w){return w.status==="active";}),"last_run_at");
daTai=true;
return true;
}


function dangTaiHtml(key){
return '<div class="pg-loading" role="status" aria-live="polite">' + esc(t(key))+ '</div>';
}


function render(el,opts){


dungKhiChuaCoTuDien=!!(window.JavisI18n&&window.JavisI18n.ready&&!window.JavisI18n.ready());
S.el=el;active=true;ready=false;







opening++;lanDung++;
dongMenu();
_phienTruoc=null;
S.sessionCuaPhien={};S.tienDo={};S.lanChay={};
S.agents=[];S.workflows=[];daTai=false;
el.innerHTML=
'<div class="wspage" id="wsPage">' +
'<aside class="ws-left" id="wsLeft">' +
'<div class="ws-seg"><button type="button" data-loai="agent">' + ic("bot")+ ' ' + esc(t("ws.tab_agent"))+ '</button>' +
'<button type="button" data-loai="workflow">' + ic("workflow")+ ' ' + esc(t("ws.tab_workflow"))+ '</button></div>' +



'<div class="ws-filters" id="wsFilters">' +



'<div class="cside-proj ws-nhom-bar" id="wsGroup"></div>' +



'<button type="button" class="ws-ico ws-search-btn" id="wsSearchBtn" aria-controls="wsSearch" ' +
'aria-expanded="' +(S.q?"true":"false")+ '" ' +
'title="' + esc(t("ws.search_ph"))+ '" aria-label="' + esc(t("ws.search_ph"))+ '">' + ic("search")+ '</button>' +



'<input class="ws-search" id="wsSearch" data-esc' +(S.q?"":" hidden")+ ' value="' + esc(S.q)+ '" placeholder="' + esc(t("ws.search_ph"))+ '">' +
'</div>' +


'<div class="ws-list" id="wsList">' + dangTaiHtml("ws.loading_list")+ '</div>' +
'<div class="ws-resize ws-resize-left" data-resize="left" role="separator" aria-orientation="vertical" tabindex="0" ' +
'aria-label="' + esc(t("ws.resize_list"))+ '" title="' + esc(t("ws.resize_hint"))+ '"></div>' +
'<div class="ws-left-foot"><button type="button" class="ws-btn" id="wsNew">' + ic("plus")+ ' ' + esc(t("ws.new_item"))+ '</button>' +
'<button type="button" class="ws-btn" id="wsImport">' + ic("upload-cloud")+ ' ' + esc(t("ws.upload_agent"))+ '</button>' +
'<button type="button" class="ws-btn" id="wsStore">' + ic("package")+ ' Javis Store</button></div>' +
'</aside>' +
'<div class="ws-main">' +
'<div class="ws-bar">' +
'<button type="button" class="ws-ico" id="wsLeftBtn" title="' + esc(t("ws.toggle_list"))+ '">' + ic("panel-left")+ '</button>' +
'<button type="button" class="ws-btn" id="wsFiles">' + ic("paperclip")+ ' ' + esc(t("ws.files_links"))+ '</button>' +
'<button type="button" class="ws-btn" id="wsNewChat">' + esc(t("sess.new_chat"))+ '</button>' +


'<button type="button" class="ws-ico lat" id="wsRightBtn" title="' + esc(t("ws.toggle_panel"))+ '">' + ic("panel-left")+ '</button>' +
'</div>' +
'<div class="ws-id" id="wsIdentity">' + dangTaiHtml("ws.loading_chat")+ '</div>' +



'<div class="ws-onboard" id="wsOnboard" hidden></div>' +
'<div class="ws-slot" id="wsSlot"></div>' +



'<div class="ws-edit" id="wsEdit" data-ne-host></div>' +
'</div>' +
'<aside class="ws-right" id="wsRight">' +
'<button type="button" class="ws-ico ws-panel-close" aria-label="' + esc(t("common.close"))+ '">' + ic("x")+ '</button>' +
'<div class="ws-resize ws-resize-right" data-resize="right" role="separator" aria-orientation="vertical" tabindex="0" ' +
'aria-label="' + esc(t("ws.resize_panel"))+ '" title="' + esc(t("ws.resize_hint"))+ '"></div>' +


'<div class="cside-tabs ws-rtabs">' +
'<button type="button" class="cside-tab" data-rtab="lichsu">' + ic("history")+ ' ' + esc(t("ws.tab_history"))+ '</button>' +
'<button type="button" class="cside-tab" data-rtab="viec">' + ic("list-todo")+ ' ' + esc(t("ws.tab_jobs"))+ '</button>' +
'<button type="button" class="cside-tab" data-rtab="cai">' + ic("settings")+ ' ' + esc(t("ws.tab_settings"))+ '</button>' +
'</div>' +
'<div class="cside-pane ws-rpane" data-rpane="cai" id="wsRightSet"></div>' +
'<div class="cside-pane ws-rpane" data-rpane="lichsu" id="wsRightHistory"></div>' +
'<div class="cside-pane ws-rpane" data-rpane="viec" id="wsRightJobs"></div>' +
'</aside>' +
'</div>';
if(opts&&opts.borrow)opts.borrow(el.querySelector("#wsSlot"));
el.querySelectorAll("[data-loai]").forEach(function(b){b.onclick=function(){S.loai=b.dataset.loai;S.nhom="";S.hien=TRANG;luuChon();chonSan();veTrai();chonMacDinh();};});
noiODoTim(el);
el.querySelectorAll("[data-rtab]").forEach(function(b){b.onclick=function(){chonTabPhai(b.dataset.rtab);};});
el.querySelector(".ws-panel-close").onclick=function(){datPhai(false);};
el.querySelector("#wsNew").onclick=function(){taoMoi(S.loai);};
el.querySelector("#wsImport").onclick=function(){
if(window.JavisStudio)window.JavisStudio.importItems(async function(){
if(!active)return;
await taiDanhSach();chonSan();veTrai();chonMacDinh();
});
};


el.querySelector("#wsFiles").onclick=function(){
if(!ready||!window.JavisChatSide)return;
var x=dangChon();
if(S.loai==="agent"&&x&&window.JavisChatSide.moTaiLieu)window.JavisChatSide.moTaiLieu(x.slug,x.name);
else window.JavisChatSide.moKhungCuoc();
};
el.querySelector("#wsStore").onclick=function(){nhom("packs",function(){if(window.JavisPacks&&window.JavisPacks.moKho)window.JavisPacks.moKho(S.loai,"workspace",t("page.workspace.label"));});};
el.querySelector("#wsNewChat").onclick=function(){var x=dangChon();if(x)moPhien(x,true);};
var page=el.querySelector("#wsPage");
el.querySelector("#wsLeftBtn").onclick=function(){page.classList.toggle("left-open");};
el.querySelector("#wsRightBtn").onclick=function(){datPhai(!phaiDangHien());};



el.querySelector("#wsRightHistory").addEventListener("click",function(e){
if(!manRong()&&e.target.closest&&e.target.closest(".cside-item"))datPhai(false);
});


if(manRong()&&!nhoPhaiHien())page.classList.add("right-open");
theoKhoMan();

apBeRong(page);
noiKeoBien(page);


page.addEventListener("click",function(e){
if(e.target !==page)return;
page.classList.remove("left-open");page.classList.remove("right-open");
});


try{var l=localStorage.getItem("javis_ws_loai");if(l==="agent"||l==="workflow")S.loai=l;S.chon.agent=localStorage.getItem("javis_ws_agent");S.chon.workflow=localStorage.getItem("javis_ws_workflow");}catch(e){}
try{var r=localStorage.getItem("javis_ws_rtab");S.tabPhai=TAB_PHAI.indexOf(r)>=0?r:"lichsu";}catch(e){S.tabPhai="lichsu";}


S.tabCua={agent:S.tabPhai,workflow:"cai"};
S.tabPhai=S.tabCua[S.loai]||S.tabPhai;
chonTabPhai(S.tabPhai);
nhoPhienTruoc();
var lanNay=lanDung;
taiDanhSach().then(function(moi){if(moi===false||lanNay !==lanDung)return;if(pendingCommand){var cmd=pendingCommand;pendingCommand=null;selectCommand(cmd);}else{chonSan();veTrai();chonMacDinh();}}).catch(function(){if(lanNay !==lanDung)return;if(pendingCommand){pendingCommand.resolve(false);pendingCommand=null;}veLoi(t("ws.err_list"));});
}
async function selectCommand(cmd){
S.loai=cmd.kind;S.chon[cmd.kind]=cmd.slug;S.q="";S.nhom="";
luuChon();veTrai();
var item=dangChon();
if(!item){cmd.resolve(false);return;}
cmd.resolve(await moPhien(item,false,cmd.sid));
}



function openCommand(kind,slug,sid){
return new Promise(function(resolve){
var cmd={kind:kind,slug:slug,sid:sid||"",resolve:resolve};
if(active){selectCommand(cmd);return;}
if(!window.JavisNav){resolve(false);return;}
if(pendingCommand)pendingCommand.resolve(false);
pendingCommand=cmd;
window.JavisNav.go("workspace");
});
}




function openTab(kind){
var loai=kind==="workflow"?"workflow":"agent";



S.loai=loai;S.nhom="";
luuChon();
if(active){chonSan();veTrai();chonMacDinh();return true;}
if(!window.JavisNav)return false;
window.JavisNav.go("workspace");
return true;
}
function luuChon(){try{localStorage.setItem("javis_ws_loai",S.loai);if(S.chon.agent)localStorage.setItem("javis_ws_agent",S.chon.agent);if(S.chon.workflow)localStorage.setItem("javis_ws_workflow",S.chon.workflow);}catch(e){}}





function moODoTim(el,mo){
var o=el.querySelector("#wsSearch"),nut=el.querySelector("#wsSearchBtn");
if(!o||!nut)return;
o.hidden=!mo;
nut.setAttribute("aria-expanded",mo?"true":"false");
if(mo)o.focus();else nut.focus();
}
function noiODoTim(el){
var o=el.querySelector("#wsSearch"),nut=el.querySelector("#wsSearchBtn");
if(!o||!nut)return;
nut.onclick=function(){if(o.hidden)moODoTim(el,true);else if(!o.value.trim())moODoTim(el,false);else o.focus();};
o.oninput=function(e){S.q=e.target.value;S.hien=TRANG;veDanhSach();};
o.onblur=function(){if(!o.value.trim()){o.hidden=true;nut.setAttribute("aria-expanded","false");}};
o.onkeydown=function(e){
if(e.key !=="Escape"&&e.key !=="Esc")return;
e.preventDefault();e.stopPropagation();
o.value="";S.q="";S.hien=TRANG;veDanhSach();moODoTim(el,false);
};
}





function traCayThuMuc(){try{if(window.JavisVaultPanel)window.JavisVaultPanel.giveBack();}catch(e){}}
function chonTabPhai(tab){
var el=S.el;if(!el)return;
S.tabPhai=TAB_PHAI.indexOf(tab)>=0?tab:"cai";
if(S.tabPhai==="viec"&&S.loai !=="agent")S.tabPhai="cai";
if(S.tabCua)S.tabCua[S.loai]=S.tabPhai;

if(S.loai !=="workflow"){try{localStorage.setItem("javis_ws_rtab",S.tabPhai);}catch(e){}}
el.querySelectorAll("[data-rtab]").forEach(function(b){b.classList.toggle("active",b.dataset.rtab===S.tabPhai);});
el.querySelectorAll("[data-rpane]").forEach(function(p){p.classList.toggle("on",p.dataset.rpane===S.tabPhai);});
var jb=el.querySelector('[data-rtab="viec"]');
if(jb)jb.hidden=S.loai !=="agent";

traCayThuMuc();
if(S.tabPhai==="viec")ganCongViec(dangChon());


else if(_congViec){_congViec.destroy();_congViec=null;}
}


var _congViec=null;
function ganCongViec(item){
var host=S.el&&S.el.querySelector("#wsRightJobs");
if(_congViec){_congViec.destroy();_congViec=null;}
if(!host)return;
if(!item||S.loai !=="agent"||!window.JavisAgentJobs){host.innerHTML="";return;}
_congViec=window.JavisAgentJobs.mount(host,{slug:item.slug,name:item.name||item.slug,brain:brain,
noAssign:!!item.system,

agents:function(){
return S.agents.filter(function(a){return a.slug !==item.slug;})
.map(function(a){return{slug:a.slug,name:a.name||a.slug};});
},
openChat:function(sid){var x=dangChon();if(x)moPhien(x,false,sid);},

liveTurn:function(){return window.JavisChatLive?window.JavisChatLive.turn():null;},
openTeam:function(teamId,taskId){

nhom(["congviec","teams"],function(){
if(window.JavisTeams&&window.JavisTeams.open)window.JavisTeams.open(teamId,taskId);
});
},
openWork:function(){if(window.JavisNav&&window.JavisNav.go)window.JavisNav.go("kanban");},

openWorkflow:function(wfSlug,sid){if(wfSlug)openCommand("workflow",wfSlug,sid||"");}});
}









var KHOA_NHOM_TRONG="javis_ws_nhom_trong";
function khoaTrong(){return brain()+ "|" + S.loai;}
function docNhomTrong(){
try{var o=JSON.parse(localStorage.getItem(KHOA_NHOM_TRONG)||"{}")||{};return(o[khoaTrong()]||[]).slice();}
catch(e){return[];}
}
function luuNhomTrong(ds){
try{
var o=JSON.parse(localStorage.getItem(KHOA_NHOM_TRONG)||"{}")||{};
o[khoaTrong()]=ds;localStorage.setItem(KHOA_NHOM_TRONG,JSON.stringify(o));
}catch(e){}
}
function demNhom(){var m={};danhSach().forEach(function(x){var g=nhomCua(x);m[g]=(m[g]||0)+ 1;});return m;}

function tenCacNhom(){
var dem=demNhom(),ds=Object.keys(dem).filter(function(g){return g !==NHOM_MD;});
docNhomTrong().forEach(function(g){if(g&&g !==NHOM_MD&&ds.indexOf(g)< 0)ds.push(g);});
return ds.sort(function(a,b){return a.localeCompare(b,"vi");});
}
function nhanNhom(g){return !g?t("ws.all_groups"):g===NHOM_MD?t("ws.group_none"):g;}

function chonNhom(g){
S.nhom=g||"";
if(S.loai==="agent"&&S.nhom&&!laLocGia(S.nhom))S.nhom=laKhoa(danhSach(),S.nhom);
S.hien=TRANG;S.tagNote=null;veTrai();
}
function taoNhomMoi(){
var ten=window.prompt(t("ws.group_ask"),"");
if(ten==null)return;
ten=String(ten).trim();
if(!ten)return;
if(ten !==NHOM_MD&&!demNhom()[ten]){
var ds=docNhomTrong();if(ds.indexOf(ten)< 0){ds.push(ten);luuNhomTrong(ds);}
}
chonNhom(ten);
}


async function xoaNhom(g){
var ds=danhSach().filter(function(x){return nhomCua(x)===g;});
if(ds.length&&!window.confirm(t("ws.group_delete_ask",{ten:g,n:ds.length})))return;
for(var i=0;i < ds.length;i++){
var r=await api("/capability/meta",{method:"POST",body:fd({kind:S.loai,slug:ds[i].slug,brain:brain(),group:""})});
if(!r||!r.ok){veLoi((r&&r.error)||t("ws.err_meta"));break;}
}
luuNhomTrong(docNhomTrong().filter(function(x){return x !==g;}));
var th=S.thu[khoaThu()]||[];var j=th.indexOf(g);if(j >=0){th.splice(j,1);luuThu();}
if(S.nhom===g)S.nhom="";
await taiDanhSach();
if(!active)return;
veTrai();veGiua(dangChon());
}
function moBangNhom(neo){
var cs=window.JavisChatSide;if(!cs||!cs.menu)return;
var dem=demNhom();
var rows=[
{label:t("ws.all_groups"),icon:"layers",on:!S.nhom,run:function(){chonNhom("");}},
{label:t("ws.group_none"),icon:"circle",right:String(dem[NHOM_MD]||0),on:S.nhom===NHOM_MD,
run:function(){chonNhom(NHOM_MD);}},
];
var ds=tenCacNhom();
if(ds.length)rows.push({sep:true});
ds.forEach(function(g){
rows.push({label:g,icon:"folder",right:String(dem[g]||0),on:S.nhom===g,
run:function(){chonNhom(g);},
acts:[{icon:"ellipsis-vertical",title:t("ws.group_acts"),
run:function(){moChucNangNhom(neo,g);}}]});
});
rows.push({sep:true});
rows.push({label:t("ws.group_new_row"),run:function(){taoNhomMoi();}});
cs.menu(neo,rows);
}

function moChucNangNhom(neo,g){
var cs=window.JavisChatSide;if(!cs||!cs.menu)return;
cs.menu(neo,[
{label:g,icon:"folder",wrap:true,run:function(){chonNhom(g);}},
{sep:true},
{label:t("ws.group_only"),icon:"folder-open",run:function(){chonNhom(g);}},
{label:t("ws.group_rename"),icon:"pencil",run:function(){doiTenNhom(g);}},
{label:t("ws.group_delete"),icon:"trash-2",run:function(){xoaNhom(g);}},
]);
}
function veThanhNhom(el){
var bar=el.querySelector("#wsGroup");if(!bar)return;
if(S.loai==="agent"){veThanhTag(bar);return;}
var icNhom=!S.nhom?"layers":S.nhom===NHOM_MD?"circle":"folder";
bar.innerHTML=
'<button type="button" class="cs-proj-cur" title="' + esc(t("ws.group_pick_title"))+ '">' +
'<span class="cs-proj-name">' + ic(icNhom)+ ' ' + esc(nhanNhom(S.nhom))+ '</span>' +
'<span class="cs-proj-caret">' + ic("chevron-down")+ '</span></button>' +
(S.nhom?'<button type="button" class="cs-proj-x" title="' + esc(t("ws.group_clear_title"))+ '">' + ic("x")+ '</button>':'')+
'<button type="button" class="cs-proj-add" title="' + esc(t("ws.group_add_title"))+ '">' + ic("folder-plus")+ '</button>';
var cur=bar.querySelector(".cs-proj-cur");if(cur)cur.onclick=function(e){moBangNhom(e.currentTarget);};
var x=bar.querySelector(".cs-proj-x");if(x)x.onclick=function(){chonNhom("");};
var add=bar.querySelector(".cs-proj-add");if(add)add.onclick=function(){taoNhomMoi();};
}





function nhanTag(k){
if(!k)return t("ws.tag_all");
if(k===TAG_NONE)return t("ws.tag_none");
if(k===TAG_AUTO)return t("ws.tag_auto");
var g=demTag(danhSach()).tags.find(function(x){return x.key===k;});
return g?g.ten:k;
}
function veThanhTag(bar){
var ic0=!S.nhom?"layers":S.nhom===TAG_NONE?"circle":S.nhom===TAG_AUTO?"zap":"tag";

bar.innerHTML=
window.JavisTagPicker.barHtml({label:nhanTag(S.nhom),icon:ic0,canClear:!!S.nhom,
pickTitle:t("ws.tag_pick_title"),clearTitle:t("ws.tag_clear_title")})+

(S.tagNote?'<div class="ws-tag-note' +(S.tagNote.loi?" loi":"")+ '" role="status">' +
esc(S.tagNote.msg)+ '<button type="button" class="ws-tag-note-x" title="' + esc(t("common.close"))+ '">' +
ic("x")+ '</button></div>':'')+


packConfirmHtml();
var cur=bar.querySelector(".cs-proj-cur");if(cur)cur.onclick=function(e){moBangTag(e.currentTarget);};
var x=bar.querySelector(".cs-proj-x");if(x)x.onclick=function(){chonNhom("");};
var nx=bar.querySelector(".ws-tag-note-x");if(nx)nx.onclick=function(){S.tagNote=null;veThanhTag(bar);};
bar.querySelectorAll("[data-pack-confirm]").forEach(function(b){
b.onclick=function(){confirmPackAuto(b.getAttribute("data-pack-confirm"),bar);};
});
}
function packConfirmHtml(){
var RA=window.JavisResonanceAgent;
if(!RA||!RA.packConfirmHtml)return "";
var rows=Object.keys(S.rs||{}).map(function(k){return S.rs[k];});
return RA.packConfirmHtml(RA.missingByPack(rows),S.packSaving);
}


function confirmPackAuto(packId,bar){
var RA=window.JavisResonanceAgent;
if(!RA||!RA.confirmPack||!packId||S.packSaving[packId])return false;
S.packSaving[packId]=true;veThanhTag(bar);
RA.confirmPack(packId).then(function(result){
delete S.packSaving[packId];
S.tagNote=result&&result.ok?null
:{loi:true,msg:t("resonance.pack_confirm_failed",{error:(result&&result.error)||""})};
if(active&&S.el)veThanhNhom(S.el);
});
return true;
}
function moBangTag(neo){
var cs=window.JavisChatSide;if(!cs||!cs.menu)return;
var dem=demTag(danhSach());
var rows=[
{label:t("ws.tag_all"),icon:"layers",right:String(danhSach().length),on:!S.nhom,run:function(){chonNhom("");}},
{label:t("ws.tag_none"),icon:"circle",right:String(dem.khong),on:S.nhom===TAG_NONE,
run:function(){chonNhom(TAG_NONE);}},
];
if(window.JavisResonanceAgent){
var soAuto=danhSach().filter(function(x){return autoBat(S.rs,x.slug);}).length;
rows.push({label:t("ws.tag_auto"),icon:"zap",right:String(soAuto),on:S.nhom===TAG_AUTO,
run:function(){chonNhom(TAG_AUTO);}});
}
if(dem.tags.length)rows.push({sep:true});
dem.tags.forEach(function(g){
rows.push({label:g.ten,icon:"tag",right:String(g.n),on:S.nhom===g.key,
run:function(){chonNhom(g.key);},
acts:[{icon:"ellipsis-vertical",title:t("ws.tag_acts"),run:function(){moChucNangTag(neo,g);}}]});
});

if(dem.tags.length > 1&&window.JavisReorder){
rows.push({sep:true});
rows.push({label:t("reorder.menu_tags"),icon:"arrow-up-down",run:function(){
var R=window.JavisReorder;
R.open({title:t("reorder.title_tags"),items:dem.tags.map(function(g){return{id:g.key,label:g.ten,icon:"tag"};}),
save:function(keys){return R.saveTags("tags_agents",keys);}});
}});
}
cs.menu(neo,rows);
}

function moChucNangTag(neo,g){
var cs=window.JavisChatSide;if(!cs||!cs.menu)return;
cs.menu(neo,[
{label:g.ten,icon:"tag",wrap:true,run:function(){chonNhom(g.key);}},
{sep:true},
{label:t("ws.tag_only"),icon:"filter",run:function(){chonNhom(g.key);}},
{label:t("ws.tag_rename"),icon:"pencil",run:function(){doiTenTag(g);}},
{label:t("ws.tag_delete"),icon:"trash-2",run:function(){xoaTag(g);}},
]);
}


function baoKetQuaTag(r,ten){
if(r&&r.ok){S.tagNote=r.merged?{msg:t("ws.tag_merged",{ten:ten}),loi:false}:null;return;}
var hong=(r&&r.failed)||[];
S.tagNote={loi:true,msg:hong.length
?t("ws.tag_partial",{n:hong.length,ds:hong.map(function(f){return f.slug;}).join(", ")})
:((r&&r.error)||t("ws.err_meta"))};
}
async function doiTenTag(g){
var moi=window.prompt(t("ws.tag_rename_ask",{ten:g.ten}),g.ten);
if(moi==null)return;
moi=String(moi).trim();
if(!moi||moi===g.ten)return;
var r;
try{r=await api("/agents/tags/rename",{method:"POST",body:fd({brain:brain(),from_tag:g.ten,to_tag:moi})});}
catch(e){r={ok:false,error:String((e&&e.message)||e)};}
if(S.nhom===g.key&&r&&r.ok)S.nhom=r.tag_key||khoaTag(r.tag||moi);
await taiDanhSach();
if(!active)return;
baoKetQuaTag(r,(r&&r.tag)||moi);
veTrai();veGiua(dangChon());
}
async function xoaTag(g){
var n=danhSach().filter(function(x){return coTag(x,g.key);}).length;
if(n&&!window.confirm(t("ws.tag_delete_ask",{ten:g.ten,n:n})))return;
var r;
try{r=await api("/agents/tags/delete",{method:"POST",body:fd({brain:brain(),tag:g.ten})});}
catch(e){r={ok:false,error:String((e&&e.message)||e)};}
if(S.nhom===g.key&&r&&r.ok)S.nhom="";
await taiDanhSach();
if(!active)return;
baoKetQuaTag(r,g.ten);
veTrai();veGiua(dangChon());
}

function veTrai(){
var el=S.el;if(!el)return;
el.querySelectorAll("[data-loai]").forEach(function(b){b.classList.toggle("on",b.dataset.loai===S.loai);});
if(S.loai==="agent"){


if(S.nhom&&!laLocGia(S.nhom)){
var kLoc=laKhoa(danhSach(),S.nhom);
S.nhom=danhSach().some(function(x){return coTag(x,kLoc);})?kLoc:"";
}
}else{
var nhoms=demNhom();

var trong=docNhomTrong(),conTrong=trong.filter(function(g){return !nhoms[g];});
if(conTrong.length !==trong.length)luuNhomTrong(conTrong);
if(S.nhom&&!nhoms[S.nhom]&&conTrong.indexOf(S.nhom)< 0)S.nhom="";
}
veThanhNhom(el);
el.querySelector("#wsNew").innerHTML=ic("plus")+ " " + esc(S.loai==="agent"?t("ws.new_agent"):t("ws.new_workflow"));
el.querySelector("#wsImport").innerHTML=ic("upload-cloud")+ ' ' + esc(t(S.loai==="agent"?"ws.upload_agent":"ws.upload_workflow"));
veDanhSach();
}




function dangChay(slug){
return Object.keys(S.tienDo).some(function(sid){
return S.sessionCuaPhien[sid]===slug&&S.tienDo[sid]&&S.tienDo[sid].trang_thai==="dang";
});
}











function veDanhSach(){
var el=S.el;if(!el)return;
var laTag=S.loai==="agent";
var ds=loc(danhSach(),S.q,S.nhom,laTag,S.rs),chon=S.chon[S.loai];
var host=el.querySelector("#wsList");
var trong=(S.q||S.nhom||laTag)?[]:docNhomTrong();

if(!daTai&&!ds.length){anTheMini();host.__wsHtml=null;host.innerHTML=dangTaiHtml("ws.loading_list");return;}
if(!ds.length&&!trong.length){
var nhomTrong=!laTag&&!!(S.nhom&&!S.q&&docNhomTrong().indexOf(S.nhom)>=0);
anTheMini();host.__wsHtml=null;
host.innerHTML='<div class="ws-empty">' + esc(t(nhomTrong?"ws.group_empty_hint":"ws.empty"))+ '</div>';
return;
}
if(S.hien < TRANG)S.hien=TRANG;



var html="",daVe=0,tong=0;
var can=laTag&&S.jc?function(x){var c=S.jc[x.slug];return !!(c&&c.needs_you);}:null;
gomNhom(ds,laTag?(S.nhom||"*"):S.nhom,trong,can).forEach(function(n){
var thu=n.theoNhom&&daThu(n.nhom);
if(n.he){}
else if(n.can)html +='<div class="ws-glabel ws-glabel-need">' + esc(t("ws.grp_needs"))+ '</div>';
else if(n.ghim)html +='<div class="ws-glabel">' + esc(t("ws.grp_pinned"))+ '</div>';
else if(n.theoNhom)html +=nhomHtml(n.nhom,n.items.length,thu);
else if(n.tieuDe)html +='<div class="ws-glabel">' + esc(t("ws.grp_rest"))+ '</div>';
if(thu)return;
tong +=n.items.length;
n.items.forEach(function(x){if(daVe < S.hien){html +=mucHtml(x,chon);daVe++;}});
});
html +=tong > S.hien
?'<button type="button" class="ws-more" id="wsMore">' +
esc(t("sess.more",{so:Math.min(TRANG,tong - S.hien)}))+ '</button>'
:"";






if(host.__wsHtml===html)return;
anTheMini();
host.innerHTML=html;
host.__wsHtml=html;
var nutThem=host.querySelector("#wsMore");
if(nutThem)nutThem.onclick=function(){


var cuon=host.scrollTop;
S.hien +=TRANG;veDanhSach();
var lai=S.el&&S.el.querySelector("#wsList");if(lai)lai.scrollTop=cuon;
};
noiDanhSach(host);
if(laTag)watchCardTags(host);
}


function nhomHtml(g,n,thu){
return '<div class="ws-glabel ws-grp' +(thu?" thu":"")+ '" data-nhom="' + esc(g)+ '">' +
'<button type="button" class="ws-grp-tog" aria-expanded="' +(thu?"false":"true")+
'" title="' + esc(t("ws.group_toggle"))+ '">' + ic("chevron-down")+
'<span class="ws-grp-name">' + esc(g)+ '</span><span class="ws-grp-n">' + n + '</span></button>' +
'<button type="button" class="ws-grp-more" data-gmore="' + esc(g)+ '" title="' + esc(t("ws.group_manage"))+
'" aria-label="' + esc(t("ws.group_manage"))+ '">' + ic("ellipsis-vertical")+ '</button>' +
'</div>';
}


var CHIP_TOI_DA=3;

function chipTagHtml(x,max){
var tg=tagsCua(x);
if(!tg.length)return "";
var cap=max > 0?max:CHIP_TOI_DA;
var hien=tg.slice(0,cap),du=tg.length - hien.length;
return '<span class="ws-tags" aria-label="' + esc(t("ws.tags_aria"))+ '">' +

hien.map(function(g){return '<span class="ws-tag" title="' + esc(g)+ '">' + esc(g)+ '</span>';}).join("")+
(du > 0?'<span class="ws-tag ws-tag-more" title="' + esc(tg.slice(cap).join(", "))+ '">' +
esc(t("ws.tag_more",{n:du}))+ '</span>':"")+ '</span>';
}




var CARD_TAG_MAX=2;
function cardSubInner(x,he,max){
return(he?'<span class="ws-sys">' + esc(t("ws.system_badge"))+ '</span>':"")+ chipTagHtml(x,max);
}
function cardSubHtml(x,he){
var inner=cardSubInner(x,he,CARD_TAG_MAX);
return inner?'<span class="ws-item-sub">' + inner + '</span>':"";
}




function fitCardTags(host){
if(!host||!host.querySelectorAll)return;
S.tagFitW=host.clientWidth;
host.querySelectorAll(".ws-item-sub").forEach(function(sub){
var wrap=sub.closest?sub.closest(".ws-item-wrap"):null;
var btn=wrap&&wrap.querySelector("[data-slug]"),end=wrap&&wrap.querySelector(".ws-item-end");
var x=btn&&danhSach().find(function(m){return m.slug===btn.dataset.slug;});
var tg=x?tagsCua(x):[];
if(!tg.length||!end||!sub.getBoundingClientRect)return;
var room=Math.floor(end.getBoundingClientRect().left - sub.getBoundingClientRect().left - 8);
if(!(room > 0)||!sub.clientWidth)return;
sub.style.paddingRight="0";sub.style.maxWidth=room + "px";
var he=wrap.classList.contains("he");
sub.classList.add("measure");
for(var k=Math.min(tg.length,CHIP_TOI_DA);k >=1;k--){
sub.innerHTML=cardSubInner(x,he,k);
var box=sub.querySelector(".ws-tags");
if(k===1||!box||box.scrollWidth <=box.clientWidth + 1)break;
}
sub.classList.remove("measure");
});
}
function watchCardTags(host){
fitCardTags(host);
if(typeof ResizeObserver==="undefined"||S.tagRoHost===host)return;
if(S.tagRo)S.tagRo.disconnect();
S.tagRoHost=host;


S.tagRo=new ResizeObserver(function(){
var w=host.clientWidth;
if(typeof w==="number"&&w > 0&&w===S.tagFitW)return;
fitCardTags(host);
});
S.tagRo.observe(host);
}




function gioNgan(ts,now){
ts=Number(ts)||0;
if(!ts)return "";
var d=new Date(ts*1000),n=now?new Date(now):new Date();
var p2=function(v){return(v < 10?"0":"")+ v;};
var cungNgay=function(a,b){return a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate();};
if(cungNgay(d,n))return p2(d.getHours())+ ":" + p2(d.getMinutes());
var hqua=new Date(n.getFullYear(),n.getMonth(),n.getDate()- 1);
if(cungNgay(d,hqua))return t("ws.yesterday");
return p2(d.getDate())+ "/" + p2(d.getMonth()+ 1)+(d.getFullYear()!==n.getFullYear()?"/" + d.getFullYear():"");
}
function gioNhanHtml(ts){
var g=gioNgan(ts);
if(!g)return "";
var full="";
try{full=new Date(Number(ts)*1000).toLocaleString();}catch(e){}
return '<span class="ws-item-time" title="' + esc(t("ws.last_chat",{when:full}))+ '">' + esc(g)+ '</span>';
}
function mucHtml(x,chon){



var chay=S.loai==="workflow"&&dangChay(x.slug);


var phu=S.loai==="agent"?"":(x.group||"Chung")+ " · " + cacBuoc(x).length + " " + t("studio.steps");
if(chay)phu +=" · " + t("ws.running");







var laAgent=S.loai==="agent";
var he=laAgent&&!!x.system;
var tg=laAgent?tagsCua(x):[];
var bd=laAgent&&S.jc&&window.JavisAgentJobs&&window.JavisAgentJobs.badgeHtml
?window.JavisAgentJobs.badgeHtml(S.jc[x.slug]):"";

var coTt=!!bd;

var jst=laAgent&&S.jc&&window.JavisAgentJobs&&window.JavisAgentJobs.statusOf
?window.JavisAgentJobs.statusOf(S.jc[x.slug]):"";
var title=laAgent?[x.name,x.role||""].concat(tg.length?[t("ws.tags_aria")+ ": " + tg.join(", ")]:[])
.filter(Boolean).join("\n"):"";
var nTin=laAgent?chuaDoc(x.slug):0;
var info=laAgent?agentInfoHtml(x,tg):"";
return '<div class="ws-item-wrap' +(x.pinned?" ghim":"")+(he?" he":"")+(coTt?" co-tt":"")+(nTin?" has-unread":"")+
(laAgent?" has-end":"")+(info?" has-info":"")+ '"' +(jst?' data-st="' + jst + '"':"")+ '>' +
'<button type="button" class="ws-item' +(x.slug===chon?" on":"")+ '" aria-pressed="' +(x.slug===chon)+ '" data-slug="' + esc(x.slug)+ '"' +
(title?' title="' + esc(title)+ '"':"")+ '>' +
'<span class="ws-item-ic">' +(laAgent?avatar(x,40)
:(chay?ic("loader",{cls:"ic-spin",title:t("ws.running")}):ic("workflow")))+ '</span>' +
'<span class="ws-item-text"><span class="ws-item-top"><strong>' + esc(x.name)+ '</strong></span>' +
(laAgent?cardSubHtml(x,he):"")+
(phu?'<small>' + esc(phu)+ '</small>':"")+
(coTt?'<span class="ws-item-tt">' + bd + '</span>':"")+ '</span>' +
'</button>' +



(laAgent?'<div class="ws-item-end">' + gioNhanHtml(x.last_chat_at)+ tinHtml(x)+

(window.JavisResonanceAgent
?window.JavisResonanceAgent.rowToggleHtml(he?coreAutoRow(x):S.rs[x.slug],
{saving:!he&&!!S.rsSaving[x.slug],locked:he}):"")+ '</div>':"")+
(he?"":'<button type="button" class="ws-item-more" data-more="' + esc(x.slug)+ '" title="' +
esc(t("ws.manage"))+ '" aria-label="' + esc(t("ws.manage"))+ '">' + ic("ellipsis-vertical")+ '</button>')+
info + '</div>';
}


function agentInfoHtml(x,tg){
var J=typeof window !=="undefined"&&window.JavisInfo;
var role=String(x.role||"").trim();
if(!J||(!role&&!tg.length))return "";
return '<span class="ws-item-info">' + J.btn(t("ws.about_agent",{ten:x.name||x.slug}))+
J.body('<p class="ws-info-name"><strong>' + esc(x.name||x.slug)+ '</strong></p>' +
(role?'<p class="ws-info-role">' + esc(role)+ '</p>':"")+
(tg.length?'<p class="ws-info-tags">' + esc(t("ws.tags_aria"))+ ": " + esc(tg.join(", "))+ '</p>':""))+
'</span>';
}


function noiDanhSach(host){
host.querySelectorAll("[data-slug]").forEach(function(b){
b.addEventListener("mouseenter",function(){
hienTheMini(b);

var x=danhSach().find(function(m){return m.slug===b.dataset.slug;});
var sid=x&&_phienGanNhat[khoaGanNhat(x)];
try{if(sid&&window.JavisSessions&&window.JavisSessions.prefetch)window.JavisSessions.prefetch(sid);}catch(e){}
});
b.addEventListener("mouseleave",anTheMini);
b.addEventListener("focus",function(){hienTheMini(b);});
b.addEventListener("blur",anTheMini);
b.onclick=function(){
S.chon[S.loai]=b.dataset.slug;luuChon();veDanhSach();moPhien(dangChon(),false);


if(heptLai())S.el.querySelector("#wsPage").classList.remove("left-open");
};
});
host.querySelectorAll("[data-more]").forEach(function(b){
b.onclick=function(e){
e.stopPropagation();
var x=danhSach().find(function(m){return m.slug===b.dataset.more;});
if(x)moMenuMuc(x,b);
};
});
host.querySelectorAll(".ws-grp-tog").forEach(function(b){
b.onclick=function(){
var cuon=host.scrollTop;
latThu(b.parentNode.dataset.nhom);veDanhSach();
var lai=S.el&&S.el.querySelector("#wsList");if(lai)lai.scrollTop=cuon;
};
});
host.querySelectorAll("[data-gmore]").forEach(function(b){
b.onclick=function(e){e.stopPropagation();moMenuCuaNhom(b.dataset.gmore,b);};
});


host.querySelectorAll(".ws-rs-toggle").forEach(function(box){
box.onclick=function(e){e.stopPropagation();};
box.onchange=function(){
var wantOn=box.checked;
box.checked=!wantOn;
doiAuto(box.dataset.rs,wantOn);
};
});

host.querySelectorAll(".ws-rs-confirm").forEach(function(b){
b.onclick=function(e){
e.stopPropagation();
S.chon[S.loai]=b.dataset.rsOpen;luuChon();veDanhSach();moPhien(dangChon(),false);
chonTabPhai("cai");
datPhai(true,true);
};
});
}




















function dongMenu(){
if(!S.menu)return;
try{S.menu.remove();}catch(e){}
S.menu=null;
document.removeEventListener("click",dongMenuNgoai,true);
document.removeEventListener("keydown",dongMenuEsc,true);
window.removeEventListener("resize",dongMenu);
window.removeEventListener("scroll",dongMenu,true);
}
function dongMenuNgoai(e){if(S.menu&&!S.menu.contains(e.target))dongMenu();}
function dongMenuEsc(e){if(e.key==="Escape"){e.stopPropagation();dongMenu();}}

function moMenuMuc(item,neo){moMenuKhung(neo,function(m){veMenuGoc(item,m);});}



function moMenuCuaNhom(g,neo){
moMenuKhung(neo,function(m){
var so=danhSach().filter(function(x){return nhomCua(x)===g;}).length;
m.innerHTML='<div class="ws-menu-head">' + esc(g)+ ' · ' + so + '</div>' +
nutMenu("folder-open",t("ws.group_only"),"chi")+
nutMenu("pencil",t("ws.group_rename"),"ten")+
nutMenu("trash-2",t("ws.group_delete"),"xoa");
m.querySelector('[data-act="chi"]').onclick=function(){dongMenu();chonNhom(g);};
m.querySelector('[data-act="ten"]').onclick=function(){dongMenu();doiTenNhom(g);};
m.querySelector('[data-act="xoa"]').onclick=function(){dongMenu();xoaNhom(g);};
});
}


async function doiTenNhom(g){
var moi=window.prompt(t("ws.group_rename_ask",{ten:g}),g);
if(moi==null)return;
moi=String(moi).trim();
if(!moi||moi===g)return;
var ds=danhSach().filter(function(x){return nhomCua(x)===g;});
for(var i=0;i < ds.length;i++){
var r=await api("/capability/meta",{method:"POST",body:fd({kind:S.loai,slug:ds[i].slug,brain:brain(),group:moi})});
if(!r||!r.ok){veLoi((r&&r.error)||t("ws.err_meta"));break;}
}
var th=S.thu[khoaThu()]||[];var j=th.indexOf(g);if(j >=0){th[j]=moi;luuThu();}
var tr=docNhomTrong();var k=tr.indexOf(g);if(k >=0){tr[k]=moi;luuNhomTrong(tr);}
if(S.nhom===g)S.nhom=moi;
await taiDanhSach();
if(!active)return;
veTrai();veGiua(dangChon());
}
function moMenuKhung(neo,ve){
dongMenu();
var m=document.createElement("div");
m.className="ws-menu";
m.setAttribute("role","menu");
S.menu=m;
document.body.appendChild(m);
ve(m);
datChoMenu(m,neo);


setTimeout(function(){
if(!S.menu)return;
document.addEventListener("click",dongMenuNgoai,true);
document.addEventListener("keydown",dongMenuEsc,true);
window.addEventListener("resize",dongMenu);
window.addEventListener("scroll",dongMenu,true);
},0);
}
function datChoMenu(m,neo){
var r=neo.getBoundingClientRect();
var w=m.offsetWidth||220,h=m.offsetHeight||180;
var x=Math.min(r.right - w,window.innerWidth - w - 8);
var y=r.bottom + 4;
if(y + h > window.innerHeight - 8)y=Math.max(8,r.top - h - 4);
m.style.left=Math.max(8,x)+ "px";
m.style.top=y + "px";
}
function nutMenu(icon,chu,cls){
return '<button type="button" role="menuitem" class="ws-menu-it' +(cls?" " + cls:"")+
'" data-act="' + cls + '">' + ic(icon)+ '<span>' + esc(chu)+ '</span></button>';
}
function veMenuGoc(item,m){
var ghim=!!item.pinned,laTag=S.loai==="agent";

var rsRow=laTag?S.rs[item.slug]:null;
var coAuto=!!(rsRow&&rsRow.status !=="missing"&&rsRow.status !=="retired");
var autoOn=!!(rsRow&&rsRow.enabled&&rsRow.status==="active");
m.innerHTML=
'<div class="ws-menu-head">' + esc(item.name)+ '</div>' +
(coAuto?nutMenu("zap",t(autoOn?"resonance.auto_menu_on":"resonance.auto_menu_off")+
(S.rsSaving[item.slug]?" · " + t("resonance.t0_saving"):""),"auto"):"")+
nutMenu("pin",ghim?t("ws.unpin"):t("ws.pin"),"ghim")+

(laTag?(tatDen(S.un[item.slug])
?nutMenu("bell",t("ws.unmute")+(tatDen(S.un[item.slug])> 0?" · " + t("ws.muted_until",{luc:gioTat(tatDen(S.un[item.slug]))}):""),"tb")
:nutMenu("bell-off",t("ws.mute"),"tb")):"")+
(laTag?nutMenu("tag",t("ws.tag_menu"),"nhom"):nutMenu("folder",t("ws.move_group"),"nhom"))+
nutMenu("pencil",t("ws.edit"),"sua")+
nutMenu("trash-2",t("common.delete"),"xoa");
m.querySelector('[data-act="ghim"]').onclick=function(){
dongMenu();datMeta(item,{pinned:ghim?"0":"1"});
};
var ma=m.querySelector('[data-act="auto"]');
if(ma){
ma.setAttribute("role","menuitemcheckbox");
ma.setAttribute("aria-checked",autoOn?"true":"false");
ma.title=t("resonance.auto_desc");
ma.onclick=function(){dongMenu();doiAuto(item.slug,!autoOn);};
}
var mt=m.querySelector('[data-act="tb"]');
if(mt)mt.onclick=function(){
if(tatDen(S.un[item.slug])){dongMenu();datTat(item,"off");}else veMenuTat(item,m);
};
m.querySelector('[data-act="nhom"]').onclick=function(){if(laTag)veMenuTag(item,m);else veMenuNhom(item,m);};
m.querySelector('[data-act="sua"]').onclick=function(){dongMenu();suaMuc(item);};
m.querySelector('[data-act="xoa"]').onclick=function(){dongMenu();xoaMuc(item);};
}
function gioTat(ts){
try{return new Date(Number(ts)*1000).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});}catch(e){return "";}
}

function veMenuTat(item,m){
var CHON=[["1h","ws.mute_1h"],["4h","ws.mute_4h"],["8am","ws.mute_8am"],["forever","ws.mute_forever"]];
m.innerHTML=
'<button type="button" class="ws-menu-it quay" data-act="quay">' + ic("chevron-left")+
'<span>' + esc(t("ws.mute"))+ '</span></button>' +
CHON.map(function(c){
return '<button type="button" role="menuitem" class="ws-menu-it" data-tat="' + c[0]+ '"><span>' + esc(t(c[1]))+ '</span></button>';
}).join("");
m.querySelector('[data-act="quay"]').onclick=function(){veMenuGoc(item,m);};
m.querySelectorAll("[data-tat]").forEach(function(b){
b.onclick=function(){dongMenu();datTat(item,b.dataset.tat);};
});
}


function veMenuNhom(item,m){
var nhom=[];
danhSach().forEach(function(x){
var g=(x.group||"Chung").trim();
if(g&&nhom.indexOf(g)< 0)nhom.push(g);
});


docNhomTrong().forEach(function(g){if(g&&nhom.indexOf(g)< 0)nhom.push(g);});
nhom.sort(function(a,b){return a.localeCompare(b,"vi");});
var hien=(item.group||"Chung").trim();
m.innerHTML=
'<button type="button" class="ws-menu-it quay" data-act="quay">' + ic("chevron-left")+
'<span>' + esc(t("ws.move_group"))+ '</span></button>' +
nhom.map(function(g){
return '<button type="button" role="menuitem" class="ws-menu-it' +(g===hien?" on":"")+
'" data-nhom="' + esc(g)+ '">' + ic(g===hien?"folder-open":"folder")+
'<span>' + esc(g)+ '</span></button>';
}).join("")+
'<button type="button" role="menuitem" class="ws-menu-it" data-act="moi">' + ic("folder-plus")+
'<span>' + esc(t("ws.group_new"))+ '</span></button>';
m.querySelector('[data-act="quay"]').onclick=function(){veMenuGoc(item,m);};
m.querySelector('[data-act="moi"]').onclick=function(){
var ten=window.prompt(t("ws.group_ask"),hien);
dongMenu();
if(ten&&ten.trim()&&ten.trim()!==hien)datMeta(item,{group:ten.trim()});
};
m.querySelectorAll("[data-nhom]").forEach(function(b){
b.onclick=function(){
dongMenu();
if(b.dataset.nhom !==hien)datMeta(item,{group:b.dataset.nhom});
};
});
}






function dongChonTag(item,ds){
var cua=tagCap(item),coKhoa=new Set(cua.map(function(p){return p.key;}));
var tatCa=demTag(ds).tags.map(function(g){return{ten:g.ten,key:g.key};});
var daCo=new Set(tatCa.map(function(g){return g.key;}));
cua.forEach(function(p){if(!daCo.has(p.key)){daCo.add(p.key);tatCa.push({ten:p.ten,key:p.key});}});
tatCa=thuTuTag(tatCa);
return tatCa.map(function(g){return{ten:g.ten,key:g.key,on:coKhoa.has(g.key)};});
}
function veMenuTag(item,m,focusKhoa){
var TP=window.JavisTagPicker;
m.innerHTML=TP.pickerHtml(dongChonTag(item,danhSach()));
var dang=false;
async function doi(fields,giuKhoa){
if(dang)return;dang=true;
var body={kind:"agent",slug:item.slug,brain:brain()};
Object.keys(fields).forEach(function(k){body[k]=fields[k];});
var r;
try{r=await api("/capability/meta",{method:"POST",body:fd(body)});}
catch(e){r={ok:false,error:String((e&&e.message)||e)};}
dang=false;
if(!r||!r.ok){S.tagNote={loi:true,msg:(r&&r.error)||t("ws.err_meta")};}
else{S.tagNote=null;item.tags=r.tags||[];item.tag_keys=r.tag_keys;}
await taiDanhSach();
if(!active)return;
veTrai();veGiua(dangChon());
var moi=danhSach().find(function(x){return x.slug===item.slug;})||item;
if(S.menu===m)veMenuTag(moi,m,giuKhoa);
}

TP.bind(m,{
back:function(){veMenuGoc(item,m);},
add:function(ten){doi({add_tags:JSON.stringify([ten])},TP.FOCUS_INPUT);},
toggle:function(g,on,key){doi(on?{remove_tags:JSON.stringify([g])}:{add_tags:JSON.stringify([g])},key);},
},focusKhoa);
}




async function datMeta(item,fields){
var body={kind:S.loai,slug:item.slug,brain:brain()};
Object.keys(fields).forEach(function(k){body[k]=fields[k];});
var r=await api("/capability/meta",{method:"POST",body:fd(body)});
if(!r||!r.ok){veLoi((r&&r.error)||t("ws.err_meta"));return;}
await taiDanhSach();
if(!active)return;



veTrai();veGiua(dangChon());
}



function suaMuc(item){
if(!window.JavisStudio)return;
var xong={onSaved:async function(){await sauLuu(item,S.loai);}};
if(S.loai==="agent")window.JavisStudio.editAgent(item,xong);
else window.JavisStudio.editWorkflow(item,xong);
}
async function xoaMuc(item){
var hoi=S.loai==="agent"?t("studio.del_ag",{ten:item.name})
:t("studio.del_wf",{ten:item.name});
if(!confirm(hoi))return;
await api(S.loai==="agent"?"/agents/delete":"/workflows/delete",
{method:"POST",body:fd({slug:item.slug,brain:brain()})});
if(S.chon[S.loai]===item.slug)S.chon[S.loai]=null;
await taiDanhSach();
if(!active)return;
chonSan();veTrai();chonMacDinh();
}


function chonSan(){
var ds=danhSach();
if(ds.length&&!ds.some(function(x){return x.slug===S.chon[S.loai];}))S.chon[S.loai]=ds[0].slug;
}
function chonMacDinh(){
var ds=danhSach();




if(!ds.length){chatReady(false);veGiua(null,t("ws.none_yet"));vePhai(null);return;}
if(!ds.some(function(x){return x.slug===S.chon[S.loai];}))S.chon[S.loai]=ds[0].slug;
var v=docViTri();
var id=v&&v.kind===S.loai&&v.slug===S.chon[S.loai]?v.sessionId:null;
veDanhSach();return moPhien(dangChon(),false,id);
}











function laPhienCongSu(id){return !!(id&&S.sessionCuaPhien[id]);}
function traKhungChat(){
if(!window.JavisSessions)return;
var cur=window.JavisSessions.current();




if(!cur||(!laPhienCongSu(cur)&&cur===_phienTruoc))return;
window.JavisSessions.new();
if(_phienTruoc&&_phienTruoc !==cur&&!laPhienCongSu(_phienTruoc)){
try{window.JavisSessions.open(_phienTruoc);}catch(e){}
}
}


function nhoPhienTruoc(){
try{
var cur=window.JavisSessions&&window.JavisSessions.current();
var v=docViTri();
if(v&&cur===v.sessionId){_phienTruoc=v.mainSessionId||null;return;}
if(cur&&!laPhienCongSu(cur))_phienTruoc=cur;
}catch(e){}
}







async function moPhien(item,moiHan,sidChiDinh){
var ticket=++opening;
chatReady(false);veGiua(item);
if(!item)return false;
var still=function(){return active&&ticket===opening&&conDangXem(item);};





var slow;
var slowCheck=function(){
if(!still()||ready)return;
if(reconnecting()){slow=setTimeout(slowCheck,OPEN_RECHECK_MS);return;}
veLoi(t("ws.err_session_slow"));
};
slow=setTimeout(slowCheck,OPEN_WAIT_MS);
try{



if(!phaiDaVeCho(item))vePhai(item);

if(moiHan&&window.JavisSessions&&window.JavisSessions.blank)window.JavisSessions.blank();
var b=encodeURIComponent(brain()),ch=kenh(item),id=sidChiDinh||null;
if(!id&&!moiHan&&item.system){

var c=await api("/javis-core/session",{method:"POST",body:fd({brain:brain()}),
signal:abortAfter(CORE_SESSION_WAIT_MS)});
if(!still())return false;
id=c&&c.id;
}
var moSom=null,nho=null;
if(!id&&!moiHan){


nho=!item.system?_phienGanNhat[khoaGanNhat(item)]:null;
if(nho&&window.JavisSessions){
S.sessionCuaPhien[nho]=item.slug;
moSom=window.JavisSessions.open(nho,still);
}
var r=await api("/sessions?brain=" + b + "&channel=" + encodeURIComponent(ch)+ "&limit=1");
if(!still())return false;
if(r.sessions&&r.sessions[0])id=r.sessions[0].id;
}
var phienMoiTao=!id;
if(!id){
var n=await api("/sessions/new",{method:"POST",body:fd({brain:brain(),channel:ch})});
if(!still())return false;




if(!n.id){try{console.warn("POST /sessions/new:",n.error);}catch(e2){}throw new Error(t("ws.err_session"));}
id=n.id;
}
S.sessionCuaPhien[id]=item.slug;
if(moSom&&id===nho)await moSom;

else if(window.JavisSessions)await window.JavisSessions.open(id,still,phienMoiTao?{empty:true}:undefined);
if(!still())return false;
if(!window.JavisSessions||window.JavisSessions.current()!==id)throw new Error(t("ws.err_session"));
if(!item.system)_phienGanNhat[khoaGanNhat(item)]=id;
chatReady(true);
clearOpenError();
luuViTri(id);
if(S.loai==="agent"&&coTinChuaDoc(item.slug))daDoc(item.slug);
if(S.loai==="workflow")veBuoc(item,tienDoHienTai(item));
else ganCongHuong(item,id);
return true;
}catch(e){
if(still()){clearOpenError();veLoi(t("ws.err_session"));if(window.JavisSessions)window.JavisSessions.new();}
return false;
}finally{
clearTimeout(slow);
}
}


var OPEN_WAIT_MS=16000;
var OPEN_RECHECK_MS=2000;


var CORE_SESSION_WAIT_MS=15000;
function reconnecting(){
try{return !!(window.JavisFetchGop&&window.JavisFetchGop.retrying&&window.JavisFetchGop.retrying());}
catch(e){return false;}
}
function abortAfter(ms){
if(typeof AbortController !=="function")return undefined;
var c=new AbortController();
setTimeout(function(){try{c.abort();}catch(e){}},ms);
return c.signal;
}
function clearOpenError(){
var el=S.el&&S.el.querySelector("#wsIdentity");if(!el)return;
el.querySelectorAll(".ws-err, #wsRetry").forEach(function(n){n.remove();});
}
async function chayQuyTrinh(){
var item=dangChon();
if(!ready||S.loai !=="workflow"||!item||!window.JavisSend)return;
var td=tienDoHienTai(item);
if(td.trang_thai==="dang"||td.cho_duyet)return;
var input=document.getElementById("chatInput");


window.JavisSend((input&&input.value.trim())||t("ws.run_default"),{wfRun:true});
}
function veLoi(msg){var el=S.el&&S.el.querySelector("#wsIdentity");if(el){
el.innerHTML +='<small class="ws-err">' + esc(msg)+ '</small><button type="button" class="ws-btn" id="wsRetry">' + esc(t("ws.retry_session"))+ '</button>';
el.querySelector("#wsRetry").onclick=lamLai;
}}




async function lamLai(){
try{await taiDanhSach();}catch(e){if(active){veGiua(dangChon());veLoi(t("ws.err_list"));}return;}
if(!active)return;
chonSan();veTrai();chonMacDinh();
}

function veGiua(item,nhac){
var el=S.el&&S.el.querySelector("#wsIdentity");if(!el)return;

veKhoiDau(!item&&daTai&&!danhSach().length);
if(!item){
el.innerHTML='<strong>' + esc(nhac||t("ws.pick_one"))+ '</strong>';
if(nhac){var o=document.getElementById("chatInput");if(o)o.placeholder=nhac;}
return;
}
el.innerHTML=(S.loai==="agent"?avatar(item,24):ic("workflow"))+ '<div><strong>' + esc(item.name)+ '</strong></div>';
var inp=document.getElementById("chatInput");
if(inp)inp.placeholder=S.loai==="agent"?t("ws.ph_agent",{ten:item.name}):t("ws.ph_workflow");
}







function veKhoiDau(hien){
var el=S.el;if(!el)return;
var main=el.querySelector(".ws-main"),host=el.querySelector("#wsOnboard");
if(main&&main.classList)main.classList.toggle("onboard-on",!!hien);
if(!host)return;
host.hidden=!hien;
if(!hien){host.innerHTML="";return;}
var trong=!S.agents.length&&!S.workflows.length;
var tieu=trong?t("ws.start_title"):t(S.loai==="agent"?"ws.start_no_agent":"ws.start_no_workflow");
host.innerHTML=ic("bot",{cls:"ws-ob-ic",size:"34px"})+
'<h3>' + esc(tieu)+ infoBtn()+ '</h3>' + infoBody(esc(t("ws.start_desc")))+
'<div class="ws-ob-acts">' +
'<button type="button" class="ws-btn primary" id="wsObAgent">' + ic("plus")+ ' ' + esc(t("ws.new_agent"))+ '</button>' +
'<button type="button" class="ws-btn primary" id="wsObWf">' + ic("plus")+ ' ' + esc(t("ws.new_workflow"))+ '</button>' +
'<button type="button" class="ws-btn" id="wsObStore">' + ic("package")+ ' Javis Store</button>' +
'</div>';
var nut=function(id,fn){var b=host.querySelector(id);if(b)b.onclick=fn;};
nut("#wsObAgent",function(){taoMoi("agent");});
nut("#wsObWf",function(){taoMoi("workflow");});
nut("#wsObStore",function(){nhom("packs",function(){if(window.JavisPacks&&window.JavisPacks.moKho)window.JavisPacks.moKho(S.loai,"workspace",t("page.workspace.label"));});});
}




function manRong(){return !window.matchMedia("(max-width: 1060px)").matches;}


var _khoManGan=false;
function theoKhoMan(){
if(_khoManGan||!window.matchMedia)return;
var mq=window.matchMedia("(max-width: 1060px)");
var doi=function(){
var page=active&&S.el&&S.el.querySelector("#wsPage");
if(!page)return;
page.classList.toggle("right-open",manRong()?!nhoPhaiHien():false);
};
if(mq.addEventListener)mq.addEventListener("change",doi);else if(mq.addListener)mq.addListener(doi);
_khoManGan=true;
}
function nhoPhaiHien(){try{return localStorage.getItem("javis_ws_right")==="1";}catch(e){return false;}}
function phaiDangHien(){
var page=S.el&&S.el.querySelector("#wsPage");
if(!page)return false;
return manRong()?!page.classList.contains("right-open"):page.classList.contains("right-open");
}

function datPhai(hien,tamThoi){
var page=S.el&&S.el.querySelector("#wsPage");
if(!page)return;
page.classList.toggle("right-open",manRong()?!hien:!!hien);
if(manRong()&&!tamThoi){try{localStorage.setItem("javis_ws_right",hien?"1":"0");}catch(e){}}
}


var BE_RONG={left:{bien:"--ws-left-w",khoa:"javis_ws_left_w",min:220,max:560},
right:{bien:"--ws-right-w",khoa:"javis_ws_right_w",min:280,max:640}};
var CHAT_TOI_THIEU=360;



var MINI_W=72,NGUONG_MINI=160;


var NGUONG_AN_PHAI=220;
function chanBeRong(ben,w,page){
if(ben==="left"&&w < NGUONG_MINI)return MINI_W;
var c=BE_RONG[ben],tran=c.max;
var tong=page&&page.clientWidth;
if(tong){
tran=Math.min(tran,Math.round(tong*(ben==="left"?0.45:0.5)));

var khac=page.querySelector&&page.querySelector(ben==="left"?"#wsRight":"#wsLeft");
var wk=0;
try{wk=khac&&getComputedStyle(khac).display !=="none"&&getComputedStyle(khac).position !=="absolute"?khac.getBoundingClientRect().width:0;}catch(e){wk=0;}
tran=Math.min(tran,tong - wk - CHAT_TOI_THIEU);
}
return Math.max(c.min,Math.min(tran,Math.round(w)));
}
function apBeRong(page){
Object.keys(BE_RONG).forEach(function(ben){
var v=0;
try{v=parseInt(localStorage.getItem(BE_RONG[ben].khoa)||"0",10)||0;}catch(e){}
if(v)datBeRong(page,ben,chanBeRong(ben,v,page));
});
}
function datBeRong(page,ben,w){
if(w)page.style.setProperty(BE_RONG[ben].bien,w + "px");
else page.style.removeProperty(BE_RONG[ben].bien);
if(ben==="left"){
page.classList.toggle("ws-mini",w===MINI_W);
if(w !==MINI_W)anTheMini();
}
}
function luuBeRong(ben,w,page){
datBeRong(page,ben,w);
try{localStorage.setItem(BE_RONG[ben].khoa,String(w));}catch(e){}
}


function anTheMini(){
var CR=typeof window !=="undefined"?window.JavisColResize:null;
if(CR&&CR.miniTip)CR.miniTip.hide();
}
function hienTheMini(b){
var page=S.el&&S.el.querySelector("#wsPage");
if(!page||!page.classList.contains("ws-mini")||heptLai())return;
anTheMini();
var ten=b.querySelector(".ws-item-top > strong"),phu=b.querySelector(".ws-item-text > small");
var wrap=b.closest(".ws-item-wrap"),gio=wrap&&wrap.querySelector(".ws-item-time");
var anh=b.querySelector(".ws-item-ic");
var x=(S.agents||[]).filter(function(a){return a.slug===b.dataset.slug;})[0];
var tt=S.loai==="agent"&&x&&S.jc&&window.JavisAgentJobs&&window.JavisAgentJobs.statusText
?window.JavisAgentJobs.statusText(S.jc[x.slug]):"";
var st=tt?window.JavisAgentJobs.statusOf(S.jc[x.slug]):"";
window.JavisColResize.miniTip.show(b,{ava:anh?anh.innerHTML:"",name:ten?ten.textContent:"",
time:gio?gio.textContent:"",sub:phu?phu.textContent:(x&&x.role)||"",stText:tt,st:st});
}
function noiKeoBien(page){
page.querySelectorAll("[data-resize]").forEach(function(h){
var ben=h.dataset.resize;
var cot=page.querySelector(ben==="left"?"#wsLeft":"#wsRight");
var batDau=null,tho=0;
h.addEventListener("pointerdown",function(e){
if(e.button !==0||!cot)return;
e.preventDefault();
batDau={x:e.clientX,w:cot.getBoundingClientRect().width};
try{h.setPointerCapture(e.pointerId);}catch(e2){}
page.classList.add("ws-resizing");
});
h.addEventListener("pointermove",function(e){
if(!batDau)return;
var dx=e.clientX - batDau.x;
tho=batDau.w +(ben==="left"?dx:-dx);
datBeRong(page,ben,chanBeRong(ben,tho,page));

if(ben==="right"&&cot.classList)cot.classList.toggle("col-resize-folding",tho < NGUONG_AN_PHAI);
});
var xong=function(){
if(!batDau)return;
var w0=batDau.w;
batDau=null;
page.classList.remove("ws-resizing");
if(cot.classList)cot.classList.remove("col-resize-folding");
if(ben==="right"&&tho&&tho < NGUONG_AN_PHAI){


luuBeRong(ben,chanBeRong(ben,w0,page),page);
tho=0;
datPhai(false);
return;
}
tho=0;
luuBeRong(ben,chanBeRong(ben,cot.getBoundingClientRect().width,page),page);
};
h.addEventListener("pointerup",xong);
h.addEventListener("pointercancel",xong);

h.addEventListener("keydown",function(e){
if(e.key !=="ArrowLeft"&&e.key !=="ArrowRight")return;
e.preventDefault();
var buoc=(e.key==="ArrowRight"?16:-16)*(ben==="left"?1:-1);
luuBeRong(ben,chanBeRong(ben,cot.getBoundingClientRect().width + buoc,page),page);
});
h.addEventListener("dblclick",function(){
datBeRong(page,ben,0);
try{localStorage.removeItem(BE_RONG[ben].khoa);}catch(e){}
});
});
}

function thuGonCaiDat(){

if(manRong()&&nhoPhaiHien())return;
var page=S.el&&S.el.querySelector("#wsPage");
if(page)page.classList.toggle("right-open",!window.matchMedia("(max-width: 1060px)").matches);
}
async function sauLuu(item,loai){
await taiDanhSach();
if(!active||S.loai !==loai||S.chon[loai]!==item.slug)return;
veTrai();veGiua(dangChon());

if(!ready&&!await moPhien(dangChon(),false))return;
thuGonCaiDat();
var input=document.getElementById("chatInput");
if(input)input.focus();
}



async function docLaiTenCore(ag){
var d=null;
try{d=await api("/agents?brain=" + encodeURIComponent(brain())+ "&prompt=0&system=1");}catch(e){return;}
var moi=d&&Array.isArray(d.agents)&&d.agents.filter(function(a){return a.slug===ag.slug;})[0];
if(!moi||(moi.name===ag.name&&(moi.style||"")===(ag.style||"")))return;
ag.name=moi.name;ag.custom_name=moi.custom_name;ag.style=moi.style;
if(!active||S.loai !=="agent")return;
veDanhSach();
if(dangChon()===ag){veGiua(ag);vePhai(ag);}
}



function tabTheoLoai(){return(S.tabCua&&S.tabCua[S.loai])||S.tabPhai;}

function khoaPhai(item){return item?S.loai + ":" + item.slug + "|" + brain():"";}
function phaiDaVeCho(item){
var host=S.el&&S.el.querySelector("#wsRightSet");
return !!(item&&host&&host.firstChild&&S.phaiCua===khoaPhai(item)&&S.phaiEl===S.el);
}
function vePhai(item){
var host=S.el&&S.el.querySelector("#wsRightSet");if(!host)return;
S.phaiCua=khoaPhai(item);S.phaiEl=S.el;



traCayThuMuc();
if(!item){host.innerHTML="";veLichSu(null);chonTabPhai(tabTheoLoai());return;}
if(S.loai==="agent"){





host.innerHTML='<div class="ws-form" id="wsAgentForm"></div><div class="ws-auto-block" id="wsAuto"></div>' +
(item.system?"":'<div class="ws-acts"><button type="button" class="ws-btn" id="wsExport">' + esc(t("studio.export"))+ '</button>' +
'<button type="button" class="ws-btn danger" id="wsDel">' + esc(t("common.delete"))+ '</button></div>');


if(window.JavisStudio&&window.JavisStudio.editAgent){
window.JavisStudio.editAgent(item,{host:host.querySelector("#wsAgentForm"),
onSaved:async function(){await sauLuu(item,"agent");}});
}
veAuto(item);
if(!item.system){
host.querySelector("#wsExport").onclick=function(){window.JavisStudio&&window.JavisStudio.exportItem("agent",item.slug);};
host.querySelector("#wsDel").onclick=async function(){
if(!confirm(t("studio.del_ag",{ten:item.name})))return;
await api("/agents/delete",{method:"POST",body:fd({slug:item.slug,brain:brain()})});
S.chon.agent=null;await taiDanhSach();chonSan();veTrai();chonMacDinh();
};
}
}else{
var td=tienDoHienTai(item);

var moTa=item.description||t("ws.wf_sub",{n:cacBuoc(item).length}),dai=moTa.length > 100;
host.innerHTML='<div class="ws-workflow-head">'+ic("workflow")+'<h3>'+esc(item.name)+(dai?infoBtn():"")+'</h3>'+
'<p'+(dai?' class="j-clamp2"':'')+'>'+esc(moTa)+'</p>'+(dai?infoBody(esc(moTa)):"")+
'<button type="button" class="ws-btn primary ws-run-button" id="wsRun">'+ic("play")+' '+esc(t("ws.run"))+'</button></div>'+ '<div class="ws-rtitle">' + esc(t("ws.wf_progress"))+ '</div>' +
'<div class="ws-prog"><div style="width:' + phanTram(td)+ '%"></div></div>' +
'<div class="ws-status" id="wsWfStatus">' + esc(nhanTienDo(td))+ '</div>' +
'<div class="ws-steps" id="wsSteps"></div>' +
'<div class="ws-acts"><button type="button" class="ws-btn" id="wsEditWf">' + esc(t("ws.edit_steps"))+ '</button>' +
'<button type="button" class="ws-btn" id="wsExport">' + esc(t("studio.export"))+ '</button>' +
'<button type="button" class="ws-btn danger" id="wsDel">' + esc(t("common.delete"))+ '</button></div>';
host.querySelector("#wsRun").onclick=chayQuyTrinh;
veBuoc(item,td);
host.querySelector("#wsEditWf").onclick=function(){var moi=dangChon()||item;window.JavisStudio&&window.JavisStudio.editWorkflow(moi,{onSaved:async function(){await sauLuu(moi,"workflow");}});};
host.querySelector("#wsExport").onclick=function(){window.JavisStudio&&window.JavisStudio.exportItem("workflow",item.slug);};
host.querySelector("#wsDel").onclick=async function(){
if(!confirm(t("studio.del_wf",{ten:item.name})))return;
await api("/workflows/delete",{method:"POST",body:fd({slug:item.slug,brain:brain()})});
S.chon.workflow=null;await taiDanhSach();chonSan();veTrai();chonMacDinh();
};
}
veLichSu(item);
chonTabPhai(tabTheoLoai());
}





function veAuto(item){
var box=S.el&&S.el.querySelector("#wsAuto");
if(!box||!item)return;
var show=item.system||autoBat(S.rs,item.slug)||autoBlocked(S.rs,item.slug);
if(!window.JavisResonanceAgent||!show){box.innerHTML="";return;}
if(box.querySelector("#wsResonance"))return;
box.innerHTML='<div class="rsa-panel" id="wsResonance"></div><div class="rsa-panel pulse-panel" id="wsPulse"></div>';
ganCongHuong(item);
}
function ganCongHuong(item,sid){
var host=S.el&&S.el.querySelector("#wsResonance");
if(!host||!window.JavisResonanceAgent||!item)return;
window.JavisResonanceAgent.mount(host,{slug:item.slug,
sessionId:sid||(window.JavisSessions&&window.JavisSessions.current&&window.JavisSessions.current())||"",
onNewSession:function(){var x=dangChon();return x?moPhien(x,true):false;}});

var ph=S.el&&S.el.querySelector("#wsPulse");

if(ph&&window.JavisPulse)window.JavisPulse.mount(ph,{slug:item.slug,brain:brain(),compact:true});
}
function tenAgent(slug){var a=S.agents.find(function(x){return x.slug===slug;});return a?a.name:(slug||"");}


function tienDoHienTai(item){
var sid=window.JavisSessions?window.JavisSessions.current():null;
if(sid&&S.tienDo[sid])return S.tienDo[sid];
var buocs=cacBuoc(item);
var td=tienDoMoi(buocs.length);
td.buoc.forEach(function(b,i){b.agent=tenAgent((buocs[i]||{}).agent);});
return td;
}
function nhanTienDo(td){
if(td.trang_thai==="dang")return t("ws.running_step",{a:td.hien_tai + 1,b:td.buoc.length});
if(td.trang_thai==="xong")return t("ws.done");
if(td.trang_thai==="loi")return t("ws.failed");
if(td.trang_thai==="dung")return t("ws.stopped");
if(td.cho_duyet)return t("ws.waiting");
return t("ws.ready");
}
function veBuoc(item,td){
var host=S.el&&S.el.querySelector("#wsSteps");if(!host)return;
var buocs=cacBuoc(item);
host.innerHTML=td.buoc.map(function(b,i){
var step=buocs[i]||{};
var task=(step.name||step.title||step.task||"").replace(/\{\{input\}\}/g,t("ws.input_label")).replace(/\{\{prev\}\}/g,t("ws.previous_result"));
var agent=agentOf(step.agent||b.agent);
var nhan={cho:t("ws.step_wait"),dang:t("ws.step_doing"),xong:t("ws.step_done"),loi:t("ws.step_err")}[b.trang_thai];
return '<div class="ws-step ' + b.trang_thai + '"><span class="ws-num">' +(b.trang_thai==="xong"?ic("check"):(i + 1))+ '</span>' +
'<strong>' + esc(task.slice(0,80)||t("ws.step_n",{n:i + 1}))+ '</strong><small>' + esc(nhan)+(b.loi?": " + esc(b.loi):"")+ '</small>' +
'<div class="ws-who">' + avatar(agent,26,b.trang_thai==="dang"?"thinking":"idle")+ ' ' + esc(agent.name||b.agent||step.agent)+ '</div></div>';
}).join("")+(td.cho_duyet?'<div class="ws-wait">' + esc(t("studio.wait1"))+ ' "' + esc(td.cho_duyet.node)+ '"' +(td.cho_duyet.prompt?": " + esc(td.cho_duyet.prompt):"")+
'<div><button type="button" class="ws-btn primary" id="wsApprove">' + esc(t("studio.approve"))+ ' ' + esc(td.cho_duyet.code)+ '</button><small>' + esc(t("studio.wait_warn"))+ '</small></div></div>':"");
var ap=host.querySelector("#wsApprove");
if(ap)ap.onclick=function(){
ap.disabled=true;
var sid=window.JavisSessions?window.JavisSessions.current():null;
if(!sid||!window.JavisWsSend)return;
window.JavisWsSend({action:"wf_resume",session_id:sid,task_id:td.cho_duyet.task_id,node:td.cho_duyet.node,code:td.cho_duyet.code,brain:brain()});
td.cho_duyet=null;td.trang_thai="dang";veBuoc(item,td);
};
var run=S.el.querySelector("#wsRun");
if(run){run.disabled=!ready||td.trang_thai==="dang"||!!td.cho_duyet;run.textContent=t(td.trang_thai==="dang"?"ws.running":"ws.run");}
var stt=S.el.querySelector("#wsWfStatus");if(stt)stt.textContent=nhanTienDo(td);
var pg=S.el.querySelector(".ws-prog > div");if(pg)pg.style.width=phanTram(td)+ "%";
}














function veLichSu(item){
var host=S.el&&S.el.querySelector("#wsRightHistory");if(!host)return;
S.lanChay={};
if(!item){host.innerHTML='<div class="ws-empty">' + esc(t("ws.pick_one"))+ '</div>';return;}
host.innerHTML='<div class="ws-chatside" id="wsSess"></div>';




if(window.JavisChatSide&&window.JavisChatSide.mount){
window.JavisChatSide.mount(host.querySelector("#wsSess"),{
kenh:kenh(item),chiHoiThoai:true,
onNew:function(){var x=dangChon();if(x)moPhien(x,true);},
trangTri:S.loai==="workflow"?trangTriHang:null,
});
}
if(S.loai==="workflow")taiLichSu(item);
}



function trangTriHang(s){
var r=S.lanChay&&S.lanChay[s&&s.id];if(!r)return null;
var slugs=Array.from(new Set((r.steps||[]).map(function(b){return b.agent;}).filter(Boolean))).slice(0,3);
var nhan=r.nhan||r.status||"";
return{
dau:slugs.length?'<span class="ws-run-avatars">' + slugs.map(function(sl){return avatar(agentOf(sl),18);}).join("")+ '</span>':"",
meta:nhan?'<span class="ci-badge ws-run-badge ' + esc(r.status||"")+ '">' + esc(nhan)+ '</span>':"",
};
}






async function taiLichSu(item){
var r=await api("/workflows/runs?brain=" + encodeURIComponent(brain())+ "&slug=" + encodeURIComponent(item.slug)+ "&limit=40");


if(!conDangXem(item))return;
var so={};
(r.runs||[]).forEach(function(x){if(x.session_id)so[x.session_id]=x;});
S.lanChay=so;
if(window.JavisChatSide&&window.JavisChatSide.refresh)window.JavisChatSide.refresh();
}



function onWfEvent(frame){
var sid=frame.session_id,ev=frame.event||{};if(!sid)return;
var item=dangChon();



if(item&&!S.sessionCuaPhien[sid]&&
window.JavisSessions&&window.JavisSessions.current()===sid){
S.sessionCuaPhien[sid]=item.slug;
}
if(!S.tienDo[sid]){
var n=(item&&S.loai==="workflow"&&S.sessionCuaPhien[sid]===item.slug)?cacBuoc(item).length:Number(ev.steps||0);
S.tienDo[sid]=tienDoMoi(n);
}
apDung(S.tienDo[sid],ev);



if(S.loai==="workflow")veDanhSach();
var cur=window.JavisSessions?window.JavisSessions.current():null;
if(item&&S.loai==="workflow"&&cur===sid){
veBuoc(item,S.tienDo[sid]);


if(ev.type==="done"||ev.type==="error"||ev.type==="wait_user"){taiLichSu(item);taiDanhSach().then(veTrai);}
}
}






function onTurnDone(sid){

if(sid&&S.loai==="agent"&&S.sessionCuaPhien[sid]){
var ag=S.agents.filter(function(a){return a.slug===S.sessionCuaPhien[sid];})[0];
if(ag){
ag.last_chat_at=Date.now() / 1000;

S.agents=sapXep(S.agents,"last_chat_at");
if(dangXemCongSu(ag.slug))daDoc(ag.slug);
if(active)veDanhSach();
if(ag.system)docLaiTenCore(ag);
}
}else if(sid&&S.loai==="agent")henUnread();
if(!sid||!S.tienDo[sid]||S.tienDo[sid].trang_thai !=="dang")return;
apDung(S.tienDo[sid],{type:"stopped"});
if(S.loai==="workflow")veDanhSach();
var item=dangChon();
var cur=window.JavisSessions?window.JavisSessions.current():null;
if(item&&S.loai==="workflow"&&cur===sid)veBuoc(item,S.tienDo[sid]);
}




function taoMoi(loai){
if(!window.JavisStudio)return;
loai=loai==="agent"||loai==="workflow"?loai:S.loai;
var sau=async function(saved){
await taiDanhSach();if(!active)return;



if(saved&&saved.slug){S.loai=loai;S.nhom="";S.chon[loai]=saved.slug;}
if(S.loai !==loai)return;
luuChon();veTrai();
if(await chonMacDinh()){thuGonCaiDat();var o=document.getElementById("chatInput");if(o)o.focus();}
};


if(loai==="agent")window.JavisStudio.editAgent(null,{onSaved:sau});
else window.JavisStudio.editWorkflow(null,{onSaved:sau});
}








function roi(){
active=false;opening++;chatReady(true);anTheMini();
dongMenu();traCayThuMuc();traKhungChat();

if(_congViec){_congViec.destroy();_congViec=null;}



S.q="";
var inp=document.getElementById("chatInput");
if(inp)inp.placeholder=t("bar.input_ph");
}

window.JavisWorkspace={gioNgan:gioNgan,render:render,roi:roi,openCommand:openCommand,openTab:openTab,onTurnDone:onTurnDone,canSend:function(){return !active||ready;},dungKhiChuaCoTuDien:function(){return dungKhiChuaCoTuDien;},onChatState:onChatState,chayQuyTrinh:chayQuyTrinh,onWfEvent:onWfEvent,sapXep:sapXep,loc:loc,tienDoMoi:tienDoMoi,apDung:apDung,phanTram:phanTram,
dangChay:dangChay,tabPhai:chonTabPhai,gomNhom:gomNhom,nhomHtml:nhomHtml,chonNhom:chonNhom,state:function(){return S;},
tagsCua:tagsCua,tagCap:tagCap,laKhoa:laKhoa,demTag:demTag,coTag:coTag,khoaTag:khoaTag,
dongChonTag:dongChonTag,chipTagHtml:chipTagHtml,TAG_NONE:TAG_NONE,TAG_AUTO:TAG_AUTO,laLocGia:laLocGia,autoBat:autoBat,autoBlocked:autoBlocked,
resonanceMap:resonanceMap,afterToggle:afterToggle,tinHtml:tinHtml,tatDen:tatDen};


window.addEventListener("javis:sessions-changed",function(){
if(active&&ready&&window.JavisSessions)luuViTri(window.JavisSessions.current());
});



window.addEventListener("javis:order-changed",function(){if(active&&ready)veDanhSach();});
window.addEventListener("javis:resonance-agents-changed",function(){
if(!active)return;
loadResonance().then(function(ok){if(ok&&active&&S.loai==="agent"){drawAutoState();veAuto(dangChon());}});
henDemViec();
});


function laDoiPhien(e){return !!(e&&e.detail&&e.detail.reason==="open");}
["javis:team-event","javis:sessions-changed","javis:agent-jobs-changed"].forEach(function(ev){
window.addEventListener(ev,function(e){if(!laDoiPhien(e))henDemViec();});
});

["javis:sessions-changed","javis:agent-read"].forEach(function(ev){
window.addEventListener(ev,function(e){if(!laDoiPhien(e))henUnread();});
});
if(typeof document !=="undefined"&&document.addEventListener)document.addEventListener("visibilitychange",function(){
if(document.hidden||!active||S.loai !=="agent")return;
var c=dangChon();
if(c&&S.un[c.slug]&&S.un[c.slug].n){daDoc(c.slug);veDanhSach();}
});
})();
