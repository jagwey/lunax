
(function(){
"use strict";
function brand(s){
return String(s||"")
.replace(/REI/g,"REI")
.replace(/Rei/g,"Rei")
.replace(/\bREI\b/g,"REI")
.replace(/\bRei\b/g,"Rei");
}
function apply(root){
document.title="Rei";
var nodes=(root||document).querySelectorAll("[data-i18n], .brand-text, .rail-brand-text");
Array.prototype.forEach.call(nodes,function(el){
if(el.childElementCount&&!el.classList.contains("rail-brand-text"))return;
var next=brand(el.textContent);
if(next !==el.textContent)el.textContent=next;
});
var rail=document.querySelector(".rail-brand-text");
if(rail)rail.innerHTML="REI";
var top=document.querySelector(".brand-text");
if(top)top.textContent="REI";
}
function boot(){apply(document);}
window.addEventListener("rei:i18n",boot);
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot);
else boot();
})();
