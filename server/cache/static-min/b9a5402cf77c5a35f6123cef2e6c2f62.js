

















(function(){
"use strict";

var ic=(typeof window !=="undefined"&&window.ic)?window.ic:function(){return "";};



function dich(k){
try{
if(typeof window !=="undefined"&&window.t)return window.t(k);
return require("./i18n/vi.json")[k]||k;
}catch(e){}
return k;
}
function nhan(c){return dich(c&&c.label);}

function esc(s){
return String(s==null?"":s)
.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
.replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}





var MAC=(typeof navigator !=="undefined")&&
/Mac|iPhone|iPad/.test(navigator.platform||navigator.userAgent||"");


function exec(ctx,cmd,val){
try{ctx.wys.focus();document.execCommand(cmd,false,val==null?null:val);}catch(e){}
}

function wrapTa(ctx,b,a,ph){
var ta=ctx.ta,s=ta.selectionStart,e=ta.selectionEnd;
var sel=ta.value.slice(s,e)||ph||"";
ta.value=ta.value.slice(0,s)+ b + sel + a + ta.value.slice(e);
ta.selectionStart=s + b.length;ta.selectionEnd=s + b.length + sel.length;ta.focus();
}

function lineTa(ctx,prefix){
var ta=ctx.ta,s=ta.selectionStart,e=ta.selectionEnd,v=ta.value;
var ls=v.lastIndexOf("\n",s - 1)+ 1;
var block=v.slice(ls,e).split("\n").map(function(ln,i){
return prefix.replace("{n}",i + 1)+ ln;
}).join("\n");
ta.value=v.slice(0,ls)+ block + v.slice(e);ta.focus();
}
function insTa(ctx,t){
var ta=ctx.ta,s=ta.selectionStart;
ta.value=ta.value.slice(0,s)+ t + ta.value.slice(s);
ta.selectionStart=ta.selectionEnd=s + t.length;ta.focus();
}



var CB_HTML='<input type="checkbox" class="md-cb" contenteditable="false"> ';
function caretEnd(el){
try{
var r=document.createRange();r.selectNodeContents(el);r.collapse(false);
var s=window.getSelection();s.removeAllRanges();s.addRange(r);
}catch(e){}
}


function liAtCaret(wys){
var s=window.getSelection();
var n=s&&s.anchorNode;
var el=n&&(n.nodeType===1?n:n.parentElement);
return(el&&el.closest&&wys&&wys.contains(el))?el.closest("li"):null;
}
function wysTask(ctx){
var wys=ctx.wys;
try{wys.focus();}catch(e){}
var li=liAtCaret(wys);


if(!li){
try{document.execCommand("insertUnorderedList");}catch(e){}
li=liAtCaret(wys);
}
if(!li){try{document.execCommand("insertHTML",false,CB_HTML);}catch(e){}return;}
if(li.classList.contains("task-item"))return;
li.classList.add("task-item");
li.insertAdjacentHTML("afterbegin",CB_HTML);
caretEnd(li);
}



var INDENT="    ";






function parseListLine(line){
var l=String(line==null?"":line).replace(/\u00a0/g," ");
var m= /^(\s*)([-*+]) \[([ xX])\](?: (.*))?$/.exec(l);
if(m){
return{kind:"task",indent:m[1],content:m[4]||"",
marker:m[1]+ m[2]+ " [" + m[3]+ "] ",next:m[1]+ m[2]+ " [ ] "};
}

m= /^(\s*)([-*+]) (.*)$/.exec(l);
if(m)return{kind:"ul",indent:m[1],content:m[3],marker:m[1]+ m[2]+ " ",next:m[1]+ m[2]+ " "};
m= /^(\s*)(\d{1,9})([.)]) (.*)$/.exec(l);
if(m){
return{kind:"ol",indent:m[1],content:m[4],marker:m[1]+ m[2]+ m[3]+ " ",
next:m[1]+(parseInt(m[2],10)+ 1)+ m[3]+ " "};
}
return null;
}



function insideCodeFence(v,lineStart){
var fences=v.slice(0,lineStart).split("\n").filter(function(ln){
return /^ {0,3}(```|~~~)/.test(ln);
});
return fences.length%2===1;
}


function continueList(value,pos){
var v=String(value==null?"":value);
if(typeof pos !=="number"||pos !==Math.floor(pos)||pos < 0||pos > v.length)return null;
var ls=v.lastIndexOf("\n",pos - 1)+ 1;
var le=v.indexOf("\n",pos);if(le < 0)le=v.length;
if(insideCodeFence(v,ls))return null;
var d=parseListLine(v.slice(ls,le));
if(!d)return null;
if(pos - ls < d.marker.length)return null;

if(!d.content.trim())return{s:ls,e:le,text:""};
return{s:pos,e:pos,text:"\n" + d.next};
}





function indentLines(value,s,e,outdent){
var v=String(value==null?"":value);
if(typeof s !=="number"||typeof e !=="number"||s < 0||e > v.length||s > e)return null;
var ls=v.lastIndexOf("\n",s - 1)+ 1;
var e2=(e > s&&v.charAt(e - 1)==="\n")?e - 1:e;
var le=v.indexOf("\n",e2);if(le < 0)le=v.length;
var block=v.slice(ls,le);
if(!outdent&&s===e&&!parseListLine(block)){
return{s:s,e:s,text:INDENT,selS:s + INDENT.length,selE:s + INDENT.length};
}
var firstDelta=0,total=0;
var out=block.split("\n").map(function(ln,i){
var d=INDENT.length;
if(!outdent)ln=INDENT + ln;
else{
var m= /^( {1,4}|\t)/.exec(ln);
d=m?-m[1].length:0;
if(m)ln=ln.slice(m[1].length);
}
if(i===0)firstDelta=d;
total +=d;
return ln;
}).join("\n");
if(!total)return null;
return{s:ls,e:le,text:out,

selS:(s===ls&&s !==e)?ls:Math.max(ls,s + firstDelta),selE:Math.max(ls,e + total)};
}



function typedListMarker(text){
var t=String(text==null?"":text).replace(/\u00a0/g," ");
if(/^[-*+] $/.test(t))return{kind:"ul"};
var m= /^(\d{1,9})[.)] $/.exec(t);
if(m)return{kind:"ol",start:parseInt(m[1],10)};
return null;
}







var CMDS=[



{id:"bold",label:"ecmd.bold",slash:false,btn:{text:"B",style:"font-weight:700"},
key:{letter:"b",show:"B"},
wys:function(c){exec(c,"bold");},
src:function(c){wrapTa(c,"**","**",dich("ecmd.ph_bold"));}},

{id:"italic",label:"ecmd.italic",slash:false,btn:{text:"I",style:"font-style:italic"},
key:{letter:"i",show:"I"},
wys:function(c){exec(c,"italic");},
src:function(c){wrapTa(c,"*","*",dich("ecmd.ph_italic"));}},

{id:"h1",label:"ecmd.h1",kw:"heading tieu de lon",btn:{text:"H1"},
key:{alt:true,code:"Digit1",show:"1"},
wys:function(c){exec(c,"formatBlock","H1");},
src:function(c){lineTa(c,"# ");}},

{id:"h2",label:"ecmd.h2",kw:"heading tieu de",btn:{text:"H2"},
key:{alt:true,code:"Digit2",show:"2"},
wys:function(c){exec(c,"formatBlock","H2");},
src:function(c){lineTa(c,"## ");}},

{id:"h3",label:"ecmd.h3",kw:"heading tieu de nho",btn:{text:"H3"},
key:{alt:true,code:"Digit3",show:"3"},
wys:function(c){exec(c,"formatBlock","H3");},
src:function(c){lineTa(c,"### ");}},

{id:"ul",label:"ecmd.ul",kw:"bullet danh sach list",btn:{text:"•"},
key:{shift:true,code:"Digit8",show:"8"},
wys:function(c){exec(c,"insertUnorderedList");},
src:function(c){lineTa(c,"- ");}},

{id:"ol",label:"ecmd.ol",kw:"so thu tu numbered list",btn:{text:"1."},
key:{shift:true,code:"Digit7",show:"7"},
wys:function(c){exec(c,"insertOrderedList");},
src:function(c){lineTa(c,"{n}. ");}},


{id:"task",label:"ecmd.task",kw:"task viec can lam todo o vuong tick",
btn:{icon:"list-todo"},
key:{shift:true,code:"Digit9",show:"9"},
wys:wysTask,
src:function(c){lineTa(c,"- [ ] ");}},

{id:"quote",label:"ecmd.quote",kw:"blockquote trich",btn:{icon:"quote"},

key:{shift:true,code:"Period",show:"."},
wys:function(c){exec(c,"formatBlock","BLOCKQUOTE");},
src:function(c){lineTa(c,"> ");}},

{id:"code",label:"ecmd.code",kw:"ma nguon inline",btn:{text:"</>"},
key:{letter:"e",show:"E"},
wys:function(c){exec(c,"insertHTML","<code>code</code>");},
src:function(c){wrapTa(c,"`","`","code");}},

{id:"link",label:"ecmd.link",kw:"lien ket url",btn:{icon:"link"},
key:{letter:"k",show:"K"},
run:function(c){
var u=prompt("URL:","https://");
if(!u)return;
if(c.mode()==="wys")exec(c,"createLink",u);else wrapTa(c,"[","](" + u + ")",dich("ecmd.ph_text"));
}},




{id:"image",label:"ecmd.image",kw:"chen anh hinh image picture photo",btn:{icon:"image"},
run:function(c){
var NI=(typeof window !=="undefined")&&window.JavisNoteImages;
if(NI&&NI.pickFiles)NI.pickFiles(c);
}},

{id:"hr",label:"ecmd.hr",kw:"duong ke ngan cach",btn:{text:"―"},
wys:function(c){exec(c,"insertHorizontalRule");},
src:function(c){insTa(c,"\n---\n");}},
];


function keyLabel(c){
if(!c||!c.key)return "";
var p=[MAC?"Cmd":"Ctrl"];
if(c.key.shift)p.push("Shift");
if(c.key.alt)p.push(MAC?"Opt":"Alt");
p.push(c.key.show);
return p.join("+");
}


function matchCmd(e){
if(!e||!(e.ctrlKey||e.metaKey))return null;
for(var i=0;i < CMDS.length;i++){
var c=CMDS[i];
if(!c.key)continue;
if(!!c.key.shift !==!!e.shiftKey)continue;
if(!!c.key.alt !==!!e.altKey)continue;
if(c.key.code){if(e.code !==c.key.code)continue;}
else if(c.key.letter){if(String(e.key||"").toLowerCase()!==c.key.letter)continue;}
else continue;
return c;
}
return null;
}

function bo_dau(s){
return String(s==null?"":s).normalize("NFD").replace(/[̀-ͯ]/g,"")
.replace(/\u0111/g,"d").replace(/\u0110/g,"D").toLowerCase();
}


function menuCmds(){
return CMDS.filter(function(c){return c.slash !==false;});
}

function filterCmds(q){
var ds=menuCmds();
var t=bo_dau(q).trim();
if(!t)return ds;
return ds.filter(function(c){



return(bo_dau(nhan(c))+ " " + c.id + " " +(c.kw||"")).indexOf(t)!==-1;
});
}


function slashTrigger(truoc){
return /(^|\s)$/.test(String(truoc==null?"":truoc).replace(/ /g," "));
}

function run(id,ctx){
var c=null;
for(var i=0;i < CMDS.length;i++)if(CMDS[i].id===id){c=CMDS[i];break;}
if(!c||!ctx)return false;
if(c.run){c.run(ctx);return true;}
if(ctx.mode()==="wys"){if(c.wys)c.wys(ctx);}
else if(c.src)c.src(ctx);
return true;
}

var api={
CMDS:CMDS,run:run,keyLabel:keyLabel,matchCmd:matchCmd,
menuCmds:menuCmds,filterCmds:filterCmds,slashTrigger:slashTrigger,esc:esc,
parseListLine:parseListLine,continueList:continueList,indentLines:indentLines,typedListMarker:typedListMarker,

btnHtml:function(c){return c.btn.icon?ic(c.btn.icon):esc(c.btn.text);},
btnTitle:function(c){var k=keyLabel(c);return nhan(c)+(k?" (" + k + ")":"");},
};


if(typeof document !=="undefined"){


function ctxTu(target){
if(!target||!target.closest)return null;
var wys=target.closest(".ne-wys");
if(wys){
var src=wys.parentElement?wys.parentElement.querySelector(".ne-src textarea"):null;
return{mode:function(){return "wys";},wys:wys,ta:src};
}
var ta=target.closest(".ne-src")?target:null;
if(ta&&ta.tagName==="TEXTAREA"){
var pane=ta.closest(".ne-panes");
return{mode:function(){return "source";},ta:ta,
wys:pane?pane.querySelector(".ne-wys"):null};
}
return null;
}

api.contextFor=ctxTu;


document.addEventListener("keydown",function(e){
var c=matchCmd(e);
if(!c)return;
var ctx=ctxTu(e.target);
if(!ctx)return;
e.preventDefault();
e.stopPropagation();
run(c.id,ctx);
},true);


var pop=null,mItems=[],mSel=0,mNode=null,mOff=-1,mCtx=null,mQuery="";

function dongMenu(){
if(pop){pop.remove();pop=null;}
mItems=[];mSel=0;mNode=null;mOff=-1;mCtx=null;mQuery="";
}
function veMenu(){
pop.innerHTML=mItems.map(function(c,i){
return '<div class="ec-item' +(i===mSel?" sel":"")+ '" data-i="' + i + '">' +
'<span class="ec-ic">' + api.btnHtml(c)+ "</span>" +
'<span class="ec-lb">' + esc(nhan(c))+ "</span>" +
'<span class="ec-key">' + esc(keyLabel(c))+ "</span></div>";
}).join("");


try{
var el=pop.querySelector(".ec-item.sel");
if(el&&el.scrollIntoView)el.scrollIntoView({block:"nearest"});
}catch(e){}
}
function moMenu(){
if(!pop){
pop=document.createElement("div");
pop.className="ec-pop";
document.body.appendChild(pop);
pop.addEventListener("mousedown",function(e){e.preventDefault();});
pop.addEventListener("click",function(e){
var it=e.target.closest(".ec-item");
if(it)chon(+it.dataset.i);
});
}
veMenu();
try{
var s=window.getSelection();
var r=s.getRangeAt(0).getBoundingClientRect();
var left=r.left||0,top=r.bottom||0;
if(!left&&!top&&s.anchorNode){
var el=s.anchorNode.nodeType===1?s.anchorNode:s.anchorNode.parentElement;
if(el&&el.getBoundingClientRect){var b=el.getBoundingClientRect();left=b.left;top=b.bottom;}
}
pop.style.left=Math.max(8,Math.min(left,window.innerWidth - 280))+ "px";
pop.style.top=Math.min(top + 4,window.innerHeight - 300)+ "px";
}catch(e){}
}







function xoaChuSlash(){
try{
var s=window.getSelection();
var het=(s&&s.rangeCount&&s.anchorNode===mNode)?s.anchorOffset:mNode.length;
var khoi=mNode.parentNode;
var r=document.createRange();
r.setStart(mNode,mOff);r.setEnd(mNode,Math.max(mOff,het));
r.deleteContents();
var c=document.createRange();
if(mNode.isConnected&&mNode.parentNode)c.setStart(mNode,Math.min(mOff,mNode.length));
else if(khoi&&khoi.isConnected)c.selectNodeContents(khoi);
else return;
c.collapse(true);
s.removeAllRanges();s.addRange(c);
}catch(e){}
}
function chon(i){
var c=mItems[i],ctx=mCtx;
if(!c||!ctx){dongMenu();return;}
xoaChuSlash();
dongMenu();
run(c.id,ctx);
}




var PHIM_DIEU_HUONG={ArrowDown:1,ArrowUp:1,Enter:1,Tab:1,Escape:1};

document.addEventListener("keyup",function(e){
if(pop&&PHIM_DIEU_HUONG[e.key])return;
var ctx=ctxTu(e.target);
if(!ctx||ctx.mode()!=="wys"){if(pop)dongMenu();return;}
var s=window.getSelection();
if(!s||!s.rangeCount||!s.isCollapsed){if(pop)dongMenu();return;}
var node=s.anchorNode;




if(pop&&!(node===mNode&&mNode.textContent.charAt(mOff)==="/"&&s.anchorOffset > mOff)){
dongMenu();
}
if(!pop){
if(e.key !=="/")return;
if(!node||node.nodeType !==3)return;
var off=s.anchorOffset - 1;
if(off < 0||node.textContent.charAt(off)!=="/")return;
if(!slashTrigger(node.textContent.slice(0,off)))return;
mNode=node;mOff=off;mCtx=ctx;mQuery="";mItems=filterCmds("");mSel=0;
moMenu();
return;
}
var q=mNode.textContent.slice(mOff + 1,s.anchorOffset);
if(/\s/.test(q)){dongMenu();return;}


if(q===mQuery)return;
mQuery=q;
mItems=filterCmds(q);mSel=0;
if(!mItems.length){dongMenu();return;}
veMenu();
});


document.addEventListener("keydown",function(e){
if(!pop)return;
if(e.key==="ArrowDown"){mSel=(mSel + 1)%mItems.length;veMenu();e.preventDefault();e.stopImmediatePropagation();}
else if(e.key==="ArrowUp"){mSel=(mSel - 1 + mItems.length)%mItems.length;veMenu();e.preventDefault();e.stopImmediatePropagation();}
else if(e.key==="Enter"||e.key==="Tab"){e.preventDefault();e.stopImmediatePropagation();chon(mSel);}
else if(e.key==="Escape"){e.preventDefault();e.stopImmediatePropagation();dongMenu();}
},true);

document.addEventListener("mousedown",function(e){
if(pop&&!e.target.closest(".ec-pop"))dongMenu();
});








function editTextarea(ta,ed){
try{ta.focus();}catch(x){}
ta.selectionStart=ed.s;ta.selectionEnd=ed.e;
var ok=false;
try{ok=document.execCommand("insertText",false,ed.text);}catch(x){}
if(!ok){
ta.value=ta.value.slice(0,ed.s)+ ed.text + ta.value.slice(ed.e);
ta.dispatchEvent(new Event("input",{bubbles:true}));
}
var a=ed.selS !=null?ed.selS:ed.s + ed.text.length;
var b=ed.selE !=null?ed.selE:a;
ta.selectionStart=a;ta.selectionEnd=b;
}
function markEdited(wys){
try{wys.dispatchEvent(new Event("input",{bubbles:true}));}catch(x){}
}


function saveCaret(){
var s=window.getSelection();
return(s&&s.rangeCount)?{n:s.anchorNode,o:s.anchorOffset}:null;
}
function restoreCaret(c){
if(!c||!c.n||!c.n.isConnected)return;
try{
var r=document.createRange();r.setStart(c.n,c.o);r.collapse(true);
var s=window.getSelection();s.removeAllRanges();s.addRange(r);
}catch(x){}
}
function isList(el){return !!el&&(el.tagName==="UL"||el.tagName==="OL");}
function checkboxOf(li){
for(var c=li.firstElementChild;c;c=c.nextElementSibling){
if(c.tagName==="INPUT"&&c.classList.contains("md-cb"))return c;
}
return null;
}

function liIsEmpty(li){
var t="";
for(var c=li.firstChild;c;c=c.nextSibling){
if(c.nodeType===3)t +=c.textContent;
else if(c.nodeType===1&&!isList(c)&&c.tagName !=="INPUT"&&c.tagName !=="BR")t +=c.textContent;
}
return !t.replace(/[\s\u00a0\u200b]/g,"");
}
function caretAfterCheckbox(li){
var cb=checkboxOf(li);
var next=cb&&cb.nextSibling;
try{
var r=document.createRange();
if(next&&next.nodeType===3)r.setStart(next,Math.min(1,next.length));
else if(cb)r.setStartAfter(cb);
else r.setStart(li,0);
r.collapse(true);
var s=window.getSelection();s.removeAllRanges();s.addRange(r);
}catch(x){}
}

function addCheckbox(li){
if(!li||li.tagName !=="LI"||checkboxOf(li))return false;
li.classList.add("task-item");


li.classList.remove("task-done");


var first=li.firstChild;
if(first&&first.nodeType===3)first.textContent=first.textContent.replace(/^[ \u00a0]+/,"");
li.insertAdjacentHTML("afterbegin",CB_HTML);
return true;
}

function fillNewTask(wys,before){
var li=liAtCaret(wys);
if(!li)return;
if(addCheckbox(li))caretAfterCheckbox(li);


var above=li.previousElementSibling;
if(above&&above !==before&&above.tagName==="LI")addCheckbox(above);
markEdited(wys);
}


function exitList(li){
var cb=checkboxOf(li);
if(cb){var next=cb.nextSibling;cb.remove();if(next&&next.nodeType===3&& /^[ \u00a0]$/.test(next.textContent))next.remove();}
li.classList.remove("task-item","task-done");
if(!li.firstChild)li.appendChild(document.createElement("br"));
try{var r=document.createRange();r.setStart(li,0);r.collapse(true);var s=window.getSelection();s.removeAllRanges();s.addRange(r);}catch(x){}
if(outdentLi(li))return true;
var list=li.parentNode;
try{document.execCommand(list&&list.tagName==="OL"?"insertOrderedList":"insertUnorderedList");}catch(x){}
return true;
}



function indentLi(li){
var above=li.previousElementSibling,list=li.parentNode;
if(!above||above.tagName !=="LI"||!isList(list))return false;
var c=saveCaret();
var sub=above.lastElementChild;
if(!isList(sub)||sub.tagName !==list.tagName){
sub=document.createElement(list.tagName);
above.appendChild(sub);
}
sub.appendChild(li);
restoreCaret(c);
return true;
}


function outdentLi(li){
var list=li.parentNode,parentLi=list&&list.parentNode;
if(!isList(list)||!parentLi||parentLi.tagName !=="LI")return false;
var c=saveCaret();
if(li.nextElementSibling){
var sub=li.lastElementChild;
if(!isList(sub)||sub.tagName !==list.tagName){
sub=document.createElement(list.tagName);
li.appendChild(sub);
}
while(li.nextSibling)sub.appendChild(li.nextSibling);
}
parentLi.parentNode.insertBefore(li,parentLi.nextSibling);
if(!list.firstElementChild)list.remove();
restoreCaret(c);
return true;
}
function yieldKey(e){
if(e.isComposing||e.keyCode===229)return true;
if(pop||document.querySelector(".ts-pop"))return true;
return false;
}

document.addEventListener("keydown",function(e){
if(e.key !=="Enter"||e.defaultPrevented)return;
if(e.isComposing||e.keyCode===229)return;
if(e.shiftKey||e.ctrlKey||e.metaKey||e.altKey)return;
if(pop||document.querySelector(".ts-pop"))return;
var ctx=ctxTu(e.target);
if(!ctx)return;
if(ctx.mode()==="source"){
var ta=ctx.ta;
if(!ta||ta.selectionStart !==ta.selectionEnd)return;
var ed=continueList(ta.value,ta.selectionStart);
if(!ed)return;
e.preventDefault();
editTextarea(ta,ed);
return;
}
var s=window.getSelection();
if(!s||!s.isCollapsed)return;
var li=liAtCaret(ctx.wys);
if(!li||!li.classList.contains("task-item"))return;
if(liIsEmpty(li)){if(exitList(li)){e.preventDefault();markEdited(ctx.wys);}return;}
var before=li.previousElementSibling,wys=ctx.wys;
setTimeout(function(){fillNewTask(wys,before);},0);
},true);

document.addEventListener("keydown",function(e){
if(e.key !=="Tab"||e.defaultPrevented)return;
if(e.ctrlKey||e.metaKey||e.altKey||yieldKey(e))return;
var ctx=ctxTu(e.target);
if(!ctx)return;
if(ctx.mode()==="source"){
var ta=ctx.ta;
if(!ta)return;

e.preventDefault();
var ed=indentLines(ta.value,ta.selectionStart,ta.selectionEnd,e.shiftKey);
if(ed)editTextarea(ta,ed);
return;
}
var li=liAtCaret(ctx.wys);
if(li){
e.preventDefault();
if(e.shiftKey?outdentLi(li):indentLi(li))markEdited(ctx.wys);
return;
}
if(e.shiftKey)return;


e.preventDefault();
},true);



document.addEventListener("keyup",function(e){
if(e.key !==" "||e.isComposing)return;
var ctx=ctxTu(e.target);
if(!ctx||ctx.mode()!=="wys")return;
var s=window.getSelection();
if(!s||!s.rangeCount||!s.isCollapsed)return;
var n=s.anchorNode,el=n&&(n.nodeType===1?n:n.parentElement);
if(!el||!ctx.wys.contains(el)||el.closest("li,pre,code,blockquote"))return;
var block=el.closest("p,div,h1,h2,h3,h4,h5,h6");
if(!block||block===ctx.wys||!/^(P|DIV)$/.test(block.tagName))return;
if(block.tagName==="DIV"&&block.className)return;
var mk=typedListMarker(block.textContent);
if(!mk)return;
block.innerHTML="<br>";
try{var r=document.createRange();r.setStart(block,0);r.collapse(true);s.removeAllRanges();s.addRange(r);}catch(x){}
try{document.execCommand(mk.kind==="ol"?"insertOrderedList":"insertUnorderedList");}catch(x){}
if(mk.kind==="ol"&&mk.start !==1){
var li=liAtCaret(ctx.wys),ol=li&&li.parentNode;
if(ol&&ol.tagName==="OL")ol.setAttribute("start",String(mk.start));
}
markEdited(ctx.wys);
});

window.JavisEditorCmds=api;
}

if(typeof module !=="undefined"&&module.exports)module.exports=api;
})();
