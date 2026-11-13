



class JavisVoice{





static LOI_CHET=["not-allowed","service-not-allowed","audio-capture"];




static TRAN_LUOT_MS=30000;





static KET_MS=5000;









static BARGE_SAN=0.045;
static NHA_GAIN=0.12;
static NHA_TICKS=4;
static NHA_MIN_HIT=2;
static NHA_TI_LE=0.45;
static NHA_SAN=0.02;


static TREO_CHUA_PHAT=12;
static TREO_DANG_PHAT=6;



static laNguoiThat(preLevel,samples){
const nguong=Math.max((preLevel||0)*JavisVoice.NHA_TI_LE,JavisVoice.NHA_SAN);
let hit=0;
for(let i=0;i <(samples||[]).length;i++)if(samples[i]> nguong)hit++;
return hit >=JavisVoice.NHA_MIN_HIT;
}

constructor(opts={}){
this.lang=opts.lang||"vi-VN";
this.inputOnly=!!opts.inputOnly;


this.langAuto=false;
this.onTranscript=opts.onTranscript||(()=>{});
this.onInterim=opts.onInterim||(()=>{});
this.onStart=opts.onStart||(()=>{});
this.onEnd=opts.onEnd||(()=>{});
this.onError=opts.onError||(()=>{});
this.onTranscribing=opts.onTranscribing||(()=>{});
this.preserveTranscript=!!opts.preserveTranscript;
this.onTranscriptSuggestion=opts.onTranscriptSuggestion||(()=>{});
this.onPlaybackError=opts.onPlaybackError||(()=>{});
this._sttEpoch=0;
this._sttPending=0;
this._earPending=0;
this._sttControllers=new Set();
this._sttDelivery=Promise.resolve();
this._micEpoch=0;
this._ttsEpoch=0;
this._endpointText="";
this._captureWaiters=new Set();

this.recognition=null;
this.synth=window.speechSynthesis;
this.isListening=false;



this.ttsEnabled=false;
this.vietnameseVoice=null;


this.ttsBackend=opts.ttsBackend||"/tts";
this.ttsVoice=opts.ttsVoice||"en-US-EmmaMultilingualNeural";
this.ttsRate=opts.ttsRate||"+5%";
this.currentAudio=null;
this.ttsQueue=[];
this.speechQueue=[];
this.isPlaying=false;
this._resumeAfterTTS=false;
this._resumeTimer=null;





this.endpointDelay=opts.endpointDelay||null;
this.managedEndpoint=false;
this.onBargeStart=opts.onBargeStart||null;
this.onBargeConfirm=opts.onBargeConfirm||null;
this.onSpeakStart=opts.onSpeakStart||null;
this.onSpeakEnd=opts.onSpeakEnd||null;
this.onSlow=opts.onSlow||null;
this.bargeEnabled=true;
this.handsFree=false;




this.bargeMinTicks=2;


this._echoFloor=Math.min(0.3,parseFloat(localStorage.getItem("javis.nenVong"))||0);
this._dangNha=false;
this._nhaTimer=null;
this._paused=false;
this._spokenChunks=[];




this._wordsDone=0;
this._countThis=true;
this._uncounted=[];





this.sttUpload=false;
this.sttUrl="/stt";
this.sttSession=null;
this._rec=null;
this._recChunks=[];
const _userTranscript=this.onTranscript;
this.onTranscript=(text)=>{

if(opts.acceptTranscript&&!opts.acceptTranscript(text)){



if(this.sttUpload&&opts.wakeCandidate&&opts.wakeCandidate(text)){
this._quaStt(text,(final)=>{if(opts.acceptTranscript(final))_userTranscript(final);});
return;
}
this._stopRecorder().catch(()=>{});
return;
}
this._quaStt(text,_userTranscript);
};


this.audioCtx=null;
this.outAnalyser=null;
this.inAnalyser=null;
this.micStream=null;
this._freqData=new Uint8Array(64);

this._initRecognition();
if(!opts.inputOnly)this._loadVoices();
}

_ensureCtx(){
if(!this.audioCtx){
const AC=window.AudioContext||window.webkitAudioContext;
this.audioCtx=new AC();
}
if(this.audioCtx.state==="suspended")this.audioCtx.resume();
return this.audioCtx;
}

async _startMicMeter(){
if(this.inputOnly)return;
const epoch=this._micEpoch;
try{
const ctx=this._ensureCtx();
if(!this.micStream){

const st=await navigator.mediaDevices.getUserMedia({
audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}
});




if(epoch !==this._micEpoch||(this._laDiDong()&&(this.isListening||this._starting))){
try{(st.getTracks?st.getTracks():[]).forEach((t)=>{try{t.stop();}catch(e){}});}catch(e){}
return;
}
this.micStream=st;
}
if(this.inAnalyser){this._startRecorder();return;}
const src=ctx.createMediaStreamSource(this.micStream);
const an=ctx.createAnalyser();
an.fftSize=128;
src.connect(an);
this._micSource=src;
this.inAnalyser=an;
}catch(e){}
this._startRecorder();
}


_startRecorder(){
if(!this.sttUpload||!this.micStream||!this.isListening&&!this._starting)return;
if(this._rec&&this._rec.state==="recording")return;
if(typeof MediaRecorder==="undefined")return;
try{
let opts={};
if(MediaRecorder.isTypeSupported&&MediaRecorder.isTypeSupported("audio/webm;codecs=opus"))opts={mimeType:"audio/webm;codecs=opus"};
const rec=new MediaRecorder(this.micStream,opts);
const chunks=[];
this._recChunks=chunks;

rec.ondataavailable=(e)=>{if(e.data&&e.data.size)chunks.push(e.data);};
this._recComplete=!this._recognitionStarted;
rec.start(250);
this._rec=rec;
}catch(e){this._rec=null;}
}


_stopRecorder(){
const rec=this._rec;
this._rec=null;
if(!rec||rec.state==="inactive")return Promise.resolve(null);
return new Promise((resolve)=>{
const chunks=this._recChunks;this._recChunks=[];
rec.onstop=()=> resolve(chunks.length?new Blob(chunks,{type:rec.mimeType||"audio/webm"}):null);
try{rec.stop();}catch(e){resolve(null);}
});
}

_quaStt(text,cb){

const epoch=this._sttEpoch,upload=this.sttUpload,complete=this._recComplete;
const lang=this.langAuto?"auto":this.lang,url=this.sttUrl;
this._sttPending++;
this.onTranscribing(true);
const result=(async()=>{
const blob=await this._stopRecorder();

if(epoch !==this._sttEpoch||!upload||!complete)return text;
return this._taiNghe(blob,text,lang,url);
})();
const delivery=this._sttDelivery.catch(()=>{}).then(async()=>{
const finalText=await result;
if(epoch===this._sttEpoch){


if(this.preserveTranscript&&finalText !==text)this.onTranscriptSuggestion(finalText);
cb(this.preserveTranscript?text:finalText);
}
}).finally(()=>{
if(epoch===this._sttEpoch){
this._sttPending--;
this.onTranscribing(this.isTranscribing);
}
});
this._sttDelivery=delivery;
return delivery;
}



async _taiNghe(blob,text,lang,url){
if(!blob||blob.size < 2000)return text;
const ctl=new AbortController();
this._sttControllers.add(ctl);
const timer=setTimeout(()=> ctl.abort(),8000);
try{
const fd=new FormData();
const ext=blob.type.includes("mp4")?"m4a":blob.type.includes("ogg")?"ogg":"webm";
fd.append("file",blob,"voice." + ext);
fd.append("lang",lang);


fd.append("draft",text);
let sid="";
try{sid=typeof this.sttSession==="function"?String(this.sttSession()||""):"";}catch(e){sid="";}
if(sid)fd.append("session",sid);
const r=await fetch(url||this.sttUrl,{method:"POST",body:fd,signal:ctl.signal});
const d=await r.json();
return r.ok&&d&&d.ok&&String(d.text||"").trim()?String(d.text).trim():text;
}catch(e){return text;}
finally{clearTimeout(timer);this._sttControllers.delete(ctl);}
}




commitWithEar(text){
const upload=this.sttUpload,complete=this._recComplete;
const lang=this.langAuto?"auto":this.lang,url=this.sttUrl;
const blobP=this._stopRecorder();
this.cancelListening();
if(!upload||!complete)return blobP.then(()=> text,()=> text);
this._earPending++;
this.onTranscribing(true);
return blobP.then((blob)=> this._taiNghe(blob,text,lang,url),()=> text)
.finally(()=>{this._earPending--;this.onTranscribing(this.isTranscribing);});
}

get isTranscribing(){return this._sttPending > 0||this._earPending > 0;}

getInputLevel(){
if(!this.inAnalyser||!this.isListening)return 0;
this.inAnalyser.getByteFrequencyData(this._freqData);
let s=0;
for(let i=0;i < this._freqData.length;i++)s +=this._freqData[i];
return Math.min(1,(s / this._freqData.length) / 200);
}

getOutputLevel(){
if(!this.outAnalyser)return 0;
this.outAnalyser.getByteFrequencyData(this._freqData);
let s=0;
for(let i=0;i < this._freqData.length;i++)s +=this._freqData[i];
return Math.min(1,(s / this._freqData.length) / 180);
}

getLevel(){
return Math.max(this.getInputLevel(),this.getOutputLevel());
}

_initRecognition(){
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
if(!SR){
console.warn("This browser does not support SpeechRecognition. Use Chrome or Edge.");
return;
}

this.recognition=new SR();


this.recognition.lang=this.lang;
this.recognition.continuous=true;




if(this._laIOS())this.recognition.continuous=false;
this.recognition.interimResults=true;
this.recognition.maxAlternatives=1;

this.accumulatedTranscript="";
this._committed="";
this._duoiTam="";
this._batDauLuot=0;
this.userStopped=false;
this.silenceMs=1500;
this._silenceTimer=null;
this._starting=false;
this._stopPending=false;
this._micHong="";

this.recognition.onstart=()=>{
this._starting=false;
this.isListening=true;
this.userStopped=false;
this.accumulatedTranscript="";
this._duoiTam="";





if(this._stopPending){
this._stopPending=false;
this.userStopped=true;
try{this.recognition.abort();}catch(e){}
return;
}
this.onStart();
};

this.recognition.onresult=(event)=>{



if((this.isSpeaking()&&!this._awaitingFirstAudio)||this._discardRecognition||(this._stopping&&this._endpointText))return;













let interim="",final="";
for(let i=0;i < event.results.length;i++){
const transcript=(event.results[i][0]||{}).transcript||"";
if(event.results[i].isFinal)final=JavisVoice.ghepManh(final,transcript);
else interim=JavisVoice.ghepManh(interim,transcript);
}
this.accumulatedTranscript=this._ghepChuyenBien(final.trim());





this._duoiTam=interim.trim();

const display=JavisVoice.ghepDuoiTam(this.accumulatedTranscript,interim);
if(display){
this.onInterim(display);
if(this.managedEndpoint){
clearTimeout(this._silenceTimer);
if(!this._batDauLuot)this._batDauLuot=Date.now();
if(Date.now()- this._batDauLuot >=JavisVoice.TRAN_LUOT_MS&&!this.userStopped){
this._batDauLuot=Date.now();
try{this.recognition.stop();}catch(e){this.onError('rollover-failed');}
}
return;
}
if(!this._batDauLuot)this._batDauLuot=Date.now();


clearTimeout(this._silenceTimer);






if(Date.now()- this._batDauLuot >=JavisVoice.TRAN_LUOT_MS){this.stopListening();return;}
let ms=this.silenceMs;
try{if(this.endpointDelay)ms=this.endpointDelay(display)||ms;}catch(e){}
this._silenceTimer=setTimeout(()=> this.stopListening(),ms);
}
};

this.recognition.onerror=(event)=>{
this._starting=false;

if(event.error==="no-speech"||event.error==="aborted"){
return;
}
this.isListening=false;








if(JavisVoice.LOI_CHET.includes(event.error)){
this._micHong=event.error;
this.userStopped=true;
}
this.onError(event.error);
};

this.recognition.onend=()=>{
this._starting=false;
this._stopping=false;


if(!this.userStopped&&!this._micHong&&(!this._laIOS()||this.managedEndpoint)){
try{



this._committed=JavisVoice.ghepDuoiTam(this.accumulatedTranscript||this._committed,this._duoiTam);
this._duoiTam="";
this._chuyenLuc=Date.now();
this._starting=true;
try{if(window.ReiStt&&window.ReiStt.nextLang)window.ReiStt.nextLang(this);}catch(e){}
this.recognition.start();
return;
}catch(e){
this._starting=false;
if(this.managedEndpoint){
this.isListening=false;
this.onError('restart-failed');
this.onEnd();
return;
}
}
}
this.isListening=false;
this._recognitionStarted=false;
for(const done of this._captureWaiters)done(true);
clearTimeout(this._silenceTimer);



const finalText=JavisVoice.ghepDuoiTam(
this.accumulatedTranscript||this._committed,this._duoiTam);
this._endpointText="";
this._committed="";
this._duoiTam="";
this._batDauLuot=0;
if(finalText)this.onTranscript(finalText);
else this._stopRecorder().catch(()=>{});
this.onEnd();
};
}




_ghepChuyenBien(finalNay){
const cu=(this._committed||"").trim();
const moi=(finalNay||"").trim();
if(!moi)return cu;
if(!cu)return moi;
if(moi.startsWith(cu))return moi;
if(cu.endsWith(moi))return cu;
const sua=JavisVoice.ghepSua(cu,moi);
if(sua !==null)return sua;
return(cu + " " + moi).trim();
}







static ghepManh(daCo,manh){
const cu=String(daCo||"").trim();
const moi=String(manh||"").trim();
if(!moi)return cu;
if(!cu)return moi;
const chuan=(s)=> s.toLowerCase().replace(/[.,!?;:…]+$/,"").trim();
const a=chuan(cu),b=chuan(moi);
if(b.startsWith(a))return moi;
if(a.endsWith(b)&& /\s/.test(b))return cu;
const sua=JavisVoice.ghepSua(cu,moi);
if(sua !==null)return sua;
return cu + " " + moi;
}










static ghepSua(daCo,manh){
const cu=String(daCo||"").trim();
const moi=String(manh||"").trim();
const tokA=cu.match(/\S+/g)||[];
const tokB=moi.match(/\S+/g)||[];
if(tokB.length < 3||!tokA.length)return null;
const chuan=(w)=> w.toLowerCase().replace(/^[("'“‘]+|[.,!?;:…)"'”’]+$/g,"");
const na=tokA.map(chuan),nb=tokB.map(chuan);
const giong=(x,y)=>{
const d=Array.from({length:x.length + 1},()=> new Array(y.length + 1).fill(0));
for(let i=1;i <=x.length;i++)
for(let j=1;j <=y.length;j++)
d[i][j]=x[i - 1]===y[j - 1]?d[i - 1][j - 1]+ 1:Math.max(d[i - 1][j],d[i][j - 1]);
return(2*d[x.length][y.length]) / (x.length + y.length);
};
for(let p=Math.max(0,na.length - nb.length - 3);p < na.length;p++){
if(na[p]!==nb[0])continue;
const duoi=na.slice(p);
let chung=0;
while(chung < duoi.length&&chung < nb.length&&duoi[chung]===nb[chung])chung++;
if((chung >=3&&chung >=duoi.length - 1)||giong(duoi,nb)>=0.8){
let vt=0;
const re= /\S+/g;
for(let k=0;k <=p;k++){const m=re.exec(cu);vt=m.index;}
const truoc=cu.slice(0,vt).trim();
return truoc?truoc + " " + moi:moi;
}
}
return null;
}




static ghepDuoiTam(daChot,duoi){
const cu=String(daChot||"").trim();
const moi=String(duoi||"").trim();
if(!moi)return cu;
if(!cu)return moi;
const chuan=(s)=> s.toLowerCase().replace(/[.,!?;:…]+$/,"").trim();
const a=chuan(cu),b=chuan(moi);
if(a===b||a.endsWith(b)||b.startsWith(a))return b.startsWith(a)&&b.length > a.length?moi:cu;
const sua=JavisVoice.ghepSua(cu,moi);
if(sua !==null)return sua;
return(cu + " " + moi).trim();
}


micHong(){return this._micHong;}

_laIOS(){
if(this._iosCache===undefined){
const ua=navigator.userAgent||"";
this._iosCache= /iP(hone|ad|od)/.test(ua)
||(navigator.platform==="MacIntel"&&(navigator.maxTouchPoints||0)> 1);
}
return this._iosCache;
}



_laDiDong(){
if(this._diDongCache===undefined){
const ua=navigator.userAgent||"";
this._diDongCache=this._laIOS()|| /Android/i.test(ua);
}
return this._diDongCache;
}
























_nhaMicStream(){
this._micEpoch++;
this._stopRecorder().catch(()=>{});
try{if(this._micSource)this._micSource.disconnect();}catch(e){}
this._micSource=null;
const st=this.micStream;
this.micStream=null;
this.inAnalyser=null;
if(!st)return;
try{
(st.getTracks?st.getTracks():[]).forEach((t)=>{try{t.stop();}catch(e){}});
}catch(e){}
}






_moKhoaAudioIOS(){
if(!this._laIOS()||this._iosUnlocked||this._iosUnlocking)return;
const a=this._iosAudio||new Audio();
a.setAttribute("playsinline","");

a.src="data:audio/wav;base64,UklGRsQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0Ya" + "A".repeat(218);
this._iosAudio=a;
this._iosUnlocking=true;
a.play().then(()=>{this._iosUnlocked=true;},()=>{
this._iosUnlocked=false;
}).finally(()=>{this._iosUnlocking=false;});
}

_loadVoices(){
const load=()=>{
const voices=this.synth.getVoices();

this.vietnameseVoice=
voices.find(v=> v.lang==="vi-VN"&&v.name.includes("Google"))||
voices.find(v=> v.lang==="vi-VN")||
voices.find(v=> v.lang.startsWith("vi"))||
null;
};
load();
if(this.synth.onvoiceschanged !==undefined){
this.synth.onvoiceschanged=load;
}
}







startListening(tuDong,giuTieng){

if(this.muted)return;
if(!this.recognition){
this.onError("not-supported");
return;
}
if(this._dangKet())this._goKet();
if(this.isListening||this._starting||this._stopping||(tuDong&&this.isTranscribing))return;
if(this._micHong){
if(tuDong)return;
this._micHong="";
}

if(!giuTieng)this._resumeAfterTTS=false;
clearTimeout(this._resumeTimer);
this._endpointText="";
this._committed="";
this._batDauLuot=0;

if(!giuTieng){this.synth.cancel();this.stopSpeaking();}
if(!tuDong)this._moKhoaAudioIOS();
this._starting=true;
this._recognitionStarted=false;
this._discardRecognition=false;


this._stopPending=false;



if(this._laDiDong())this._nhaMicStream();
else if(this.sttUpload&&!this.micStream&&!this.inputOnly){




this._startMicMeter().then(()=> this._moNhanDang());
return;
}
else this._startMicMeter();
this._moNhanDang();
}

_moNhanDang(){
try{
this._startRecorder();
this._recognitionStarted=true;
this._chuyenLuc=Date.now();
this.recognition.start();
}catch(e){



if(!e||e.name !=="InvalidStateError")this._starting=false;
this.onError("start-failed: " + e.message);
}
}

stopListening(){
clearTimeout(this._silenceTimer);

this._resumeAfterTTS=false;
clearTimeout(this._resumeTimer);
if(this._stopping)return;


this._endpointText=JavisVoice.ghepDuoiTam(this.accumulatedTranscript||this._committed,this._duoiTam);
if(this.recognition&&this.isListening){
this.userStopped=true;
this._stopping=true;
this._chuyenLuc=Date.now();
try{this.recognition.stop();}catch(e){this._stopping=false;}
}else if(this._starting){


this._stopPending=true;
}
}


waitForCaptureEnd(){
if(!this.isListening&&!this._starting&&!this._stopping)return Promise.resolve(true);
return new Promise(resolve=>{
const done=ok=>{clearTimeout(timer);this._captureWaiters.delete(done);resolve(ok);};


const timer=setTimeout(()=> this._goKet(),2000);
this._captureWaiters.add(done);
});
}


cancelListening(){
this._sttEpoch++;
for(const ctl of this._sttControllers)ctl.abort();
this._sttControllers.clear();
this._sttDelivery=Promise.resolve();
this._sttPending=0;
this._muteRecognition();
this.userStopped=true;
this._discardRecognition=true;
this._endpointText="";
this.accumulatedTranscript=this._committed=this._duoiTam="";
this._resumeAfterTTS=false;
clearTimeout(this._resumeTimer);
clearTimeout(this._silenceTimer);
this._nhaMicStream();
this.onInterim("");
this.onTranscribing(false);
}

toggleListening(){
if(this.isListening)this.stopListening();
else this.startListening();
}



speak(text,opts={}){
this.stopSpeaking();
this.enqueueSpeak(text,opts);
}



enqueueSpeak(text,opts={}){
if(!this.ttsEnabled&&!opts.force)return;
const clean=this._cleanForTTS(text);
if(!clean)return;


if(clean===this._lastQueued&&!opts.force)return;
this._lastQueued=clean;
this.speechQueue.push(clean);
if(opts.uncounted)this._uncounted.push(clean);
if(!this.isPlaying)this._pumpQueue();
else this._preloadNextQueued();
}




_preloadNextQueued(){
if(this._laIOS()||this._preloaded||!this.ttsBackend)return;
if(!this.ttsChunks||this._chunkIndex !==this.ttsChunks.length - 1)return;
const next=this.speechQueue&&this.speechQueue[0];
if(!next)return;
const first=this._splitForLatency(next)[0];
if(first)this._preloadUrl(this._chunkUrl(first,this._englishFlag(next)));
}

_preloadUrl(url){
const na=new Audio(url);
na.preload="auto";
try{na.load();}catch(e){}
this._preloaded={url:url,audio:na};
}


_pumpQueue(){
if(!this.speechQueue||this.speechQueue.length===0){
const dangDoc=this.isPlaying;
this.isPlaying=false;
this._awaitingFirstAudio=false;
this._paused=false;
this._stopBargeMonitor();
this._resumeRecognitionIfNeeded();
if(dangDoc&&this.onSpeakEnd){try{this.onSpeakEnd();}catch(e){}}
return;
}
if(!this.isPlaying){
this._spokenChunks=[];



this._echoFloor=this._echoFloor*0.7;
this._awaitingFirstAudio=!!(this.managedEndpoint&&this.handsFree);
if(!this._awaitingFirstAudio&&this.onSpeakStart){try{this.onSpeakStart();}catch(e){}}
}
this.isPlaying=true;
if(!this._awaitingFirstAudio){
this._muteRecognition();
this._giuTaiKhiDoc();
this._startBargeMonitor();
}
const text=this.speechQueue.shift();
const ui=this._uncounted.indexOf(text);
this._countThis=ui < 0;
if(ui >=0)this._uncounted.splice(ui,1);
if(this.ttsBackend)this._speakBackend(text);
else this._speakBrowser(text);
}




_muteRecognition(){
if(!this.recognition||(!this.isListening&&!this._starting))return;
this._resumeAfterTTS=true;
this._discardRecognition=true;
this._stopPending=this._starting;
this.userStopped=true;
clearTimeout(this._silenceTimer);
this.accumulatedTranscript="";
this._committed="";
this._batDauLuot=0;
this._duoiTam="";
this.onInterim("");
this._stopRecorder().catch(()=>{});
this._chuyenLuc=Date.now();
try{this.recognition.abort();}catch(e){}
}


_dangKet(){
return !!(this._starting||this._stopping)&&!!this._chuyenLuc
&&Date.now()- this._chuyenLuc > JavisVoice.KET_MS;
}



_goKet(){
const cu=this.recognition;
if(cu){
try{cu.onstart=cu.onresult=cu.onerror=cu.onend=null;}catch(e){}
try{cu.abort();}catch(e){}
}
const silenceMs=this.silenceMs;
this.isListening=false;
this._stopping=false;
this._recognitionStarted=false;
this._chuyenLuc=0;
this._initRecognition();
this.silenceMs=silenceMs;
try{console.warn("[voice] the browser recognizer stopped answering; rebuilt it");}catch(e){}
for(const done of this._captureWaiters)done(true);
}

_audioActuallyStarted(epoch){
if(epoch !==this._ttsEpoch)return false;
if(this._awaitingFirstAudio){
this._awaitingFirstAudio=false;
this._muteRecognition();
this._giuTaiKhiDoc();
this._startBargeMonitor();
if(this.onSpeakStart)this.onSpeakStart();
}
return true;
}



_resumeRecognitionIfNeeded(){
if(!this._resumeAfterTTS)return;
this._resumeAfterTTS=false;
clearTimeout(this._resumeTimer);
this._resumeTimer=setTimeout(()=>{
if(!this.isPlaying&&!this.isListening)this.startListening(true);
},400);
}





_giuTaiKhiDoc(){
if(!this.handsFree||!this.bargeEnabled)return;


try{this._ensureCtx();}catch(e){}
if(this.micStream&&this.inAnalyser)return;


try{this._startMicMeter().then(()=> this._startBargeMonitor()).catch(()=>{});}catch(e){}
}


_startBargeMonitor(){



















if(!this._resumeAfterTTS&&!this.handsFree)return;
if(!this.bargeEnabled)return;
if(this._dangNha)return;
if(this._bargeTimer||!this.micStream||!this.inAnalyser)return;
let hits=0,gan=[];







this._bargeTimer=setInterval(()=>{
if(!this.isPlaying||this._paused){this._stopBargeMonitor();return;}
const rms=this._micRms();
if(rms==null)return;




const thresh=Math.max(JavisVoice.BARGE_SAN,this._echoFloor*1.8 + 0.01);
if(rms > thresh){
gan.push(rms);
if(gan.length > 3)gan.shift();
if(++hits >=this.bargeMinTicks){
this._stopBargeMonitor();
const pre=gan.reduce((a,b)=> a + b,0) / gan.length;
this._nhaTiengThuXem(pre);
}
}else{
hits=0;gan=[];
this._echoFloor=this._echoFloor*0.9 + rms*0.1;
}
},100);
}




_micRms(){
if(!this.inAnalyser)return null;
const N=this.inAnalyser.fftSize||128;
if(!this._timeData||this._timeData.length !==N)this._timeData=new Uint8Array(N);
this.inAnalyser.getByteTimeDomainData(this._timeData);
let s=0;
for(let k=0;k < N;k++){const dv=this._timeData[k]- 128;s +=dv*dv;}
return Math.sqrt(s / N) / 128;
}




_apAmLuong(audio){
try{if(audio)audio.volume=this._dangNha?JavisVoice.NHA_GAIN:1;}catch(e){}
}




_nhaTiengThuXem(preLevel){
if(this._dangNha)return;
this._dangNha=true;
this._apAmLuong(this.currentAudio);


const dungSynth=!this.currentAudio&&this.synth&&this.synth.speaking;
if(dungSynth){try{this.synth.pause();}catch(e){}}
const mau=[];
this._nhaTimer=setInterval(()=>{
if(!this.isPlaying){this._ketThucNha(false,preLevel,dungSynth);return;}
const rms=this._micRms();
if(rms !=null)mau.push(rms);
if(mau.length >=JavisVoice.NHA_TICKS){
this._ketThucNha(JavisVoice.laNguoiThat(preLevel,mau),preLevel,dungSynth);
}
},100);
}

_ketThucNha(laNguoi,preLevel,dungSynth){
if(this._nhaTimer){clearInterval(this._nhaTimer);this._nhaTimer=null;}
if(!this._dangNha)return;
this._dangNha=false;
this._apAmLuong(this.currentAudio);
if(dungSynth){try{this.synth.resume();}catch(e){}}
if(laNguoi){
this._bargeIn();



setTimeout(()=>{if(this.isPlaying&&!this._paused)this._startBargeMonitor();},300);
return;
}







const tran=(preLevel||0)*1.05;
this._echoFloor=Math.max(this._echoFloor,Math.min(tran,this._echoFloor*1.6 + 0.02));
this._nhoNenVong();
this._startBargeMonitor();
}

_stopBargeMonitor(){
if(this._bargeTimer){clearInterval(this._bargeTimer);this._bargeTimer=null;}
}




_nhoNenVong(){
try{localStorage.setItem("javis.nenVong",String(this._echoFloor.toFixed(4)));}catch(e){}
}



_huyNha(){
if(this._nhaTimer){clearInterval(this._nhaTimer);this._nhaTimer=null;}
if(!this._dangNha)return;
this._dangNha=false;
this._apAmLuong(this.currentAudio);
try{if(this.synth&&this.synth.paused)this.synth.resume();}catch(e){}
}








_bargeIn(){
if(this.onBargeConfirm){
try{this.onBargeConfirm();return;}catch(e){}
}
if(this.onBargeStart){try{this.onBargeStart();return;}catch(e){}}
this.stopSpeaking();
this.startListening(true);
}




pauseSpeaking(){
if(!this.isPlaying||this._paused)return false;
this._paused=true;
this._stopBargeMonitor();
this._huyNha();
try{if(this.currentAudio)this.currentAudio.pause();}catch(e){}
try{if(this.synth&&this.synth.speaking)this.synth.pause();}catch(e){}
return true;
}


resumeSpeaking(){
if(!this._paused)return false;
this._paused=false;
try{if(this.currentAudio)this.currentAudio.play().catch(()=>{});}catch(e){}
try{if(this.synth&&this.synth.paused)this.synth.resume();}catch(e){}
this._startBargeMonitor();
return true;
}




static demTu(s){const m=String(s||"").trim().match(/\S+/g);return m?m.length:0;}



resetSpokenWords(){this._wordsDone=0;}
spokenWords(){
let n=this._wordsDone;
try{
const a=this.currentAudio,i=this._chunkIndex;
if(this._countThis&&this.isPlaying&&a&&this.ttsChunks&&i !=null&&i < this.ttsChunks.length&&a.duration > 0){
const ratio=Math.max(0,Math.min(1,a.currentTime / a.duration));
n +=Math.floor(JavisVoice.demTu(this.ttsChunks[i])*ratio);
}
}catch(e){}
return n;
}



visibleWords(){
const a=this.currentAudio,i=this._chunkIndex;
if(this._countThis&&this.isPlaying&&a&&a.currentTime > 0&&
this.ttsChunks&&i !=null&&i < this.ttsChunks.length){
return this._wordsDone + JavisVoice.demTu(this.ttsChunks[i]);
}
return this.spokenWords();
}

lastSpokenPrefix(){
const parts=(this._spokenChunks||[]).slice();
try{
const a=this.currentAudio;
const i=this._chunkIndex;
if(a&&this.ttsChunks&&i !=null&&i < this.ttsChunks.length&&a.duration > 0){
const text=this.ttsChunks[i];
const ratio=Math.max(0,Math.min(1,a.currentTime / a.duration));
let cut=Math.floor(text.length*ratio);
const sp=text.lastIndexOf(" ",cut);
if(sp > 0)cut=sp;
if(cut > 0)parts.push(text.slice(0,cut));
}
}catch(e){}
return parts.join(" ").replace(/\s+/g," ").trim();
}

_cleanForTTS(text){
return text
.replace(/```[\s\S]*?```/g," ")
.replace(/\*\*(.+?)\*\*/g,"$1")
.replace(/\*(.+?)\*/g,"$1")
.replace(/`(.+?)`/g,"$1")
.replace(/!\[.*?\]\(.*?\)/g,"")
.replace(/\[(.+?)\]\(.+?\)/g,"$1")
.replace(/^#{1,6}\s+/gm,"")
.replace(/^\s*\d+[.)]\s+/gm,"")
.replace(/^\s*[-*•]\s+/gm,"")
.replace(/\s*[\u2014\u2013]\s*/g,", ")
.replace(/\s*\|\s*/g,", ")
.replace(/\n{2,}/g,". ")
.replace(/\n/g,", ")
.replace(/\s*([,.])\s*([,.])/g,"$1")
.replace(/\s{2,}/g," ")
.trim();
}




_chunkUrl(text,en=this._msgEnglish){
const flag=en?`&en=${encodeURIComponent(en)}`:"";
return `${this.ttsBackend}?text=${encodeURIComponent(text)}&voice=${encodeURIComponent(this._voiceFor(text))}&rate=${encodeURIComponent(this.ttsRate)}${flag}`;
}

_englishFlag(text){
const L=typeof window !=="undefined"&&window.JavisVoiceLang;
return L&&L.englishFlag?L.englishFlag(text):"";
}


_voiceFor(text){
if(this.ttsVoice !=="auto")return this.ttsVoice;
const L=typeof window !=="undefined"&&window.JavisVoiceLang;
if(!L)return "en-US-EmmaMultilingualNeural";
if(!this._langTracker)this._langTracker=new L.Tracker(String(this.lang||"vi").split("-")[0]);
return this._langTracker.pick(text);
}

async _speakBackend(text){


this._msgEnglish=this._englishFlag(text);
this.ttsChunks=this._splitForLatency(text);
this._preloaded=null;
this.isPlaying=true;
this._playChunk(0);
}


_splitForLatency(text){
const sentences=this._sentences(text);
let first=(sentences.shift()||"").trim();

if(first.length > 160){
const c=first.indexOf(",");
if(c > 20&&c < 160){sentences.unshift(first.slice(c + 1));first=first.slice(0,c + 1).trim();}
}
const chunks=[];
if(first)chunks.push(first);
const rest=sentences.join("").trim();
if(rest)chunks.push(...this._splitIntoChunks(rest,600));
return chunks.filter(c=> c.length > 0);
}

_playChunk(i,retry){
const epoch=this._ttsEpoch;

if(!this.ttsChunks||i >=this.ttsChunks.length){this._pumpQueue();return;}
if(this._laIOS()){


const a=this._iosAudio||(this._iosAudio=new Audio());
a.onended=null;a.onerror=null;
a.src=this._chunkUrl(this.ttsChunks[i])+(retry?"&retry=1":"");
this.currentAudio=a;
this._apAmLuong(a);
this._chunkIndex=i;
let done=false;
const onFail=()=>{if(done||epoch !==this._ttsEpoch)return;done=true;a.onerror=null;this._chunkFailed(i,retry);};
a.onended=()=>{
if(done||epoch !==this._ttsEpoch)return;
done=true;
this._huyCanhTreo();
if(this._countThis)this._wordsDone +=JavisVoice.demTu(this.ttsChunks[i]);
this._playChunk(i + 1);
};
a.onerror=onFail;
a.onplaying=()=> this._audioActuallyStarted(epoch);
a.play().catch(onFail);
this._canhTreo(a,onFail);
return;
}


const url=this._chunkUrl(this.ttsChunks[i]);
let audio=(!retry&&this._preloaded&&this._preloaded.url===url)?this._preloaded.audio
:new Audio(url +(retry?"&retry=1":""));
this._preloaded=null;
this.currentAudio=audio;
this._apAmLuong(audio);
this._chunkIndex=i;


const _t0=Date.now();
audio.onplaying=()=>{
if(!this._audioActuallyStarted(epoch))return;
const cham=(Date.now()- _t0)> 2500;
if(this.onSlow&&cham !==!!this._slowFlag){this._slowFlag=cham;try{this.onSlow(cham);}catch(e){}}
};


try{
const ctx=this._ensureCtx();
if(ctx&&ctx.state==="running"&&!audio.__routed){
audio.crossOrigin="anonymous";
const src=ctx.createMediaElementSource(audio);
const an=ctx.createAnalyser();
an.fftSize=128;
src.connect(an);
an.connect(ctx.destination);
this.outAnalyser=an;
audio.__routed=true;
}
}catch(e){}



if(i + 1 < this.ttsChunks.length)this._preloadUrl(this._chunkUrl(this.ttsChunks[i + 1]));
else this._preloadNextQueued();



let handled=false;
const onFail=()=>{
if(handled||epoch !==this._ttsEpoch)return;
handled=true;
audio.onerror=null;
this._chunkFailed(i,retry);
};
audio.onended=()=>{
if(handled||epoch !==this._ttsEpoch)return;
this._huyCanhTreo();
handled=true;
this._spokenChunks.push(this.ttsChunks[i]);
if(this._countThis)this._wordsDone +=JavisVoice.demTu(this.ttsChunks[i]);
this._playChunk(i + 1);
};
audio.onerror=onFail;
audio.play().catch(onFail);
this._canhTreo(audio,onFail);
}








_canhTreo(audio,onFail){
this._huyCanhTreo();
let truoc=-1,im=0;
this._treoTimer=setInterval(()=>{
if(this.currentAudio !==audio||audio.ended){this._huyCanhTreo();return;}
if(this._paused){im=0;return;}
const t=audio.currentTime||0;
if(t > truoc + 0.05){truoc=t;im=0;return;}
im++;


if(im >=(t > 0?JavisVoice.TREO_DANG_PHAT:JavisVoice.TREO_CHUA_PHAT)){
this._huyCanhTreo();
onFail();
}
},1000);
}

_huyCanhTreo(){
if(this._treoTimer){clearInterval(this._treoTimer);this._treoTimer=null;}
}


_chunkFailed(i,retry){
if(!this.ttsChunks||i >=this.ttsChunks.length){this._pumpQueue();return;}
if(!retry){this._playChunk(i,true);return;}
this.stopSpeaking();
this.onPlaybackError("tts-unavailable");
}


_speakBrowser(text,onDone){
const epoch=this._ttsEpoch;
const done=onDone||(()=> this._pumpQueue());
const chunks=this._splitIntoChunks(text,200);
const english=this._englishFlag(text)==="1";
let idx=0;
const playNext=()=>{
if(epoch !==this._ttsEpoch)return;
if(idx >=chunks.length){done();return;}
const piece=chunks[idx++];
const utter=new SpeechSynthesisUtterance(piece);
utter.lang=english?"en-US":this.lang;
if(this.vietnameseVoice&&!english)utter.voice=this.vietnameseVoice;
utter.rate=1.05;
utter.onstart=()=> this._audioActuallyStarted(epoch);
utter.onend=()=>{if(epoch !==this._ttsEpoch)return;if(this._countThis)this._wordsDone +=JavisVoice.demTu(piece);playNext();};
utter.onerror=playNext;
this.synth.speak(utter);
};
playNext();
}

stopSpeaking(){
this._ttsEpoch++;
this._awaitingFirstAudio=false;
const dangDoc=this.isPlaying;
this._stopBargeMonitor();
this._huyCanhTreo();
this._huyNha();
this._paused=false;
this.synth.cancel();
if(this.currentAudio){
this.currentAudio.pause();
this.currentAudio=null;
}
if(dangDoc&&this.onSpeakEnd){try{this.onSpeakEnd();}catch(e){}}
if(this._preloaded&&this._preloaded.audio){
try{this._preloaded.audio.pause();}catch(e){}
}
this._preloaded=null;
this.ttsChunks=null;
this.ttsQueue=[];
this.speechQueue=[];
this._lastQueued="";
this.isPlaying=false;
this._resumeRecognitionIfNeeded();
}

setVoice(voiceName){
this.ttsVoice=voiceName;
}

setRate(rate){
this.ttsRate=rate;
}

setRecognitionLang(lang){



this.langAuto=lang==="auto";
if(!this.langAuto)this.lang=lang;
if(this.recognition)this.recognition.lang=this.lang;
}



_sentences(text){
const C=typeof window !=="undefined"&&window.JavisVoiceChunker;
if(C&&C.splitSentences){const out=C.splitSentences(text);return out.length?out:[text];}
return text.match(/[^.!?]+[.!?]+|\s*[^.!?]+$/g)||[text];
}

_splitIntoChunks(text,maxLen){
const sentences=this._sentences(text);
const chunks=[];
let current="";
for(const s of sentences){
if((current + s).length > maxLen&&current){
chunks.push(current.trim());
current=s;
}else{
current +=s;
}
}
if(current.trim())chunks.push(current.trim());
return chunks.filter(c=> c.length > 0);
}



isSpeaking(){
if(this._paused)return false;
return this.isPlaying||(this.synth&&this.synth.speaking);
}

isPaused(){return !!this._paused;}

isSupported(){
return !!(window.SpeechRecognition||window.webkitSpeechRecognition);
}
}

window.JavisVoice=JavisVoice;
