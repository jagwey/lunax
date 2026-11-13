
(function(){
"use strict";
const t=(k)=> window.t?window.t(k):k;
const esc=(s)=> String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const catalog=()=>({shapes:window.JavisPet.shapes(),palettes:window.JavisPet.palettes()});


const co=(o,k)=> Object.prototype.hasOwnProperty.call(o,k);


const tone=(p)=>(window.JavisPet.toneOf(p)||["transparent"])[0];


const hex=(v)=> /^#[0-9a-f]{6}$/i.test(String(v||""))?String(v).toLowerCase():"";
const MAT=["den","trang"];


const TEN_ANH= /^[0-9a-f]{20}\.(png|jpg|webp|gif)$/;
const anhHopLe=(v)=> typeof v==="string"&&TEN_ANH.test(v);


function of(agent){
const{shapes,palettes}=catalog(),a=(agent&&agent.avatar)||{};
const seed=hat(agent);
const tuChon=a.palette==="custom"&&hex(a.color);
const out={shape:co(shapes,a.shape)?a.shape:Object.keys(shapes)[seed%Object.keys(shapes).length],
palette:co(palettes,a.palette)||tuChon?a.palette:Object.keys(palettes)[seed%Object.keys(palettes).length]};
if(tuChon)out.color=hex(a.color);
if(MAT.includes(a.eye))out.eye=a.eye;
else if(a.eye==="custom"&&hex(a.eyeColor)){out.eye="custom";out.eyeColor=hex(a.eyeColor);}
const k=Number(a.eyeSize);
if(isFinite(k)&&k >=0.8&&k <=1.5&&k !==1)out.eyeSize=Math.round(k*100) / 100;
if(anhHopLe(a.image))out.image=a.image;
return out;
}


function hat(agent){
return Array.from((agent&&agent.slug)||"").reduce((n,c)=> n + c.codePointAt(0),0);
}





function nhip(agent){
const h=hat(agent);
return{tre:-((h*7)%61) / 10,lau:5 +((h*13)%34) / 10};
}

function doChoi(h6){
if(!hex(h6))return 0.5;
return h6.slice(1).match(/../g).map(x=>{
const v=parseInt(x,16) / 255;
return v <=0.04045?v / 12.92:Math.pow((v + 0.055) / 1.055,2.4);
}).reduce((n,v,i)=> n + v*[0.2126,0.7152,0.0722][i],0);
}



function matNgauNhien(palette,color){
const l=doChoi((window.JavisPet.toneOf(palette,color)||["#888888"])[0]);
const m=MAT[Math.floor(Math.random()*MAT.length)];
if(m==="trang"&&l > 0.55)return "den";
if(m==="den"&&l < 0.06)return "trang";
return m;
}


const matTuDong=(a)=> doChoi((window.JavisPet.toneOf(a.palette,a.color)||["#888888"])[0])> 0.179?"den":"trang";

function random(){
const{shapes,palettes}=catalog();
const pick=o=> Object.keys(o)[Math.floor(Math.random()*Object.keys(o).length)];
const palette=pick(palettes);
return{shape:pick(shapes),palette,eye:matNgauNhien(palette)};
}

function anh(a){
const o={};
if(a.color)o.mau=a.color;
if(a.eye)o.mat=a.eye;
if(a.eyeColor)o.mauMat=a.eyeColor;
if(a.eyeSize)o.coMat=a.eyeSize;
return o;
}

function gon(v){
const out={shape:v.shape,palette:v.palette,eye:v.eye};
if(anhHopLe(v.image))out.image=v.image;
if(v.palette==="custom")out.color=v.color;
if(v.eye==="custom")out.eyeColor=v.eyeColor;
if(v.eyeSize&&Number(v.eyeSize)!==1)out.eyeSize=Number(v.eyeSize);
return out;
}

function formFields(v){
const f={avatar_shape:v.shape,avatar_palette:v.palette,avatar_eye_size:String(v.eyeSize||1)};
if(v.palette==="custom")f.avatar_color=v.color;
if(v.eye)f.avatar_eye=v.eye;
if(v.eye==="custom")f.avatar_eye_color=v.eyeColor;


f.avatar_image=anhHopLe(v.image)?v.image:"none";
return f;
}


const LIEC={trai_duoi:{liecX:-16,liecY:9}};
function html(agent,size=40,state="idle",opts){
const a=of(agent);


if(a.image){
return '<span class="agent-avatar has-img" data-state="' + esc(state)+ '" style="--avatar-size:' + Number(size)+ 'px">' +
'<img src="/avatars/' + esc(a.image)+ '" alt="" loading="lazy" decoding="async" draggable="false"></span>';
}
const o=opts||{};
const svg=svgOf(a,o);
const n=nhip(agent);


const l=LIEC[o.liec]||{liecX:16,liecY:-12};


const them=(k,v)=> v?' data-' + k + '="' + esc(v)+ '"':"";
return '<span class="agent-avatar" data-shape="' + esc(a.shape)+ '" data-palette="' + esc(a.palette)+ '"' +
them("color",a.color)+ them("eye",a.eye)+ them("eye-color",a.eyeColor)+ them("eye-size",a.eyeSize)+
' data-state="' + esc(state)+ '" style="--avatar-size:' + Number(size)+ 'px' +
';--aa-blink-delay:' + n.tre + 's;--aa-blink-dur:' + n.lau + 's' +
';--aa-eye-x:' +(160 + l.liecX)+ 'px;--aa-eye-y:' +(160 + l.liecY)+ 'px">' + svg + '</span>';
}
function svgOf(a,opts){
const o=opts||{};
return window.JavisPet.previewSvg(a.shape,a.palette,Object.assign({},LIEC[o.liec]||{},anh(a)))
.replace('<ellipse','<g class="aa-gaze"><g class="aa-eyes"><ellipse')
.replace('</svg>','</g></g></svg>');
}



function picker(host,initial,onChange){
let value=initial||random();

if(!value.eye)value={...value,eye:matTuDong(value)};
const P=window.JavisPet;
const veXemThu=()=>{
const o=host.querySelector('.aa-preview');
if(o)o.innerHTML=html({avatar:value},100,"idle",{liec:"trai_duoi"});
};
function draw(moSan){
host.innerHTML='<div class="aa-preview">' + html({avatar:value},100,"idle",{liec:"trai_duoi"})+ '</div>' +
uploadRowHtml(!!value.image)+
'<details class="aa-options"' +(moSan?' open':'')+ '><summary>' + esc(t("ws.avatar_change"))+ '</summary>' +
'<div class="aa-editor pet-editor">' +(P.editorHtml?P.editorHtml(value,{}):'')+ '</div>' +
'<button type="button" class="ws-btn" data-random>' + esc(t("ws.avatar_random"))+ '</button></details>';
if(P.editorBind)P.editorBind(host.querySelector('.aa-editor'),value,(patch,tam,look)=>{
value=gon(look||{...value,...patch});
veXemThu();onChange({...value});
},{});
host.querySelector('[data-random]').onclick=()=>{
value=random();
draw(true);host.querySelector('[data-random]').focus();onChange({...value});
};
bindUpload(host,(img)=>{

value=img?{...value,image:img}:gon({...value,image:""});
draw(false);onChange({...value});
});
}
draw(false);onChange({...value});
}
document.addEventListener('pointermove',e=>{
const preview=e.target.closest&&e.target.closest('.aa-preview');
if(!preview||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
const r=preview.getBoundingClientRect(),gaze=preview.querySelector('.aa-gaze');
if(gaze)gaze.style.transform='translate('+((e.clientX-r.left)/r.width*16-8)+'px,'+((e.clientY-r.top)/r.height*12-6)+'px)';
});
window.addEventListener('javis-theme-change',()=>{



document.querySelectorAll('.agent-avatar').forEach(el=>{

if(el.classList&&el.classList.contains('has-img'))return;
const trai=el.closest&&el.closest('.aa-preview');
const d=el.dataset;
const a={shape:d.shape,palette:d.palette};
if(d.color)a.color=d.color;
if(d.eye)a.eye=d.eye;
if(d.eyeColor)a.eyeColor=d.eyeColor;
if(d.eyeSize)a.eyeSize=Number(d.eyeSize);
el.innerHTML=svgOf(a,trai?{liec:'trai_duoi'}:{});
});
document.querySelectorAll('.aa-colors [data-palette]').forEach(el=>{el.style.setProperty('--swatch',tone(el.dataset.palette));});
});



function thuNho(file){
return new Promise((ok,fail)=>{
const url=URL.createObjectURL(file),img=new Image();
img.onload=()=>{
URL.revokeObjectURL(url);
const w=img.naturalWidth,h=img.naturalHeight,s=Math.min(w,h);
if(!s){fail(new Error("decode"));return;}
const n=Math.min(256,s),c=document.createElement("canvas");
c.width=c.height=n;
c.getContext("2d").drawImage(img,(w - s) / 2,(h - s) / 2,s,s,0,0,n,n);

c.toBlob(b=> b?ok(b):fail(new Error("encode")),"image/webp",0.9);
};
img.onerror=()=>{URL.revokeObjectURL(url);fail(new Error("decode"));};
img.src=url;
});
}
async function uploadImage(file){
const blob=await thuNho(file);
const fd=new FormData();
fd.append("file",blob,"avatar.webp");
const r=await fetch("/avatars/upload",{method:"POST",body:fd});
const j=await r.json().catch(()=>({}));
if(!r.ok||!j.ok||!anhHopLe(j.image))throw new Error(j.error||t("ws.avatar_upload_fail"));
return j.image;
}

function uploadRowHtml(coAnh,labelJavis){
return '<div class="aa-upload"><button type="button" class="ws-btn" data-aa-upload>' +
(typeof window.ic==="function"?window.ic("image"):"")+ esc(t("ws.avatar_upload"))+ '</button>' +
(coAnh?'<button type="button" class="ws-btn" data-aa-unimg>' + esc(labelJavis||t("ws.avatar_use_javis"))+ '</button>':'')+
'<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-aa-file hidden></div>' +
'<div class="aa-upload-msg" role="status" aria-live="polite"></div>';
}

function bindUpload(host,onPick){
const nut=host.querySelector("[data-aa-upload]"),inp=host.querySelector("[data-aa-file]");
const msg=host.querySelector(".aa-upload-msg"),bo=host.querySelector("[data-aa-unimg]");
if(!nut||!inp)return;
nut.onclick=()=> inp.click();
if(bo)bo.onclick=()=> onPick("");
inp.onchange=async()=>{
const f=inp.files&&inp.files[0];
inp.value="";
if(!f)return;
nut.disabled=true;
if(msg){msg.textContent=t("ws.avatar_uploading");msg.classList.remove("loi");}
try{
onPick(await uploadImage(f));
}catch(e){
nut.disabled=false;
if(msg){msg.textContent=(e&&e.message&&e.message !=="decode"&&e.message !=="encode")?e.message:t("ws.avatar_upload_fail");msg.classList.add("loi");}
}
};
}
window.JavisAvatar={of,random,html,picker,formFields,uploadImage,uploadRowHtml,bindUpload};
})();
