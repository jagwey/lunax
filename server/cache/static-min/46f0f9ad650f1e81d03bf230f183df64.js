







(function(root){
"use strict";

function create(opts){
opts=opts||{};
var nav=opts.navigator||root.navigator,doc=opts.document||root.document;
var want=false,lock=null,pending=null;

function supported(){return !!(nav&&nav.wakeLock&&nav.wakeLock.request);}

function request(){
if(!want||lock||pending||!supported())return pending||Promise.resolve(!!lock);
if(doc&&doc.visibilityState&&doc.visibilityState !=="visible")return Promise.resolve(false);

var req;
try{req=nav.wakeLock.request("screen");}catch(e){return Promise.resolve(false);}
pending=Promise.resolve(req).then(function(l){
pending=null;
if(!want){try{l.release();}catch(e){}return false;}
lock=l;
try{l.addEventListener("release",function(){if(lock===l)lock=null;});}catch(e){}
return true;
},function(){pending=null;return false;});
return pending;
}

function hold(){want=true;return request();}

function release(){
want=false;
var l=lock;
lock=null;
if(l){try{l.release();}catch(e){}}
}

if(doc&&doc.addEventListener){
doc.addEventListener("visibilitychange",function(){
if(want&&doc.visibilityState==="visible")request();
});
}

return{hold:hold,release:release,active:function(){return !!lock;},supported:supported};
}

var api={create:create};
if(typeof module==="object"&&module.exports)module.exports=api;
else root.JavisScreenAwake=create();
})(typeof window !=="undefined"?window:globalThis);
