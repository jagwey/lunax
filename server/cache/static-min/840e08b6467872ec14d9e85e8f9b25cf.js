




















(function(){
"use strict";

var DEFAULTS={
minDelay:800,
maxDelay:2200,
bargeMinTicks:5,
falseInterruptMs:2000,
waitTimeoutMs:90000,
slowMs:2500,
fillerMs:2500,
fillerToolMs:1200
};


var WAIT=[
"khoan","khoan da","khoan đã","đợi","đợi chút","đợi đã","đợi mình","đợi anh","đợi em",
"đợi tôi","đợi tí","đợi xíu","từ từ","chờ chút","chờ tí","chờ xíu","chờ mình","chờ anh",
"chờ em","để mình nghĩ","để anh nghĩ","để em nghĩ","để tôi nghĩ","chưa xong","chưa nói xong",
"wait","hold on","hang on","one sec","one second","give me a second","give me a sec",
"let me think","just a moment","just a sec","not yet"
];
var STOP=[
"thôi","dừng","dừng lại","im","im đi","đủ rồi","ngừng","thôi đủ rồi","thôi khỏi",
"dừng đi","stop","enough","never mind","nevermind","cancel","shut up","stop it"
];

var PARTICLES=["nhé","nha","nhá","đã","đi","chút","xíu","tí","nào","ạ","với","please",
"javis","ơi","nghen","nhen","hen","đây","cái"];
var LEAD=["javis ơi","ê javis","này javis","javis","ơi","ê","này","hey javis","hey","ok javis"];




var UNFINISHED=[
"và","nhưng","thì","là","với","rồi","để","mà","hoặc","hay","nếu","vì","còn","cho",
"của","về","như","khi","lúc","nên","bằng","từ","đến","tới","tại","bởi","trong",
"ngoài","trên","dưới","sau","trước","cùng","hãy","rằng","là","the","and","but",
"then","so","with","to","a","an","of","or","if","because","that","when","for",
"in","on","at","is","are","was","were","which","who","how","what","where",
"ừm","ờ","ơ","kiểu","cái","um","uh","hmm","like"
];



function vocabOf(phrases){
var set={};
for(var i=0;i < phrases.length;i++){
var toks=phrases[i].split(" ");
for(var k=0;k < toks.length;k++)set[toks[k]]=true;
}
for(var p=0;p < PARTICLES.length;p++)set[PARTICLES[p]]=true;
return set;
}
var WAIT_VOCAB=vocabOf(WAIT),STOP_VOCAB=vocabOf(STOP);

function loosePhrase(core,phrases,vocab){
if(!core)return false;
var toks=core.split(" ");
for(var i=0;i < toks.length;i++)if(!vocab[toks[i]])return false;
var padded=" " + core + " ";
for(var j=0;j < phrases.length;j++)if(padded.indexOf(" " + phrases[j]+ " ")>=0)return true;
return false;
}

function normalize(text){
var s=String(text==null?"":text).toLowerCase();

s=s.replace(/[.,!?;:"'()\[\]{}…\-]+/g," ");
return s.replace(/\s+/g," ").trim();
}

function stripLead(s){
for(var k=0;k < 3;k++){
var hit=false;
for(var i=0;i < LEAD.length;i++){
var l=LEAD[i];
if(s===l)return "";
if(s.indexOf(l + " ")===0){s=s.slice(l.length + 1);hit=true;break;}
}
if(!hit)break;
}
return s;
}

function stripParticles(s){
var toks=s.split(" ");
while(toks.length > 1&&PARTICLES.indexOf(toks[toks.length - 1])>=0)toks.pop();
return toks.join(" ");
}

function coreOf(text){
var s=stripLead(normalize(text));
return stripParticles(s);
}

function isWaitPhrase(text){
var c=coreOf(text);
return !!c&&(WAIT.indexOf(c)>=0||loosePhrase(c,WAIT,WAIT_VOCAB));
}

function isStopPhrase(text){
var c=coreOf(text);
return !!c&&(STOP.indexOf(c)>=0||loosePhrase(c,STOP,STOP_VOCAB));
}

function looksUnfinished(text){
var raw=String(text==null?"":text).trim();
if(!raw)return false;
if(/[,;:]$/.test(raw))return true;
var toks=normalize(raw).split(" ");
var last=toks[toks.length - 1];
return !!last&&UNFINISHED.indexOf(last)>=0;
}

function hasWord(text){
return /[\p{L}\p{N}]/u.test(String(text==null?"":text));
}


function VoiceTurn(opts){
this.opts={};
for(var k in DEFAULTS)this.opts[k]=DEFAULTS[k];
for(var k2 in(opts||{}))if(opts[k2]!=null)this.opts[k2]=opts[k2];
this.state="idle";
this.ws=true;
this.mic=false;
this.userSpeaking=false;
this.waiting=false;
this.processing=false;
this.speaking=false;
this.interrupted=false;
this.tool="";
this.error="";
this.background=0;
this.slow=false;
this.deferred=[];
this.interruptedAt="";
this.history=[];
this.turnAt=0;
this.spoke=false;
this.fillerDone=false;
}

VoiceTurn.prototype._recompute=function(){
var s;
if(!this.ws)s="reconnecting";
else if(this.error)s="error";
else if(this.interrupted)s="interrupted";
else if(this.userSpeaking)s="user_speaking";
else if(this.waiting)s="waiting_for_user";
else if(this.speaking)s="speaking";
else if(this.processing)s="processing";
else if(this.mic)s="listening";
else s="idle";
var prev=this.state;
this.state=s;
if(s !==prev)this.history.push(s);
var acts=[{type:"state",state:s,prev:prev,tool:this.tool}];
if(this.deferred.length&&this.canSpeakNow())acts.push({type:"flush_deferred",texts:this.takeDeferred()});
return acts;
};

VoiceTurn.prototype.canSpeakNow=function(){
return this.state==="idle"||this.state==="listening";
};

VoiceTurn.prototype.delayFor=function(text){


if(/^(javis|jarvis)( ơi)?$/.test(normalize(text)))return this.opts.maxDelay;
return looksUnfinished(text)?this.opts.maxDelay:this.opts.minDelay;
};

VoiceTurn.prototype.micOn=function(){
this.mic=true;this.error="";
return this._recompute();
};

VoiceTurn.prototype.micOff=function(){
this.mic=false;this.userSpeaking=false;this.waiting=false;this.interrupted=false;
return this._recompute();
};


VoiceTurn.prototype.interim=function(text){
if(this.interrupted)return this.bargeText(text);
if(!hasWord(text))return[];
this.userSpeaking=true;
this.waiting=false;
var acts=[{type:"arm_endpoint",ms:this.delayFor(text)}];
return acts.concat(this._recompute());
};


VoiceTurn.prototype.endpoint=function(text){
this.userSpeaking=false;
var t=String(text==null?"":text).trim();
var acts=[];
if(!hasWord(t))return this._recompute();
if(isWaitPhrase(t)){
this.waiting=true;
acts.push({type:"hold"});
if(this.speaking){this.speaking=false;acts.push({type:"stop_tts"});}
return acts.concat(this._recompute());
}
if(isStopPhrase(t)){


if(this.speaking){this.speaking=false;}
acts.push({type:"stop_tts"});
this.waiting=false;
return acts.concat(this._recompute());
}
this.waiting=false;
this.processing=true;
this.tool="";
acts.push({type:"commit",text:t,interruptedAt:this.interruptedAt});
this.interruptedAt="";
return acts.concat(this._recompute());
};

VoiceTurn.prototype.turnStart=function(now){
this.processing=true;this.tool="";
this.turnAt=now||Date.now();
this.spoke=false;this.fillerDone=false;
return this._recompute();
};

VoiceTurn.prototype.turnDone=function(){
this.processing=false;this.tool="";
this.turnAt=0;
return this._recompute();
};


VoiceTurn.prototype.noteSpoke=function(){this.spoke=true;};




VoiceTurn.prototype.fillerCheck=function(now){
if(!this.processing||this.spoke||this.fillerDone||!this.turnAt)return[];
var wait=this.tool?this.opts.fillerToolMs:this.opts.fillerMs;
if((now||Date.now())- this.turnAt < wait)return[];
this.fillerDone=true;
return[{type:"speak_filler"}];
};

VoiceTurn.prototype.toolCall=function(name){
this.processing=true;
this.tool=String(name||"");
return this._recompute();
};

VoiceTurn.prototype.ttsStart=function(){
this.speaking=true;this.interrupted=false;
return this._recompute();
};

VoiceTurn.prototype.ttsEnd=function(){
this.speaking=false;this.interrupted=false;
return this._recompute();
};


VoiceTurn.prototype.bargeStart=function(){
if(!this.speaking||this.interrupted)return[];
this.interrupted=true;
return[{type:"pause_tts"},{type:"listen"}].concat(this._recompute());
};


VoiceTurn.prototype.bargeText=function(text,spokenPrefix){
if(!this.interrupted)return[];
if(!hasWord(text))return[];
this.interrupted=false;
this.speaking=false;
this.userSpeaking=true;
if(spokenPrefix)this.interruptedAt=String(spokenPrefix);
return[{type:"stop_tts",interrupted:true},{type:"arm_endpoint",ms:this.delayFor(text)}]
.concat(this._recompute());
};





VoiceTurn.prototype.bargeConfirmed=function(spokenPrefix){
if(!this.speaking)return[];
this.interrupted=false;
this.speaking=false;
this.userSpeaking=true;
if(spokenPrefix)this.interruptedAt=String(spokenPrefix);




var acts=[{type:"stop_tts",interrupted:true}];
acts.push({type:"listen"});
return acts.concat(this._recompute());
};


VoiceTurn.prototype.bargeTimeout=function(){
if(!this.interrupted)return[];
this.interrupted=false;
return[{type:"resume_tts"},{type:"abort_listen"}].concat(this._recompute());
};

VoiceTurn.prototype.setInterruptedAt=function(text){this.interruptedAt=String(text||"");};

VoiceTurn.prototype.wsDown=function(){this.ws=false;return this._recompute();};
VoiceTurn.prototype.wsUp=function(){this.ws=true;return this._recompute();};

VoiceTurn.prototype.waitTimeout=function(){
if(!this.waiting)return[];
this.waiting=false;
return this._recompute();
};

VoiceTurn.prototype.errorMic=function(code){
this.error=String(code||"error");this.mic=false;this.userSpeaking=false;
return this._recompute();
};

VoiceTurn.prototype.clearError=function(){this.error="";return this._recompute();};

VoiceTurn.prototype.setBackground=function(n){
this.background=Math.max(0,parseInt(n,10)||0);
return this._recompute();
};

VoiceTurn.prototype.setSlow=function(v){
this.slow=!!v;
return this._recompute();
};


VoiceTurn.prototype.defer=function(text){
if(text)this.deferred.push(String(text));
};
VoiceTurn.prototype.takeDeferred=function(){
var d=this.deferred;this.deferred=[];return d;
};

var api={
VoiceTurn:VoiceTurn,DEFAULTS:DEFAULTS,
normalize:normalize,coreOf:coreOf,
isWaitPhrase:isWaitPhrase,isStopPhrase:isStopPhrase,looksUnfinished:looksUnfinished
};
if(typeof window !=="undefined")window.JavisVoiceTurn=api;
if(typeof module !=="undefined"&&module.exports)module.exports=api;
})();
