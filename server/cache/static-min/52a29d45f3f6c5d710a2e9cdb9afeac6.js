












(function(){
"use strict";

const CACHE={};
const CACHE_MS=5*60*1000;

const esc=(s)=> String(s==null?"":s)
.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
.replace(/"/g,"&quot;").replace(/'/g,"&#39;");
const T=(k)=>(window.t?window.t(k):k);
const IC=(n,o)=>(window.ic?window.ic(n,o):"");







const DANG_TAI={};




const EMPTY_MS=4000;
let GEN=0;
function tai(pid){
if(DANG_TAI[pid])return DANG_TAI[pid];

const force=pid==="openai-oauth"?"&refresh=1":"";
const gen=GEN;
const p=fetch("/provider/models?provider=" + encodeURIComponent(pid)+ force)
.then((r)=> r.json())
.then((d)=>{
const ids=(d&&d.models)||[];
return{models:ids,ts:Date.now(),why:ids.length?"":String((d&&d.error)||"")};
})
.catch(()=>{


const c=gen===GEN?CACHE[pid]:null;
return c&&c.models.length?{models:c.models,ts:Date.now(),why:""}:{models:[],ts:Date.now(),why:""};
})
.then((e)=>{
if(DANG_TAI[pid]===p)delete DANG_TAI[pid];
if(gen===GEN)CACHE[pid]=e;
return e.models;
});
DANG_TAI[pid]=p;
return p;
}
async function models(pid){
const c=CACHE[pid];
if(c){
const age=Date.now()- c.ts;
if(!c.models.length)return age >=EMPTY_MS?tai(pid):c.models;
if(age >=CACHE_MS)tai(pid);
return c.models;
}
return tai(pid);
}



function peek(pid){
const c=CACHE[pid];
if(!c)return null;
if(!c.models.length&&Date.now()- c.ts >=EMPTY_MS)return null;
return c.models;
}

function why(pid){return(CACHE[pid]&&CACHE[pid].why)||"";}

function clearCache(){
GEN++;
Object.keys(CACHE).forEach((k)=> delete CACHE[k]);
Object.keys(DANG_TAI).forEach((k)=> delete DANG_TAI[k]);
}




























function nhaDaXep(provs){
return provs.map((p,i)=>[p,i])
.sort((x,y)=>(Number(!!y[0].configured)- Number(!!x[0].configured))||(x[1]- y[1]))
.map((x)=> x[0]);
}

async function render(o){
o=o||{};
o.cho=[];


const provs=nhaDaXep((o.providers||[]).filter((p)=> !o.connectedOnly||p.configured));
const sel=o.selected||{};
const short=o.short||((x)=> x);
const mark=o.mark||(()=> "");
const limit=o.limit||60;
const q=(o.filter||"").trim().toLowerCase();

const dauNha=(p,mo)=>{
const on=!!p.configured;


return `<div class="mb-prov ${on?"":"off"}" data-prov="${on?esc(p.id):""}">`
+ `<span>${p.label}${mark(p)}</span>`
+ `<span>${on?IC(mo?"chevron-down":"chevron-right")
:IC("lock",{cls:"ic-dim"})}</span></div>`
+(on?"":`<div class="mb-link" data-goto="models">+ ${esc(T("mpick.add_key"))}</div>`);
};
const hangModel=(p,ids)=>{
let h="";
for(const id of ids.slice(0,limit)){
const cur=p.id===sel.provider&&id===sel.model;
h +=`<div class="mb-item ${cur?"cur":""}" data-prov="${esc(p.id)}" `
+ `data-model="${esc(id)}"><span class="tick">`
+ `${cur?IC("check",{cls:"ic-ok"}):""}</span><span>${esc(short(id))}</span></div>`;
}
if(ids.length > limit){
h +=`<div class="mb-empty">${esc(T("mpick.more").replace("{n}",String(ids.length - limit)))}</div>`;
}
return h;
};
const dangTai=`<div class="mb-empty pg-loading">${esc(T("mpick.loading"))}</div>`;



const khongCoDanhSach=(p)=>{
const lyDo=why(p.id);
return `<div class="mb-empty">${esc(T("mpick.no_list"))}${lyDo?" " + esc(lyDo):""}</div>`
+ `<div class="mb-link" data-goto="models">${esc(T("mpick.fix_on_models"))}</div>`;
};

let html=`<input class="mb-search" id="${esc(o.searchId||"mlSearch")}" `
+ `placeholder="${esc(T("mpick.search_ph"))}" value="${esc(o.filter||"")}">`;
html +=o.extraTop||"";

if(q){
let thay=0;
for(const p of provs){
const trungTen=(p.label||"").toLowerCase().includes(q)||(p.id||"").toLowerCase().includes(q);
if(!p.configured){
if(trungTen){html +=dauNha(p,false);thay++;}
continue;
}


const ds=CACHE[p.id]?CACHE[p.id].models:null;
if(!ds){
o.cho.push(models(p.id));
html +=dauNha(p,true)+ dangTai;
thay++;
continue;
}
if(Date.now()-(CACHE[p.id].ts||0)>=CACHE_MS)models(p.id);
const ids=trungTen?ds:ds.filter((id)=> id.toLowerCase().includes(q));
if(!ids.length)continue;
html +=dauNha(p,true)+ hangModel(p,ids);
thay++;
}
if(!thay)html +=`<div class="mb-empty">${esc(T("mpick.no_match"))}</div>`;
return html;
}

for(const p of provs){
const mo=!!o.expanded&&p.id===o.expanded;
html +=dauNha(p,mo);
if(!p.configured||!mo)continue;

if(o.noWait&&!peek(p.id)){
o.cho.push(models(p.id));
html +=dangTai;
continue;
}
const ids=await models(p.id);
if(!ids.length)html +=khongCoDanhSach(p);
html +=hangModel(p,ids);
}
return html;
}

window.JavisModelList={models,peek,why,render,clearCache};
})();
