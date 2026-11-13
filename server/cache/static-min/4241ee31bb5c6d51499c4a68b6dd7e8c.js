








(function(){
"use strict";

var KEY="javis.inbox.filters";




var STATUSES=["","unread","need_reply","waiting","human","hidden"];



var WHOS=["","you","ai","owner"];
var TYPES=["","group","private"];


var LAST_BY=["","customer","ai","human"];
var RANGES=["today","yesterday","d7","d30","d90","last_month","week","month"];
function cleanWhen(w){
if(!w||typeof w !=="object")return null;
if(RANGES.indexOf(w.preset)>=0)return{preset:w.preset};
var re= /^\d{4}-\d{2}-\d{2}$/;
if(re.test(String(w.from||""))&&re.test(String(w.to||"")))return w.from <=w.to?{from:w.from,to:w.to}:{from:w.to,to:w.from};
return null;
}

function tt(k,v){return window.t(k,v);}
function esc(s){
return String(s==null?"":s).replace(/[&<>"']/g,function(c){
return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
});
}



function emptyState(){
return{bot:"",status:"",type:"",channel:"",contact:"",who:"",accs:[],tagsAny:[],tagsNone:[],
when:null,lastBy:"",pinned:""};
}
function idList(v,re,max){
return(Array.isArray(v)?v:[]).map(String).filter(function(x,i,a){return re.test(x)&&a.indexOf(x)===i;}).slice(0,max);
}


function sanitize(raw){
var r=raw&&typeof raw==="object"?raw:{};
var status=STATUSES.indexOf(r.status)>=0?r.status:"";

var who=WHOS.indexOf(r.who)>=0?r.who:(status==="need_reply"?"you":status==="human"?"owner":"");
if(status==="need_reply"||status==="human")status="";
var tagsAny=idList(r.tagsAny, /^\d{1,9}$/,50);
if(/^\d{1,9}$/.test(String(r.tag||""))&&tagsAny.indexOf(String(r.tag))< 0)tagsAny.push(String(r.tag));
return{
bot:typeof r.bot==="string"?r.bot.slice(0,80):"",
status:status,
type:TYPES.indexOf(r.type)>=0?r.type:"",
channel:typeof r.channel==="string"?r.channel.slice(0,40):"",

contact:r.contact==="1"||r.contact===true||r.status==="contact"?"1":"",
who:who,
accs:idList(r.accs, /^[A-Za-z0-9_.:@+-]{1,120}$/,200),
tagsAny:tagsAny,
tagsNone:idList(r.tagsNone, /^\d{1,9}$/,50),
when:cleanWhen(r.when),
lastBy:LAST_BY.indexOf(r.lastBy)>=0?r.lastBy:"",
pinned:r.pinned==="1"||r.pinned===true?"1":"",
};
}



function load(){
var raw=null;
try{raw=JSON.parse(window.localStorage.getItem(KEY)||"{}");}catch(e){raw=null;}
var s=sanitize(raw);
if(!(raw&&typeof raw==="object"&&"who" in raw)&&!s.who)s.who="you";
return s;
}
function save(state){
try{window.localStorage.setItem(KEY,JSON.stringify(sanitize(state)));}catch(e){}
}


function activeCount(state){
var s=sanitize(state);
return["bot","status","type","channel","contact","when","lastBy","pinned"].filter(function(k){return !!s[k];}).length +
s.tagsAny.length + s.tagsNone.length;
}


function query(state){
var s=sanitize(state),q="";
if(s.bot)q +="&bot_id=" + encodeURIComponent(s.bot);
if(s.status==="waiting")q +="&status=need_reply&sort=waiting";
else if(s.status)q +="&status=" + encodeURIComponent(s.status);
if(s.type)q +="&chat_type=" + encodeURIComponent(s.type);
if(s.channel)q +="&channel=" + encodeURIComponent(s.channel);
if(s.contact)q +="&has_contact=1";
if(s.who)q +="&who=" + s.who;
if(s.accs.length)q +="&account_ids=" + encodeURIComponent(s.accs.join(","));
if(s.tagsAny.length)q +="&tags_any=" + s.tagsAny.join(",");
if(s.tagsNone.length)q +="&tags_none=" + s.tagsNone.join(",");

var DR=window.JavisDateRange,d=s.when&&(DR?DR.dates(s.when):s.when.from?s.when:null);
if(d&&d.from&&d.to)q +="&from=" + d.from + "&to=" + d.to;
if(s.lastBy)q +="&last_by=" + s.lastBy;
if(s.pinned)q +="&pinned=1";
return q;
}


var TAG_COLORS=["gray","red","orange","yellow","green","teal","blue","purple","pink"];
function tagColor(c){return TAG_COLORS.indexOf(c)>=0?c:"gray";}
function tagChip(g){
return '<span class="ht-tag" data-c="' + tagColor(g.color)+ '" title="' + esc(g.name)+ '">' + esc(g.name)+ '</span>';
}

function tagChips(tags,max){
var list=tags||[],m=max||2;
var html=list.slice(0,m).map(tagChip).join("");
if(list.length > m){
var rest=list.slice(m).map(function(g){return g.name;}).join(", ");
html +='<span class="ht-tag-more" title="' + esc(rest)+ '">+' +(list.length - m)+ '</span>';
}
return html;
}








function chatKind(c){
var x=c||{},id=String(x.external_chat_id||"");
if(x.channel==="messenger")return id.indexOf("cmt:")===0?"fb_comment":id.indexOf("igc:")===0?"ig_comment"
:id.indexOf("ig:")===0?"ig_dm":"messenger_dm";
if(x.channel==="zalo_personal")return x.chat_type==="group"?"zalo_group":"zalo_private";
if(x.channel==="threads")return "threads_comment";
return "";
}
var CAN={messenger_dm:["profile","block"],ig_dm:["profile"],fb_comment:["delete_remote"],ig_comment:["delete_remote"],
zalo_private:["profile","block","delete_remote"],zalo_group:["delete_remote"],

threads_comment:["profile","delete_remote"]};
function platformActs(c){return CAN[chatKind(c)]||[];}

function rowMenuItems(c){
var x=c||{},items=[];
items.push(x.unread_count > 0?{act:"read",icon:"mail-open",key:"ht.rm_read"}
:{act:"unread",icon:"mail",key:"ht.rm_unread"});
items.push(x.pinned?{act:"unpin",icon:"pin-off",key:"ht.rm_unpin"}:{act:"pin",icon:"pin",key:"ht.rm_pin"});
var nTags=(x.tags||[]).length;
items.push({act:"tags",icon:"tag",key:"ht.rm_tags",more:true,sub:nTags?(x.tags||[]).map(function(g){return g.name;}).join(", "):""});
if(x.bot_id&&x.ai_allowed !==false){

var mode=x.mode==="human"?"human":x.mode==="draft"?"draft":"ai";
items.push({sep:true,key:"ht.rm_mode"});
items.push({act:"mode_ai",icon:"sparkles",key:"ht.rm_mode_ai",on:mode==="ai",radio:true});
items.push({act:"mode_draft",icon:"pen-line",key:"ib.m_draft",on:mode==="draft",radio:true});
items.push({act:"mode_human",icon:"hand",key:"ht.rm_mode_human",on:mode==="human",radio:true});
}
if(x.contact){
var mail=String(x.contact).indexOf("@")> 0;
items.push({sep:true});
items.push({act:"copy",icon:mail?"mail":"phone",key:mail?"ht.rm_copy_email":"ht.rm_copy_phone",sub:String(x.contact)});
}
items.push({sep:true});
items.push(x.hidden?{act:"unhide",icon:"eye",key:"ht.rm_unhide"}
:{act:"hide",icon:"eye-off",key:"ht.rm_hide",sub:tt("ht.rm_hide_sub")});
var can=platformActs(x);
if(can.indexOf("profile")>=0)items.push({act:"profile",icon:"circle-user",key:"ht.rm_profile"});
if(can.indexOf("block")>=0&&!(x.metadata&&x.metadata.blocked))items.push({act:"block",icon:"ban",key:"ht.rm_block"});

var k=chatKind(x);
items.push({act:"delete",icon:"trash-2",key:"ht.rm_delete",danger:true,
sub:tt(k==="fb_comment"||k==="ig_comment"?"ht.rm_delete_sub_cmt":k==="threads_comment"?"ht.rm_delete_sub_th":
can.indexOf("delete_remote")>=0?
"ht.rm_delete_sub_zalo":"ht.rm_delete_sub_local")});
return items;
}



function rowMenuHtml(items,icon,done){
var I=icon||function(){return "";};
return(items||[]).map(function(it){
if(it.sep)return '<div class="ht-rm-sep" role="separator"></div>' +(it.key?'<div class="ht-rm-h">' + esc(tt(it.key))+ '</div>':"");
var checkable=typeof it.on==="boolean";
var role=checkable?(it.radio?"menuitemradio":"menuitemcheckbox"):"menuitem";
var ok=done&&done===it.act;
return '<button type="button" class="ht-rm-it' +(it.on?" on":"")+(ok?" done":"")+(it.danger?" danger":"")+ '" role="' + role + '" data-act="' + esc(it.act)+ '"' +
(checkable?' aria-checked="' + it.on + '"':"")+(it.more?' aria-haspopup="menu"':"")+ '>' +
'<span class="ht-rm-ic">' + I(ok?"check":it.icon)+ '</span>' +
'<span class="ht-rm-t"><span>' + esc(tt(ok?"ht.rm_copied":it.key))+ '</span>' +
(it.sub&&!ok?'<small>' + esc(it.sub)+ '</small>':"")+ '</span>' +
(checkable?'<span class="ht-rm-end">' +(it.on?I("check"):"")+ '</span>':it.more?'<span class="ht-rm-end">' + I("chevron-right")+ '</span>':"")+
'</button>';
}).join("");
}


function tagMenuHtml(tags,onTags,icon){
var I=icon||function(){return "";},on={};
(onTags||[]).forEach(function(g){on[g.id]=true;});
var rows=(tags||[]).map(function(g){
var y=!!on[g.id];
return '<button type="button" class="ht-rm-it ht-rm-tag' +(y?" on":"")+ '" role="menuitemcheckbox" aria-checked="' + y +
'" data-act="tag" data-tag="' + esc(g.id)+ '">' +
'<span class="ht-tag-check">' +(y?I("check"):"")+ '</span>' + tagChip(g)+ '</button>';
}).join("");
return '<button type="button" class="ht-rm-it ht-rm-back" role="menuitem" data-act="back">' +
'<span class="ht-rm-ic">' + I("chevron-left")+ '</span><span class="ht-rm-t"><span>' + esc(tt("ht.rm_back"))+ '</span></span></button>' +
'<div class="ht-rm-sep" role="separator"></div>' +
(rows||'<div class="ht-rm-none">' + esc(tt("ht.rm_tags_none"))+ '</div>')+
'<div class="ht-rm-sep" role="separator"></div>' +
'<button type="button" class="ht-rm-it" role="menuitem" data-act="tag_new"><span class="ht-rm-ic">' + I("plus")+ '</span>' +
'<span class="ht-rm-t"><span>' + esc(tt("ht.rm_tag_new"))+ '</span></span></button>';
}

window.JavisConvFilters={
emptyState:emptyState,sanitize:sanitize,load:load,save:save,activeCount:activeCount,query:query,
tagChips:tagChips,tagChip:tagChip,tagColor:tagColor,
TAG_COLORS:TAG_COLORS,rowMenuItems:rowMenuItems,rowMenuHtml:rowMenuHtml,chatKind:chatKind,platformActs:platformActs,tagMenuHtml:tagMenuHtml,WHOS:WHOS,
};
})();
