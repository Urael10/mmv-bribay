// v0.52.x: caché con nombre por compilación (mv-<build>): se conservan la actual y la anterior; el resto se borra.
// Páginas y archivos sueltos (manifiesto, íconos): primero la red, con límite de espera si ya hay copia guardada.
// Archivos de /assets/ (llevan hash en el nombre): caché primero, buscando también en la versión anterior.
// Nunca se guarda como archivo una respuesta HTML (Cloudflare la devuelve cuando falta un archivo).
const C='mv-__BUILD__',ESPERA=5000
self.addEventListener('install',()=>self.skipWaiting())
self.addEventListener('activate',e=>e.waitUntil((async()=>{
const otras=(await caches.keys()).filter(k=>k!==C)
await Promise.all(otras.slice(0,-1).map(k=>caches.delete(k)))
await clients.claim()
})()))
self.addEventListener('fetch',e=>{
const r=e.request,u=new URL(r.url)
if(r.method!=='GET'||u.origin!==self.location.origin||u.pathname.endsWith('version.json'))return
const pag=r.mode==='navigate',nav=pag||!u.pathname.includes('/assets/')
e.respondWith((async()=>{
const c=await caches.open(C)
const m=(await c.match(r))||(await caches.match(r))
if(!nav&&m)return m
try{
const p=fetch(r);p.catch(()=>{})
const n=await(m?Promise.race([p,new Promise((_,x)=>setTimeout(x,ESPERA))]):p)
const tipo=n.headers.get('content-type')||''
if(n.ok&&(pag||!tipo.includes('text/html')))c.put(r,n.clone())
return n
}catch{
return m||(pag?(await c.match('./'))||(await caches.match('./')):undefined)||Response.error()
}
})())})
