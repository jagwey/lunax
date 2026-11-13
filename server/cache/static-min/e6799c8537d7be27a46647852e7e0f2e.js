








(function(){
"use strict";
function $(id){return document.getElementById(id);}
function getVoice(){try{return(typeof voice !=="undefined")?voice:null;}catch(e){return null;}}
function tr(k){try{return window.t?window.t(k):k;}catch(e){return k;}}
function micDangBat(){try{return typeof handsFreeActive==="function"&&!!handsFreeActive();}catch(e){return false;}}

var enabled=false;
function isOff(){return !enabled;}






function reflect(on){
var qs=$("qsTts");if(!qs)return;
qs.checked=on;
var khoa=!on&&!micDangBat();
qs.disabled=khoa;
var hang=(qs.closest&&qs.closest(".qs-row"))||qs;
if(khoa)hang.title=tr("qs.tts_can_mic");
else if(hang.removeAttribute)hang.removeAttribute("title");
}
function applyState(on){
enabled=!!on;
var v=getVoice();
if(v){v.ttsEnabled=on;if(!on&&v.stopSpeaking){try{v.stopSpeaking();}catch(e){}}}
reflect(enabled);
}

function bind(){
var on=enabled;
reflect(on);
var v=getVoice();if(v)v.ttsEnabled=on;

var qs=$("qsTts");if(qs)qs.addEventListener("change",function(){applyState(qs.checked&&micDangBat());});

if(window.addEventListener)window.addEventListener("javis:i18n",function(){reflect(enabled);});
}



window.JavisTts={set:applyState,isOn:function(){return !isOff();}};

if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",bind);
else bind();
})();
