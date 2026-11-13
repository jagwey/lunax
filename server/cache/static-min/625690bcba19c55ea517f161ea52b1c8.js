




















(function(){
"use strict";

var DEFAULTS={
firstWords:6,
firstMaxWords:12,
maxChars:220,
staleMs:400,
minStaleWords:5
};



var SENT_END= /[.!?…]+["'”’)\]]*(?=\s|$)|[。！？]+["'”’」』）)\]]*/g;

var CONJ=["và","nhưng","rồi","nên","thì","mà","vì","còn","hoặc","hay","để","tuy",
"and","but","then","because","while","although"];


function countWords(s){
var m=String(s||"").trim().match(/\S+/g);
return m?m.length:0;
}

function hasWord(s){return /[\p{L}\p{N}]/u.test(String(s||""));}



function lastNiceCut(s,limit){
var seg=s.slice(0,limit);
var best=-1;
var m,re= /[,;:]\s/g;
while((m=re.exec(seg)))best=Math.max(best,m.index + 1);
var wre= /\s(\S+)/g;
while((m=wre.exec(seg))){
var w=m[1].toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
if(CONJ.indexOf(w)>=0&&m.index > 0)best=Math.max(best,m.index);
}
return best;
}



function takeWords(text,n){
text=String(text==null?"":text);
if(n <=0)return "";
var re= /\S+/g,m,count=0,end=0;
while((m=re.exec(text))){
count++;end=m.index + m[0].length;
if(count >=n)break;
}
return text.slice(0,end);
}

function lastSpace(s,limit){
return s.lastIndexOf(" ",Math.min(limit,s.length)- 1);
}

function Chunker(opts){
this.opts={};
for(var k in DEFAULTS)this.opts[k]=DEFAULTS[k];
for(var k2 in(opts||{}))if(opts[k2]!=null)this.opts[k2]=opts[k2];
this.reset();
}

Chunker.prototype.reset=function(){
this.buf="";
this.first=true;
this.lastAt=0;
this.dropRest=false;
};

Chunker.prototype.pending=function(){return this.buf;};
Chunker.prototype.hasPending=function(){return hasWord(this.buf);};


Chunker.prototype.push=function(delta,now){
if(this.dropRest)return[];
delta=String(delta==null?"":delta);
if(!delta)return[];
this.buf +=delta;
this.lastAt=now||Date.now();
var i=this.buf.indexOf("<!--");
if(i >=0){this.buf=this.buf.slice(0,i);this.dropRest=true;}
return this._drain(false);
};


Chunker.prototype.flush=function(){
var out=this._drain(true);
this.reset();
return out;
};


Chunker.prototype.tick=function(now,speakerIdle){
if(!speakerIdle||!hasWord(this.buf))return[];
if((now||Date.now())- this.lastAt < this.opts.staleMs)return[];
if(this._fenceOpen())return[];
if(countWords(this.buf)< this.opts.minStaleWords)return[];
var cut=lastNiceCut(this.buf,this.buf.length);
if(cut < 0)cut=lastSpace(this.buf,this.buf.length);
if(cut <=0)return[];
var chunk=this.buf.slice(0,cut);
this.buf=this.buf.slice(cut);
this.lastAt=now||Date.now();
if(!hasWord(chunk))return[];
this.first=false;
return[chunk];
};

Chunker.prototype._fenceOpen=function(){
var n=(this.buf.match(/```/g)||[]).length;
return n%2===1;
};

Chunker.prototype._emit=function(out,n){
var chunk=this.buf.slice(0,n);
this.buf=this.buf.slice(n);
if(hasWord(chunk)){out.push(chunk);this.first=false;}
};

Chunker.prototype._drain=function(final){
var out=[];
for(var guard=0;guard < 50;guard++){
if(!this.buf)break;


var f=this.buf.indexOf("```");
if(f >=0&&!this.buf.slice(0,f).trim()){
var close=this.buf.indexOf("```",f + 3);
if(close < 0){if(final)this.buf="";break;}
var end=close + 3;
if(this.buf[end]==="\n")end++;
this.buf=this.buf.slice(end);
continue;
}
var limit=f >=0?f:this.buf.length;

var nl=this.buf.indexOf("\n");
if(nl >=0&&nl < limit){this._emit(out,nl + 1);continue;}

var lastEnd=-1,m;
SENT_END.lastIndex=0;
while((m=SENT_END.exec(this.buf))&&m.index < limit)lastEnd=m.index + m[0].length;
if(lastEnd > 0){this._emit(out,lastEnd);continue;}
if(f >=0){this._emit(out,f);continue;}
if(final){this._emit(out,this.buf.length);break;}
var words=countWords(this.buf);

if(this.first){
if(words >=this.opts.firstWords){
var c=lastNiceCut(this.buf,this.buf.length);
if(c > 0&&countWords(this.buf.slice(0,c))>=2){this._emit(out,c);continue;}
}
if(words >=this.opts.firstMaxWords){
var sp=lastSpace(this.buf,this.buf.length);
if(sp > 0){this._emit(out,sp + 1);continue;}
}
break;
}

if(this.buf.length >=this.opts.maxChars){
var c2=lastNiceCut(this.buf,this.opts.maxChars);
if(c2 <=20)c2=lastSpace(this.buf,this.opts.maxChars)+ 1;
if(c2 > 20){this._emit(out,c2);continue;}
}
break;
}
return out;
};



function splitSentences(text){
text=String(text==null?"":text);
var out=[],start=0,m;
SENT_END.lastIndex=0;
while((m=SENT_END.exec(text))){
var end=m.index + m[0].length;
while(end < text.length&& /\s/.test(text[end]))end++;
out.push(text.slice(start,end));
start=end;
SENT_END.lastIndex=end;
}
if(start < text.length)out.push(text.slice(start));
return out.filter(function(x){return x.length > 0;});
}

var api={Chunker:Chunker,DEFAULTS:DEFAULTS,countWords:countWords,lastNiceCut:lastNiceCut,
takeWords:takeWords,splitSentences:splitSentences};
if(typeof window !=="undefined")window.JavisVoiceChunker=api;
if(typeof module !=="undefined"&&module.exports)module.exports=api;
})();
