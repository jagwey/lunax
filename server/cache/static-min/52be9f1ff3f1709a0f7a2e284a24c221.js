






(function(root){
"use strict";
const wake= /^(?:(?:hey|hi|hello|ê|này|alo|chào|merhaba|selam)\s+)?(?:javis|jarvis|rei|rey)(?=$|[\s,.!?:;])/iu;


const IDLE_MS=30000;
const WAKE_MIN_WORDS=2;
const nearWake= /^(?:(?:hey|hi|hello|ê|này|alo|chào|merhaba|selam)\s+)?(?:david|davis|javix|jarvix|đa\s*vít|gia\s*vít|ja\s*vít|ja\s*vịt|giá\s*vít|chavis|ray|rai)(?=$|[\s,.!?:;])/iu;
class Attention{
constructor({now=Date.now,idleMs=IDLE_MS,candidateMs=120000}={}){
this.now=now;this.idleMs=idleMs;this.candidateMs=candidateMs;
this.enabled=true;this.stop();
}
start(){this.running=true;this.until=this.now()+ this.idleMs;this.candidateUntil=0;}
stop(){this.running=false;this.until=0;this.candidateUntil=0;}
waiting(){return this.running&&this.enabled&&this.now()>=Math.max(this.until,this.candidateUntil);}
keepActive(){if(this.running&&!this.waiting())this.until=this.now()+ this.idleMs;}
preview(text){
if(!String(text||'').trim()){this.candidateUntil=0;return false;}
if(!this.running)return false;
if(!this.waiting()){

if(!this.candidateUntil)this.candidateUntil=this.now()+ this.candidateMs;
return true;
}

return wake.test(String(text).trim());
}
wakeCandidate(text){
return this.running&&nearWake.test(String(text||'').trim());
}

wakes(text){
const t=String(text||'').trim();
return wake.test(t)||(t.match(/\p{L}+/gu)||[]).length >=WAKE_MIN_WORDS;
}
accept(text){
const ok=this.running&&!!String(text||'').trim()&&
(!this.waiting()||wake.test(String(text).trim()));
this.candidateUntil=0;
if(ok)this.until=this.now()+ this.idleMs;
return ok;
}
}



class SpeechLevel{
constructor({now=Date.now,minRms=0.02,ratio=3,holdMs=350,floorCap=0.03}={}){
this.now=now;this.minRms=minRms;this.ratio=ratio;this.holdMs=holdMs;this.floorCap=floorCap;
this.floor=0.004;this.since=0;
}
feed(rms){
const t=this.now();
if(rms <=Math.max(this.minRms,this.floor*this.ratio)){
this.floor=Math.min(this.floorCap,this.floor*0.95 + rms*0.05);
this.since=0;
return false;
}
if(!this.since)this.since=t;
return t - this.since >=this.holdMs;
}
}
const api={Attention,SpeechLevel,IDLE_MS};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.JavisVoiceAttention=api;
})(typeof window !=='undefined'?window:globalThis);
