
















(function(){
"use strict";

var KHOA="javis.pet";
var NGUONG_KEO=16;


var SHAPES={
circle:{key:"pet.shape.circle",d:"M160 82 A78 78 0 1 1 160 238 A78 78 0 1 1 160 82 Z"},
square:{key:"pet.shape.square",d:"M111 85 H209 Q235 85 235 111 V209 Q235 235 209 235 H111 Q85 235 85 209 V111 Q85 85 111 85 Z"},
triangle:{key:"pet.shape.triangle",d:"M147 85 Q160 64 173 85 L244 211 Q256 234 230 234 H90 Q64 234 76 211 Z"},
cloud:{key:"pet.shape.cloud",d:"M105 224 C62 224 54 171 84 155 C71 119 102 92 131 106 C149 66 209 81 214 118 C255 110 273 160 246 182 C258 219 219 244 191 226 C167 249 127 246 105 224 Z"},
pentagon:{key:"pet.shape.pentagon",d:"M150 80 Q160 73 170 80 L235 127 Q244 133 240 145 L216 222 Q213 232 201 232 H119 Q107 232 104 222 L80 145 Q76 133 85 127 Z"},











star:{key:"pet.shape.star",d:"M145 81 Q160 59.4 175 81 L177.9 85.1 Q195.8 110.7 225.8 119.9 L230.6 121.3 Q255.7 128.9 239.8 149.8 L236.8 153.8 Q217.9 178.8 218.5 210.1 L218.6 215.1 Q219.1 241.4 194.3 232.8 L189.6 231.1 Q160 220.8 130.4 231.1 L125.7 232.8 Q100.9 241.4 101.4 215.1 L101.5 210.1 Q102.1 178.8 83.2 153.8 L80.2 149.8 Q64.3 128.9 89.4 121.3 L94.2 119.9 Q124.2 110.7 142.1 85.1 Z"},
};

















var PALETTES={
amber:{key:"pet.color.amber",sun:["#F28C28","#F7C98F","#F7E3CF"],moon:["#EBA35D","#EEC297","#2D251D"]},
pearl:{key:"pet.color.pearl",sun:["#E3DCCF","#B8AA95","#EAE4D9"],moon:["#D4CBBA","#E7E2DA","#2D271D"]},
clay:{key:"pet.color.clay",sun:["#B76A4B","#E5AA87","#EEDDD2"],moon:["#BF8771","#D0AC9D","#2D221D"]},
rose:{key:"pet.color.rose",sun:["#CB6576","#F2ABAE","#F2DCE0"],moon:["#D28C98","#E1BAC0","#2D1D20"]},
honey:{key:"pet.color.honey",sun:["#D5A32D","#F3D381","#F2E7C8"],moon:["#D4B05B","#DEC68F","#2D281D"]},
sage:{key:"pet.color.sage",sun:["#639574","#AAD2A9","#DDE9DC"],moon:["#81A78E","#A6BFAF","#1E2C23"]},
jade:{key:"pet.color.jade",sun:["#379E90","#8FD6C5","#D7EBE4"],moon:["#66C1B5","#95D0C8","#1D2D2B"]},
blue:{key:"pet.color.blue",sun:["#548EC5","#A4CDEB","#DCE7F0"],moon:["#7CA5CB","#AAC3DA","#1D252D"]},
lavender:{key:"pet.color.lavender",sun:["#9272C2","#C9B2E7","#E8DFF1"],moon:["#AC96CC","#CDC0DF","#231D2D"]},
pink:{key:"pet.color.pink",sun:["#C67FAB","#EDB9D6","#F0DFE9"],moon:["#D1A2BF","#E4CCDB","#2D1D27"]},
slate:{key:"pet.color.slate",sun:["#7B8794","#B8C4CD","#E0E4E8"],moon:["#969EA7","#B7BDC3","#222528"]},
cocoa:{key:"pet.color.cocoa",sun:["#79604F","#BFA38A","#E8DFD5"],moon:["#A89080","#C0B0A5","#2C241E"]},



cam:{key:"pet.color.cam",sun:["#FD6100","#FBBA9C","#F6DBD0"],moon:["#F76F1C","#F2AD8D","#2D221D"]},
nang:{key:"pet.color.nang",sun:["#F5D014","#F6E27E","#F6EFD0"],moon:["#ECD14B","#EDDC87","#2D2A1D"]},
chanh:{key:"pet.color.chanh",sun:["#93B12F","#C0D775","#E9EFD7"],moon:["#B1CB5D","#C6D68F","#292D1D"]},
bacha:{key:"pet.color.bacha",sun:["#38B286","#81D4B6","#D8EDE6"],moon:["#63C5A2","#92D3BB","#1D2D27"]},
thanhthien:{key:"pet.color.thanhthien",sun:["#1EA3C8","#6BCBE5","#D4EBF2"],moon:["#4EBBDA","#85CCE0","#1D2A2D"]},
cham:{key:"pet.color.cham",sun:["#4052C9","#969FDF","#D8DBEE"],moon:["#6A77CC","#9BA3D9","#1D1F2D"]},
tim:{key:"pet.color.tim",sun:["#AD55C3","#D3A6DE","#E9D9ED"],moon:["#BA7CCA","#D0AAD9","#2A1D2D"]},
ruby:{key:"pet.color.ruby",sun:["#D83137","#E78E91","#F1D5D6"],moon:["#D76064","#E09497","#2D1D1D"]},
};







var CO_MIN=44,CO_MAX=150;
var SIZES={
nho:{key:"pet.size.nho",px:52},
vua:{key:"pet.size.vua",px:72},
lon:{key:"pet.size.lon",px:96},
rat_lon:{key:"pet.size.rat_lon",px:124},
};




















var MAU_MAT={
den:{key:"pet.eye.den",mau:"#201e1e"},
trang:{key:"pet.eye.trang",mau:"#ffffff"},
};
var MAT_CU={nau:"#5a3a28",xanh:"#2a62b0",ngoc:"#16806f",tim:"#6f45a8",vang:"#c2870f"};










var MAT_MIN=0.8,MAT_MAX=1.5;
var EYE_SIZES={
thuong:{key:"pet.eyesize.thuong",k:1},
to:{key:"pet.eyesize.to",k:1.25},
rat_to:{key:"pet.eyesize.rat_to",k:1.5},
};





var MAC_DINH={enabled:true,shape:"star",palette:"cam",side:"right",pos:0.62,size:72,eye:"den",eyeSize:1,color:"#fd6100",eyeColor:"#2a62b0",image:"",favicon:true};

var ANH_TEN= /^[0-9a-f]{20}\.(png|jpg|webp|gif)$/;
function anhHopLe(v){return typeof v==="string"&&ANH_TEN.test(v);}









var LIEC_X=16,LIEC_Y=-12;
var TAM_X=24,TAM_Y=18;
var NGHI_Y=LIEC_Y / TAM_Y;




function nghiX(){return(cfg.side==="left"?LIEC_X:-LIEC_X) / TAM_X;}








var EYES={
neutral:'<ellipse rx="7.2" ry="17.5"/>',
curious:'<ellipse cy="-2" rx="8.4" ry="21"/>',
excited:'<ellipse cy="-1" rx="9.2" ry="22.5"/>',

thinking:['<ellipse cx="2" cy="-8" rx="6.4" ry="15"/>','<ellipse cx="2" cy="-9" rx="7.6" ry="18"/>'],
happy:'<path class="pet-line" d="M-9 6 Q0 -7 9 6"/>',



nghi:'<path class="pet-line" d="M-7 -1 H7"/>',
sleepy:'<path class="pet-line" d="M-9 6 H9"/>',
sad:'<path class="pet-line" d="M-9 -2 Q0 -10 9 -2"/>',
suspicious:['<path class="pet-line" d="M-9 -3 H9"/>','<path class="pet-line" d="M-9 2 H9"/>'],
blink:'<path class="pet-line" d="M-9 0 H9"/>',



hearing:'<ellipse cy="-2" rx="9.6" ry="23.5"/>',

viet:'<ellipse cy="7" rx="7" ry="14.5"/>',

wink:['<path class="pet-line" d="M-9 3 Q0 -7 9 3"/>','<ellipse rx="7.2" ry="17.5"/>'],

surprised:'<ellipse rx="10.5" ry="12.5"/>',

love:'<path d="M0 11 C-15 0 -13 -13 -5.5 -13 C-2 -13 0 -10 0 -7.5 C0 -10 2 -13 5.5 -13 C13 -13 15 0 0 11 Z"/>',


gang:['<path class="pet-line" d="M-8 -9 L6 0 L-8 9"/>','<path class="pet-line" d="M8 -9 L-6 0 L8 9"/>'],

dizzy:'<path class="pet-line" d="M-8 -8 L8 8 M8 -8 L-8 8"/>',
};









var NGHI_MAT=["thinking","nghi","gang"];
var NGHI_LAU=[1500,1200,1000];














var STATES={
idle:{eye:"neutral",ring:7,dash:"286 74",mo:0.45},
listening:{eye:"curious",ring:26,dash:"44 46",mo:1},


hearing:{eye:"hearing",ring:64,dash:"30 15",mo:1},

writing:{eye:"viet",ring:30,dash:"72 18",mo:1},
waiting:{eye:"curious",ring:12,dash:"30 60",mo:1},
thinking:{eye:"thinking",ring:108,dash:"100 80",mo:1},
speaking:{eye:"happy",ring:18,dash:"56 34",mo:1},
paused:{eye:"sleepy",ring:4,dash:"286 74",mo:0.35},
reconnecting:{eye:"suspicious",ring:40,dash:"24 36",mo:1},
error:{eye:"sad",ring:0,dash:"286 74",mo:1},
};









var PHAN_UNG={
click:{mat:["happy","wink","surprised","love","gang"],ms:1300,anim:"squish"},
xong:{mat:["happy"],ms:1700,anim:"hop"},
choang:{mat:["dizzy"],ms:1500,anim:"shake"},
thuc:{mat:["surprised"],ms:700,anim:"squish"},
};

var NGU_SAU=90000;

var el=null,svg=null,nutBody=null,menu=null;
var pRing=null,pFace=null,gEyes=null,gRig=null,pClip=null,pPhoto=null;
var cfg=Object.assign({},MAC_DINH);
var state="idle",mood="neutral",dangChop=false;
var raf=0,truoc=0,gocRing=0,tocDo=STATES.idle.ring,tocDoDich=STATES.idle.ring;
var chopLuc=0,liecLuc=0,vuiDen=0;

var nghiLuc=0,nghiPha=0;
var tx=0,ty=0,px=0,py=0;
var liecX=0,liecY=0,liecDichX=0,liecDichY=0;
var chuotLuc=0;
var keo=null;
var phanUngTen="";
var choXong=false;
var hoatDongLuc=0,nguGat=false;
var gatLuc=0;
var bamLuc=[];
var diChuot=false;
var animTimer=0;
var giamChuyenDong=null;

function t(k,d){
try{
var v=window.t?window.t(k):k;
return(!v||v===k)?(d||k):v;
}catch(e){return d||k;}
}
function kep(n,a,b){return Math.max(a,Math.min(b,n));}
function esc(s){
return String(s==null?"":s).replace(/[&<>"']/g,function(c){
return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
});
}


function hex(v){
var s=String(v==null?"":v).trim().replace(/^#/,"").toLowerCase();
if(/^[0-9a-f]{3}$/.test(s))s=s.replace(/./g,"$&$&");
return /^[0-9a-f]{6}$/.test(s)?"#" + s:"";
}

function coThan(v){
if(typeof v==="string"&&SIZES[v])return SIZES[v].px;
var n=Number(v);
return isFinite(n)&&n > 0?Math.round(kep(n,CO_MIN,CO_MAX)):MAC_DINH.size;
}


function heSo(v){
if(typeof v==="string"&&EYE_SIZES[v])return EYE_SIZES[v].k;
var n=Number(v);
return isFinite(n)&&n > 0?Math.round(kep(n,MAT_MIN,MAT_MAX)*100) / 100:1;
}





function hsl(h6){
var r=parseInt(h6.slice(1,3),16) / 255,g=parseInt(h6.slice(3,5),16) / 255,b=parseInt(h6.slice(5,7),16) / 255;
var mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx + mn) / 2,h=0,s=0;
if(mx !==mn){
var d=mx - mn;
s=l > 0.5?d / (2 - mx - mn):d / (mx + mn);
h=mx===r?(g - b) / d +(g < b?6:0):mx===g?(b - r) / d + 2:(r - g) / d + 4;
h*=60;
}
return[h,s,l];
}
function tuHsl(h,s,l){
s=kep(s,0,1);l=kep(l,0,1);
var c=(1 - Math.abs(2*l - 1))*s,x=c*(1 - Math.abs((h / 60)%2 - 1)),m=l - c / 2;
var v=h < 60?[c,x,0]:h < 120?[x,c,0]:h < 180?[0,c,x]:h < 240?[0,x,c]:h < 300?[x,0,c]:[c,0,x];
return "#" + v.map(function(n){return("0" + Math.round((n + m)*255).toString(16)).slice(-2);}).join("");
}
function toneTuMau(h6){
var c=hsl(h6),sm=c[1]*0.88,lm=0.58 + 0.2*c[2];
return{
sun:[h6,tuHsl(c[0],c[1]*0.85,Math.min(0.8,c[2]+ 0.22)),tuHsl(c[0],c[1]*0.5,0.9)],
moon:[tuHsl(c[0],sm,lm),tuHsl(c[0],sm*0.75,Math.min(0.8,lm + 0.08)),tuHsl(c[0],Math.min(sm,0.22),0.15)],
};
}


function toneCua(palette,mau){
var tong=sang()?"sun":"moon";
if(palette==="custom"&&hex(mau))return toneTuMau(hex(mau))[tong];
return(PALETTES[palette]||PALETTES.amber)[tong];
}


function mauMatCua(eye,mauRieng){
if(eye==="custom")return hex(mauRieng);
return(MAU_MAT[eye]||{}).mau||"";
}
function noiSuy(a,b,k){return a +(b - a)*k;}
function sang(){try{return !!(window.javisTheme&&window.javisTheme.isLight());}catch(e){return false;}}



function mauMatTuDong(than){
var rgb=than.slice(1).match(/../g).map(function(x){
var v=parseInt(x,16) / 255;
return v <=0.04045?v / 12.92:Math.pow((v + 0.055) / 1.055,2.4);
});
return(rgb[0]*0.2126 + rgb[1]*0.7152 + rgb[2]*0.0722)> 0.179?"#201e1e":"#ffffff";
}

function mauMatCfg(){return mauMatCua(cfg.eye,cfg.eyeColor)||MAU_MAT.den.mau;}

function heSoMat(){return heSo(cfg.eyeSize);}



function cachMat(goc){return goc*(1 +(heSoMat()- 1)*0.47);}


function docLocal(){
try{
var o=JSON.parse(localStorage.getItem(KHOA)||"null");
if(o&&typeof o==="object")return o;
}catch(e){}
return null;
}
function ghiLocal(){try{localStorage.setItem(KHOA,JSON.stringify(cfg));}catch(e){}}
function ghiServer(){


try{


var fd=new FormData();
fd.append("section","dashboard");
fd.append("data",JSON.stringify({pet:cfg}));
return fetch("/settings",{method:"POST",body:fd}).catch(function(){});
}catch(e){return Promise.resolve();}
}







function luu(){
var muon=Object.assign({},cfg);
return ghiServer()
.then(function(){return fetch("/settings");})
.then(function(r){return r.json();})
.then(function(j){
var da=(j.dashboard||{}).pet||{};
var lech=Object.keys(muon).filter(function(k){
if(typeof muon[k]==="number")return Math.abs(Number(da[k])- muon[k])> 0.001;
return da[k]!==muon[k];
});
return{ok:!lech.length,lech:lech};
})
.catch(function(){return{ok:false,lech:[]};});
}
function chuanHoa(o){
var c=Object.assign({},MAC_DINH,o||{});
if(!SHAPES[c.shape])c.shape=MAC_DINH.shape;
c.color=hex(c.color)||MAC_DINH.color;
c.eyeColor=hex(c.eyeColor)||MAC_DINH.eyeColor;
if(!PALETTES[c.palette]&&c.palette !=="custom")c.palette=MAC_DINH.palette;
if(c.side !=="left"&&c.side !=="right")c.side=MAC_DINH.side;
c.size=coThan(c.size);

if(MAT_CU[c.eye]){c.eyeColor=MAT_CU[c.eye];c.eye="custom";}
if(!MAU_MAT[c.eye]&&c.eye !=="custom")c.eye=MAC_DINH.eye;
c.eyeSize=heSo(c.eyeSize);
c.pos=kep(Number(c.pos)||MAC_DINH.pos,0.05,0.95);
c.enabled=c.enabled !==false;
c.image=anhHopLe(c.image)?c.image:"";
c.favicon=c.favicon !==false;
return c;
}


function dung(){
if(el)return;
el=document.createElement("div");
el.id="javisPet";
el.className="pet";
el.dataset.out="0";
el.dataset.menu="0";
el.innerHTML=
'<button type="button" class="pet-body" aria-label="Javis">' +
'<svg viewBox="0 0 320 320" aria-hidden="true">' +
'<defs><clipPath id="javisPetClip"><path class="pet-clip"></path></clipPath></defs>' +
'<g class="pet-rig">' +
'<path class="pet-ring" pathLength="360"></path>' +
'<path class="pet-face"></path>' +

'<image class="pet-photo" x="54" y="54" width="212" height="212" preserveAspectRatio="xMidYMid slice" ' +
'clip-path="url(#javisPetClip)" display="none"></image>' +
'<g class="pet-eyes"></g>' +
'</g>' +
'</svg>' +
'</button>' +
'<div class="pet-menu" hidden></div>';
document.body.appendChild(el);
svg=el.querySelector("svg");
nutBody=el.querySelector(".pet-body");
menu=el.querySelector(".pet-menu");
gRig=el.querySelector(".pet-rig");
pRing=el.querySelector(".pet-ring");
pFace=el.querySelector(".pet-face");
gEyes=el.querySelector(".pet-eyes");
pClip=el.querySelector(".pet-clip");
pPhoto=el.querySelector(".pet-photo");
noiTuongTac();
}




function micDangBat(){
var b=document.getElementById("voiceBtn");
return !!(b&&b.classList.contains("handsfree"));
}

function veMenu(){



var icon=function(ten){return window.ic?window.ic(ten):"";};
var mic=micDangBat();
var muc=[
{id:"chat",ic:icon("message-circle"),nhan:t("pet.menu.chat","Chat")},
{id:"agent",ic:icon("bot"),nhan:t("pet.menu.agent","Partners")},
{id:"workflow",ic:icon("workflow"),nhan:t("pet.menu.workflow","Workflows")},



{id:"mic",ic:icon("mic"),nhan:mic?t("pet.menu.mic_off","Turn mic off"):t("pet.menu.mic_on","Turn mic on")},
{id:"pet",ic:icon("settings"),nhan:t("pet.menu.settings","Mascot settings")},


{id:"teams",ic:icon("users"),nhan:t("pet.menu.teams","Team chat")},
];



var PM=window.JavisPetMenu;
if(PM&&PM.menuEntries){
try{

muc=PM.menuEntries({mic:mic}).map(function(m){return{id:m.id,ic:m.icon,nhan:m.label,why:m.why};});
}catch(e){}
}
menu.innerHTML=muc.map(function(m){
return '<button type="button" data-pet-go="' + esc(m.id)+ '"' +(m.why?' disabled aria-disabled="true"':"")+
'><span aria-hidden="true">' + m.ic + '</span>' +
'<b></b>' +(m.why?'<small></small>':"")+ '</button>';
}).join("");

menu.querySelectorAll("button").forEach(function(b,i){
b.querySelector("b").textContent=muc[i].nhan;
var lyDo=b.querySelector("small");
if(lyDo){lyDo.textContent=muc[i].why;b.title=muc[i].why;}
});
}


function apDung(){
if(!el)return;
var d=SHAPES[cfg.shape].d;
pFace.setAttribute("d",d);
pRing.setAttribute("d",d);


if(pClip)pClip.setAttribute("d",d);
if(pPhoto){
pPhoto.setAttribute("href",cfg.image?"/avatars/" + cfg.image:"");
pPhoto.setAttribute("display",cfg.image?"inline":"none");
}
if(gEyes)gEyes.style.display=cfg.image?"none":"";
el.dataset.photo=cfg.image?"1":"0";
var tone=toneCua(cfg.palette,cfg.color);
el.style.setProperty("--pet-face",tone[0]);
el.style.setProperty("--pet-ring",tone[1]);
el.style.setProperty("--pet-eye",mauMatCfg());
el.dataset.side=cfg.side;


el.style.setProperty("--pet-size",cfg.size + "px");
veMat(dangChop?"blink":mood);
liecLuc=0;
el.style.top=(cfg.pos*100).toFixed(2)+ "%";
el.style.left=cfg.side==="left"?"0px":"";
el.style.right=cfg.side==="right"?"0px":"";
el.hidden=!cfg.enabled||dangChanCua();
}




function dangChanCua(){
var g=document.getElementById("authOverlay");
return !!(g&&g.classList.contains("open"));
}
function ngoCongDangNhap(){
var g=document.getElementById("authOverlay");
if(!g||!window.MutationObserver)return;
new MutationObserver(function(){
if(!el)return;
el.hidden=!cfg.enabled||dangChanCua();
if(el.hidden){moMenu(false);raNgoai(false);dung_lai();}else chay();
}).observe(g,{attributes:true,attributeFilter:["class"]});
}




var KHE_MAT=6;
var _nuaRong={};
function nuaRongMat(m){
if(_nuaRong[m]!==undefined)return _nuaRong[m];
var r=0;
var el2= /<ellipse([^>]*)>/.exec(m);
if(el2){
var cx= /cx="(-?[\d.]+)"/.exec(el2[1]),rx= /rx="([\d.]+)"/.exec(el2[1]);
r=Math.abs(cx?+cx[1]:0)+(rx?+rx[1]:0);
}
var d= /d="([^"]+)"/.exec(m);
if(d){

(d[1].match(/[A-Za-z][^A-Za-z]*/g)||[]).forEach(function(lenh){
var so=(lenh.slice(1).match(/-?[\d.]+/g)||[]).map(Number);
so.forEach(function(v,i){if(lenh[0]==="H"||i%2===0)r=Math.max(r,Math.abs(v));});
});
if(/pet-line/.test(m))r +=3.5;
}
return(_nuaRong[m]=r||10);
}





function veMat(ten){
if(!gEyes)return;
var e=EYES[ten]||EYES.neutral;
var trai=typeof e==="string"?e:e[0];
var phai=typeof e==="string"?e:e[1];
var a,b;
if(el&&el.dataset.out !=="1"){
var tam=cfg.side==="right"?-34:34;
var c=cachMat(14);
a=[tam - c,0];b=[tam + c,0];
}else{
var c2=cachMat(15);
a=[-c2,0];b=[c2,0];
}
var nua=(b[0]- a[0]) / 2;




if(el)el.dataset.mat=ten;





var k=heSoMat();
var kMax=Math.max(0.5,(nua - KHE_MAT / 2) / Math.max(nuaRongMat(trai),nuaRongMat(phai)));
var kv=Math.min(k,kMax);
var co=kv===1?"":" scale(" +(Math.round(kv*1000) / 1000)+ ")";
gEyes.innerHTML=
'<g transform="translate(' +(160 + a[0])+ " " +(160 + a[1])+ ")" + co + '">' + trai + "</g>" +
'<g transform="translate(' +(160 + b[0])+ " " +(160 + b[1])+ ")" + co + '">' + phai + "</g>";
}


function nhip(now){
raf=0;
if(!el||el.hidden)return;




var khoang=nguGat?66:(state==="idle"&&now - chuotLuc > 1600&&gatLuc <=now?33:0);
if(khoang&&truoc&&now - truoc < khoang){raf=requestAnimationFrame(nhip);return;}
var dt=Math.min((now -(truoc||now)) / 1000,0.1);
truoc=now;

if(giamChuyenDong&&giamChuyenDong.matches){

gRig.style.transform="";
pRing.style.strokeDashoffset="0";
return;
}



var ranh=now - chuotLuc > 1600;
if(ranh){tx=0;ty=0;}
var muot=1 - Math.exp(-dt*7);
px=noiSuy(px,tx,muot);py=noiSuy(py,ty,muot);
if(ranh){
if(now > liecLuc){


liecDichX=kep(nghiX()+(Math.random()*2 - 1)*0.17,-1,1);
liecDichY=kep(NGHI_Y +(Math.random()*2 - 1)*0.13,-1,1);
liecLuc=now + 3600 + Math.random()*3200;
}
var cham=1 - Math.exp(-dt*1.2);
liecX=noiSuy(liecX,liecDichX,cham);liecY=noiSuy(liecY,liecDichY,cham);
}else{
var ve=1 - Math.exp(-dt*4);
liecX=noiSuy(liecX,0,ve);liecY=noiSuy(liecY,0,ve);
}
var nhinX=kep(px + liecX,-1,1),nhinY=kep(py + liecY,-1,1);
var tho=Math.sin(now*0.00135)*0.8;



var ghim=el.dataset.out==="1"?1:0.45;



var gat=gatLuc > now?(gatLuc - now) / 260:0;
var phinh=gat > 0?" scale(" +(1 + Math.sin(gat*Math.PI)*0.07).toFixed(3)+ ")":"";
gRig.style.transform="translate(" +(nhinX*3.4).toFixed(2)+ "px," +
(nhinY*2.4 + tho*0.5 - gat*3).toFixed(2)+ "px)" + phinh;



if(!nguGat&&state==="idle"&&!phanUngTen&&hoatDongLuc&&now - hoatDongLuc > NGU_SAU){
nguGat=true;mood="sleepy";if(!dangChop)veMat(mood);
tocDoDich=2;pRing.style.opacity="0.3";
el.dataset.ngu="1";
}
gEyes.style.transform="translate(" +(nhinX*TAM_X*ghim).toFixed(2)+ "px," +
(nhinY*TAM_Y*ghim).toFixed(2)+ "px)";

tocDo +=(tocDoDich - tocDo)*(1 - Math.exp(-dt*2));
gocRing=(gocRing + tocDo*dt)%360;
pRing.style.strokeDashoffset=(-gocRing).toFixed(2);



if(state==="thinking"&&NGHI_MAT.length > 1&&!dangChop&&now > nghiLuc){
nghiPha=(nghiPha + 1)%NGHI_MAT.length;
mood=NGHI_MAT[nghiPha];
veMat(mood);
nghiLuc=now + NGHI_LAU[nghiPha%NGHI_LAU.length]+ Math.random()*500;
}


if(now > chopLuc&&!dangChop&&vuiDen < now&&!nguGat){
dangChop=true;veMat("blink");
setTimeout(function(){dangChop=false;veMat(mood);},130);
chopLuc=now + 2800 + Math.random()*3200;
}
if(vuiDen&&now > vuiDen){vuiDen=0;apDungTrangThai();}

if(coTheNghi(now)){vaoNghi(now);return;}
raf=requestAnimationFrame(nhip);
}
function chay(){
if(nghiYen)raNghi();
if(raf||!el||el.hidden)return;
truoc=0;
raf=requestAnimationFrame(nhip);
}
function dung_lai(){if(nghiYen)raNghi();if(raf)cancelAnimationFrame(raf);raf=0;}








var nghiYen=false,nghiHen=[];

function coTheNghi(now){
return state==="idle"&&!phanUngTen&&!vuiDen&&!dangChop&&!keo&&now - chuotLuc > 1600&&gatLuc <=now
&&Math.abs(px)< 0.01&&Math.abs(py)< 0.01&&Math.abs(tocDo - tocDoDich)< 0.5
&&Math.abs(liecX - liecDichX)< 0.02&&Math.abs(liecY - liecDichY)< 0.02
&&el.dataset.menu !=="1"&&!(giamChuyenDong&&giamChuyenDong.matches);
}


function datDangNghi(){
var nhinX=kep(liecX,-1,1),nhinY=kep(liecY,-1,1);
var ghim=el.dataset.out==="1"?1:0.45;
gRig.style.transform="translate(" +(nhinX*3.4).toFixed(2)+ "px," +(nhinY*2.4).toFixed(2)+ "px)";
gEyes.style.transform="translate(" +(nhinX*TAM_X*ghim).toFixed(2)+ "px," +(nhinY*TAM_Y*ghim).toFixed(2)+ "px)";
}




var RING_REST_MIN_MS=100,RING_REST_MAX_MS=250,ringRestTimer=0;
function ringRestMs(){
return Math.min(RING_REST_MAX_MS,Math.max(RING_REST_MIN_MS,Math.round(900 / Math.max(tocDoDich,0.5))));
}
function clockMs(){return typeof performance !=="undefined"?performance.now():Date.now();}
function spinRingRest(){
clearTimeout(ringRestTimer);
pRing.style.animation="";
var last=clockMs();
(function step(){
ringRestTimer=setTimeout(function(){
if(!nghiYen)return;
var t=clockMs(),dt=Math.min(1,Math.max(0,(t - last) / 1000));
last=t;

if(!(typeof document !=="undefined"&&document.hidden)){
gocRing=(gocRing + tocDoDich*dt)%360;
pRing.style.strokeDashoffset=(-gocRing).toFixed(2);
}
step();
},ringRestMs());
})();
}
function hen(fn,ms){nghiHen.push(setTimeout(fn,ms));}

function vaoNghi(now){
nghiYen=true;
raf=0;
el.classList.add("pet-nghi");
spinRingRest();
datDangNghi();
(function liec(){
hen(function(){
if(!nghiYen)return;
liecX=kep(nghiX()+(Math.random()*2 - 1)*0.17,-1,1);
liecY=kep(NGHI_Y +(Math.random()*2 - 1)*0.13,-1,1);
liecDichX=liecX;liecDichY=liecY;
datDangNghi();
liec();
},3600 + Math.random()*3200);
})();
(function chop(){
if(nguGat)return;
hen(function(){
if(!nghiYen||nguGat)return;
dangChop=true;veMat("blink");
setTimeout(function(){dangChop=false;veMat(mood);},130);
chop();
},Math.max(400,chopLuc - now)+(chopLuc < now?Math.random()*3200:0));
chopLuc=0;
})();
if(!nguGat&&hoatDongLuc){
hen(function(){
if(!nghiYen||nguGat||state !=="idle")return;
nguGat=true;mood="sleepy";if(!dangChop)veMat(mood);
tocDoDich=2;tocDo=2;pRing.style.opacity="0.3";
el.dataset.ngu="1";
spinRingRest();
},Math.max(0,hoatDongLuc + NGU_SAU - now));
}
}

function raNghi(){
nghiYen=false;
nghiHen.forEach(clearTimeout);
nghiHen=[];

clearTimeout(ringRestTimer);
ringRestTimer=0;
pRing.style.animation="";
pRing.style.strokeDashoffset=(-gocRing).toFixed(2);
el.classList.remove("pet-nghi");
var bay=typeof performance !=="undefined"?performance.now():0;
if(!chopLuc||chopLuc < bay)chopLuc=bay + 2800 + Math.random()*3200;
}

function apDungTrangThai(){
var s=STATES[state]||STATES.idle;
mood=s.eye;
phanUngTen="";

if(state==="idle"&&diChuot)mood="curious";
if(state==="idle"&&nguGat)mood="sleepy";



nghiPha=0;
nghiLuc=(typeof performance !=="undefined"?performance.now():0)+ NGHI_LAU[0];
if(!dangChop)veMat(mood);
tocDoDich=nguGat&&state==="idle"?2:s.ring;
pRing.style.strokeDasharray=s.dash;
pRing.style.opacity=String(nguGat&&state==="idle"?0.3:s.mo);
el.dataset.state=state;
}


function dienPhanUng(ten){
var p=PHAN_UNG[ten];
if(!p||!el||el.hidden)return;
var now=typeof performance !=="undefined"?performance.now():0;
phanUngTen=p.mat[Math.floor(Math.random()*p.mat.length)];
mood=phanUngTen;
if(!dangChop)veMat(mood);
vuiDen=now + p.ms;
chopLuc=Math.max(chopLuc,now + p.ms);
if(p.anim&&!(giamChuyenDong&&giamChuyenDong.matches)){

delete el.dataset.anim;
clearTimeout(animTimer);
requestAnimationFrame(function(){
if(!el)return;
el.dataset.anim=p.anim;
animTimer=setTimeout(function(){if(el)delete el.dataset.anim;},900);
});
}
chay();
}


function thucDay(){
hoatDongLuc=typeof performance !=="undefined"?performance.now():0;
if(!nguGat)return;
nguGat=false;
if(el)delete el.dataset.ngu;
if(!el)return;
tocDoDich=(STATES[state]||STATES.idle).ring;
if(state==="idle")dienPhanUng("thuc");else apDungTrangThai();
}







function raNgoai(ra){
el.dataset.out=ra?"1":"0";
veMat(dangChop?"blink":mood);
}
function moMenu(mo){


if(mo)veMenu();
if(mo&&menu.children.length===0)mo=false;
menu.hidden=!mo;
el.dataset.menu=mo?"1":"0";
if(mo)ghimMenuTrongMan();
}




function ghimMenuTrongMan(){
menu.style.marginTop="";
var r=menu.getBoundingClientRect();
if(!r.height)return;
var le=8,dich=0;
if(r.top < le)dich=le - r.top;
else if(r.bottom > window.innerHeight - le)dich=(window.innerHeight - le)- r.bottom;
if(dich)menu.style.marginTop=Math.round(dich)+ "px";
}

function noiTuongTac(){
nutBody.addEventListener("pointerdown",function(e){
if(e.button !==undefined&&e.button !==0)return;
var r=el.getBoundingClientRect();
keo={id:e.pointerId,x0:e.clientX,y0:e.clientY,dy:e.clientY -(r.top + r.height / 2),di:false};
try{nutBody.setPointerCapture(e.pointerId);}catch(err){}
});
nutBody.addEventListener("pointermove",function(e){
if(!keo||e.pointerId !==keo.id)return;



if(e.buttons===0){keo=null;delete el.dataset.dragging;return;}
if(!keo.di&&Math.abs(e.clientX - keo.x0)+ Math.abs(e.clientY - keo.y0)< NGUONG_KEO)return;
if(!keo.di){keo.di=true;el.dataset.dragging="1";moMenu(false);raNgoai(true);}
var y=kep((e.clientY - keo.dy) / Math.max(window.innerHeight,1),0.06,0.94);
cfg.pos=y;
cfg.side=e.clientX < window.innerWidth / 2?"left":"right";
el.style.top=(y*100).toFixed(2)+ "%";


if(el.dataset.side !==cfg.side){el.dataset.side=cfg.side;veMat(mood);liecLuc=0;}
el.style.left=cfg.side==="left"?"0px":"";
el.style.right=cfg.side==="right"?"0px":"";
});
function thaKeo(e){
if(!keo||(e&&e.pointerId !==keo.id))return;
var daKeo=keo.di;
var x=e?e.clientX:0;
keo=null;
delete el.dataset.dragging;
if(daKeo){



var mep=Math.min(x,window.innerWidth - x);
raNgoai(mep > el.getBoundingClientRect().width*0.5);
ghiLocal();ghiServer();
return;
}
var dangRa=el.dataset.out==="1";

var bayGio=performance.now();
bamLuc=bamLuc.filter(function(m){return bayGio - m < 1600;}).concat(bayGio);
var choang=bamLuc.length >=4;
if(choang)bamLuc=[];
if(!dangRa){
raNgoai(true);moMenu(true);
mood="excited";veMat(mood);vuiDen=bayGio + 1500;
}else{
moMenu(el.dataset.menu !=="1");


if(choang)dienPhanUng("choang");
else if(state==="idle")dienPhanUng("click");
}
}
nutBody.addEventListener("pointerup",thaKeo);
nutBody.addEventListener("pointercancel",thaKeo);

menu.addEventListener("click",function(e){
var b=e.target.closest("[data-pet-go]");
if(!b||b.disabled)return;
var id=b.dataset.petGo;
moMenu(false);



if(id==="mic"){
var nutMic=document.getElementById("voiceBtn");
if(nutMic)nutMic.click();
return;
}



if(id==="agent"||id==="workflow"){
try{if(window.JavisWorkspace){window.JavisWorkspace.openTab(id);return;}}catch(err){}
id="workspace";
}
try{window.JavisNav&&window.JavisNav.go(id);}catch(err){}
});




document.addEventListener("pointerdown",function(e){
if(!el||el.hidden||el.dataset.menu !=="1")return;
if(!el.contains(e.target))moMenu(false);
},true);

window.addEventListener("pointermove",function(e){
if(!el||el.hidden||keo)return;
var r=el.getBoundingClientRect();
if(!r.width)return;
var cx=r.left + r.width / 2,cy=r.top + r.height / 2;


tx=kep((e.clientX - cx) / 420,-1,1);
ty=kep((e.clientY - cy) / 320,-1,1);
chuotLuc=performance.now();
thucDay();
if(nghiYen)chay();
},{passive:true});


nutBody.addEventListener("pointerenter",function(){
diChuot=true;
if(state==="idle"&&!phanUngTen&&!nguGat){mood="curious";if(!dangChop)veMat(mood);}
});
nutBody.addEventListener("pointerleave",function(){
diChuot=false;
if(state==="idle"&&!phanUngTen&&!nguGat)apDungTrangThai();
});



document.addEventListener("input",function(e){
var o=e.target;
if(!el||el.hidden||!o||o.id !=="chatInput")return;
thucDay();
var r=el.getBoundingClientRect(),q=o.getBoundingClientRect();
if(!r.width||!q.width)return;
tx=kep((q.left + q.width / 2 -(r.left + r.width / 2)) / 420,-1,1);
ty=kep((q.top + q.height / 2 -(r.top + r.height / 2)) / 320,-1,1);
chuotLuc=performance.now();
if(state==="idle"&&!phanUngTen&&mood !=="curious"){mood="curious";if(!dangChop)veMat(mood);vuiDen=chuotLuc + 1800;}
},true);
document.addEventListener("keydown",function(){thucDay();},true);

document.addEventListener("visibilitychange",function(){
if(document.hidden)dung_lai();else chay();
});
}


function setState(s){
if(!STATES[s])s="idle";
if(s===state)return;
state=s;
vuiDen=0;
if(s==="error")choXong=false;
if(s !=="idle"&&nguGat){nguGat=false;if(el)delete el.dataset.ngu;}
if(el){apDungTrangThai();chay();}


if(choXong&&(s==="idle"||s==="listening")){choXong=false;dienPhanUng("xong");}
}




function react(ten){
if(ten==="nghe"){
gatLuc=(typeof performance !=="undefined"?performance.now():0)+ 260;
thucDay();chay();
return;
}
if(ten==="viet"){
if(state==="thinking")setState("writing");
return;
}
if(ten==="xong"){
if(state==="idle"||state==="listening")dienPhanUng("xong");
else choXong=true;
return;
}
if(PHAN_UNG[ten])dienPhanUng(ten);
}



function setCfg(patch,tam){
cfg=chuanHoa(Object.assign({},cfg,patch||{}));
if(!tam){ghiLocal();ghiServer();}
if(el){apDung();chay();}
veDauAn();
apFavicon();
try{window.dispatchEvent(new CustomEvent("javis:pet",{detail:Object.assign({},cfg)}));}catch(e){}
}
function setEnabled(on){setCfg({enabled:!!on});}

function init(){
cfg=chuanHoa(docLocal());
dung();
veMenu();
apDung();
apDungTrangThai();
giamChuyenDong=window.matchMedia("(prefers-reduced-motion: reduce)");
try{giamChuyenDong.addEventListener("change",function(){chay();});}catch(e){}
chopLuc=performance.now()+ 2600;
hoatDongLuc=performance.now();
ngoCongDangNhap();
chay();
veDauAn();
apFavicon();
try{window.javisTheme&&window.javisTheme.on(function(){apDung();veDauAn();});}catch(e){}
window.addEventListener("javis:i18n",function(){veMenu();});


window.addEventListener("javis:pet-menu",function(){if(el&&el.dataset.menu==="1")moMenu(false);});


fetch("/settings").then(function(r){return r.json();}).then(function(j){
_logoRieng=!!((j.branding||{}).logo_ext);
var petMayChu=(j.dashboard||{}).pet;
if(petMayChu){
cfg=chuanHoa(Object.assign({},cfg,petMayChu));
ghiLocal();apDung();apDungTrangThai();chay();
}
veDauAn();
apFavicon();
}).catch(function(){});
}














var _clipSo=0;


function chanDungAnh(d,tone,o){
var id="petClip" +(++_clipSo);
var vanh=o.vanh
?'<path d="' + d + '" fill="none" stroke="' + tone[1]+ '" stroke-width="5" ' +
'stroke-linecap="round" transform="translate(160 160) scale(1.14) translate(-160 -160)"/>'
:"";
return '<svg viewBox="' +(o.vanh?"42 42 236 236":"58 58 204 204")+ '" aria-hidden="true">' +
'<defs><clipPath id="' + id + '"><path d="' + d + '"/></clipPath></defs>' + vanh +
'<path d="' + d + '" fill="' + tone[0]+ '"/>' +
'<image href="/avatars/' + o.anh + '" x="54" y="54" width="212" height="212" preserveAspectRatio="xMidYMid slice" ' +
'clip-path="url(#' + id + ')"/></svg>';
}
function chanDung(shape,palette,opts){
var o=opts||{};
var d=(SHAPES[shape]||SHAPES.circle).d;
var tone=toneCua(palette,o.mau);
if(anhHopLe(o.anh))return chanDungAnh(d,tone,o);
var mat=mauMatCua(o.mat,o.mauMat)||mauMatTuDong(tone[0]);
var lx=o.liecX===undefined?LIEC_X:Number(o.liecX);
var ly=o.liecY===undefined?LIEC_Y:Number(o.liecY);
var ex=160 + lx,ey=160 + ly;


var vanh=o.vanh
?'<path d="' + d + '" fill="none" stroke="' + tone[1]+ '" stroke-width="5" ' +
'stroke-linecap="round" transform="translate(160 160) scale(1.14) translate(-160 -160)"/>'
:"";










var k=heSo(o.coMat);
var cach=15*(1 +(k - 1)*0.47);
var rx=7.2*k,ry=17.5*k;
return '<svg viewBox="' +(o.vanh?"42 42 236 236":"58 58 204 204")+ '" aria-hidden="true">' + vanh +
'<path d="' + d + '" fill="' + tone[0]+ '"/>' +
'<ellipse cx="' +(ex - cach)+ '" cy="' + ey + '" rx="' + rx + '" ry="' + ry + '" fill="' + mat + '"/>' +
'<ellipse cx="' +(ex + cach)+ '" cy="' + ey + '" rx="' + rx + '" ry="' + ry + '" fill="' + mat + '"/></svg>';
}










function nacGan(bang,truong,v){
var ten=null,lech=Infinity;
Object.keys(bang).forEach(function(k){
var d=Math.abs(bang[k][truong]- v);
if(d < lech){lech=d;ten=k;}
});
return bang[ten];
}
function nhanCo(px){return t(nacGan(SIZES,"px",px).key)+ " · " + px + "px";}
function nhanCoMat(k){return t(nacGan(EYE_SIZES,"k",k).key)+ " · " + Math.round(k*100)+ "%";}
function nhanMau(v){return v.palette==="custom"?t("pet.color.custom","Custom"):t((PALETTES[v.palette]||PALETTES.amber).key);}
function nhanMat(v){return v.eye==="custom"?t("pet.eye.custom","Custom"):t((MAU_MAT[v.eye]||MAU_MAT.den).key);}
function chuanLook(v){
var c=Object.assign({},v||{});
if(!SHAPES[c.shape])c.shape=MAC_DINH.shape;
if(!PALETTES[c.palette]&&c.palette !=="custom")c.palette=MAC_DINH.palette;
c.color=hex(c.color)||MAC_DINH.color;
c.eyeColor=hex(c.eyeColor)||MAC_DINH.eyeColor;
if(MAT_CU[c.eye]){c.eyeColor=MAT_CU[c.eye];c.eye="custom";}
if(!MAU_MAT[c.eye]&&c.eye !=="custom")c.eye=MAC_DINH.eye;
c.eyeSize=heSo(c.eyeSize);
c.size=coThan(c.size);
return c;
}
function anhCua(v){return{mau:v.color,mat:v.eye,mauMat:v.eyeColor,coMat:v.eyeSize};}
function hinhHtml(v,o){
return Object.keys(SHAPES).map(function(k){
return '<button type="button" class="pet-pick" data-pet-shape="' + esc(k)+ '" aria-pressed="' +(k===v.shape)+ '">' +
chanDung(k,v.palette,Object.assign({vanh:!!o.vanh,anh:o.image?v.image:""},anhCua(v)))+ '<span>' + esc(t(SHAPES[k].key))+ '</span></button>';
}).join("");
}




function oTuChon(loai,dangChon,mauNen,mauGiaTri,nhan){
return '<label class="pet-swatch pet-swatch-custom" data-pet-custom="' + loai + '" aria-pressed="' + dangChon + '" title="' + esc(nhan)+ '">' +
'<i style="' +(dangChon?"background:" + esc(mauNen):"")+ '"></i>' +
'<input type="color" data-pet-' +(loai==="eye"?"eye-color":"color")+ ' value="' + esc(mauGiaTri)+ '" aria-label="' + esc(nhan)+ '"></label>';
}
function oMa(loai,giaTri){
return '<label class="pet-hex"><span>' + esc(t("settings.pet_hex","Color code"))+ '</span>' +
'<input type="text" data-pet-' +(loai==="eye"?"eye-color":"color")+ '-hex value="' + esc(giaTri.toUpperCase())+ '" maxlength="7" ' +
'spellcheck="false" autocomplete="off" autocapitalize="off"></label>';
}
function editorHtml(v0,opts){
var o=opts||{},v=chuanLook(v0);
var dau=function(tieuDe,the,nhan){
return '<div class="settings-card-head pet-ed-head"><b>' + esc(tieuDe)+ '</b>' +
(the?'<span class="gcard-tag" data-pet-tag="' + the + '">' + esc(nhan)+ '</span>':"")+ '</div>';
};
var truot=function(attr,min,max,step,gt,nhanDau,nhanCuoi,nhan){
return '<div class="pet-range-row"><span>' + esc(nhanDau)+ '</span>' +
'<input type="range" class="pet-range" ' + attr + ' min="' + min + '" max="' + max + '" step="' + step + '" value="' + gt + '" aria-label="' + esc(nhan)+ '">' +
'<span>' + esc(nhanCuoi)+ '</span></div>';
};
var h="";
if(o.image)h +=anhHtml(v);
h +=dau(t("settings.pet_shape","Shape"))+
'<div class="pet-picker" role="group" data-pet-part="shapes">' + hinhHtml(v,o)+ '</div>';
if(o.size){
h +=dau(t("settings.pet_size","Size"),"size",nhanCo(v.size))+
truot("data-pet-size",CO_MIN,CO_MAX,2,v.size,t("pet.size.nho","Small"),t("pet.size.rat_lon","Extra large"),t("settings.pet_size","Size"));
}
var nhanTuChon=t("pet.color.custom","Custom");
h +=dau(t("settings.pet_color","Palette"),"palette",nhanMau(v))+
'<div class="pet-picker" role="group">' + Object.keys(PALETTES).map(function(k){
var ten=t(PALETTES[k].key);
return '<button type="button" class="pet-swatch" data-pet-palette="' + esc(k)+ '" aria-pressed="' +(k===v.palette)+ '" title="' + esc(ten)+ '" aria-label="' + esc(ten)+ '">' +
'<i style="background:' + esc(toneCua(k)[0])+ '"></i></button>';
}).join("")+ oTuChon("palette",v.palette==="custom",toneCua("custom",v.color)[0],v.color,nhanTuChon)+ '</div>' +
oMa("palette",v.palette==="custom"?v.color:(PALETTES[v.palette]||PALETTES.amber).sun[0]);
h +=dau(t("settings.pet_eye","Eye colour"),"eye",nhanMat(v))+
'<div class="pet-picker" role="group">' + Object.keys(MAU_MAT).map(function(k){
var ten=t(MAU_MAT[k].key);
return '<button type="button" class="pet-swatch" data-pet-eye="' + esc(k)+ '" aria-pressed="' +(k===v.eye)+ '" title="' + esc(ten)+ '" aria-label="' + esc(ten)+ '">' +
'<i style="background:' + esc(MAU_MAT[k].mau)+ '"></i></button>';
}).join("")+ oTuChon("eye",v.eye==="custom",v.eyeColor,v.eyeColor,t("pet.eye.custom","Custom"))+ '</div>' +
oMa("eye",mauMatCua(v.eye,v.eyeColor)||MAU_MAT.den.mau);
h +=dau(t("settings.pet_eye_size","Eye size"),"eyeSize",nhanCoMat(v.eyeSize))+
truot("data-pet-eye-size",MAT_MIN,MAT_MAX,0.05,v.eyeSize,t("pet.eyesize.nho","Small"),t("pet.eyesize.rat_to","Extra large"),t("settings.pet_eye_size","Eye size"));
return h;
}




function anhHtml(v){
var coAnh=!!v.image;
var h='<div class="settings-card-head pet-ed-head"><b>' + esc(t("settings.pet_image","Own picture"))+ '</b>' +
(coAnh?'<span class="gcard-tag">' + esc(t("settings.pet_image_on","In use"))+ '</span>':"")+ '</div>' +
'<div class="aa-upload pet-upload"><button type="button" class="gcard-btn ghost" data-pet-upload>' +
(typeof window.ic==="function"?window.ic("image"):"")+ " " +
esc(t(coAnh?"settings.pet_image_change":"settings.pet_image_upload","Upload a picture"))+ '</button>' +
(coAnh?'<button type="button" class="gcard-btn ghost" data-pet-unimg>' + esc(t("settings.pet_image_remove","Use the Javis face"))+ '</button>':"")+
'<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-pet-file hidden></div>' +
'<div class="aa-upload-msg pet-upload-msg" role="status" aria-live="polite"></div>';
if(coAnh){
h +='<label class="pet-favicon"><input type="checkbox" data-pet-favicon' +(v.favicon?" checked":"")+ '> ' +
'<span>' + esc(t("settings.pet_favicon","Use as the browser tab icon"))+ '</span></label>';
}
return h;
}



function capNhatNhe(host,v,o){
var q=function(s){return host.querySelector(s);};
var hinh=q('[data-pet-part="shapes"]');
if(hinh)hinh.innerHTML=hinhHtml(v,o);
var nhan={size:nhanCo(v.size),palette:nhanMau(v),eye:nhanMat(v),eyeSize:nhanCoMat(v.eyeSize)};
Object.keys(nhan).forEach(function(k){var e=q('[data-pet-tag="' + k + '"]');if(e)e.textContent=nhan[k];});
host.querySelectorAll("[data-pet-palette]").forEach(function(b){b.setAttribute("aria-pressed",String(b.dataset.petPalette===v.palette));});
host.querySelectorAll("[data-pet-eye]").forEach(function(b){b.setAttribute("aria-pressed",String(b.dataset.petEye===v.eye));});
[["palette",v.palette==="custom",toneCua("custom",v.color)[0]],["eye",v.eye==="custom",v.eyeColor]].forEach(function(x){
var o2=q('[data-pet-custom="' + x[0]+ '"]');
if(!o2)return;
o2.setAttribute("aria-pressed",String(x[1]));
o2.querySelector("i").style.background=x[1]?x[2]:"";
});
var dangGo=document.activeElement;
var o3=q("[data-pet-color-hex]"),o4=q("[data-pet-eye-color-hex]");
if(o3&&o3 !==dangGo)o3.value=(v.palette==="custom"?v.color:(PALETTES[v.palette]||PALETTES.amber).sun[0]).toUpperCase();
if(o4&&o4 !==dangGo)o4.value=(mauMatCua(v.eye,v.eyeColor)||MAU_MAT.den.mau).toUpperCase();
}
var THUOC_TINH_ED=["data-pet-shape","data-pet-palette","data-pet-eye","data-pet-size","data-pet-eye-size",
"data-pet-color","data-pet-eye-color","data-pet-color-hex","data-pet-eye-color-hex"];




function editorBind(host,v0,onChange,opts){
if(!host||!host.addEventListener)return;
var st={v:chuanLook(v0),onChange:onChange,o:opts||{}};
var daGan=!!host._petEd;
host._petEd=st;
if(daGan)return;
function doi(patch,tam){
st.v=chuanLook(Object.assign({},st.v,patch));
try{st.onChange&&st.onChange(patch,!!tam,Object.assign({},st.v));}catch(e){}
if(tam){capNhatNhe(host,st.v,st.o);return;}


var dang=document.activeElement,chon=null;
if(dang&&host.contains(dang)){
THUOC_TINH_ED.some(function(a){
if(!dang.hasAttribute(a))return false;
var gt=dang.getAttribute(a);
chon=gt?"[" + a + '="' + gt + '"]':"[" + a + "]";
return true;
});
}
host.innerHTML=editorHtml(st.v,st.o);
if(chon){var lai=host.querySelector(chon);if(lai)try{lai.focus();}catch(e){}}
}
function docMa(o5,khoaMau,patchChon,tam){
var m=hex(o5.value);
o5.setAttribute("aria-invalid",m?"false":"true");
if(!m)return;
var p={};p[khoaMau]=m;
doi(Object.assign(p,patchChon),tam);
}
host.addEventListener("click",function(e){
if(e.target.closest("[data-pet-upload]")){var f=host.querySelector("[data-pet-file]");if(f)f.click();return;}
if(e.target.closest("[data-pet-unimg]")){doi({image:""});return;}
var b=e.target.closest("[data-pet-shape], [data-pet-palette], [data-pet-eye]");
if(!b||!host.contains(b))return;
if(b.dataset.petShape)doi({shape:b.dataset.petShape});
else if(b.dataset.petPalette)doi({palette:b.dataset.petPalette});
else if(b.dataset.petEye)doi({eye:b.dataset.petEye});
});
function nghe(e,tam){
var x=e.target;
if(!x||!x.hasAttribute)return;
if(x.hasAttribute("data-pet-file")){if(!tam)taiAnh(x);return;}
if(x.hasAttribute("data-pet-favicon")){if(!tam)doi({favicon:!!x.checked});return;}
if(x.hasAttribute("data-pet-size"))doi({size:Number(x.value)},tam);
else if(x.hasAttribute("data-pet-eye-size"))doi({eyeSize:Number(x.value)},tam);
else if(x.hasAttribute("data-pet-color"))doi({palette:"custom",color:x.value},tam);
else if(x.hasAttribute("data-pet-eye-color"))doi({eye:"custom",eyeColor:x.value},tam);


else if(x.hasAttribute("data-pet-color-hex"))docMa(x,"color",{palette:"custom"},tam);
else if(x.hasAttribute("data-pet-eye-color-hex"))docMa(x,"eyeColor",{eye:"custom"},tam);
}

function taiAnh(inp){
var f=inp.files&&inp.files[0];
inp.value="";
if(!f)return;
var nut=host.querySelector("[data-pet-upload]"),msg=host.querySelector(".pet-upload-msg");
var A=window.JavisAvatar;
var bao=function(k,loi){if(msg){msg.textContent=k;msg.classList.toggle("loi",!!loi);}};
if(!A||!A.uploadImage){bao(t("settings.pet_image_fail","Could not upload the picture."),true);return;}
if(nut)nut.disabled=true;
bao(t("ws.avatar_uploading","Uploading..."),false);
A.uploadImage(f).then(function(ten){
if(!anhHopLe(ten))throw new Error("");
doi({image:ten});
}).catch(function(err){
if(nut)nut.disabled=false;
var m=err&&err.message;
bao(m&&m !=="decode"&&m !=="encode"?m:t("settings.pet_image_fail","Could not upload the picture."),true);
});
}
host.addEventListener("input",function(e){nghe(e,true);});
host.addEventListener("change",function(e){nghe(e,false);});

host.addEventListener("keydown",function(e){
if(e.key==="Enter"&&e.target&&e.target.matches&&e.target.matches("[data-pet-color-hex], [data-pet-eye-color-hex]")){
e.preventDefault();nghe(e,false);
}
});
}







var LO_DAU_AN=".rail-brand .brand-mark, .brand .brand-icon";
var _logoRieng=false;

function optsCfg(){return{mau:cfg.color,mat:cfg.eye,mauMat:cfg.eyeColor,coMat:cfg.eyeSize,anh:cfg.image};}
function dungDauAn(){return !!cfg.enabled&&!_logoRieng;}
function veDauAn(){
var dung=dungDauAn();
document.querySelectorAll(LO_DAU_AN).forEach(function(o){
if(o.dataset.brandGoc===undefined)o.dataset.brandGoc=o.innerHTML;
if(dung){
o.classList.add("brand-pet");
o.innerHTML=chanDung(cfg.shape,cfg.palette,optsCfg());
}else if(o.classList.contains("brand-pet")){
o.classList.remove("brand-pet");
o.innerHTML=o.dataset.brandGoc;
}
});
}





function faviconHref(){return cfg.image&&cfg.favicon?"/pet-icon?v=" + cfg.image.split(".")[0]:"";}
function datFavicon(href){
try{
var head=document.head;
if(!head||!head.querySelectorAll)return;
var cu=head.querySelectorAll('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]');
Array.prototype.forEach.call(cu,function(l){if(l.parentNode)l.parentNode.removeChild(l);});
["icon","apple-touch-icon"].forEach(function(rel){
var l=document.createElement("link");
l.setAttribute("rel",rel);
l.setAttribute("href",href);
head.appendChild(l);
});
}catch(e){}
}
function apFavicon(){
try{
var hien=document.head&&document.head.querySelector&&document.head.querySelector('link[rel="icon"]');
var cu=(hien&&hien.getAttribute("href"))||"";
var muon=faviconHref();
if(muon){if(cu !==muon)datFavicon(muon);return;}

if(cu.indexOf("/pet-icon")===0)datFavicon("/brand-logo?v=" + Date.now());
}catch(e){}
}

window.JavisPet={
setState:setState,
react:react,
setCfg:setCfg,
setEnabled:setEnabled,
get:function(){return Object.assign({},cfg);},
shapes:function(){return SHAPES;},
sizes:function(){return SIZES;},
palettes:function(){return PALETTES;},

toneOf:function(ten,mau){
if(ten==="custom")return hex(mau)?toneCua(ten,mau):null;
return PALETTES[ten]?PALETTES[ten][sang()?"sun":"moon"]:null;
},


hydrate:function(o){
if(!o||typeof o !=="object")return;
cfg=chuanHoa(Object.assign({},cfg,o));
ghiLocal();
if(el){apDung();apDungTrangThai();chay();}
veDauAn();
apFavicon();
},

setLogoRieng:function(rieng){_logoRieng=!!rieng;veDauAn();},


previewSvg:chanDung,
markSvg:function(){return chanDung(cfg.shape,cfg.palette,optsCfg());},


eyeColors:function(){return Object.assign({},MAU_MAT);},

eyeSizes:function(){return EYE_SIZES;},

editorHtml:editorHtml,
editorBind:editorBind,

hex:hex,

usingMark:function(){return dungDauAn();},

luu:luu,

faviconHref:faviconHref,
};

if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);
else init();
})();
