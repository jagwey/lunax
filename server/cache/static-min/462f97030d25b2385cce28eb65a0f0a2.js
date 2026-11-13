













(function(){
"use strict";

var DB="javis-chat-cache";
var STORE="chats";
var MAX=50;
var MAX_AGE=7*24*3600*1000;

var dbp=null;

function open(){
if(dbp)return dbp;
dbp=new Promise(function(ok){
try{
if(typeof indexedDB==="undefined"||!indexedDB){ok(null);return;}
var r=indexedDB.open(DB,1);
r.onupgradeneeded=function(){
var d=r.result;
if(!d.objectStoreNames.contains(STORE))d.createObjectStore(STORE,{keyPath:"id"});
};
r.onsuccess=function(){ok(r.result);};
r.onerror=function(){ok(null);};
r.onblocked=function(){ok(null);};
}catch(e){ok(null);}
});
return dbp;
}


function tx(mode,fn){
return open().then(function(db){
if(!db)return null;
return new Promise(function(ok){
try{
var t=db.transaction(STORE,mode);
var out={v:null};
fn(t.objectStore(STORE),out);
t.oncomplete=function(){ok(out.v);};
t.onerror=function(){ok(null);};
t.onabort=function(){ok(null);};
}catch(e){ok(null);}
});
},function(){return null;});
}


function toDrop(records,now,max,maxAge){
var live=[],drop=[];
(records||[]).forEach(function(r){
if(!r||!r.id||!(now -(r.at||0)<=maxAge))drop.push(r&&r.id);else live.push(r);
});
live.sort(function(a,b){return(b.at||0)-(a.at||0);});
live.slice(max).forEach(function(r){drop.push(r.id);});
return drop.filter(Boolean);
}


function all(){
return tx("readonly",function(st,out){
var r=st.getAll();
r.onsuccess=function(){out.v=r.result||[];};
}).then(function(rows){
var now=Date.now();
return(rows||[]).filter(function(x){return x&&x.id&&x.sess&&now -(x.at||0)<=MAX_AGE;})
.sort(function(a,b){return(b.at||0)-(a.at||0);});
});
}

var pruneTimer=0;
function pruneSoon(){
if(pruneTimer)return;
pruneTimer=setTimeout(function(){
pruneTimer=0;
tx("readwrite",function(st){
var r=st.getAll();
r.onsuccess=function(){
toDrop(r.result,Date.now(),MAX,MAX_AGE).forEach(function(id){try{st.delete(id);}catch(e){}});
};
});
},2000);
}

function put(id,sess,at){
if(!id||!sess||sess.error)return Promise.resolve(null);
return tx("readwrite",function(st){st.put({id:String(id),sess:sess,at:at||Date.now()});})
.then(function(v){pruneSoon();return v;});
}

function del(id){
if(!id)return Promise.resolve(null);
return tx("readwrite",function(st){st.delete(String(id));});
}

function clear(){
return tx("readwrite",function(st){st.clear();});
}

var api={all:all,put:put,del:del,clear:clear,toDrop:toDrop,MAX:MAX,MAX_AGE:MAX_AGE};
if(typeof window !=="undefined")window.JavisChatCache=api;
if(typeof module !=="undefined"&&module.exports)module.exports=api;
})();
