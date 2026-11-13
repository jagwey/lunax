















(function(){
"use strict";

var JR=(typeof window !=="undefined"&&window.JavisReactions)||require("./reactions.js");
var P={prefix:"jr"};

function tw(khoa,bien){
if(typeof window !=="undefined"&&window.t)return window.t(khoa,bien);
try{
var s=require("./i18n/vi.json")[khoa]||khoa;
return String(s).replace(/\{(\w+)\}/g,function(m,ten){
return(bien&&bien[ten]!=null)?String(bien[ten]):m;
});
}catch(e){return khoa;}
}
var esc=JR.esc;
var ic=function(n,o){return(typeof window !=="undefined"&&window.ic)?window.ic(n,o):"";};

function reactionUrl(sid,mid,brain){
return "/sessions/" + encodeURIComponent(sid)+ "/messages/" + encodeURIComponent(mid)+ "/reaction?brain=" +
encodeURIComponent(brain||"brain");
}





function rowHtml(st){
var mid=esc(st.mid);
var err=st.error?'<div class="jr-react-err" role="alert"><span>' + esc(st.error.text)+ "</span>" +
(st.error.retry?'<button type="button" class="ws-btn" data-react-retry="' + mid + '">' + esc(tw("react.retry"))+
"</button>":"")+ "</div>":"";
return '<div class="jr-chat' +(st.busy?" is-busy":"")+ '" data-jr-mid="' + mid + '"><div class="jr-anchor">' +
JR.cornerHtml(st.mid,st.reaction,{prefix:"jr",open:!!st.open,icon:ic("thumbs-up")})+ "</div>" + err + "</div>";
}

var root=null;
var cfg={};
var keeper=JR.nonceKeeper();




var pending={};
var early={};
var GRACE_MS=3000;
var EARLY_MAX_MS=60000;
var PENDING_MAX_MS=120000;

var seq=0;
var stamp={};

function now(){return Date.now();}
function live(x,maxAge){
var t=now();
return !!x&&t - x.at < maxAge&&(!x.doneAt||t - x.doneAt < GRACE_MS);
}
function keyOf(sid,mid){return String(sid)+ "|" + String(mid);}
function midValue(x){return /^\d+$/.test(String(x))?Number(x):x;}

function changed(){try{if(cfg.onChange)cfg.onChange();}catch(e){}}

function brainOf(st){
if(st.brain)return st.brain;
try{return(cfg.brain&&cfg.brain())||"brain";}catch(e){return "brain";}
}

function render(el){
var st=el&&el._jr;
if(!st)return;
var old=el.querySelector(".jr-chat");
var wrap=document.createElement("div");
wrap.innerHTML=rowHtml(st);
var node=wrap.firstChild;
if(old)old.parentNode.replaceChild(node,old);
else{

var bubble=null;
for(var c=el.firstElementChild;c;c=c.nextElementSibling)if(c.classList.contains("bubble")){bubble=c;break;}
if(bubble)el.insertBefore(node,bubble.nextSibling);else el.appendChild(node);
}
}

function attach(el,info){
if(!el||!info||info.mid==null||info.mid===""||!info.sid)return false;
el.dataset.mid=String(info.mid);
el.dataset.sid=String(info.sid);
if(info.sha)el.dataset.sha=String(info.sha);
el._jr={sid:String(info.sid),mid:String(info.mid),sha:info.sha||"",brain:info.brain||"",
reaction:info.reaction||null,entry:info.entry||null,open:false,busy:false,error:null};
render(el);
return true;
}


function bindNew(el,sid,mid,sha,entry){
if(entry){entry.mid=mid;entry.sha=sha||"";entry.reaction=null;}
attach(el,{sid:sid,mid:mid,sha:sha||"",reaction:null,entry:entry||null});
changed();
}

function expect(sid,el,entry){
if(!sid||!el)return;

if(el.dataset.mid){
if(entry&&entry.mid==null&&el._jr){entry.mid=midValue(el._jr.mid);entry.sha=el._jr.sha||"";changed();}
return;
}
var e=early[sid];
delete early[sid];
if(live(e,EARLY_MAX_MS)){delete pending[sid];bindNew(el,sid,e.mid,e.sha,entry);return;}
pending[sid]={el:el,entry:entry||null,at:now()};
}


function turnDone(sid){
if(pending[sid]&&!pending[sid].doneAt)pending[sid].doneAt=now();
if(early[sid]&&!early[sid].doneAt)early[sid].doneAt=now();
}

function bubbles(sid,mid){
if(!root)return[];
return Array.prototype.filter.call(root.querySelectorAll('.msg-javis[data-mid="' + String(mid).replace(/"/g,"")+ '"]'),
function(el){return el._jr&&el._jr.sid===String(sid);});
}



function apply(sid,mid,R,quiet,since){
var k=keyOf(sid,mid);
if(since !=null){
if((stamp[k]||0)> since)return 0;
}else stamp[k]=++seq;
var list=bubbles(sid,mid);
list.forEach(function(el){
el._jr.reaction=R||null;
if(since==null)el._jr.error=null;
if(el._jr.entry)el._jr.entry.reaction=R||null;
render(el);
});
if(list.length&&!quiet)changed();
return list.length;
}

function onFrame(data,hint){
if(!data)return false;
if(data.type==="turn_saved"){
var sid=data.session_id;
if(!sid||data.message_id==null)return false;
var p=pending[sid];
delete pending[sid];
var sha=data.content_sha||"";

if(live(p,PENDING_MAX_MS)&&p.el&&!p.el.dataset.mid){bindNew(p.el,sid,data.message_id,sha,p.entry);return true;}
var hb=hint&&hint.bubble;
if(hb&&!hb.dataset.mid){bindNew(hb,sid,data.message_id,sha,null);return true;}

early[sid]={mid:data.message_id,sha:sha,at:now()};
return false;
}
if(data.type==="chat_reaction")return apply(data.session_id,data.message_id,data.reaction||null)> 0;
return false;
}

function stateOf(t){
var box=t&&t.closest&&t.closest(".jr-chat");
var el=box&&box.closest(".msg-javis");
return el&&el._jr?el:null;
}

function focusBtn(el){
var b=el.querySelector(".jr-rx-btn");
if(b){try{b.focus();}catch(e){}}
}

var openEl=null;

function setOpen(el,open){
if(openEl&&openEl !==el&&openEl._jr){openEl._jr.open=false;render(openEl);}
el._jr.open=open;
openEl=open?el:null;
render(el);
var f=open?el.querySelector(".jr-rx-pick"):null;
if(f){try{f.focus({preventScroll:true});}catch(e){}}
}

function send(el,value){
var st=el._jr;
var body=JR.payload(value,[],"","",st.sha);
var key=keyOf(st.sid,st.mid);
body.nonce=keeper.take(key,body);
st.last={value:value};
st.busy=true;
st.error=null;
render(el);
var done=function(code,j){
keeper.settle(key,code);
st.busy=false;
if(code===200&&j&&j.ok !==false){
st.open=false;
if(openEl===el)openEl=null;
if(!apply(st.sid,st.mid,j.reaction||null)){st.reaction=j.reaction||null;render(el);}

var rv=(j.reaction||{}).value;
if(rv==="love"||rv==="like"){
try{window.dispatchEvent(new CustomEvent("javis:react-positive",{detail:{value:rv}}));}catch(e){}
}
return;
}
st.error=code===0?{text:tw("react.err_network"),retry:true}
:{text:tw("react.err",{e:(j&&j.error)||code}),retry:code >=500};
render(el);
};
return fetch(reactionUrl(st.sid,st.mid,brainOf(st)),{
method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
}).then(function(r){
return r.json().catch(function(){return{};}).then(function(j){done(r.status,j||{});});
},function(){done(0,null);});
}

function onClick(e){

if(openEl&&openEl._jr&&openEl.contains&&!(e.target&&openEl.contains(e.target))){openEl._jr.open=false;render(openEl);openEl=null;}
var t=e.target&&e.target.closest&&e.target.closest("[data-rx-toggle],[data-react],[data-react-retry]");
var el=t&&stateOf(t);
if(!el)return;
var st=el._jr;
var d=t.dataset;
if(st.busy)return;
if(d.reactRetry !=null)return st.last?send(el,st.last.value):undefined;
if(d.rxToggle !=null)return send(el,JR.cornerToggle(st.reaction));
if(d.react !=null)return send(el,JR.nextReaction((st.reaction||{}).value,d.react));
}


function onKey(e){
if(e.key !=="Escape")return;
var el=stateOf(e.target);
if(el&&el._jr.open){e.preventDefault();e.stopPropagation();setOpen(el,false);focusBtn(el);}
}

function norm(s){
return String(s||"").replace(/<!--[\s\S]*?-->/g,"").replace(/\s+/g," ").trim();
}




function backfill(sid,items,msgs){
var n=0;
var j=msgs.length - 1;
for(var i=items.length - 1;i >=0&&j >=0;i--){
var it=items[i]||{};
var entry=it.entry||null;
if(entry&&entry.mid !=null){
for(var a=msgs.length - 1;a >=0;a--)if(String(msgs[a].id)===String(entry.mid)){j=a - 1;break;}
continue;
}
var want=norm(entry&&entry.text);
if(!want||!it.el||it.el.dataset.mid)continue;
var hit=-1;
for(var s=j;s >=0&&s >=j - 2;s--)if(norm(msgs[s].content)===want){hit=s;break;}
if(hit < 0)continue;
var m=msgs[hit];
j=hit - 1;
if(bubbles(sid,m.id).length)continue;
if(entry){entry.mid=m.id;entry.sha=m.content_sha||"";entry.reaction=m.reaction||null;}
attach(it.el,{sid:sid,mid:m.id,sha:m.content_sha||"",reaction:m.reaction||null,entry:entry});
n++;
}
return n;
}




function refresh(sid,items){
if(!root||!sid||typeof fetch !=="function")return Promise.resolve(0);
var sel='.msg-javis[data-mid][data-sid="' + String(sid).replace(/"/g,"")+ '"]';
var shown=items?items.length:root.querySelectorAll(sel).length;
if(!shown)return Promise.resolve(0);
var limit=Math.min(200,shown*2 + 10);
var since=seq;
return fetch("/sessions/" + encodeURIComponent(sid)+ "/messages?limit=" + limit,{credentials:"same-origin"})
.then(function(r){return r.json();})
.then(function(d){
var msgs=((d&&d.messages)||[]).filter(function(m){return m.role==="assistant"&&m.id !=null;});
var n=items?backfill(sid,items,msgs):0;
msgs.forEach(function(m){
if("reaction" in m)n +=apply(sid,m.id,m.reaction||null,true,since);
});
if(n)changed();
return n;
}).catch(function(){return 0;});
}

function rerenderAll(){
if(!root)return;
Array.prototype.forEach.call(root.querySelectorAll(".msg-javis[data-mid]"),function(el){render(el);});
}

function init(opts){
cfg=opts||{};
if(root||!cfg.root)return;
root=cfg.root;
root.addEventListener("click",onClick);
root.addEventListener("keydown",onKey);



var MP=typeof window !=="undefined"&&window.JavisMsgPress;
if(MP){
MP.bind(root,{
selector:".msg-javis, .msg-user",
bubble:".bubble",
holdOn:".jr-rx-btn",
holdOnly:true,
emoji:JR.EMOJI,
canReact:function(el){return !!(el._jr&&el.classList.contains("msg-javis"));},
current:function(el){return el._jr&&el._jr.reaction?el._jr.reaction.value:"";},
react:function(el,value){
if(el._jr&&!el._jr.busy)send(el,JR.nextReaction((el._jr.reaction||{}).value,value));
}
});
}


var SW=typeof window !=="undefined"&&window.JavisMsgSwipe;
if(SW){
SW.bind(root,{
selector:".msg-javis, .msg-user",
bubble:".bubble",
can:function(el){return !!el.querySelector('.msg-act[data-act="quote"]');},
run:function(el){var b=el.querySelector('.msg-act[data-act="quote"]');if(b)b.click();}
});
}

if(typeof window !=="undefined"&&window.addEventListener)window.addEventListener("javis:i18n",rerenderAll);
}

var api={init:init,attach:attach,expect:expect,turnDone:turnDone,onFrame:onFrame,apply:apply,
refresh:refresh,rowHtml:rowHtml,reactionUrl:reactionUrl,norm:norm};
if(typeof window !=="undefined")window.JavisChatReactions=api;
if(typeof module !=="undefined"&&module.exports)module.exports=api;
})();
