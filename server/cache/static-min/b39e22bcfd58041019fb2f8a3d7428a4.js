









(function(){
"use strict";



var VOICES={
vi:"vi-VN-HoaiMyNeural",
en:"en-US-EmmaMultilingualNeural",
ja:"ja-JP-NanamiNeural",
zh:"zh-CN-XiaoxiaoNeural",
ko:"ko-KR-SunHiNeural",
th:"th-TH-PremwadeeNeural",
ru:"ru-RU-SvetlanaNeural",
};
var MIN_WORDS=3,STRONG_WORDS=6;


var VI_ONLY= /[đĐưƯơƠăĂ]|[ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉĩịọỏốồổỗộớờởỡợụủũứừửữựỳỵỷỹ]/i;


var VI_SHARED= /[àáâãèéêìíòóôõùúý]/gi;
var NOT_VI= /[çœëïÿñßüöä¿¡]/i;

function count(re,text){var m=text.match(re);return m?m.length:0;}


function words(text){
text=String(text||"");
var dense=count(/[぀-ヿ㐀-鿿가-힯฀-๿]/g,text);
var latin=count(/[A-Za-zÀ-ɏḀ-ỿЀ-ӿ]+/g,text);
return latin + Math.ceil(dense / 2);
}

function detect(text){
text=String(text||"");
if(count(/[぀-ヿ]/g,text))return "ja";
if(count(/[가-힯]/g,text))return "ko";
if(count(/[฀-๿]/g,text))return "th";
if(count(/[㐀-鿿]/g,text))return "zh";
if(count(/[Ѐ-ӿ]/g,text)> count(/[A-Za-z]/g,text))return "ru";
if(VI_ONLY.test(text))return "vi";
var letters=count(/[A-Za-z\u00c0-\u024f\u1e00-\u1eff]/g,text);
if(letters&&!NOT_VI.test(text)&&count(VI_SHARED,text) / letters >=0.06)return "vi";
if(letters)return "en";
return "";
}





var ENGLISH_MARKERS={};
("the is are was were been will would can could should does did have has had not " +
"of for with from and but if than then that this these those there here " +
"you your yours we our they their them it's its i'm i've i'll don't doesn't can't " +
"what when where why how who which please just also very about into over")
.split(" ").forEach(function(w){ENGLISH_MARKERS[w]=1;});

function messageLang(text){
text=String(text||"");
var tokens=text.match(/[A-Za-z\u00c0-\u024f\u1e00-\u1eff]+(?:['\u2019][A-Za-z]+)*/g)||[];
var vietnamese=0,markers=0;
tokens.forEach(function(w){
if(/[^\x00-\x7f]/.test(w))vietnamese++;
if(ENGLISH_MARKERS[w.toLowerCase().replace("\u2019","'")])markers++;
});
if(markers >=2&&markers >=vietnamese)return "en";
if(vietnamese&&detect(text)==="vi")return "vi";
return "";
}


function englishFlag(text){
var l=messageLang(text);
return l==="en"?"1":l==="vi"?"0":"";
}

function voiceFor(lang,fallback){return VOICES[lang]||fallback||VOICES.en;}


function Tracker(start){
this.lang=VOICES[start]?start:"vi";
this.candidate="";

this._lastKey=null;
this._lastVoice="";
}

Tracker.prototype.reset=function(start){
this.lang=VOICES[start]?start:this.lang;
this.candidate="";
this._lastKey=null;
};

Tracker.prototype.pick=function(text){
var key=String(text||"");
if(key===this._lastKey)return this._lastVoice;
var lang=detect(key),n=words(key);
if(!lang||lang===this.lang||n < MIN_WORDS){
if(lang===this.lang)this.candidate="";
}else if(n >=STRONG_WORDS||this.candidate===lang){
this.lang=lang;
this.candidate="";
}else{
this.candidate=lang;
}
this._lastKey=key;
this._lastVoice=voiceFor(this.lang);
return this._lastVoice;
};

var api={VOICES:VOICES,detect:detect,messageLang:messageLang,englishFlag:englishFlag,words:words,voiceFor:voiceFor,Tracker:Tracker};
if(typeof window !=="undefined")window.JavisVoiceLang=api;
if(typeof module !=="undefined"&&module.exports)module.exports=api;
})();
