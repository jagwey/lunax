









(function(){
"use strict";




function ic(ten,opt){return(window.ic?window.ic(ten,opt):"");}

const esc=(s)=>(s||"").toString()
.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
.replace(/"/g,"&quot;").replace(/'/g,"&#39;");





let _tuVi=null;
function tuDienVi(){
if(_tuVi)return _tuVi;
_tuVi={};
try{
const req=process.mainModule.require;
const p=req("path");
const goc=p.dirname(process.mainModule.filename);
[p.join(process.cwd(),"dashboard/i18n/vi.json"),
p.join(goc,"../../dashboard/i18n/vi.json"),
p.join(goc,"i18n/vi.json")].forEach((d)=>{
if(Object.keys(_tuVi).length)return;
try{_tuVi=req(d)||{};}catch(e){}
});
}catch(e){}
return _tuVi;
}




function tw(khoa,bien){
if(typeof window !=="undefined"&&window.t)return window.t(khoa,bien);
const s=tuDienVi()[khoa];
if(s==null)return khoa;
return String(s).replace(/\{(\w+)\}/g,(m,ten)=>
(bien&&bien[ten]!=null)?String(bien[ten]):m);
}

function infoBtn(){var J=typeof window !=="undefined"&&window.JavisInfo;return J?J.btn(tw("info.more")):"";}
function infoBody(html){
var J=typeof window !=="undefined"&&window.JavisInfo;
return J?J.body(html):'<div class="info-body">' + html + "</div>";
}


function nhanNhom(ten){
const i=(typeof window !=="undefined")&&window.JavisI18n;
return i&&typeof i.catLabel==="function"?i.catLabel(ten):(ten||"");
}



function nn(v,mac){
if(!v)return mac||"";
if(typeof v==="string")return v;




const lang=(window.JavisI18n&&JavisI18n.lang())||"vi";
return v[lang]||v.en||Object.values(v)[0]||mac||"";
}

function co(b){
b=Number(b||0);
if(!b)return "";
if(b < 1024)return b + " B";
if(b < 1024*1024)return Math.round(b / 1024)+ " KB";
return(b / 1024 / 1024).toFixed(1)+ " MB";
}

async function postJson(url,obj){
try{
const r=await fetch(url,{
method:"POST",headers:{"Content-Type":"application/json"},
body:JSON.stringify(obj||{})
});
return await r.json();
}catch(e){return{ok:false,error:String(e)};}
}




function modal(html,pkm){
let m=document.getElementById("packModal");
if(!m){
m=document.createElement("div");
m.id="packModal";
document.body.appendChild(m);
}


m.className="mp-overlay open" +(pkm?" pkm-lop":"");
m.innerHTML='<div class="mp-box' +(pkm?" pkm":"")+ '">'
+(pkm?'<div class="pkm-nam"></div>':"")+ html + '</div>';
m.querySelectorAll('[data-act="close"]').forEach(b=> b.onclick=dong);


m.onclick=(e)=>{if(e.target===m)dong();};
return m;
}
function dong(){
const m=document.getElementById("packModal");
if(m){m.classList.remove("open");m.onclick=null;}
}



function pkmDau(g,ten,phu){
return '<div class="pkm-dau">' +(g?veAvatar(g):"")
+ '<div class="pkm-chu"><div class="pkm-ten">' + ten + '</div>'
+(phu?'<div class="pkm-phu">' + phu + '</div>':"")+ '</div>'
+ '<button class="mp-x" data-act="close" title="' + esc(tw("common.close"))+ '">'
+ ic("x")+ '</button></div>';
}

function dangCho(ten,dong2){
modal(pkmDau(null,esc(ten),"")
+ '<div class="pkm-danh"><div class="pkm-quay"></div><div>' + esc(dong2)+ '</div></div>',true);
}



function manHinhLoi(ten,loi,buoc,lamLai){
modal(pkmDau(null,esc(ten),"")
+ '<div class="pkm-than"><div class="pkm-canh do">'
+ '<div class="pkm-canh-tieu">' + ic("triangle-alert")+ tw("store.err.title")+ '</div>'
+ '<div>' + esc(loi)+ '</div>'
+(buoc?'<div class="pkm-o-phu">' + tw("store.err.stage",{buoc:esc(buoc)})
+ '</div>':"")
+ '</div></div>'
+ '<div class="pkm-chan">'
+(lamLai?'<button class="mp-btn" id="pkLai">' + tw("store.pick_other_file")
+ '</button>':"")
+ '<button class="mp-btn primary" data-act="close">' + tw("common.close")
+ '</button></div>',true);
const b=document.getElementById("pkLai");
if(b)b.onclick=lamLai;
}







function hoi(o){
return new Promise(resolve=>{
let xong=false;
const tra=(v)=>{if(!xong){xong=true;resolve(v);}};
const m=modal(pkmDau(o.icon?{id:o.id||"",name:o.ten,icon:o.icon}:null,
esc(o.tieu),o.phu?esc(o.phu):"")
+ '<div class="pkm-than">'
+ '<div class="pkm-canh ' +(o.mau||"vang")+ '">'
+ '<div class="pkm-canh-tieu">' + ic(o.mau==="do"?"triangle-alert":"info")
+ esc(o.canhTieu||tw("store.confirm.title"))+ '</div>'
+ '<div>' +(o.than||"")+ '</div></div>'
+(o.themHtml||"")+ '</div>'
+ '<div class="pkm-chan">'
+ '<button class="mp-btn" id="pkHoiKhong">'
+ esc(o.khong||tw("common.cancel"))+ '</button>'
+ '<button class="mp-btn ' +(o.mau==="do"?"danger":"primary")+ '" id="pkHoiCo">'
+ esc(o.co||tw("store.confirm.yes"))+ '</button></div>',true);

const k=document.getElementById("pkHoiKhong");
k.focus();
k.onclick=()=>{dong();tra(false);};
document.getElementById("pkHoiCo").onclick=()=>{dong();tra(true);};
m.querySelectorAll('[data-act="close"]').forEach(b=> b.onclick=()=>{dong();tra(false);});
m.onclick=(e)=>{if(e.target===m){dong();tra(false);}};
});
}












const LOAI={
agent:{nhan:"store.kind.agent",icon:"bot",trang:"workspace"},
skill:{nhan:"store.kind.skill",icon:"puzzle",trang:"skills"},
workflow:{nhan:"store.kind.workflow",icon:"workflow",trang:"workspace"},
tool:{nhan:"store.kind.tool",icon:"toolbox",trang:"plugins"},
connector:{nhan:"store.kind.connector",icon:"plug",trang:"mcp"},
bundle:{nhan:"store.kind.bundle",icon:"package",trang:""},


repo:{nhan:"store.kind.repo",icon:"git-branch",trang:""},
};
const THU_TU_LOAI=["agent","skill","workflow","tool","connector"];
const theoGoc=g=> !!(g&&g.upstream&&g.upstream.repo);
const trongTab=(g,loai)=> loai==="repo"?theoGoc(g):(g.kind||"bundle")===loai;

const tabKinds=ds=>(ds.some(theoGoc)?["repo"]:[]).concat(THU_TU_LOAI,
ds.some(g=> trongTab(g,"bundle"))?["bundle"]:[]);



let _maxMb=25;

let _thuMuc="";



let _loaiCho="";

let _timCho="";










let _veTrang=null;
let _veLuot=null;


function vaultTom(v){

const TEN={agents:"store.vault.agents",workflows:"store.vault.workflows",
skills:"store.vault.skills"};
return Object.keys(TEN)
.filter(k=>((v||{})[k]||[]).length)
.map(k=> tw(TEN[k],{count:v[k].length}));
}













function manHinhDongY(d,el,tuTep,tuy){
tuy=tuy||{};
const coMa=d.tier==="code";
const batSan=!coMa||!!tuy.batSan;
const py=(d.py_files||[]);
const kn=(d.connectors||[]);
const vt=vaultTom(d.vault);


const o=(nhan,gt,phu,rong)=>
'<div class="pkm-o' +(rong?" rong":"")+ '"><div class="pkm-o-nhan">' + nhan + '</div>'
+ gt +(phu?'<div class="pkm-o-phu">' + phu + '</div>':"")+ '</div>';
const bang=[
o(tw("store.inspect.file"),'<div class="pkm-o-gt">'
+ esc(d.filename||tw("store.inspect.file_fallback"))
+ ' <span class="nhe">· ' + co(d.size)+ '</span></div>'),
o(tw("store.inspect.sha"),
'<div class="pkm-o-ma">' + esc((d.sha256||"").slice(0,20))+ '…</div>',
tw("store.inspect.sha_note")),
kn.length?o(tw("store.inspect.add_conn"),
'<div class="pkm-o-gt">' + tw("store.inspect.conn_count",{count:kn.length})+ ' '
+ kn.map(x=> '<code>' + esc(x)+ '</code>').join(", ")+ '</div>',
tw("store.inspect.conn_note"),true):"",

vt.length?o(tw("store.inspect.add_vault")+ infoBtn(),
'<div class="pkm-o-gt">' + vt.join(", ")+ '</div>'
+ infoBody(esc(tw("store.inspect.vault_note"))),"",true):"",
].filter(Boolean).join("");

modal(
pkmDau(d,esc(nn(d.name,d.id))
+(d.version?'<span class="pkm-ver">v' + esc(d.version)+ '</span>':""),
'<code>' + esc(d.id)+ '</code>'
+(d.author&&d.author.name
?' · ' + tw("store.inspect.author",{ten:esc(d.author.name)}):""))
+ '<div class="pkm-than">'
+(nn(d.description)?'<p class="pkm-mota">' + esc(nn(d.description))+ '</p>':"")
+ '<div class="pkm-bang">' + bang + '</div>'
+(d.da_cai
?'<div class="pkm-canh vang"><div class="pkm-canh-tieu">' + ic("info")
+ tw("store.inspect.already.title")+ '</div><div>'
+ tw("store.inspect.already.body",
{ver:'<b>' + esc(d.da_cai.version||"?")+ '</b>'})
+ '</div></div>':"")


+(Array.isArray(d.replaces)&&d.replaces.length
?'<div class="pkm-canh vang"><div class="pkm-canh-tieu">' + ic("info")
+ tw("store.inspect.replaces.title")+ '</div><div>'
+ tw("store.inspect.replaces.body",
{ids:d.replaces.map(function(x){return '<code>' + esc(x)+ '</code>';}).join(", ")})
+ '</div></div>':"")
+(d.warning
?'<div class="pkm-canh vang"><div class="pkm-canh-tieu">' + ic("info")
+ tw("store.inspect.skipped.title")+ '</div><div>' + esc(d.warning)
+ '</div></div>':"")


+((d._tin&&d._tin.verified===false)
?'<div class="pkm-canh vang"><div class="pkm-canh-tieu">' + ic("info")
+ tw("store.inspect.community.title")+ '</div><div>'
+ tw("store.inspect.community.body")+ '</div></div>':"")







+(coMa
?'<div class="pkm-canh do"><div class="pkm-canh-tieu">' + ic("triangle-alert")
+ tw("store.inspect.code.title")+ '</div>'
+ '<div>' + tw("store.inspect.code.body")+ '</div>'
+(py.length
?'<div class="pkm-o-phu">' + tw("store.inspect.code.files")+ ' '
+ py.slice(0,12).map(x=> '<code>' + esc(x)+ '</code>').join(", ")
+(py.length > 12
?" " + tw("store.inspect.code.more",{count:py.length - 12}):"")
+ '</div>':"")
+ '</div>':"")







+ '<button class="pkm-gat" id="pkBat" type="button" aria-pressed="' +(batSan?"true":"false")+ '">'
+ '<span><span class="pkm-gat-t">' + tw("store.inspect.enable.title")+ '</span>'
+ '<span class="pkm-gat-s">'
+(batSan?tw("store.inspect.enable.on_note")
:tw("store.inspect.enable.off_note"))
+ '</span></span>'
+ '<span class="pkm-cong"><span></span></span></button>'
+ '</div>'
+ '<div class="pkm-chan"><span class="mp-note" id="pkNote"></span>'
+ '<button class="mp-btn" ' +(tuTep?'id="pkKhac"':'data-act="close"')+ '>'
+(tuTep?tw("store.pick_other_file"):tw("common.cancel"))+ '</button>'
+ '<button class="mp-btn primary" id="pkCai">' + tw("store.inspect.install_btn")
+ '</button></div>',true);



const trai=document.querySelector("#packModal .pkm-chan .mp-btn");
if(trai)trai.focus();
const khac=document.getElementById("pkKhac");
if(khac)khac.onclick=tuTep;
const gat=document.getElementById("pkBat");
gat.onclick=()=> gat.setAttribute("aria-pressed",
gat.getAttribute("aria-pressed")==="true"?"false":"true");
const note=document.getElementById("pkNote");
document.getElementById("pkCai").onclick=async()=>{
note.textContent=tw("store.installing");
const r=await postJson("/packs/install",{
staging_id:d.staging_id,consent_sha256:d.sha256,
enable:gat.getAttribute("aria-pressed")==="true",
source:d.source||{kind:"zip"},


brain:(typeof currentBrainPath==="function"?currentBrainPath():"")||"brain",
});
if(!r||!r.ok){
note.textContent=(r&&r.error)||tw("store.install_failed");
return;
}
dong();
if(typeof tuy.sauKhiCai==="function")tuy.sauKhiCai(r);
else veLai(el);
baoDoiTen(d,r);
};
}




function baoDoiTen(d,r){
const ds=((r&&r.vault)||{}).doi_ten||[];
if(!ds.length)return;
modal(pkmDau(d,esc(tw("store.installed_renamed.title")),esc(nn(d.name,d.id)))
+ '<div class="pkm-than"><p class="pkm-mota">' + esc(tw("store.installed_renamed.body"))+ '</p><ul>'
+ ds.map(x=> '<li>' + tw("store.installed_renamed.row",
{goc:'<code>' + esc(x.goc||"")+ '</code>',moi:'<code>' + esc(x.slug||"")+ '</code>'})+ '</li>').join("")
+ '</ul></div><div class="pkm-chan"><button class="mp-btn primary" data-act="close">'
+ tw("common.close")+ '</button></div>',true);
}

async function tuUrl(el,url,expect,tin,tuy){



dangCho(tw("store.downloading.title"),tw("store.downloading.body"));
const d=await postJson("/packs/install-url",{url:url,expect_sha256:expect||""});
if(!d||!d.ok){
manHinhLoi(tw("store.install_from_store"),
(d&&d.error)||tw("store.download_failed"),d&&d.stage);
return;
}
d._tin=tin||null;
manHinhDongY(d,el,null,tuy);
}









async function caiGoiKho(id,tuy){
tuy=tuy||{};
let ds;
try{ds=await(await fetch("/packs/store" + brainQuery("?"))).json();}catch(e){ds=null;}
const g=((ds&&ds.packs)||[]).find(x=> x&&x.id===id&&x.nguon !=="app");
if(!g||!g.download||!g.download.url)return "khong_co";
if(g.installed)return g.enabled===false?"da_tat":"da_cai";
const el=tuy.el||document.createElement("div");
await tuUrl(el,g.download.url,g.download.sha256,g,tuy);
return "mo";
}












async function goApp(ten,id){
const p=await postJson("/connect/core-toggle",{id:id,off:true,plan:true});
if(!p||!p.ok){
return{ok:false,error:(p&&p.error)||tw("store.conn.read_failed")};
}
const kn=p.connections||[];
const dongY=await hoi({
tieu:tw("store.conn.remove_title",{ten:ten}),
mau:"do",co:tw("proj.remove_short"),khong:tw("store.conn.keep"),
canhTieu:kn.length
?tw("store.conn.will_stop",{count:kn.length})
:tw("store.conn.sure"),
than:(kn.length
?tw("store.conn.stop_body",
{ten:"<b>" + kn.map(x=> esc(x.label)).join(", ")+ "</b>"})
:tw("store.conn.gone_body")),
});
if(!dongY)return{ok:false,huy:true};
const r=await postJson("/connect/core-toggle",{id:id,off:true,confirm:true});
return{ok:!!(r&&r.ok),error:(r&&r.error)||tw("store.conn.remove_failed")};
}




const MAU_AVATAR=["#2563eb","#e8590c","#0f766e","#16a34a","#7c3aed","#0891b2",
"#ca8a04","#dc2626","#0d9488","#db2777"];

function mauTheoId(id){
let h=0;
for(let i=0;i < String(id).length;i++)h=(h*31 + String(id).charCodeAt(i))>>> 0;
return MAU_AVATAR[h%MAU_AVATAR.length];
}

function veAvatar(g){












const src=String((g&&g.icon)||"");
if(/^(https?:|\/)/.test(src)){
return '<div class="kho-ava kho-ava-img"><img src="' + esc(src)
+ '" alt="" loading="lazy"></div>';
}
const kind=(g&&g.kind)||"bundle";
const A=typeof window !=="undefined"&&window.JavisAvatar;
if(kind==="agent"&&A&&A.html&&window.JavisPet){
try{return '<div class="kho-ava kho-ava-agent">' + A.html({slug:g.id||""},40)+ '</div>';}
catch(e){}
}
const coIcon=src&&window.Icons&&window.Icons.has&&window.Icons.has(src);
const ten=coIcon?src:(LOAI[kind]||LOAI.bundle).icon;
return '<div class="kho-ava kho-ava-ic" style="--kho-mau:' + mauTheoId(g.id)+ '">' + ic(ten)+ '</div>';
}



















function brainQuery(prefix){
const b=(typeof currentBrainPath==="function"?currentBrainPath():"")||"";
return b?prefix + "brain=" + encodeURIComponent(b):"";
}

function coBanMoi(g){
return !!(g&&g.nguon !=="app"&&g.installed&&g.installed_version&&g.version
&&g.installed_version !==g.version);
}

function nutThe(g){
const moi=coBanMoi(g);
if(g.nguon==="app"){
return g.installed
?{nhan:tw("store.btn.remove_from_javis"),lop:"kho-btn kho-btn-go",act:"coreoff"}
:{nhan:tw("store.btn.reinstall"),lop:"kho-btn kho-btn-chinh",act:"coreon"};
}
if(moi){
return{nhan:tw("store.btn.update_to",{ver:esc(g.version)}),
lop:"kho-btn kho-btn-chinh",act:"cai"};
}
if(g.installed){
return{nhan:tw("store.btn.uninstall"),lop:"kho-btn kho-btn-go",act:"go",tat:true};
}
return{nhan:tw("store.btn.install"),lop:"kho-btn kho-btn-chinh",act:"cai"};
}



function dongDaCai(g){


if(!g.installed){
return g.removed_from_brain
?'<div class="kho-daicai">' + ic("info")+ ' ' + tw("store.removed_from_brain")+ '</div>':"";
}
if(g.nguon==="app"||!g.installed_version){
return '<div class="kho-daicai">' + ic("check")+ ' ' + tw("store.installed_here")
+ '</div>' + dongBrainKhac(g);
}
if(coBanMoi(g)){
return '<div class="kho-daicai moi">' + ic("arrow-up")+ ' '
+ tw("store.running_store_has",
{cai:esc(g.installed_version),kho:esc(g.version)})+ '</div>' + dongBrainKhac(g);
}
return '<div class="kho-daicai">' + ic("check")+ ' '
+ tw("store.installed_latest",{ver:esc(g.installed_version)})+ '</div>' + dongBrainKhac(g);
}


function dongBrainKhac(g){
return g.items_brain
?'<div class="kho-daicai">' + ic("info")+ ' '
+ tw("store.items_other_brain",{brain:esc(g.items_brain)})+ '</div>':"";
}



function dongGoc(g){
if(!theoGoc(g))return "";
const u=g.upstream;
return '<div class="prov-meta kho-goc">' + ic("git-branch")+ ' ' + tw("store.upstream_follows")
+ ' <a href="https://github.com/' + esc(u.repo)+ '" target="_blank" rel="noopener noreferrer">'
+ esc(u.repo)+ '</a>'
+(u.synced?' · ' + esc(tw("store.upstream_synced",{ngay:u.synced})):"")+ '</div>';
}

function theKho(g){
const lo=LOAI[g.kind]||LOAI.bundle;
const n=nutThe(g);




const meta=[g.id,g.installed?"":(g.version?"v" + g.version:""),
(g.author&&g.author.name)||""].filter(Boolean).map(esc).join(" · ");


const moTa=nn(g.description);
const dai=moTa.length > 90;
return '<div class="cat-card kho-the" data-loai="' + esc(g.kind||"bundle")+ '"'
+ ' data-nhom="' + esc(g.nhom||"")+ '" data-ng="' +(g.verified?"1":"0")+ '">'





+ '<div class="kho-dau">' + veAvatar(g)
+ '<span class="kho-chips">'
+(g.tier==="code"?'<span class="kho-chip-ma">' + tw("store.tier.code")+ '</span>':"")
+ '<span class="kho-nhom">' + esc(g.nhom?nhanNhom(g.nhom):tw(lo.nhan))+ '</span>'
+ '</span></div>'
+ '<div class="kho-ten">' + esc(nn(g.name,g.id))
+(dai?infoBtn():"")
+ '</div>'
+ '<div class="cat-desc kho-mo-ta">' + esc(moTa)+ '</div>'
+(dai?infoBody(esc(moTa)):"")
+ '<div class="prov-meta">' + meta + '</div>'
+ dongGoc(g)
+ dongDaCai(g)
+ '<div class="kho-nut">'



+(n.tat
?'<button class="kho-btn kho-btn-phu" data-kho-act="tat" data-kho-id="' + esc(g.id)
+ '">' +(g.enabled===false?tw("cb.bat"):tw("cb.tat"))+ '</button>'
:"")
+ '<button class="' + n.lop + '" data-kho-act="' + n.act + '" data-kho-id="' + esc(g.id)+ '">'
+ n.nhan + '</button></div>'
+ '</div>';
}



let _kho={dl:null,loai:"connector",nhom:"Tất cả",trang:1,tim:"",sap:""};



const SAP={"de-xuat":"store.sort.recommended","moi":"store.sort.recent","ten":"store.sort.name"};
function docSap(){
try{const v=localStorage.getItem("javis.kho.sap");return SAP[v]?v:"de-xuat";}
catch(e){return "de-xuat";}
}


function sapXep(ds,kieu){
const co=ds.map((g,i)=>[g,i]);
const theoThu=(a,b)=> a[1]- b[1];
if(kieu==="moi"){
co.sort((a,b)=> String(b[0].updated||"").localeCompare(String(a[0].updated||""))||theoThu(a,b));
}else if(kieu==="ten"){
co.sort((a,b)=> nn(a[0].name,a[0].id).localeCompare(nn(b[0].name,b[0].id),"vi")||theoThu(a,b));
}else{
co.sort((a,b)=>(theoGoc(b[0])?1:0)-(theoGoc(a[0])?1:0)||theoThu(a,b));
}
return co.map(x=> x[0]);
}


const MOI_TRANG=18;

const CU_QUA=30*60;

async function veKho(el,host,lamMoi,loaiDau,timDau){
host.innerHTML='<div class="mp-empty">' + tw("store.catalog_loading")+ '</div>';
let d;
try{d=await(await fetch("/packs/store" +(lamMoi?"?refresh=1" + brainQuery("&"):brainQuery("?")))).json();}
catch(e){d={ok:false,error:String(e)};}
if(!d||!d.ok){

host.innerHTML='<div class="mp-empty">'
+ tw("store.catalog_failed",{loi:esc((d&&d.error)||tw("store.catalog_failed_reason"))})
+ '<br>' + tw("store.catalog_failed_hint")+ '</div>';
return;
}
_kho.dl=d;
_kho.trang=1;
_kho.tim=timDau||"";
if(loaiDau&&LOAI[loaiDau])_kho.loai=loaiDau;
_kho.nhom="Tất cả";
veLuoi(el,host);










const tuoi=d.fetched_at?(Date.now() / 1000 - Number(d.fetched_at)):0;
if(!lamMoi&&tuoi > CU_QUA){
fetch("/packs/store?refresh=1" + brainQuery("&"))
.then(r=> r.json())
.then(d2=>{
if(d2&&d2.ok&&_kho.dl===d){_kho.dl=d2;veLuoi(el,host);}
})
.catch(()=>{});
}
}






function ghiConTro(host){
const cu=host.querySelector?host.querySelector("#pkQ"):null;
if(!cu||document.activeElement !==cu)return null;
return{cu:cu,dau:cu.selectionStart,cuoi:cu.selectionEnd};
}

function traConTro(host,nho){
if(!nho)return;
const moi=host.querySelector?host.querySelector("#pkQ"):null;
if(!moi||moi===nho.cu)return;
try{moi.focus();}catch(e){}


try{
if(nho.dau !==null&&nho.dau !==undefined)moi.setSelectionRange(nho.dau,nho.cuoi);
}catch(e){}
}



function lenDauLuoi(host){
try{
const than=host.querySelector(".kho-than");
const thanh=host.querySelector(".kho-thanh");
let sc=than&&than.parentElement;
while(sc&&sc !==document.body&&!/(auto|scroll)/.test(getComputedStyle(sc).overflowY))sc=sc.parentElement;
if(!than||!sc)return;
const lech=than.getBoundingClientRect().top - sc.getBoundingClientRect().top
-(thanh?thanh.offsetHeight:0)- 8;
if(lech < 0)sc.scrollTop +=lech;
}catch(e){}
}

function veLuoi(el,host){
const d=_kho.dl||{packs:[]};
const ds=d.packs||[];
const dsLoai=tabKinds(ds);
if(!dsLoai.includes(_kho.loai))_kho.loai="skill";
const cungLoai=ds.filter(g=> trongTab(g,_kho.loai));
const daCai=cungLoai.filter(g=> g.installed);



const capNhat=ds.filter(coBanMoi);
const capNhatLoai=cungLoai.filter(coBanMoi);



const dem={};
cungLoai.forEach(g=>{const k=g.nhom||"Khác";dem[k]=(dem[k]||0)+ 1;});
const tenNhom=Object.keys(dem).sort((a,b)=> a.localeCompare(b,"vi"));




const congDong=cungLoai.filter(g=> !g.verified);
const laDaCai=_kho.nhom==="Đã cài";
const laCongDong=_kho.nhom==="Cộng đồng";
const laMoi=_kho.nhom==="Có bản mới";
const q=_kho.tim.trim().toLowerCase();
if(!SAP[_kho.sap])_kho.sap=docSap();
const hop=sapXep(cungLoai,_kho.sap).filter(g=>
(_kho.nhom==="Tất cả"
||(laDaCai?g.installed
:laMoi?coBanMoi(g)
:laCongDong?!g.verified
:(g.nhom||"Khác")===_kho.nhom))
&&(!q||(nn(g.name,g.id)+ " " + nn(g.description)+ " " + g.id).toLowerCase().includes(q)));

let gioLay="";
try{
if(d.fetched_at){
gioLay=new Date(d.fetched_at*1000)
.toLocaleTimeString("vi-VN",{hour:"2-digit",minute:"2-digit"});
}
}catch(e){gioLay="";}

const soTrang=Math.max(1,Math.ceil(hop.length / MOI_TRANG));
const trang=Math.min(Math.max(1,_kho.trang),soTrang);
_kho.trang=trang;
const hienThi=hop.slice((trang - 1)*MOI_TRANG,trang*MOI_TRANG);



const chonLoai=dsLoai.map(k=>{
const trong=ds.filter(g=> trongTab(g,k));
const nMoi=trong.filter(coBanMoi).length;
return '<option value="' + k + '"' +(k===_kho.loai?" selected":"")+ '>'
+ esc(tw(LOAI[k].nhan))+ ' (' + trong.length + ')'
+(nMoi?' · ' + esc(tw("store.tab_new_count",{count:nMoi})):"")+ '</option>';
}).join("");
const tabLoai=dsLoai.map(k=>{
const on=k===_kho.loai;
const trong=ds.filter(g=> trongTab(g,k));
const nMoi=trong.filter(coBanMoi).length;
return '<button class="kho-tab' +(on?" on":"")+ '" data-kho-loai="' + k + '">'
+ esc(tw(LOAI[k].nhan))
+ ' <span class="kho-dem">' + trong.length + '</span>'


+(nMoi?' <span class="kho-dem moi">' + tw("store.tab_new_count",{count:nMoi})
+ '</span>':"")
+ '</button>';
}).join("");

const hangNhom=(ten,so,on,ngan,nhan)=>
'<button class="kho-nav' +(on?" on":"")+(ngan?" ngan":"")+ '" data-kho-nhom="'
+ esc(ten)+ '"><span>' + esc(nhan||ten)+ '</span><span class="kho-navdem">' + so + '</span></button>';




const bangMoi=capNhat.length
?'<div class="kho-bao-moi">' + ic("arrow-up")
+ '<span><b>' + tw("store.updates_count",{count:capNhat.length})+ '</b> '
+ tw("store.updates_tail")+ '</span>'
+ dsLoai.filter(k=> k !=="repo"&&capNhat.some(g=>(g.kind||"bundle")===k))
.map(k=> '<button class="kho-chip" data-kho-moi="' + k + '">'
+ esc(tw(LOAI[k].nhan))+ ' ('
+ capNhat.filter(g=>(g.kind||"bundle")===k).length + ')</button>').join("")
+ '</div>'
:"";





const dsNhom=[["Tất cả",cungLoai.length,tw("studio.all")],["Đã cài",daCai.length,tw("ol.installed")]]
.concat(capNhatLoai.length?[["Có bản mới",capNhatLoai.length,tw("cs.upd_have_new")]]:[])
.concat(congDong.length?[["Cộng đồng",congDong.length,tw("store.community")]]:[])
.concat(tenNhom.map((t,i)=>[t,dem[t],nhanNhom(t),i===0]));
const chonNhom=dsNhom.map(([ten,so,nhan])=> '<option value="' + esc(ten)+ '"'
+(_kho.nhom===ten?" selected":"")+ '>' + esc(nhan)+ ' (' + so + ')</option>').join("");





const nutHd='<button class="mp-btn kho-hd-btn" data-kho-lammoi="1"'
+(gioLay?' title="' + esc(tw("store.catalog_at",{luc:gioLay}))+ '"':"")
+ ' aria-label="' + esc(tw("store.refresh"))+ '">'
+ ic("rotate-cw")+ '<span>' + tw("store.refresh")+ '</span></button>'
+ '<button class="mp-btn kho-hd-btn" data-kho-zip="1" aria-label="' + esc(tw("store.from_zip"))+ '">'
+ ic("upload-cloud")+ '<span>' + tw("store.from_zip")+ '</span></button>';

const nhoConTro=ghiConTro(host);
host.innerHTML=
(d.stale?'<div class="conn-guide" style="border-left:3px solid var(--warn,#e0a33e);padding-left:10px;margin-bottom:12px">' + tw("store.stale")+ '</div>':"")
+ bangMoi



+ '<div class="kho-thanh">'
+ '<div class="kho-tabs">' + tabLoai + '</div>'
+ '<select class="js-input kho-chon-loai" id="pkLoai" aria-label="' + esc(tw("store.kind_label"))+ '">'
+ chonLoai + '</select>'
+ '<select class="js-input kho-chon-nhom" id="pkNhom" aria-label="' + esc(tw("studio.groups"))+ '">'
+ chonNhom + '</select>'
+ '<div class="kho-hd">'
+ nutHd
+ '</div></div>'
+ '<div class="kho-than">'
+ '<div class="kho-chinh">'
+ '<div class="cat-tools kho-loc">'


+ '<input class="js-input kho-tim" id="pkQ" placeholder="'
+ esc(tw("store.search_ph",{loai:tw(LOAI[_kho.loai].nhan)}))
+ '" value="' + esc(_kho.tim)+ '">'
+ '<span class="kho-hd kho-hd-dt">' + nutHd + '</span>'
+ '<label class="kho-sap"><span>' + tw("store.sort_label")+ '</span>'
+ '<select class="js-input" id="pkSap">'
+ Object.keys(SAP).map(k=> '<option value="' + k + '"' +(k===_kho.sap?" selected":"")+ '>'
+ esc(tw(SAP[k]))+ '</option>').join("")
+ '</select></label>'
+ '<span class="prov-meta kho-so-muc">'
+(laDaCai?tw("store.count_installed",{count:hop.length})
:laMoi?tw("store.count_updates",{count:hop.length})
:laCongDong?tw("store.count_community",{count:hop.length})
:tw("store.count_items",{count:hop.length}))+ '</span>'
+ '</div>'
+ '<div class="cat-grid" id="pkGrid">' + hienThi.map(theKho).join("")+ '</div>'
+(hienThi.length?"":'<div class="mp-empty">'
+(laDaCai?tw("store.empty_installed",{loai:esc(tw(LOAI[_kho.loai].nhan))})
:laMoi?tw("store.empty_updates",{loai:esc(tw(LOAI[_kho.loai].nhan))})
:tw("store.empty_filter"))+ '</div>')
+(soTrang > 1
?'<div class="kho-trang"><span class="prov-meta">'
+ tw("store.paging",{tu:((trang - 1)*MOI_TRANG + 1),
den:Math.min(trang*MOI_TRANG,hop.length),
tong:hop.length})
+ '</span><span class="kho-trang-so">'
+ '<button class="kho-so" data-kho-trang="' +(trang - 1)+ '"' +(trang===1?" disabled":"")
+ ' aria-label="' + esc(tw("store.page_prev"))+ '">' + ic("chevron-left")+ '</button>'
+ Array.from({length:soTrang},(_,i)=>
'<button class="kho-so' +(i + 1===trang?" on":"")+ '" data-kho-trang="'
+(i + 1)+ '">' +(i + 1)+ '</button>').join("")
+ '<button class="kho-so" data-kho-trang="' +(trang + 1)+ '"' +(trang===soTrang?" disabled":"")
+ ' aria-label="' + esc(tw("store.page_next"))+ '">' + ic("chevron-right")+ '</button>'
+ '</span></div>'
:"")
+ '</div>'


+ '<div class="kho-cot">'
+ '<div class="kho-cot-tieu">' + tw("studio.groups")+ '</div>'
+ dsNhom.map(([ten,so,nhan,ngan])=> hangNhom(ten,so,_kho.nhom===ten,!!ngan,nhan)).join("")
+ '</div>'
+ '</div>';

traConTro(host,nhoConTro);

const lai=()=> veLuoi(el,host);
const doiLoai=(k)=>{_kho.loai=k;_kho.nhom="Tất cả";_kho.trang=1;_kho.tim="";lai();};
host.querySelectorAll("[data-kho-loai]").forEach(b=> b.onclick=()=> doiLoai(b.dataset.khoLoai));
const sl=host.querySelector?host.querySelector("#pkLoai"):null;
if(sl)sl.onchange=()=> doiLoai(sl.value);
host.querySelectorAll("[data-kho-nhom]").forEach(b=> b.onclick=()=>{
_kho.nhom=b.dataset.khoNhom;_kho.trang=1;lai();
});

host.querySelectorAll("[data-kho-moi]").forEach(b=> b.onclick=()=>{
_kho.loai=b.dataset.khoMoi;_kho.nhom="Có bản mới";
_kho.trang=1;_kho.tim="";lai();
});
host.querySelectorAll("[data-kho-trang]").forEach(b=> b.onclick=()=>{
_kho.trang=Number(b.dataset.khoTrang);lai();lenDauLuoi(host);
});
const ss=host.querySelector?host.querySelector("#pkSap"):null;
if(ss)ss.onchange=()=>{
_kho.sap=SAP[ss.value]?ss.value:"de-xuat";_kho.trang=1;
try{localStorage.setItem("javis.kho.sap",_kho.sap);}catch(e){}
lai();
};
const sn=host.querySelector?host.querySelector("#pkNhom"):null;
if(sn)sn.onchange=()=>{_kho.nhom=sn.value;_kho.trang=1;lai();};
const o=document.getElementById("pkQ");
if(o){
const loc=()=>{_kho.tim=o.value;_kho.trang=1;lai();};



o.oninput=(ev)=>{if(!(ev&&ev.isComposing))loc();};
o.oncompositionend=loc;
}
host.querySelectorAll("[data-kho-lammoi]").forEach(b=> b.onclick=()=> veKho(el,host,true,_kho.loai));
host.querySelectorAll("[data-kho-zip]").forEach(b=> b.onclick=()=> manHinhChon(el,_maxMb));



const tabOn=host.querySelector?host.querySelector(".kho-tab.on"):null;
const dai=tabOn&&tabOn.parentElement;
if(dai&&typeof requestAnimationFrame==="function")requestAnimationFrame(()=>{
if(dai.scrollWidth <=dai.clientWidth)return;
const t=tabOn.offsetLeft,w=tabOn.offsetWidth;
if(t < dai.scrollLeft)dai.scrollLeft=t;
else if(t + w > dai.scrollLeft + dai.clientWidth)dai.scrollLeft=t + w - dai.clientWidth;
});

const theo={};
ds.forEach(g=>{theo[g.id]=g;});
host.querySelectorAll("[data-kho-act]").forEach(b=> b.onclick=()=>{
const g=theo[b.dataset.khoId];
if(!g)return;
const act=b.dataset.khoAct;
if(act==="cai")return tuUrl(el,g.download.url,g.download.sha256,g);
if(act==="go")return hopGo(el,g.id);
if(act==="tat"){
return postJson("/packs/toggle",{id:g.id,enabled:g.enabled===false}).then(r=>{
if(r&&r.ok)veKho(el,host,false,_kho.loai);
else alert((r&&r.error)||tw("store.toggle_failed"));
});
}

if(act==="coreoff"){
return goApp(nn(g.name,g.id),g.id).then(r=>{
if(r.ok)veKho(el,host,false,_kho.loai);
else if(!r.huy)alert(r.error);
});
}
postJson("/connect/core-toggle",{id:g.id,off:false,confirm:true}).then(r=>{
if(r&&r.ok)veKho(el,host,false,_kho.loai);
else alert((r&&r.error)||tw("store.toggle_failed"));
});
});
}











function manHinhChon(el,maxMb,tuy){
tuy=tuy||{};
const m=modal(
pkmDau(null,(tuy.tieu||tw("store.from_zip"))+ infoBtn(),tuy.phu||tw("store.pick.body"))

+(tuy.tinHtml||infoBody(esc(tw("store.pick.trust"))
+(_thuMuc?"<br><br>" + tw("store.dir_note",{duong:"<code>" + esc(_thuMuc)+ "</code>"}):"")))
+ '<div class="pkm-than">'
+ '<label class="pkm-tha" id="pkTha">'
+ '<input type="file" accept=".zip" id="pkTepHop" style="display:none">'
+ '<span class="pkm-tha-ico">' + ic("upload-cloud")+ '</span>'
+ '<span class="pkm-tha-t">' + tw("store.pick.drop")+ '</span>'
+ '<span class="pkm-tha-s">' + tw("store.pick.or")+ ' <u>' + tw("store.pick.browse")
+ '</u></span>'
+ '<span class="pkm-tha-n">' +(tuy.gioiHan?tuy.gioiHan(maxMb||25)
:tw("store.pick.limit",{mb:(maxMb||25)}))+ '</span>'
+ '</label>'
+ '</div>'
+ '<div class="pkm-chan"><button class="mp-btn" data-act="close">'
+ tw("common.cancel")+ '</button></div>',true);

const tha=document.getElementById("pkTha");
const inp=document.getElementById("pkTepHop");
const chon=tuy.khiChon||((f)=> chonTep(el,f));
inp.onchange=()=>{if(inp.files&&inp.files[0])chon(inp.files[0]);};


["dragenter","dragover","drop"].forEach(ev=>
m.addEventListener(ev,e=> e.preventDefault()));
["dragenter","dragover"].forEach(ev=>
tha.addEventListener(ev,()=> tha.classList.add("dang-keo")));
["dragleave","drop"].forEach(ev=>
tha.addEventListener(ev,()=> tha.classList.remove("dang-keo")));
tha.addEventListener("drop",e=>{
const f=e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files[0];
if(f)chon(f);
});
}

async function chonTep(el,file){
const lai=()=> manHinhChon(el,_maxMb);

if(!/\.zip$/i.test(file.name||"")){
manHinhLoi(tw("store.from_zip"),tw("store.not_zip",{ten:(file.name||"?")}),"",lai);
return;
}
dangCho(tw("store.reading.title"),tw("store.reading.body"));
const fd=new FormData();
fd.append("file",file);
let d;
try{d=await(await fetch("/packs/inspect",{method:"POST",body:fd})).json();}
catch(e){d={ok:false,error:String(e)};}
if(!d||!d.ok){
manHinhLoi(tw("store.from_zip"),(d&&d.error)||tw("store.bad_zip"),d&&d.stage,lai);
return;
}
manHinhDongY(d,el,lai);
}







const MM_KEY={readonly:"cs.pl_mm_readonly",safe:"cs.pl_mm_safe",full:"cs.pl_mm_full"};
const PL_FILES_SHOWN=12;


function pluginZipView(d){
d=d||{};
const files=d.files||[];
const notes=["off"];
if(d.existing)notes.push("exists");
if(d.vault_shadow)notes.push("vault");
if(d.user_gate===false)notes.push("gate");
return{
tools:(d.tools||[]).map(x=>({name:String((x&&x.name)||""),
mm:MM_KEY[x&&x.min_mode]?x.min_mode:"readonly"})),
hooks:(d.hooks||[]).map(String),
files:files.slice(0,PL_FILES_SHOWN).map(f=> String(f.path||"")),
moreFiles:Math.max(0,(d.file_count||files.length)- PL_FILES_SHOWN),
needsReplace:!!d.existing,
zipAskedOn:!!d.enabled_in_zip,
notes:notes,
};
}


function caiPluginZip(o){
o=o||{};
const lai=()=> manHinhChon(null,o.maxMb||_maxMb,{
tieu:tw("plzip.pick_title"),phu:tw("plzip.pick_body"),
tinHtml:infoBody(esc(tw("plzip.pick_trust"))),
gioiHan:(mb)=> tw("plzip.pick_limit",{mb:mb}),
khiChon:(f)=> chonTepPlugin(f,o,lai),
});
lai();
}

async function chonTepPlugin(file,o,lai){
const tieu=tw("plzip.pick_title");
if(!/\.zip$/i.test(file.name||"")){
manHinhLoi(tieu,tw("store.not_zip",{ten:(file.name||"?")}),"",lai);
return;
}
dangCho(tieu,tw("plzip.reading"));
const fd=new FormData();
fd.append("file",file);
fd.append("brain",o.brain||"brain");
let d;
try{d=await(await fetch("/plugins/inspect",{method:"POST",body:fd})).json();}
catch(e){d={ok:false,error:String(e)};}
if(!d||!d.ok){
manHinhLoi(tieu,(d&&d.error)||tw("store.bad_zip"),d&&d.stage,lai);
return;
}
if(d.kind==="pack"){
manHinhDongY(d,document.createElement("div"),lai,{
sauKhiCai:(r)=>{if(typeof o.xong==="function")o.xong({kind:"pack",ok:!!(r&&r.ok),id:r&&r.id});},
});
return;
}
manHinhPlugin(d,o,lai);
}

function manHinhPlugin(d,o,lai){
const v=pluginZipView(d);
const oBang=(nhan,gt,phu,rong)=>
'<div class="pkm-o' +(rong?" rong":"")+ '"><div class="pkm-o-nhan">' + nhan + '</div>'
+ gt +(phu?'<div class="pkm-o-phu">' + phu + '</div>':"")+ '</div>';
const canh=(mau,icon,tieu,than)=> '<div class="pkm-canh ' + mau + '"><div class="pkm-canh-tieu">'
+ ic(icon)+ tieu + '</div><div>' + than + '</div></div>';
const bang=[
oBang(tw("store.inspect.file"),'<div class="pkm-o-gt">'
+ esc(d.filename||tw("store.inspect.file_fallback"))
+ ' <span class="nhe">· ' + co(d.size)+ '</span></div>'),
oBang(tw("store.inspect.sha"),
'<div class="pkm-o-ma">' + esc((d.sha256||"").slice(0,20))+ '…</div>',
tw("store.inspect.sha_note")),
oBang(tw("plzip.tools"),'<div class="pkm-o-gt">'
+(v.tools.length
?v.tools.map(x=> '<div><code>' + esc(x.name)+ '</code> <span class="pkm-nhe">· '
+ esc(tw("cs.pl_minmode",{muc:tw(MM_KEY[x.mm])}))+ '</span></div>').join("")
:esc(tw("plzip.no_tools")))
+ '</div>',v.tools.length?tw("plzip.tools_note"):"",true),
v.hooks.length?oBang(tw("plzip.hooks"),'<div class="pkm-o-gt">'
+ v.hooks.map(h=> '<code>' + esc(h)+ '</code>').join(", ")+ '</div>',"",true):"",
oBang(tw("plzip.files"),'<div class="pkm-o-gt">'
+ esc(tw("plzip.files_sum",{count:d.file_count||v.files.length,size:co(d.unpacked)||"0 B"}))
+ '</div>',v.files.map(f=> '<code>' + esc(f)+ '</code>').join(", ")
+(v.moreFiles?" " + esc(tw("plzip.files_more",{count:v.moreFiles})):""),true),
oBang(tw("plzip.target"),'<div class="pkm-o-ma">' + esc(d.target||"")+ '</div>',
tw("plzip.target_note"),true),
].filter(Boolean).join("");

const ghiChu=v.notes.map(k=>{
if(k==="off")return canh("tin","info",esc(tw("plzip.off_title")),
esc(tw("plzip.off_body"))+(v.zipAskedOn?" " + esc(tw("plzip.off_zip")):""));
if(k==="vault")return canh("vang","info",esc(tw("plzip.vault_title")),esc(tw("plzip.vault_body")));
if(k==="gate")return canh("vang","triangle-alert",esc(tw("plzip.gate_title")),
tw("plzip.gate_body",{bien:"<code>JAVIS_ENABLE_USER_PLUGINS=false</code>"}));
return "";
}).join("");



const thayHtml=v.needsReplace
?canh("vang","info",esc(tw("plzip.exists_title")),
esc(tw("plzip.exists_body",{ver:(d.existing&&d.existing.version)||"?"})))
+ '<button class="pkm-gat" id="pzThay" type="button" aria-pressed="false">'
+ '<span><span class="pkm-gat-t">' + esc(tw("plzip.replace"))+ '</span>'
+ '<span class="pkm-gat-s">' + esc(tw("plzip.replace_note"))+ '</span></span>'
+ '<span class="pkm-cong"><span></span></span></button>'
:"";

modal(
pkmDau({id:d.slug||"",name:d.name||d.slug||"",icon:"puzzle"},esc(d.name||d.slug)
+(d.version?'<span class="pkm-ver">v' + esc(d.version)+ '</span>':""),
'<code>' + esc(d.slug)+ '</code>'
+(d.author?' · ' + tw("store.inspect.author",{ten:esc(d.author)}):""))
+ '<div class="pkm-than">'
+(d.description?'<p class="pkm-mota">' + esc(d.description)+ '</p>':"")
+ thayHtml
+ '<div class="pkm-bang">' + bang + '</div>'

+ canh("do","triangle-alert",esc(tw("plzip.code_title")),esc(tw("plzip.code_body")))
+ ghiChu
+ '</div>'
+ '<div class="pkm-chan"><span class="mp-note" id="pzNote"></span>'
+ '<button class="mp-btn" id="pzKhac">' + tw("store.pick_other_file")+ '</button>'
+ '<button class="mp-btn primary" id="pzCai"' +(v.needsReplace?" disabled":"")+ '>'
+ esc(tw(v.needsReplace?"plzip.install_replace":"plzip.install"))+ '</button></div>',true);


const khac=document.getElementById("pzKhac");
if(khac){khac.focus();khac.onclick=lai;}
const nut=document.getElementById("pzCai");
const thay=document.getElementById("pzThay");
if(thay)thay.onclick=()=>{
const on=thay.getAttribute("aria-pressed")!=="true";
thay.setAttribute("aria-pressed",on?"true":"false");
nut.disabled=!on;
};
const note=document.getElementById("pzNote");
nut.onclick=async()=>{
const replace=!!(thay&&thay.getAttribute("aria-pressed")==="true");
if(v.needsReplace&&!replace)return;
nut.disabled=true;
note.textContent=tw("store.installing");
const r=await postJson("/plugins/install",{
staging_id:d.staging_id,consent_sha256:d.sha256,replace:replace,
brain:o.brain||"brain",
});
if(!r||!r.ok){
note.textContent=(r&&r.error)||tw("store.install_failed");
nut.disabled=false;
return;
}
dong();
if(typeof o.xong==="function")o.xong(Object.assign({kind:"plugin"},r));
};
}

async function hopGo(el,pid){
dangCho(tw("store.rm.title"),tw("store.rm.checking"));
let d;
try{
d=await(await fetch("/packs/uninstall-plan?id=" + encodeURIComponent(pid)+ brainQuery("&"))).json();
}catch(e){d={ok:false,error:String(e)};}
if(!d||!d.ok){
manHinhLoi(tw("store.rm.title"),(d&&d.error)||tw("store.rm.read_failed"),d&&d.stage);
return;
}
const kn=d.connections||[];
const xoa=(d.vault||{}).xoa||[];
const vaultBrain=String((d.vault||{}).brain_name||"");
const giu=(d.vault||{}).giu||[];
modal(pkmDau(d,tw("store.rm.heading",{ten:esc(nn(d.name,d.id))}),
'<code>' + esc(d.id)+ '</code>')
+ '<div class="pkm-than">'
+ '<div class="pkm-canh do"><div class="pkm-canh-tieu">' + ic("triangle-alert")
+ tw("store.rm.lose")+ '</div>'
+ '<ul class="pkm-mat">'
+ '<li>' + tw("store.rm.files")+ ' <span style="opacity:.65">(' + co(d.bytes)+ ')</span></li>'
+((d.connectors||[]).length
?'<li>' + tw("store.rm.services",{count:d.connectors.length})+ '</li>':"")


+(kn.length
?'<li><b>' + tw("store.rm.conns",{count:kn.length})+ '</b>: '
+ kn.map(x=> esc(x.label)).join(", ")
+ '<div class="pkm-o-phu">' + tw("store.rm.conns_note")+ '</div>'
+ '</li>':"")
+(xoa.length
?'<li>' +(vaultBrain?tw("store.rm.vault_in",{count:xoa.length,brain:esc(vaultBrain)})
:tw("store.rm.vault",{count:xoa.length}))
+ ' <span style="opacity:.65">('
+ xoa.map(x=> esc(x.slug)).join(", ")+ ')</span>'

+((d.vault||{}).other_brain
?'<div class="pkm-o-phu"><b>' + tw("store.rm.vault_other")+ '</b></div>':"")
+ '</li>':"")
+ '</ul></div>'

+(giu.length
?'<div class="pkm-canh tin"><div class="pkm-canh-tieu">' + ic("check")
+ tw("store.rm.kept")+ '</div><div>' + giu.map(x=> esc(x.slug)).join(", ")
+ '</div></div>':"")
+((d.plugin_data||[]).length
?'<button class="pkm-gat" id="pkData" type="button" aria-pressed="false">'
+ '<span><span class="pkm-gat-t">' + tw("store.rm.purge")+ '</span>'
+ '<span class="pkm-gat-s">' + tw("store.rm.purge_note")+ '</span></span>'
+ '<span class="pkm-cong"><span></span></span></button>':"")
+ '</div>'
+ '<div class="pkm-chan"><span class="mp-note" id="pkNote2"></span>'
+ '<button class="mp-btn" data-act="close">' + tw("common.cancel")+ '</button>'
+ '<button class="mp-btn danger" id="pkGoOk">' + tw("proj.remove_short")
+ '</button></div>',true);
const huy=document.querySelector("#packModal .pkm-chan .mp-btn");
if(huy)huy.focus();
const dl=document.getElementById("pkData");
if(dl)dl.onclick=()=> dl.setAttribute("aria-pressed",
dl.getAttribute("aria-pressed")==="true"?"false":"true");
const note=document.getElementById("pkNote2");
document.getElementById("pkGoOk").onclick=async()=>{
note.textContent=tw("store.rm.working");
const r=await postJson("/packs/uninstall",{
id:pid,purge_data:!!(dl&&dl.getAttribute("aria-pressed")==="true"),
});
if(!r||!r.ok){note.textContent=(r&&r.error)||tw("store.rm.failed");return;}
dong();
veLai(el);
};
}




async function render(el){
_veLuot=_veTrang;
_veTrang=null;
return veLai(el);
}

async function veLai(el){
el.innerHTML='<div class="pg-loading pg-page">' + esc(tw("sess.loading"))+ '</div>';
let d;
try{d=await(await fetch("/packs")).json();}
catch(e){
el.innerHTML='<div class="cview-placeholder">' + tw("cs.cn_load_err")+ '</div>';
return;
}
if(d&&d.error){
el.innerHTML='<div class="cview-placeholder">' + esc(d.error)+ '</div>';
return;
}





const loaiDau=_loaiCho;
const timDau=_timCho;
const veTrang=_veLuot;
_loaiCho="";
_timCho="";

el.innerHTML=


(veTrang
?'<button class="kho-quaylai" id="pkQuayLai">← '
+ tw("store.back_to",{trang:esc(veTrang.nhan)})+ '</button>'
:"")



+ '<div class="kho-khoi">'
+(d.disabled
?'<div class="conn-guide" style="border-left:3px solid var(--warn,#e0a33e);padding-left:10px;margin-bottom:12px">'
+ tw("store.disabled_env",{bien:'<code>JAVIS_DISABLE_PACKS</code>'})+ '</div>'
:"")
+ '<div id="pkKho"></div>'
+ '</div>';

_maxMb=d.max_mb||25;
_thuMuc=d.dir||"";
const nutVe=document.getElementById("pkQuayLai");
if(nutVe)nutVe.onclick=()=>{
const s=window.Alpine&&Alpine.store("nav");
if(s&&s.go)s.go(veTrang.id);
};
const hostKho=document.getElementById("pkKho");
if(hostKho)veKho(el,hostKho,false,loaiDau,timDau);
}








function moKho(loai,tuTrang,nhanTrang,tim){
_loaiCho=LOAI[loai]?loai:"";
_veTrang=tuTrang?{id:tuTrang,nhan:nhanTrang||tuTrang}:null;
_timCho=tim||"";
if(window.Alpine&&Alpine.store("nav"))Alpine.store("nav").go("packs");
}






window.JavisPacks={render:render,moKho:moKho,LOAI:LOAI,goApp:goApp,hoi:hoi,
coBanMoi:coBanMoi,nutThe:nutThe,theKho:theKho,
ghiConTro:ghiConTro,traConTro:traConTro,veKho:veKho,
caiGoiKho:caiGoiKho,caiPluginZip:caiPluginZip,
pluginZipView:pluginZipView};
})();
