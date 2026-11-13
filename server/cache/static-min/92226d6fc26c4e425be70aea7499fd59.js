







(function(){
const sel=document.getElementById("graphSource");
if(!sel)return;

function label(b){


const n=b.notes?" · " + b.notes +(b.notes_capped?"+":""):"";



return(b.label||b.name)+ n;
}


function normPath(p){
return(p||"").replace(/[\\/]+$/,"").replace(/\\/g,"/").toLowerCase();
}




async function pathExists(p){
try{
const resp=await fetch("/path/exists?path=" + encodeURIComponent(p));
if(!resp.ok)return{exists:null,is_dir:null};
const j=await resp.json();
if(!j||typeof j.is_dir==="undefined")return{exists:null,is_dir:null};
return j;
}catch(e){
return{exists:null,is_dir:null};
}
}






async function pruneCustomBrains(realBrains){
let moved=false;
let list;
try{list=JSON.parse(localStorage.getItem("javis.brains")||"[]");}
catch(e){list=[];}
if(!Array.isArray(list))list=[];
const realPaths=new Set((realBrains||[]).map((b)=> normPath(b.path)));
const kept=[];
for(const b of list){
if(!b||!b.path)continue;
if(realPaths.has(normPath(b.path)))continue;
const chk=await pathExists(b.path);
if(chk&&chk.is_dir===true){kept.push(b);continue;}
if(chk&&chk.exists===null){kept.push(b);continue;}

}
if(kept.length !==list.length){
localStorage.setItem("javis.brains",JSON.stringify(kept));
}

const keepVals=new Set(kept.map((b)=> "path:" + b.path));
[...sel.querySelectorAll("option[data-custom]")].forEach((o)=>{
if(keepVals.has(o.value))return;
if(sel.value===o.value){
sel.value="brain";
localStorage.setItem("javis.graphSource","brain");
sel.dispatchEvent(new Event("change"));
moved=true;
}
o.remove();
});


[...sel.querySelectorAll("optgroup")].forEach((g)=>{
if(!g.querySelector||!g.querySelector("option"))g.remove();
});
return moved;
}





const RETRY_MS=[2000,3000,5000,8000,13000,20000,30000];
let retries=0,retryTimer=null;

async function fetchBrains(){
try{
const resp=await fetch("/brains");
if(!resp||resp.ok===false)return null;
const data=await resp.json();
return data&&Array.isArray(data.brains)?data:null;
}catch(e){
return null;
}
}

async function loadBrains(selectPath,restoreSaved){
const data=await fetchBrains();
if(!data){

if(restoreSaved&&!retryTimer){
const wait=RETRY_MS[Math.min(retries,RETRY_MS.length - 1)];
retries +=1;
retryTimer=setTimeout(()=>{retryTimer=null;loadBrains(selectPath,restoreSaved);},wait);
}
return;
}
retries=0;


if(retryTimer){clearTimeout(retryTimer);retryTimer=null;restoreSaved=true;}
const brains=data.brains;

const before=sel.value;
[...sel.querySelectorAll("option[data-brain]")].forEach((o)=> o.remove());

const defOpt=sel.querySelector('option[value="brain"]');
const frag=document.createDocumentFragment();


brains.forEach((b)=>{
const opt=b.is_default&&defOpt?defOpt:document.createElement("option");
if(!b.is_default){
opt.value="path:" + b.path;
opt.dataset.brain="1";
}
opt.textContent=label(b);
opt.dataset.brainName=b.name;
opt.dataset.brainPath=b.path||"";
opt.dataset.brainLabel=b.label||b.name;
opt.dataset.notes=String(b.notes||0)+(b.notes_capped?"+":"");
frag.appendChild(opt);
});
const firstOther=sel.querySelector("optgroup");
if(firstOther)sel.insertBefore(frag,firstOther);
else sel.appendChild(frag);


const moved=await pruneCustomBrains(brains);
const has=(v)=>[...sel.options].some((o)=> o.value===v);
if(!moved){
if(!before||has(before)){
if(before&&sel.value !==before)sel.value=before;
}else{


sel.value="brain";
localStorage.setItem("javis.graphSource","brain");
sel.dispatchEvent(new Event("change"));
}
}

if(selectPath){
const want="path:" + selectPath;
if([...sel.options].some((o)=> o.value===want)){
sel.value=want;
localStorage.setItem("javis.graphSource",want);
sel.dispatchEvent(new Event("change"));
}
}else if(restoreSaved){
const saved=localStorage.getItem("javis.graphSource");
if(saved&&saved !==sel.value&&[...sel.options].some((o)=> o.value===saved)){
sel.value=saved;
sel.dispatchEvent(new Event("change"));
}
}
}





async function post(url,fields){
const fd=new FormData();
Object.keys(fields).forEach((k)=> fd.append(k,fields[k]));
try{
const r=await fetch(url,{method:"POST",body:fd});
const d=await r.json().catch(()=>({}));
return d&&typeof d==="object"?d:{};
}catch(e){
return{ok:false,error:window.t("bpick.net_err"),net:true};
}
}
function optionOf(value){
return[...sel.options].find((o)=> o.value===value)||null;
}

async function create(name){
const r=await post("/brains/new",{name:(name||"").trim()});
if(!r.ok)return{ok:false,error:r.error||window.t("brains.create_failed")};
await loadBrains(r.path,false);
return r;
}



async function rename(value,label){
const r=await post("/brains/label",{brain:value,label:(label||"").trim()});
if(!r.ok)return{ok:false,error:r.error||window.t("brains.rename_failed")};
await loadBrains(null,false);
try{window.dispatchEvent(new CustomEvent("javis:brain-renamed",{detail:{brain:value,label:r.label}}));}catch(e){}
return r;
}



async function remove(value,typed){
const opt=optionOf(value);
if(value==="brain")return{ok:false,error:window.t("brains.cannot_delete_default")};
if(!opt||!opt.dataset.brain)return{ok:false,error:window.t("brains.only_listed")};
const name=opt.dataset.brainName;
const r=await post("/brains/delete",{name:name,confirm:(typed||"").trim()});
if(!r.ok)return{ok:false,error:r.error||window.t("brains.delete_failed")};
const wasCurrent=sel.value===value;
if(wasCurrent){
sel.value="brain";
localStorage.setItem("javis.graphSource","brain");
}
await loadBrains(null,false);
if(wasCurrent)sel.dispatchEvent(new Event("change"));
return r;
}




async function setDefault(value){
const opt=optionOf(value);
if(!opt||!opt.dataset.brain)return{ok:false,error:window.t("brains.only_listed")};
const def=optionOf("brain");
const stayOn=sel.value==="brain"&&def&&def.dataset.brainPath?"path:" + def.dataset.brainPath:"";
const r=await post("/brains/default",{brain:value});
if(!r.ok)return{ok:false,error:r.error||window.t("brains.default_failed")};
await loadBrains(null,false);
if(stayOn&&optionOf(stayOn)){
sel.value=stayOn;
localStorage.setItem("javis.graphSource",stayOn);
sel.dispatchEvent(new Event("change"));
}
return r;
}


function forget(value){
const opt=optionOf(value);
if(!opt||!opt.dataset.custom)return{ok:false,error:window.t("brains.only_listed")};
let list;
try{list=JSON.parse(localStorage.getItem("javis.brains")||"[]");}catch(e){list=[];}
if(!Array.isArray(list))list=[];
list=list.filter((b)=> b&&("path:" + b.path)!==value);
localStorage.setItem("javis.brains",JSON.stringify(list));
const wasCurrent=sel.value===value;
if(wasCurrent){
sel.value="brain";
localStorage.setItem("javis.graphSource","brain");
}
const grp=opt.parentNode;
opt.remove();
if(grp&&grp.tagName==="OPTGROUP"&&!grp.children.length)grp.remove();
if(wasCurrent)sel.dispatchEvent(new Event("change"));
return{ok:true};
}


async function adopt(path){
await loadBrains(path,false);
}

loadBrains(null,true);

window.JavisBrains={reload:()=> loadBrains(null,false),create,rename,remove,forget,adopt,setDefault};
})();
