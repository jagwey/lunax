





















(function(){
"use strict";

var GIU_MS=1500;



var DUONG= /^\/(settings|config|brains|agents|skills|workflows|connect\/health|auth\/status|voice\/ear|voice\/call|plan-limits|chat\/route|sessions\/[^/?]+\/meta)(\?|$)/;

function laGet(init){
var m=init&&init.method?String(init.method).toUpperCase():"GET";
return m==="GET"||m==="HEAD"?m:"";
}


function khoaGop(input,init,goc){
if(typeof input !=="string")return "";
var m=laGet(init);
if(m !=="GET"||(init&&init.body))return "";


if(init&&(init.signal||init.cache==="no-store"||init.cache==="reload"))return "";
var u;
try{u=new URL(input,goc||"http://x");}catch(e){return "";}
if(goc&&u.origin !==new URL(goc).origin)return "";
var duong=u.pathname + u.search;
return DUONG.test(duong)?duong:"";
}

function gopDuoc(input,init,goc){return khoaGop(input,init,goc)!=="";}










var SWR_MAX_AGE_MS=10*60*1000;
var SWR=new RegExp("^/(settings|agents|skills|workflows|brains|plugins|tools/optional|packs|logins|share/list|"
+ "webhooks|webhooks/health|connect/(catalog|health)|github/status|messenger/setup|threads/setup|"
+ "(telegram|whatsapp|zalo-bot|discord|slack|lark)/status|claude/status|autostart|domain/status|"
+ "remote-access/status|auth/tokens|learn/(config|metrics|review|log)|auto-learning|backup/status|"
+ "usage/(insights|theo-gio|tong-quan)|runtime/muc|cache-keepwarm)(\\?|$)");

var NO_CHANGE_POSTS= /^\/(sessions\/[^/?]+\/read|client-errors|diag\/|star-nudge\/check|batch)(\?|$)/;




function swrKey(input,init,goc){
if(typeof input !=="string"||laGet(init)!=="GET"||(init&&init.body))return "";
if(init&&(init.cache==="no-store"||init.cache==="reload"))return "";
var u;
try{u=new URL(input,goc||"http://x");}catch(e){return "";}
if(goc&&u.origin !==new URL(goc).origin)return "";
if(/(^|[?&])refresh=(1|true)(&|$)/.test(u.search))return "";
var path=u.pathname + u.search;
return SWR.test(path)?path:"";
}


function keepsCopies(input,init,goc){
if(laGet(init)&&!(init&&init.body))return true;
var path="";
try{var u=new URL(typeof input==="string"?input:input.url,goc||"http://x");path=u.pathname;}catch(e){}
return NO_CHANGE_POSTS.test(path);
}









var BATCH_RE=new RegExp("^/(settings|config|brains|agents|agents/get|agents/unread|agents/jobs/counts|agents/[^/?]+/pulse|"
+ "skills|workflows|plugins|tools/optional|packs|logins|share/list|webhooks|webhooks/health|connect/catalog|"
+ "connect/health|github/status|github/icons|github/session/[^/?]+|coding/session/[^/?]+|messenger/setup|"
+ "threads/setup|(telegram|whatsapp|zalo-bot|discord|slack|lark)/status|claude/status|autostart|domain/status|"
+ "remote-access/status|auth/status|auth/tokens|ui/order|pet/menu|voice/ear|voice/call|vault/check|files/list|"
+ "files/md-hong|graph|projects|sessions|sessions/[0-9a-z]{8,64}|sessions/[0-9a-z]{8,64}/meta|background|chat/route|"
+ "inbox|notifications|notifications/read|resonance/agents|resonance/goals|teams|learn/config|learn/metrics|"
+ "learn/review|learn/log|auto-learning|backup/status|incidents|kanban|loops/log|my-tasks|my-tasks/calendar|"
+ "reminders|schedules/this-machine|tasks/bots|viec/all|watch|channels/accounts|conversations|usage/insights|"
+ "usage/summary|usage/theo-gio|usage/tong-quan|runtime/muc|cache-keepwarm|plan-limits)(\\?[^#]*)?$");
var BATCH_MAX=40;

function hasHeaders(h){
if(!h)return false;
if(typeof h.forEach==="function"&&!Array.isArray(h)){var n=0;h.forEach(function(){n++;});return n > 0;}
return Object.keys(h).length > 0;
}


function batchPath(input,init,goc){
if(typeof input !=="string"||laGet(init)!=="GET"||(init&&init.body))return "";
if(init&&(init.cache==="no-store"||init.cache==="reload"))return "";
if(init&&hasHeaders(init.headers))return "";
var u;
try{u=new URL(input,goc||"http://x");}catch(e){return "";}
if(goc&&u.origin !==new URL(goc).origin)return "";
if(/(^|[?&])(refresh|nocache)=(1|true)(&|$)/i.test(u.search))return "";
var path=u.pathname + u.search;
return path.length <=600&&BATCH_RE.test(path)?path:"";
}

function toTemplate(path,vars){
var out=path;
Object.keys(vars||{}).forEach(function(k){
var v=String(vars[k]||"");
if(v.length >=6)out=out.split(v).join("{" + k + "}");
});
return out;
}

function fromTemplate(tpl,vars){
var miss=false;
var out=String(tpl).replace(/\{([a-z]+)\}/g,function(m,k){
var v=vars&&vars[k];
if(!v){miss=true;return m;}
return String(v);
});
return miss?"":out;
}

var CHO_THU_LAI=[500,1000,2000,3000,4000];


function maTam(status){return status===502||status===503||status===504||(status >=520&&status <=530);}


function thuLaiDuoc(input,init,goc){
if(typeof input !=="string")return false;
if(laGet(init)!=="GET"||(init&&init.body))return false;
if(init&&(init.signal||init.cache==="no-store"||init.cache==="reload"))return false;
var u;
try{u=new URL(input,goc||"http://x");}catch(e){return false;}
if(goc&&u.origin !==new URL(goc).origin)return false;
return u.pathname.indexOf("/static/")!==0&&!/stream|events|sse/i.test(u.pathname);
}




function isSessionLost(status,input,origin){
if(status !==401)return false;
var u;
try{u=new URL(typeof input==="string"?input:(input&&input.url)||"",origin||"http://x");}catch(e){return false;}
if(origin&&u.origin !==new URL(origin).origin)return false;
return u.pathname.indexOf("/auth/")!==0;
}

var api={khoaGop:khoaGop,gopDuoc:gopDuoc,thuLaiDuoc:thuLaiDuoc,maTam:maTam,CHO_THU_LAI:CHO_THU_LAI,GIU_MS:GIU_MS,
isSessionLost:isSessionLost,
swrKey:swrKey,keepsCopies:keepsCopies,SWR_MAX_AGE_MS:SWR_MAX_AGE_MS,
batchPath:batchPath,toTemplate:toTemplate,fromTemplate:fromTemplate,BATCH_MAX:BATCH_MAX};
if(typeof module !=="undefined"&&module.exports)module.exports=api;
if(typeof window==="undefined"||typeof window.fetch !=="function")return;

var gocThat=window.fetch.bind(window);
var nho={};


var dangThu=0,dai=null;


api.retrying=function(){return dangThu > 0;};
function veDai(hien){
try{
if(hien){
if(!dai){
dai=document.createElement("div");
dai.id="javisKetNoiLai";
dai.setAttribute("role","status");
dai.style.cssText="position:fixed;left:50%;top:max(10px,env(safe-area-inset-top));transform:translateX(-50%);"
+ "z-index:99998;padding:8px 16px;border-radius:999px;font-size:15px;line-height:1.4;"
+ "background:var(--bg2,#1b1f2a);color:var(--text,#e8eaf0);border:1px solid var(--yellow,#e0a800);"
+ "box-shadow:0 6px 20px rgba(0,0,0,.3);pointer-events:none";
}

var chu=window.t?window.t("net.reconnecting"):"";
dai.textContent=chu&&chu !=="net.reconnecting"?chu:"…";
if(!dai.isConnected&&document.body)document.body.appendChild(dai);
}else if(dai&&dai.isConnected){
dai.remove();
}
}catch(e){}
}

function reportSessionLost(input,r){
if(!r||!isSessionLost(r.status,input,location.origin))return;
try{window.dispatchEvent(new Event("javis:unauthorized"));}catch(e){}
}

function ngu(ms){return new Promise(function(xong){setTimeout(xong,ms);});}


function lech(ms){return Math.round(ms*(0.7 + Math.random()*0.6));}


function goc(input,init){
if(!thuLaiDuoc(input,init,location.origin)){
return gocThat(input,init).then(function(r){
if(dangThu===0&&dai&&r.ok)veDai(false);
reportSessionLost(input,r);
return r;
});
}
var lan=0,dangBao=false;
function bao(on){
if(on&&!dangBao){dangBao=true;dangThu++;veDai(true);}
if(!on&&dangBao){dangBao=false;dangThu--;if(dangThu <=0){dangThu=0;veDai(false);}}
}
function thu(){
return gocThat(input,init).then(function(r){
if(maTam(r.status)&&lan < CHO_THU_LAI.length){
bao(true);
return ngu(lech(CHO_THU_LAI[lan++])).then(thu);
}
bao(false);
reportSessionLost(input,r);
return r;
},function(loi){
if(lan < CHO_THU_LAI.length){
bao(true);
return ngu(lech(CHO_THU_LAI[lan++])).then(thu);
}
bao(false);
throw loi;
});
}
return thu();
}


var REC_MS=2500;
var PENDING_MS=8000;
var pending={};
var recs=[];

function manifestKey(kind){return "javis.batch." + kind;}
function readManifest(kind){
try{var a=JSON.parse(localStorage.getItem(manifestKey(kind))||"[]");return Array.isArray(a)?a:[];}
catch(e){return[];}
}
function writeManifest(kind,list){
try{localStorage.setItem(manifestKey(kind),JSON.stringify(list.slice(0,BATCH_MAX)));}catch(e){}
}

function endRec(r,whole){
try{clearTimeout(r.timer);}catch(e){}
recs=recs.filter(function(x){return x !==r;});
var tpls=[];
r.paths.forEach(function(p){var t=toTemplate(p,r.vars);if(tpls.indexOf(t)< 0)tpls.push(t);});
if(!tpls.length)return;
if(!whole)readManifest(r.kind).forEach(function(t){if(tpls.indexOf(t)< 0)tpls.push(t);});
writeManifest(r.kind,tpls);
}
function record(path){
var now=Date.now();
recs.forEach(function(r){if(now <=r.until&&r.paths.indexOf(path)< 0)r.paths.push(path);});
}


function readEvents(r,each){
if(!r.body||!r.body.getReader||typeof TextDecoder==="undefined"){
return r.text().then(function(t){splitEvents(t,each);});
}
var reader=r.body.getReader(),dec=new TextDecoder(),buf="";
function step(){
return reader.read().then(function(x){
if(x.done){splitEvents(buf + "\n\n",each);return;}
buf +=dec.decode(x.value,{stream:true});
var cut=buf.lastIndexOf("\n\n");
if(cut >=0){splitEvents(buf.slice(0,cut + 2),each);buf=buf.slice(cut + 2);}
return step();
});
}
return step();
}
function splitEvents(text,each){
String(text).split("\n\n").forEach(function(ev){
var line=ev.split("\n").filter(function(l){return l.indexOf("data: ")===0;}).map(function(l){return l.slice(6);}).join("\n");
if(!line)return;
try{each(JSON.parse(line));}catch(e){}
});
}

function sendBatch(paths){
var now=Date.now();




var mine={};
paths.forEach(function(p){
var d={at:now,res:null};
d.p=new Promise(function(ok){d.res=ok;});
pending[p]=d;
mine[p]=d;
});
var answer=function(p,x){var d=mine[p];if(d&&d.res){d.res(x);d.res=null;}};
gocThat("/batch",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},
body:JSON.stringify({paths:paths})})
.then(function(r){if(!r.ok)throw new Error("batch " + r.status);return readEvents(r,function(x){if(x&&x.p)answer(x.p,x);});})
.catch(function(){batchOff=true;})
.then(function(){paths.forEach(function(p){answer(p,null);});});
}







var ANSWER_WAIT_MS=4000;
var batchOff=false;
api.ANSWER_WAIT_MS=ANSWER_WAIT_MS;
api.batchOff=function(){return batchOff;};


function net(input,init){
var bp=batchPath(input,init,location.origin);
var d=bp&&pending[bp];
if(!d||Date.now()- d.at > PENDING_MS)return goc(input,init);
var late=new Promise(function(ok){setTimeout(function(){ok("late");},ANSWER_WAIT_MS);});
return Promise.race([d.p,late]).then(function(x){
if(x==="late"){batchOff=true;if(pending[bp]===d)delete pending[bp];return goc(input,init);}
if(!x||!x.s||maTam(x.s))return goc(input,init);
return new Response(x.b,{status:x.s,headers:{"Content-Type":x.t||"application/json"}});
});
}



api.visit=function(kind,vars){
kind=String(kind||"");vars=vars||{};
if(!kind)return;
recs.filter(function(r){return r.kind===kind;}).forEach(function(r){endRec(r,false);});
var r={kind:kind,vars:vars,until:Date.now()+ REC_MS,paths:[]};
try{r.timer=setTimeout(function(){endRec(r,true);},REC_MS + 100);}catch(e){}
recs.push(r);
var now=Date.now(),list=[];
readManifest(kind).forEach(function(t){
var p=fromTemplate(t,vars);
if(!p||list.indexOf(p)>=0)return;
var d=pending[p],c=copies[p];
if(d&&now - d.at <=PENDING_MS)return;
if(c&&now - c.at <=GIU_MS)return;
list.push(p);
});
if(list.length >=2&&!batchOff)sendBatch(list.slice(0,BATCH_MAX));
};


var copies={};
var inflight={};
var page="";
var readThisVisit={};
var visitAt=0;
var EARLY_MS=2500;

function fromCopy(c){return new Response(c.text,{status:c.status,headers:{"Content-Type":c.ct}});}



function keep(key,r){
if(!r.ok){delete copies[key];return Promise.resolve(r);}
return r.clone().text().then(function(text){
var c0=copies[key];
copies[key]={at:Date.now(),text:text,status:r.status,ct:r.headers.get("Content-Type")||"application/json"};
if(c0&&c0.text !==text&&page&&readThisVisit[key]){
try{window.dispatchEvent(new CustomEvent("javis:page-data",{detail:{page:page,key:key}}));}catch(e){}
}
return r;
},function(){return r;});
}


function refetch(key,input,init){
if(inflight[key])return inflight[key];
var own={};
for(var k in(init||{}))if(k !=="signal")own[k]=init[k];
var p=net(input,own).then(function(r){return keep(key,r);});
inflight[key]=p;
var done=function(){if(inflight[key]===p)delete inflight[key];};
p.then(done,done);
return p;
}

function fromCopyOrServer(key,input,init){
var c=copies[key],now=Date.now();
var early=now - visitAt <=EARLY_MS;
readThisVisit[key]=true;
if(c&&now - c.at <=GIU_MS)return Promise.resolve(fromCopy(c));
if(early&&c&&now - c.at <=SWR_MAX_AGE_MS){
refetch(key,input,init).catch(function(){});
return Promise.resolve(fromCopy(c));
}

if(init&&init.signal)return net(input,init).then(function(r){return keep(key,r);}).then(function(r){return r.clone();});
return refetch(key,input,init).then(function(r){return r.clone();});
}


api.pageStart=function(id){
page=String(id||"");readThisVisit={};visitAt=Date.now();
api.visit("page:" + page);
};

api.forget=function(){copies={};nho={};};

window.fetch=function(input,init){

if(!keepsCopies(input,init,location.origin)){nho={};copies={};pending={};}
if(recs.length){var rp=batchPath(input,init,location.origin);if(rp)record(rp);}
var copyKey=swrKey(input,init,location.origin);
if(copyKey)return fromCopyOrServer(copyKey,input,init);
var khoa=khoaGop(input,init,location.origin);
if(!khoa)return net(input,init);
var bay=Date.now();
var e=nho[khoa];
if(!e||bay - e.luc > GIU_MS){
e={luc:bay,p:net(input,init)};
nho[khoa]=e;

e.p.then(function(r){if(!r.ok&&nho[khoa]===e)delete nho[khoa];},
function(){if(nho[khoa]===e)delete nho[khoa];});
}
return e.p.then(function(r){return r.clone();});
};
window.JavisFetchGop=api;

api.visit("boot");
})();
