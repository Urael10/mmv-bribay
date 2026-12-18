// Ruta en vivo y faltantes del pedido (v0.55.0 · entrega 54): matriz R1-R7
// del informe. R5 hexágonos CERRADO descartado por Cooper (2026-12-17,
// «Se ven muy simples»): test de ausencia/declaración.
// R7 pantalla apagada: aceptación larga abierta, sin test que la cierre.
import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, readdirSync} from 'node:fs'
import {
  metricasEnVivo,
  compararSalida,
  formatoRitmoVivo,
  formatoVelocidadViva,
  HOLD_MS,
  debeTerminarHold,
  progresoHold
} from '../src/domain/rutaEnVivo.js'
import {controlesGps} from '../src/domain/instrumento.js'

const leer = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8')
const motor = leer('src/features/actividad/MotorGps.jsx')
const rutaVisual = leer('src/ui/RutaVisual.jsx')

// Puntos hacia el norte: 0,00001° de latitud ≈ 1,11 m.
const M_POR_1E5 = 1.1119
function tramo(pasos) {
  // pasos: [{dtSeg, distM}] desde t=0
  const pts = [{lat: -34.8, lon: -56.16, t: 0}]
  let t = 0,
    lat = -34.8
  for (const p of pasos) {
    t += p.dtSeg * 1000
    lat += (p.distM / M_POR_1E5) * 1e-5
    pts.push({lat, lon: -56.16, t})
  }
  return pts
}

test('R2 dominio: ritmo Y velocidad, actual de ventana 30 s ≠ media', () => {
  // 30 s a 1 m/s y después 30 s a 3 m/s; total 120 m en 60 s de movimiento.
  const segs = [
    tramo([
      ...Array.from({length: 6}, () => ({dtSeg: 5, distM: 5})),
      ...Array.from({length: 6}, () => ({dtSeg: 5, distM: 15}))
    ])
  ]
  const m = metricasEnVivo({segs, distanciaMedidaM: 120, tiempoMovimientoSeg: 60})
  assert.equal(m.ritmoMedioSegKm, 500) // 60 s / 0,12 km
  assert.equal(m.velocidadMediaKmh, 7.2)
  assert.ok(Math.abs(m.ritmoActualSegKm - 333) <= 2, `actual ${m.ritmoActualSegKm}`)
  assert.ok(Math.abs(m.velocidadActualKmh - 10.8) <= 0.1, `actual ${m.velocidadActualKmh}`)
  assert.notEqual(m.ritmoActualSegKm, m.ritmoMedioSegKm)
  assert.equal(formatoRitmoVivo(330), '5:30 min/km')
  assert.equal(formatoVelocidadViva(10.85), '10,9 km/h')
})

test('R2 dominio: sin ventana suficiente actual null (calculando); en pausa tampoco', () => {
  const corto = [tramo([{dtSeg: 5, distM: 20}])] // 5 s < 10 s
  assert.equal(metricasEnVivo({segs: corto, distanciaMedidaM: 20, tiempoMovimientoSeg: 5}).ritmoActualSegKm, null)
  const quieto = [tramo(Array.from({length: 6}, () => ({dtSeg: 5, distM: 1})))] // 6 m < 10 m
  assert.equal(metricasEnVivo({segs: quieto, distanciaMedidaM: 6, tiempoMovimientoSeg: 30}).velocidadActualKmh, null)
  const bueno = [tramo(Array.from({length: 6}, () => ({dtSeg: 5, distM: 15})))]
  const pausa = metricasEnVivo({segs: bueno, distanciaMedidaM: 90, tiempoMovimientoSeg: 30, enPausa: true})
  assert.equal(pausa.ritmoActualSegKm, null)
  assert.ok(pausa.ritmoMedioSegKm > 0 && pausa.velocidadMediaKmh > 0) // media sigue, ambos tipos
  assert.deepEqual(metricasEnVivo({}), {
    ritmoActualSegKm: null,
    velocidadActualKmh: null,
    ritmoMedioSegKm: null,
    velocidadMediaKmh: null
  })
  assert.equal(formatoRitmoVivo(null), null)
  assert.equal(formatoVelocidadViva(0), null)
})

test('R1 render/fuente: ruta en vivo sobre calc.segs, mapa con consentimiento o trazo con aviso', () => {
  assert.match(rutaVisual, /import MapaOsm from '\.\/MapaOsm'/)
  assert.match(rutaVisual, /import TrazoSvg from '\.\/TrazoSvg'/)
  assert.match(rutaVisual, /leerMapaPermitido/)
  assert.match(leer('src/ui/consentimientoMapa.js'), /CLAVE_MAPA.*=== '1'/)
  assert.match(motor, /<RutaVisual segs=\{calc\.segs\} enVivo ritmoMedioSegKm=/)
  assert.match(rutaVisual, /Esperando señal GPS… la ruta aparece acá con el primer punto/)
  assert.match(rutaVisual, /Trazo sin mapa: se guarda igual/)
  assert.match(rutaVisual, /Sin conexión el trazo sigue igual/)
  assert.match(rutaVisual, /enVivo \? 'El punto lleno es tu posición actual\.' : 'El punto lleno es el final de la ruta\.'/)
  assert.match(motor, /<RutaVisual segs=\{resumen\.segs\} ritmoMedioSegKm=/) // resumen sin enVivo
  // La ruta en vivo va dentro del bloque de sesión abierta (activa/pausada).
  assert.ok(motor.indexOf('abierta && calc') < motor.indexOf('Ruta en vivo: el punto lleno'))
})

test('R2 render/fuente: cuatro celdas rotuladas junto a Tiempo, calculando sin dato', () => {
  for (const rotulo of ['Tiempo', 'Ritmo actual', 'Ritmo medio'])
    assert.match(motor, new RegExp(`gps-rotulo">${rotulo}<`))
  assert.match(motor, /<DatoVivo texto=\{formatoRitmoVivo\(metricas\.ritmoActualSegKm\)\} \/>/)
  assert.match(motor, /Velocidad \(secundaria\): \{formatoVelocidadViva\(metricas\.velocidadActualKmh\)/)
  // I6 · unidad en small y calculando sin unidad
  assert.match(motor, /<small>\{texto\.slice\(corte \+ 1\)\}<\/small>/)
  assert.match(motor, /if \(!texto\) return <div className="gps-dato">calculando<\/div>/)
  assert.doesNotMatch(motor, /sesion\.tipo === 'bicicleta' \? 'Velocidad' : 'Ritmo'/) // ya no excluyente
})

test('R3 dominio+fuente: hold 1200 ms, toque corto no, solo en pausa, hoja intacta', () => {
  assert.equal(HOLD_MS, 1200)
  assert.equal(debeTerminarHold(1199), false)
  assert.equal(debeTerminarHold(1200), true)
  assert.equal(progresoHold(600), 0.5)
  assert.equal(progresoHold(99999), 1)
  assert.equal(controlesGps('activa').terminar, false)
  assert.equal(controlesGps('pausada').terminar, true)
  assert.match(motor, /onPointerDown/)
  assert.match(motor, /onPointerUp=\{soltar\}/)
  assert.match(motor, /onPointerLeave=\{soltar\}/)
  assert.match(motor, /onPointerCancel=\{soltar\}/)
  assert.match(motor, /e\.key === 'Enter' \|\| e\.key === ' '\) && !e\.repeat/)
  assert.match(motor, /aria-describedby=\{`gps-hold-hint/)
  assert.match(motor, /id="gps-hold-hint"/)
  assert.match(motor, /Cancelado · mantené 1,2 s para terminar/)
  assert.match(motor, /gps-hold-relleno/)
  assert.match(leer('src/features/actividad/actividad-instrumento.css'), /\.gps-hold \{[^}]*min-height: 56px/)
  // La hoja de recuperación es otro flujo: sigue con toque simple.
  assert.match(motor, /Guardar lo registrado/)
  assert.doesNotMatch(motor, /onClick=\{terminar\}>\s*Terminar y guardar/)
})

test('R4 dominio: comparación últimas 5 mismo tipo, excluye la recién guardada', () => {
  const rutas = [
    {id: 'nueva', tipo: 'caminata', distM: 1000, seg: 300, ritmo: 300, inicio: 7000},
    {id: 6, tipo: 'caminata', distM: 1000, seg: 360, ritmo: 360, inicio: 6000},
    {id: 5, tipo: 'bicicleta', distM: 5000, seg: 900, ritmo: 180, inicio: 5500}, // otro tipo: fuera
    {id: 4, tipo: 'caminata', distM: 2000, seg: 660, inicio: 4000}, // sin ritmo: 330 de dist/seg
    {id: 3, tipo: 'caminata', distM: 1000, seg: 330, ritmo: 330, inicio: 3000},
    {id: 2, tipo: 'caminata', distM: 1000, seg: 330, ritmo: 330, inicio: 2000},
    {id: 1, tipo: 'caminata', distM: 1000, seg: 330, ritmo: 330, inicio: 1000},
    {id: 0, tipo: 'caminata', distM: 1000, seg: 600, ritmo: 600, inicio: 500} // sexta: fuera del promedio
  ]
  const c = compararSalida({tipo: 'caminata', ritmoMedioSegKm: 315, rutas, excluirId: 'nueva'})
  assert.equal(c.n, 5)
  assert.equal(c.promedioSegKm, 336) // (360+330+330+330+330)/5
  assert.match(c.texto, /^Tu promedio \(5 caminatas\): 5:36 min\/km · hoy 5:15$/)
  assert.equal(compararSalida({tipo: 'caminata', ritmoMedioSegKm: 315, rutas: [], excluirId: null}), null)
  assert.equal(compararSalida({tipo: 'bicicleta', ritmoMedioSegKm: null, rutas}), null)
})

test('R4 render/fuente: resumen conserva segs, mapa/trazo y comparación con catch', () => {
  assert.ok(motor.indexOf('const fotoPrevia =') < motor.indexOf('motor.finalizar()')) // foto antes de refrescar
  assert.match(motor, /segs: c\.segs/)
  assert.match(motor, /<RutaVisual segs=\{resumen\.segs\}/)
  assert.match(motor, /ritmo medio \$\{resumen\.ritmoMedio\}/)
  assert.match(motor, /velocidad media \$\{resumen\.velocidadMedia\}/)
  assert.match(motor, /agregadosComparacionRuta\(foto\.tipo\)/)
  assert.doesNotMatch(motor, /db\.rutas/) // I5: sin cargar puntos
  assert.match(motor, /excluirId: foto\.id/)
  assert.match(motor, /No se pudo leer el historial para comparar; el resumen quedó igual/)
  assert.match(motor, /resumen\.comparacion\.texto/)
})

test('R5 CERRADO descartado por Cooper: hexágonos ausentes de la app', () => {
  const progreso = leer('src/features/progreso/ProgresoInstrumento.jsx')
  assert.doesNotMatch(progreso, /radar|<polygon|hex[aá]gono\w*\s*\(/i) // solo queda la mención en comentario
  const src = readdirSync(new URL('../src', import.meta.url), {recursive: true})
    .filter(f => /\.(jsx?|css)$/.test(f))
    .map(f => leer('src/' + f))
    .join('\n')
  assert.doesNotMatch(src, /<polygon|radarHex|Hexagono/i)
})

test('R6 acceso rápido caminata/bici en Hoy, orden personalizable (propuesta 9,5)', () => {
  const panel = leer('src/features/hoy/PanelInstrumento.jsx')
  assert.match(panel, /ordenAccesosHoy\(cfg\('orden_hoy'\)\)/)
  assert.match(panel, /inst-acceso ' \+ \(i === 0 \? 'main' : 'sec'\)/)
  assert.match(panel, /'Caminata'/)
  assert.match(panel, /'Bicicleta'/)
})

test('versión 0.58.0 entrega 57 en package y lock', () => {
  const pkg = JSON.parse(leer('package.json')),
    lock = JSON.parse(leer('package-lock.json'))
  assert.equal(pkg.version, '0.58.0')
  assert.equal(pkg.entrega, '57')
  assert.equal(lock.version, '0.58.0')
  assert.equal(lock.packages[''].version, '0.58.0')
})

// ---------- Correcciones auditoría agy ciega 6,0 (B1/B2/I1-I6/M1-M4) ----------
test('B1 dominio: último punto >30 s viejo actual null; dt decae con el reloj; desfase', () => {
  const segs = [tramo(Array.from({length: 6}, () => ({dtSeg: 5, distM: 15})))] // 90 m en 30 s, tFin=30000
  const base = {segs, distanciaMedidaM: 90, tiempoMovimientoSeg: 30}
  const fresco = metricasEnVivo({...base, ahoraMs: 30000})
  assert.ok(Math.abs(fresco.velocidadActualKmh - 10.8) <= 0.1)
  const decaido = metricasEnVivo({...base, ahoraMs: 45000}) // 15 s sin puntos: dt 45
  assert.ok(decaido.velocidadActualKmh < fresco.velocidadActualKmh, `${decaido.velocidadActualKmh} < ${fresco.velocidadActualKmh}`)
  assert.ok(Math.abs(decaido.velocidadActualKmh - 7.2) <= 0.1)
  assert.equal(metricasEnVivo({...base, ahoraMs: 60000}).ritmoActualSegKm != null, true) // justo 30 s: sigue
  const viejo = metricasEnVivo({...base, ahoraMs: 60001}) // >30 s: null, no congelado
  assert.equal(viejo.ritmoActualSegKm, null)
  assert.equal(viejo.velocidadActualKmh, null)
  assert.ok(viejo.ritmoMedioSegKm > 0) // la media no se cae
  // desfaseMs = sesión − punto: ahora de sesión 130000 con desfase 100000 = punto 30000.
  assert.ok(Math.abs(metricasEnVivo({...base, ahoraMs: 130000, desfaseMs: 100000}).velocidadActualKmh - 10.8) <= 0.1)
  assert.equal(metricasEnVivo({...base, ahoraMs: 130000, desfaseMs: 0}).ritmoActualSegKm, null)
  // MotorGps pasa reloj y desfase de la sesión.
  assert.match(motor, /ahoraMs: Date\.now\(\),\s*desfaseMs: sesion\?\.desfaseMs \|\| 0/)
})

test('B2 fuente: alternativa 2 pasos sin hold, capture, mouse!=0, disabled limpia, status desde inicio', () => {
  assert.match(motor, /Terminar sin mantener apretado/)
  assert.match(motor, /aria-expanded=\{confirmando\}/)
  assert.match(motor, /id="gps-confirmar-terminar"/)
  assert.match(motor, />\s*Confirmar\s*</)
  assert.match(motor, /devolverFocoRef\.current = true\s*setConfirmando\(false\)/) // M1: cancelar devuelve el foco
  assert.match(motor, />\s*Cancelar\s*</)
  assert.match(motor, /setPointerCapture\(e\.pointerId\)/)
  assert.match(motor, /e\.pointerType === 'mouse' && e\.button !== 0/)
  assert.match(motor, /if \(disabled\) \{\s*limpiar\(\)\s*setProgreso\(0\)\s*setConfirmando\(false\)/)
  assert.match(motor, /id="gps-hold-hint" className="mu gps-nota" role="status"/)
  assert.doesNotMatch(motor, /role=\{avisoCorto/)
})

test('I1 fuente MapaOsm: key sin left y fallas por conjunto reiniciadas', () => {
  const mapa = leer('src/ui/MapaOsm.jsx')
  assert.match(mapa, /key=\{`\$\{s\.z\}\/\$\{s\.x\}\/\$\{s\.y\}`\}/)
  assert.doesNotMatch(mapa, /key=\{[^}]*s\.left/)
  assert.match(mapa, /const conjunto = v\.teselas\.map/)
  assert.match(mapa, /fallas\.conjunto === conjunto \? fallas\.claves\.size : 0/)
  assert.match(mapa, /nFallas >= v\.teselas\.length/)
})

test('I3/I4/I6/M4 CSS: estructural sin .gps-inst, premium sin 56, clamp menor, sin animación vivo', () => {
  const css = leer('src/features/actividad/actividad-instrumento.css')
  for (const sel of ['.gps-ruta {', '.gps-ruta-vacia {', '.gps-celda-ancha {', '.gps-hold {', '.gps-hold-relleno {', '.gps-confirmar-acciones {'])
    assert.ok(css.includes('\n' + sel), sel)
  assert.doesNotMatch(css, /\.gps-inst \.gps-(ruta|hold|celda|trazo)/)
  assert.match(css, /\.gps-dato \{ font-size: clamp\(15px, 4\.7vw, 25px\);[^}]*overflow-wrap: break-word/) // I1 agy 8,5
  assert.match(css, /\.gps-dato small/)
  assert.match(css, /\.gps-trazo-vivo \.trazo-linea \{ animation: none; \}/)
  const premium = leer('src/premium.css')
  assert.doesNotMatch(premium, /\.gps-hold \{ min-height: 56px/)
  assert.match(premium, /\.hoy \.gps-inst \.gps-terminar \{[^}]*min-height: 64px|\.hoy \.gps-inst \.gps-pausar, \.hoy \.gps-inst \.gps-terminar \{\s*min-height: 64px/)
  assert.match(premium, /\.gps-dato \{ font-size: clamp\(15px, 4\.7vw, 25px\);[^}]*overflow-wrap: break-word/) // I1 agy 8,5
  assert.match(premium, /@media \(max-width: 360px\) \{ \.hoy \.gps-inst \.gps-fila > div \{ padding: 10px; \} \}/) // I1 celda 10px
})

test('I5 fuente: ocupado hasta comparación, foto desde calc guardado, agregados sin puntos', () => {
  assert.match(motor, /mantenerOcupado: true/)
  assert.match(motor, /if \(!mantenerOcupado\) setOcupado\(false\)/)
  assert.match(motor, /ultimoGuardadoRef\.current = \{id, calc, rutaGuardada: !!fila\}/)
  assert.match(motor, /const foto = guardado \? armarFoto\(guardado\.calc\) : fotoPrevia/)
  assert.match(leer('src/data/rutas.js'), /export async function agregadosComparacionRuta/)
})

test('I5 datos: agregadosComparacionRuta proyecta sin puntos y filtra por tipo', async () => {
  const {db} = await import('../src/data/db.js')
  const {agregadosComparacionRuta} = await import('../src/data/rutas.js')
  await db.open()
  await db.rutas.clear()
  await db.rutas.bulkAdd([
    {id: 'a', fecha: '2026-12-17', tipo: 'caminata', inicio: 1000, distM: 1000, seg: 330, ritmo: 330, puntos: [[0, 0, 0]]},
    {id: 'b', fecha: '2026-12-17', tipo: 'bicicleta', inicio: 2000, distM: 5000, seg: 900, ritmo: 180, puntos: [[0, 0, 0]]}
  ])
  const ag = await agregadosComparacionRuta('caminata')
  assert.equal(ag.length, 1)
  assert.deepEqual(Object.keys(ag[0]).sort(), ['distM', 'id', 'inicio', 'ritmo', 'seg', 'tipo'])
  assert.equal(ag[0].puntos, undefined)
})

test('I6/M1 fuente resumen: region+status en encabezado, primera salida solo si rutaGuardada', () => {
  assert.match(motor, /className="gps-hoja" role="region" aria-label="Resumen de la salida"/)
  assert.match(motor, /<b role="status">Resumen/)
  assert.match(motor, /let rutaGuardada = !!guardado\?\.rutaGuardada/) // M3: puede resolverse desde el historial
  assert.match(motor, /resumen\.rutaGuardada && resumen\.ritmoMedio \?/)
})

test('M3 dominio: desempate UUID string estable y promedio con piso', () => {
  const rutas = [
    {id: 'uuid-b', tipo: 'caminata', distM: 1000, seg: 301, ritmo: 301, inicio: 5000},
    {id: 'uuid-a', tipo: 'caminata', distM: 1000, seg: 300, ritmo: 300, inicio: 5000},
    {id: 'uuid-c', tipo: 'caminata', distM: 1000, seg: 999, ritmo: 999, inicio: 5000}
  ]
  // Mismo inicio: orden descendente por id string (c, b, a); top-5 toma los 3,
  // promedio (999+301+300)/3 = 533,33 -> piso 533 (round daría 533 también);
  // caso piso real: (301+300)/2 = 300,5 -> 300, no 301.
  const c = compararSalida({tipo: 'caminata', ritmoMedioSegKm: 300, rutas: rutas.slice(0, 2)})
  assert.equal(c.promedioSegKm, 300)
  const todas = compararSalida({tipo: 'caminata', ritmoMedioSegKm: 300, rutas})
  assert.equal(todas.n, 3)
  assert.ok(Number.isFinite(todas.promedioSegKm))
})

// ---------- Correcciones auditoría agy 8,5 (I1/M1-M4 resto) ----------
test('M4 dominio: piso de media 50 m, debajo calculando y actual intacto', () => {
  const bueno = [tramo(Array.from({length: 6}, () => ({dtSeg: 5, distM: 15})))] // ventana actual 90 m
  const bajo = metricasEnVivo({segs: bueno, distanciaMedidaM: 49, tiempoMovimientoSeg: 30})
  assert.equal(bajo.ritmoMedioSegKm, null)
  assert.equal(bajo.velocidadMediaKmh, null)
  assert.ok(bajo.ritmoActualSegKm > 0 && bajo.velocidadActualKmh > 0) // el piso es solo de la media
  assert.equal(metricasEnVivo({segs: bueno, distanciaMedidaM: 49.9, tiempoMovimientoSeg: 30}).ritmoMedioSegKm, null)
  const justo = metricasEnVivo({segs: bueno, distanciaMedidaM: 50, tiempoMovimientoSeg: 30})
  assert.equal(justo.ritmoMedioSegKm, 600) // 30 s / 0,05 km
  assert.equal(justo.velocidadMediaKmh, 6)
  assert.match(leer('src/domain/rutaEnVivo.js'), /MIN_DIST_MEDIA_M = 50/)
})

test('M1 fuente: foco a Confirmar al abrir, vuelta al disparador al cancelar, sin aria-controls colgante', () => {
  assert.match(motor, /ref=\{disparadorRef\}/)
  assert.match(motor, /ref=\{confirmarRef\}/)
  assert.match(motor, /if \(confirmando\) confirmarRef\.current\?\.focus\(\)/)
  assert.match(motor, /else if \(devolverFocoRef\.current\) \{\s*devolverFocoRef\.current = false\s*disparadorRef\.current\?\.focus\(\)/)
  assert.match(motor, /devolverFocoRef\.current = true\s*setConfirmando\(false\)/)
  // El panel no está montado mientras el disparador se ve: nada de aria-controls a un id ausente.
  assert.doesNotMatch(motor, /aria-controls="gps-confirmar-terminar"/)
  assert.match(motor, /id="gps-confirmar-terminar"/)
})

test('M2 CSS: hoja/pausar/terminar sin prefijo .gps-inst en actividad-instrumento.css', () => {
  const css = leer('src/features/actividad/actividad-instrumento.css')
  for (const sel of ['.gps-pausar, .gps-terminar {', '.gps-hoja {', '.gps-hoja button {'])
    assert.ok(css.includes('\n' + sel), sel)
  assert.doesNotMatch(css, /\.gps-inst \.gps-(hoja|pausar|terminar) \{/)
  assert.doesNotMatch(css, /\.gps-inst \.gps-hoja button/)
})

test('M3 fuente: rutaGuardada de recuperación sale del historial si no se guardó en la llamada', () => {
  assert.match(motor, /let rutaGuardada = !!guardado\?\.rutaGuardada/)
  assert.match(motor, /if \(!guardado\) rutaGuardada = agregados\.some\(a => a\.id === foto\.id\)/)
  // Se resuelve con los agregados ya leídos y antes de armar el resumen.
  assert.ok(motor.indexOf('agregados.some') < motor.indexOf('setResumen({...foto, rutaGuardada'))
  assert.ok(motor.indexOf('agregadosComparacionRuta(foto.tipo)') < motor.indexOf('agregados.some'))
})
