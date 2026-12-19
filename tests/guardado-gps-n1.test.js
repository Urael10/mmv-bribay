// Guardado GPS N1 (2026-12-19): nunca perder el recorrido. Auditoría
// Claude pieza C: guardar con duración>0 y ≥1 punto crudo aunque 0 aptos.
import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import {calcularMotorGps, TIPOS_GPS} from '../src/domain/motorGps.js'
import {puedeGuardarGps} from '../src/domain/instrumento.js'
import {compactarCrudos, etiquetaRuta, filaRutaMotor, ritmoSegKm, resumenRutas} from '../src/domain/rutas.js'

const mem = {}
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v) }, removeItem: k => { delete mem[k] }}
})

// Salida en bici a 20 km/h con precisión ±40 m sostenida: 0 puntos aptos.
const salidaSinAptos = () => {
  const t0 = 1766000000000
  return Array.from({length: 61}, (_, i) => ({
    latitude: -34.75 + i * 0.00005,
    longitude: -55.95,
    time: t0 + i * 1000,
    accuracy: 40
  }))
}

test('0 puntos aptos (±40 m): guardado habilitado y fila marcada, sin perder traza', () => {
  const pts = salidaSinAptos()
  const calc = calcularMotorGps(pts, 'bicicleta', {inicioMs: pts[0].time, finMs: pts.at(-1).time})
  assert.equal(calc.sinSenalConfiable, true)
  assert.equal(calc.distanciaMedidaM, 0)
  assert.equal(puedeGuardarGps({duracionSeg: calc.tiempoTotalSeg, puntosCrudos: pts.length}), true)
  const fila = filaRutaMotor({id: 'salida-1', fecha: '2026-12-19', tipo: 'bicicleta', calc, puntos: pts})
  assert.ok(fila)
  assert.equal(fila.sinMedicionConfiable, true)
  assert.equal(fila.distM, 0)
  assert.equal(fila.ritmo, null) // sin división por cero
  assert.equal(fila.puntosCrudos.length, 61)
  assert.deepEqual(fila.puntosCrudos[0], [0, -34.75, -55.95, 40])
  assert.match(etiquetaRuta(fila), /sin medición confiable/)
})

test('sin duración o sin traza no hay fila; etiqueta honesta medida/estimada y fila vieja', () => {
  const pts = salidaSinAptos()
  const calc = calcularMotorGps(pts, 'bicicleta', {inicioMs: pts[0].time, finMs: pts.at(-1).time})
  assert.equal(filaRutaMotor({fecha: '2026-12-19', tipo: 'bicicleta', calc: {...calc, tiempoTotalSeg: 0}, puntos: pts}), null)
  assert.equal(filaRutaMotor({fecha: '2026-12-19', tipo: 'bicicleta', calc, puntos: []}), null)
  assert.equal(etiquetaRuta({distM: 4820, distanciaEstimadaM: 300}), '4,82 km medidos · +0,30 km estimados')
  assert.equal(etiquetaRuta({distM: 4820}), '4,82 km') // fila vieja sin campos nuevos
  assert.equal(ritmoSegKm(0, 600), null)
  const r = resumenRutas([{fecha: '2026-12-19', distM: 0, seg: 600}, {fecha: '2026-12-18', distM: 5000, seg: 1500}])
  assert.ok(Number.isFinite(r.km) && Number.isFinite(r.seg))
})

test('bicicleta TmaxSeg 10: cadencia 6 s a 20 km/h mide, no cae a 0', () => {
  assert.equal(TIPOS_GPS.bicicleta.TmaxSeg, 10)
  const t0 = 1766000000000
  // 20 km/h = 5,56 m/s; 6 s entre puntos ≈ 33,3 m ≈ 0,0003° de latitud.
  const pts = Array.from({length: 31}, (_, i) => ({
    latitude: -34.75 + i * 0.0003, longitude: -55.95, time: t0 + i * 6000, accuracy: 5
  }))
  const calc = calcularMotorGps(pts, 'bicicleta', {inicioMs: t0, finMs: pts.at(-1).time})
  assert.ok(calc.distanciaMedidaM > 900, `medida ${calc.distanciaMedidaM}`)
})

test('backup ida y vuelta conserva puntosCrudos, sinMedicionConfiable y distanciaEstimadaM', async () => {
  const {db, TABLAS} = await import('../src/data/db.js')
  const {armarBackup, restaurar} = await import('../src/data/backup.js')
  await db.open()
  for (const t of TABLAS) await db[t].clear()
  const pts = salidaSinAptos()
  const calc = calcularMotorGps(pts, 'bicicleta', {inicioMs: pts[0].time, finMs: pts.at(-1).time})
  const fila = filaRutaMotor({id: 'salida-backup', fecha: '2026-12-19', tipo: 'bicicleta', calc, puntos: pts})
  await db.rutas.put(fila)
  const txt = JSON.stringify(await armarBackup())
  for (const t of TABLAS) await db[t].clear()
  await restaurar(JSON.parse(txt))
  const [vuelta] = await db.rutas.toArray()
  assert.equal(vuelta.sinMedicionConfiable, true)
  assert.equal(vuelta.distanciaEstimadaM, fila.distanciaEstimadaM)
  assert.deepEqual(vuelta.puntosCrudos, fila.puntosCrudos)
  assert.equal(db.verno, 12) // sin subir versión Dexie
})
