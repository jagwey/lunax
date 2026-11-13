








(function(){
"use strict";




const LOC=()=>(window.JavisI18n&&JavisI18n.locale())||"vi-VN";
function esc(s){
return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;")
.replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}

function infoBtn(){var J=typeof window !=="undefined"&&window.JavisInfo;return J?J.btn(window.t("info.more")):"";}
function infoBody(html){
var J=typeof window !=="undefined"&&window.JavisInfo;
return J?J.body(html):'<div class="info-body">' + html + "</div>";
}
function el(html){var d=document.createElement("div");d.innerHTML=html.trim();return d.firstChild;}
function brain(){try{return(window.currentBrainPath&&window.currentBrainPath())||"brain";}catch(e){return "brain";}}

async function api(url,opts){
var r=await fetch(url,opts||{});
var d=null;
try{d=await r.json();}catch(e){d={};}
if(!r.ok||d.ok===false)throw new Error((d&&d.error)||window.t("cb.loi_ma",{ma:r.status}));
return d;
}
function fd(obj){
var f=new FormData();
Object.keys(obj||{}).forEach(function(k){if(obj[k]!=null)f.append(k,obj[k]);});
return f;
}



var TRANG_THAI={
running:{nhan:"cb.tt_dang_chay",mau:"ok"},
starting:{nhan:"cb.tt_khoi_dong",mau:"wait"},
error:{nhan:"cb.tt_loi",mau:"err"},
off:{nhan:"cb.tt_tat",mau:"off"},
};




var _bots=[],_q="",_host=null,_mucDS=[],_timer=null,_dauVet="";


var _kenhDS=[],_kenhLoc="";



var _tkRanh=[];

var _tkBan=[];



function kenhCua(id){
for(var i=0;i < _kenhDS.length;i++)if(_kenhDS[i].id===id)return _kenhDS[i];
return{id:id||"",nhan:id||"",logo:"",lay_token:"",co_nhom:false,gui_tai_lieu:false,
tien_to_ten:"",tom_tat:"",nang_luc:{}};
}
function logoKenh(id,size){
var k=kenhCua(id);
return k.logo?Icons.kenh(k.logo,{size:size||"13px"}):"";
}



function chipKenh(id,cls){
return '<span class="cb-kenh-chip ' +(cls||"")+ '">' + logoKenh(id)+
" " + esc(kenhCua(id).nhan)+ "</span>";
}

function chipTK(a){
var k=kenhCua(a.channel);
var ten=logoKenh(a.channel)+ " " + esc(a.external_id?(k.tien_to_ten||"")+ a.external_id:(a.label||k.nhan));


if(k.kind==="bot"){
return '<button type="button" class="cb-kenh-chip cb-kenh-sua" data-tk="' + esc(a.id)+ '" title="' +
esc(window.t("cb.sua_kenh_title",{kenh:k.nhan}))+ '">' + ten + "</button>";
}


if((k.nang_luc||{}).nhap_lich_su){
return '<button type="button" class="cb-kenh-chip cb-kenh-nhap-cu" data-tk="' + esc(a.id)+ '" title="' +
esc(window.t("cb.nhap_cu_title",{kenh:k.nhan}))+ '">' + ten + ' ' + ic("history")+ "</button>";
}
return '<span class="cb-kenh-chip" title="' + esc(k.nhan)+ '">' + ten + "</span>";
}

function coNhom(b){
return(b.accounts||[]).some(function(a){return kenhCua(a.channel).co_nhom;});
}






var NHIP=5000;

function mucCua(id){
for(var i=0;i < _mucDS.length;i++)if(_mucDS[i].id===id)return _mucDS[i];
return{id:id||"suggest",nhan:window.t("cb.muc_chi_doc"),canh_bao:[],can_xac_nhan:false};
}




function nhipTuLamMoi(){
if(_timer){clearInterval(_timer);_timer=null;}
_timer=setInterval(function(){
if(!_host||!document.body.contains(_host)){clearInterval(_timer);_timer=null;return;}
if(document.hidden)return;
if(document.querySelector(".cb-modal"))return;
tai(true);
},NHIP);
}

function render(host){
_host=host;
host.innerHTML=
'<div class="cview-section cb-wrap">' +
'<div class="cb-bar">' +
'<input class="cb-search" placeholder="' + esc(window.t("cb.tim_ph"))+ '">' +
'<button class="s-btn cb-new" type="button">' + ic("plus")+ ' ' +
esc(window.t("cb.bot_moi"))+ '</button>' +
'</div>' +
'<div class="cb-loc"></div>' +

'<div class="cb-intro">' + esc(window.t("cb.intro_1"))+ ' <b>' + esc(brain())+ '</b>' + infoBtn()+ '</div>' +
infoBody(esc(window.t("cb.intro_2").replace(/^[.\s]+/,""))+ ' <b>Agent</b> ' +
esc(window.t("cb.intro_3"))+ esc(window.t("cb.intro_4"))+
' <b>' + esc(window.t("cb.intro_chi_doc"))+ '</b>' + esc(window.t("cb.intro_5"))+
' <b>' + esc(window.t("cb.intro_lam_that"))+ '</b> ' + esc(window.t("cb.intro_6"))+ '<br>' +
esc(window.t("cb.intro_7"))+ '<br>' + esc(window.t("cb.intro_8")))+
'<div class="cb-grid"></div>' +
'</div>';
host.querySelector(".cb-new").onclick=function(){moForm(null);};
var s=host.querySelector(".cb-search");
s.oninput=function(){_q=s.value.trim().toLowerCase();ve();};
tai();
nhipTuLamMoi();
}




async function tai(im){
var box=_host&&_host.querySelector(".cb-grid");
if(!box)return;
if(!im)box.innerHTML='<div class="cb-empty pg-loading">' + esc(window.t("common.loading"))+ '</div>';
try{


var d=await api("/chatbots?brain=" + encodeURIComponent(brain()));
_bots=d.bots||[];
_mucDS=d.muc_quyen||[];
_langDS=d.lang_list||[];
_kenhDS=d.kenh||[];
_tkRanh=d.tai_khoan||[];
_tkBan=d.tai_khoan_ban||[];
var vet=JSON.stringify(_bots);



if(im&&vet===_dauVet)return;
_dauVet=vet;
}catch(e){
if(!im)box.innerHTML='<div class="cb-empty">' + esc(window.t("cb.loi_tai_ds"))+ ' ' +
esc(e.message)+ '</div>';
return;
}
ve();
}



function veLoc(){
var hop=_host&&_host.querySelector(".cb-loc");
if(!hop)return;
var dem={};
_bots.forEach(function(b){
var k=b.channel||"telegram";
dem[k]=(dem[k]||0)+ 1;
});
var ks=Object.keys(dem);
if(ks.length < 2){hop.innerHTML="";_kenhLoc="";return;}
hop.innerHTML=
'<button class="cb-loc-o' +(_kenhLoc?"":" on")+ '" data-k="" type="button">' +
esc(window.t("studio.all"))+ ' <span class="cb-loc-n">' + _bots.length + '</span></button>' +
ks.map(function(k){
return '<button class="cb-loc-o' +(_kenhLoc===k?" on":"")+ '" data-k="' + esc(k)+
'" type="button">' + logoKenh(k,"14px")+ " " + esc(kenhCua(k).nhan)+
' <span class="cb-loc-n">' + dem[k]+ '</span></button>';
}).join("");
hop.querySelectorAll(".cb-loc-o").forEach(function(n){
n.onclick=function(){_kenhLoc=n.dataset.k||"";ve();};
});
}

function ve(){
var box=_host&&_host.querySelector(".cb-grid");
if(!box)return;
veLoc();
var ds=_bots.filter(function(b){
if(_kenhLoc&&(b.channel||"telegram")!==_kenhLoc)return false;
return !_q||String(b.name||"").toLowerCase().indexOf(_q)!==-1;
});
if(!_bots.length){
box.innerHTML=
'<div class="cb-empty"><div class="cb-empty-ico">' + ic("headset",{cls:"ic-xl"})+ '</div>' +
'<b>' + esc(window.t("cb.rong_tieu_de"))+ infoBtn()+ '</b>' +
infoBody(esc(window.t("cb.rong_1"))+ ' <b>' + esc(window.t("cb.rong_tat"))+ '</b>' + esc(window.t("cb.rong_2")))+ '</div>';
return;
}
if(!ds.length){box.innerHTML='<div class="cb-empty">' + esc(window.t("cb.khong_khop"))+ '</div>';return;}
box.innerHTML="";
ds.forEach(function(b){box.appendChild(the(b));});
}

function the(b){
var st=b.status||{};
var tt=TRANG_THAI[st.state]||TRANG_THAI.off;
var loi=st.last_error?'<div class="cb-err">' + esc(String(st.last_error).slice(0,2000))+ '</div>':"";


var mat=b.agent_missing
?'<div class="cb-err">' + ic("triangle-alert")+ ' ' +
esc(window.t("cb.agent_mat",{


slug:(b.agent||{}).slug||window.t("cb.agent_khong_ro"),
}))+ '</div>':"";



var lluot=b.loi_luot
?'<div class="cb-err">' + ic("triangle-alert")+ ' ' + esc(window.t("cb.luot_loi"))+ ' ' +
esc(String(b.loi_luot).slice(0,2000))+ '</div>':"";



var cbao=b.canh_bao_luot
?'<div class="cb-quyen ghi">' + ic("triangle-alert")+ '<span class="cb-quyen-t">' +
esc(String(b.canh_bao_luot).slice(0,2000))+ '</span></div>':"";








var mq=b.muc_quyen||"suggest";
var mqLoi={
suggest:" - " + window.t("cb.mq_suggest"),
read_docs:" - " + window.t("cb.mq_read_docs"),
auto:" - " + window.t("cb.mq_auto"),
full:" - " + window.t("cb.mq_full"),
};
var quyen=
'<span class="cb-quyen ' +(mq==="full"?"full":mq==="auto"?"ghi":"doc")+
'" title="' + esc(String(mqLoi[mq]||"").replace(/^ - /,""))+ '">' +



ic(mq==="full"?"shield":mq==="auto"?"pencil":mq==="read_docs"?"book-open":"eye")+
' <b>' + esc(mucCua(mq).nhan)+ '</b>' +
'</span>';



var cho=pendingRows(b.nhom_cho||[]);



var loiTen=st.loi_danh_tinh
?'<div class="cb-err">' + ic("triangle-alert")+ ' ' + esc(st.loi_danh_tinh)+ '</div>':"";


if(st.loi_menu_lenh)
loiTen +='<div class="cb-err">' + ic("triangle-alert")+ ' ' + esc(st.loi_menu_lenh)+ '</div>';




var kenh=b.channel||"";
var duNhom=(b.groups||[]).length||(b.nhom_cho||[]).length;


var coTelegram=(b.accounts||[]).some(function(a){return a.channel==="telegram";});
var riengTu=(coTelegram&&duNhom&&st.da_hoi_telegram&&!st.doc_moi_tin_nhom)
?'<div class="cb-quyen ghi">' + ic("triangle-alert")+ '<span class="cb-quyen-t">' + esc(window.t("cb.rt_1"))+
' <b>' + esc(window.t("cb.rt_che_do"))+ '</b> ' + esc(window.t("cb.rt_2"))+
' <b>' + esc(window.t("cb.rt_lenh"))+ '</b> ' + esc(window.t("cb.rt_va"))+
' <b>' + esc(window.t("cb.rt_tra_thang"))+ '</b>' +
esc(b.reply_when==="always"||b.reply_when==="auto"?window.t("cb.rt_always"):window.t("cb.rt_mention"))+ '.' +

infoBtn()+ '</span>' + infoBody(esc(window.t("cb.rt_fix_1"))+ ' <b>@BotFather</b> ' + esc(window.t("cb.rt_go"))+
' <b>/setprivacy</b>' + esc(window.t("cb.rt_fix_2"))+ ' <b>Disable</b>' +
esc(window.t("cb.rt_fix_3"))+ ' <b>' + esc(window.t("cb.rt_quan_tri"))+ '</b>. ' +
esc(window.t("cb.rt_fix_4")))+ '</div>':"";
var c=el(
'<div class="cb-card">' +
'<div class="cb-head">' +
'<span class="cb-ico">' + ic(b.icon||"headset")+
((b.accounts||[]).length===1
?'<span class="cb-ico-kenh" title="' + esc(kenhCua(kenh).nhan)+ '">' + logoKenh(kenh,"14px")+ '</span>'
:"")+ '</span>' +
'<span class="cb-name">' + esc(b.name)+ '</span>' +
'<span class="cb-dot ' + tt.mau + '" title="' + esc(st.last_error||window.t(tt.nhan))+ '"></span>' +
'<span class="cb-state">' + esc(window.t(tt.nhan))+ '</span>' +
'</div>' +




'<div class="cb-meta">' +
((b.accounts||[]).length
?(b.accounts||[]).map(chipTK).join("")
:'<span class="cb-warn">' + ic("triangle-alert")+ ' ' + esc(window.t("cb.chua_token"))+ '</span>')+

'<button type="button" class="cb-kenh-chip cb-kenh-them">' + ic("plus")+ ' ' + esc(window.t("ht.them_tk"))+ '</button>' +
'<span>' + ic("user-round")+ ' ' + esc(b.agent_name||(b.agent||{}).slug||"?")+ '</span>' +


'<span title="' + esc(window.t("cb.model_title"))+ '">' + ic("cpu")+ ' ' +
esc(b.agent_model||window.t("cb.model_chinh"))+ '</span>' +
quyen +
'</div>' +

'<div class="cb-meta cb-tt">' +
'<span class="cb-tt-t">' + ic("users")+ ' <b>' + esc(window.t("cb2.tra_loi"))+ '</b> ' +
esc(tomTatDoiTuong(b))+
(window.JavisReplyPolicy&&window.JavisReplyPolicy.summary(b)&&!(b.audience==="all"&&b.reply_when==="auto")
?' · ' + esc(window.JavisReplyPolicy.summary(b)):'')+ '</span>' +
'</div>' +
'<div class="cb-meta">' +
'<span>' + esc(b.nguon_tra_loi==="tai_lieu"?window.t("cb.nguon_tl_ngan")
:window.t("cb.nguon_ag_ngan"))+ '</span>' +
'<span>' + esc(window.t("cb.n_luot_tra_loi",{count:st.answered||0}))+ '</span>' +
'</div>' +


(b.hoi_thoai&&(b.hoi_thoai.tong||0)> 0
?'<div class="cb-meta"><span>' + ic("messages-square")+ ' ' +
esc(window.t("cb.hoi_thoai_tom",{hom_nay:b.hoi_thoai.hom_nay||0,
chua_doc:b.hoi_thoai.chua_doc||0}))+ '</span></div>'
:"")+
statusRow({err:[loiTen,mat,lluot,loi],warn:[riengTu,cbao],wait:[cho]})+


'<div class="cb-acts">' +
'<button class="s-btn-ghost cb-toggle" type="button">' +
(b.enabled?ic("circle-stop")+ " " + esc(window.t("cb.tat"))
:ic("play")+ " " + esc(window.t("cb.bat")))+ '</button>' +
'<button class="s-btn-ghost cb-edit" type="button">' + ic("pencil")+ ' ' +
esc(window.t("common.edit"))+ '</button>' +
'<button class="s-btn-ghost cb-try" type="button">' + ic("play")+ ' ' +
esc(window.t("try.btn"))+ '</button>' +
'<span class="cb-mn">' +
'<button class="s-btn-ghost cb-mn-b" type="button" aria-label="' + esc(window.t("cb2.mn"))+
'" title="' + esc(window.t("cb2.mn"))+ '">&#8943;</button>' +
'<div class="cb-mn-l" hidden>' +
'<button class="cb-log" type="button">' + ic("history")+ ' ' + esc(window.t("cb.nhat_ky"))+ '</button>' +


(b.accounts||[]).filter(function(a){return(kenhCua(a.channel).nang_luc||{}).nhap_lich_su;})
.map(function(a,i,ds){
return '<button class="cb-nhap-cu" type="button" data-tk="' + esc(a.id)+ '">' + ic("download")+ ' ' +
esc(window.t("ht.nhap_cu"))+(ds.length > 1?' (' + esc(a.label||a.external_id||a.id)+ ')':'')+
'</button>';
}).join("")+


(window.JavisReplyPolicy
?'<button class="cb-rp" type="button">' + ic("brain")+ ' ' + esc(window.t("rp.menu"))+ '</button>':'')+
'<button class="cb-hoi-thoai" type="button">' + ic("messages-square")+ ' ' +
esc(window.t("cb.xem_hoi_thoai"))+ '</button>' +
'<button class="cb-del" type="button">' + ic("trash-2")+ ' ' + esc(window.t("common.delete"))+ '</button>' +
'</div>' +
'</span>' +
'</div>' +
'</div>');

var mnB=c.querySelector(".cb-mn-b"),mnL=c.querySelector(".cb-mn-l");
mnB.onclick=function(e){e.stopPropagation();mnL.hidden=!mnL.hidden;};
mnL.onclick=function(){mnL.hidden=true;};
document.addEventListener("click",function tat(e){
if(!document.body.contains(c)){document.removeEventListener("click",tat);return;}
if(!c.querySelector(".cb-mn").contains(e.target))mnL.hidden=true;
});
c.querySelector(".cb-toggle").onclick=function(){bat(b,!b.enabled);};
c.querySelector(".cb-log").onclick=function(){moNhatKy(b);};
var nutRp=c.querySelector(".cb-rp");
if(nutRp)nutRp.onclick=function(){
window.JavisReplyPolicy.openPanel(b,{idle:b.reply_when !=="auto",onEdit:function(){moForm(b);}});
};
c.querySelector(".cb-hoi-thoai").onclick=function(){
if(window.JavisConversations)window.JavisConversations.mo({bot_id:b.id});
};
c.querySelector(".cb-edit").onclick=function(){moForm(b);};

c.querySelector(".cb-try").onclick=function(){

if(window.JavisTryBot)window.JavisTryBot.open(b,{groups:coNhom(b)||!(b.accounts||[]).length});
};
c.querySelector(".cb-kenh-them").onclick=function(){moForm(b,{buoc:1});};
c.querySelectorAll(".cb-kenh-nhap-cu, .cb-nhap-cu").forEach(function(n){
n.onclick=function(){
var fn=window.JavisConversations&&window.JavisConversations.nhapTinCu;
var a=(b.accounts||[]).filter(function(x){return x.id===n.dataset.tk;})[0];
if(fn&&a)fn(a,n);
};
});
c.querySelectorAll(".cb-kenh-sua").forEach(function(n){
n.onclick=function(){
var fn=window.JavisConversations&&window.JavisConversations.suaKenh;
if(fn)fn(n.dataset.tk);
};
});
c.querySelector(".cb-del").onclick=function(){xoa(b);};
var stBtn=c.querySelector(".cb-st");
var stRest=loiTen + riengTu + mat + lluot + cbao + loi;
if(stBtn)stBtn.onclick=function(){openStatus(b,cho,stRest);};
return c;
}




function statusRow(parts){
var n=function(list){return list.filter(function(x){return !!x;}).length;};
var err=n(parts.err),warn=n(parts.warn);
var wait=(parts.wait[0]||"").split('class="cb-nhomcho"').length - 1;
if(!err&&!warn&&!wait)return "";
var kind=err?"err":wait?"wait":"warn";
var chips=(err?'<span class="cb-st-chip err">' + ic("triangle-alert")+ ' ' +
esc(window.t("cb.st_err",{count:err}))+ '</span>':"")+
(wait?'<span class="cb-st-chip wait">' + ic("users")+ ' ' +
esc(window.t("cb.st_wait",{count:wait}))+ '</span>':"")+
(warn?'<span class="cb-st-chip warn">' + ic("triangle-alert")+ ' ' +
esc(window.t("cb.st_warn",{count:warn}))+ '</span>':"");
return '<button type="button" class="cb-st ' + kind + '" aria-haspopup="dialog">' +
'<span class="cb-st-chips">' + chips + '</span>' +
'<span class="cb-st-more">' + esc(window.t("cb.st_open"))+ ' ' + ic("chevron-right")+ '</span>' +
'</button>';
}





function pendingRows(list){
return list.map(function(g){
var person=g.loai==="private";
var called=g.lan
?window.t(person?"cb.pd_wrote":"cb.pd_called",{count:g.lan})
:(person?window.t("cb.pd_new"):"");
return '<label class="cb-nhomcho" data-cid="' + esc(g.chat_id)+ '" data-loai="' +(person?"private":"group")+ '">' +
'<input type="checkbox" class="cb-pd-c">' +
'<span class="cb-pd-m">' +
'<span class="cb-nhomcho-t">' + ic(person?"user":"message-circle")+ ' <b>' +
esc(g.ten||((person?window.t("cb2.pk_nguoi"):window.t("cb.nhom"))+ " " + g.chat_id))+ '</b></span>' +
(called?'<span class="cb-nhomcho-d">' + esc(called)+ '</span>':"")+
'<span class="cb-nhomcho-id">' + esc(g.chat_id)+ '</span>' +
'</span></label>';
}).join("");
}




function openStatus(b,pending,rest){
var total=pending.split('class="cb-nhomcho"').length - 1;
var box=el('<div class="cb-modal"><div class="cb-form cb-st-form" role="dialog" aria-modal="true">' +
'<h3>' + esc(window.t("cb.st_title"))+ ' - ' + esc(b.name)+ '</h3>' +
'<div class="cb-st-body">' +
(total
?'<div class="cb-pd">' +
'<div class="cb-pd-h"><b class="cb-pd-title"></b>' + infoBtn()+ '</div>' +
infoBody(esc(window.t("cb.pd_info")))+
'<div class="cb-pd-pick"><label class="cb-pd-all"><input type="checkbox"> ' +
esc(window.t("cb.pd_all"))+ '</label><span class="cb-pd-n"></span></div>' +
'<div class="cb-pd-list">' + pending + '</div>' +
'<div class="cb-pd-bar">' +
'<button class="s-btn cb-pd-ok" type="button"></button>' +
'<button class="s-btn-ghost cb-pd-skip" type="button"></button>' +
'<span class="cb-pd-msg" role="status"></span>' +
'</div>' +
'</div>'
:"")+
rest +
'</div>' +
'<div class="cb-form-acts"><button class="s-btn-ghost" type="button" data-close>' +
esc(window.t("common.close"))+ '</button></div>' +
'</div></div>');
document.body.appendChild(box);
var close=function(){if(box.parentNode)box.parentNode.removeChild(box);};
box.onmousedown=function(e){if(e.target===box)close();};
box.querySelector("[data-close]").onclick=close;
var sec=box.querySelector(".cb-pd");
if(!sec)return;

var all=sec.querySelector(".cb-pd-all input"),ok=sec.querySelector(".cb-pd-ok"),
skip=sec.querySelector(".cb-pd-skip"),msg=sec.querySelector(".cb-pd-msg"),busy=false;
var rows=function(){return Array.prototype.slice.call(sec.querySelectorAll(".cb-nhomcho"));};
var picked=function(){return rows().filter(function(r){return r.querySelector(".cb-pd-c").checked;});};
function sync(){
var rs=rows(),n=picked().length;
rs.forEach(function(r){r.classList.toggle("on",r.querySelector(".cb-pd-c").checked);});
sec.querySelector(".cb-pd-title").textContent=window.t("cb.st_wait",{count:rs.length});

sec.querySelector(".cb-pd-pick").hidden=rs.length < 2;
all.checked=n > 0&&n===rs.length;
all.indeterminate=n > 0&&n < rs.length;
sec.querySelector(".cb-pd-n").textContent=window.t("cb.pd_count",{n:n,total:rs.length});

ok.innerHTML=ic("check")+ " " + esc(window.t("cb.pd_allow"))+(n?" (" + n + ")":"");
skip.textContent=window.t("cb.bo_qua")+(n?" (" + n + ")":"");
ok.disabled=skip.disabled=busy||!n;
}
rows().forEach(function(r){r.querySelector(".cb-pd-c").onchange=function(){msg.textContent="";sync();};});
all.onchange=function(){
rows().forEach(function(r){r.querySelector(".cb-pd-c").checked=all.checked;});
msg.textContent="";
sync();
};


if(total===1)rows()[0].querySelector(".cb-pd-c").checked=true;

async function settle(on){
var chosen=picked();
if(busy||!chosen.length)return;
busy=true;msg.className="cb-pd-msg";msg.textContent="";sync();
var done=0,err="";

for(var kind of["group","private"]){
var part=chosen.filter(function(r){return(r.dataset.loai==="private")===(kind==="private");});
if(!part.length)continue;
try{
await settlePending(b,kind,part.map(function(r){return r.dataset.cid;}),on);
part.forEach(function(r){r.parentNode.removeChild(r);});
done +=part.length;
}catch(e){err=e.message;}
}
busy=false;
tai(true);
if(!rows().length){
sec.parentNode.removeChild(sec);
if(!box.querySelector(".cb-st-body").children.length){close();return;}
}else{
sync();
}
if(!document.body.contains(msg))return;
msg.className="cb-pd-msg" +(err?" err":"");
msg.textContent=err?window.t("cb.loi_cap_nhat_nhom")+ " " + err
:window.t(on?"cb.pd_done_allow":"cb.pd_done_skip",{count:done});
}
ok.onclick=function(){settle(true);};
skip.onclick=function(){settle(false);};
sync();
}



function settlePending(b,kind,ids,on){
return api("/chatbots/" + encodeURIComponent(b.id)+(kind==="private"?"/people":"/groups"),
{method:"POST",body:fd({chat_ids:JSON.stringify(ids),on:on?"1":"0"})});
}





async function moNhatKy(b){
var box=el('<div class="cb-modal"><div class="cb-form cb-log-form">' +
'<h3>' + esc(window.t("cb.nhat_ky"))+ ' - ' + esc(b.name)+ '</h3>' +
'<div class="cb-tabs">' +
'<button class="cb-tab on" data-t="gaps" type="button">' + esc(window.t("cb.tab_bi"))+ '</button>' +
'<button class="cb-tab" data-t="turns" type="button">' + esc(window.t("cb.tab_hoi_thoai"))+ '</button>' +
'</div>' +
'<div class="cb-log-body"><div class="pg-loading">' + esc(window.t("common.loading"))+ '</div></div>' +
'<div class="cb-form-acts"><button class="s-btn" id="cbLogClose" type="button">' +
esc(window.t("common.close"))+ '</button></div>' +
'</div></div>');
document.body.appendChild(box);
var dong=function(){if(box.parentNode)box.parentNode.removeChild(box);};
box.onmousedown=function(e){if(e.target===box)dong();};
box.querySelector("#cbLogClose").onclick=dong;

var than=box.querySelector(".cb-log-body"),d=null;
try{d=await api("/chatbots/" + encodeURIComponent(b.id)+ "/log?limit=60");}
catch(e){than.textContent=window.t("cb.loi_tai_nhat_ky")+ " " + e.message;return;}

function ve(tab){
if(tab==="turns"){than.innerHTML=veLuot(d.turns||[]);return;}
than.innerHTML=veLoHong(d.gaps||[],d.tom_tat||{});
}
box.querySelectorAll(".cb-tab").forEach(function(t){
t.onclick=function(){
box.querySelectorAll(".cb-tab").forEach(function(x){x.classList.remove("on");});
t.classList.add("on");
ve(t.dataset.t);
};
});
ve("gaps");
}

function gio(ts){
if(!ts)return "";
try{return new Date(ts*1000).toLocaleString(LOC());}catch(e){return "";}
}

function veLoHong(gaps,tt){
if(!gaps.length){
return '<div class="cb-empty">' +(tt.luot
?'<b>' + esc(window.t("cb.bi_rong"))+ '</b><div>' +
esc(window.t("cb.bi_rong_luot",{count:tt.luot}))+ '</div>'
:'<b>' + esc(window.t("cb.chua_luot"))+ '</b><div>' +
esc(window.t("cb.chua_luot_goi_y"))+ '</div>')+ '</div>';
}
return '<div class="cb-sum">' + esc(window.t("cb.tom_tat",
{luot:tt.luot,bi:tt.bi,ty_le:tt.ty_le_bi}))+ '</div>' +
'<table class="cb-tbl"><thead><tr><th>' + esc(window.t("cb.th_hoi"))+ '</th><th>' +
esc(window.t("cb.th_so_lan"))+ '</th><th>' + esc(window.t("cb.th_gan_nhat"))+
'</th></tr></thead><tbody>' +
gaps.map(function(g){
return '<tr><td>' + esc(g.hoi)+ '</td><td class="cb-num">' + g.lan + '</td><td>' +
esc(gio(g.lan_cuoi))+ '</td></tr>';
}).join("")+ '</tbody></table>';
}

function veLuot(turns){
if(!turns.length)return '<div class="cb-empty">' + esc(window.t("cb.chua_luot"))+ '</div>';
return turns.map(function(t){


var ng=(t.nguon||[]).length
?'<div class="cb-src">' + ic("file-text")+ " " + esc(t.nguon.join(", "))+ '</div>'
:'<div class="cb-src cb-warn">' + esc(window.t("cb.khong_tai_lieu"))+ '</div>';


if(t.loi){
return '<div class="cb-turn loi">' +
'<div class="cb-turn-h">' + esc(t.user_name||t.chat_id)+ ' · ' + esc(gio(t.ts))+ '</div>' +
'<div class="cb-q">' + esc(t.hoi)+ '</div>' +
'<div class="cb-err">' + ic("triangle-alert")+ ' ' + esc(window.t("cb.luot_nay_loi"))+ ' ' +
esc(t.loi)+ '</div></div>';
}
return '<div class="cb-turn' +(t.bi?" bi":"")+ '">' +
'<div class="cb-turn-h">' + esc(t.user_name||t.chat_id)+ ' · ' + esc(gio(t.ts))+
(t.chuyen_nguoi?' · <b>' + esc(window.t("cb.da_bao_nguoi_truc"))+ '</b>':"")+ '</div>' +
'<div class="cb-q">' + esc(t.hoi)+ '</div>' +
'<div class="cb-a">' + esc(t.dap)+ '</div>' + ng + '</div>';
}).join("");
}

async function bat(b,on){



var mq=b.muc_quyen||"suggest";
if(on&&mucCua(mq).can_xac_nhan&&
!confirm(window.t("cb.xn_bat",{ten:b.name,muc:mucCua(mq).nhan})+ "\n\n" +
(mq==="full"?window.t("cb.xn_bat_full"):window.t("cb.xn_bat_auto"))))return;
try{
await api("/chatbots/" + encodeURIComponent(b.id)+ "/enable",
{method:"POST",body:fd({on:on?"1":"0"})});
}catch(e){
alert((on?window.t("cb.loi_bat"):window.t("cb.loi_tat"))+ " " + e.message);
}
tai();
}

async function xoa(b){

if(!confirm(window.t("cb.xn_xoa",{ten:b.name})+ "\n\n" +
window.t("cb.xn_xoa_giu")))return;
try{await api("/chatbots/" + encodeURIComponent(b.id)+ "/delete",{method:"POST"});}
catch(e){alert(window.t("cb.loi_xoa")+ " " + e.message);}
tai();
}






async function napAgent(br){
try{

var ad=await api("/agents?brain=" + encodeURIComponent(br||"brain")+ "&prompt=0");
return ad.agents||[];
}catch(e){return[];}
}



function optAgent(a,slugDangChon){
var vai=String(a.role||"").trim();
if(vai.length > 34)vai=vai.slice(0,34).trim()+ "…";


return '<option value="' + esc(a.slug)+ '"' +(a.slug===slugDangChon?" selected":"")+
' data-name="' + esc(a.name||a.slug)+ '" data-desc="' + esc(String(a.role||"").trim())+ '"' +
'>' + esc(a.name)+(vai?" - " + esc(vai):"")+ '</option>';
}

function htmlAgent(ds,slugDangChon){
return ds.length?ds.map(function(a){return optAgent(a,slugDangChon);}).join("")
:'<option value="">' + esc(window.t("cb.khong_agent"))+ '</option>';
}





var _langDS=[];

function htmlNgonNgu(cur){

var ra='<option value="auto"' +(cur==="auto"||!cur?" selected":"")+

'>' + esc(window.t("cb.lang_auto"))+ '</option>';

_langDS.forEach(function(l){

ra +='<option value="' + esc(l.ma)+ '"' +(l.ma===cur?" selected":"")+

'>' + esc(l.ten)+ '</option>';

});

return ra;

}






function secH(bieuTuong,key){
return '<div class="cb-sec-h">' + ic(bieuTuong)+ ' <span>' + esc(window.t(key))+ '</span></div>';
}

function voiInfo(tieuDe,them){return tieuDe.replace(/<\/div>$/,(them||infoBtn())+ "</div>");}



function htmlThe(val,cur,tKey,dKey){
return '<label class="cb-rc' +(val===cur?" on":"")+ '" data-v="' + val + '">' +
'<input type="radio" name="cbAud" value="' + val + '"' +(val===cur?" checked":"")+ '>' +
'<span class="cb-rc-dot"></span>' +
'<span class="cb-rc-t"><b>' + esc(window.t(tKey))+ '</b><small>' + esc(window.t(dKey))+
'</small></span></label>';
}


function htmlSeg(id,name,ds,cur){
return '<div class="cb-seg" id="' + id + '" role="radiogroup">' + ds.map(function(d){
return '<label class="cb-sg' +(d.v===cur?" on":"")+ '"><input type="radio" name="' + name +
'" value="' + esc(d.v)+ '"' +(d.v===cur?" checked":"")+ '><span>' + esc(d.t)+
'</span></label>';
}).join("")+ '</div>';
}




function htmlMuc(dangChon){
var ds=_mucDS.length?_mucDS:[{id:"suggest",nhan:window.t("cb.muc_chi_doc")}];
return htmlSeg("cbMuc","cbMuc",ds.map(function(m){return{v:m.id,t:m.nhan};}),dangChon);
}





function veCanhBao(id){
var m=mucCua(id);
if(!(m.canh_bao||[]).length){

return '<div class="cb-hint">' + esc(m.nhan)+ infoBtn()+ '</div>' +
infoBody(esc(window.t(id==="read_docs"?"cb2.mq_read_docs":"cb2.mq_doc")));
}
var HIEN=2;
return '<div class="cb-canhbao ' +(id==="full"?"full":"ghi")+ '">' +
'<div class="cb-canhbao-h">' + ic("triangle-alert")+ ' ' + esc(window.t("cb.canhbao_h1"))+
' <b>' + esc(m.nhan)+ '</b> ' + esc(window.t("cb.canhbao_h2"))+ '</div><ul>' +
m.canh_bao.map(function(s,i){
return '<li' +(i >=HIEN?' class="cb-more" hidden':"")+ '>' + esc(s)+ '</li>';
}).join("")+ '</ul>' +
(m.canh_bao.length > HIEN
?'<button type="button" class="cb-xem-du">' + esc(window.t("cb2.xem_du"))+ '</button>':"")+
'<label class="cb-ack"><input type="checkbox" id="cbAck"> ' + esc(window.t("cb.ack"))+ '</label></div>';
}


function tomTatDoiTuong(b){
var s=tomTatAi(b),g=b.gio_truc||{},nl=(b.ngoai_le||[]).length;
if(g.tu&&g.den)s +=" · " + window.t("cb.tt_gio_truc",{tu:g.tu,den:g.den});

return nl?s + " · " + window.t("cb.tt_ngoai_le",{n:nl}):s;
}

function tomTatAi(b){
var aud=b.audience||"nhom";
var nhom=(b.groups||[]).length,nguoi=(b.people||[]).length;
var cn=coNhom(b);
var s;
if(aud==="all"&&cn&&b.reply_when==="auto")return window.t("cb2.tt_auto");
if(aud==="all")s=window.t("cb2.tt_all");
else if(aud==="chon"){
s=cn?window.t("cb2.tt_chon",{nguoi:nguoi,nhom:nhom})
:window.t("cb2.tt_chon_ko_nhom",{nguoi:nguoi});
}else{
s=!cn?window.t("cb2.tt_moi_nguoi")
:(nhom?window.t("cb2.tt_nhom",{nhom:nhom}):window.t("cb2.tt_rieng"));
}

if(cn&&(aud==="all"||nhom)){
s +=" · " +(b.reply_when==="always"?window.t("cb.tl_moi_tin")
:b.reply_when==="auto"?window.t("cb.tl_tu_danh_gia"):window.t("cb.tl_goi_ten"));
}
return s;
}

function gioNgan(ts){
if(!ts)return "";
try{
var d=new Date(ts*1000),n=new Date();
return d.toDateString()===n.toDateString()
?d.toLocaleTimeString(LOC(),{hour:"2-digit",minute:"2-digit"})
:d.toLocaleDateString(LOC(),{day:"2-digit",month:"2-digit"});
}catch(e){return "";}
}






function veChonTK(b,chonSan,chinhXac){
var ds=[];
var da={};
((b&&b.accounts)||[]).forEach(function(a){ds.push(a);da[a.id]=true;});
_tkRanh.forEach(function(a){if(!da[a.id])ds.push(a);});

var khoa=_tkBan.filter(function(a){return !da[a.id];}).map(function(a){
var k=kenhCua(a.channel);
var tb=window.JavisConversations&&window.JavisConversations.tenBrain;
var khac=a.bot_brain&&a.bot_brain !==brain();
return '<div class="cb-tk cb-tk-khoa" aria-disabled="true">' +
'<span class="cb-tk-logo">' + logoKenh(a.channel,"18px")+ '</span>' +
'<span class="cb-tk-text"><b>' + esc(a.label||k.nhan)+ '</b><small>' + esc(k.nhan)+
(a.external_id?' · ' + esc((k.tien_to_ten||"")+ a.external_id):"")+ '</small>' +
'<small class="cb-tk-luu-y">' + ic("lock")+ ' ' + esc(window.t("cb.tk_khoa",{bot:a.bot_name||"?"}))+
(khac?' ' + esc(window.t("cb.tk_khoa_brain",{brain:tb?tb(a.bot_brain):a.bot_brain})):"")+ '</small>' +
'</span></div>';
}).join("");
var khoaBox=khoa?'<div class="cb-tk-list cb-tk-list-khoa">' + khoa + '</div>':"";
if(!ds.length)return '<div class="cb-trong-tk">' + esc(window.t("cb.tk_chua_co"))+ '</div>' + khoaBox;
var chon={};
if(!chinhXac)((b&&b.accounts)||[]).forEach(function(a){chon[a.id]=true;});
(chonSan||[]).forEach(function(id){chon[id]=true;});
return '<div class="cb-tk-list">' + ds.map(function(a){
var k=kenhCua(a.channel);
var ten=a.label||k.nhan;
return '<label class="cb-tk"><input type="checkbox" class="cb-tk-o" value="' + esc(a.id)+ '"' +
(chon[a.id]?" checked":"")+ ' data-k="' + esc(a.channel)+ '" data-ten="' + esc(ten)+ '">' +
'<span class="cb-tk-logo">' + logoKenh(a.channel,"18px")+ '</span>' +
'<span class="cb-tk-text"><b>' + esc(ten)+ '</b><small>' + esc(k.nhan)+
(a.external_id?' · ' + esc((k.tien_to_ten||"")+ a.external_id):"")+ '</small>' +


(k.kind==="account"?'<small class="cb-tk-luu-y">' + esc(window.t("cb.tk_ca_nhan_luu_y"))+ '</small>':"")+
'</span></label>';
}).join("")+ '</div>' + khoaBox;
}





function noiKenhMoi(xong){
var fn=window.JavisConversations&&window.JavisConversations.themTaiKhoan;
if(!fn)return alert(window.t("cb.chua_mo_duoc_kenh"));
fn({onXong:async function(tk){
try{
var d=await api("/chatbots?brain=" + encodeURIComponent(brain()));
_kenhDS=d.kenh||_kenhDS;
_tkRanh=d.tai_khoan||[];
_tkBan=d.tai_khoan_ban||_tkBan;
}catch(e){}



if(tk&&tk.id&&!_tkRanh.some(function(a){return a.id===tk.id;}))_tkRanh.push(tk);
xong(tk&&tk.id?tk.id:"");
}});
}















async function moForm(b,truoc){
var sua=!!b;
var br=brain();
var agents=await napAgent(br);
var chonSan=(truoc&&truoc.account_id)?[truoc.account_id]:[];
var buoc=(truoc&&truoc.buoc)||(sua?2:1);
var aud0=(b&&b.audience)||"nhom";
var muc0=(b&&b.muc_quyen)||"suggest";
var rw0=(b&&(b.reply_when==="auto"||b.reply_when==="always"))?b.reply_when:"mention";


var card0=(aud0==="all"&&rw0==="auto")?"auto":aud0;
var RP=window.JavisReplyPolicy;


var chon={group:{},private:{}};
((b&&b.groups)||[]).forEach(function(x){chon.group[x]=true;});
((b&&b.people)||[]).forEach(function(x){chon.private[x]=true;});
var pkTab="group",chats=[],pkQ="",pkSeq=0,pkHen=null;

var box=el(
'<div class="cb-modal"><div class="cb-form cb-wizard">' +
'<div class="cb-form-h">' +
'<h3>' + esc(sua?window.t("cb.sua_bot"):window.t("cb.bot_moi"))+ '</h3>' +
(sua?"":'<span class="cb-buoc" id="cbBuoc"></span>')+
'</div>' +


'<div class="cb-b" id="cbB1">' +

'<label for="cbTkBox">' + esc(window.t("cb.lb_tai_khoan"))+ infoBtn()+ '</label>' +
'<div id="cbTkBox">' + veChonTK(b,chonSan)+ '</div>' +
infoBody(esc(window.t("cb.hint_tai_khoan")))+
'<button class="s-btn-ghost cb-noi-kenh" type="button">' + ic("plus")+ ' ' +
esc(window.t("cb.noi_kenh_moi"))+ '</button>' +
'</div>' +


'<div class="cb-b" id="cbB2">' +
'<div class="cb-tom" id="cbTom"></div>' +


'<div class="cb-sec cb-sec0">' + secH("bot","cb2.s_ai")+
'<input id="cbName" value="' + esc(b?b.name:"")+ '" placeholder="' +
esc(window.t("cb.ph_ten"))+ '">' +
'<div class="cb-row cb-row-ag">' +
'<select id="cbAgent">' + htmlAgent(agents,(b&&(b.agent||{}).slug)||"")+ '</select>' +
'<button class="s-btn-ghost" id="cbNewAgent" type="button">' + ic("plus")+ ' ' +
esc(window.t("cb.tao_agent"))+ '</button>' +
'</div>' +
'<div class="cb-hint">' + esc(window.t("cb2.s_ai_hint",{brain:br}))+ '</div>' +
'</div>' +


'<div class="cb-sec">' + secH("users","cb2.s_doituong")+

'<div class="cb-hint" id="cbKoNhom" hidden></div>' +
'<div class="cb-rcs" id="cbRcs">' +
htmlThe("auto",card0,"cb2.aud_auto_t","cb2.aud_auto_d")+
htmlThe("all",card0,"cb2.aud_all_t","cb2.aud_all_d")+
htmlThe("nhom",card0,"cb2.aud_nhom_t","cb2.aud_nhom_d")+
htmlThe("chon",card0,"cb2.aud_chon_t","cb2.aud_chon_d")+
'</div>' +
'<label class="cb-ack cb-ack-aud" id="cbAckAudBox" style="display:none"><input type="checkbox" id="cbAckAud"> ' +
'<span id="cbAckAudT">' + esc(window.t("cb2.aud_all_ack"))+ '</span></label>' +
'<div class="cb-pk" id="cbPk" style="display:none">' +
'<div class="cb-pk-h">' +
'<div class="cb-pk-tabs">' +
'<button type="button" class="cb-pk-tab" data-t="group"></button>' +
'<button type="button" class="cb-pk-tab" data-t="private"></button>' +
'</div>' +
'<input id="cbPkQ" class="cb-pk-q" placeholder="' + esc(window.t("cb2.pk_tim"))+ '">' +
'</div>' +
'<div class="cb-pk-body" id="cbPkBody"></div>' +
'<div class="cb-pk-add">' +
'<input id="cbPkId" placeholder="' + esc(window.t("cb2.pk_them_id"))+ '">' +
'<button type="button" class="s-btn-ghost" id="cbPkAdd">' + esc(window.t("cb2.pk_them"))+ '</button>' +
'</div>' +
'<div class="cb-hint cb-pk-hint" id="cbPkHint"></div>' +
'</div>' +
'<div id="cbRwBox" style="display:none">' +
'<div id="cbRwSeg">' +
'<div class="cb-sub">' + esc(window.t("cb2.rw_lb"))+ infoBtn()+ '</div>' +
htmlSeg("cbRw","cbRw",[
{v:"mention",t:window.t("cb2.rw_mention")},
{v:"auto",t:window.t("cb2.rw_auto")},
{v:"always",t:window.t("cb2.rw_always")}],rw0)+

'<div class="info-body" id="cbRwH" hidden></div>' +
'</div>' +

'<div class="cb-hint cb-chi-tg" id="cbRwTg">' + ic("triangle-alert")+ ' <b>Telegram</b>: ' +
esc(window.t("cb2.rw_tg"))+ '</div>' +

(RP?RP.formHtml():'')+


'<div id="cbGtBox" style="display:none">' +
'<label class="cb-gio-truc" for="cbGroupTyping"><input type="checkbox" id="cbGroupTyping"' +
(!b||b.group_typing !==false?" checked":"")+ '> ' + esc(window.t("cb.group_typing"))+ infoBtn()+ '</label>' +
infoBody(esc(window.t("cb.hint_group_typing")))+
'</div>' +
'</div>' +
'</div>' +






'<div class="cb-sec">' + secH("shield","cb2.s_quyen")+
htmlMuc(muc0)+
'<div class="cb-muc-note">' + veCanhBao(muc0)+ '</div>' +
'</div>' +



'<div class="cb-sec">' + voiInfo(secH("alarm-clock","cb.s_gio_truc"))+
'<div class="cb-gio-truc">' +
'<label>' + esc(window.t("cb.gio_tu"))+
' <input type="time" id="cbGioTu" value="' + esc(((b&&b.gio_truc)||{}).tu||"")+ '"></label>' +
'<label>' + esc(window.t("cb.gio_den"))+
' <input type="time" id="cbGioDen" value="' + esc(((b&&b.gio_truc)||{}).den||"")+ '"></label>' +
'</div>' +
infoBody(esc(window.t("cb.hint_gio_truc")))+



'<div class="cb-gio-truc">' +
'<label for="cbNhuongTay">' + esc(window.t("cb.nhuong_tay"))+ infoBtn()+
' <input type="number" id="cbNhuongTay" min="0" max="240" step="1" style="width:8em" placeholder="' + esc(window.t("cb.ph_nhuong_tay"))+ '" value="' +
esc(b&&b.nhuong_tay_phut !=null?String(b.nhuong_tay_phut):"")+ '"></label>' +
'</div>' +
infoBody(esc(window.t("cb.hint_nhuong_tay")))+


'<div id="cbKbBox" style="display:none">' +
'<label class="cb-gio-truc" for="cbNhanKetBan"><input type="checkbox" id="cbNhanKetBan"' +
(b&&b.nhan_ket_ban?" checked":"")+ '> ' + esc(window.t("cb.nhan_ket_ban"))+ infoBtn()+ '</label>' +
infoBody(esc(window.t("cb.hint_nhan_ket_ban")))+
'</div>' +


'<div id="cbTagBox" style="display:none">' +
'<label for="cbTagMore">' + esc(window.t("cb.skip_tags"))+ infoBtn()+ '</label>' +
infoBody(esc(window.t("cb.hint_skip_tags")))+
'<div class="cb-tag-list" id="cbTagList"></div>' +
'<input id="cbTagMore" placeholder="' + esc(window.t("cb.ph_skip_tags"))+ '">' +
'</div>' +
'</div>' +





'<div class="cb-sec">' + voiInfo(secH("user","cb.s_ngoai_le"))+
'<div class="cb-pk">' +
'<div class="cb-pk-body" id="cbNlList"></div>' +
'<div class="cb-pk-add">' +
'<input id="cbNlQ" class="cb-pk-q" placeholder="' + esc(window.t("cb2.pk_tim"))+ '">' +
'<select id="cbNlPick"></select>' +
'<button type="button" class="s-btn-ghost" id="cbNlAdd">' + esc(window.t("cb2.pk_them"))+ '</button>' +
'</div>' +
'</div>' +
infoBody(esc(window.t("cb.hint_ngoai_le")))+
'</div>' +




'<details class="cb-nangcao">' +
'<summary>' + ic("settings")+ ' ' + esc(window.t("cb.nang_cao"))+ '</summary>' +
'<label for="cbNgonNgu">' + esc(window.t("cb.lb_ngon_ngu"))+ infoBtn()+ '</label>' +
'<select id="cbNgonNgu">' + htmlNgonNgu((b&&b.ngon_ngu)||"auto")+ '</select>' +
infoBody(esc(window.t("cb.hint_ngon_ngu")))+
'</details>' +
'</div>' +

'<div class="cb-form-acts">' +
'<button class="s-btn-ghost" id="cbLui" type="button"></button>' +
'<button class="s-btn" id="cbTien" type="button"></button>' +
'</div>' +
(sua?"":'<div class="cb-hint" id="cbTaoXong">' + esc(window.t("cb.tao_xong_1"))+ ' <b>' +
esc(window.t("cb.tao_xong_tat"))+ '</b>' +
esc(window.t("cb.tao_xong_2"))+ '</div>')+
'</div></div>');

document.body.appendChild(box);
var dong=function(){if(box.parentNode)box.parentNode.removeChild(box);};
box.onmousedown=function(e){if(e.target===box)dong();};


if(window.JavisAgentPicker){
window.JavisAgentPicker.enhance(box.querySelector("#cbAgent"),{title:window.t("ap.title")});
}


box.querySelector("#cbNewAgent").onclick=function(){
dong();
try{window.JavisNav.go("workspace");}catch(e){}
};

function giaTri(ten){
var n=box.querySelector('input[name="' + ten + '"]:checked');
return n?n.value:"";
}

function dongBo(ten){
box.querySelectorAll('input[name="' + ten + '"]').forEach(function(i){
i.parentNode.classList.toggle("on",i.checked);
});
}




var oNote=box.querySelector(".cb-muc-note");
function noiCanhBao(){
var nut=oNote.querySelector(".cb-xem-du");
if(nut)nut.onclick=function(){
oNote.querySelectorAll(".cb-more").forEach(function(li){li.hidden=false;});
nut.style.display="none";
};
}
box.querySelectorAll('input[name="cbMuc"]').forEach(function(i){
i.onchange=function(){dongBo("cbMuc");oNote.innerHTML=veCanhBao(giaTri("cbMuc"));noiCanhBao();};
});
noiCanhBao();


function tkDangChon(){
return Array.prototype.slice.call(box.querySelectorAll(".cb-tk-o:checked")).map(function(n){
return{id:n.value,channel:n.dataset.k,ten:n.dataset.ten||""};
});
}


function coNhomForm(){
return tkDangChon().some(function(a){return kenhCua(a.channel).co_nhom;});
}

function coZaloCaNhan(){
return tkDangChon().some(function(a){return a.channel==="zalo_personal";});
}



var tagChon={},tagDs=[],tagCo=true,tagKhoa="";
((b&&b.skip_labels)||[]).forEach(function(x){tagChon[x]=true;});
function veTag(){
var el=box.querySelector("#cbTagList");
var ten=tagDs.slice();
Object.keys(tagChon).forEach(function(x){if(ten.indexOf(x)< 0)ten.push(x);});
if(!ten.length){
el.innerHTML='<div class="cb-pk-rong">' + esc(window.t(tagCo?"cb.skip_tags_none":"cb.skip_tags_old"))+ '</div>';
return;
}
el.innerHTML=ten.map(function(x){
return '<label class="cb-pk-li"><input type="checkbox" data-tag="' + esc(x)+ '"' +(tagChon[x]?" checked":"")+
'><span class="cb-pk-n">' + esc(x)+ '</span></label>';
}).join("");
el.querySelectorAll("input[type=checkbox]").forEach(function(i){
i.onchange=function(){tagChon[i.dataset.tag]=i.checked;};
});
}
async function taiTag(){
var ids=tkDangChon().map(function(a){return a.id;}).join(",");
if(ids===tagKhoa)return;
tagKhoa=ids;
try{
var d=await api("/chatbots/zalo-labels?account_ids=" + encodeURIComponent(ids)+
(sua?"&bot_id=" + encodeURIComponent(b.id):""));
if(ids !==tagKhoa)return;
tagDs=d.labels||[];
tagCo=d.supported !==false;
}catch(e){tagDs=[];tagCo=false;}
veTag();
}
function tagLuu(){
var ds=Object.keys(tagChon).filter(function(x){return tagChon[x];});
((box.querySelector("#cbTagMore")||{}).value||"").split(",").forEach(function(x){
x=x.trim();
if(x&&ds.indexOf(x)< 0)ds.push(x);
});
return JSON.stringify(ds);
}


function demChon(loai){
return Object.keys(chon[loai]).filter(function(k){return chon[loai][k];}).length;
}
function veTabPk(){
box.querySelectorAll(".cb-pk-tab").forEach(function(t){
var loai=t.dataset.t;
t.textContent=window.t(loai==="group"?"cb2.pk_nhom":"cb2.pk_nguoi")+ " " + demChon(loai);
t.classList.toggle("on",loai===pkTab);
});
}
function vePk(){
var body=box.querySelector("#cbPkBody");
var ds=chats.filter(function(c){return c.loai===pkTab;});

Object.keys(chon[pkTab]).forEach(function(id){
if(chon[pkTab][id]&&!ds.some(function(x){return x.id===id;})){
ds.push({id:id,ten:id,loai:pkTab,luc:0,cho:false});
}
});
veTabPk();
if(!ds.length){
body.innerHTML='<div class="cb-pk-rong">' + esc(window.t("cb2.pk_rong"))+ '</div>';
return;
}
body.innerHTML=ds.map(function(c){
return '<label class="cb-pk-li"><input type="checkbox" data-id="' + esc(c.id)+ '"' +
(chon[pkTab][c.id]?" checked":"")+ '><span class="cb-pk-n">' + esc(c.ten||c.id)+ '</span>' +
(c.cho?'<span class="cb-bd">' + esc(window.t("cb2.pk_cho"))+ '</span>'
:'<small>' + esc(gioNgan(c.luc))+ '</small>')+ '</label>';
}).join("");
body.querySelectorAll("input[type=checkbox]").forEach(function(i){
i.onchange=function(){chon[pkTab][i.dataset.id]=i.checked;veTabPk();};
});
}
async function taiChats(){
var ids=tkDangChon().map(function(a){return a.id;}).join(",");
if(!ids&&!sua){chats=[];vePk();return;}
var lan=++pkSeq;
box.querySelector("#cbPkBody").innerHTML='<div class="cb-pk-rong">' + esc(window.t("cb2.pk_dang_tai"))+ '</div>';
try{
var d=await api("/chatbots/chats?account_ids=" + encodeURIComponent(ids)+
(sua?"&bot_id=" + encodeURIComponent(b.id):"")+
"&q=" + encodeURIComponent(pkQ)+ "&limit=80");
if(lan !==pkSeq)return;
chats=d.chats||[];
}catch(e){if(lan !==pkSeq)return;chats=[];}
vePk();
}
box.querySelectorAll(".cb-pk-tab").forEach(function(t){
t.onclick=function(){pkTab=t.dataset.t;vePk();apGoiY();};
});
box.querySelector("#cbPkQ").oninput=function(){
pkQ=this.value.trim();
clearTimeout(pkHen);
pkHen=setTimeout(taiChats,250);
};
box.querySelector("#cbPkAdd").onclick=function(){
var o=box.querySelector("#cbPkId");
var id=o.value.trim();
if(!id)return;
chon[pkTab][id]=true;
o.value="";
vePk();
};


var nlDs=((b&&b.ngoai_le)||[]).map(function(e){return Object.assign({},e);});
var nlChats=[],nlQ="",nlSeq=0,nlHen=null;
function nlKhoa(e){return e.account_id + "\n" + e.chat_id;}
function nlTenTk(aid){
var a=tkDangChon().filter(function(x){return x.id===aid;})[0];
return a?(a.ten||a.id):aid;
}
function veNl(){
var list=box.querySelector("#cbNlList");
var muc=_mucDS.length?_mucDS:[{id:"suggest",nhan:window.t("cb.muc_chi_doc")}];
list.innerHTML=nlDs.length?nlDs.map(function(e,i){
return '<div class="cb-pk-li" data-i="' + i + '"><span class="cb-pk-n">' + esc(e.ten||e.chat_id)+
' <small>' + esc(nlTenTk(e.account_id))+ '</small></span>' +
'<select class="cb-nl-muc">' + muc.map(function(m){
return '<option value="' + esc(m.id)+ '"' +(m.id===e.muc_quyen?" selected":"")+ '>' + esc(m.nhan)+ '</option>';
}).join("")+ '</select>' +
'<input class="cb-nl-cho" type="number" min="0" max="60" style="width:70px" placeholder="' +
esc(window.t("cb.ph_nl_cho"))+ '" value="' +(e.cho_giay==null?"":esc(String(e.cho_giay)))+ '">' +
'<button type="button" class="s-btn-ghost cb-nl-xoa">' + esc(window.t("cb.nl_bo"))+ '</button></div>';
}).join(""):'<div class="cb-pk-rong">' + esc(window.t("cb.nl_rong"))+ '</div>';
list.querySelectorAll(".cb-pk-li").forEach(function(r){
var e=nlDs[+r.dataset.i];
r.querySelector(".cb-nl-muc").onchange=function(){e.muc_quyen=this.value;};
r.querySelector(".cb-nl-cho").oninput=function(){
var v=this.value.trim();
e.cho_giay=v===""?null:+v;
};
r.querySelector(".cb-nl-xoa").onclick=function(){nlDs.splice(+r.dataset.i,1);veNl();veNlPick();};
});
}
function veNlPick(){
var co={};
nlDs.forEach(function(e){co[nlKhoa(e)]=true;});
var ds=nlChats.filter(function(c){return !co[nlKhoa({account_id:c.tk,chat_id:c.id})];});
box.querySelector("#cbNlPick").innerHTML=ds.length?ds.map(function(c){
return '<option value="' + esc(c.tk + "\n" + c.id)+ '">' + esc((c.ten||c.id)+ " · " + nlTenTk(c.tk))+ '</option>';
}).join(""):'<option value="">' + esc(window.t("cb2.pk_rong"))+ '</option>';
}
async function taiNl(){
var ids=tkDangChon().map(function(a){return a.id;}).join(",");
var lan=++nlSeq;
if(!ids){nlChats=[];veNlPick();return;}
try{
var d=await api("/chatbots/chats?account_ids=" + encodeURIComponent(ids)+
"&q=" + encodeURIComponent(nlQ)+ "&limit=80");
if(lan !==nlSeq)return;

nlChats=(d.chats||[]).filter(function(c){return c.loai==="private"&&c.tk;});
}catch(e){if(lan !==nlSeq)return;nlChats=[];}
veNlPick();
}
box.querySelector("#cbNlQ").oninput=function(){
nlQ=this.value.trim();
clearTimeout(nlHen);
nlHen=setTimeout(taiNl,250);
};
box.querySelector("#cbNlAdd").onclick=function(){
var v=box.querySelector("#cbNlPick").value;
if(!v)return;
var p=v.split("\n");
var c=nlChats.filter(function(x){return x.tk===p[0]&&x.id===p[1];})[0]||{};

nlDs.push({account_id:p[0],chat_id:p[1],ten:c.ten&&c.ten !==p[1]?c.ten:"",
muc_quyen:(b&&b.muc_quyen)||"suggest",cho_giay:null});
veNl();
veNlPick();
};
veNl();


var RW_H={mention:"cb2.rw_mention_h",auto:"cb2.rw_auto_h",always:"cb2.rw_always_h"};
function veRw(){
var card=giaTri("cbAud")||card0;
var tuDong=card==="auto";

var nutAuto=box.querySelector('input[name="cbRw"][value="auto"]');
if(nutAuto)nutAuto.parentNode.style.display=card==="all"?"none":"";
if(card==="all"&&giaTri("cbRw")==="auto")box.querySelector('input[name="cbRw"][value="mention"]').checked=true;
dongBo("cbRw");

box.querySelector("#cbRwSeg").style.display=tuDong?"none":"";
var v=tuDong?"auto":(giaTri("cbRw")||"mention");
box.querySelector("#cbRwH").textContent=window.t(RW_H[v]);
var coTg=tkDangChon().some(function(a){return a.channel==="telegram";});
box.querySelector("#cbRwTg").style.display=coTg&&v !=="mention"?"":"none";
var rpBox=box.querySelector("#cbRpBox");
if(rpBox)rpBox.style.display=v==="auto"?"":"none";
}
box.querySelectorAll('input[name="cbRw"]').forEach(function(i){i.onchange=veRw;});


function apGoiY(){
var aud=giaTri("cbAud")||card0;
box.querySelector("#cbPkHint").textContent=window.t(
aud==="nhom"?"cb2.pk_goi_nhom":(pkTab==="group"?"cb2.pk_goi_nhom":"cb2.pk_goi_nguoi"));
}
function chuThe(v,tKey,dKey){
var th=box.querySelector('.cb-rc[data-v="' + v + '"]');
th.querySelector("b").textContent=window.t(tKey);
th.querySelector("small").textContent=window.t(dKey);
}
function apDoiTuong(){
var co=coNhomForm();
var aud=giaTri("cbAud")||card0;



box.querySelector('.cb-rc[data-v="all"]').style.display=co?"":"none";
box.querySelector('.cb-rc[data-v="auto"]').style.display=co?"":"none";
if(!co&&(aud==="all"||aud==="auto")){
box.querySelector('input[name="cbAud"][value="nhom"]').checked=true;
aud="nhom";
}
if(co){
chuThe("nhom","cb2.aud_nhom_t","cb2.aud_nhom_d");
chuThe("chon","cb2.aud_chon_t","cb2.aud_chon_d");
}else{
chuThe("nhom","cb2.aud_moi_t","cb2.aud_moi_d");
chuThe("chon","cb2.aud_chon_ko_t","cb2.aud_chon_ko_d");
}
dongBo("cbAud");


box.querySelector("#cbAckAudBox").style.display=
(aud==="all"||aud==="auto")&&!(sua&&b.audience==="all")?"":"none";
box.querySelector("#cbAckAudT").textContent=window.t(aud==="auto"?"cb2.aud_auto_ack":"cb2.aud_all_ack");
var tabs=aud==="nhom"?(co?["group"]:[]):aud==="chon"?(co?["group","private"]:["private"]):[];
if(tabs.length&&tabs.indexOf(pkTab)< 0)pkTab=tabs[0];
box.querySelector("#cbPk").style.display=tabs.length?"":"none";
box.querySelectorAll(".cb-pk-tab").forEach(function(t){
t.style.display=tabs.indexOf(t.dataset.t)>=0?"":"none";
});
box.querySelector("#cbRwBox").style.display=co?"":"none";
box.querySelector("#cbKbBox").style.display=coZaloCaNhan()?"":"none";
box.querySelector("#cbGtBox").style.display=co&&coZaloCaNhan()?"":"none";
box.querySelector("#cbTagBox").style.display=coZaloCaNhan()?"":"none";
if(coZaloCaNhan())taiTag();

var koNhom=box.querySelector("#cbKoNhom");
var dsTk=tkDangChon();
if(!co&&dsTk.length){
var tenKenh=[];
dsTk.forEach(function(a){
var n=kenhCua(a.channel).nhan;
if(tenKenh.indexOf(n)< 0)tenKenh.push(n);
});
koNhom.textContent=window.t("cb2.ko_nhom",{kenh:tenKenh.join(", ")});
koNhom.hidden=false;
}else{
koNhom.hidden=true;
}
apGoiY();
veRw();
if(tabs.length)taiChats();
}
box.querySelectorAll('input[name="cbAud"]').forEach(function(i){i.onchange=apDoiTuong;});



function veTom(){
var t=box.querySelector("#cbTom");
if(!t)return;
var ds=tkDangChon();
t.innerHTML='<span class="cb-tom-l">' + esc(window.t("cb.tra_loi_o"))+ '</span> ' +
(ds.length?ds.map(function(a){


return '<span class="cb-kenh-chip">' + logoKenh(a.channel)+ " " + esc(a.ten)+
' <span class="cb-tom-kenh">· ' + esc(kenhCua(a.channel).nhan)+ "</span></span>";
}).join(" "):'<span class="cb-warn">' + esc(window.t("cb.chua_chon_tk"))+ '</span>')+
' <button type="button" class="cb-doi-tk">' + esc(window.t("cb.doi"))+ '</button>';
var nut=t.querySelector(".cb-doi-tk");
if(nut)nut.onclick=function(){veBuoc(1);};
}


function noiTK(){
box.querySelectorAll(".cb-tk-o").forEach(function(n){
n.onchange=function(){apDoiTuong();veTom();taiNl();};
});
apDoiTuong();
veTom();
taiNl();
}
noiTK();

box.querySelector(".cb-noi-kenh").onclick=function(){
noiKenhMoi(function(aid){
var giu=tkDangChon().map(function(a){return a.id;});
if(aid)giu.push(aid);
box.querySelector("#cbTkBox").innerHTML=veChonTK(b,giu,true);
noiTK();
});
};



function veBuoc(n){
buoc=n;
box.querySelector("#cbB1").style.display=n===1?"":"none";
box.querySelector("#cbB2").style.display=n===2?"":"none";
var nhan=box.querySelector("#cbBuoc");
if(nhan)nhan.textContent=window.t("cb.buoc_may",{n:n});



var luiLaDong=sua?n===2:n===1;
box.querySelector("#cbLui").textContent=luiLaDong?window.t("common.cancel")
:window.t("cb.quay_lai");
box.querySelector("#cbLui").onclick=luiLaDong?dong:function(){veBuoc(sua?2:1);};
box.querySelector("#cbTien").textContent=n===1?window.t("cb.tiep_tuc")
:(sua?window.t("common.save"):window.t("cb.tao_bot"));
var xong=box.querySelector("#cbTaoXong");
if(xong)xong.style.display=n===2?"":"none";
if(n===2)veTom();
box.querySelector(".cb-form").scrollTop=0;
}
box.querySelector("#cbTien").onclick=function(){if(buoc===1)sangBuoc2();else luu();};
veBuoc(buoc);


function sangBuoc2(){
if(!tkDangChon().length)return alert(window.t("cb.chon_tai_khoan"));
var ten=box.querySelector("#cbName");

if(!ten.value.trim())ten.value=(tkDangChon()[0]||{}).ten||"";
veBuoc(2);
}

async function luu(){
var ten=box.querySelector("#cbName").value.trim();
var ag=box.querySelector("#cbAgent").value;
var muc=giaTri("cbMuc")||"suggest";
var ack=box.querySelector("#cbAck");
var ids=tkDangChon().map(function(a){return a.id;});
if(!ids.length){veBuoc(1);return alert(window.t("cb.chon_tai_khoan"));}
if(!ten)return alert(window.t("cb.nhap_ten"));
if(!ag)return alert(window.t("cb.chon_agent"));


if(mucCua(muc).can_xac_nhan&&!(ack&&ack.checked)){
return alert(window.t("cb.can_ack",{muc:mucCua(muc).nhan}));
}
if(muc==="full"&&!confirm(window.t("cb.xn_full",{ten:ten})))return;
var co=coNhomForm();
var the=giaTri("cbAud")||"nhom";
if(!co&&(the==="all"||the==="auto"))the="nhom";

var aud=the==="auto"?"all":the;
if(aud==="all"&&!(sua&&b.audience==="all")&&!box.querySelector("#cbAckAud").checked){
return alert(window.t("cb2.can_ack_aud"));
}
function ds(loai){
return Object.keys(chon[loai]).filter(function(k){return chon[loai][k];});
}
var gioTu=((box.querySelector("#cbGioTu")||{}).value||"").trim();
var gioDen=((box.querySelector("#cbGioDen")||{}).value||"").trim();
if(!gioTu !==!gioDen)return alert(window.t("cb.gio_thieu"));
var nhuong=((box.querySelector("#cbNhuongTay")||{}).value||"").trim();
if(nhuong !==""&&!(/^\d+$/.test(nhuong)&&+nhuong <=240))return alert(window.t("cb.nhuong_tay_sai"));
if(nlDs.some(function(e){return e.cho_giay !=null&&!(e.cho_giay >=0&&e.cho_giay <=60&&e.cho_giay%1===0);})){
return alert(window.t("cb.ngoai_le_sai"));
}


var hang={suggest:0,read_docs:1,auto:2,full:3},truoc={};
((sua&&b.ngoai_le)||[]).forEach(function(e){truoc[nlKhoa(e)]=e.muc_quyen;});
var nang=nlDs.filter(function(e){
var k=nlKhoa(e);
return hang[e.muc_quyen]>=2&&hang[e.muc_quyen]>(truoc[k]in hang?hang[truoc[k]]:-1);
});
if(nang.length&&!confirm(window.t("cb.xn_ngoai_le",{
ds:nang.map(function(e){return(e.ten||e.chat_id)+ ": " + mucCua(e.muc_quyen).nhan;}).join(", ")})))return;


var chung={name:ten,agent_slug:ag,agent_brain:br,brain:br,
nguon_tra_loi:"agent",muc_quyen:muc,xac_nhan_rui_ro:"1",
ngon_ngu:(document.getElementById("cbNgonNgu")||{}).value||"auto",
audience:aud,people:ds("private").join("\n"),
groups:co?ds("group").join("\n"):"",
reply_when:co?(the==="auto"?"auto":(giaTri("cbRw")||"mention")):"mention",
account_ids:ids.join(","),
gio_truc:gioTu?JSON.stringify({tu:gioTu,den:gioDen}):"",
nhuong_tay_phut:nhuong,ngoai_le:JSON.stringify(nlDs),
nhan_ket_ban:coZaloCaNhan()&&(box.querySelector("#cbNhanKetBan")||{}).checked?"1":"0",
group_typing:(box.querySelector("#cbGroupTyping")||{}).checked===false?"0":"1",
skip_labels:coZaloCaNhan()?tagLuu():"[]"};
if(nang.length)chung.xac_nhan_ngoai_le="1";
try{
if(sua){
await api("/chatbots/" + encodeURIComponent(b.id)+ "/update",{method:"POST",body:fd(chung)});
}else{
await api("/chatbots",{method:"POST",body:fd(chung)});
}
}catch(e){return alert(window.t("cb.loi_luu")+ " " + e.message);}
dong();
tai();
}
}



document.addEventListener("javis:chatbot-new",function(e){
var aid=(e.detail||{}).account_id;
doiNap(function(){moForm(null,{account_id:aid});});
});



document.addEventListener("javis:chatbot-open",function(e){
var id=(e.detail||{}).bot_id;
if(!id)return;
var lan=0;
(function thu(){
var b=_bots.filter(function(x){return x.id===id;})[0];
if(b&&_kenhDS.length)return moForm(b);
if(lan++ > 20)return b?moForm(b):alert(window.t("ib.bot_other_brain"));
setTimeout(thu,150);
})();
});









function doiNap(xong){
var cho=0;
(function thu(){
if((_kenhDS.length&&_bots)||cho++ > 20)return xong();
setTimeout(thu,150);
})();
}

window.JavisChatbots={render:render};
})();
