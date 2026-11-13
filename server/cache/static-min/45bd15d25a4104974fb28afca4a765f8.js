


























(function(){
"use strict";



var GOC="vi";
var DU_PHONG="en";
var KHOA_LUU="javis.ui_lang";
var _lang=DU_PHONG;
var _tu={};
var _en={};
var _goc={};
var _san_sang=false;
var _da_chon=false;
var _luot=0;
var _cache={};
var _batDau=Date.now();
var _hoiHen=0;
var KHOA_HOI_SUC="javis.i18n_reload_at";

function _doc_luu(){
try{return localStorage.getItem(KHOA_LUU)||"";}catch(e){return "";}
}
function _ghi_luu(ma){
try{localStorage.setItem(KHOA_LUU,ma);}catch(e){}
}






function t(key,bien){
var k=String(key||"");
var val=null;
if(bien&&typeof bien.count==="number"){
var hau=bien.count===1?".one":".other";
val=_tu[k + hau];
if(val==null)val=_en[k + hau];
if(val==null)val=_goc[k + hau];
if(val==null)val=_tu[k + ".other"];
if(val==null)val=_en[k + ".other"];
if(val==null)val=_goc[k + ".other"];
}
if(val==null)val=_tu[k];
if(val==null)val=_en[k];
if(val==null)val=_goc[k];
if(val==null)return k;
return String(val).replace(/\{(\w+)\}/g,function(m,ten){
return(bien&&bien[ten]!=null)?String(bien[ten]):m;
});
}








function applyDom(goc){
var root=goc||document;



var tra=function(el,attr){
var v=t(el.getAttribute(attr));
return v===el.getAttribute(attr)?null:v;
};
root.querySelectorAll("[data-i18n]").forEach(function(el){
var v=tra(el,"data-i18n");
if(v !==null)el.textContent=v;
});
root.querySelectorAll("[data-i18n-title]").forEach(function(el){
var v=tra(el,"data-i18n-title");
if(v !==null)el.setAttribute("title",v);
});
root.querySelectorAll("[data-i18n-aria]").forEach(function(el){
var v=tra(el,"data-i18n-aria");
if(v !==null)el.setAttribute("aria-label",v);
});
root.querySelectorAll("[data-i18n-ph]").forEach(function(el){
var v=tra(el,"data-i18n-ph");
if(v !==null)el.setAttribute("placeholder",v);
});

root.querySelectorAll("[data-i18n-empty]").forEach(function(el){
var v=tra(el,"data-i18n-empty");
if(v !==null)el.setAttribute("data-empty-hint",v);
});
}



function _thu(ma){
if(!/^[a-z]{2,3}$/.test(String(ma||"")))return Promise.resolve(null);
if(_cache[ma])return _cache[ma];




var p=fetch("/static/i18n/" + ma + ".json",{cache:"no-cache"})
.then(function(r){return r.ok?r.json():null;})
.catch(function(){return null;});

_cache[ma]=p.then(function(d){if(!d)delete _cache[ma];return d;});
return _cache[ma];
}
function _tai(ma){
return _thu(ma).then(function(d){return d||{};});
}


function _ngon_ngu_trinh_duyet(){
var ds=[];
try{
var nav=(typeof navigator !=="undefined")?navigator:null;
var goc=(nav&&(nav.languages&&nav.languages.length?nav.languages:[nav.language]))||[];
for(var i=0;i < goc.length;i++){
var ma=String(goc[i]||"").toLowerCase().split(/[-_]/)[0];
if(ma&&ds.indexOf(ma)< 0)ds.push(ma);
}
}catch(e){}
return ds;
}



function _doan_tu_trinh_duyet(){
var ds=_ngon_ngu_trinh_duyet();
function thu(i){
if(i >=ds.length)return Promise.resolve(DU_PHONG);
if(ds[i]===GOC||ds[i]===DU_PHONG)return Promise.resolve(ds[i]);
return _thu(ds[i]).then(function(d){return d?ds[i]:thu(i + 1);});
}
return thu(0);
}






function init(ma){
var luot=++_luot;
var luu=ma||_doc_luu();
_da_chon=!!luu;
var chon=luu?Promise.resolve(luu):_doan_tu_trinh_duyet();
return chon.then(function(lang){
var cho=[_tai(GOC),lang !==GOC?_tai(DU_PHONG):Promise.resolve({})];
if(lang !==GOC&&lang !==DU_PHONG)cho.push(_thu(lang));
return Promise.all(cho).then(function(kq){return[lang,kq];});
}).then(function(x){
if(luot !==_luot)return _lang;
var lang=x[0],kq=x[1];



if(lang !==GOC&&lang !==DU_PHONG&&!kq[2])lang=DU_PHONG;

if(!kq[0]||!Object.keys(kq[0]).length)_choMayChu(ma,0);
_lang=lang;
_goc=kq[0]||{};
_en=kq[1]||{};
_tu=(lang===GOC)?_goc:(lang===DU_PHONG?_en:(kq[2]||{}));
_san_sang=true;
try{document.documentElement.setAttribute("lang",_lang);}catch(e){}



try{
document.cookie="javis_lang=" + encodeURIComponent(_lang)+ "; path=/; max-age=31536000; SameSite=Lax";
}catch(e){}
applyDom();


try{
window.dispatchEvent(new CustomEvent("javis:i18n",{detail:{lang:_lang}}));
}catch(e){}
return _lang;
});
}









function _nenTaiLai(){
if(Date.now()- _batDau > 120000)return false;
try{
var o=document.getElementById("chatInput");
if(o&&o.value.trim())return false;
var luc=Number(sessionStorage.getItem(KHOA_HOI_SUC)||0);
if(Date.now()- luc < 30000)return false;
sessionStorage.setItem(KHOA_HOI_SUC,String(Date.now()));
}catch(e){return false;}
return true;
}
function _choMayChu(ma,lan){
if(_hoiHen)return;
_hoiHen=setTimeout(function(){
_hoiHen=0;
_thu(GOC).then(function(d){
if(!d){_choMayChu(ma,lan + 1);return;}
if(_nenTaiLai()){location.reload();return;}
init(ma);
});
},Math.min(1000*Math.pow(2,lan),8000));
}

function setLang(ma){
if(!ma)return Promise.resolve(_lang);
_ghi_luu(ma);


if(ma===_lang&&_san_sang){_da_chon=true;return Promise.resolve(_lang);}
return init(ma);
}






var NHOM_MA_MAY={"ban-hang":"cat.ban_hang"};
function catLabel(raw){
var goc=String(raw==null?"":raw).trim();
if(!goc)return "";
var khoa=NHOM_MA_MAY[goc]||"";
if(!khoa){
for(var k in _goc){
if(k.indexOf("cat.")===0&&_goc[k]===goc){khoa=k;break;}
}
}
if(!khoa)return goc;
var v=t(khoa);
return v===khoa?goc:v;
}

window.JavisI18n={
t:t,
catLabel:catLabel,
init:init,
setLang:setLang,
applyDom:applyDom,
lang:function(){return _lang;},
ready:function(){return _san_sang;},


daChon:function(){return _da_chon;},


locale:function(){return t("_meta.number_locale")||"vi-VN";},
};

window.t=t;




init();
})();
