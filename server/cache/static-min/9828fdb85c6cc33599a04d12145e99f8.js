










(function(){
"use strict";

var EMPTY={pinned:[],open:[]};

function cleanList(list){
var out=[],seen={};
(Array.isArray(list)?list:[]).forEach(function(x){
var p=String(x==null?"":x).replace(/\\/g,"/").replace(/^\/+|\/+$/g,"");
if(!p||seen[p])return;
seen[p]=true;
out.push(p);
});
return out;
}

function clean(prefs){
prefs=prefs||EMPTY;
return{pinned:cleanList(prefs.pinned),open:cleanList(prefs.open)};
}


function toBrain(rel,home){
rel=String(rel||"");
if(!home)return rel||null;
if(rel.indexOf(home + "/")===0)return rel.slice(home.length + 1);
return null;
}

function toTree(path,home){
return home?home + "/" + path:path;
}

function has(list,path){
return !!path&&(list||[]).indexOf(path)!==-1;
}


function toggled(prefs,field,path){
var next=clean(prefs);
var at=next[field].indexOf(path);
if(at===-1)next[field].push(path);else next[field].splice(at,1);
return next;
}



function splitRoot(items,prefs,home){
var pinnedAtRoot={};
var pinned=cleanList(prefs&&prefs.pinned).map(function(path){
var cut=path.lastIndexOf("/");
if(cut===-1)pinnedAtRoot[path]=true;
return{
path:path,
parent:cut===-1?(home||""):toTree(path.slice(0,cut),home),
item:{name:path.slice(cut + 1),type:"dir",ext:""},
};
});
var rest=(items||[]).filter(function(it){return !(it&&it.type==="dir"&&pinnedAtRoot[it.name]);});
return{pinned:pinned,rest:rest};
}




function chain(path,prefs,home){
var segs=String(path||"").split("/").filter(Boolean),out=[],acc="";
segs.forEach(function(seg){
acc=acc?acc + "/" + seg:seg;
if(has(prefs&&prefs.pinned,acc))out=[];
out.push(toTree(acc,home));
});
return out;
}


function openPlan(prefs,home){
var out=[],seen={};
cleanList(prefs&&prefs.open).forEach(function(path){
chain(path,prefs,home).forEach(function(rel){
if(!seen[rel]){seen[rel]=true;out.push(rel);}
});
});
return out.sort(function(a,b){return a.split("/").length - b.split("/").length;});
}

var pure={clean:clean,toBrain:toBrain,toTree:toTree,has:has,toggled:toggled,splitRoot:splitRoot,
chain:chain,openPlan:openPlan};
if(typeof module !=="undefined"&&module.exports)module.exports=pure;
if(typeof window==="undefined")return;

var cache={};
var pending={};



function load(brain,force){
if(cache[brain]&&!force)return Promise.resolve(cache[brain]);
if(pending[brain])return pending[brain];
var req=fetch("/files/tree-prefs?brain=" + encodeURIComponent(brain))
.then(function(r){return r.ok?r.json():null;})
.then(function(d){if(d&&d.ok)cache[brain]=clean(d);})
.catch(function(){})
.then(function(){delete pending[brain];return cache[brain]||clean(EMPTY);});
pending[brain]=req;
return req;
}

function current(brain){
return cache[brain]||clean(EMPTY);
}


function save(brain,prefs){
var before=current(brain),next=clean(prefs);
cache[brain]=next;
var fd=new FormData();
fd.append("brain",brain);
fd.append("pinned",JSON.stringify(next.pinned));
fd.append("open",JSON.stringify(next.open));
return fetch("/files/tree-prefs",{method:"POST",body:fd})
.then(function(r){return r.ok?r.json():null;})
.then(function(d){
if(d&&d.ok){cache[brain]=clean(d);return true;}
cache[brain]=before;
return false;
})
.catch(function(){cache[brain]=before;return false;});
}

window.JavisVaultPins={
clean:clean,toBrain:toBrain,toTree:toTree,has:has,toggled:toggled,splitRoot:splitRoot,chain:chain,
openPlan:openPlan,load:load,current:current,save:save,
};
})();
