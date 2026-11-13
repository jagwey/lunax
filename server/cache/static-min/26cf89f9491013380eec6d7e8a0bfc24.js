



function graphTw(khoa,bien){
if(typeof window !=="undefined"&&window.t)return window.t(khoa,bien);
try{
var s=require("./i18n/vi.json")[khoa]||khoa;
return String(s).replace(/\{(\w+)\}/g,function(m,ten){
return(bien&&bien[ten]!=null)?String(bien[ten]):m;
});
}catch(e){return khoa;}
}













const CAT_COLORS_DARK=["#8b93ff","#3fdc9a","#f0a24a","#ff7a9c","#4aa8ff","#b98cff",
"#f0c853","#5ad1c4","#e07ad1","#7ed957","#ff9f6b","#9fb0cf"];
const CAT_COLORS_LIGHT=["#4a52c9","#0f8f63","#b46a10","#c93b62","#1668c4","#7340c9",
"#96760a","#0e8b81","#a83c95","#3e8f22","#c9551f","#5a688a"];



let CAT_COLORS=CAT_COLORS_DARK;
let INK={
hoverCore:"#ffffff",
fallback:"#b98cff",
glowCore:"rgba(255,255,255,0.95)",
glowStops:[[0.28,0.9],[0.6,0.32]],
linkIdle:"rgba(150,140,220,0.07)",
linkOn:"rgba(175,155,255,0.4)",
linkOff:"rgba(140,140,200,0.02)",
labelHalo:"rgba(4,6,12,0.85)",
labelText:"rgba(233,235,246,0.96)",
};
const INK_LIGHT={
hoverCore:"#2a2138",
fallback:"#7340c9",


glowCore:null,
glowStops:[[0.0,0.55],[0.30,0.30],[0.62,0.11]],
linkIdle:"rgba(120,100,170,0.16)",
linkOn:"rgba(96,60,180,0.55)",
linkOff:"rgba(140,140,200,0.05)",
labelHalo:"rgba(251,249,247,0.92)",
labelText:"rgba(32,28,44,0.97)",
};
const INK_DARK=INK;

function _catOf(node){
const segs=(node.path||"").split("/");
let cat=segs.length >=2?segs[segs.length - 2]:"root";
cat=cat.replace(/^\d+\s*[-_.]\s*/,"").trim().toLowerCase();
return cat||"root";
}
function _hash(s){let h=0;s=String(s||"");for(let i=0;i < s.length;i++)h=(h*31 + s.charCodeAt(i))>>> 0;return h;}



window.JavisCatColorize=function(nodes){
const idx={};let next=0;
(nodes||[]).forEach(n=>{
const segs=(n.path||"").split("/");
let cat=(segs.length >=2?segs[segs.length - 2]:"root").replace(/^\d+\s*[-_.]\s*/,"").trim().toLowerCase()||"root";
if(!(cat in idx)){idx[cat]=next;next++;}
n.__catIdx=idx[cat];
n.color=CAT_COLORS[idx[cat]%CAT_COLORS.length];
});
window.__javisCatIdx=idx;
window.__javisCatMap=_mapFromIdx(idx);
return window.__javisCatMap;
};

function _mapFromIdx(idx){
const map={};
Object.keys(idx||{}).forEach(k=>{map[k]=CAT_COLORS[idx[k]%CAT_COLORS.length];});
return map;
}



window.JavisCatColorAt=function(idx){
return CAT_COLORS[(idx||0)%CAT_COLORS.length];
};


const _glowCache={};
function _hexA(hex,a){
const m=String(hex||"#9d7aff").replace("#","");
const r=parseInt(m.substring(0,2),16),g=parseInt(m.substring(2,4),16),b=parseInt(m.substring(4,6),16);
return `rgba(${r||157},${g||122},${b||255},${a})`;
}
function _glowSprite(color){
const key=color +(INK===INK_LIGHT?"|L":"|D");
if(_glowCache[key])return _glowCache[key];
const s=64,cv=document.createElement("canvas");cv.width=cv.height=s;
const ctx=cv.getContext("2d");
const g=ctx.createRadialGradient(s / 2,s / 2,0,s / 2,s / 2,s / 2);
if(INK.glowCore)g.addColorStop(0,INK.glowCore);
INK.glowStops.forEach(([at,a])=> g.addColorStop(at,_hexA(color,a)));
g.addColorStop(1,_hexA(color,0));
ctx.fillStyle=g;ctx.fillRect(0,0,s,s);
_glowCache[key]=cv;return cv;
}



function _applyGraphTheme(light){
CAT_COLORS=light?CAT_COLORS_LIGHT:CAT_COLORS_DARK;
INK=light?INK_LIGHT:INK_DARK;
if(window.__javisCatIdx)window.__javisCatMap=_mapFromIdx(window.__javisCatIdx);
const g=window.__javisGraph;
if(g&&g._recolor)g._recolor();
try{window.dispatchEvent(new Event("javis-catcolors-change"));}catch(e){}
}


function _themeIsLight(){
return typeof document !=="undefined"&&document.documentElement
?document.documentElement.getAttribute("data-theme")==="light"
:false;
}



if(typeof window !=="undefined"&&typeof window.addEventListener==="function"){
window.addEventListener("javis-theme-change",function(e){
_applyGraphTheme(!!(e&&e.detail&&e.detail.light));
});
}
_applyGraphTheme(_themeIsLight());



function _centerGravity(strength){
let _nodes=[];
const force=(alpha)=>{
const k=strength*alpha;
for(let i=0;i < _nodes.length;i++){const n=_nodes[i];n.vx -=n.x*k;n.vy -=n.y*k;}
};
force.initialize=(ns)=>{_nodes=ns;};
return force;
}








const POS_KEY="javis.graphPos.";
const POS_INDEX="javis.graphPos.keys";
const POS_KEEP=3;
const POS_MAX_NODES=15000;
const POS_HIT=0.9;



const POS_SETTLED_TICKS=300;



const POS_SLOW_RATE=20;

function _posStore(){
try{return(typeof localStorage !=="undefined"&&localStorage)||null;}catch(e){return null;}
}


function _posLoad(query){
const st=_posStore();
if(!st||!query)return null;
try{
const rec=JSON.parse(st.getItem(POS_KEY + query)||"null");
const flat=rec&&rec.p;
if(!Array.isArray(flat)||flat.length < 3)return null;
const map=new Map();
for(let i=0;i + 2 < flat.length;i +=3)map.set(flat[i],[flat[i + 1],flat[i + 2]]);
return{map,ticks:Number(rec.t)||0,slow:!!rec.s};
}catch(e){return null;}
}

function _posSave(query,nodes,ticks,slow){
const st=_posStore();
if(!st||!query||!nodes||!nodes.length||nodes.length > POS_MAX_NODES)return false;
const flat=[];
for(let i=0;i < nodes.length;i++){
const n=nodes[i];
if(typeof n.x !=="number"||typeof n.y !=="number"||!isFinite(n.x)||!isFinite(n.y))continue;
flat.push(_hash(n.id),Math.round(n.x),Math.round(n.y));
}
if(flat.length < 3)return false;
try{
let keys=[];
try{keys=JSON.parse(st.getItem(POS_INDEX)||"[]");}catch(e){keys=[];}
if(!Array.isArray(keys))keys=[];
keys=[query].concat(keys.filter(k=> k !==query));
keys.slice(POS_KEEP).forEach(k=>{try{st.removeItem(POS_KEY + k);}catch(e){}});
keys=keys.slice(0,POS_KEEP);
st.setItem(POS_KEY + query,JSON.stringify({t:Math.max(0,Math.round(Number(ticks)||0)),s:slow?1:0,p:flat}));
st.setItem(POS_INDEX,JSON.stringify(keys));
return true;
}catch(e){return false;}
}






function _posApply(known,nodes,links){
if(!known||!known.map||!nodes||!nodes.length)return "";
let placed=0;
const byId=new Map();
nodes.forEach(n=>{
byId.set(n.id,n);
const p=known.map.get(_hash(n.id));
if(p){n.x=p[0];n.y=p[1];placed++;}
});
if(placed / nodes.length < POS_HIT){
nodes.forEach(n=>{delete n.x;delete n.y;});
return "";
}
if(placed===nodes.length)return(known.ticks >=POS_SETTLED_TICKS||known.slow)?"still":"settle";
(links||[]).forEach(l=>{
const a=byId.get(l.source),b=byId.get(l.target);
if(!a||!b)return;
const from=typeof a.x==="number"?a:(typeof b.x==="number"?b:null);
const to=from===a?b:a;
if(!from||typeof to.x==="number")return;
const h=_hash(to.id);
to.x=from.x +((h%41)- 20);
to.y=from.y +(((h >>> 8)%41)- 20);
});
return "settle";
}

class JavisGraph{
constructor(container){
this.container=container;
this.graph=null;
this.level=0;
this._thinking=false;
this._fitted=false;
this._t0=0;
this._hoverId=null;
this._veLienTuc=false;



this._dongLuc=-1e12;
this._chuotTren=false;
this._daNgheChuot=false;
this._nbrs=new Set();
this._catFilter=null;
this._dangCham=false;
this._daKeo=false;
this._henGiua=null;
this._loaiTro="";
this._diemCham=null;
window.__javisGraph=this;
try{window.dispatchEvent(new Event("javis-graph-created"));}catch(e){}
}

_prep(nodes){
nodes=nodes||[];
if(!this._catMap){this._catMap={};this._catNext=0;}
const markHubs=nodes.length > 6;
const hubIds=markHubs
?new Set([...nodes].sort((a,b)=>(b.links||0)-(a.links||0)).slice(0,4).map(n=> n.id))
:null;
nodes.forEach(n=>{
const cat=_catOf(n);


if(!(cat in this._catMap)){this._catMap[cat]=this._catNext;this._catNext++;}
n.__cat=cat;
n.__catIdx=this._catMap[cat];
n.__c=CAT_COLORS[n.__catIdx%CAT_COLORS.length];
n.__r=3 + Math.sqrt(Math.min(55,n.links||0))*1.9;
n.__ph=(_hash(n.id)%628) / 100;
if(markHubs)n.__hub=hubIds.has(n.id);
});
}

async load(query="source=all"){
const res=await fetch(`/graph?${query}&orphans=1`);
const data=await res.json();
if(!res.ok)throw new Error(data.error||graphTw("graph.load_failed",{status:res.status}));
const nodes=Array.isArray(data.nodes)?data.nodes:[];
this._catMap=null;
this._prep(nodes);
window.__javisCatIdx=this._catMap;
window.__javisCatMap=_mapFromIdx(this._catMap);
const links=(data.edges||[]).map(e=>({source:e.source,target:e.target}));

const known=_posLoad(query);
const remembered=_posApply(known,nodes,links);
this._query=query;
this._ticks=remembered&&known?known.ticks:0;
this._slow=!!(remembered&&known&&known.slow);

if(!this.graph){
if(!window.ForceGraph)throw new Error(graphTw("graph.lib_2d_missing"));
const self=this;
this.graph=ForceGraph()(this.container)
.backgroundColor("rgba(0,0,0,0)")





.autoPauseRedraw(true)
.nodeId("id")
.nodeRelSize(1)
.nodeVal(n=>{const r=(n.__r||4)+ 5;return r*r;})
.warmupTicks(24)
.cooldownTime(5000)
.linkColor(l=>{
if(self._hoverId !=null){
const s=(l.source&&l.source.id)||l.source,t=(l.target&&l.target.id)||l.target;
return(s===self._hoverId||t===self._hoverId)?INK.linkOn:INK.linkOff;
}
return INK.linkIdle;
})
.linkWidth(l=>{
if(self._hoverId !=null){
const s=(l.source&&l.source.id)||l.source,t=(l.target&&l.target.id)||l.target;
if(s===self._hoverId||t===self._hoverId)return 1;
}
return 0.4;
})
.nodeCanvasObjectMode(()=> "replace")
.nodeCanvasObject((n,ctx,scale)=> self._drawNode(n,ctx,scale))
.onNodeHover(n=>{
self._hoverId=n?n.id:null;
self._nhipVe();
self._nbrs=new Set();
if(n){
self.graph.graphData().links.forEach(l=>{
const s=(l.source&&l.source.id)||l.source,t=(l.target&&l.target.id)||l.target;
if(s===n.id)self._nbrs.add(t);else if(t===n.id)self._nbrs.add(s);
});
}
self.container.style.cursor=n?"pointer":"grab";
})
.onNodeClick(n=>{if(window.onGraphNodeClick)window.onGraphNodeClick(n);})
.onNodeDrag(()=>{self._engineOn=true;})
.onNodeDragEnd(n=>{n.fx=null;n.fy=null;self._engineOn=true;self._syncLoop();})
.onBackgroundClick(()=>{self._catFilter=null;})
.minZoom(0.05).maxZoom(3)
.onEngineTick(()=>{self._ticks=(self._ticks||0)+ 1;self._runTicks=(self._runTicks||0)+ 1;})
.onEngineStop(()=>{
self._engineOn=false;
self._rememberLayout();

try{self.graph.cooldownTime(JavisGraph.cooldownFor(""));}catch(e){}
if(self._fitted){self._syncLoop();return;}
self._fitted=true;

if(!self._daKeo)self._fit(500);
self._syncLoop();
});



try{this.graph.d3Force("charge").strength(-70);}catch(e){}
try{const lf=this.graph.d3Force("link");if(lf)lf.distance(26);}catch(e){}
try{this.graph.d3Force("gravity",_centerGravity(0.1));}catch(e){}
this._ngheChuot();
this.resize();
}

this._fitted=false;



this._t0=remembered==="still"?0:(typeof performance !=="undefined"?performance.now():Date.now());
try{this.graph.minZoom(0.05);}catch(e){}
this._physicsFor(nodes.length,remembered);
this.graph.graphData({nodes,links});
this.resize();

if(remembered)this._fit(0);

if(remembered==="still")this._fitted=true;
return data;
}





static warmupFor(count,remembered){
if(remembered)return 0;
return count > 1500?6:(count > 600?12:24);
}
static cooldownFor(remembered){return remembered==="still"?0:(remembered?1500:5000);}

_physicsFor(count,remembered){
if(!this.graph)return;

this._engineOn=true;
this._syncLoop();
const warm=JavisGraph.warmupFor(count,remembered);
if(!remembered)this._ticks=warm;

this._runTicks=0;
this._runStart=(typeof performance !=="undefined"?performance.now():Date.now());
this._runBudget=JavisGraph.cooldownFor(remembered);
try{this.graph.warmupTicks(warm);}catch(e){}
try{this.graph.cooldownTime(JavisGraph.cooldownFor(remembered));}catch(e){}
}


_rememberLayout(){
if(!this.graph||!this._query||this._tlTimer)return false;


const took=(typeof performance !=="undefined"?performance.now():Date.now())-(this._runStart||0);
const budget=this._runBudget||0;
if(budget >=1000&&took >=budget&&took <=budget + 1500){
this._slow=JavisGraph.slowRun(this._runTicks||0,took);
}
try{return _posSave(this._query,this.graph.graphData().nodes,this._ticks||0,this._slow);}catch(e){return false;}
}

static slowRun(ticks,ms){return ms > 0&&(ticks*1000) / ms < POS_SLOW_RATE;}

_drawNode(n,ctx,scale){
if(n.x==null||n.y==null)return;
const t=(typeof performance !=="undefined"?performance.now():Date.now());
const ent=this._t0?Math.min(1,(t - this._t0) / 700):1;
const hovering=this._hoverId !=null;
const isHover=n.id===this._hoverId;
const isNbr=hovering&&this._nbrs.has(n.id);
const catDim=this._catFilter&&n.__cat !==this._catFilter&&!isHover&&!isNbr;
const dim=(hovering&&!isHover&&!isNbr)||catDim;
const breathe=1 + 0.05*Math.sin(t / 650 +(n.__ph||0));




const pulse=this._thinking
?(1 +(0.06 + 0.10*this.level)*Math.sin(t / 420))
:(1 + 0.12*this.level);
let born=1;
if(n.__born){const age=(t - n.__born) / 500;born=age < 1?age:1;if(age >=1)n.__born=0;}
const r=(n.__r||5)*(isHover?1.35:1)*breathe*pulse*(0.4 + 0.6*born);
const alpha=(dim?0.14:1)*ent*(0.4 + 0.6*born);


ctx.globalAlpha=alpha;
const spr=_glowSprite(n.__c||INK.fallback);
const gsz=r*2.4;
ctx.drawImage(spr,n.x - gsz / 2,n.y - gsz / 2,gsz,gsz);

ctx.globalAlpha=Math.min(1,alpha + 0.15);
ctx.beginPath();ctx.arc(n.x,n.y,r*0.5,0,Math.PI*2);
ctx.fillStyle=isHover?INK.hoverCore:(n.__c||INK.fallback);
ctx.fill();
ctx.globalAlpha=1;



const showLabel=isHover;
if(showLabel&&n.label){
const la=(dim?0.16:(isHover?1:0.85))*ent;
const fs=Math.max(9,11 / scale);
ctx.font=`${fs}px -apple-system, Segoe UI, sans-serif`;
ctx.textAlign="center";ctx.textBaseline="top";
const ly=n.y + r + 2;
ctx.globalAlpha=la;
ctx.lineWidth=3 / scale;ctx.strokeStyle=INK.labelHalo;
ctx.strokeText(n.label,n.x,ly);
ctx.fillStyle=INK.labelText;
ctx.fillText(n.label,n.x,ly);
ctx.globalAlpha=1;
}
}




_recolor(){
if(!this.graph)return;
const d=this.graph.graphData();
(d.nodes||[]).forEach(n=>{
if(n.__catIdx !=null)n.__c=CAT_COLORS[n.__catIdx%CAT_COLORS.length];
if(n.color)n.color=n.__c||n.color;
});

try{this.graph.linkColor(this.graph.linkColor());}catch(e){}
this._poke(300);
}








_fitPad(){
const w=this.container?this.container.clientWidth:0;
const h=this.container?this.container.clientHeight:0;
const nho=Math.min(w||800,h||600);
return Math.max(10,Math.min(70,Math.round(nho*0.10)));
}

_fit(ms=400){
if(!this.graph)return;
this._poke(ms + 400);
try{
this.graph.zoomToFit(ms,this._fitPad());


setTimeout(()=>{
try{this.graph.minZoom(Math.min(this.graph.zoom()*0.95,1.2));}catch(e){}
},ms + 100);
}catch(e){}
}




refit(ms=400){
if(!this.graph)return;
this.resize();
try{this.graph.minZoom(0.05);}catch(e){}
this._fit(ms);
}

resize(){
if(!this.graph||!this.container)return;
const p=this.container.parentElement;
const w=this.container.clientWidth||(p?p.clientWidth:800);
const h=this.container.clientHeight||(p?p.clientHeight:600);
if(w&&h)this.graph.width(w).height(h);
this._poke(300);
}










static get AN_HAN_MS(){return 1200;}










_ngheChuot(){
const el=this.container;
if(!el||this._daNgheChuot)return;
this._daNgheChuot=true;
const cham=()=>{if(this._synthetic)return;this._chuotTren=true;this._nhipVe();};
const roi=(e)=>{
this._chuotTren=false;
this._dropHover();
this._nhipVe();
if(e&&e.pointerType==="mouse")this._henVeGiua();
};
el.addEventListener("pointerenter",cham);
el.addEventListener("pointermove",cham);
el.addEventListener("pointerdown",(e)=>{
cham();this._dangCham=true;this._loaiTro=e.pointerType;this._huyVeGiua();
this._diemCham=[e.clientX,e.clientY];
});

el.addEventListener("pointermove",(e)=>{
const d=this._diemCham;
if(this._dangCham&&d&&Math.abs(e.clientX - d[0])+ Math.abs(e.clientY - d[1])> 8)this._daKeo=true;
});
el.addEventListener("pointerleave",roi);


const tha=()=>{if(this._dangCham){this._dangCham=false;this._henVeGiua();}};
if(typeof window.addEventListener==="function"){
window.addEventListener("pointerup",tha);
window.addEventListener("pointercancel",tha);
}
el.addEventListener("wheel",()=>{this._daKeo=true;this._loaiTro="mouse";this._henVeGiua();},{passive:true});
}






_dropHover(){
const el=this.container;
if(this._hoverId==null||!el||typeof el.querySelector !=="function"||typeof PointerEvent !=="function")return;
const canvas=el.querySelector("canvas");
if(!canvas)return;
this._synthetic=true;
try{
canvas.dispatchEvent(new PointerEvent("pointermove",{bubbles:true,clientX:-100000,clientY:-100000,pointerType:"mouse"}));
}catch(e){}
this._synthetic=false;
}








static get VE_GIUA_MS(){return 3000;}

_huyVeGiua(){
if(this._henGiua){clearTimeout(this._henGiua);this._henGiua=null;}
}

_henVeGiua(){
this._huyVeGiua();
if(!this._daKeo)return;
this._henGiua=setTimeout(()=>{
this._henGiua=null;
if(this._dangCham)return;
if(this._chuotTren&&this._loaiTro==="mouse")return;
this._daKeo=false;
this.refit(700);
},JavisGraph.VE_GIUA_MS);
}

_nhipVe(){
const dong=this.level > 0.02||this._thinking||this._hoverId !=null||this._chuotTren;
const gio=(typeof performance !=="undefined"?performance.now():Date.now());
if(dong)this._dongLuc=gio;
const left=JavisGraph.AN_HAN_MS -(gio -(this._dongLuc||0));
const can=dong||left > 0;





if(this._graceTimer){clearTimeout(this._graceTimer);this._graceTimer=null;}
if(can&&!dong){
this._graceTimer=setTimeout(()=>{this._graceTimer=null;this._nhipVe();},left + 20);
if(this._graceTimer&&typeof this._graceTimer.unref==="function")this._graceTimer.unref();
}
if(can===this._veLienTuc)return;
this._veLienTuc=can;
if(this.graph){try{this.graph.autoPauseRedraw(!can);}catch(e){}}
this._syncLoop();
}











_loopNeeded(gio){
return !!(this._veLienTuc||this._engineOn||this._tlTimer||gio <(this._pokeUntil||0));
}
_syncLoop(){
if(!this.graph||this._parked)return;
const gio=(typeof performance !=="undefined"?performance.now():Date.now());
if(this._pokeTimer){clearTimeout(this._pokeTimer);this._pokeTimer=null;}
if(this._loopNeeded(gio)){
if(this._loopOff){this._loopOff=false;try{this.graph.resumeAnimation();}catch(e){}}

if(!this._veLienTuc&&!this._engineOn&&!this._tlTimer){
this._pokeTimer=setTimeout(()=>{this._pokeTimer=null;this._syncLoop();},(this._pokeUntil||0)- gio + 20);
if(this._pokeTimer&&typeof this._pokeTimer.unref==="function")this._pokeTimer.unref();
}
}else if(!this._loopOff){
this._loopOff=true;
try{this.graph.pauseAnimation();}catch(e){}
}
}

_poke(ms){
const gio=(typeof performance !=="undefined"?performance.now():Date.now());
this._pokeUntil=Math.max(this._pokeUntil||0,gio +(ms||300));
this._syncLoop();
}


pause(){
this._parked=true;
if(this.graph){try{this.graph.pauseAnimation();}catch(e){}}
}
wake(){
this._parked=false;
this._loopOff=true;
this._poke(300);
}
resume(){this.wake();}
setThinking(active){this._thinking=!!active;this._nhipVe();}












setLevel(l){
const raw=Math.max(0,Math.min(1,l||0));
const cu=this.level||0;
this.level=cu +(raw - cu)*(raw > cu?0.30:0.06);
this._nhipVe();
}


spotlightCategory(cat){
this._catFilter=cat?String(cat).replace(/^\d+\s*[-_.]\s*/,"").trim().toLowerCase():null;

try{if(this.graph)this.graph.linkColor(this.graph.linkColor());}catch(e){}
this._poke(300);
return this._catFilter;
}

nodeStats(){
const d=this.graph?this.graph.graphData():{nodes:[],links:[]};
return{nodes:d.nodes.length,links:d.links.length};
}







startTimelapse(perNoteMs=160){
if(!this.graph||this._tlTimer)return false;
const d=this.graph.graphData();
if(!d.nodes.length)return false;
this._tlFull={nodes:d.nodes,links:d.links};
const order=[...d.nodes].sort((a,b)=>(a.t||0)-(b.t||0));
order.forEach(n=>{delete n.x;delete n.y;delete n.vx;delete n.vy;n.fx=null;n.fy=null;});
const total=order.length;
const present=new Set();
let i=0;
const self=this;

try{this.graph.warmupTicks(0);}catch(e){}
this.graph.graphData({nodes:[],links:[]});
this._engineOn=true;
this._tlTimer=setInterval(()=>{
const now=(typeof performance !=="undefined"?performance.now():Date.now());
const n=order[i];
present.add(n.id);n.__born=now;
i +=1;
const links=self._tlFull.links.filter(l=>{
const s=(l.source&&l.source.id)||l.source,t=(l.target&&l.target.id)||l.target;
return present.has(s)&&present.has(t);
});
self.graph.graphData({nodes:order.slice(0,i),links});
if(i >=total)self.stopTimelapse();
},perNoteMs);
this._syncLoop();
return true;
}

stopTimelapse(){
if(this._tlTimer){clearInterval(this._tlTimer);this._tlTimer=null;}

if(this._tlFull){
this._physicsFor(this._tlFull.nodes.length,"settle");
this.graph.graphData(this._tlFull);this._tlFull=null;
}
try{window.dispatchEvent(new Event("javis-timelapse-end"));}catch(e){}
}

get timelapseRunning(){return !!this._tlTimer;}

addOrUpdate(node,linkTargets,isNew){
if(!this.graph||!node||!node.id)return{created:false};
const d=this.graph.graphData();
let n=d.nodes.find(x=> x.id===node.id);
if(!n){
n={...node};
this._prep([n]);
n.__born=(typeof performance !=="undefined"?performance.now():Date.now());

const near=(linkTargets||[]).map(tid=> d.nodes.find(x=> x.id===tid)).find(x=> x&&typeof x.x==="number");
if(near&&typeof n.x !=="number"){
const h=_hash(n.id);
n.x=near.x +((h%41)- 20);n.y=near.y +(((h >>> 8)%41)- 20);
}
d.nodes.push(n);
}else{
Object.assign(n,{label:node.label,path:node.path,links:node.links,color:node.color});
this._prep([n]);
}





const coNode=new Set(d.nodes.map(x=> x.id));
(linkTargets||[]).forEach(tid=>{
if(!coNode.has(tid))return;
const dup=d.links.some(l=>{
const s=(l.source&&l.source.id)||l.source,t=(l.target&&l.target.id)||l.target;
return(s===node.id&&t===tid)||(s===tid&&t===node.id);
});
if(!dup)d.links.push({source:node.id,target:tid});
});


this._physicsFor(d.nodes.length,"settle");
this.graph.graphData({nodes:d.nodes,links:d.links});
return{created:!!isNew};
}
}

window.JavisGraph=JavisGraph;

JavisGraph._layoutMemory={load:_posLoad,save:_posSave,apply:_posApply,KEY:POS_KEY,INDEX:POS_INDEX,KEEP:POS_KEEP,HIT:POS_HIT,SETTLED_TICKS:POS_SETTLED_TICKS,SLOW_RATE:POS_SLOW_RATE};
