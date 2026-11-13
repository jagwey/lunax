













(function(){
"use strict";

var GIOI={

juniper:"f",maple:"f",sol:"f",vale:"f",
arbor:"m",breeze:"m",cove:"m",ember:"m",spruce:"m",

aoede:"f",kore:"f",leda:"f",zephyr:"f",
puck:"m",charon:"m",fenrir:"m",orus:"m",

marin:"f",coral:"f",sage:"f",shimmer:"f",nova:"f",
cedar:"m",ash:"m",ballad:"m",echo:"m",verse:"m",fable:"m",onyx:"m",
alloy:"n",

"en-us-emmamultilingualneural":"f","vi-vn-hoaimyneural":"f","en-us-avamultilingualneural":"f",
"vi-vn-namminhneural":"m","en-us-andrewmultilingualneural":"m","en-us-brianmultilingualneural":"m",
"en-au-williammultilingualneural":"m",

auto:"f",
};


function khoa(giong){
var s=String(giong==null?"":giong).trim().toLowerCase();
var i=s.indexOf(":");
return i >=0?s.slice(i + 1):s;
}


function gioiCua(giong){return GIOI[khoa(giong)]||"n";}


function tenDep(giong){
var s=String(giong==null?"":giong);
return s?s.charAt(0).toUpperCase()+ s.slice(1):s;
}


function nhomTheoGioi(ds){
var out={f:[],m:[],n:[]};
(ds||[]).forEach(function(g){out[gioiCua(g)].push(g);});
return out;
}


function lechGioi(giongGoi,giongDoc){
var a=gioiCua(giongGoi),b=gioiCua(giongDoc);
if(a==="n"||b==="n"||a===b)return null;
return{goi:a,doc:b};
}


function giongCungGioi(ds,gioi){
var hit=(ds||[]).filter(function(g){return gioiCua(g)===gioi;})[0];
return hit||"";
}

var api={gioiCua:gioiCua,tenDep:tenDep,nhomTheoGioi:nhomTheoGioi,lechGioi:lechGioi,
giongCungGioi:giongCungGioi};
if(typeof window !=="undefined")window.JavisVoiceCatalog=api;
if(typeof module !=="undefined"&&module.exports)module.exports=api;
})();
