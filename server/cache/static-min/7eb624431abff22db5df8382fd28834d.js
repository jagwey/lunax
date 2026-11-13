
















(function(){
"use strict";

var NHOM=null;
var daNap={};
var dangNhom={};
var xongNhom={};

function bang(){
if(NHOM)return NHOM;
try{NHOM=JSON.parse(document.getElementById("javis-lazy").textContent||"{}");}catch(e){NHOM={};}
return NHOM;
}


function napFile(url){
if(daNap[url])return daNap[url];
daNap[url]=new Promise(function(xong){
var laCss= /\.css(\?|$)/.test(url);
var s=document.createElement(laCss?"link":"script");
if(laCss){s.rel="stylesheet";s.href=url;}else{s.src=url;s.async=false;}
s.onload=function(){xong(true);};
s.onerror=function(){delete daNap[url];xong(false);};
(laCss?document.head:document.body).appendChild(s);
});
return daNap[url];
}






function cho(ten){
if(Array.isArray(ten))return Promise.all(ten.map(cho));
var ds=bang()[ten];
if(!ds)return Promise.resolve(false);
if(dangNhom[ten])return dangNhom[ten];
var p=Promise.all(ds.map(napFile));
dangNhom[ten]=p.then(function(){xongNhom[ten]=true;return true;});
return dangNhom[ten];
}

function daXong(ten){
return Array.isArray(ten)?ten.every(daXong):!!xongNhom[ten]||!bang()[ten];
}



function goi(ten,fn){
if(daXong(ten)){try{return Promise.resolve(fn());}catch(e){return Promise.reject(e);}}
return cho(ten).then(function(){return fn();});
}


var UU_TIEN=["congviec","teams","nhiemvu","hoithoai"];
function napNen(){
var ten=Object.keys(bang()).sort(function(a,b){
var ia=UU_TIEN.indexOf(a),ib=UU_TIEN.indexOf(b);
return(ia < 0?99:ia)-(ib < 0?99:ib);
});
ten.reduce(function(truoc,t){return truoc.then(function(){return cho(t);});},Promise.resolve());
}
function henNen(){
var chay=function(){setTimeout(function(){(window.requestIdleCallback||setTimeout)(napNen,{timeout:4000});},600);};
if(document.readyState==="complete")chay();else window.addEventListener("load",chay);
}

window.JavisNapCham={cho:cho,goi:goi,daXong:daXong,nhom:function(){return bang();}};
henNen();
})();
