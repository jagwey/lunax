





(function(){
"use strict";


function move(list,from,to){
const out=list.slice();
if(from < 0||from >=out.length||to==null||to===from)return out;
const x=out.splice(from,1)[0];
out.splice(Math.max(0,Math.min(to,out.length)),0,x);
return out;
}

function swapAt(list,i){
const out=list.slice();
if(i < 1||i >=out.length)return out;
const x=out[i - 1];out[i - 1]=out[i];out[i]=x;
return out;
}

const api={move:move,swapAt:swapAt};
if(typeof module !=="undefined"&&module.exports)module.exports=api;
if(typeof document==="undefined")return;



function place(pop){
if(!pop||!pop.parentElement)return;
pop.style.left="";pop.style.top="";pop.style.bottom="";pop.style.maxHeight="";
const vw=document.documentElement.clientWidth;
const rc=pop.getBoundingClientRect();
let dx=0;
if(rc.right > vw - 12)dx=vw - 12 - rc.right;
if(rc.left + dx < 12)dx=12 - rc.left;
if(dx)pop.style.left=(pop.offsetLeft + dx)+ "px";


let sc=pop.parentElement.parentElement;
while(sc&&sc !==document.body&&!/(auto|scroll)/.test(getComputedStyle(sc).overflowY))sc=sc.parentElement;
const top=sc&&sc !==document.body?Math.max(0,sc.getBoundingClientRect().top):0;
const a=pop.parentElement.getBoundingClientRect(),h=pop.scrollHeight;
const above=a.top - top - 12,below=window.innerHeight - a.bottom - 12;
const up=above >=Math.min(h,320)||above > below;
if(up){pop.style.top="auto";pop.style.bottom="calc(100% + 6px)";}
else{pop.style.bottom="auto";pop.style.top="calc(100% + 6px)";}
pop.style.maxHeight=Math.max(160,(up?above:below)- 6)+ "px";
}





let cur=null,line=null,docBound=false;

function begin(st,ev){
const item=st.pend.item,key=item.dataset.dnd;
const items=Array.prototype.slice.call(st.root.querySelectorAll('[data-dnd="' + key + '"]'));
st.drag={key:key,item:item,from:items.indexOf(item),others:items.filter((x)=> x !==item),
y0:st.pend.y0,s0:window.scrollY,to:null};
item.classList.remove("ord-pressing");item.classList.add("ord-dragging");
document.body.classList.add("ord-is-dragging");
try{item.setPointerCapture(st.pend.id);}catch(e){}
if(navigator.vibrate){try{navigator.vibrate(15);}catch(e){}}
at(st,ev?ev.clientY:st.pend.y0);
}
function at(st,y){
const d=st.drag;
d.item.style.transform="translateY(" +(y - d.y0 + window.scrollY - d.s0)+ "px)";
const rects=d.others.map((x)=> x.getBoundingClientRect());
d.to=rects.filter((r)=> r.top + r.height / 2 < y).length;
if(!rects.length)return;
const box=d.item.getBoundingClientRect();
const ly=d.to < rects.length?rects[d.to].top - 6:rects[rects.length - 1].bottom + 4;
line.style.top=ly + "px";line.style.left=box.left + "px";line.style.width=box.width + "px";
line.hidden=false;
}
function forget(st){
if(st.pend&&st.pend.timer)clearTimeout(st.pend.timer);
if(st.pend&&st.pend.item)st.pend.item.classList.remove("ord-pressing");
st.pend=null;
}
function end(){
const st=cur;
if(!st)return;
if(!st.drag){forget(st);return;}
const d=st.drag;
d.item.style.transform="";d.item.classList.remove("ord-dragging");
document.body.classList.remove("ord-is-dragging");
line.hidden=true;st.drag=null;forget(st);
st.swallow=true;setTimeout(()=>{st.swallow=false;},0);
if(d.to !=null&&d.to !==d.from&&st.opt.onDrop)st.opt.onDrop(d.key,d.from,d.to);
}
function bindDocument(){
if(docBound)return;
docBound=true;
line=document.createElement("div");
line.className="ord-drop-line";line.hidden=true;
document.body.appendChild(line);
document.addEventListener("pointermove",(ev)=>{
const st=cur;
if(!st)return;
if(st.drag){
if(ev.clientY < 80)window.scrollBy(0,-14);else if(ev.clientY > window.innerHeight - 80)window.scrollBy(0,14);
at(st,ev.clientY);return;
}
if(!st.pend)return;
const d=Math.hypot(ev.clientX - st.pend.x0,ev.clientY - st.pend.y0);
if(st.pend.touch){if(d > 8)forget(st);}else if(d > 5)begin(st,ev);
});
document.addEventListener("touchmove",(ev)=>{if(cur&&cur.drag)ev.preventDefault();},{passive:false});
document.addEventListener("pointerup",end);
document.addEventListener("pointercancel",end);
}



function bindDrag(root,opt){
if(root._ordDrag){root._ordDrag.opt=opt;return;}
const st=root._ordDrag={opt:opt,pend:null,drag:null,swallow:false,root:root};
bindDocument();
root.addEventListener("pointerdown",(ev)=>{
if(ev.button > 0)return;
const grip=ev.target.closest(".ord-grip");
const zone=grip||ev.target.closest(".ord-head, .ord-acct");
if(!zone)return;
if(!grip&&ev.target.closest("button, input, select, textarea, a, label, .ord-menu, .ord-chips, .info-body"))return;
const item=zone.closest("[data-dnd]");
if(!item||!root.contains(item))return;
if(item.parentElement.querySelectorAll('[data-dnd="' + item.dataset.dnd + '"]').length < 2)return;
if(cur&&cur !==st){if(cur.drag)end();else forget(cur);}
cur=st;
st.pend={item:item,id:ev.pointerId,x0:ev.clientX,y0:ev.clientY,touch:ev.pointerType !=="mouse",timer:null};
if(grip){ev.preventDefault();begin(st,null);return;}
if(st.pend.touch){
item.classList.add("ord-pressing");
st.pend.timer=setTimeout(()=>{if(st.pend)begin(st,null);},350);
}
});
root.addEventListener("contextmenu",(ev)=>{if(st.drag||st.pend)ev.preventDefault();});
root.addEventListener("click",(ev)=>{
if(st.swallow){st.swallow=false;ev.preventDefault();ev.stopPropagation();}
},true);
}

api.place=place;
api.bindDrag=bindDrag;
window.JavisModelsOrder=api;
})();
