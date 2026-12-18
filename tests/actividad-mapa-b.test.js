// B hoja deslizable actividad con mapa (v0.58.0 · entrega 57)
import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {detallePorKm, puntajeRitmo, grosorRitmo} from '../src/domain/rutaEnVivo.js'
import {tramosRitmo, trazoSvg} from '../src/domain/rutas.js'
const leer=f=>fs.readFileSync(f,'utf8')
// ~1,5 km hacia el este, 6 min/km
const segs=[Array.from({length:16},(_,i)=>({lat:-34.9,lon:-56.16+i*0.0011,t:i*36000}))]
test('detalle por km: completo + parcial sin ritmo inventado',()=>{
  const f=detallePorKm(segs)
  assert.equal(f[0].km,1); assert.equal(f[0].parcial,false); assert.ok(f[0].ritmoSegKm>300&&f[0].ritmoSegKm<420)
  assert.equal(f.at(-1).parcial,true); assert.equal(f.at(-1).ritmoSegKm,null); assert.ok(f.at(-1).metros>=50)
  assert.deepEqual(detallePorKm([]),[])
})
test('puntaje/grosor ritmo relativo: rápido alto y grueso, lento bajo y fino',()=>{
  assert.ok(puntajeRitmo(300,360)>50); assert.ok(puntajeRitmo(450,360)<50)
  assert.ok(grosorRitmo(240,360)>grosorRitmo(480,360))
  assert.equal(puntajeRitmo(null,360),null); assert.equal(grosorRitmo(null,null),5)
})
test('tramos con ritmo y trazoSvg los expone',()=>{
  const tr=tramosRitmo(segs,p=>({x:p.lon,y:p.lat}))
  assert.ok(tr.length>=10); assert.ok(tr.every(x=>x.d.startsWith('M')))
  assert.ok(trazoSvg(segs,{ancho:320,alto:220}).tramos.length>=10)
})
test('RutaVisual en ui, reutilizada en motor/conteo/bolsillo, hoja sin tapar',()=>{
  assert.match(leer('src/ui/RutaVisual.jsx'),/export function HojaKm/)
  assert.match(leer('src/ui/RutaVisual.jsx'),/Relativo a tu media/)
  assert.match(leer('src/ui/RutaVisual.jsx'),/Activar mapa/)
  for(const f of ['src/features/actividad/MotorGps.jsx','src/features/actividad/ActividadFisica.jsx','src/features/actividad/VistaBolsillo.jsx'])
    assert.match(leer(f),/RutaVisual/,f)
  assert.match(leer('src/features/actividad/ActividadFisica.jsx'),/segsVivo: activo && usarGps \? segsVivo/)
  assert.match(leer('src/features/actividad/actividad-instrumento.css'),/hoja-km-panel\{max-height:min\(38dvh/)
})
test('Hoy pasa tipo y aterriza en GPS; velocidad secundaria; terminar cancela visible',()=>{
  assert.match(leer('src/features/hoy/PanelInstrumento.jsx'),/onActividad\(tipo\)/)
  assert.match(leer('src/features/hoy/Hoy.jsx'),/tipoGps=\{tipoActividad\}/)
  assert.match(leer('src/features/actividad/MotorGps.jsx'),/tipoInicial/)
  assert.match(leer('src/features/actividad/MotorGps.jsx'),/Velocidad \(secundaria\)/)
  assert.match(leer('src/features/actividad/MotorGps.jsx'),/Soltá para cancelar/)
  assert.match(leer('src/features/actividad/MotorGps.jsx'),/clearTimeout\(cancelTimerRef\.current\)/)
})
test('versión 0.58.0 entrega 57',()=>{
  const pkg=JSON.parse(leer('package.json')); assert.equal(pkg.version,'0.58.0'); assert.equal(pkg.entrega,'57')
})

test('correcciones Gemini B: leyenda siempre, botón 56, barras, parcial, sync',()=>{
  const rv=leer('src/ui/RutaVisual.jsx'), css=leer('src/features/actividad/actividad-instrumento.css')
  // leyenda siempre presente, también sin media; degradé izq rápido→der lento
  assert.match(rv,/Sin media todavía/)
  assert.ok(!/const leyenda = ritmoMedioSegKm > 0 &&/.test(rv))
  assert.match(css,/linear-gradient\(90deg,var\(--valor-100\).*var\(--valor-0\)\)/)
  assert.ok(rv.indexOf('Rápido · grueso')<rv.indexOf('Lento · fino'))
  // activar mapa ≥56px ancho completo
  assert.match(css,/\.ruta-activar-mapa\{min-height:56px;width:100%/)
  // barras de ritmo con valor + etiqueta parcial sin ritmo inventado
  assert.match(rv,/hoja-km-barra/); assert.match(rv,/formatoRitmoVivo\(f\.ritmoSegKm\)/)
  assert.match(rv,/parcial · en curso/); assert.match(rv,/m \/ 1\.000 m/)
  // consentimiento sincronizado: evento cfg misma pestaña + storage otras
  const cm=leer('src/ui/consentimientoMapa.js')
  assert.match(cm,/EVENTO_MAPA/); assert.match(cm,/addEventListener\('storage'/)
  assert.match(rv,/escucharMapaPermitido\(setPermitido\)/); assert.match(rv,/guardarMapaPermitido\(true\)/)
  assert.match(leer('src/features/ajustes/Ajustes.jsx'),/escucharMapaPermitido\(setOn\)/)
})

test('Gemini B 9,19: rotulación barra ancho=duración color=ritmo vs media, guarda mediaKm 0',()=>{
  const rv=leer('src/ui/RutaVisual.jsx'), css=leer('src/features/actividad/actividad-instrumento.css')
  assert.match(rv,/Ancho = duración/); assert.match(rv,/Color = ritmo vs tu media/)
  assert.match(rv,/lima más rápido, rojo más lento/); assert.match(rv,/Km parcial: ancho = avance/)
  assert.match(rv,/Ancho de la barra: duración del km\. Color: ritmo comparado con tu media/)
  assert.match(rv,/más rápido que tu media/); assert.match(rv,/más lento que tu media/)
  // guarda: solo ritmos válidos, media 0/no válida => null, sin color ni división por 0
  assert.match(rv,/Number\.isFinite\(f\.ritmoSegKm\) && f\.ritmoSegKm > 0/)
  assert.match(rv,/const mediaKm = mediaCruda > 0 \? mediaCruda : null/)
  assert.match(rv,/f\.parcial \|\| !mediaKm \? undefined/)
  assert.match(rv,/maxRitmo > 0 && f\.ritmoSegKm > 0/)
  assert.equal(puntajeRitmo(360,0),null); assert.equal(puntajeRitmo(0,360),null)
  assert.match(css,/\.hoja-km-leyenda\{/)
})
