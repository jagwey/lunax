
const WS_ORIGIN=`${location.protocol==="https:"?"wss":"ws"}://${location.host}`;
const WS_URL=`${WS_ORIGIN}/ws`;
let ws=null;
let isProcessing=false;
let cancelledTurn=false;


const turns={};
if(!window.JavisRunning)window.JavisRunning=new Set();
function newSid(){try{return crypto.randomUUID().replace(/-/g,"");}catch(e){return Date.now().toString(36)+ Math.random().toString(36).slice(2,10);}}
function setSessionRunning(sid,on){
if(!sid)return;
if(on)window.JavisRunning.add(sid);else window.JavisRunning.delete(sid);
try{if(window.JavisChatSide&&window.JavisChatSide.refresh)window.JavisChatSide.refresh();}catch(e){}
emitTurnProgress(sid);
}



function emitTurnProgress(sid){
try{window.dispatchEvent(new CustomEvent("javis:chat-turn",{detail:{sid:sid}}));}catch(e){}
}

window.JavisChatLive={
turn:function(sid){
const id=sid||savedSessionId;
const t=id?turns[id]:null;
if(!t)return null;
return{sid:id,running:!!t.running,steps:(t.buoc&&t.buoc.so)||0,buoc:t.buoc||null};
},
};


const SESSION_KEY="javis.session.v1";
let convo=[];
let savedSessionId=null;


const UNACKED_KEY="javis.unacked.v1";
let _unacked=[];
try{const a=JSON.parse(localStorage.getItem(UNACKED_KEY)||"[]");if(Array.isArray(a))_unacked=a;}catch(e){}
const stopBtn=document.getElementById("stopBtn");
let stopTag=null;

function updateStopBtn(){
const active=isProcessing||voice.isSpeaking();
stopBtn.style.display=active?"flex":"none";


const boSung=coTheGuiBoSung();


const goi=handsFreeActive();
const coNoiDung=coNoiDungGui();
sendBtn.style.display=(active?boSung:coNoiDung)?"flex":"none";
sendBtn.title=boSung?window.t("app.steer_send"):window.t("bar.send");
voiceBtn.style.display=goi||(!active&&!coNoiDung)?"":"none";
const dictBtn=document.getElementById("dictBtn");
if(dictBtn)dictBtn.style.display=goi?"none":"";
}
function coNoiDungGui(){
try{return !!(chatInput.value.trim()||pendingAttachments.some(a=> a.path));}
catch(e){return false;}
}
function coTheGuiBoSung(){
try{return isProcessing&&!handsFreeActive()&&!!(chatInput.value.trim()||pendingAttachments.some(a=> a.path));}
catch(e){return false;}
}


function syncActiveUI(){
const t=savedSessionId?turns[savedSessionId]:null;
isProcessing=!!(t&&t.running);

sendBtn.disabled=(isProcessing&&!coTheGuiBoSung())||sendBtn.dataset.wsLock==="1";

try{chatArea.classList.toggle("busy",isProcessing);}catch(e){}
updateStopBtn();
}

function stopCurrent(){
try{ketThucTheoLoi(false);}catch(e){}
voice.stopSpeaking();
const sid=savedSessionId;
try{if(window.JavisLenh)window.JavisLenh.tamDungVi(sid);}catch(e){}
if(sid&&adaptiveCurrent.has(sid))adaptiveCancelled.add(adaptiveCurrent.get(sid));

if(sid&&ws&&ws.readyState===WebSocket.OPEN){
try{ws.send(JSON.stringify({action:"stop",session_id:sid}));}catch(e){}
}

if(sid&&_unacked.some(u=> u.sid===sid)){_unacked=_unacked.filter(u=> u.sid !==sid);_saveUnacked();}
if(sid){



fetch("/stop",{
method:"POST",
headers:{"Content-Type":"application/json"},
body:JSON.stringify({session_id:sid}),
}).catch(()=>{});
}
hideActivity();

if(sid&&turns[sid]&&turns[sid].running&&turns[sid].id)_luotDaDung[sid]=turns[sid].id;
if(sid&&turns[sid])turns[sid].running=false;
setSessionRunning(sid,false);
try{runActions(turn.turnDone());}catch(e){}
syncActiveUI();
}
function handsFreeActive(){return typeof handsFree !=="undefined"&&handsFree;}


function veNhanBrain(ten,uiVal){
try{
const area=document.getElementById("chatArea");
if(!area||!ten)return;
const cu=area.querySelector(".jv-brain-note");
if(cu)cu.remove();
const d=document.createElement("div");
d.className="jv-brain-note";
d.setAttribute("role","status");
const sp=document.createElement("span");
sp.textContent=window.t("app.brain_of_chat",{name:ten});
d.appendChild(sp);
const gs=document.getElementById("graphSource");
if(gs&&uiVal&&[...gs.options].some(o=> o.value===uiVal)){
const b=document.createElement("button");
b.type="button";
b.className="jv-brain-note-btn";
b.textContent=window.t("app.brain_switch_to",{name:ten});
b.onclick=()=>{gs.value=uiVal;gs.dispatchEvent(new Event("change"));d.remove();};
d.appendChild(b);
}
area.insertBefore(d,area.firstChild);
}catch(e){}
}
function currentBrainPath(){
const v=document.getElementById("graphSource").value;
return v.startsWith("path:")?v.slice(5):"brain";
}


const chatArea=document.getElementById("chatArea");
const chatInput=document.getElementById("chatInput");
const sendBtn=document.getElementById("sendBtn");
const voiceBtn=document.getElementById("voiceBtn");
const voiceInterim=document.getElementById("voiceInterim");





let _nhapGiongEl=null;
function nhapGiong(text){
text=String(text||"").trim();
if(voiceInterim)voiceInterim.textContent="";
if(!text){
if(_nhapGiongEl){try{_nhapGiongEl.remove();}catch(e){}_nhapGiongEl=null;}
return;
}
if(!_nhapGiongEl||!_nhapGiongEl.isConnected){
const div=document.createElement("div");
div.className="msg msg-user msg-nhap-giong";
div.innerHTML='<div class="bubble"><div class="utext"></div></div>';
chatAppend(div);
_nhapGiongEl=div;
}
_nhapGiongEl.querySelector(".utext").textContent=text;
scrollBottom();
}
const orbState=document.getElementById("orbState");



fetch("/config").then(r=> r.json()).then(cfg=>{
const wn=document.getElementById("workspaceName");
if(wn)wn.textContent=cfg.workspace_name||"Javis OS";
}).catch(()=>{});




function setOrbState(state,label,petState){
orbState.className="orb-state " + state;
orbState.textContent=label;
const thinking=state==="thinking";
_thinkingActive=thinking;
if(javisGraph)javisGraph.setThinking(thinking);





try{if(window.JavisPet)window.JavisPet.setState(petState||state||"idle");}catch(e){}
try{if(window.JavisWorkspace)window.JavisWorkspace.onChatState(state||"idle");}catch(e){}
}




const attention=new window.JavisVoiceAttention.Attention();
const voice=new JavisVoice({
lang:"vi-VN",





onPlaybackError:()=> ghiChuThoang(window.t("app.voice_playback_failed")),
acceptTranscript:(text)=> !handsFree||attention.accept(text),


wakeCandidate:(text)=> handsFree&&attention.wakeCandidate(text),
onStart:()=>{
voiceBtn.classList.add("recording");
if(!adaptive.running())nhapGiong("");
adaptive.start();
runActions(turn.micOn());
},
onInterim:(text)=>{
if(handsFree&&!attention.preview(text)){nhapGiong("");return;}
if(adaptive.input(text))return;
nhapGiong(text);
try{window.dispatchEvent(new CustomEvent("rei:heard",{detail:text}));}catch(e){}
if(text)petReact("nghe");


if(turn.interrupted&&text)turn.setInterruptedAt(voice.lastSpokenPrefix());
runActions(turn.interim(text));
},
onTranscript:(text)=>{
try{window.dispatchEvent(new CustomEvent("rei:transcript",{detail:text}));}catch(e){}
voiceBtn.classList.remove("recording");
if(adaptive.manual(text))return;
nhapGiong("");
text=veTinTuGiong(text);
if(text)sendMessage(text);
},
onEnd:()=>{
voiceBtn.classList.remove("recording");



if(adaptive.holding()||adaptive.blocked())return;
if(!handsFree)runActions(turn.micOff());
else runActions(turn.endpoint(""));
},
onTranscribing:()=> capNhatOrb(),
onError:(err)=>{
adaptive.save("capture_error");
voiceBtn.classList.remove("recording");



if(voice.micHong&&voice.micHong()){tatRanhTay();runActions(turn.errorMic(err));}
else runActions(turn.micOff());
alertMic(err);
},

endpointDelay:(text)=> turn.delayFor(text),
onBargeStart:()=> runActions(turn.bargeStart()),

onBargeConfirm:()=> runActions(turn.bargeConfirmed(voice.lastSpokenPrefix())),
onSpeakStart:()=> runActions(turn.ttsStart()),
onSpeakEnd:()=>{runActions(turn.ttsEnd());setTimeout(guiCauChoLuot,0);},
onSlow:(cham)=> runActions(turn.setSlow(cham)),
});






const turn=new window.JavisVoiceTurn.VoiceTurn({
minDelay:parseInt(localStorage.getItem("javis.endpoint")||"1200",10)||1200,
});
let adaptiveCapable=false;
const adaptiveOutbox=new Map(),adaptiveCurrent=new Map(),adaptiveCancelled=new Set();
let adaptiveContinuation='';
const adaptive=window.JavisAdaptiveUI({
browserMode:()=>voiceMode!=="live",capable:()=>adaptiveCapable,
handsFree:()=>handsFree,connected:()=>!!ws&&ws.readyState===WebSocket.OPEN,
speaking:()=>voice.isSpeaking(),managed:on=>{voice.managedEndpoint=on&&!attention.waiting()&&!adaptive.blocked();},
cancelCapture:()=>voice.cancelListening(),draft:nhapGiong,
preserve:text=>{chatInput.value=[chatInput.value,text].filter(Boolean).join("\n");},
accept:text=>!handsFree||attention.accept(text),
state:holding=>{turn.userSpeaking=holding;turn.waiting=holding;runActions(turn._recompute());},
expireAttention:()=>{attention.until=0;attention.candidateUntil=0;},
keepAttention:()=>attention.keepActive(),openAttention:()=>attention.start(),
listen:()=>voice.startListening(true),
stop:()=>stopCurrent(),
interrupt:()=>{
if((isProcessing||voice._awaitingFirstAudio)&&savedSessionId){
adaptiveContinuation=adaptiveCurrent.get(savedSessionId)||'';
if(adaptiveContinuation)adaptiveCancelled.add(adaptiveContinuation);
stopCurrent();cum.reset();
}
},
send:text=>{_tuGiong=true;sendMessage(text,{adaptive:{utterance_id:newSid(),response_policy:'ack_only',continuation_of:adaptiveContinuation}});adaptiveContinuation='';},


commit(text){const d=this;voice.commitWithEar(text).then(t=>d.send(t||text));}
});
function renderVoiceReceipt(el,data){
if(el){
const b=document.createElement('button');b.type='button';b.className='js-btn';
b.textContent=window.t('app.adaptive_answer');
b.onclick=()=>{
if(!ws||ws.readyState!==WebSocket.OPEN||isProcessing)return;
adaptiveCancelled.delete(data.utterance_id);
adaptiveCurrent.set(data.session_id,data.utterance_id);
turns[data.session_id]={text:'',bubble:null,spoke:false,running:true};
ws.send(JSON.stringify({action:'voice_answer',session_id:data.session_id,message_id:data.message_id,brain:currentBrainPath()}));
b.disabled=true;syncActiveUI();runActions(turn.turnStart());
};
const label=document.createElement('span');label.textContent=window.t('app.adaptive_ack')+' ';el.append(label,b);
}
}
function adaptiveReceipt(data){
const pending=adaptiveOutbox.get(data.utterance_id);
if(pending){adaptiveOutbox.delete(data.utterance_id);if(pending.retryButton)pending.retryButton.remove();}
if(data.session_id!==savedSessionId)return;
if(adaptiveCancelled.has(data.utterance_id)||(adaptiveCurrent.has(data.session_id)&&adaptiveCurrent.get(data.session_id)!==data.utterance_id))return;
if(data.type==='voice_commit_error'){appendJavisError(data.content);runActions(turn.turnDone());return;}
if(data.response_policy==='ack_only'&&!data.answer_requested){
const el=pending&&pending.element;
renderVoiceReceipt(el,data);
delete turns[data.session_id];setSessionRunning(data.session_id,false);hideActivity();syncActiveUI();runActions(turn.turnDone());
}else if(data.created===false&&!data.answer_requested&&!data.running){

delete turns[data.session_id];setSessionRunning(data.session_id,false);hideActivity();syncActiveUI();runActions(turn.turnDone());
ghiChuThoang(window.t('app.adaptive_received'));
}
}
let _bargeTimer=null;
let _waitTimer=null;
let _ngatLoiTai="";




const cum=new window.JavisVoiceChunker.Chunker();
let _cumTimer=null;
function docCum(chunks,t){
if(t&&t.imLoa)return;
(chunks||[]).forEach((c)=>{
if(!c||!c.trim())return;
voice.enqueueSpeak(c);
if(t)t.spoke=true;
turn.noteSpoke();
});
}


function batDongHoCum(){
if(_cumTimer)return;
_cumTimer=setInterval(()=>{
const t=savedSessionId?turns[savedSessionId]:null;
if(!t||!t.running){clearInterval(_cumTimer);_cumTimer=null;return;}
if(!voice.ttsEnabled||adaptive.holding())return;
docCum(cum.tick(Date.now(),!voice.isSpeaking()),t);
if(handsFree)runActions(turn.fillerCheck(Date.now()));
},150);
}
function noiTienDo(){
const opts=String(window.t("app.voice_filler")||"").split("|").map(s=> s.trim()).filter(Boolean);

if(opts.length)voice.enqueueSpeak(opts[Math.floor(Math.random()*opts.length)],{uncounted:true});
}







let _theoLoi=null;
function dangTheoLoi(){return handsFree&&voice.ttsEnabled;}
function batTheoLoi(el,text,ask,live){
if(!el)return;
if(_theoLoi&&_theoLoi.el !==el)ketThucTheoLoi(false);
const cu=(_theoLoi&&_theoLoi.el===el)?_theoLoi:null;
_theoLoi={el,text:String(text||""),ask:ask||(cu&&cu.ask)||null,live:!!live,
shown:cu?cu.shown:-1,chuaXong:cu?cu.chuaXong:true};
veTheoLoi();
}
function _chuTheoLoi(s){return s.live?s.text:voice._cleanForTTS(s.text);}
function veTheoLoi(){
const s=_theoLoi;if(!s)return;
const C=window.JavisVoiceChunker;
const full=_chuTheoLoi(s),tong=C.countWords(full);
let n;
if(s.live){
const p=window.JavisVoiceLive?window.JavisVoiceLive.progress():null;
n=(p&&p.total > 0)?Math.round(tong*Math.min(1,p.played / p.total)):Math.max(0,s.shown);
}else n=voice.visibleWords();
n=Math.max(s.shown,Math.min(n,tong));
if(n===s.shown)return;
s.shown=n;
s.el.querySelector(".bubble").innerHTML=n > 0?escapeHtml(C.takeWords(full,n)):'<span class="theo-loi-cho">…</span>';
scrollBottom();
}

function ketThucTheoLoi(biNgat){
const s=_theoLoi;if(!s)return;
_theoLoi=null;
const host=s.el.querySelector(".bubble");
const full=_chuTheoLoi(s),tong=window.JavisVoiceChunker.countWords(full);
if(biNgat&&s.shown > 0&&s.shown < tong){
host.innerHTML=escapeHtml(window.JavisVoiceChunker.takeWords(full,s.shown))+ " …";
}else{
host.innerHTML=markdownToHtml(s.text,undefined,s.el.dataset.anhV);
}
if(s.ask)window.JavisAsk.render(s.el,s.ask,true);
if(s.live&&window.JavisVoiceLive)window.JavisVoiceLive.resetProgress();
}

function nhipTheoLoi(){
const s=_theoLoi;if(!s)return;
veTheoLoi();
let dangChay,loaIm;
if(s.live){
dangChay=s.chuaXong;
loaIm=!(window.JavisVoiceLive&&window.JavisVoiceLive.isSpeaking());
}else{
const t=savedSessionId?turns[savedSessionId]:null;
dangChay=!!(t&&t.running);
loaIm=!voice.isSpeaking()&&!voice.isPaused()&&!(voice.speechQueue&&voice.speechQueue.length);
}
if(!dangChay&&loaIm)ketThucTheoLoi(false);
}

const ORB_LABEL={
idle:["","orb.ready"],
listening:["listening",null],
user_speaking:["listening",null],
waiting_for_user:["waiting","app.orb_waiting"],
processing:["thinking","app.orb_thinking"],
speaking:["speaking","app.orb_speaking"],
interrupted:["paused","app.orb_paused"],
reconnecting:["reconnecting","app.orb_reconnecting"],
error:["error","app.orb_mic_error"],
};
function capNhatOrb(){
let[cls,key]=ORB_LABEL[turn.state]||ORB_LABEL.idle;
let label;
if(handsFree&&attention.waiting()){
cls="waiting";label=window.t("app.voice_focus_waiting");
}else if(voice.isTranscribing&&!voice.isListening&&!voice.isSpeaking()){
cls="thinking";label=window.t("app.orb_transcribing");
}else if(turn.state==="listening"||turn.state==="user_speaking"){
label=handsFree?window.t("app.orb_listening_always"):window.t("app.orb_listening");
}else if(turn.state==="processing"&&turn.tool){
label=window.t("app.orb_tool",{tool:compactToolLabel(turn.tool).label});
}else{
label=window.t(key);
}
if(turn.slow)label +=" · " + window.t("app.orb_slow");
if(turn.background > 0&&(turn.state==="idle"||turn.state==="listening")){
label +=" · " + window.t("app.orb_background",{n:turn.background});
}


setOrbState(cls,label,cls==="listening"&&turn.state==="user_speaking"?"hearing":cls);
if(typeof capNhatThanhGoi==="function")capNhatThanhGoi();
}

function petReact(ten){try{if(window.JavisPet&&window.JavisPet.react)window.JavisPet.react(ten);}catch(e){}}

function runActions(acts){
(acts||[]).forEach((a)=>{
switch(a.type){
case "state":capNhatOrb();break;
case "arm_endpoint":break;
case "commit":_ngatLoiTai=a.interruptedAt||_ngatLoiTai;break;
case "hold":
clearTimeout(_waitTimer);
_waitTimer=setTimeout(()=> runActions(turn.waitTimeout()),turn.opts.waitTimeoutMs);
break;
case "stop_tts":{
if(a.interrupted){clearTimeout(_bargeTimer);_bargeTimer=null;ketThucTheoLoi(true);}
voice.stopSpeaking();


const _tLuot=savedSessionId?turns[savedSessionId]:null;
if(_tLuot&&_tLuot.running){_tLuot.imLoa=true;cum.reset();}
break;
}
case "pause_tts":
voice.pauseSpeaking();
clearTimeout(_bargeTimer);
_bargeTimer=setTimeout(()=>{_bargeTimer=null;runActions(turn.bargeTimeout());},turn.opts.falseInterruptMs);
break;
case "resume_tts":voice.resumeSpeaking();break;
case "listen":voice.startListening(true,true);break;
case "abort_listen":voice._muteRecognition();break;
case "stop_turn":stopCurrent();break;
case "flush_deferred":(a.texts||[]).forEach(t=>{if(voice.ttsEnabled)voice.enqueueSpeak(t,{uncounted:true});});break;
case "speak_filler":noiTienDo();break;
default:break;
}
});
}


function veTinTuGiong(text){
const acts=turn.endpoint(text||"");
runActions(acts);
const c=acts.find(a=> a.type==="commit");
if(c)_tuGiong=true;
return c?c.text:"";
}
let _tuGiong=false;




let voiceMode="standard";



attention.enabled=false;
function datCheDoGiong(mode){
voiceMode=mode;
attention.enabled=mode==="live";
}







var _callInfo={engine:"basic",voice_mode:"standard",basic_mode:"standard",live_provider:""};
var _callMuted=false;




var _callSid=null;
function cuocGoiTrenManHinh(){return !_callSid||_callSid===savedSessionId;}


function boViecPhienCu(){
_sendEpoch++;
clearTimeout(_tinChoTimer);_tinChoTimer=null;_tinChoLuot=null;
_cauChoLuot=[];_cauChoOpts=null;
clearTimeout(_tinDutMangTimer);_tinDutMangTimer=null;_tinDutMang=[];
if(voiceMode !=="live")voice.cancelListening();
}
var callBar=window.JavisCallBar?window.JavisCallBar.create({
el:document.getElementById("callBar"),
t:(k,p)=> window.t(k,p),
onMute:(want)=> datTatMic(want),
onHangup:()=> cupMay(),
}):null;
const _TEN_LIVE_API={gemini:"Gemini",openai:"OpenAI","gpt-live":"GPT-Live"};
function tenDuongGoi(){
if(voiceMode !=="live")return window.t("call.engine_basic");
if(_callInfo.engine==="chatgpt")return "ChatGPT Live";
return window.t("call.engine_api",{provider:_TEN_LIVE_API[_callInfo.live_provider]||"API"});
}
function capNhatThanhGoi(){
if(!callBar||!handsFree)return;
const live=window.JavisVoiceLive;
let st="listening",info="";
if(_liveSom)st="reconnecting";
else if(_liveWaitingWake||attention.waiting())st="waiting_wake";
else if(turn.state==="reconnecting")st="reconnecting";
else if(voiceMode==="live"&&!(live&&live.isOn()))st="connecting";
else if(turn.state==="speaking"||(voiceMode==="live"&&live&&live.isSpeaking()))st="speaking";
else if(turn.state==="processing"||_liveToolCount > 0){
st="working";

if(turn.tool&&turn.tool !=="ask_javis")info=compactToolLabel(turn.tool).label;
}
callBar.setState(st,info);
}


function datTatMic(muted){
_callMuted=!!muted;

voice.muted=_callMuted&&voiceMode !=="live";
if(voiceMode==="live"){try{window.JavisVoiceLive.setMuted(_callMuted);}catch(e){}}
else if(_callMuted)voice.cancelListening();
if(callBar)callBar.setMuted(_callMuted);
}
function cupMay(){
tatRanhTay();
try{if(window.JavisTts)window.JavisTts.set(false);}catch(e){}
}


function chuyenSangCoBan(cauDangNoi="",ghiChu="call.fallback"){
if(!voice.isSupported()){tatRanhTay();return false;}
datCheDoGiong(_callInfo.basic_mode||"standard");
ghiChuThoang(window.t(ghiChu));
if(callBar)callBar.setEngine(window.t("call.engine_basic"));
voice.handsFree=true;
adaptive.start();

if(cauDangNoi)sendMessage(cauDangNoi);
else voice.startListening();
return true;
}




const DOI_DUONG_MAX=3;
let _lanDoiDuong=0;
async function doiDuongGoi(cauDangNoi){
if(!handsFree)return false;
_lanDoiDuong++;
let call=null;
try{call=await fetch("/voice/call",{cache:"no-store"}).then(r=> r.json());}catch(e){call=null;}
if(!handsFree)return false;
if(call&&call.voice_mode)_callInfo=call;
if(_lanDoiDuong <=DOI_DUONG_MAX&&call&&call.voice_mode==="live"){
_liveWaitingWake=false;
if(callBar)callBar.setEngine(tenDuongGoi());
return batLive(cauDangNoi||"");
}
tatLive();
return chuyenSangCoBan(cauDangNoi||"",call&&call.detail==="quota"?"call.quota_basic":"call.fallback");
}
async function napCaiDatGiong(){
try{





const[s,ear,call]=await Promise.all([
fetch("/settings").then(r=> r.json()),
fetch("/voice/ear").then(r=> r.json()).catch(()=>({})),
fetch("/voice/call").then(r=> r.json()).catch(()=> null),
]);
const v=(s&&s.voice)||{};



const vs=document.getElementById("voiceSel");
if(vs&&v.edge_voice&&v.edge_voice !==vs.value
&&Array.from(vs.options).some(o=> o.value===v.edge_voice)){
vs.value=v.edge_voice;
vs.dispatchEvent(new Event("change"));
}
const upload=!!(ear&&ear.kind==="upload");
if(call&&call.voice_mode)_callInfo=call;
const mode=(call&&call.voice_mode)||v.mode||"standard";
if(voiceMode !==mode||voice.sttUpload !==upload)tatRanhTay();
datCheDoGiong(mode);
voice.sttUpload=upload;
}catch(e){}
}

voice.sttSession=()=> savedSessionId||"";
napCaiDatGiong();
window.JavisVoiceMode={refresh:napCaiDatGiong,get:()=> voiceMode};



let _liveUserBubble=null,_liveJavisText="",_liveJavisBubble=null,_liveCtxTimer=null;
let _liveStartSeq=0;
let _liveWaitingWake=false,_liveBusyUntil=0;





let _liveSom=null;
const NOI_SOM_HUY_MS=12000;



let _cuocGoiDaNoi=false;
let _liveToolCount=0;




const liveWake=new JavisVoice({
lang:"vi-VN",
inputOnly:true,
endpointDelay:text=> doTreChotCauCho(text),
onInterim:text=>{
if(!_liveWaitingWake||!handsFree)return;
nhapGiong(text);
if(voiceMode==="live"&&attention.wakes(text))noiSom();
},
onTranscript:text=>{
const ok=_liveWaitingWake&&handsFree&&voiceMode==="live"&&attention.wakes(text);
try{console.debug("[javis] heard while waiting:",JSON.stringify(text),ok?"-> resume":"-> ignore");}catch(e){}
nhapGiong("");
if(ok)resumeVoiceFocus(text);
else huyNoiSom();
},
onError:()=> updateVoiceFocus(),
});




const CHOT_CAU_CHO_MS=700;
function doTreChotCauCho(text){
const d=turn.delayFor(text);
return d > turn.opts.minDelay?d:Math.min(d,CHOT_CAU_CHO_MS);
}


const NOI_LAI_THU_LAI_MS=800;
function noiLaiHong(text,lanThu){
if(!handsFree)return false;
if(lanThu < 1){
setTimeout(()=>{
if(handsFree&&voiceMode==="live"&&!_liveWaitingWake&&!_liveSom)batLive(text,{lanThu:lanThu + 1});
},NOI_LAI_THU_LAI_MS);
return false;
}
ghiChuThoang(window.t("call.reconnect_failed"));
_liveWaitingWake=true;
capNhatThanhGoi();
return false;
}
function noiSom(){
if(_liveSom||!_liveWaitingWake||!handsFree||voiceMode !=="live"||!window.JavisVoiceLive)return;
batLive("",{som:true});
}
function huyNoiSom(){
const phien=_liveSom;
if(!phien)return;
_liveSom=null;
clearTimeout(phien.henHuy);
if(_liveWaitingWake)tatLive();
capNhatThanhGoi();
}

async function noiTiepPhienSom(phien,wakeText){
_liveSom=null;
clearTimeout(phien.henHuy);
const released=await liveWake.waitForCaptureEnd();
if(phien.ticket !==_liveStartSeq||!handsFree)return false;
if(!released){tatRanhTay();appendJavisError(window.t("app.voice_focus_mic_busy"));return false;}
phien.pendingWake=wakeText;
const ok=await phien.promise;
if(phien.ticket !==_liveStartSeq)return false;
if(!ok){
if(handsFree)return _cuocGoiDaNoi?noiLaiHong(wakeText,0):chuyenSangCoBan();
return false;
}
if(!(await window.JavisVoiceLive.attachMic()))return false;
phien.guiCauDanhThuc();
return true;
}



let _levelWake=null,_levelWakeLoi=false;
async function batNgheAmLuong(){
if(_levelWake||_levelWakeLoi)return;
let dung=false;
_levelWake={stop:()=>{dung=true;}};
try{
const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});
const ctx=new(window.AudioContext||window.webkitAudioContext)();
const an=ctx.createAnalyser();
an.fftSize=1024;
ctx.createMediaStreamSource(stream).connect(an);
const buf=new Float32Array(an.fftSize),det=new window.JavisVoiceAttention.SpeechLevel();
const thoiNghe=()=>{clearInterval(timer);stream.getTracks().forEach(t=> t.stop());try{ctx.close();}catch(e){}};
const timer=setInterval(()=>{
an.getFloatTimeDomainData(buf);
let sum=0;
for(let i=0;i < buf.length;i++)sum +=buf[i]*buf[i];
if(det.feed(Math.sqrt(sum / buf.length))){
try{console.debug("[javis] heard while waiting: speech detected (volume meter) -> resume");}catch(e){}
tatNgheAmLuong();
resumeVoiceFocus("");
}
},100);
if(dung){thoiNghe();return;}
_levelWake={stop:thoiNghe};
}catch(e){
_levelWake=null;_levelWakeLoi=true;
updateVoiceFocus();
}
}
function tatNgheAmLuong(){
const w=_levelWake;
_levelWake=null;_levelWakeLoi=false;
if(w){try{w.stop();}catch(e){}}
}

function updateVoiceFocus(){
const button=document.getElementById("voiceFocusResume");
if(!button)return;
button.hidden=!handsFree||!attention.waiting();
const wakeAvailable=voiceMode !=="live"||(liveWake.isSupported()&&!liveWake.micHong())||!_levelWakeLoi;
button.textContent=window.t(wakeAvailable?"app.voice_focus_waiting":"app.voice_focus_click");
voiceBtn.classList.toggle("focus-waiting",!button.hidden);
}

function resumeVoiceFocus(text=""){
if(!handsFree)return;

if(adaptive.blocked()){adaptive.resume();return;}
if(voiceMode !=="live")voice.cancelListening();
attention.start();
if(_liveWaitingWake){
_liveWaitingWake=false;
tatNgheAmLuong();
liveWake.cancelListening();
batLive(text);
}else if(voiceMode !=="live"){
voice.startListening();
}
updateVoiceFocus();capNhatOrb();
}

function tickVoiceFocus(){
if(!handsFree)return;


const busy=voiceMode==="live"
?!_liveWaitingWake&&(Date.now()< _liveBusyUntil||_liveToolCount > 0||(window.JavisVoiceLive&&window.JavisVoiceLive.isSpeaking()))
:isProcessing||voice.isSpeaking()||voice.isTranscribing;
if(busy)attention.keepActive();
if(attention.waiting()&&voiceMode==="live"&&!_liveWaitingWake){
_liveWaitingWake=true;
tatLive();
liveWake.setRecognitionLang(voice.lang);
}
if(_liveWaitingWake){
const nghe=liveWake.isSupported()&&!liveWake.micHong();
if(nghe&&!liveWake.isListening&&!liveWake.isTranscribing)liveWake.startListening(true);
else if(!nghe)batNgheAmLuong();
}
updateVoiceFocus();capNhatOrb();
}


function guiNguCanhLive(){
try{
if(!window.JavisVoiceLive||!window.JavisVoiceLive.isOn())return;
const ctx=window.JavisUiContext?window.JavisUiContext.build({page:nguCanhTrang(),selection:nguCanhChon()}):"";
window.JavisVoiceLive.sendContext(ctx);
}catch(e){}
}
async function batLive(wakeText="",{som=false,lanThu=0}={}){
if(!window.JavisVoiceLive){alert(window.t("app.live_missing"));return false;}
if(!som&&_liveSom)return noiTiepPhienSom(_liveSom,wakeText);
const ticket=++_liveStartSeq;


if(!som){
const released=await liveWake.waitForCaptureEnd();
if(ticket !==_liveStartSeq||!handsFree)return false;
if(!released){tatRanhTay();appendJavisError(window.t("app.voice_focus_mic_busy"));return false;}
}
const phien={ticket,pendingWake:wakeText,readySeen:false,promise:null,henHuy:0,doiDuong:false};
let readySeen=false;

phien.guiCauDanhThuc=()=>{
if(!phien.pendingWake||!phien.readySeen||ticket !==_liveStartSeq)return;
const text=phien.pendingWake;phien.pendingWake="";
window.JavisVoiceLive.sendText(text);
if(cuocGoiTrenManHinh()){appendUserMessage(text,[]);recordTurn("user",text,[]);}
_liveBusyUntil=Date.now()+ 120000;
};
if(som){
_liveSom=phien;
phien.henHuy=setTimeout(()=>{if(_liveSom===phien)huyNoiSom();},NOI_SOM_HUY_MS);
capNhatThanhGoi();
}
_liveToolCount=0;
_liveBusyUntil=Date.now()+ 120000;
_liveJavisText="";_liveJavisBubble=null;
const startP=window.JavisVoiceLive.start({
deferMic:som,
sessionId:()=> _callSid||savedSessionId,
brain:()=> currentBrainPath(),
language:()=> voice.langAuto?"auto":voice.lang,
onStarted:()=>{
voiceBtn.classList.add("recording");runActions(turn.micOn());
clearInterval(_liveCtxTimer);_liveCtxTimer=setInterval(guiNguCanhLive,1500);guiNguCanhLive();
},
onStopped:()=>{
clearInterval(_liveCtxTimer);_liveCtxTimer=null;nhapGiong("");
if(_liveJavisText.trim()&&cuocGoiTrenManHinh())recordTurn("javis",_liveJavisText.trim(),null,null);
if(_theoLoi&&_theoLoi.live)ketThucTheoLoi(true);
_liveJavisText="";_liveJavisBubble=null;
voiceBtn.classList.remove("recording");runActions(turn.micOff());
},
onReady:(d)=>{
if(ticket !==_liveStartSeq||!handsFree)return;
if(!readySeen){readySeen=phien.readySeen=true;_cuocGoiDaNoi=true;_lanDoiDuong=0;_liveBusyUntil=0;attention.keepActive();}
if(d&&d.session_id&&!savedSessionId){savedSessionId=d.session_id;persistSession();}
if(d&&d.session_id&&!_callSid)_callSid=d.session_id;

if(_liveSom !==phien)phien.guiCauDanhThuc();
},
onSpeakStart:()=> runActions(turn.ttsStart()),
onSpeakEnd:()=>{_liveBusyUntil=0;attention.keepActive();runActions(turn.ttsEnd());},
onInterrupted:()=>{ketThucTheoLoi(true);attention.keepActive();_liveBusyUntil=Date.now()+ 120000;_liveJavisText="";_liveJavisBubble=null;},


onToolResult:(name,text)=>{
if(!String(text||"").trim()||!cuocGoiTrenManHinh())return;
appendJavisMessage(text,Date.now(),currentBrainPath());
recordTurn("javis",text,null,null);
},
onTool:(name,status)=>{


if(status==="running")_liveToolCount++;
else{_liveToolCount=Math.max(0,_liveToolCount - 1);attention.keepActive();}
if(status==="running")runActions(turn.toolCall(name));else runActions(turn.turnDone());
},
onTranscript:(role,text,final)=>{
const trenManHinh=cuocGoiTrenManHinh();
if(role==="user"){
if(text.trim()){attention.keepActive();_liveBusyUntil=Date.now()+ 120000;}
if(!trenManHinh)return;
if(final&&text.trim()){nhapGiong("");appendUserMessage(text.trim(),[]);recordTurn("user",text.trim(),[]);}
else nhapGiong(text);
return;
}
_liveJavisText +=text;
if(!trenManHinh)return;
if(!_liveJavisBubble)_liveJavisBubble=createStreamingBubble();
_liveJavisBubble.dataset.md=_liveJavisText;
if(dangTheoLoi())batTheoLoi(_liveJavisBubble,_liveJavisText,null,true);
else{_liveJavisBubble.querySelector(".bubble").innerHTML=markdownToHtml(_liveJavisText,undefined,_liveJavisBubble.dataset.anhV);scrollBottom();}
},
onTurnDone:()=>{
_liveBusyUntil=0;attention.keepActive();
if(_liveJavisText.trim()&&cuocGoiTrenManHinh())recordTurn("javis",_liveJavisText.trim(),null,null);
if(_theoLoi&&_theoLoi.live&&_theoLoi.el===_liveJavisBubble)_theoLoi.chuaXong=false;
_liveJavisText="";_liveJavisBubble=null;
runActions(turn.turnDone());
},
onError:(msg,code)=>{
_liveBusyUntil=0;
if(code==="quota"||code==="use_basic"){

phien.doiDuong=true;
if(_liveSom !==phien)ghiChuThoang(String(msg||""));
runActions(turn.turnDone());


if(readySeen&&ticket===_liveStartSeq&&handsFree){tatLive();doiDuongGoi("");}
return;
}
if(_liveSom===phien)return;
appendJavisError(String(msg||"").startsWith("mic:")?window.t("app.mic_denied"):(window.t("app.live_error")+ " " + msg));
runActions(turn.turnDone());
},

onClosed:()=>{
if(_liveSom===phien){_liveSom=null;clearTimeout(phien.henHuy);capNhatThanhGoi();return;}
if(!readySeen||ticket !==_liveStartSeq)return;
if(phien.doiDuong&&handsFree){doiDuongGoi("");return;}



if(!handsFree)return;
ghiChuThoang(window.t("call.dropped"));
_liveWaitingWake=true;
capNhatThanhGoi();updateVoiceFocus();
},
});
phien.promise=startP;
const ok=await startP;
if(ticket !==_liveStartSeq)return false;
if(som){

if(!ok&&_liveSom===phien){_liveSom=null;clearTimeout(phien.henHuy);capNhatThanhGoi();}
return ok;
}
if(!ok&&phien.doiDuong&&handsFree)return doiDuongGoi(phien.pendingWake||wakeText);
if(!ok){


if(handsFree&&!readySeen)return _cuocGoiDaNoi?noiLaiHong(wakeText,lanThu):chuyenSangCoBan();
tatRanhTay();
}
return ok;
}
function tatLive(){_liveStartSeq++;try{if(window.JavisVoiceLive)window.JavisVoiceLive.stop();}catch(e){}}


window.JavisOrb={
setBackground:(n)=> runActions(turn.setBackground(n)),
setVoiceJobs:(n)=> datSoViecGiong(n),
};












let _soViecGiong=0,_mocViecGiong=0,_lanHoiTham=0,_hoiThamTimer=null;
const NHIP_HOI_THAM=[25000,60000,120000];
function datSoViecGiong(n){
const so=Math.max(0,parseInt(n,10)||0);
if(so===_soViecGiong)return;
const truoc=_soViecGiong;
_soViecGiong=so;
if(so > 0&&truoc===0){_mocViecGiong=Date.now();_lanHoiTham=0;}
if(so===0){_mocViecGiong=0;_lanHoiTham=0;}
}
function nhipHoiTham(){
return _lanHoiTham < NHIP_HOI_THAM.length?NHIP_HOI_THAM[_lanHoiTham]:180000;
}
function hoiThamViecNen(){
if(!_soViecGiong||!_mocViecGiong)return;
if(!handsFree||!voice.ttsEnabled)return;
if(!turn.canSpeakNow())return;
if(Date.now()- _mocViecGiong < nhipHoiTham())return;

const key=(Date.now()- _mocViecGiong)> 120000?"app.voice_cho_viec_lau":"app.voice_cho_viec";
const opts=String(window.t(key)||"").split("|").map(s=> s.trim()).filter(Boolean);
if(!opts.length)return;
_lanHoiTham++;
_mocViecGiong=Date.now();

voice.enqueueSpeak(opts[Math.floor(Math.random()*opts.length)],{uncounted:true});
}
_hoiThamTimer=setInterval(hoiThamViecNen,2000);




function connect(){



if(ws&&(ws.readyState===WebSocket.OPEN||ws.readyState===WebSocket.CONNECTING))return;
ws=new WebSocket(WS_URL);
_wsLastFrameAt=Date.now();_wsPingAt=0;


const dangMo=ws;
setTimeout(()=>{
if(dangMo===ws&&dangMo.readyState===WebSocket.CONNECTING){_ghiDut("connect_timeout",false,0);try{dangMo.close();}catch(e){}}
},WS_MO_MS);
ws.onopen=()=>{_wsMoLuc=Date.now();};

ws.onclose=(e)=>{
_ghiDut(e&&e.code,!!(e&&e.wasClean),_wsMoLuc);
if(!_wsMoLuc)_checkLoginAfterRefusal();
_wsMoLuc=0;
try{runActions(turn.wsDown());}catch(e2){}
baoDutMang(true);
setTimeout(connect,3000);
};
ws.onmessage=(e)=>{
_wsLastFrameAt=Date.now();_wsPingAt=0;
const data=JSON.parse(e.data);
if(data.type !=="pong")handleMessage(data);
};
}










const WS_IM_MS=30000,WS_PONG_MS=20000,WS_MO_MS=10000;
let _wsLastFrameAt=0,_wsPingAt=0;






let _wsMoLuc=0,_wsDut=[],_wsDutTu=0;
function _ghiDut(code,clean,moLuc){
const now=Date.now();
if(!_wsDutTu)_wsDutTu=now;
_wsDut.push({code:String(code==null?"":code),clean:!!clean,open_s:moLuc?(now - moLuc) / 1000:0,
at:now / 1000});
if(_wsDut.length > 10)_wsDut.shift();
}





let _loginCheckAt=0;
async function _checkLoginAfterRefusal(){
if(Date.now()- _loginCheckAt < 15000)return;
_loginCheckAt=Date.now();
const s=await _fetchAuthStatus(1,0);
if(!(s&&s.auth_required&&!s.authed))return;
baoDutMang(false);
await initAuthGate();
const err=document.getElementById("authErr");
if(err&&authOverlay&&authOverlay.classList.contains("open"))err.textContent=window.t("app.ws_login_lost");
}


window.addEventListener("javis:unauthorized",()=>{_checkLoginAfterRefusal();});
function _baoDutVeMayChu(){
if(!_wsDut.length)return;
const body={ua:navigator.userAgent,down_s:_wsDutTu?(Date.now()- _wsDutTu) / 1000:0,drops:_wsDut};
_wsDut=[];_wsDutTu=0;
try{
fetch("/diag/ws-drops",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})
.catch(()=>{});
}catch(e){}
}
function _dropDeadSocket(){
_ghiDut("ping",false,_wsMoLuc);
_wsMoLuc=0;
const cu=ws;
ws=null;
if(cu){
cu.onclose=null;cu.onmessage=null;
try{cu.close();}catch(e){}
}
try{runActions(turn.wsDown());}catch(e){}
baoDutMang(true);
connect();
}
function _checkSocket(){
if(!ws||ws.readyState !==WebSocket.OPEN||document.hidden)return;
const now=Date.now();
if(_wsPingAt){
if(now - _wsPingAt > WS_PONG_MS)_dropDeadSocket();
return;
}
if(now - _wsLastFrameAt < WS_IM_MS)return;
_pingNow();
}

function _pingNow(){
if(!ws||ws.readyState !==WebSocket.OPEN||_wsPingAt)return;
_wsPingAt=Date.now();
try{ws.send(JSON.stringify({action:"ping"}));}catch(e){_dropDeadSocket();}
}
setInterval(_checkSocket,5000);






let _hiddenAt=0;
let _daChao=false;
document.addEventListener("visibilitychange",()=>{
if(document.hidden){_hiddenAt=Date.now();adaptive.save("hidden");return;}
_resumeSauNgu(false);
});

window.addEventListener("pageshow",(e)=>{if(e.persisted)_resumeSauNgu(true);});
function _resumeSauNgu(force){


if(ws&&ws.readyState===WebSocket.OPEN&&_unackedOverdue()){_hiddenAt=0;_dropDeadSocket();return;}


if(!force&&(!_hiddenAt||Date.now()- _hiddenAt < 20000))return;
_hiddenAt=0;
const socketConSong=!!(ws&&ws.readyState===WebSocket.OPEN);
try{connect();}catch(e){}


if(savedSessionId&&(force||!socketConSong)){
try{openStoredSession(savedSessionId);}catch(e){}
}else if(savedSessionId){




_dongBoNeuLech();


_pingNow();
}
}




function _chuanTinSo(s){
return String(s||"").replace(/<!--[\s\S]*?-->/g,"").replace(/\s+/g," ").trim().slice(0,80);
}
async function _dongBoNeuLech(){
const sid=savedSessionId;
if(!sid||(turns[sid]&&turns[sid].running))return;
try{
const s=await(await fetch(`/sessions/${encodeURIComponent(sid)}?limit=1`)).json();
if(sid !==savedSessionId||!s||s.error||(turns[sid]&&turns[sid].running))return;
const m=(s.messages||[]).slice(-1)[0];
if(!m)return;
const c=convo.length?convo[convo.length - 1]:null;
const cungVai=!!c&&((m.role==="assistant")===(c.role==="javis"));
const chuSv=m.role==="user"?chuNguoiGo(m.content||""):(m.content||"");
if(!cungVai||_chuanTinSo(chuSv)!==_chuanTinSo(c.text))openStoredSession(sid);
}catch(e){}
}

function handleMessage(data){


if(data.type==="hello"){


if(_daChao)setTimeout(_dongBoNeuLech,300);
_baoDutVeMayChu();


if(_daChao){try{window.dispatchEvent(new CustomEvent("javis:team-event",{detail:{type:"team_resync"}}));}catch(e){}}

if(_daChao){try{if(window.JavisChatReactions&&savedSessionId)window.JavisChatReactions.refresh(savedSessionId);}catch(e){}}
_daChao=true;
adaptiveCapable=(data.capabilities||[]).includes("adaptive_voice_v1");
stopTag=data.stop_tag||null;
if(window.JavisRunning)window.JavisRunning.clear();
Object.keys(turns).forEach(sid=>{if(turns[sid])turns[sid].running=false;});
_luotDaDung={};

(data.running||[]).forEach(job=>{
const sid=job.session_id;
if(!sid)return;
const old=turns[sid]||{};
turns[sid]={
text:(job.text||old.text||""),
bubble:old.bubble||null,
spoke:!!old.spoke,
running:true,
};
setSessionRunning(sid,true);
});

_resendUnacked();


if(savedSessionId&&!(turns[savedSessionId]&&turns[savedSessionId].running))hideActivity();
syncActiveUI();
notifySessions();

try{if(window.JavisResume)window.JavisResume.fromHello(data.resumes||[],savedSessionId);}catch(e){}
runActions(turn.wsUp());
baoDutMang(false);
redrawRunningTurn();
if(adaptiveCapable)adaptiveOutbox.forEach(p=>ws.send(JSON.stringify(p.payload)));
guiTinDutMang();
return;
}
if(["voice_receipt","voice_commit_error"].includes(data.type)){adaptiveReceipt(data);return;}
if(data.type==='voice_busy'&&data.utterance_id){
const pending=adaptiveOutbox.get(data.utterance_id);
if(pending){

const retry=()=>{if(adaptiveOutbox.get(data.utterance_id)===pending&&!adaptiveCancelled.has(data.utterance_id)&&ws&&ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(pending.payload));};
if(performance.now()-pending.since<30000)setTimeout(retry,1000);
else if(!pending.retryButton&&pending.element){
const b=document.createElement('button');b.className='js-btn';b.type='button';b.textContent=window.t('app.adaptive_retry');b.onclick=()=>{pending.since=performance.now();retry();};pending.element.appendChild(b);pending.retryButton=b;
if(data.session_id===savedSessionId){delete turns[data.session_id];hideActivity();syncActiveUI();runActions(turn.turnDone());ghiChuThoang(window.t('app.adaptive_not_sent'));}
}
}
return;
}
if(["voice_busy","voice_answer_unavailable"].includes(data.type)){if(data.session_id===savedSessionId){ghiChuThoang(window.t('app.adaptive_received'));delete turns[data.session_id];syncActiveUI();runActions(turn.turnDone());}return;}
if(data.utterance_id&&(adaptiveCancelled.has(data.utterance_id)||(adaptiveCurrent.has(data.session_id)&&adaptiveCurrent.get(data.session_id)!==data.utterance_id))){
if(data.type==='turn_done'&&data.session_id===savedSessionId&&_tinChoLuot)guiTinCho();
return;
}
if(data.type==="chat_ack"){_onChatAck(data);return;}
if(data.type==="ui_action"){


try{if(window.JavisUiActions)window.JavisUiActions.handle(data);}catch(e){}
return;
}



const sid=data.session_id||null;
const isActive=!!sid&&sid===savedSessionId;







const KHUNG_LUOT=["status","tool_call","tool_result","stream","response","error","turn_done"];
const t=!sid?null
:(turns[sid]||(KHUNG_LUOT.includes(data.type)
?(turns[sid]={text:"",bubble:null,spoke:false,running:true})
:null));


if(sid&&_luotDaDung[sid]!=null&&data.type !=="turn_done"&&KHUNG_LUOT.includes(data.type)
&&t&&t.id&&t.id !==_luotDaDung[sid])delete _luotDaDung[sid];

if(data.type==="turn_saved"||data.type==="chat_reaction"){



try{if(window.JavisChatReactions)window.JavisChatReactions.onFrame(data,{bubble:t&&t.bubble});}catch(e){}


try{
if(data.type==="turn_saved"&&sid&&sid !==savedSessionId&&_phienCache.has(sid))_taiPhien(sid).catch(()=>{});
}catch(e){}
return;
}
if(data.type==="route"){



let _dong="";
try{if(window.JavisModelBar&&window.JavisModelBar.noteRoute)_dong=window.JavisModelBar.noteRoute(sid,data);}catch(e){}
if(isActive&&_dong)ghiDoiDuong(_dong);
return;
}
if(data.type==="external_message"){


if(isActive){
appendUserMessage(data.content||"",[],Date.now());
recordTurn("user",chuNguoiGo(data.content||""),null,null);
scrollBottom(true);
}
notifySessions();
return;
}
if(data.type==="push"){





const daGoi=goiDenTheoLich(data.content||"");
if(isActive){
const el=appendJavisMessage(data.content||"");
recordTurn("javis",data.content||"",null,null);


if(!daGoi)ringReminder(el,data.content||"");

if(el&&el.classList.contains("msg-nho")){scrollBottom();notifySessions();return;}

if(el&&data.message_id !=null&&window.JavisChatReactions&&window.JavisChatReactions.attach){
window.JavisChatReactions.attach(el,{sid:data.session_id,mid:data.message_id,sha:data.content_sha||"",
reaction:null,entry:null});
}
scrollBottom();



if(window.JavisResonance)data.content=window.JavisResonance.tach(data.content||"").clean;
if(voice.ttsEnabled){

const _doc=window.JavisViec?window.JavisViec.tach(data.content||"").clean:(data.content||"");
if(turn.canSpeakNow())voice.enqueueSpeak(_doc,{uncounted:true});
else turn.defer(_doc);
}
try{if(el)el.scrollIntoView({block:"nearest"});}catch(e){}
}



notifySessions();


try{if(window.JavisBackground)window.JavisBackground.refresh();}catch(e){}
return;
}
if(data.type==="steer_ack"||data.type==="steer_read"||data.type==="steer_turn"){

try{trangThaiBoSung(data);}catch(e){}

if(data.type==="steer_read"&&isActive&&t){try{moveTurnBelow(t);}catch(e){}}
return;
}
if(data.type==="session_read"){

try{window.dispatchEvent(new CustomEvent("javis:session-read",{detail:data}));}catch(e){}
return;
}
if(data.type==="agent_read"){

try{window.dispatchEvent(new CustomEvent("javis:agent-read",{detail:data}));}catch(e){}
return;
}
if(data.type==="team_message"||data.type==="team_state"||data.type==="team_replies"||data.type==="team_typing"||
data.type==="team_read"){


try{window.dispatchEvent(new CustomEvent("javis:team-event",{detail:data}));}catch(e){}
return;
}
if(data.type==="resonance_agents"){

try{window.dispatchEvent(new CustomEvent("javis:resonance-agents-changed"));}catch(e){}
return;
}
if(data.type==="brain_follow"){

if(isActive)veNhanBrain(data.brain_name||"",data.brain_ui||"");
return;
}
if(data.type==="inbox"){



try{
if(window.JavisInbox){
if(sid&&sid===savedSessionId)window.JavisInbox.docPhien(sid);
else window.JavisInbox.refresh();
}
}catch(e){}
try{if(window.JavisStar)window.JavisStar.moment("work");}catch(e){}
return;
}
if(data.type==="status"){
if(t)t.running=true;
setSessionRunning(sid,true);
if(isActive){runActions(turn.turnStart());showActivity(escapeHtml(data.content||""));syncActiveUI();}
}else if(data.type==="tool_call"){
if(t&&window.JavisSteps)t.buoc=window.JavisSteps.nhan(t.buoc,data);
emitTurnProgress(sid);
if(isActive){
runActions(turn.toolCall(data.tool||""));
veKhoiBuoc(t,true);


const _nhan=window.JavisSteps?window.JavisSteps.nhanDong(data):(data.content||"");

const _plan=(data.plan&&window.JavisSteps&&window.JavisSteps.planLine)?window.JavisSteps.planLine(t&&t.buoc):"";
showActivity(escapeHtml(_plan||_nhan));
}
}else if(data.type==="tool_result"){
if(t&&window.JavisSteps)t.buoc=window.JavisSteps.nhan(t.buoc,data);
emitTurnProgress(sid);
if(isActive){veKhoiBuoc(t,true);showActivity(Icons.msg("check",window.t("app.act_analyzing"),{cls:"ic-ok"}));}
}else if(data.type==="stream"){
if(!t)return;
t.text +=(data.content||"");
if(isActive){
petReact("viet");
if(!t.bubble){t.bubble=createStreamingBubble();showActivity(Icons.msg("pen-line",window.t("app.act_writing")));}
t.bubble.dataset.md=t.text;

if(dangTheoLoi()&&data.tts !==false&&!t.imLoa)batTheoLoi(t.bubble,t.text,null,false);
else henVeStream(t);





if(voice.ttsEnabled&&data.tts !==false){
docCum(cum.push(data.content||"",Date.now()),t);
batDongHoCum();
}
}
}else if(data.type==="response"){




if(t&&(t.limit||(t.errored&&!(t.text||"").trim()))&&!(data.content||"").trim()){
if(isActive){hideActivity();veKhoiBuoc(t,false);runActions(turn.turnDone());}
refreshUsage();
return;
}


const _gl=window.JavisLenh?window.JavisLenh.tachMucTieu(data.content||""):{clean:data.content||"",goal:null};
const{clean:askClean,ask}=window.JavisAsk.extract(_gl.clean);
try{
if(window.JavisLenh){
const _mk=_gl.goal||window.JavisLenh.tachMucTieu((t&&t.text)||"").goal;
window.JavisLenh.ghiNhan(sid,_mk,!!ask);
}
}catch(e){}
huyVeStream(t);
const finalText=askClean||(t&&t.text)||"";
const shownText=finalText||window.t("app.no_content");
if(t)t.text=shownText;
if(isActive){
hideActivity();
veKhoiBuoc(t,false);
let msgEl=t&&t.bubble;
if(!msgEl)msgEl=appendJavisMessage(shownText);
if(t&&t.bubble)msgEl.dataset.md=shownText;
if(dangTheoLoi()&&t&&finalText&&!t.imLoa){
batTheoLoi(msgEl,shownText,ask,false);
}else{
if(t&&t.bubble)msgEl.querySelector(".bubble").innerHTML=markdownToHtml(shownText,undefined,msgEl.dataset.anhV);
if(ask)window.JavisAsk.render(msgEl,ask,true);
}
_renderCtxLine(msgEl,data);




let _ghi=finalText;
if(data.background){
const _v={kind:"voice",status:"giao",title:String(data.background).slice(0,160)};
if(window.JavisViec)window.JavisViec.ve(msgEl,_v);
_ghi=finalText + "\n\n<!-- JAVIS_VIEC: " + JSON.stringify(_v)+ " -->";
}
if(finalText.trim())recordTurn("javis",_ghi,null,ask,t&&t.buoc);

try{
if(window.JavisChatReactions)window.JavisChatReactions.expect(sid,msgEl,finalText.trim()?convo[convo.length - 1]:null);
}catch(e){}


if(finalText.trim())petReact("xong");


try{if(finalText.trim()&&t&&((t.buoc&&t.buoc.so)||0)>=3&&window.JavisStar)window.JavisStar.moment("work");}catch(e){}

try{if(window.JavisPlanLimit)window.JavisPlanLimit.refresh();}catch(e){}


if(voice.ttsEnabled&&t&&data.tts !==false){
docCum(cum.flush(),t);



if(!t.spoke&&finalText){voice.speak(finalText);t.spoke=true;}
}else cum.reset();
maybeAutoLearn();
}
refreshUsage();
}else if(data.type==="error"){
if(t&&data.limit)t.limit=data.limit;
if(t)t.errored=true;
try{if(window.JavisLenh)window.JavisLenh.baoLoi(sid);}catch(e){}
if(isActive){
hideActivity();
veKhoiBuoc(t,false);
const errEl=appendJavisError(data.content);
runActions(turn.turnDone());
if(data.limit){


recordTurn("javis",data.content||"",null,null);
try{if(window.JavisResume)window.JavisResume.attach(errEl,sid,data.limit);}catch(e){}
}
}
}else if(data.type==="resume"){


try{
if(window.JavisResume&&data.reason==="partial"&&isActive){
const _dos=chatArea.querySelectorAll(".msg-javis");
const _cuoi=(t&&t.bubble)||_dos[_dos.length - 1];
if(_cuoi)window.JavisResume.attach(_cuoi,sid,{engine:data.engine||""});
}
}catch(e){}
try{if(window.JavisResume)window.JavisResume.onFrame(data);}catch(e){}
}else if(data.type==="reroute"){



if(t){t.text="";t.limit=null;t.errored=false;t.spoke=false;}
if(isActive){
huyVeStream(t);
if(t&&t.bubble){try{t.bubble.remove();}catch(e){}t.bubble=null;}
cum.reset();
ghiDoiDuong(data.content||"");
showActivity(escapeHtml(data.content||""));
}
}else if(data.type==="wf_event"){


try{if(window.JavisWorkspace)window.JavisWorkspace.onWfEvent(data);}catch(e){}
}else if(data.type==="user_text"){
if(data.voice_turn_id&&(!t||String(t.id)!==String(data.voice_turn_id)))return;









if(data.bo_qua){
if(isActive&&goTinNguoiDungCuoi(data.raw||""))ghiChuThoang(window.t("app.tap_am_bo_qua"));
}else if(isActive)capNhatTinNguoiDung(data.text||"",data.raw||"");
}else if(data.type==="system"){
if(isActive)appendJavisMessage(data.content);
}else if(data.type==="turn_done"){



const _idDung=_luotDaDung[sid];
if(_idDung !=null){
delete _luotDaDung[sid];
if(t&&t.id&&t.id !==_idDung)return;
}
try{if(window.JavisResume)window.JavisResume.turnDone(sid);}catch(e){}


try{if(window.JavisWorkspace)window.JavisWorkspace.onTurnDone(sid);}catch(e){}
if(t)t.running=false;
setSessionRunning(sid,false);




if(isActive){hideActivity();veKhoiBuoc(t,false);syncActiveUI();runActions(turn.turnDone());cum.reset();}

try{if(window.JavisChatReactions)window.JavisChatReactions.turnDone(sid);}catch(e){}
if(sid)delete turns[sid];
if(isActive&&_tinChoLuot)guiTinCho();
if(isActive)guiCauChoLuot();


try{if(window.JavisFetchGop&&window.JavisFetchGop.forget)window.JavisFetchGop.forget();}catch(e){}
notifySessions();


try{if(window.JavisBackground)window.JavisBackground.refresh();}catch(e){}


try{if(window.JavisLenh)window.JavisLenh.hetLuot(sid);}catch(e){}

try{
if(isActive&&chatSuggest&&!handsFreeActive()&&convo.length&&convo[convo.length - 1].role==="javis"){
const _want=sid;
chatSuggest.request(convo.slice(-6).map(m=>({role:m.role==="user"?"user":"assistant",text:m.text})))
.then(()=>{if(savedSessionId !==_want)dropSuggest();});
}
}catch(e){}
}
}






let _choTaiLen=null;

let _pinWait=null;
let _sendEpoch=0;














let _tinChoLuot=null,_tinChoTimer=null;
let _tinChoOpts=null;
function datTinCho(text,opts){
_tinChoOpts=opts;
_tinChoLuot=String(text||"");
clearTimeout(_tinChoTimer);
_tinChoTimer=setTimeout(guiTinCho,5000);


try{nhapGiong(_tinChoLuot);}catch(e){}
}
function guiTinCho(){
clearTimeout(_tinChoTimer);_tinChoTimer=null;
const t=_tinChoLuot;_tinChoLuot=null;

try{if(savedSessionId)delete _luotDaDung[savedSessionId];}catch(e){}
const opts=_tinChoOpts;_tinChoOpts=null;
if(t)sendMessage(t,opts);
}




let _cauChoLuot=[],_cauChoOpts=null;
function xepCauChoLuot(text,opts){
const t=String(text||"").trim();
if(t)_cauChoLuot.push(t);
if(opts)_cauChoOpts=opts;
try{nhapGiong(_cauChoLuot.join(" "));}catch(e){}
}
function guiCauChoLuot(){
if(!_cauChoLuot.length||!handsFree)return;
const sid=savedSessionId;
if(sid&&turns[sid]&&turns[sid].running)return;
if(voice.isSpeaking()||voice.isPaused()||(voice.speechQueue&&voice.speechQueue.length))return;
const t=_cauChoLuot.join(" "),opts=_cauChoOpts;
_cauChoLuot=[];_cauChoOpts=null;
sendMessage(t,opts||undefined);
}


let _luotDaDung={},_luotSeq=0;







let _dutMangTimer=null,_dangBaoDutMang=false;
function baoDutMang(dut){
if(dut){
if(_dutMangTimer||_dangBaoDutMang)return;
_dutMangTimer=setTimeout(()=>{
_dutMangTimer=null;
if(!ws||ws.readyState !==WebSocket.OPEN){_dangBaoDutMang=true;showActivity(Icons.warn(window.t("app.ws_mat_ket_noi")));}
},2500);
return;
}
clearTimeout(_dutMangTimer);_dutMangTimer=null;

if(_dangBaoDutMang){_dangBaoDutMang=false;hideActivity();}
}












const CHO_NOI_LAI_MS=25000;
let _tinDutMang=[],_tinDutMangTimer=null;
function giuTinKhiDutMang(msg){
const t=String(msg||"").trim();
if(!t)return;
if(_tinDutMang.length >=5)_tinDutMang.shift();
_tinDutMang.push(t);
chatInput.value="";chatInput.style.height="auto";
clearTimeout(_dutMangTimer);_dutMangTimer=null;
_dangBaoDutMang=true;
showActivity(Icons.warn(window.t("app.ws_giu_tin")));
clearTimeout(_tinDutMangTimer);
_tinDutMangTimer=setTimeout(traTinDutMang,CHO_NOI_LAI_MS);
}


function guiTinDutMang(){
clearTimeout(_tinDutMangTimer);_tinDutMangTimer=null;
const ds=_tinDutMang;_tinDutMang=[];
if(!ds.length)return;
hideActivity();
const epoch=_sendEpoch;
ds.forEach((t,i)=> setTimeout(()=>{if(epoch===_sendEpoch)sendMessage(t);},i*150));
}

function traTinDutMang(){
clearTimeout(_tinDutMangTimer);_tinDutMangTimer=null;
const ds=_tinDutMang;_tinDutMang=[];
if(!ds.length)return;
const con=chatInput.value.trim();
chatInput.value=ds.concat(con?[con]:[]).join("\n");
chatInput.style.height="auto";
chatInput.style.height=Math.min(chatInput.scrollHeight,200)+ "px";
showActivity(Icons.warn(window.t("app.ws_tra_tin")));
}









const ACK_WAIT_MS=15000,UNACKED_TTL_MS=30*60*1000;


const MAX_RESENDS=3;
function _saveUnacked(){
try{
if(_unacked.length)localStorage.setItem(UNACKED_KEY,JSON.stringify(_unacked.slice(-10)));
else localStorage.removeItem(UNACKED_KEY);
}catch(e){}
}
function _trackUnacked(sid,msg,atts,payload){
_unacked.push({id:payload.client_msg_id,sid,msg,atts,payload,at:Date.now(),sentAt:0});
if(_unacked.length > 10)_unacked.shift();
_saveUnacked();
}
function _dropUnacked(id){
const n=_unacked.length;
_unacked=_unacked.filter(u=> u.id !==id);
if(_unacked.length !==n)_saveUnacked();
}
function _sendUnacked(u){
u.sentAt=Date.now();
u.tries=(u.tries||0)+ 1;
_saveUnacked();
const sock=ws;
try{sock.send(JSON.stringify(u.payload));}catch(e){}
setTimeout(()=>{
if(!_unacked.some(x=> x.id===u.id))return;

if(sock===ws&&ws.readyState===WebSocket.OPEN&&!document.hidden)_dropDeadSocket();
},ACK_WAIT_MS);
}

function _unackedOverdue(){
const now=Date.now();
return _unacked.some(u=> u.sentAt&&now - u.sentAt > ACK_WAIT_MS);
}


function _resendUnacked(){
if(!_unacked.length||!(ws&&ws.readyState===WebSocket.OPEN))return;
const now=Date.now();
const stale=_unacked.filter(u=> now - u.at > UNACKED_TTL_MS);
if(stale.length){
_unacked=_unacked.filter(u=> now - u.at <=UNACKED_TTL_MS);
_saveUnacked();
const mine=stale.filter(u=> u.sid===savedSessionId).map(u=> u.msg);
if(mine.length&&!chatInput.value.trim()){
chatInput.value=mine.join("\n");
ghiChuThoang(window.t("app.ws_tra_tin"));
}
}
const failed=_unacked.filter(u=> u.tries >=MAX_RESENDS);
if(failed.length){
_unacked=_unacked.filter(u=> !(u.tries >=MAX_RESENDS));
_saveUnacked();
const mine=failed.filter(u=> u.sid===savedSessionId).map(u=> u.msg);
if(mine.length&&!chatInput.value.trim())chatInput.value=mine.join("\n");
if(mine.length)ghiChuThoang(window.t("app.ws_tin_loi"));
}
_unacked.forEach(u=>{
if(!(turns[u.sid]&&turns[u.sid].running)){
turns[u.sid]={text:"",bubble:null,spoke:false,running:true,
id:Number(u.payload.voice_turn_id)||++_luotSeq};
}
setSessionRunning(u.sid,true);
_sendUnacked(u);
});
}
function _onChatAck(d){
_dropUnacked(d.client_msg_id);
if(!d.dup||d.running)return;


const sid=d.session_id;
if(!sid||!(turns[sid]&&turns[sid].running))return;
handleMessage({type:"turn_done",session_id:sid});
if(sid===savedSessionId)openStoredSession(sid);
}


function _drawUnacked(id,ds){
const recent=(ds||[]).slice(-6).filter(m=> m.role==="user").map(m=> _chuanTinSo(chuNguoiGo(m.content||"")));
_unacked.forEach(u=>{
if(u.sid !==id||recent.includes(_chuanTinSo(u.msg)))return;
appendUserMessage(u.msg,u.atts||[],u.at);
convo.push({role:"user",text:u.msg,atts:u.atts||[],ts:u.at});
});
}




const _gocCongSu={};




function sendMessage(text,opts){
if(window.JavisWorkspace&&!window.JavisWorkspace.canSend())return;
try{dropSuggest();}catch(e){}
let msg=(text||chatInput.value).trim();




const _slash=(opts&&opts.prefix)?{type:"prefix",prefix:opts.prefix,message:msg}
:(window.JavisSlash&&msg)?window.JavisSlash.route(msg):{type:"passthrough"};
if(_slash.type==="system"){


chatInput.value="";chatInput.style.height="auto";
if(window.JavisLenh)window.JavisLenh.chay(_slash.cmd,_slash.arg);
return;
}
if(_slash.type==="agent"||_slash.type==="workflow"){
if(!window.JavisWorkspace)return;




const goc=savedSessionId;
window.JavisWorkspace.openCommand(_slash.type,_slash.slug).then(function(opened){
if(!opened)return;
if(goc&&savedSessionId&&savedSessionId !==goc)_gocCongSu[savedSessionId]=goc;
chatInput.value=_slash.message||"";
if(_slash.message)sendMessage(_slash.message);
else chatInput.focus();
});
return;
}
if(_slash.type==="session"){
chatInput.value="";chatInput.style.height="auto";
if(_slash.cmd==="stop"){try{stopCurrent();}catch(e){}}
else{try{newChat();}catch(e){}}
return;
}
if(!ws||ws.readyState !==WebSocket.OPEN){if(opts&&opts.adaptive){chatInput.value=msg;ghiChuThoang(window.t("app.ws_mat_ket_noi"));return;}giuTinKhiDutMang(msg);return;}





const dangTai=pendingAttachments.filter(a=> a.uploading);
if(dangTai.length){
if(!_choTaiLen){
showActivity(escapeHtml(window.t("app.att_wait_send")));
const epoch=_sendEpoch;
_choTaiLen=Promise.all(dangTai.map(a=> a.xong||Promise.resolve())).then(()=>{
if(epoch !==_sendEpoch)return;
_choTaiLen=null;
const _t=savedSessionId&&turns[savedSessionId];
if(!(_t&&_t.running))hideActivity();
sendMessage(text,opts);
});
}
return;
}


if(pendingAttachments.some(a=> !a.uploading&&!a.path)){
attachNote=window.t("app.att_failed_send");
renderChips();
return;
}
const atts=pendingAttachments.filter(a=> a.path);
if(!msg&&atts.length===0)return;


if(_quote&&window.JavisQuote&&_slash.type==="passthrough"&&!(opts&&opts.adaptive)){
msg=window.JavisQuote.ghep(_quote.text,msg);
_quote=null;
renderChips();
}
if(!savedSessionId){
savedSessionId=newSid();


try{if(window.JavisProjects)window.JavisProjects.claim(savedSessionId);}catch(e){}

try{if(window.JavisModelBar)window.JavisModelBar.claimPending(savedSessionId);}catch(e){}

try{if(window.JavisPinnedFolder)_pinWait=window.JavisPinnedFolder.claimPending(savedSessionId);}catch(e){}


try{
if(window.JavisGithubRepos){
const _sidNew=savedSessionId;
_pinWait=(_pinWait||Promise.resolve()).then(()=> window.JavisGithubRepos.claimPending(_sidNew),()=> window.JavisGithubRepos.claimPending(_sidNew));
}
}catch(e){}
}
const sid=savedSessionId;





if((turns[sid]&&turns[sid].running)||(opts&&opts.adaptive&&_luotDaDung[sid]!=null)){



if(window.JavisLenh&&window.JavisLenh.dangCoMucTieu()&&!(_tuGiong||handsFree)){
chatInput.value="";chatInput.style.height="auto";
stopCurrent();
datTinCho(msg,opts);
return;
}


if(!(_tuGiong||handsFree)){guiBoSung(msg,atts);return;}



if(handsFree){xepCauChoLuot(msg,opts);return;}
stopCurrent();
datTinCho(msg,opts);
return;
}



if(document.body.classList.contains("brain-max")){
try{document.getElementById("brainMaxBtn").click();}catch(e){}
}
voice.stopSpeaking();
cum.reset();
ketThucTheoLoi(false);
voice.resetSpokenWords();
nhapGiong("");


if(voiceMode==="live"&&!atts.length&&window.JavisVoiceLive&&window.JavisVoiceLive.isOn()){
chatInput.value="";chatInput.style.height="auto";
appendUserMessage(msg,[]);
recordTurn("user",msg,[]);
window.JavisVoiceLive.sendText(msg);
return;
}




if(voiceMode==="live"&&atts.length&&_slash.type==="passthrough"
&&window.JavisVoiceLive&&window.JavisVoiceLive.isOn()&&window.JavisVoiceLive.ask){
const liveMsg=boiNguCanh(tinDocFile(atts,msg),true);
if(window.JavisVoiceLive.ask(liveMsg,msg,atts.map(a=> a.name))){
chatInput.value="";chatInput.style.height="auto";
appendUserMessage(msg,atts);
recordTurn("user",msg,atts.map(a=>({name:a.name,kind:a.kind,url:a.url||""})));
clearAttachments();
return;
}
}
window.JavisAsk.freezeAll();

const _goalRound=(_slash.type==="prefix"&&window.JavisLenh&&window.JavisLenh.docVong)
?window.JavisLenh.docVong(_slash.prefix):null;
const userElement=_goalRound?appendGoalRound(_goalRound,true):appendUserMessage(msg,atts);


try{
if(window.JavisLenh){
if(_slash.type==="prefix")window.JavisLenh.daGui(sid,opts);
else window.JavisLenh.chenNgang(sid);
}
}catch(e){}


recordTurn("user",msg,atts.map(a=>({name:a.name,kind:a.kind,url:a.url||""})));
if(_goalRound){convo[convo.length - 1].goalRound=_goalRound;persistSession();}


const _isSkill=_slash.type==="skill";



const _isPrefix=_slash.type==="prefix";
const _than=_isPrefix?_slash.prefix + _slash.message:msg;
let outMsg=_isSkill?_slash.message:_than;
if(atts.length){
const lines=atts.map(a=> `- ${a.path}`).join("\n");
const src=(atts.find(a=> a.sources)||{}).sources||"",attDir=(atts.find(a=> a.attachments)||{}).attachments||"";
if(_isSkill){

outMsg=`[File đính kèm (đường dẫn), Sources="${src}", Attachments="${attDir}":\n${lines}]\n\n${_slash.message}`;
}else{
outMsg=tinDocFile(atts,_than);
}
}







outMsg=boiNguCanh(outMsg,_tuGiong||handsFree);

chatInput.value="";chatInput.style.height="auto";
clearAttachments();
turns[sid]={text:"",bubble:null,spoke:false,running:true,id:++_luotSeq};
setSessionRunning(sid,true);
runActions(turn.turnStart());
showActivity(window.t("app.act_thinking"));
syncActiveUI();

try{if(window.JavisModelBar)window.JavisModelBar.noteStamped(sid);}catch(e){}






const _goc=_gocCongSu[sid]||"";
delete _gocCongSu[sid];
const adaptiveMeta=adaptiveCapable&&opts&&opts.adaptive;
const payload={message:outMsg,voice_text:adaptiveMeta?msg:undefined,brain:currentBrainPath(),session_id:sid,
voice:_tuGiong||handsFree,origin_chat:_goc,
voice_input:_tuGiong,voice_turn_id:String(turns[sid].id),
wf_run:!!(opts&&opts.wfRun),...(adaptiveMeta||{})};
if(adaptiveMeta){adaptiveCurrent.set(sid,adaptiveMeta.utterance_id);adaptiveOutbox.set(adaptiveMeta.utterance_id,{payload,element:userElement,since:performance.now()});}


let _held=null;
if(!adaptiveMeta){
payload.client_msg_id=newSid();
_trackUnacked(sid,msg,atts.map(a=>({name:a.name,kind:a.kind,url:a.url||""})),payload);
_held=_unacked[_unacked.length - 1];
}
const _send=()=>{
if(!ws||ws.readyState !==WebSocket.OPEN){


if(_held)_dropUnacked(_held.id);
if(turns[sid])turns[sid].running=false;
setSessionRunning(sid,false);hideActivity();syncActiveUI();
chatInput.value=msg;
ghiChuThoang(window.t("app.ws_mat_ket_noi"));
return;
}
if(_held){_sendUnacked(_held);return;}
try{ws.send(JSON.stringify(payload));}catch(e){}
};
const _w=_pinWait;_pinWait=null;
if(_w)_w.then(_send,_send);else _send();
_tuGiong=false;
}


function tinDocFile(atts,than){
const lines=atts.map(a=> `- ${a.path}`).join("\n");
const src=(atts.find(a=> a.sources)||{}).sources||"",attDir=(atts.find(a=> a.attachments)||{}).attachments||"";
const ctx=
`[File đính kèm để ĐỌC (đường dẫn):\n${lines}\n` +
`Mặc định: chỉ đọc file rồi trả lời, KHÔNG tự lưu đi đâu.\n` +
`CHỈ khi user yêu cầu rõ (vd "lưu vào source", "ingest", "ghi vào second brain") thì mới: ` +
`chuyển thành .md (ảnh thì đọc hiểu + mô tả) lưu vào Sources="${src}" (ảnh gốc chuyển vào Attachments="${attDir}"), kèm frontmatter source.]`;
return than
?`${ctx}\n\n${than}`
:`${ctx}\n\nHãy đọc (các) file trên và phản hồi / tóm tắt nội dung chính.`;
}


function boiNguCanh(outMsg,voice){
try{
const ctxUi=window.JavisUiContext?window.JavisUiContext.build({
page:nguCanhTrang(),selection:nguCanhChon(),interruptedAt:_ngatLoiTai,voice:voice,
}):"";
if(ctxUi)outMsg=`${ctxUi}\n\n${outMsg}`;
}catch(e){}
_ngatLoiTai="";
if(pinnedNote){
outMsg=`[FILE ĐANG MỞ trong trình sửa của Javis: ${pinnedNote.abs}\n`
+ `Đây là file người dùng ĐANG LÀM VIỆC TRÊN ĐÓ - coi như đầu vào của cuộc trò chuyện này. `
+ `Đọc nó trước khi trả lời. Khi được yêu cầu sửa/viết thêm/dọn lại mà không nói rõ file nào `
+ `thì ghi thẳng vào chính file này.]\n\n${outMsg}`;
}
return outMsg;
}


function nguCanhTrang(){
try{return(window.Alpine&&Alpine.store("nav")&&Alpine.store("nav").active)||"";}catch(e){return "";}
}
function nguCanhChon(){
try{
const sel=window.getSelection?window.getSelection():null;
if(!sel||sel.isCollapsed)return "";
const node=sel.anchorNode&&(sel.anchorNode.nodeType===1?sel.anchorNode:sel.anchorNode.parentElement);
if(node&&node.closest&&node.closest("#chatInput, .chat-input, .msg-user"))return "";
return String(sel.toString()||"").trim();
}catch(e){return "";}
}

window.JavisSend=sendMessage;



window.JavisChatApi={
note:appendLenhReply,
sid:()=> savedSessionId,
brain:()=> currentBrainPath(),
send:sendMessage,
lastUserText:lastUserText,
dangChay:(sid)=> !!(sid&&turns[sid]&&turns[sid].running),
sach:chuNguoiGo,
};

window.JavisWsSend=function(obj){
if(!ws||ws.readyState !==WebSocket.OPEN)return false;
try{ws.send(JSON.stringify(obj));return true;}catch(e){return false;}
};




function persistSession(){
try{
localStorage.setItem(SESSION_KEY,JSON.stringify({
convo:convo.slice(-200),
sessionId:savedSessionId,


brain:(typeof currentBrainPath==="function"?currentBrainPath():""),



tinCu:(_tinCu&&convo.length <=200)?_tinCu:null,
savedAt:Date.now(),
}));
}catch(e){}
}




function capNhatTinNguoiDung(text,raw){
if(!text||!text.trim())return;
const lastUser=[...convo].reverse().find(m=> m.role==="user");
if(raw&&(!lastUser||lastUser.text.trim()!==raw.trim()))return;
const nodes=chatArea.querySelectorAll(".msg-user:not(.msg-nhap-giong)");
const div=nodes[nodes.length - 1];
if(div){
div.dataset.text=text;
const u=div.querySelector(".utext");
if(u)u.textContent=text;
}
for(let i=convo.length - 1;i >=0;i--){
if(convo[i].role==="user"){convo[i].text=text;break;}
}
persistSession();
}



function goTinNguoiDungCuoi(raw){
const lastUser=[...convo].reverse().find(m=> m.role==="user");
if(raw&&(!lastUser||lastUser.text.trim()!==raw.trim()))return false;
const nodes=chatArea.querySelectorAll(".msg-user:not(.msg-nhap-giong)");
const div=nodes[nodes.length - 1];
if(div&&div.parentNode)div.parentNode.removeChild(div);
for(let i=convo.length - 1;i >=0;i--){
if(convo[i].role==="user"){convo.splice(i,1);break;}
}
persistSession();
return true;
}



const GHI_CHU_MS=6000;
function ghiChuThoang(text){
if(!text)return;
const el=document.createElement("div");
el.className="msg msg-ghichu";
el.textContent=text;
chatAppend(el);
scrollBottom();
setTimeout(()=>{if(el.parentNode)el.parentNode.removeChild(el);},GHI_CHU_MS);
}


function ghiDoiDuong(text){
if(!text)return;
const el=document.createElement("div");
el.className="msg msg-ghichu msg-doiduong";
el.textContent=text;
chatAppend(el);
scrollBottom();
}
function recordTurn(role,text,atts,ask,buoc){
convo.push({role,text:text||"",atts:atts||[],ask:ask||null,ts:Date.now(),


buoc:(buoc&&window.JavisSteps&&window.JavisSteps.tomTat(buoc).hien)
?buoc:undefined});
if(convo.length > 200)convo=convo.slice(-200);
persistSession();
}
function restoreSession(){
let s=null;
try{s=JSON.parse(localStorage.getItem(SESSION_KEY)||"null");}catch(e){}
if(!s)return;
convo=Array.isArray(s.convo)?s.convo:[];
savedSessionId=s.sessionId||null;




if(savedSessionId&&s.brain)_lastBrain=s.brain;

const _traLoi=[];
_dangDungLoat=true;
try{convo.forEach((t,i)=>{

if(t.role==="user"){
if(t.goalRound&&window.JavisLenh&&window.JavisLenh.vongHtml){appendGoalRound(t.goalRound,false);return;}
appendUserMessage(t.text,t.atts||[],t.ts||0);return;
}


if(t.buoc&&window.JavisSteps&&window.JavisSteps.tomTat(t.buoc).hien)
chatAppend(window.JavisSteps.ve(null,t.buoc,false));
const el=appendJavisMessage(t.text,t.ts||0,t.brain||s.brain);
_traLoi.push({el,entry:t});

try{
if(t.mid !=null&&window.JavisChatReactions&&!el.classList.contains("msg-nho"))window.JavisChatReactions.attach(el,{sid:savedSessionId,mid:t.mid,
sha:t.sha||"",brain:t.brain||s.brain,reaction:t.reaction||null,entry:t});
}catch(e){}
if(t.pinned&&t.mid !=null)datGhim(el,true);

if(t.ask)window.JavisAsk.render(el,t.ask,i===convo.length - 1);
});}finally{_dangDungLoat=false;}

try{if(window.JavisChatReactions&&savedSessionId)window.JavisChatReactions.refresh(savedSessionId,_traLoi);}catch(e){}
if(convo.length){scrollBottom(true);ghimDay(sessionOpenSeq);}


_tinCu=(s.tinCu&&savedSessionId)?{...s.tinCu,sid:savedSessionId,dangTai:false}:null;
datMoiTinCu();

try{if(window.JavisResume&&savedSessionId)window.JavisResume.renderFor(savedSessionId);}catch(e){}
notifySessions();
syncActiveUI();
}






const TIN_MOI_LUOT=30;

let _tinCu=null;
let _moiTinCu=null,_quanSatMoi=null;



function veTinDaLuu(m,brainCua,sidCua){
const ts=m.ts?Math.round(m.ts*1000):0;


if(m.role==="user"){



const _sach=chuNguoiGo(m.content||"");
const _vongCu=window.JavisLenh&&window.JavisLenh.docVong?window.JavisLenh.docVong(m.content||""):null;
if(_vongCu){appendGoalRound(_vongCu,false);return{role:"user",text:_sach,atts:[],ts,goalRound:_vongCu};}
const _atts=docDinhKem(m.content||"");

const el=appendUserMessage(_sach,_atts,ts,nguonGate(m.content||""));
if(m.voice_metadata&&m.voice_metadata.response_policy==='ack_only'&&!m.voice_metadata.answer_requested)renderVoiceReceipt(el,{...m.voice_metadata,session_id:savedSessionId});
return{role:"user",text:_sach,atts:_atts,ts,voice_metadata:m.voice_metadata};
}



if(m.role==="assistant"){
const el=appendJavisMessage(m.content||"",ts,brainCua);

const entry={role:"javis",text:m.content||"",atts:[],ts,brain:brainCua,
mid:m.id,sha:m.content_sha||"",reaction:m.reaction||null};
entry.pinned=!!m.pinned;
try{
if(window.JavisChatReactions&&!el.classList.contains("msg-nho"))window.JavisChatReactions.attach(el,{sid:sidCua,mid:m.id,sha:m.content_sha||"",
brain:brainCua,reaction:m.reaction||null,entry});
}catch(e){}
if(m.pinned)datGhim(el,true);
return entry;
}
return null;
}









function ghimDay(ticket,ms){
const het=Date.now()+(ms||700);
let thoi=false;
const nhaTay=()=>{thoi=true;};
chatArea.addEventListener("wheel",nhaTay,{passive:true});
chatArea.addEventListener("touchmove",nhaTay,{passive:true});
const go=()=>{
chatArea.removeEventListener("wheel",nhaTay);
chatArea.removeEventListener("touchmove",nhaTay);
};
const nhip=()=>{
if(thoi||ticket !==sessionOpenSeq){go();return;}
scrollBottom(true);
if(Date.now()< het)requestAnimationFrame(nhip);else go();
};
requestAnimationFrame(nhip);
}




function dauKhungChat(){
return chatArea.querySelector(".msg");
}

function goMoiTinCu(){
if(_quanSatMoi){try{_quanSatMoi.disconnect();}catch(e){}_quanSatMoi=null;}
if(_moiTinCu&&_moiTinCu.parentNode)_moiTinCu.parentNode.removeChild(_moiTinCu);
_moiTinCu=null;
}




function datMoiTinCu(){
goMoiTinCu();
if(!_tinCu||!_tinCu.con)return;
const d=document.createElement("div");
d.className="older-seed";
d.innerHTML=`<button type="button" class="older-btn">${escapeHtml(window.t("app.older_load"))}</button>`;
d.querySelector(".older-btn").onclick=()=> taiTinCu();
chatArea.insertBefore(d,dauKhungChat());
_moiTinCu=d;
if(typeof IntersectionObserver !=="function")return;
_quanSatMoi=new IntersectionObserver((mucs)=>{
if(mucs.some(m=> m.isIntersecting))taiTinCu();
},{root:chatArea,rootMargin:"240px 0px 0px 0px"});
_quanSatMoi.observe(d);
}

async function taiTinCu(){
const st=_tinCu;
if(!st||!st.con||st.dangTai)return;
st.dangTai=true;
const nut=_moiTinCu&&_moiTinCu.querySelector(".older-btn");
if(nut){nut.disabled=true;nut.textContent=window.t("app.older_loading");}
try{
const u=`/sessions/${encodeURIComponent(st.sid)}/messages?limit=${TIN_MOI_LUOT}&tools=0` +
`&before_ts=${encodeURIComponent(st.ts)}&before_id=${encodeURIComponent(st.id)}`;
const d=await(await fetch(u)).json();

if(!_tinCu||_tinCu !==st||st.sid !==savedSessionId||!d||d.error)return;
const ds=d.messages||[];
if(!ds.length){st.con=false;goMoiTinCu();return;}


const cachDay=chatArea.scrollHeight - chatArea.scrollTop;
_dangChenCu=true;
_neoChenCu=_moiTinCu?_moiTinCu.nextSibling:dauKhungChat();
const them=[];
ngoaiAlpine(()=> ds.forEach(m=>{const t=veTinDaLuu(m,st.brain,st.sid);if(t)them.push(t);}));
_neoChenCu=null;_dangChenCu=false;
convo=them.concat(convo);
st.ts=ds[0].ts;st.id=ds[0].id;st.con=!!d.has_more;





datMoiTinCu();
chatArea.scrollTop=chatArea.scrollHeight - cachDay;
persistSession();
}catch(e){
if(nut){nut.disabled=false;nut.textContent=window.t("app.older_load");}
}finally{st.dangTai=false;_dangChenCu=false;_neoChenCu=null;}
}




let sessionOpenSeq=0;









const _PHIEN_CACHE_MAX=50;
const _PHIEN_CACHE_TTL=7*24*3600*1000;
const _PREFETCH_TUOI=15*1000;
const _WARM_MAX=8;
const _WARM_FRESH_MS=10*60*1000;
const _phienCache=new Map();
const _phienDangTai=new Map();
let _phienMoLuc=null;


let _keptChatsLoading=null;
try{
if(window.JavisChatCache)_keptChatsLoading=window.JavisChatCache.all().then((ds)=>{
for(let i=Math.min(ds.length,_PHIEN_CACHE_MAX)- 1;i >=0;i--){
if(!_phienCache.has(ds[i].id))_phienCache.set(ds[i].id,{sess:ds[i].sess,at:ds[i].at});
}
}).catch(()=>{}).finally(()=>{_keptChatsLoading=null;});
}catch(e){}


function _urlPhien(id){return `/sessions/${encodeURIComponent(id)}?limit=${TIN_MOI_LUOT}&tools=0`;}
function _ghiCachePhien(id,sess){
if(!id||!sess||sess.error)return;
const at=Date.now();
_phienCache.delete(id);
_phienCache.set(id,{sess,at});
while(_phienCache.size > _PHIEN_CACHE_MAX)_phienCache.delete(_phienCache.keys().next().value);
try{if(window.JavisChatCache)window.JavisChatCache.put(id,sess,at);}catch(e){}
}
function _docCachePhien(id){
const e=_phienCache.get(id);
if(!e)return null;
if(Date.now()- e.at > _PHIEN_CACHE_TTL){_phienCache.delete(id);return null;}
return e;
}

function _vanTayPhien(sess){
const ds=(sess&&sess.messages)||[];
return[sess&&sess.brain,sess&&sess.has_more?1:0,ds.length].concat(ds.map(m=>
`${m.id}:${m.content_sha||(m.content||"").length}:${m.reaction?JSON.stringify(m.reaction):""}:${m.pinned?1:0}`)).join("|");
}
function _taiPhien(id){



const STALE_MS=10*1000;
const cur=_phienDangTai.get(id);
if(cur&&Date.now()-(cur.at||0)< STALE_MS)return cur;
const p=fetch(_urlPhien(id)).then(r=> r.json()).then(sess=>{
if(sess&&!sess.error)_ghiCachePhien(id,sess);
return sess;
}).finally(()=>{if(_phienDangTai.get(id)===p)_phienDangTai.delete(id);});
p.at=Date.now();
_phienDangTai.set(id,p);
return p;
}

function prefetchSession(id){
if(!id||id===savedSessionId)return;
const e=_phienCache.get(id);
if(e&&Date.now()- e.at < _PREFETCH_TUOI)return;
_taiPhien(id).catch(()=>{});
}


let _warming=false;
function prefetchMany(ids){
if(_warming||!Array.isArray(ids))return;
try{if(navigator.connection&&navigator.connection.saveData)return;}catch(e){}
const now=Date.now();
const todo=ids.filter((id)=>{
const e=id&&_phienCache.get(id);
return id&&id !==savedSessionId&&!_phienDangTai.has(id)&&!(e&&now - e.at < _WARM_FRESH_MS);
}).slice(0,_WARM_MAX);
if(!todo.length)return;
_warming=true;
const whenIdle=(fn)=>(typeof requestIdleCallback==="function"?requestIdleCallback(fn,{timeout:2000}):setTimeout(fn,400));
const next=()=>{
const id=todo.shift();
if(!id){_warming=false;return;}
whenIdle(()=>{_taiPhien(id).catch(()=>{}).finally(next);});
};
next();
}



function _quenPhienNeuDoi(){
if(_phienMoLuc&&_phienMoLuc.id===savedSessionId&&convo.length !==_phienMoLuc.len){
_taiPhien(_phienMoLuc.id).catch(()=>{});
}
}

async function openStoredSession(id,stillCurrent,opts){


if(handsFree)boViecPhienCu();else tatRanhTay();
const ticket=++sessionOpenSeq;
_quenPhienNeuDoi();
const conHieuLuc=()=> ticket===sessionOpenSeq&&(!stillCurrent||stillCurrent());


if(opts&&opts.empty){
const rong={messages:[],has_more:false,brain:currentBrainPath()};
_ghiCachePhien(id,rong);
_veLaiPhien(id,rong,ticket,false);
return;
}


try{if(window.JavisFetchGop&&window.JavisFetchGop.visit)window.JavisFetchGop.visit("chat",{sid:id});}catch(e){}

let daCo=_docCachePhien(id);
const fresh=_taiPhien(id);
if(!daCo&&_keptChatsLoading){

await Promise.race([_keptChatsLoading,fresh.catch(()=>{})]);
if(!conHieuLuc())return;
daCo=_docCachePhien(id);
}
let veRoi="";
if(daCo){
_veLaiPhien(id,daCo.sess,ticket,false);
veRoi=_vanTayPhien(daCo.sess);
}
try{
const sess=await fresh;
if(!conHieuLuc()||!sess||sess.error)return;

if(veRoi&&veRoi===_vanTayPhien(sess))return;

if(veRoi&&_phienMoLuc&&_phienMoLuc.id===id&&convo.length !==_phienMoLuc.len)return;
_veLaiPhien(id,sess,ticket,!!veRoi);
}catch(e){}
}



function _veLaiPhien(id,sess,ticket,capNhat){
try{
try{if(!capNhat)dropSuggest();}catch(e){}
convo=[];
hideActivity();
goMoiTinCu();
chatArea.innerHTML="";
const ds=sess.messages||[];
_dangDungLoat=true;
try{ngoaiAlpine(()=> ds.forEach(m=>{const t=veTinDaLuu(m,sess.brain,id);if(t)convo.push(t);}));}
finally{_dangDungLoat=false;}
_drawUnacked(id,ds);
_tinCu=ds.length
?{sid:id,brain:sess.brain,ts:ds[0].ts,id:ds[0].id,con:!!sess.has_more,dangTai:false}
:null;
datMoiTinCu();

if(sess.brain_ui&&sess.brain_ui !==graphSource.value)veNhanBrain(sess.brain_name||"",sess.brain_ui);
savedSessionId=id;
try{if(window.JavisInbox)window.JavisInbox.docPhien(id);}catch(e){}

const t=turns[id];
if(t&&t.running){



if(t.buocEl)chatAppend(t.buocEl);
t.bubble=null;
if(t.text){
t.bubble=createStreamingBubble();
t.bubble.dataset.md=t.text;
t.bubble.querySelector(".bubble").innerHTML=markdownToHtml(t.text,undefined,t.bubble.dataset.anhV);
}
showActivity(t.text?Icons.msg("pen-line",window.t("app.act_writing")):window.t("app.act_thinking"));
runActions(turn.turnStart());
}else{
runActions(turn.turnDone());
}

try{if(window.JavisResume)window.JavisResume.renderFor(id);}catch(e){}
persistSession();
_phienMoLuc={id,len:convo.length};
scrollBottom(true);
ghimDay(ticket);
syncActiveUI();
if(capNhat)return;
notifySessions("open");


try{if(window.JavisBackground)window.JavisBackground.reset();}catch(e){}
}catch(e){}
}


function resetChatView(){


if(handsFree)boViecPhienCu();else tatRanhTay();
_quenPhienNeuDoi();
try{dropSuggest();}catch(e){}
convo=[];
hideActivity();
_tinCu=null;goMoiTinCu();
chatArea.innerHTML="";
savedSessionId=null;
persistSession();
notifySessions();
syncActiveUI();
try{if(window.JavisBackground)window.JavisBackground.reset();}catch(e){}
}



function blankChat(){
sessionOpenSeq++;
if(handsFree)boViecPhienCu();else tatRanhTay();
_quenPhienNeuDoi();
try{dropSuggest();}catch(e){}
convo=[];
hideActivity();
_tinCu=null;goMoiTinCu();
chatArea.innerHTML="";
savedSessionId=null;
syncActiveUI();
}
function newChat(){
sessionOpenSeq++;


resetChatView();
try{chatInput.focus();}catch(e){}
}
window.JavisSessions={open:openStoredSession,new:newChat,blank:blankChat,brain:()=> currentBrainPath(),
current:()=> savedSessionId,prefetch:prefetchSession,prefetchMany:prefetchMany};



function notifySessions(reason){
try{
const ev=typeof CustomEvent==="function"
?new CustomEvent("javis:sessions-changed",{detail:{reason:reason||""}})
:new Event("javis:sessions-changed");
window.dispatchEvent(ev);
}catch(e){}
}



function actsHtml(role,ts,canResend){
return window.JavisActs?window.JavisActs.actsHtml(role,ts,canResend):"";
}



function lastUserText(){
const els=chatArea.querySelectorAll(".msg-user");
const el=els.length?els[els.length - 1]:null;
return el?(el.dataset.text||""):"";
}







const _KHOI_NGU_CANH=["[FILE ĐANG MỞ trong trình sửa của Javis:","[File đính kèm","[NGỮ CẢNH GIAO DIỆN:","[SKILL: ","[CHẾ ĐỘ KẾ HOẠCH:","[MỤC TIÊU:","[GỬI QUA JAVIS GATE:"];



const _KHOI_GATE=_KHOI_NGU_CANH[_KHOI_NGU_CANH.length - 1];
function nguonGate(text){
const t=String(text==null?"":text).replace(/^\s+/,"");
if(!t.startsWith(_KHOI_GATE + " "))return "";
const m= /^([^.\]\n]{1,40})/.exec(t.slice(_KHOI_GATE.length + 1));
return m?m[1].trim():"";
}














function chuNguoiGo(text){
let s=String(text==null?"":text);
for(let vong=0;vong < 4;vong++){
const t=s.replace(/^\s+/,"");
if(!_KHOI_NGU_CANH.some(k=> t.startsWith(k)))break;
const i=t.indexOf("]\n\n");
if(i < 0)break;
s=t.slice(i + 3);
}
return s;
}








const _ANH_EXT= /\.(png|jpe?g|gif|webp|bmp)$/i;
function docDinhKem(text){
const out=[];
let s=String(text==null?"":text);
for(let vong=0;vong < 4;vong++){
const t=s.replace(/^\s+/,"");
if(!_KHOI_NGU_CANH.some(k=> t.startsWith(k)))break;
const i=t.indexOf("]\n\n");
if(i < 0)break;
const khoi=t.slice(0,i);
if(khoi.startsWith("[File đính kèm")){
khoi.split("\n").forEach(dong=>{
const m= /^- (.+)$/.exec(dong.trim());
if(!m)return;
const ten=m[1].trim().split(/[\\/]/).pop();
if(!ten)return;
out.push({name:ten,kind:_ANH_EXT.test(ten)?"image":"file",
url:"/upload/raw?name=" + encodeURIComponent(ten)});
});
}
s=t.slice(i + 3);
}
return out;
}
window.JavisChuNguoiGo=chuNguoiGo;











function attachHtml(attachments){
if(!attachments||!attachments.length)return "";
return `<div class="msg-attach">` + attachments.map(a=>{
const url=a.url||a.preview||"";
if(a.kind==="image"&&url){
const _u=escapeHtml(url),_t=escapeHtml(a.name||"");
return `<a class="jv-img-link att-img" href="${_u}" data-img-ten="${_t}"`
+ ` target="_blank" rel="noopener" data-i18n-title="chat.att_zoom"`
+ ` title="${escapeHtml(t("chat.att_zoom"))}">`
+ `<img src="${_u}" alt="${_t}" loading="lazy"></a>`;
}


if(a.kind==="image")return anhHetHan(a.name);
return `<span class="file-tag">${ic("file-text")} ${escapeHtml(a.name||"")}</span>`;
}).join("")+ `</div>`;
}



function anhHetHan(ten){
return `<span class="att-mat" data-i18n-title="chat.att_gone_hint"`
+ ` title="${escapeHtml(t("chat.att_gone_hint"))}">`
+ `${ic("image")}<span class="att-mat-ten">${escapeHtml(ten||"")}</span>`
+ `<span class="att-mat-note" data-i18n="chat.att_gone">`
+ `${escapeHtml(t("chat.att_gone"))}</span></span>`;
}


function vaAnhHong(root){
if(!root)return;
root.querySelectorAll(".msg-attach img").forEach(img=>{
img.addEventListener("error",()=>{
const link=img.closest("a.att-img")||img;
const ten=img.getAttribute("alt")||"";
const tam=document.createElement("span");
tam.innerHTML=anhHetHan(ten);
if(link.parentNode)link.replaceWith(tam.firstElementChild||tam);
},{once:true});
});
}

function appendUserMessage(text,attachments,ts,via){
const nguon=via||nguonGate(text);
text=chuNguoiGo(text);
const div=document.createElement("div");
div.className="msg msg-user";
div.dataset.text=text||"";
const attHtml=attachHtml(attachments);

const isLong=window.JavisActs.isLongText(text);
const textHtml=text
?`<div class="utext${isLong?" clamped":""}">${window.JavisQuote?window.JavisQuote.utextHtml(text,escapeHtml):escapeHtml(text)}</div>` +
(isLong?window.JavisActs.clampButtonHtml(false):"")
:"";
const nhanNguon=nguon?`<div class="msg-via">${escapeHtml(window.t("chat.via_gate",{src:nguon}))}</div>`:"";
div.innerHTML=`${nhanNguon}<div class="bubble">${textHtml}${attHtml}</div>` +
actsHtml("user",ts===undefined?Date.now():ts,!!(text||"").trim());
if(nguon)div.classList.add("msg-gate");
vaAnhHong(div);
chatAppend(div);scrollBottom(true);
}


let _boSungSeq=0;
const _boSungEl={};
function guiBoSung(msg,atts){
const sid=savedSessionId;
const tep=(atts||[]).filter(a=> a.path);
let chu=String(msg||"");
if(tep.length)chu +=(chu?"\n\n":"")+ tep.map(a=> "\uD83D\uDCCE " + a.path).join("\n");
if(!chu.trim()||!sid||!ws||ws.readyState !==WebSocket.OPEN)return false;
const cid="bs" +(++_boSungSeq)+ "-" + Date.now().toString(36);
chatInput.value="";chatInput.style.height="auto";
if(tep.length)clearAttachments();
appendUserMessage(msg,tep);
const _ds=chatArea.querySelectorAll(".msg-user"),div=_ds[_ds.length - 1];
recordTurn("user",chu,tep);
if(div){
div.classList.add("msg-steer");
const note=document.createElement("div");
note.className="steer-note";
note.textContent=window.t("app.steer_sent");
div.appendChild(note);
_boSungEl[cid]=note;
}
ws.send(JSON.stringify({action:"steer",session_id:sid,message:chu,client_id:cid}));
syncActiveUI();
return true;
}
function trangThaiBoSung(data){
const ghi=(el,key)=>{if(el)el.textContent=window.t(key);};
if(data.type==="steer_ack"){
const el=_boSungEl[data.client_id];
if(el&&data.steer_id)_boSungEl["s" + data.steer_id]=el;
ghi(el,data.mode==="live"?"app.steer_live":"app.steer_after");
}else{
(data.ids||[]).forEach(id=> ghi(_boSungEl["s" + id],data.type==="steer_read"?"app.steer_read":"app.steer_turn"));
}
}




function moveTurnBelow(t){
[t.buocEl,t.bubble].forEach((el)=>{if(el&&el.isConnected)chatAppend(el);});
if(activityEl&&activityEl.isConnected)chatAppend(activityEl);
scrollBottom();
}


function appendGoalRound(round,live){
const div=document.createElement("div");
div.className="msg msg-goal-round";
const active=!!(live&&window.JavisLenh&&window.JavisLenh.dangCoMucTieu());
div.innerHTML=window.JavisLenh.vongHtml(round,active);
const btn=div.querySelector(".goal-round-stop");
if(btn)btn.addEventListener("click",()=>{if(window.JavisLenh)window.JavisLenh.dungMucTieu();});
chatAppend(div);scrollBottom(true);
return div;
}





function ringReminder(el,raw){
if(!el||!/JAVIS_VIEC:[^>]*"kind":\s*"reminder"/.test(raw))return;
const a=el.querySelector("audio.jv-audio");
if(!a)return;
try{const p=a.play();if(p&&p.catch)p.catch(function(){});}catch(e){}
}


let _goiDenMoDau="";
function layMoDauGoiDen(){const s=_goiDenMoDau;_goiDenMoDau="";return s;}
function goiDenTheoLich(raw){
const IC=window.JavisIncomingCall;
const c=IC?IC.parse(raw):null;
if(!c||handsFree)return false;
IC.show({title:c.title,t:window.t,onAnswer:()=>{
if(handsFree)return;
const moDau=IC.script(c,window.t);
if(voiceMode==="live"){_goiDenMoDau=moDau;voiceBtn.click();}
else{voiceBtn.click();if(handsFree)sendMessage(moDau);}
}});
return true;
}
function appendJavisMessage(text,ts,brain){


const tv=window.JavisViec?window.JavisViec.tach(text):{clean:text,viec:null};

const tr=window.JavisResonance?window.JavisResonance.tach(tv.clean):{clean:tv.clean,cards:[]};
tv.clean=tr.clean;

const tn=window.JavisNho?window.JavisNho.tach(tv.clean):{clean:tv.clean,nho:null};
tv.clean=tn.clean;

const td=window.JavisDoi?window.JavisDoi.tach(tv.clean):{clean:tv.clean,doi:null};
tv.clean=td.clean;
const div=document.createElement("div");
div.className="msg msg-javis";


div.dataset.anhV=String(ts===undefined?Date.now():(ts||""));
div.innerHTML=`<div class="bubble">${markdownToHtml(tv.clean,brain,div.dataset.anhV)}</div>` +
actsHtml("javis",ts===undefined?Date.now():ts,!!lastUserText().trim());
if(tv.viec)window.JavisViec.ve(div,tv.viec);
for(const c of tr.cards)window.JavisResonance.ve(div,c);
if(tn.nho)window.JavisNho.ve(div,tn.nho);
if(td.doi)window.JavisDoi.ve(div,td.doi);
div.dataset.md=tv.clean||"";
chatAppend(div);scrollBottom();
return div;
}





function appendJavisError(text){
const div=appendJavisMessage(text);
const bubble=div.querySelector(".bubble");
if(bubble)bubble.insertAdjacentHTML("afterbegin",ic("triangle-alert",{cls:"ic-warn"})+ " ");
return div;
}



function appendLenhReply(md){
const div=document.createElement("div");
div.className="msg msg-javis msg-lenh";
div.innerHTML=`<div class="bubble">${markdownToHtml(String(md||""))}</div>`;
div.dataset.md=String(md||"");
chatAppend(div);scrollBottom(true);
return div;
}
function createStreamingBubble(){
const div=document.createElement("div");
div.className="msg msg-javis";
div.dataset.anhV=String(Date.now());
div.innerHTML=`<div class="bubble"></div>` +
actsHtml("javis",Date.now(),!!lastUserText().trim());
chatAppend(div);scrollBottom();
return div;
}




function markdownToHtml(text,brain,anhV){

if(typeof window.mdToHtml==="function")return window.mdToHtml(text,brain,anhV?{anhV:String(anhV)}:undefined);

const esc=s=> s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
const safeHref=(x)=> /^(https?:\/\/|mailto:|\/)/i.test((x||"").trim())?x:"";

const blocks=[];
text=text.replace(/```(?:\w+)?\n?([\s\S]*?)```/g,(_,code)=>{
blocks.push(`<div class="code-wrap"><button class="code-copy" type="button">⧉ Copy</button><pre class="code-block">${esc(code.replace(/\n$/,""))}</pre></div>`);
return ` B${blocks.length - 1} `;
});


text=text.replace(
/(^\|.+\|[ \t]*\n\|[ \t:|-]+\|[ \t]*\n(?:\|.*\|[ \t]*\n?)*)/gm,
(tbl)=>{
const rows=tbl.trim().split("\n").filter(r=> r.trim());
const cells=r=> r.replace(/^\||\|$/g,"").split("|").map(c=> c.trim());
const head=cells(rows[0]);
const body=rows.slice(2).map(cells);
const th=head.map(c=> `<th>${esc(c)}</th>`).join("");
const trs=body.map(r=> `<tr>${r.map(c=> `<td>${esc(c)}</td>`).join("")}</tr>`).join("");
return ` T${blocks.push(`<table class="md-table"><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table>`)- 1} `;
}
);


const _fileUrl=(p)=> `/files/raw?brain=${encodeURIComponent(brain||currentBrainPath())}&path=${encodeURIComponent((p||"").replace(/^\.?\//,""))}`;
const _resolveSrc=(s)=>{s=(s||"").trim();return /^(https?:|data:|blob:|\/)/i.test(s)?s:_fileUrl(s);};
const _imgHtml=(u,alt)=>{const _h=safeHref(u);const _img=`<img class="chat-img" style="max-width:min(100%,440px);border-radius:8px;display:block;margin:6px 0;cursor:zoom-in" src="${esc(u)}" alt="${esc(alt||"")}" loading="lazy">`;return _h?`<a href="${esc(_h)}" target="_blank" rel="noopener">${_img}</a>`:_img;};
text=text.replace(/!\[\[([^\]|]+?)(?:\|[^\]]*)?\]\]/g,(_m,name)=> ` B${blocks.push(_imgHtml(_resolveSrc(name.trim()),name.trim()))- 1} `);
text=text.replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g,(_m,alt,src)=> ` B${blocks.push(_imgHtml(_resolveSrc(src),alt))- 1} `);
text=text.replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g,(_m,t,href)=>{href=href.trim();const u= /^(https?:|mailto:)/i.test(href)?href:_resolveSrc(href);return ` B${blocks.push(`<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>`)- 1} `;});


let html=esc(text)
.replace(/\*\*(.+?)\*\*/g,"<strong>$1</strong>")
.replace(/`(.+?)`/g,"<code>$1</code>")
.replace(/^#{2,6} (.+)$/gm,"<h3>$1</h3>")
.replace(/^\s*[-*] (.+)$/gm,"<li>$1</li>")
.replace(/^\s*\d+[.)] (.+)$/gm,"<li>$1</li>")
.replace(/(<li>[\s\S]*?<\/li>\n?)+/g,m=> `<ul>${m}</ul>`)
.replace(/\n{2,}/g,"<br><br>")
.replace(/\n/g,"<br>");


html=html.replace(/ [BT](\d+) (?:<br>)?/g,(_,i)=> blocks[+i]);
return html;
}
function escapeHtml(t){return t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");}



let activityEl=null,activityT0=0,activityTimer=null;


function fmtElapsed(s){
if(s < 60)return s + "s";
const h=Math.floor(s / 3600),m=Math.floor((s%3600) / 60),giay=s%60;
return(h?h + "h " + m + "m ":m + "m ")+ giay + "s";
}



function showActivity(html){
if(!activityEl){
activityEl=document.createElement("div");
activityEl.className="msg msg-activity";
activityEl.innerHTML=
'<div class="act-bubble"><span class="act-dots"><i></i><i></i><i></i></span>' +
'<span class="act-text"></span><span class="act-time"></span></div>';
activityT0=Date.now();
activityTimer=setInterval(()=>{
if(!activityEl)return;
const s=Math.floor((Date.now()- activityT0) / 1000);

activityEl.querySelector(".act-time").textContent=s >=3?fmtElapsed(s):"";
},1000);
}
activityEl.querySelector(".act-text").innerHTML=html||window.t("app.act_processing");
chatAppend(activityEl);
scrollBottom();
}



function veKhoiBuoc(t,dangChay){
if(!t||!window.JavisSteps||!window.JavisSteps.tomTat(t.buoc).hien)return null;
const moi=!t.buocEl;
t.buocEl=window.JavisSteps.ve(t.buocEl,t.buoc,dangChay);
if(moi){chatAppend(t.buocEl);scrollBottom();}
return t.buocEl;
}
function hideActivity(){
if(activityTimer){clearInterval(activityTimer);activityTimer=null;}
if(activityEl&&activityEl.parentNode)activityEl.parentNode.removeChild(activityEl);
activityEl=null;
}




function redrawRunningTurn(){
const sid=savedSessionId,t=sid?turns[sid]:null;
if(!t||!t.running)return;
if(t.text){
if(!(t.bubble&&t.bubble.isConnected))t.bubble=createStreamingBubble();
t.bubble.dataset.md=t.text;
if(!dangTheoLoi())t.bubble.querySelector(".bubble").innerHTML=markdownToHtml(t.text,undefined,t.bubble.dataset.anhV);
}
if(!activityEl)showActivity(t.text?Icons.msg("pen-line",window.t("app.act_writing")):window.t("app.act_thinking"));
else chatAppend(activityEl);
scrollBottom();
}
function setProcessing(s){isProcessing=s;sendBtn.disabled=s||sendBtn.dataset.wsLock==="1";}

window.JavisSyncActiveUI=syncActiveUI;

window.JavisNoteFlash=ghiChuThoang;


(function(){
if(typeof HTMLTextAreaElement==="undefined"||!(chatInput instanceof HTMLTextAreaElement))return;
const d=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value");
if(!d||!d.get||!d.set)return;
Object.defineProperty(chatInput,"value",{
configurable:true,
get(){return d.get.call(this);},
set(v){d.set.call(this,v);try{updateStopBtn();}catch(e){}},
});
})();
try{updateStopBtn();}catch(e){}








const newMsgBtn=document.createElement("button");
newMsgBtn.id="newMsgBtn";newMsgBtn.type="button";





let _neoChenCu=null,_dangChenCu=false,_dangDungLoat=false;
function chatAppend(el){




if((_dangDungLoat||_dangChenCu)&&el&&el.classList)el.classList.add("msg-tinh");
if(newMsgBtn.parentNode !==chatArea)chatArea.appendChild(newMsgBtn);
chatArea.insertBefore(el,_neoChenCu||newMsgBtn);
}










chatArea._x_ignoreMutationObserver=true;



function ngoaiAlpine(fn){
const A=window.Alpine;
return A&&typeof A.mutateDom==="function"?A.mutateDom(fn):fn();
}
const chatScroll=window.JavisChatScroll.attach(chatArea,{
button:newMsgBtn,msg:".msg",hold:".msg-acts:hover, .jr-chat:hover",near:90,
suspended:()=> _dangChenCu||_dangDungLoat,
});
function scrollBottom(force){chatScroll.toBottom(force);}





const _VE_STREAM_MS=(n)=>(n < 2000?60:n < 8000?150:300);





function _streamFragment(html){
const r=document.createRange();
r.selectNodeContents(document.body);
return r.createContextualFragment(html);
}
function _veStreamNgay(t){
t._veLuc=Date.now();
if(!t.bubble)return;
const b=t.bubble.querySelector(".bubble");
if(!b)return;
const text=t.text||"",anhV=t.bubble.dataset.anhV;
const cutOf=typeof window !=="undefined"?window.JavisStreamCut:null;
if(typeof cutOf !=="function"){
b.innerHTML=markdownToHtml(text,undefined,anhV);
if(t.bubble.isConnected)scrollBottom();
return;
}
let st=b._jvStream;


if(!st||st.mark.parentNode !==b||text.length < st.len||text.slice(0,st.len)!==st.src){
b.textContent="";
st=b._jvStream={len:0,src:"",mark:document.createComment("jv-stream-tail")};
b.appendChild(st.mark);
}
const cut=cutOf(text,st.len);
if(cut > st.len){
b.insertBefore(_streamFragment(markdownToHtml(text.slice(st.len,cut),undefined,anhV)),st.mark);
st.len=cut;
st.src=text.slice(0,cut);
}
while(st.mark.nextSibling)b.removeChild(st.mark.nextSibling);
const tail=text.slice(st.len);
if(tail.trim())b.appendChild(_streamFragment(markdownToHtml(tail,undefined,anhV)));
if(t.bubble.isConnected)scrollBottom();
}
function henVeStream(t){
if(!t||t._veHen)return;
const cho=_VE_STREAM_MS((t.text||"").length)-(Date.now()-(t._veLuc||0));
if(cho <=0){_veStreamNgay(t);return;}
t._veHen=setTimeout(()=>{t._veHen=0;_veStreamNgay(t);},cho);
}
function huyVeStream(t){if(t&&t._veHen){clearTimeout(t._veHen);t._veHen=0;}}






function copyText(s){return window.JavisActs.copy(s);}
function flashCopied(btn,label){
const old=btn.textContent;
btn.innerHTML=ic("check",{cls:"ic-ok"})+ " " + window.t("app.copied");
setTimeout(()=>{btn.textContent=label||old;},1200);
}


function runMsgAct(btn){
const msgEl=btn.closest(".msg");
if(!msgEl)return;
const act=btn.dataset.act;
if(act==="quote"){


const chon=window.JavisActs.selectedIn(msgEl);
const b=msgEl.querySelector(".bubble");
const ca=msgEl.classList.contains("msg-javis")
?window.JavisVisibleMarkdown(msgEl.dataset.md||(b?b.innerText:""))
:(window.JavisQuote?window.JavisQuote.tach(msgEl.dataset.text||(b?b.innerText:"")).rest
:(msgEl.dataset.text||""));
const text=(chon||ca||"").trim();
if(!text)return;
_quote={text};
renderChips();
try{chatInput.focus();}catch(e){}
return;
}
if(act==="copy"){
const b=msgEl.querySelector(".bubble");



if(b){
const value=msgEl.classList.contains("msg-javis")
?window.JavisVisibleMarkdown(msgEl.dataset.md||b.innerText)
:(msgEl.dataset.text||b.innerText);
copyText(value).then(()=> flashCopied(btn,"⧉"));
}
return;
}
if(act==="pin"){doiGhim(msgEl,btn);return;}
if(act==="speak"){docThanhTieng(msgEl,btn);return;}



const text=msgEl.dataset.text||"";
if(!text)return;
if(act==="rewind")tuaLai(msgEl,text);
}



function datGhim(msgEl,on){
if(!msgEl)return;
if(on)msgEl.dataset.pinned="1";else delete msgEl.dataset.pinned;
const b=msgEl.querySelector('.msg-act[data-act="pin"]');
if(b){
b.classList.toggle("on",!!on);
b.title=window.t(on?"cact.unpin":"cact.pin");
}
try{chatArea.dispatchEvent(new CustomEvent("jv-pins"));}catch(e){}
}
async function doiGhim(msgEl,btn){
const mid=msgEl.dataset.mid,sid=msgEl.dataset.sid||savedSessionId;
if(!mid||!sid||btn.disabled)return;
const on=msgEl.dataset.pinned !=="1";
datGhim(msgEl,on);
btn.disabled=true;
let ok=false,loi="";
try{
const r=await fetch(`/sessions/${encodeURIComponent(sid)}/messages/${encodeURIComponent(mid)}/pin`,{
method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({pinned:on})});
const d=await r.json().catch(()=>({}));
ok=r.ok&&d.ok;loi=d.error||"";
}catch(e){loi=String(e);}
btn.disabled=false;
if(!ok){datGhim(msgEl,!on);alert(loi||window.t("cact.pin_failed"));return;}
const entry=(msgEl._jr&&msgEl._jr.entry)||convo.find(x=> x&&x.role==="javis"&&String(x.mid)===String(mid));
if(entry){entry.pinned=on;persistSession();}
}


let _docTin=null;
function docThanhTieng(msgEl,btn){

const dangDocTinNay=!!(_docTin&&_docTin.el===msgEl);
voice.stopSpeaking();
if(_docTin){clearInterval(_docTin.hen);veNutDoc(_docTin.btn,false);_docTin=null;}
if(dangDocTinNay)return;
const b=msgEl.querySelector(".bubble");
const text=window.JavisVisibleMarkdown(msgEl.dataset.md||(b?b.innerText:"")).trim();
if(!text)return;
voice.speak(text,{force:true});
veNutDoc(btn,true);
const cua={el:msgEl,btn};


const batDau=Date.now();
cua.hen=setInterval(()=>{
if(Date.now()- batDau < 4000||voice.isSpeaking())return;
clearInterval(cua.hen);veNutDoc(btn,false);
if(_docTin===cua)_docTin=null;
},500);
_docTin=cua;
}
function veNutDoc(btn,on){
if(!btn)return;
btn.classList.toggle("on",!!on);
btn.title=window.t(on?"cact.stop_speak":"cact.speak");
btn.innerHTML=ic(on?"square":"volume-2");
}

function datVaoONhap(text){
chatInput.value=text;
chatInput.style.height="auto";
chatInput.style.height=Math.min(chatInput.scrollHeight,200)+ "px";
try{chatInput.focus();chatInput.setSelectionRange(text.length,text.length);}catch(e){}
}




async function tuaLai(msgEl,text){
if(isProcessing){alert(window.t("cact.rewind_busy"));return;}
const sid=savedSessionId;
if(!sid){datVaoONhap(text);return;}
if(!confirm(window.t("cact.rewind_confirm")))return;


const sau=[...chatArea.querySelectorAll(".msg-user")];
const nth=sau.slice(sau.indexOf(msgEl)+ 1).filter(el=>(el.dataset.text||"")===text).length;
const fd=new FormData();
fd.append("text",text);
fd.append("nth",String(nth));
let d=null;
try{
const r=await fetch(`/sessions/${encodeURIComponent(sid)}/rewind`,{method:"POST",body:fd});
d=await r.json();
}catch(e){d={error:String(e&&e.message||e)};}
if(!d||!d.ok){
alert(d&&d.ly_do==="dang_chay"?window.t("cact.rewind_busy"):window.t("cact.rewind_fail")+((d&&d.error)||""));
return;
}
if(savedSessionId===sid)await openStoredSession(sid);
datVaoONhap(text);
}
chatArea.addEventListener("click",(e)=>{
const t=e.target;
const actBtn=t.closest&&t.closest(".msg-act");
if(actBtn){runMsgAct(actBtn);return;}


});

chatArea.addEventListener("click",(e)=>{
try{if(!window.matchMedia("(hover: none)").matches)return;}catch(err){return;}
if(!e.target.closest)return;
if(e.target.closest(".msg-acts"))return;
if(e.target.closest(".jr-chat"))return;
const msgEl=e.target.closest(".msg");
chatArea.querySelectorAll(".msg.acts-on").forEach(m=>{if(m !==msgEl)m.classList.remove("acts-on");});
if(msgEl)msgEl.classList.toggle("acts-on");
});


try{
if(window.JavisChatReactions)window.JavisChatReactions.init({root:chatArea,brain:currentBrainPath,onChange:persistSession});
}catch(e){}
function compactToolLabel(toolName){
const raw=String(toolName||"").trim();
let label=raw||"Tool",cat="Tool";


if(/^(?:\/(?:usr\/)?bin\/)?(?:ba|z|k)?sh(?:\s|$)/i.test(raw)
|| /^(?:powershell|pwsh|cmd(?:\.exe)?)(?:\s|$)/i.test(raw)
|| /(?:^|__)(?:shell|exec)_command$/i.test(raw)){
return{label:"Terminal",cat:"Local"};
}
if(raw.includes("pos_")){cat="POS";label="Pancake POS";}
else if(/facebook|fb_/i.test(raw)){cat="Ads";label="Facebook";}
else if(/instagram|ig_/i.test(raw)){cat="Social";label="Instagram";}
else if(/youtube|yt_/i.test(raw)){cat="Social";label="YouTube";}
else if(/ga4|analytics/i.test(raw)){cat="Web";label="Analytics";}
else if(/Read|Grep|Glob|vault/i.test(raw)){cat="Local";label="Files/Vault";}
else if(raw.startsWith("mcp__")){
const p=raw.split("__");
if(p.length >=3)label=p[2].replace(/_/g," ");
cat="MCP";
}
if(label.length > 48)label=label.slice(0,47)+ "…";
return{label,cat};
}




const graphStats=document.getElementById("graphStats");




let _graphStatsCuoi=null;
function veGraphStats(n,l){
_graphStatsCuoi={n:n,l:l};
graphStats.textContent=window.t("app.graph_stats",{n:n,l:l});
}
window.addEventListener("javis:i18n",()=>{
if(_graphStatsCuoi)graphStats.textContent=window.t("app.graph_stats",_graphStatsCuoi);
});
const graphSource=document.getElementById("graphSource");
let javisGraph=null;

let _lib2dPromise=null;
function _ensure2DLib(){
if(window.ForceGraph)return Promise.resolve();
if(_lib2dPromise)return _lib2dPromise;
_lib2dPromise=new Promise((resolve)=>{
const s=document.createElement("script");


s.src="/static/vendor/force-graph-1.51.4.min.js?v=1.51.4";
s.onload=resolve;s.onerror=resolve;
document.head.appendChild(s);
});
return _lib2dPromise;
}

async function initGraph(){
const c2d=document.getElementById("graph2d");
if(c2d)c2d.style.display="block";
await _ensure2DLib();
if(!window.ForceGraph){graphStats.innerHTML=ic("triangle-alert",{cls:"ic-warn"})+ " " + window.t("app.graph_lib_err");return;}
javisGraph=new JavisGraph(c2d);
await reloadGraph();


try{if(window.JavisRecomputeGraph)window.JavisRecomputeGraph();}catch(e){}
}






let _graphBuilding=null;
function ensureGraph(){
if(!_graphBuilding)_graphBuilding=initGraph().then(connectGraphWatch).catch(connectGraphWatch);
return _graphBuilding;
}

function ensureGraphIfHome(){if(!_graphBuilding&&_oManChinh())ensureGraph();}


window.onGraphNodeClick=(node)=>{
if(!node||!node.path)return;
const brainRel=(node.path||"").split("/").slice(1).join("/")||node.path;
if(typeof window.JavisOpenNote==="function")window.JavisOpenNote(brainRel);
else openNodePopup(node);
};





let _nodeModal=null;
function _ensureNodeModal(){
if(_nodeModal)return _nodeModal;
const css=`
    .node-modal{position:fixed;inset:0;z-index:600;display:none;align-items:center;justify-content:center;background:var(--scrim);backdrop-filter:blur(3px);padding:24px}
    .node-modal.open{display:flex}
    .node-card{width:min(820px,94vw);max-height:88vh;display:flex;flex-direction:column;background:var(--panel-solid);border:1px solid var(--border);border-radius:14px;box-shadow:0 24px 70px rgba(0,0,0,.6);overflow:hidden}
    .node-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;border-bottom:1px solid var(--border)}
    .node-title{font-family:var(--font);font-weight:700;font-size:16px;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .node-actions{display:flex;align-items:center;gap:6px;flex:none}
    .nm-btn{background:var(--surface-2);border:1px solid var(--border);color:var(--text2);border-radius:8px;padding:5px 11px;cursor:pointer;font-size:13px;text-decoration:none;display:inline-block;white-space:nowrap}
    .nm-btn:hover{color:var(--accent);border-color:var(--accent)}
    .node-path{padding:6px 14px;font-size:12px;color:var(--text3);border-bottom:1px solid var(--border);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .node-body{flex:1 1 auto;min-height:0;display:flex}
    .node-body textarea{width:100%;min-height:56vh;flex:1;background:var(--field-bg);color:var(--text);border:none;outline:none;padding:14px;font:14px/1.6 ui-monospace,Consolas,monospace;resize:none}
    .node-msg{padding:22px;color:var(--text2);font-size:15px;line-height:1.6}`;
const st=document.createElement("style");st.textContent=css;document.head.appendChild(st);
const m=document.createElement("div");
m.className="node-modal";m.id="nodeModal";
m.innerHTML=
'<div class="node-card">' +
'<div class="node-head">' +
'<span class="node-title" id="nodeTitle"></span>' +
'<span class="node-actions">' +
'<a class="nm-btn" id="nodeOpenTab" target="_blank" rel="noopener">↗ ' + window.t("app.new_tab")+ '</a>' +
'<button class="nm-btn" id="nodeSave" type="button">' + ic("save")+ ' ' + window.t("common.save")+ '</button>' +
'<button class="nm-btn" id="nodeCloseBtn" type="button">' + ic("x")+ '</button>' +
'</span>' +
'</div>' +
'<div class="node-path" id="nodePath"></div>' +
'<div class="node-body" id="nodeBody"></div>' +
'</div>';
document.body.appendChild(m);
m.addEventListener("click",(e)=>{if(e.target===m)closeNodePopup();});
m.querySelector("#nodeCloseBtn").addEventListener("click",closeNodePopup);
_nodeModal=m;
return m;
}
function closeNodePopup(){if(_nodeModal)_nodeModal.classList.remove("open");}
async function openNodePopup(node){
const m=_ensureNodeModal();
const brain=currentBrainPath();
const rel=(node.path||"").split("/").slice(1).join("/")||(node.path||"");
m.querySelector("#nodeTitle").textContent=node.label||rel||"Note";
m.querySelector("#nodePath").textContent=rel;
const rawUrl=`/files/raw?brain=${encodeURIComponent(brain)}&path=${encodeURIComponent(rel)}`;
m.querySelector("#nodeOpenTab").href=rawUrl;
const body=m.querySelector("#nodeBody");
const saveBtn=m.querySelector("#nodeSave");
saveBtn.style.display="none";
body.innerHTML=`<div class="node-msg">${window.t("models.opening")}</div>`;
m.classList.add("open");
let d={};
try{d=await(await fetch(`/files/read?brain=${encodeURIComponent(brain)}&path=${encodeURIComponent(rel)}`)).json();}
catch(e){body.innerHTML=`<div class="node-msg">${window.t("app.file_open_err")} ${escapeHtml(String((e&&e.message)||e))}</div>`;return;}
if(!d||d.error||d.editable===false){
body.innerHTML=`<div class="node-msg">${escapeHtml((d&&d.error)||window.t("app.file_not_editable"))} · <a href="${rawUrl}" target="_blank" style="color:var(--accent)">${window.t("app.open_in_new_tab")}</a></div>`;
return;
}
body.innerHTML='<textarea id="nodeText" spellcheck="false"></textarea>';
body.querySelector("#nodeText").value=d.content||"";
saveBtn.style.display="";
saveBtn.innerHTML=ic("save")+ " " + window.t("common.save");
saveBtn.onclick=async()=>{
saveBtn.textContent=window.t("settings.saving");
const fd=new FormData();
fd.append("brain",brain);fd.append("path",rel);
fd.append("content",body.querySelector("#nodeText").value);
let r={};
try{r=await(await fetch("/files/write",{method:"POST",body:fd})).json();}catch(e){r={error:(e&&e.message)||window.t("app.err_low")};}
saveBtn.innerHTML=(r&&r.ok)?ic("check",{cls:"ic-ok"})+ " " + window.t("proj.instr_saved"):ic("triangle-alert",{cls:"ic-warn"})+ " " + window.t("app.err_cap");
setTimeout(()=>{saveBtn.innerHTML=ic("save")+ " " + window.t("common.save");},1600);
};
setTimeout(()=>{try{body.querySelector("#nodeText").focus();}catch(e){}},30);
}
async function reloadGraph(){
if(!javisGraph)return;
graphStats.textContent=window.t("common.loading");
const val=graphSource.value;
const query=val.startsWith("path:")
?`path=${encodeURIComponent(val.slice(5))}`
:`source=${val}`;
try{
const data=await javisGraph.load(query);
const stats=data.stats||{};
veGraphStats(stats.total_notes,stats.total_links);
renderConceptLabels(data.categories||[],stats.total_notes||0);
}catch(e){_graphStatsCuoi=null;graphStats.textContent=window.t("models.err")+ " " + e.message;}
}








let _cockpitCho=false;
function _oManChinh(){


try{return !(window.JavisNav&&window.JavisNav.active)||window.JavisNav.active()==="home";}
catch(e){return true;}
}
function capNhatManChinh(){
if(!_oManChinh()){
_cockpitCho=true;


graphStats.textContent="-";
return;
}
_cockpitCho=false;
reloadGraph();
connectGraphWatch();
loadMemStats();
loadBrainStats();
checkVault();
}

window.JavisCockpit={veManChinh(){ensureGraph();if(_cockpitCho)capNhatManChinh();},
dangCho:()=> _cockpitCho,

firstPage(id){if(id==="home")ensureGraph();}};



function _trangGiuKhungChat(){
try{return !!(window.JavisNav&&window.JavisNav.giuKhungChat&&window.JavisNav.giuKhungChat());}
catch(e){return false;}
}




let _lastBrain=currentBrainPath();
const _viewByBrain={};
graphSource.addEventListener("change",()=>{
localStorage.setItem("javis.graphSource",graphSource.value);
const nb=currentBrainPath();
if(nb !==_lastBrain){





const muon=_trangGiuKhungChat();
if(savedSessionId&&!muon)_viewByBrain[_lastBrain]=savedSessionId;
_lastBrain=nb;
tatRanhTay();
resetChatView();
if(!muon&&_viewByBrain[nb])openStoredSession(_viewByBrain[nb]);
}
capNhatManChinh();
});




let graphWs=null;
let graphWatchReconnect=null;
function connectGraphWatch(){
if(graphWs){try{graphWs.onclose=null;graphWs.close();}catch(e){}graphWs=null;}
clearTimeout(graphWatchReconnect);
const val=graphSource.value;
const q=val.startsWith("path:")
?`path=${encodeURIComponent(val.slice(5))}`
:`source=${encodeURIComponent(val)}`;
graphWs=new WebSocket(`${WS_ORIGIN}/ws/graph?${q}`);
graphWs.onmessage=(e)=>{
let m;try{m=JSON.parse(e.data);}catch(_){return;}
if(m.type !=="graph_add"||!javisGraph)return;
const r=javisGraph.addOrUpdate(m.node,m.linkTargets,m.isNew);
if(r&&r.created){
const s=javisGraph.nodeStats();
veGraphStats(s.nodes,s.links);

graphStats.classList.add("pulse");
setTimeout(()=> graphStats.classList.remove("pulse"),700);
}
};
graphWs.onclose=()=>{
graphWatchReconnect=setTimeout(connectGraphWatch,3000);
};
graphWs.onerror=()=>{try{graphWs.close();}catch(e){}};
}




const vaultBanner=document.getElementById("vaultBanner");
const vbText=document.getElementById("vbText");
const vbInit=document.getElementById("vbInit");

async function checkVault(){
try{
const d=await(await fetch(`/vault/check?brain=${encodeURIComponent(currentBrainPath())}`)).json();
if(d.ok&&d.missing===0){
vaultBanner.classList.remove("show");
}else{
const miss=d.items.filter(i=> !i.present).map(i=> i.label).join(", ");
vbText.textContent=d.ok
?window.t("app.vault_ok_missing",{miss:miss})
:window.t("app.vault_bad",{miss:miss});
vaultBanner.classList.add("show");
}
}catch(e){}
}

vbInit.addEventListener("click",async()=>{
vbInit.disabled=true;
const old=vbInit.textContent;
vbInit.textContent=window.t("app.creating");
try{
const fd=new FormData();
fd.append("brain",currentBrainPath());
const d=await(await fetch("/vault/init",{method:"POST",body:fd})).json();
if(d.ok){
vbText.innerHTML=`${ic("check",{cls:"ic-ok"})} ${window.t("app.created")} ${escapeHtml((d.created||[]).join(", ")||window.t("app.already_full"))}`;
vbInit.style.display="none";
setTimeout(()=>{vaultBanner.classList.remove("show");vbInit.style.display="";checkVault();},2500);
}
}catch(e){}
vbInit.textContent=old;
vbInit.disabled=false;
});

document.getElementById("vbClose").addEventListener("click",()=> vaultBanner.classList.remove("show"));




window.addEventListener("javis-catcolors-change",function repaintConceptLabels(){
const map=window.__javisCatMap||{};
document.querySelectorAll("#conceptLabels .concept-label").forEach(div=>{
const fire=div.querySelector(".cl-fire");
const col=map[div.dataset.cat||""];
if(fire&&col)fire.style.color=col;
});
});





let _catsCache=null;

function renderConceptLabels(categories,total){
const container=document.getElementById("conceptLabels");
container.innerHTML="";
if(categories)_catsCache={categories:categories,total:total};
if(!categories||!categories.length)return;
const denom=total||categories.reduce((s,c)=> s + c.count,0);





const host=container.parentElement;
const pw=(host&&host.clientWidth)||window.innerWidth||900;
const ph=(host&&host.clientHeight)||600;
const hep=pw < 620||ph < 320;
const n=Math.min(categories.length,hep?4:8);
const rx=hep?33:40;
const ry=hep?34:32;
const cy=hep?44:45;


const gap=((hep?104:76)*Math.PI) / 180;
const sweep=Math.PI*2 - gap;
const start=Math.PI / 2 + gap / 2;
for(let i=0;i < n;i++){
const c=categories[i];
const frac=n===1?0.5:i / (n - 1);
const angle=start + frac*sweep;
const x=50 + Math.cos(angle)*rx;
const y=cy + Math.sin(angle)*ry;
const share=denom?Math.round((c.count / denom)*100):0;
const div=document.createElement("div");
div.className="concept-label";
div.style.left=x + "%";
div.style.top=y + "%";


const catKey=c.name.replace(/^\d+\s*[-_.]\s*/,"").trim().toLowerCase();
const catCol=(window.__javisCatMap||{})[catKey];
div.dataset.cat=catKey;
div.innerHTML=`<div class="cl-name">${escapeHtml(c.name.toUpperCase())}</div>` +
`<div class="cl-meta">${c.count} note · <span class="cl-fire"${catCol?` style="color:${catCol}"`:""}>${share}% Vault</span></div>`;

div.style.cursor="pointer";
div.title=window.t("app.spotlight_cluster",{ten:c.name});
div.onclick=()=>{
const g=window.__javisGraph;
if(!g||typeof g.spotlightCategory !=="function")return;
const key=c.name.replace(/^\d+\s*[-_.]\s*/,"").trim().toLowerCase();
const on=g._catFilter===key;
g.spotlightCategory(on?null:c.name);
container.querySelectorAll(".concept-label").forEach(d=> d.classList.remove("cl-active"));
if(!on)div.classList.add("cl-active");
};
container.appendChild(div);
setTimeout(()=> div.classList.add("show"),120 + i*110);
}
}



let _catsT=null;
window.addEventListener("resize",()=>{
if(_catsT)clearTimeout(_catsT);
_catsT=setTimeout(()=>{
if(_catsCache)renderConceptLabels(_catsCache.categories,_catsCache.total);
},220);
});







function loadCustomBrains(){
const brains=JSON.parse(localStorage.getItem("javis.brains")||"[]");

const oldGrp=graphSource.querySelector('optgroup[data-custom-group]');
if(oldGrp)oldGrp.remove();
[...graphSource.querySelectorAll("option[data-custom]")].forEach(o=> o.remove());
if(!brains.length)return;
const grp=document.createElement("optgroup");
grp.label=window.t("app.external_folder");
grp.dataset.customGroup="1";
brains.forEach(b=>{
const opt=document.createElement("option");
opt.value="path:" + b.path;
opt.textContent=b.name;
opt.dataset.custom="1";
grp.appendChild(opt);
});
graphSource.appendChild(grp);
}
function addCustomBrain(path){
const brains=JSON.parse(localStorage.getItem("javis.brains")||"[]");
if(brains.some(b=> b.path===path))return;
const name=path.replace(/[\\/]+$/,"").split(/[\\/]/).pop()||path;
brains.push({name,path});
localStorage.setItem("javis.brains",JSON.stringify(brains));
loadCustomBrains();
}
loadCustomBrains();

(function restoreGraphSource(){
const saved=localStorage.getItem("javis.graphSource");
if(saved&&[...graphSource.options].some(o=> o.value===saved)){
graphSource.value=saved;
}else if(saved&&saved.startsWith("path:")&&saved.length > 5){






const dir=saved.slice(5);
const name=dir.replace(/[\\/]+$/,"").split(/[\\/]/).pop()||dir;
const opt=document.createElement("option");
opt.value=saved;
opt.textContent=name;
opt.dataset.brain="1";
opt.dataset.pending="1";
opt.dataset.brainName=name;
opt.dataset.brainLabel=name;
const grp=graphSource.querySelector("optgroup");
if(grp)graphSource.insertBefore(opt,grp);
else graphSource.appendChild(opt);
graphSource.value=saved;
}else{
graphSource.value="brain";
}


_lastBrain=currentBrainPath();
})();




const folderModal=document.getElementById("folderModal");
const fmList=document.getElementById("fmList");
const fmPath=document.getElementById("fmPath");
const fmHint=document.getElementById("fmHint");
let fmCurrent="";

async function fmBrowse(path){
fmHint.textContent=window.t("common.loading");
try{
const res=await fetch(`/browse?path=${encodeURIComponent(path||"")}`);
const data=await res.json();
fmCurrent=data.path||"";
fmPath.textContent=fmCurrent||window.t("app.drives");
fmList.innerHTML="";
if(data.parent !==null&&data.parent !==undefined){
const up=document.createElement("div");
up.className="fm-row up";
up.innerHTML=`<span class="fm-name">${ic("arrow-up")} ${window.t("app.up_one_level")}</span>`;
up.onclick=()=> fmBrowse(data.parent);
fmList.appendChild(up);
}
(data.dirs||[]).forEach(d=>{
const row=document.createElement("div");
row.className="fm-row";
const mdBadge=d.md?`<span class="fm-md">${d.md} .md</span>`:"";
row.innerHTML=`<span class="fm-name">${ic("folder")} ${escapeHtml(d.name)}</span>${mdBadge}`;
row.onclick=()=> fmBrowse(d.path);
fmList.appendChild(row);
});
fmHint.textContent=data.here_md?window.t("app.md_here",{count:Number(data.here_md)}):(data.error||window.t("app.pick_notes_folder"));
}catch(e){
fmHint.textContent=window.t("models.err")+ " " + e.message;
}
}

document.getElementById("pickFolderBtn").addEventListener("click",()=>{
folderModal.classList.add("open");
fmBrowse("");
});
document.getElementById("fmClose").addEventListener("click",()=> folderModal.classList.remove("open"));
folderModal.addEventListener("click",(e)=>{if(e.target===folderModal)folderModal.classList.remove("open");});
document.getElementById("fmUse").addEventListener("click",()=>{
if(!fmCurrent)return;
addCustomBrain(fmCurrent);
graphSource.value="path:" + fmCurrent;
localStorage.setItem("javis.graphSource",graphSource.value);
folderModal.classList.remove("open");




graphSource.dispatchEvent(new Event("change"));
});
window.addEventListener("resize",()=>{if(javisGraph)javisGraph.resize();});

let _stopBtnTick=0;




const PUMP_IDLE_MS=160;
function pumpAudioLevel(){
let live=false;


const _lvl=voice.getLevel();
if(_lvl > 0)live=true;
if(javisGraph&&(_lvl > 0||(javisGraph.level||0)> 0.001)){javisGraph.setLevel(_lvl);live=true;}
if(_theoLoi)live=true;
if(_theoLoi&&(_stopBtnTick%3)===0)nhipTheoLoi();

if(!live||(_stopBtnTick%10)===0){
updateStopBtn();



if(turn.speaking&&!voice.isSpeaking()&&!voice.isPaused())runActions(turn.ttsEnd());
if(_cauChoLuot.length)guiCauChoLuot();
}
_stopBtnTick++;
if(live)requestAnimationFrame(pumpAudioLevel);
else setTimeout(pumpAudioLevel,PUMP_IDLE_MS);
}
stopBtn.addEventListener("click",stopCurrent);




let _thinkingActive=false;





const SKY_DARK={
stars:["#ffffff","#c9b3ff","#b8a3ff","#d6c9ff"],
starOp:"lighter",
starMax:0.85,
haloIn:[140,90,230],
haloMid:[90,60,170],
haloOut:"rgba(8,6,20,0)",
haloBase:0.10,haloGain:0.12,
grid:[165,115,230],gridBase:0.13,gridGain:0.10,
ring:[70,200,255],ringGain:1,
};
const SKY_LIGHT={

stars:["#8e86a6","#a79ab8","#b9a99a","#7e7694"],
starOp:"source-over",
starMax:0.42,
haloIn:[124,58,237],
haloMid:[232,93,31],
haloOut:"rgba(255,255,255,0)",
haloBase:0.05,haloGain:0.07,
grid:[96,74,150],gridBase:0.13,gridGain:0.08,
ring:[20,110,160],ringGain:1.5,
};

function initStarfield(){
const cv=document.getElementById("starfield");
if(!cv)return;
const ctx=cv.getContext("2d");
let stars=[];
let sky=SKY_DARK;
let cssW=0,cssH=0,dpr=1,lastDraw=0;
const STAR_IDLE_MS=250;
const STAR_PARKED_MS=400;
let watchingSize=false;
let sizeDirty=true;
const rgba=(c,a)=> `rgba(${c[0]},${c[1]},${c[2]},${a})`;

function paintStars(){

stars.forEach(s=>{s.c=sky.stars[s.ci%sky.stars.length];});
}

function resize(){
const rect=cv.parentElement.getBoundingClientRect();
cssW=Math.round(rect.width);
cssH=Math.round(rect.height);


dpr=Math.min(window.devicePixelRatio||1,1.5);
cv.width=Math.max(1,Math.round(cssW*dpr));
cv.height=Math.max(1,Math.round(cssH*dpr));
cv.style.width=cssW + "px";
cv.style.height=cssH + "px";
ctx.setTransform(dpr,0,0,dpr,0,0);

const count=Math.max(40,Math.floor((cssW*cssH) / 16000));
stars=Array.from({length:count},()=>({
x:Math.random()*cssW,
y:Math.random()*cssH,
r:Math.random()*1.0 + 0.2,
tw:Math.random()*Math.PI*2,
sp:Math.random()*0.04 + 0.006,
ci:Math.floor(Math.random()*4),
c:"#ffffff",
}));
paintStars();
}
resize();
window.addEventListener("resize",resize);
if(typeof ResizeObserver==="function"){
try{new ResizeObserver(()=>{sizeDirty=true;}).observe(cv.parentElement);watchingSize=true;}catch(e){}
}


function syncSky(light){sky=light?SKY_LIGHT:SKY_DARK;paintStars();}
window.addEventListener("javis-theme-change",e=> syncSky(!!(e&&e.detail&&e.detail.light)));
syncSky(document.documentElement.getAttribute("data-theme")==="light");


const isParked=()=> document.hidden||document.body.classList.contains("in-console");

const wake=()=>{if(isParked())setTimeout(wake,STAR_PARKED_MS);else requestAnimationFrame(draw);};
function draw(now){


const parked=isParked();


const lvl=parked?0:voice.getLevel();
const active=!parked&&(lvl > 0.01||_thinkingActive);




const interval=active?33:STAR_IDLE_MS;
const wait=now?interval -(now - lastDraw):0;





if(active)requestAnimationFrame(draw);
else setTimeout(wake,parked?STAR_PARKED_MS:Math.max(16,wait > 0?wait:interval));
if(parked||wait > 0)return;
const dt=(now&&lastDraw)?Math.min(now - lastDraw,1000):(active?33:66);
lastDraw=now||0;


if(sizeDirty){
sizeDirty=!watchingSize;
const rect=cv.parentElement.getBoundingClientRect();
const pw=Math.round(rect.width),ph=Math.round(rect.height);
if(pw > 0&&(cssW !==pw||cssH !==ph))resize();
}
if(!cssW)return;

const twStep=dt / (active?33:66);
ctx.clearRect(0,0,cssW,cssH);


const cx=cssW / 2,cy=cssH / 2;
const rr=Math.min(cssW,cssH)*(0.6 + lvl*0.15);
const g=ctx.createRadialGradient(cx,cy,0,cx,cy,rr);
const a=sky.haloBase + lvl*sky.haloGain;
g.addColorStop(0,rgba(sky.haloIn,a));
g.addColorStop(0.5,rgba(sky.haloMid,a*0.4));
g.addColorStop(1,sky.haloOut);
ctx.fillStyle=g;
ctx.fillRect(0,0,cssW,cssH);





const horizonY=cssH*(cssH < 320?0.86:0.72);
const vpX=cssW / 2;
ctx.strokeStyle=rgba(sky.grid,sky.gridBase + lvl*sky.gridGain);
ctx.lineWidth=1;
const cols=18;
for(let i=0;i <=cols;i++){
const fx=(i / cols)*cssW;
ctx.beginPath();ctx.moveTo(fx,cssH);ctx.lineTo(vpX,horizonY);ctx.stroke();
}
const rows=9;
for(let j=1;j <=rows;j++){
const t=j / rows;
const y=horizonY +(cssH - horizonY)*(t*t);
ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(cssW,y);ctx.stroke();
}


if(_thinkingActive){
const now=Date.now();
const ringCount=2;
for(let i=0;i < ringCount;i++){
const phase=((now / 1700)+ i / ringCount)%1;
const r=phase*Math.min(cssW,cssH)*0.5;
const alpha=(1 - phase)*0.15*sky.ringGain;
ctx.strokeStyle=rgba(sky.ring,alpha);
ctx.lineWidth=1.4;
ctx.beginPath();
ctx.arc(cx,cy,r,0,Math.PI*2);
ctx.stroke();
}
}


ctx.globalCompositeOperation=sky.starOp;
stars.forEach(s=>{
s.tw +=s.sp*twStep;
const tw=(Math.sin(s.tw)*0.35 + 0.45)*(1 + lvl*0.6);
ctx.globalAlpha=Math.min(sky.starMax,tw);
ctx.fillStyle=s.c;
ctx.beginPath();
ctx.arc(s.x,s.y,s.r,0,Math.PI*2);
ctx.fill();
});
ctx.globalAlpha=1;
ctx.globalCompositeOperation="source-over";
}
draw();
}




const learnBtn=document.getElementById("learnBtn");
const memResult=document.getElementById("memResult");
const memCount=document.getElementById("memCount");
const autoLearnToggle=document.getElementById("autoLearnToggle");

let reflecting=false;
let turnsSinceReflect=0;
const AUTO_LEARN_EVERY=6;


let autoLearn=localStorage.getItem("javis.autoLearn")!=="off";
if(autoLearnToggle){
autoLearnToggle.checked=autoLearn;
autoLearnToggle.addEventListener("change",()=>{
autoLearn=autoLearnToggle.checked;
localStorage.setItem("javis.autoLearn",autoLearn?"on":"off");
});
}

async function loadMemStats(){
if(!memCount)return;
try{
const d=await(await fetch(`/memory/stats?brain=${encodeURIComponent(currentBrainPath())}`)).json();
memCount.textContent=d.facts??0;
}catch(e){}
}




function _setStat(id,n){
const el=document.getElementById(id);
if(!el)return;
const prev=parseInt(el.textContent,10);
el.textContent=n;
if(!isNaN(prev)&&n > prev){
el.classList.remove("bump");void el.offsetWidth;el.classList.add("bump");
}
}
async function loadBrainStats(){
const b=encodeURIComponent(currentBrainPath());
try{
const[a,s,w]=await Promise.all([
fetch(`/agents?brain=${b}`).then(r=> r.json()).catch(()=>({})),
fetch(`/skills?brain=${b}`).then(r=> r.json()).catch(()=>({})),
fetch(`/workflows?brain=${b}`).then(r=> r.json()).catch(()=>({})),
]);
_setStat("statAgents",(a.agents||[]).length);
_setStat("statSkills",(s.skills||[]).length);
_setStat("statWorkflows",(w.workflows||[]).length);
}catch(e){}
}
window.loadBrainStats=loadBrainStats;

document.querySelectorAll(".bstat").forEach(btn=>
btn.addEventListener("click",()=>{
if(window.openStudio)window.openStudio(btn.dataset.tab);
}));

async function doReflect(auto){
if(reflecting)return;
reflecting=true;
turnsSinceReflect=0;
if(!auto&&learnBtn){learnBtn.disabled=true;learnBtn.innerHTML=ic("brain")+ " " + window.t("app.learning");}
if(memResult)memResult.innerHTML=auto?ic("brain")+ " " + window.t("app.learning_bg"):window.t("app.learning_msg");
try{
const fd=new FormData();
fd.append("brain",currentBrainPath());
const d=await(await fetch("/reflect",{method:"POST",body:fd})).json();
if(d.ok){
if(memResult)memResult.innerHTML=(auto?ic("brain")+ " " + window.t("app.selflearn_prefix")+ " ":"")+ escapeHtml(d.summary||window.t("app.learned_done"));
if(d.facts !=null&&memCount)memCount.textContent=d.facts;
}else{
if(memResult)memResult.innerHTML=ic("triangle-alert",{cls:"ic-warn"})+ " " + escapeHtml(d.error||window.t("app.learn_failed"));
}
}catch(e){
if(memResult)memResult.innerHTML=ic("triangle-alert",{cls:"ic-warn"})+ " " + window.t("app.err_net");
}finally{
reflecting=false;
if(!auto&&learnBtn){learnBtn.innerHTML=ic("brain")+ " " + window.t("app.learn_from_convo");learnBtn.disabled=false;}
}
}


if(learnBtn)learnBtn.addEventListener("click",()=> doReflect(false));




function maybeAutoLearn(){
if(!learnBtn)return;
turnsSinceReflect++;
if(autoLearn&&!reflecting&&turnsSinceReflect >=AUTO_LEARN_EVERY){
doReflect(true);
}
}




let pendingAttachments=[];

let _quote=null;
const attachBar=document.getElementById("attachBar");
const fileInput=document.getElementById("fileInput");
const dropOverlay=document.getElementById("dropOverlay");





let pinnedNote=null;
const PIN_KEY="javis.pinnedNote";

function _pinSave(){
try{
if(pinnedNote)localStorage.setItem(PIN_KEY,JSON.stringify(pinnedNote));
else localStorage.removeItem(PIN_KEY);
}catch(e){}
}
function _pinRestore(){
try{
const raw=localStorage.getItem(PIN_KEY);
const p=raw?JSON.parse(raw):null;

if(p&&p.abs&&p.brain===currentBrainPath())pinnedNote=p;
}catch(e){}
}



let attachNote="";
function renderChips(){
try{updateStopBtn();}catch(e){}
attachBar.classList.toggle("has-items",pendingAttachments.length > 0||!!pinnedNote||!!attachNote||!!_quote);
attachBar.innerHTML="";
if(_quote&&window.JavisQuote){
const chip=document.createElement("div");
chip.className="attach-chip quote-chip";
chip.title=_quote.text.slice(0,600);
chip.innerHTML=`<div class="chip-ico">${ic("quote")}</div>`
+ `<div class="chip-info"><span class="chip-name">${escapeHtml(window.JavisQuote.xemTruoc(_quote.text))}</span>`
+ `<span class="chip-meta">${escapeHtml(window.t("app.quote_meta"))}</span></div>`
+ `<button class="chip-x" data-unquote="1" title="${escapeHtml(window.t("app.quote_remove"))}"`
+ ` aria-label="${escapeHtml(window.t("app.quote_remove"))}">${ic("x")}</button>`;
attachBar.appendChild(chip);
}
if(pinnedNote){
const chip=document.createElement("div");
chip.className="attach-chip pinned";
chip.setAttribute("role","button");
chip.tabIndex=0;
chip.title=`${pinnedNote.abs}\n${window.t("app.pin_title")}`;
chip.innerHTML=`<div class="chip-ico">${ic("file-text")}</div>`
+ `<div class="chip-info"><span class="chip-name">${escapeHtml(pinnedNote.name)}</span>`
+ `<span class="chip-meta">${window.t("app.pin_meta")}</span></div>`
+ `<span class="chip-edit" aria-hidden="true">${ic("pen-line")}</span>`
+ `<button class="chip-x" data-unpin="1" title="${window.t("app.unpin_file")}">${ic("x")}</button>`;


chip.addEventListener("click",(e)=>{
if(e.target.closest&&e.target.closest(".chip-x"))return;
reopenPinnedNote();
});
chip.addEventListener("keydown",(e)=>{
if(e.key !=="Enter"&&e.key !==" ")return;
e.preventDefault();
reopenPinnedNote();
});
attachBar.appendChild(chip);
}
pendingAttachments.forEach((a,i)=>{
const chip=document.createElement("div");
chip.className="attach-chip" +(a.uploading?" uploading":"")+(a.loi?" loi":"");



const _tUrl=a.kind==="image"?(a.url||a.preview||""):"";
const thumb=_tUrl
?`<a class="jv-img-link chip-thumb" href="${escapeHtml(_tUrl)}"`
+ ` data-img-ten="${escapeHtml(a.name||"")}" target="_blank"`
+ ` rel="noopener" data-i18n-title="chat.att_zoom"`
+ ` title="${escapeHtml(t("chat.att_zoom"))}">`
+ `<img src="${escapeHtml(_tUrl)}" alt=""></a>`
:`<div class="chip-ico">${a.uploading?ic("loader",{cls:"ic-spin"}):ic("file-text")}</div>`;
const meta=a.uploading
?(a.statusText||window.t("app.att_processing"))
:(a.statusText?a.statusText:(fmtSize(a.size)+(a.folder?` → ${escapeHtml(a.folder)}`:"")));
const _nutTaiLai=(a.loi&&a.file&&!a.uploading)
?`<button class="chip-retry" data-i="${i}" title="${escapeHtml(window.t("app.att_retry"))}" aria-label="${escapeHtml(window.t("app.att_retry"))}">${ic("rotate-cw")}</button>`
:"";
chip.innerHTML=`${thumb}<div class="chip-info"><span class="chip-name">${escapeHtml(a.name)}</span><span class="chip-meta">${meta}</span></div>${_nutTaiLai}<button class="chip-x" data-i="${i}">${ic("x")}</button>`;
attachBar.appendChild(chip);
});
if(attachNote){
const note=document.createElement("div");
note.className="attach-note";
note.textContent=attachNote;
attachBar.appendChild(note);
}
attachBar.querySelectorAll(".chip-retry").forEach(b=>
b.addEventListener("click",()=> taiLaiDinhKem(+b.dataset.i)));
attachBar.querySelectorAll(".chip-x").forEach(b=>
b.addEventListener("click",()=>{
if(b.dataset.unquote){_quote=null;renderChips();}
else if(b.dataset.unpin)JavisPin.clear();
else removeAttachment(+b.dataset.i);
}));
}









function reopenPinnedNote(){
if(!pinnedNote||!pinnedNote.rel)return;
const rel=pinnedNote.rel;
try{
if(typeof window.JavisOpenNoteAt==="function"&&window.JavisOpenNoteAt(rel,pinnedNote.name))return;
}catch(e){}
if(typeof window.JavisEditFile==="function"){window.JavisEditFile(rel);return;}
if(typeof window.JavisOpenFiles==="function")window.JavisOpenFiles(rel);
}


const JavisPin={
get(){return pinnedNote;},
set(note){
if(!note||!note.abs)return;
pinnedNote={name:note.name||note.rel||"",rel:note.rel||"",
abs:note.abs,brain:currentBrainPath()};
_pinSave();renderChips();
},
clear(){pinnedNote=null;_pinSave();renderChips();},
};
window.JavisPin=JavisPin;
function fmtSize(b){
if(b < 1024)return b + " B";
if(b < 1048576)return(b / 1024).toFixed(0)+ " KB";
return(b / 1048576).toFixed(1)+ " MB";
}
function removeAttachment(i){
const a=pendingAttachments[i];
if(a&&a.preview)URL.revokeObjectURL(a.preview);
pendingAttachments.splice(i,1);
attachNote="";
renderChips();
}
function clearAttachments(){
pendingAttachments.forEach(a=>{if(a.preview)URL.revokeObjectURL(a.preview);});
pendingAttachments=[];
attachNote="";
renderChips();
}













const TAI_THU_LAI=window.JavisUpload.RETRIES;
function guiUpload(fd,onTien,opt){return window.JavisUpload.send(fd,onTien,opt);}

async function uploadFile(file,att){
const isImg=file.type.startsWith("image/");
let _xong=null;
const moi=!att;
if(moi){
att={
name:file.name||"paste.png",
kind:isImg?"image":"file",
preview:isImg?URL.createObjectURL(file):null,
path:null,size:file.size,sources:null,attachments:null,
};
}

att.file=file;


if(!file.size){
att.uploading=false;att.loi=true;att.statusText=window.t("app.att_empty");
att.xong=Promise.resolve();
if(moi)pendingAttachments.push(att);
renderChips();
return;
}
att.uploading=true;att.loi=false;att.statusText=window.t("app.att_uploading");

att.xong=new Promise(r=>{_xong=r;});
if(moi)pendingAttachments.push(att);
attachNote="";
renderChips();
try{
await _taiLen(file,att);
}finally{
att.uploading=false;
renderChips();
if(_xong)_xong();
}
}
function _mb(b){return(b / 1048576).toFixed(1).replace(/\.0$/,"");}
async function _taiLen(file,att){

let ve=0;
const onTien=(daGui,tong)=>{
if(daGui < 0)att.statusText=window.t("app.att_saving");
else{
const pct=tong?Math.min(99,Math.floor(daGui*100 / tong)):0;
att.statusText=tong >=1048576
?window.t("app.att_progress_mb",{pct,done:_mb(daGui),total:_mb(tong)})
:window.t("app.att_progress",{pct});
}

const bay=Date.now();
if(daGui < 0||bay - ve > 250){ve=bay;renderChips();}
};
for(let lan=0;;lan++){
const fd=new FormData();
fd.append("file",file,att.name);
fd.append("brain",currentBrainPath());
let resp;
try{
resp=await guiUpload(fd,onTien);
}catch(e){
const kind=(e&&e.kind)||(e&&e.name==="TypeError"?"client":"net");
if(kind==="client"){
try{console.error("[upload] browser-side error:",e);}catch(_e){}
att.loi=true;
att.statusText=window.t("app.att_client_err",{msg:String((e&&(e.detail||e.message))||e).slice(0,80)});
return;
}


if(kind !=="server"&&lan < TAI_THU_LAI){
att.statusText=window.t("app.att_retrying",{n:lan + 2});
renderChips();
await new Promise(r=> setTimeout(r,1500*(lan + 1)));
continue;
}
att.loi=true;
att.statusText=kind==="server"?window.t("app.att_server_slow")
:kind==="stall"?window.t("app.att_stalled"):window.t("app.err_net_low");
return;
}
if(resp.status < 200||resp.status >=300){
att.loi=true;
att.statusText=window.t("app.att_server_err",{code:resp.status});
return;
}
let up=null;
try{up=JSON.parse(resp.text);}catch(e){}
if(!up||!up.ok){
att.loi=true;
att.statusText=up&&up.error?(window.t("app.err_low")+ ": " + up.error):window.t("app.att_upload_err");
return;
}
att.path=up.staged;att.name=up.name;att.size=up.size;att.kind=up.kind;
att.url=up.url||"";
att.sources=up.sources;att.attachments=up.attachments;
att.statusText="";
return;
}
}
function taiLaiDinhKem(i){
const a=pendingAttachments[i];
if(!a||a.uploading||!a.file)return;
uploadFile(a.file,a);
}

const attachBtn=document.getElementById("attachBtn");
if(attachBtn)attachBtn.addEventListener("click",()=> fileInput.click());
fileInput.addEventListener("change",()=>{
[...fileInput.files].forEach(f=> uploadFile(f));
fileInput.value="";
});


window.JavisAttach={
pick:()=> fileInput.click(),
upload:(f)=> uploadFile(f),
addBrainFile:(it)=>{
if(!it||!it.path||pendingAttachments.some(a=> a.path===it.path))return;
pendingAttachments.push({name:it.name,kind:it.kind||"file",preview:null,url:it.url||null,path:it.path,
size:it.size||0,sources:null,attachments:null,uploading:false,loi:false,xong:Promise.resolve()});
renderChips();
},
note:(s)=>{attachNote=String(s||"");renderChips();},
};





function pasteAsTxt(text){
uploadFile(window.JavisPaste.textFile(text));
}
document.addEventListener("paste",(e)=>{
const items=e.clipboardData?.items;
if(!items)return;
for(const it of items){
if(it.kind==="file"){
const f=it.getAsFile();
if(f){chupFile(f).then(uploadFile);e.preventDefault();}
}
}

if(e.defaultPrevented||e.target !==chatInput)return;
const paste=window.JavisPaste;
const txt=e.clipboardData.getData("text/plain")||"";
if(!paste||!paste.isLong(txt))return;
e.preventDefault();
const range={start:chatInput.selectionStart,end:chatInput.selectionEnd};
paste.offer(txt,(value)=> paste.insertAt(chatInput,range,value),pasteAsTxt);
});





const inLocalDrop=(e)=> !!(e.target&&e.target.closest&&e.target.closest("[data-localdrop]"));
let dragDepth=0;
window.addEventListener("dragenter",(e)=>{
if(e.dataTransfer&&[...e.dataTransfer.types].includes("Files")){
dragDepth++;if(!inLocalDrop(e))dropOverlay.classList.add("show");
}
});


window.addEventListener("dragover",(e)=>{
e.preventDefault();
if(inLocalDrop(e))dropOverlay.classList.remove("show");
else if(dragDepth > 0)dropOverlay.classList.add("show");
});
window.addEventListener("dragleave",()=>{if(--dragDepth <=0){dragDepth=0;dropOverlay.classList.remove("show");}});
window.addEventListener("drop",(e)=>{
dragDepth=0;dropOverlay.classList.remove("show");
if(inLocalDrop(e))return;
e.preventDefault();

if(e.dataTransfer?.files)[...e.dataTransfer.files].map(chupFile).forEach(p=> p.then(f=> uploadFile(f)));
});




function chupFile(f){
let doc;
try{doc=f.arrayBuffer();}catch(err){return Promise.resolve(f);}
return Promise.resolve(doc).then((buf)=>(buf&&buf.byteLength
?new File([buf],f.name||"anh-keo-tha.png",{type:f.type||"application/octet-stream",lastModified:f.lastModified||Date.now()})
:f)).catch(()=> f);
}





function chatInputCap(){
return document.body.classList.contains("on-chat")?Math.round(window.innerHeight*0.4):200;
}
chatInput.addEventListener("input",()=>{

if(isProcessing)syncActiveUI();else updateStopBtn();
chatInput.style.height="auto";




chatInput.style.height=Math.min(chatInput.scrollHeight,chatInputCap())+ "px";
sendTypingHint();
try{if(chatSuggest)chatSuggest.onInput();}catch(e){}
});


let _typingHintAt=0,_typingHintSid="";
function sendTypingHint(){

const sid=savedSessionId,now=Date.now();
const open=!!ws&&ws.readyState===WebSocket.OPEN;
const due=sid !==_typingHintSid||now - _typingHintAt >=20000;
if(sid&&open&&due&&!isProcessing&&chatInput.value.trim()){
_typingHintAt=now;_typingHintSid=sid;
try{ws.send(JSON.stringify({action:"typing",session_id:sid}));}catch(e){}
}
}


const chatInputComposing=window.JavisActs.trackComposition(chatInput);



const chatSuggest=window.JavisSuggest?window.JavisSuggest.attach({
input:()=> chatInput,
composing:()=> chatInputComposing(),
maxHeight:()=> chatInputCap(),

quiet:()=> handsFreeActive()||!!document.querySelector("#hudVoice.dictating"),
}):null;
function dropSuggest(){try{if(chatSuggest)chatSuggest.clear();}catch(e){}}
chatInput.addEventListener("keydown",(e)=>{
if(chatSuggest&&chatSuggest.onKeydown(e))return;
if(window.JavisActs.enterSends(e,chatInputComposing())){e.preventDefault();sendMessage();}
});
sendBtn.addEventListener("click",()=> sendMessage());


let handsFree=false;




function tatRanhTay(){
adaptive.cancel();adaptiveContinuation="";
adaptiveOutbox.clear();
attention.stop();_liveWaitingWake=false;_liveBusyUntil=0;
_liveToolCount=0;
liveWake.cancelListening();
_sendEpoch++;
clearTimeout(_tinChoTimer);_tinChoTimer=null;_tinChoLuot=null;
_cauChoLuot=[];_cauChoOpts=null;
clearTimeout(_tinDutMangTimer);_tinDutMangTimer=null;_tinDutMang=[];
_choTaiLen=null;_tuGiong=false;
handsFree=false;
voice.handsFree=false;
voiceBtn.classList.remove("handsfree");



try{
_callMuted=false;voice.muted=false;
_callSid=null;
if(callBar)callBar.hide();
voiceBtn.classList.remove("in-call");
voiceBtn.title=window.t("bar.mic");
voiceBtn.setAttribute("aria-label",window.t("bar.mic"));
if(_callInfo&&_callInfo.voice_mode)datCheDoGiong(_callInfo.voice_mode);

tatNgheAmLuong();
if(window.JavisScreenAwake)window.JavisScreenAwake.release();
if(_liveSom){clearTimeout(_liveSom.henHuy);_liveSom=null;}
_cuocGoiDaNoi=false;
}catch(e){}
voice.cancelListening();
voice.stopSpeaking();
tatLive();

try{if(window.JavisVoiceLive&&window.JavisVoiceLive.release)window.JavisVoiceLive.release();}catch(e){}
runActions(turn.micOff());
updateVoiceFocus();
try{if(window.JavisTts)window.JavisTts.set(false);}catch(e){}
try{updateStopBtn();}catch(e){}
}



function alertMic(err){
if(err==="not-allowed"){



if(!window.isSecureContext){
alert(window.t("app.mic_insecure")+ "\n" + "\n"
+ window.t("app.mic_insecure_fix"));
}else{
alert(window.t("app.mic_denied")+ "\n" + "\n"
+ window.t("app.mic_denied_fix"));
}
}else if(err==="audio-capture"){

alert(window.t("app.mic_none")+ "\n" + "\n"
+ window.t("app.mic_none_fix"));
}else if(err==="service-not-allowed"){
alert(window.t("app.mic_service_blocked")+ "\n" + "\n"
+ window.t("app.mic_service_blocked_fix"));
}else if(err==="not-supported"){
alert(window.t("app.mic_unsupported"));
}


}
voiceBtn.addEventListener("click",()=>{
if(voiceMode !=="live"&&!voice.isSupported()){alert(window.t("app.voice_unsupported"));return;}
handsFree=!handsFree;
if(handsFree)attention.start();
voiceBtn.classList.toggle("handsfree",handsFree);
updateStopBtn();
if(handsFree){

_callMuted=false;
_callSid=savedSessionId||null;
voiceBtn.classList.add("in-call");
voiceBtn.title=window.t("call.hangup");
voiceBtn.setAttribute("aria-label",window.t("call.hangup"));
if(callBar){callBar.show(tenDuongGoi());capNhatThanhGoi();}

try{if(window.JavisScreenAwake)window.JavisScreenAwake.hold();}catch(e){}
}
voice.handsFree=handsFree&&voiceMode !=="live";



try{if(window.JavisTts)window.JavisTts.set(handsFree);}catch(e){}

if(voiceMode==="live"){


if(handsFree){try{if(window.JavisVoiceLive&&window.JavisVoiceLive.unlock)window.JavisVoiceLive.unlock();}catch(e){}}

if(handsFree)batLive(layMoDauGoiDen());
else tatRanhTay();
return;
}
if(handsFree){
adaptive.start();
voice.startListening();
}else{
tatRanhTay();
}
});






(function(){
const ep=parseInt(localStorage.getItem("javis.endpoint")||"1200",10);
turn.opts.minDelay=[500,800,1200].includes(ep)?ep:1200;
voice.bargeEnabled=true;
})();


setInterval(()=>{




tickVoiceFocus();
voice.handsFree=handsFree&&voiceMode !=="live"&&!attention.waiting();








if(handsFree&&voiceMode !=="live"&&!voice.isListening&&(!voice.isSpeaking()||voice._awaitingFirstAudio)
&&!voice.isTranscribing&&adaptive.canListen()
&&!(voice.micHong&&voice.micHong())){
voice.startListening(true,!!voice._awaitingFirstAudio);
}
},500);

document.getElementById("voiceFocusResume").addEventListener("click",()=>{

try{if(voiceMode==="live"&&window.JavisVoiceLive&&window.JavisVoiceLive.unlock)window.JavisVoiceLive.unlock();}catch(e){}
resumeVoiceFocus();
});



document.addEventListener("keydown",(e)=>{
if(e.code==="Escape"){


tatRanhTay();
try{if(window.JavisTts)window.JavisTts.set(false);}catch(e2){}
if(typeof closeNodePopup==="function")closeNodePopup();
}
});


document.getElementById("resetBtn").addEventListener("click",()=>{
tatRanhTay();
if(ws&&ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({action:"reset"}));
chatArea.innerHTML="";
convo=[];savedSessionId=null;
persistSession();
});





const voiceSel=document.getElementById("voiceSel");
const rateSel=document.getElementById("rateSel");
const savedVoice=localStorage.getItem("javis.voice")||"en-US-EmmaMultilingualNeural";
const savedRate=parseFloat(localStorage.getItem("javis.rate")||"1.10");


function recLangTheoGiaoDien(){

try{
var forced=localStorage.getItem("rei.stt_lang");
if(forced==="en-US"||forced==="tr-TR"||forced==="vi-VN")return forced;
}catch(e){}
try{
var l=window.JavisI18n&&window.JavisI18n.lang();
if(l==="en")return "en-US";
if(l==="tr")return "tr-TR";
}catch(e){}
return "tr-TR";
}
function rateToPct(r){const p=((r - 1)*100).toFixed(0);return(p >=0?"+":"")+ p + "%";}


function _chonHoacDau(sel,val){
if(!sel)return val;
sel.value=val;
if(!sel.value)sel.selectedIndex=0;
return sel.value;
}
const voiceNow=_chonHoacDau(voiceSel,savedVoice);
const recNow=recLangTheoGiaoDien();


let rateNow=savedRate;
if(rateSel){
let gan=null;
Array.from(rateSel.options).forEach(o=>{
const x=parseFloat(o.value);
if(gan===null||Math.abs(x - savedRate)< Math.abs(gan - savedRate))gan=x;
});
if(gan !==null){rateNow=gan;rateSel.value=gan.toFixed(2);}
}
voice.setVoice(voiceNow);voice.setRate(rateToPct(rateNow));voice.setRecognitionLang(recNow);
if(voiceSel)voiceSel.addEventListener("change",()=>{
voice.setVoice(voiceSel.value);localStorage.setItem("javis.voice",voiceSel.value);
});
if(rateSel)rateSel.addEventListener("change",()=>{
const r=parseFloat(rateSel.value);
voice.setRate(rateToPct(r));localStorage.setItem("javis.rate",r.toString());
});
window.addEventListener("javis:i18n",()=>{
const lang=recLangTheoGiaoDien();
if(lang===voice.lang&&!voice.langAuto)return;
tatRanhTay();
voice.setRecognitionLang(lang);
});


window.JavisVoiceSample=()=> voice.speak(window.t("app.voice_sample"),{force:true});




function resumeAudio(){
try{voice._ensureCtx();}catch(e){}
}
document.addEventListener("click",resumeAudio,{once:true});
document.addEventListener("keydown",resumeAudio,{once:true});





const ENGINE_LABEL={
"anthropic-cli":"Claude Code","openai-oauth":"ChatGPT","openrouter":"OpenRouter",
"openai":"OpenAI","anthropic-api":"Anthropic","gemini":"Gemini","groq":"Groq",
"deepseek":"DeepSeek","ollama":"Ollama",


"grok-cli":"Grok Build","antigravity-cli":"Antigravity",

"openai-compat":"OpenAI Compatible","anthropic-compat":"Anthropic Compatible",
};













const CTX_PATH_LABEL={
legacy:"app.ctx_legacy",sources:"app.ctx_sources",fast:"app.ctx_fast",
readonly:"app.ctx_readonly",orchestrator:"app.ctx_orchestrator",write:"app.ctx_write",
workflow:"app.ctx_workflow",


bot:"app.ctx_bot",
};
function _renderCtxLine(msgEl,data){


if(!msgEl||!data||!(data.ctx_path||data.engine))return;
const cu=data.ctx_path==="legacy";
const old=msgEl.querySelector(".msg-ctx");
if(old)old.remove();
const el=document.createElement("div");


el.className="msg-ctx" +(data.ctx_path&&!cu?" saved":"");


el.dataset.usageGoto="usage";
const phan=[];
if(data.engine){

phan.push((ENGINE_LABEL[data.engine]||data.engine)
+(data.model?" · " + _shortModel(data.model):""));
}
if(data.ctx_path)phan.push(CTX_PATH_LABEL[data.ctx_path]?window.t(CTX_PATH_LABEL[data.ctx_path]):data.ctx_path);

el.textContent=phan.join(" · ");
const chuThich=[];
if(data.engine){
chuThich.push(window.t("app.ctx_engine",{model:data.model?": " + data.model:""}));
}
if(data.ctx_path){
chuThich.push(cu?window.t("app.ctx_hint_full")
:window.t("app.ctx_hint_saving"));
}
el.title=chuThich.join("\n");
msgEl.appendChild(el);
}

async function refreshTgStatus(){
const el=document.getElementById("setTgStatus");
if(!el)return;
try{
const s=await(await fetch("/telegram/status")).json();
if(!s.enabled)el.innerHTML=ic("circle",{cls:"ic-fill ic-dim"})+ " " + window.t("settings.tag_off");
else if(!s.token_set)el.innerHTML=ic("triangle-alert",{cls:"ic-warn"})+ " " + window.t("app.tg_no_token");
else el.innerHTML=s.running?ic("circle",{cls:"ic-fill ic-ok"})+ " " + window.t("kanban.st_running")+(s.chat_id?" " + window.t("app.tg_only_chat")+ " " + s.chat_id:" " + window.t("app.tg_everyone")):ic("loader")+ " " + window.t("app.tg_not_running");


if(s.loi_menu_lenh)el.innerHTML +='<div class="set-note">' + ic("triangle-alert",{cls:"ic-warn"})+ " " + escapeHtml(s.loi_menu_lenh)+ "</div>";
}catch(e){el.textContent="";}
}





const _PROV_LABEL={cli:"Claude Code",codex:"ChatGPT",openrouter:"OpenRouter",openai:"OpenAI","anthropic-api":"Anthropic",gemini:"Gemini",groq:"Groq",deepseek:"DeepSeek"};
function _fmtTok(n){
n=+n||0;
if(n >=1e6)return(n / 1e6).toFixed(n >=1e7?0:1)+ "M";
if(n >=1e3)return(n / 1e3).toFixed(n >=1e4?0:1)+ "k";
return "" + n;
}
function _shortModel(m){return(m||"").split("/").pop().replace(/^(claude-|gpt-)/,"").slice(0,22);}
async function refreshUsage(){
const el=document.getElementById("usagePanel");if(!el)return;
let d;try{d=await(await fetch("/usage")).json();}catch(e){return;}

let src=d.today,scope=window.t("app.usage_today");
if((!src||!(src.items||[]).length)&&d.all_time&&(d.all_time.items||[]).length){src=d.all_time;scope=window.t("app.usage_alltime");}
const items=(src&&src.items)||[];
const tot=(src&&src.total)||{in:0,out:0,cost:0};
const row=(nameHtml,tok,extra)=> `<div style="display:flex;justify-content:space-between;gap:6px;font-size:11px;padding:1px 0;${extra||""}"><span style="color:var(--text2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${nameHtml}</span><span style="color:#7aa2ff;white-space:nowrap;font-variant-numeric:tabular-nums">${tok}</span></div>`;
let html;
if(!items.length){
html=`<div class="mcp-item dim">${window.t("app.usage_none_today")}</div>`;
}else{
html=items.map(i=>{
const lbl=_PROV_LABEL[i.provider]||escapeHtml(i.provider);
const cost=i.cost > 0?` · $${i.cost.toFixed(i.cost < 0.01?4:2)}`:"";
const nm=`${escapeHtml(lbl)} <span class="dim">${escapeHtml(_shortModel(i.model))}</span>`;
return row(nm,`${_fmtTok(i.in)}↑ ${_fmtTok(i.out)}↓${cost}`);
}).join("");
html +=row(`<b>${window.t("app.usage_total")} ${scope}</b>`,`<b>${_fmtTok(tot.in)}↑ ${_fmtTok(tot.out)}↓${tot.cost > 0?" · $" + tot.cost.toFixed(2):""}</b>`,"border-top:1px solid var(--hairline);margin-top:2px;padding-top:3px");
}
html +=await _usageSavingRow();
if(d.openrouter&&d.openrouter.remaining !=null){
html +=row(window.t("app.or_remaining"),`$${(+d.openrouter.remaining).toFixed(2)}`,"margin-top:4px;color:var(--green)");
}
el.innerHTML=html;
}









let _savingCache={at:0,html:""};
async function _usageSavingRow(){
const now=Date.now();
if(now - _savingCache.at < 60000)return _savingCache.html;
let d;
try{d=await(await fetch("/runtime/muc")).json();}
catch(e){return _savingCache.html;}
const ten=((d.danh_sach||[]).find(p=> p.id===d.muc)||{}).nhan
||(d.muc==="custom"?window.t("app.saving_custom"):"?");
const dod=d.do_duoc||{};
const uoc=((d.uoc_tinh||{}).muc||{})[d.muc]||{};

let phu;
if(dod.du_du_lieu)phu=window.t("app.saving_measured",{p:dod.phan_tram});
else if(d.muc==="off")phu=window.t("app.saving_off");
else if(uoc.phan_tram)phu=window.t("app.saving_est",{p:uoc.phan_tram});
else phu=window.t("app.saving_unknown");
const html=`<div style="display:flex;justify-content:space-between;gap:6px;font-size:11px;padding:3px 0 0;margin-top:3px;border-top:1px solid var(--hairline);cursor:pointer" data-usage-goto="usage" title="${window.t("app.open_usage_page")}">`
+ `<span style="color:var(--text2)">${window.t("app.saving_label")} <b>${escapeHtml(ten)}</b></span>`
+ `<span style="color:#7aa2ff;white-space:nowrap">${escapeHtml(phu)}</span></div>`;
_savingCache={at:now,html};
return html;
}


document.addEventListener("click",(e)=>{
const hit=e.target&&e.target.closest&&e.target.closest("[data-usage-goto]");
if(!hit)return;
try{window.Alpine.store("nav").go(hit.dataset.usageGoto);}catch(err){}
});


(function initUsageToggle(){
const box=document.getElementById("usageFloat"),btn=document.getElementById("usageToggle");
if(!box||!btn)return;
const apply=(col)=>{box.classList.toggle("collapsed",col);btn.textContent=col?"▸":"▾";};
apply(localStorage.getItem("javis.usageCollapsed")==="1");
btn.onclick=()=>{
const col=!box.classList.contains("collapsed");
apply(col);
try{localStorage.setItem("javis.usageCollapsed",col?"1":"0");}catch(e){}
};
})();




const authOverlay=document.getElementById("authOverlay");
const settingsOverlay=document.getElementById("settingsOverlay");
let _settingsCache=null;

async function initAuth(){
try{
const s=await(await fetch("/auth/status")).json();
if(s.auth_required&&!s.authed){
authOverlay.classList.add("open");
}
}catch(e){}
}





async function _fetchAuthStatus(retries=3,delayMs=500){
for(let i=0;i < retries;i++){
try{
const r=await fetch("/auth/status");
if(r.ok)return await r.json();
}catch(e){}
if(i < retries - 1)await new Promise((res)=> setTimeout(res,delayMs));
}
return null;
}





let _wizardMandatory=false;
async function initAuthGate(){
const s=await _fetchAuthStatus();



if(!s)return;
if(s.authed){initSetup();return;}
if(s.needs_setup){
_wizardMandatory=!!s.require_login;
const wz=document.getElementById("setupWizard");
if(!wz){authOverlay.classList.add("open");return;}
if(_wizardMandatory){




const swap=(el,attr,key)=>{
if(!el)return;
el.setAttribute(attr,key);
if(attr==="data-i18n-ph")el.placeholder=window.t(key);else el.textContent=window.t(key);
};
swap(wz.querySelector('[data-i18n="wz.s2_rec"]'),"data-i18n","wz.s2_req");
swap(wz.querySelector('[data-i18n="wz.pass_note"]'),"data-i18n","app.wz_mandatory");
const pass=document.getElementById("wzPass");
if(pass){pass.required=true;swap(pass,"data-i18n-ph","wz.pass_ph_req");}
const pass2=document.getElementById("wzPass2");
if(pass2)pass2.required=true;
}
wz.classList.add("open");
}else{
authOverlay.classList.add("open");
}
}
document.getElementById("authSubmit").addEventListener("click",async()=>{
const codeWrap=document.getElementById("authCodeWrap");
const codeInp=document.getElementById("authCode");
const fd=new FormData();
fd.append("username",document.getElementById("authUser").value.trim());
fd.append("password",document.getElementById("authPass").value);
if(codeInp&&codeInp.value.trim())fd.append("code",codeInp.value.trim());
const err=document.getElementById("authErr");err.textContent="";
try{
const r=await fetch("/auth/login",{method:"POST",body:fd});
const d=await r.json();
if(d.ok){



const s=await _fetchAuthStatus(2,300);
if(s&&s.authed===false){err.textContent=window.t("app.login_cookie_lost");return;}
location.reload();return;
}


if(d.needs_2fa&&codeWrap){
codeWrap.style.display="";
if(codeInp){codeInp.value="";codeInp.focus();}
}
err.textContent=d.error||window.t("app.login_failed");
}catch(e){err.textContent=window.t("app.err_net");}
});


(()=>{
const eye=document.getElementById("authPassEye"),inp=document.getElementById("authPass");
if(!eye||!inp)return;
eye.addEventListener("mousedown",(e)=> e.preventDefault());
eye.addEventListener("click",()=>{
const show=inp.type==="password";
inp.type=show?"text":"password";
eye.setAttribute("aria-pressed",show?"true":"false");
});
})();

(()=>{
const boxes=["wzPass","wzPass2"].map((id)=> document.getElementById(id)).filter(Boolean);
const eyes=Array.from(document.querySelectorAll("#setupWizard .wz-pw-eye"));
if(!boxes.length||!eyes.length)return;
eyes.forEach((eye)=>{
eye.addEventListener("mousedown",(e)=> e.preventDefault());
eye.addEventListener("click",()=>{
const show=boxes[0].type==="password";
boxes.forEach((b)=>{b.type=show?"text":"password";});
eyes.forEach((b)=> b.setAttribute("aria-pressed",show?"true":"false"));
});
});

boxes.forEach((b)=> b.addEventListener("input",()=>{
const err=document.getElementById("wzErr");
if(err&&err.textContent===window.t("app.pw_mismatch"))err.textContent="";
}));
})();
["authPass","authCode"].forEach((id)=>{
const el=document.getElementById(id);
if(el)el.addEventListener("keydown",(e)=>{if(e.key==="Enter")document.getElementById("authSubmit").click();});
});






async function loadClaudeModels(cur){
const sel=document.getElementById("setClaudeModel");
if(!sel)return;
let ids=[];
try{
const d=await(await fetch("/provider/models?provider=anthropic-cli")).json();
ids=d.models||[];
}catch(e){}
if(cur&&ids.indexOf(cur)< 0)ids.unshift(cur);
const nhan=(id)=> id.charAt(0).toUpperCase()+ id.slice(1);
sel.innerHTML='<option value="">' + window.t("common.default")+ '</option>'
+ ids.map((id)=> `<option value="${id}">${nhan(id)}</option>`).join("");
sel.value=cur||"";
}

async function openSettings(){
settingsOverlay.classList.add("open");
try{
const s=await(await fetch("/settings")).json();
_settingsCache=s;
document.getElementById("setWsName").value=s.workspace_name||"";
document.getElementById("setEngine").value=(s.model&&s.model.engine)||"cli";
await loadClaudeModels((s.model&&s.model.claude_model)||"");
loadOrModels((s.model&&s.model.openrouter_model)||"");
document.getElementById("setKeyHint").textContent=(s.model&&s.model.openrouter_key_set)?window.t("app.saved_paren",{v:s.model.openrouter_key}):window.t("app.none_paren");
document.getElementById("setTgEnabled").checked=!!(s.telegram&&s.telegram.enabled);
document.getElementById("setTgChat").value=(s.telegram&&s.telegram.chat_id)||"";
document.getElementById("setTgHint").textContent=(s.telegram&&s.telegram.token_set)?window.t("app.saved_paren",{v:s.telegram.token}):window.t("app.none_paren");
refreshTgStatus();
await refreshAuthRow();
}catch(e){}
}




async function refreshAuthRow(){
const st=document.getElementById("setAuthState");
if(!st)return false;
let a={};
try{a=await(await fetch("/auth/status")).json();}catch(e){return false;}
const co=!a.needs_setup;
st.innerHTML=co
?ic("check",{cls:"ic-ok"})+ " " + window.t("app.pw_set")
:ic("triangle-alert",{cls:"ic-warn"})+ " " + window.t("app.pw_unset");
const u=document.getElementById("setAuthUser");
if(u&&a.username)u.value=a.username;
const cur=document.getElementById("setAuthCur");
const curLbl=document.getElementById("setAuthCurLbl");
if(cur){cur.hidden=!co;if(!co)cur.value="";}
if(curLbl)curLbl.hidden=!co;
const p=document.getElementById("setAuthPass");
if(p)p.placeholder=co?window.t("app.pw_ph_change"):window.t("app.pw_ph_set");

const off=document.getElementById("disableAuthBtn");
if(off)off.hidden=!co||!!a.require_login;
return co;
}
window.__javisRefreshAuthRow=refreshAuthRow;




async function disableLogin(password){
if(!password)return{ok:false,error:window.t("app.pw_need_cur")};
if(!confirm(window.t("app.disable_auth_confirm")))return{ok:false};
const send=async(code)=>{
const fd=new FormData();
fd.append("password",password);
if(code)fd.append("code",code);
return(await fetch("/auth/disable",{method:"POST",body:fd})).json();
};
try{
let r=await send("");
if(!r.ok&&r.needs_2fa){
const code=(prompt(window.t("app.disable_auth_code"))||"").trim();
if(!code)return{ok:false};
r=await send(code);
}
return r.ok?{ok:true}:{ok:false,error:r.error||window.t("app.err_low")};
}catch(e){return{ok:false,error:window.t("app.err_net_low")};}
}
window.__javisDisableLogin=disableLogin;
function _saveSetting(section,dataObj,btn){
const fd=new FormData();
fd.append("section",section);
fd.append("data",JSON.stringify(dataObj));
const old=btn.textContent;btn.disabled=true;btn.textContent=window.t("settings.saving");
return fetch("/settings",{method:"POST",body:fd}).then(r=> r.json()).then(d=>{
btn.innerHTML=d.ok?ic("check",{cls:"ic-ok"})+ " " + window.t("proj.instr_saved"):(ic("triangle-alert",{cls:"ic-warn"})+ " " + escapeHtml(d.error||window.t("app.err_low")));
setTimeout(()=>{btn.textContent=old;btn.disabled=false;},1500);
return d;
}).catch(()=>{btn.textContent=old;btn.disabled=false;});
}
if(document.getElementById("settingsBtn")){
document.getElementById("settingsBtn").addEventListener("click",openSettings);
document.getElementById("settingsClose").addEventListener("click",()=> settingsOverlay.classList.remove("open"));
settingsOverlay.addEventListener("click",(e)=>{if(e.target===settingsOverlay)settingsOverlay.classList.remove("open");});

document.getElementById("saveGeneral").addEventListener("click",(e)=>{
_saveSetting("general",{workspace_name:document.getElementById("setWsName").value.trim()},e.target)
.then(()=>{const wn=document.getElementById("workspaceName");if(wn)wn.textContent=document.getElementById("setWsName").value.trim()||"Javis OS";});
});
document.getElementById("saveModel").addEventListener("click",(e)=>{
const sel=document.getElementById("setOrModelSel");
const orModel=(sel.value==="__custom__")?document.getElementById("setOrModel").value.trim():sel.value;
const d={engine:document.getElementById("setEngine").value,claude_model:document.getElementById("setClaudeModel").value,openrouter_model:orModel};
const k=document.getElementById("setOrKey").value.trim();if(k)d.openrouter_key=k;
_saveSetting("model",d,e.target).then(()=>{document.getElementById("setOrKey").value="";openSettings();});
});

document.getElementById("setOrModelSel").addEventListener("change",(e)=>{
document.getElementById("setOrModel").style.display=(e.target.value==="__custom__")?"block":"none";
});
document.getElementById("loadModelsBtn").addEventListener("click",(e)=>{
e.preventDefault();
const cur=document.getElementById("setOrModelSel").value;
loadOrModels(cur==="__custom__"?document.getElementById("setOrModel").value.trim():cur,true);
});
document.getElementById("saveTelegram").addEventListener("click",(e)=>{
document.getElementById("setTgEnabled").checked=true;
const d={enabled:true,chat_id:document.getElementById("setTgChat").value.trim()};
const t=document.getElementById("setTgToken").value.trim();if(t)d.token=t;
_saveSetting("telegram",d,e.target).then(()=>{document.getElementById("setTgToken").value="";setTimeout(()=>{openSettings();refreshTgStatus();},600);});
});

document.getElementById("setTgEnabled").addEventListener("change",async(ev)=>{
const fd=new FormData();fd.append("section","telegram");fd.append("data",JSON.stringify({enabled:ev.target.checked}));
try{await fetch("/settings",{method:"POST",body:fd});}catch(e){}
setTimeout(refreshTgStatus,600);
});
document.getElementById("testTelegram").addEventListener("click",async(e)=>{
const btn=e.target;btn.disabled=true;const old=btn.textContent;btn.textContent=window.t("app.sending");
try{
const r=await(await fetch("/telegram/test",{method:"POST"})).json();
btn.innerHTML=r.ok
?(r.total > 1?`${ic("check",{cls:"ic-ok"})} ${window.t("app.tg_sent_n",{sent:Number(r.sent)||0,total:Number(r.total)||0})}` +(r.error?" " + window.t("app.tg_has_err"):""):ic("check",{cls:"ic-ok"})+ " " + window.t("app.tg_sent"))
:(ic("triangle-alert",{cls:"ic-warn"})+ " " + escapeHtml(r.error||window.t("app.err_low")));
}catch(e){btn.innerHTML=ic("triangle-alert",{cls:"ic-warn"})+ " " + window.t("app.err_net_low");}
setTimeout(()=>{btn.textContent=old;btn.disabled=false;},2500);
});
document.getElementById("savePassword").addEventListener("click",async(e)=>{
const user=document.getElementById("setAuthUser").value.trim();
const pass=document.getElementById("setAuthPass").value;

const pass2El=document.getElementById("setAuthPass2");
const pass2=pass2El?pass2El.value:pass;
const curEl=document.getElementById("setAuthCur");
const btn=e.target;const old=btn.textContent;
const bao=(ok,msg)=>{
btn.innerHTML=(ok?ic("check",{cls:"ic-ok"}):ic("triangle-alert",{cls:"ic-warn"}))+ " " + escapeHtml(msg);
btn.disabled=false;
setTimeout(()=>{btn.textContent=old;},3000);
};


let hasPw=false;
try{hasPw=!(await(await fetch("/auth/status")).json()).needs_setup;}
catch(err){bao(false,window.t("app.auth_status_err"));return;}
btn.disabled=true;btn.textContent=window.t("settings.saving");
if(!hasPw){

if(!pass||pass.length < 8){bao(false,window.t("app.pw_min8"));return;}
if(pass !==pass2){bao(false,window.t("app.pw_mismatch"));return;}
const fd=new FormData();fd.append("username",user||"admin");fd.append("password",pass);
try{
const d=await(await fetch("/auth/setup",{method:"POST",body:fd})).json();
bao(!!d.ok,d.ok?window.t("app.pw_set_ok"):(d.error||window.t("app.err_low")));
if(d.ok){document.getElementById("setAuthPass").value="";if(pass2El)pass2El.value="";openSettings();}
}catch(err){bao(false,window.t("app.err_net_low"));}
return;
}


const cur=curEl?curEl.value:"";
if(!cur){bao(false,window.t("app.pw_need_cur"));return;}
if(pass&&pass.length < 8){bao(false,window.t("app.pw_new_min8"));return;}
if(pass !==pass2){bao(false,window.t("app.pw_mismatch"));return;}
if(!pass&&!user){bao(false,window.t("app.nothing_changed"));return;}
const fd=new FormData();
fd.append("current_password",cur);fd.append("username",user);
if(pass)fd.append("password",pass);
try{
const d=await(await fetch("/auth/password",{method:"POST",body:fd})).json();
bao(!!d.ok,d.ok?(pass?window.t("app.pw_changed"):window.t("app.user_changed")):(d.error||window.t("app.err_low")));
if(d.ok){
document.getElementById("setAuthPass").value="";
if(pass2El)pass2El.value="";
if(curEl)curEl.value="";
refreshAuthRow();
}
}catch(err){bao(false,window.t("app.err_net_low"));}
});
document.getElementById("logoutBtn").addEventListener("click",async()=>{
await fetch("/auth/logout",{method:"POST"});location.reload();
});
document.getElementById("disableAuthBtn").addEventListener("click",async(e)=>{
const curEl=document.getElementById("setAuthCur");
const btn=e.target;const old=btn.textContent;
const r=await disableLogin(curEl?curEl.value:"");
if(r.ok){location.reload();return;}
if(!r.error)return;
btn.innerHTML=ic("triangle-alert",{cls:"ic-warn"})+ " " + escapeHtml(r.error);
setTimeout(()=>{btn.textContent=old;},4000);
});
}

if(document.getElementById("authForgot")){
document.getElementById("authForgot").addEventListener("click",()=>{
const r=document.getElementById("authResetInfo");
r.style.display=r.style.display==="none"?"block":"none";
});
}


let _orModelsLoaded=false;
async function loadOrModels(saved,force){
const sel=document.getElementById("setOrModelSel");
const input=document.getElementById("setOrModel");
if(!sel)return;
if(!_orModelsLoaded||force){
sel.innerHTML=`<option value="__custom__">${window.t("app.or_custom_model")}</option><option disabled>${window.t("models.mp_loading_tag")}</option>`;
try{
const d=await(await fetch("/openrouter/models")).json();
sel.innerHTML=`<option value="__custom__">${window.t("app.or_custom_model")}</option>`;
(d.models||[]).forEach(m=>{
const o=document.createElement("option");
o.value=m.id;o.textContent=m.id;
sel.appendChild(o);
});
_orModelsLoaded=(d.models||[]).length > 0;
}catch(e){
sel.innerHTML=`<option value="__custom__">${window.t("app.or_custom_model")}</option>`;
}
}

if(saved&&[...sel.options].some(o=> o.value===saved)){
sel.value=saved;input.style.display="none";
}else if(saved){
sel.value="__custom__";input.value=saved;input.style.display="block";
}else{
sel.value="__custom__";input.style.display="block";
}
}


function _fd(obj){const f=new FormData();Object.entries(obj).forEach(([k,v])=> f.append(k,v));return f;}
async function initSetup(){
try{
const s=await(await fetch("/settings")).json();

if(s.setup_done||(s.auth&&s.auth.has_password)||s.auth_required)return false;
document.getElementById("wzWsName").value=s.workspace_name||"";
document.getElementById("setupWizard").classList.add("open");
return true;
}catch(e){return false;}
}
if(document.getElementById("wzFinish")){
document.getElementById("wzFinish").addEventListener("click",async()=>{
const err=document.getElementById("wzErr");err.textContent="";
const ws=document.getElementById("wzWsName").value.trim();
const user=document.getElementById("wzUser").value.trim();
const pass=document.getElementById("wzPass").value;
const prov=(document.querySelector('input[name="wzprov"]:checked')||{}).value||"anthropic-cli";
const btn=document.getElementById("wzFinish");btn.disabled=true;btn.textContent=window.t("settings.saving");



const _soiOTrong=(o,cau)=>{
err.textContent=cau;
btn.disabled=false;btn.textContent=window.t("app.wz_start");
if(o){try{o.scrollIntoView({block:"center",behavior:"smooth"});o.focus();}catch(e){}}
};
if(_wizardMandatory&&!pass){
return _soiOTrong(document.getElementById("wzPass"),
window.t("app.wz_pw_required"));
}


const pass2El=document.getElementById("wzPass2");
if(pass2El&&pass !==pass2El.value){
return _soiOTrong(pass?pass2El:document.getElementById("wzPass"),window.t("app.pw_mismatch"));
}
try{
if(pass){
const d=await(await fetch("/auth/setup",{method:"POST",body:_fd({username:user||"admin",password:pass})})).json();


if(!d.ok){return _soiOTrong(document.getElementById("wzPass"),d.error||window.t("app.wz_pw_err"));}
}



const tzSel=document.getElementById("wzTz");
if(tzSel&&tzSel.value){
await fetch("/settings",{method:"POST",body:_fd({section:"locale",data:JSON.stringify({tz:tzSel.value})})});
}
await fetch("/settings",{method:"POST",body:_fd({section:"general",data:JSON.stringify({workspace_name:ws,setup_done:true})})});
const _PM={"anthropic-cli":"sonnet","openai-oauth":"gpt-5.5","openrouter":"openai/gpt-4o-mini"};
const _mp={main:{provider:prov,model:_PM[prov]||"sonnet"}};
const _ork=(document.getElementById("wzOrKeyInput")||{}).value;
if(prov==="openrouter"&&_ork&&_ork.trim())_mp.openrouter_key=_ork.trim();
await fetch("/settings",{method:"POST",body:_fd({section:"model",data:JSON.stringify(_mp)})});
location.reload();
}catch(e){err.textContent=window.t("app.err_net");btn.disabled=false;btn.textContent=window.t("app.wz_start");}
});
}



(function(){
const sel=document.getElementById("wzTz");
if(!sel||!window.JavisTz)return;
const now=document.getElementById("wzTzNow");
function showNow(){
if(now)now.textContent=sel.value?window.t("tz.now_there").replace("{time}",JavisTz.nowIn(sel.value)):"";
}
function fill(){
const keep=sel.value||JavisTz.detect()||"Asia/Ho_Chi_Minh";
sel.innerHTML=JavisTz.options(keep);
sel.value=keep;
showNow();
}
sel.addEventListener("change",showNow);



const wz=document.getElementById("setupWizard");
const shown=()=> !!(wz&&wz.classList.contains("open"));
let filled=false;
function fillIfShown(){if(shown()){filled=true;fill();}}
fillIfShown();
if(wz&&typeof MutationObserver==="function"){
new MutationObserver(()=>{if(!filled)fillIfShown();}).observe(wz,{attributes:true,attributeFilter:["class"]});
}
window.addEventListener("javis:i18n",()=>{if(filled)fill();});
})();


(function(){
const cards=document.querySelectorAll("#wzProv .wz-card");
if(!cards.length)return;
const orKey=document.getElementById("wzOrKey");
const hint=document.getElementById("wzProvHint");
const HINTS={
"anthropic-cli":()=> window.t("app.wz_hint_cli_1")+ "<code>claude auth login --claudeai</code>" + window.t("app.wz_hint_cli_2"),
"openai-oauth":()=> window.t("app.wz_hint_gpt_1")+ "<b>Models</b>" + window.t("app.wz_hint_gpt_2")+ "<code>codex login</code>" + window.t("app.wz_hint_gpt_3"),
"openrouter":()=> window.t("app.wz_hint_or_1")+ "<a href='https://openrouter.ai/keys' target='_blank' style='color:var(--link-ink)'>openrouter.ai/keys</a>" + window.t("app.wz_hint_or_2"),
};
function pick(prov){
cards.forEach(c=> c.classList.toggle("sel",c.dataset.prov===prov));
const r=document.querySelector('input[name="wzprov"][value="' + prov + '"]');if(r)r.checked=true;
if(orKey)orKey.style.display=prov==="openrouter"?"":"none";
if(hint)hint.innerHTML=HINTS[prov]?HINTS[prov]():"";
}
cards.forEach(c=> c.addEventListener("click",()=> pick(c.dataset.prov)));
pick("anthropic-cli");
window.addEventListener("javis:i18n",()=>{
const da=document.querySelector('input[name="wzprov"]:checked');
pick((da&&da.value)||"anthropic-cli");
});
})();




initAuthGate();
refreshUsage();
connect();
initStarfield();
setTimeout(ensureGraphIfHome,4000);
pumpAudioLevel();
loadMemStats();
loadBrainStats();
checkVault();






restoreSession();


_pinRestore();
renderChips();








(()=>{
const btn=document.getElementById("installAppBtn");
if(!btn)return;
let deferredPrompt=null;
const daLaApp=()=>{
try{
return window.matchMedia("(display-mode: standalone)").matches
||window.navigator.standalone===true;
}catch(e){return false;}
};
window.addEventListener("beforeinstallprompt",(e)=>{
e.preventDefault();
deferredPrompt=e;
if(!daLaApp())btn.hidden=false;
});
btn.addEventListener("click",async()=>{
if(!deferredPrompt)return;
deferredPrompt.prompt();
try{await deferredPrompt.userChoice;}catch(e){}
deferredPrompt=null;
btn.hidden=true;
});
window.addEventListener("appinstalled",()=>{deferredPrompt=null;btn.hidden=true;});



window.JavisInstall={
daLaApp:daLaApp,
coHopCai:()=> !!deferredPrompt,
moHopCai:async()=>{
if(!deferredPrompt)return false;
deferredPrompt.prompt();
let ket=null;
try{ket=await deferredPrompt.userChoice;}catch(e){}
deferredPrompt=null;
btn.hidden=true;
return !!(ket&&ket.outcome==="accepted");
},
};
})();
