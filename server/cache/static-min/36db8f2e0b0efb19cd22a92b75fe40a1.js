















const KHO="javis-khung-v1";
const tam=(s)=> s===502||s===503||s===504||(s >=520&&s <=530);

function khoaKhung(req){
if(req.method !=="GET")return "";
const u=new URL(req.url);
if(u.origin !==self.location.origin)return "";
if(req.mode==="navigate"&&u.pathname==="/")return u.origin + "/";
if(/^\/static\/i18n\/[a-z]{2,3}\.json$/.test(u.pathname))return u.origin + u.pathname;
return "";
}

self.addEventListener("install",(e)=> self.skipWaiting());
self.addEventListener("activate",(e)=> e.waitUntil((async()=>{

for(const k of await caches.keys())if(k.indexOf("javis-khung-")===0&&k !==KHO)await caches.delete(k);
await self.clients.claim();
})()));

self.addEventListener("fetch",(event)=>{
const khoa=khoaKhung(event.request);
if(!khoa)return;
event.respondWith((async()=>{
try{
const r=await fetch(event.request);
if(r.ok&&!r.redirected){
const kho=await caches.open(KHO);
await kho.put(khoa,r.clone()).catch(()=>{});
return r;
}
if(tam(r.status)){const cu=await caches.match(khoa);if(cu)return cu;}
return r;
}catch(loi){
const cu=await caches.match(khoa);
if(cu)return cu;
throw loi;
}
})());
});

self.addEventListener("push",(event)=>{
let d={};
try{d=event.data?event.data.json():{};}catch(e){d={body:(event.data&&event.data.text())||""};}
const title=d.title||"Javis";
const opts={
body:d.body||"",
icon:"/static/icon-192.png",
badge:"/static/icon-192.png",


tag:d.tag||"javis",
data:{url:d.url||"/"},
renotify:true,
};
event.waitUntil((async()=>{


if(d.quiet_if_visible){
const list=await self.clients.matchAll({type:"window",includeUncontrolled:true});
if(list.some((c)=> c.visibilityState==="visible"&&c.focused))return;
}
await self.registration.showNotification(title,opts);
})());
});

self.addEventListener("notificationclick",(event)=>{
event.notification.close();
const url=(event.notification.data&&event.notification.data.url)||"/";
event.waitUntil((async()=>{
const list=await self.clients.matchAll({type:"window",includeUncontrolled:true});



for(const c of list){
if(c.url&&new URL(c.url).origin===self.location.origin){
try{c.postMessage({type:"javis-open-inbox",url:url});}catch(e){}
return c.focus();
}
}
return self.clients.openWindow(url);
})());
});
