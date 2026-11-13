












(function(){
"use strict";



var BOXES="#chatInput, .tm-input, .ib-cin textarea, .ib-draft-t, .viec-tl-o, #cbTryText";


var ITEM= /^([ \t]*)(\d{1,9})([.)])([ \t]+)(.*)$/;




function continueList(value,caret){
value=String(value==null?"":value);
if(!(caret > 0)||caret > value.length||value.charAt(caret - 1)!=="\n")return null;
var lineStart=value.lastIndexOf("\n",caret - 2)+ 1;
var m=ITEM.exec(value.slice(lineStart,caret - 1));
if(!m)return null;
var indent=m[1],num=Number(m[2]),mark=m[3];
var restEnd=value.indexOf("\n",caret);
if(restEnd < 0)restEnd=value.length;

if(!m[5].trim()){


if(value.slice(caret,restEnd).trim()||lineStart===0)return null;
var above=ITEM.exec(value.slice(value.lastIndexOf("\n",lineStart - 2)+ 1,lineStart - 1));
if(!above||above[1]!==indent||above[3]!==mark||Number(above[2])!==num - 1)return null;
return{start:lineStart,end:caret,text:"",caret:lineStart};
}

var head=indent +(num + 1)+ mark + " ";

var tail="",end=restEnd,expect=num + 1;
while(end < value.length){
var next=value.indexOf("\n",end + 1);
if(next < 0)next=value.length;
var n=ITEM.exec(value.slice(end + 1,next));
if(!n||n[1]!==indent||n[3]!==mark||Number(n[2])!==expect)break;
tail +="\n" + n[1]+(expect + 1)+ n[3]+ n[4]+ n[5];
expect++;
end=next;
}
if(!tail)return{start:caret,end:caret,text:head,caret:caret + head.length};
return{start:caret,end:end,text:head + value.slice(caret,restEnd)+ tail,caret:caret + head.length};
}


function isLineBreak(e){
if(!e||e.isComposing)return false;
var type=e.inputType;
return type==="insertLineBreak"||type==="insertParagraph"||(type==="insertText"&&e.data==="\n");
}

var pure={continueList:continueList,isLineBreak:isLineBreak,BOXES:BOXES};
if(typeof module !=="undefined"&&module.exports)module.exports=pure;
if(typeof document==="undefined"||!document.addEventListener)return;




function apply(box,edit){
var before=box.value;
box.setSelectionRange(edit.start,edit.end);
try{document.execCommand(edit.text?"insertText":"delete",false,edit.text);}catch(e){}
if(box.value===before){
box.setRangeText(edit.text,edit.start,edit.end,"end");
box.dispatchEvent(new Event("input",{bubbles:true}));
}
box.setSelectionRange(edit.caret,edit.caret);
}

document.addEventListener("input",function(e){
var box=e.target;
if(!isLineBreak(e)||!box||box.tagName !=="TEXTAREA"||!box.matches||!box.matches(BOXES))return;
if(box.selectionStart !==box.selectionEnd)return;
var edit=continueList(box.value,box.selectionStart);
if(edit)apply(box,edit);
});

window.JavisChatList=pure;
})();
