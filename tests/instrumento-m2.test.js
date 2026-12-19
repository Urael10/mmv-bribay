import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {MOTOR_CONGELADO} from '../src/domain/motorCongelado.js'
import {
  flagInstrumentoGps, controlesGps, puedeGuardarGps, senalHonesta,
  checkpointGps, checkpointVencido, recuperacionGps, swDebeEsperar, CHECKPOINT_MS
} from '../src/domain/instrumento.js'
import {calcularMotorGps} from '../src/domain/motorGps.js'

test('M2 guarda motor congelado: rutas y hashes intactos', () => {
  assert.equal(MOTOR_CONGELADO.length, 4)
  for (const {ruta, sha256} of MOTOR_CONGELADO) {
    const h = createHash('sha256').update(readFileSync(new URL('../' + ruta, import.meta.url))).digest('hex')
    assert.equal(h, sha256, ruta)
  }
  const ui = readFileSync(new URL('../src/features/actividad/MotorGps.jsx', import.meta.url), 'utf8')
  // La UI solo consume la API pública; no importa internos del motor.
  assert.match(ui, /crearMotorGps/)
  assert.doesNotMatch(ui, /motorGps\.js'.*(interno|Interno)/)
})

test('M2 caracterización del motor con traza fija', () => {
  const LAT0 = -34.8, GRADO_M = 111195.08
  const pts = []
  for (let t = 0; t <= 60; t++)
    pts.push({id: t + 1, lat: LAT0 + (t * 1.4) / GRADO_M, lon: -56.0, time: t * 1000, accuracy: 4})
  const c = calcularMotorGps(pts, 'caminata', {inicioMs: 0, finMs: 60000})
  assert.ok(Math.abs(c.distanciaMedidaM - 84) < 3, `distancia ${c.distanciaMedidaM}`)
  assert.equal(c.distanciaEstimadaM, 0)
  assert.equal(c.sinSenalConfiable, false)
})

test('M2 flag, controles y guardar con regla N1', () => {
  assert.equal(flagInstrumentoGps(null), true)
  assert.equal(flagInstrumentoGps('0'), false)
  assert.deepEqual(controlesGps('activa'), {pausar: true, reanudar: false, terminar: false, descartar: false})
  assert.deepEqual(controlesGps('pausada'), {pausar: false, reanudar: true, terminar: true, descartar: true})
  // Regla N1: duración + traza cruda, sin umbral de metros.
  assert.equal(puedeGuardarGps({duracionSeg: 0, puntosCrudos: 10}), false)
  assert.equal(puedeGuardarGps({duracionSeg: 60, puntosCrudos: 0}), false)
  assert.equal(puedeGuardarGps({duracionSeg: 60, puntosCrudos: 1}), true)
})

test('M2 GPS honesto: sin señal, punteado, sin promesas ni coordenadas', () => {
  assert.match(senalHonesta({sinSenalConfiable: true}).texto, /Sin señal/)
  const h = senalHonesta({estimadaM: 120})
  assert.equal(h.punteado, true)
  assert.match(h.texto, /punteado/)
  assert.doesNotMatch(h.texto, /complet|lat|lon|rumbo/i)
})

test('M2 checkpoint ≤15 s y matriz de recuperación', () => {
  const cp = checkpointGps({sesion: {id: 's1', tipo: 'caminata', estado: 'activa'}, puntos: 10, distM: 100, ahora: 1000})
  assert.equal(cp.sesionId, 's1')
  assert.equal(checkpointVencido(cp, 1000 + CHECKPOINT_MS), false)
  assert.equal(checkpointVencido(cp, 1001 + CHECKPOINT_MS), true)
  assert.equal(checkpointGps({sesion: {id: 's', estado: 'finalizada'}}), null)
  // Matriz: swipe/kill/batería/reinicio/segundo plano → hoja Recuperar/Guardar/Descartar
  assert.deepEqual(recuperacionGps({haySesion: true, servicioVivo: false, estado: 'activa'}).opciones, ['recuperar', 'guardar', 'descartar'])
  // Pausa + cierre
  assert.equal(recuperacionGps({haySesion: true, servicioVivo: false, estado: 'pausada'}).hoja, true)
  // Servicio vivo (segundo plano largo, sin señal): no interrumpir
  assert.equal(recuperacionGps({haySesion: true, servicioVivo: true, estado: 'activa'}).hoja, false)
  // Finalizando / iniciando vencido / huérfano / sin sesión
  assert.deepEqual(recuperacionGps({haySesion: true, estado: 'finalizando'}).opciones, ['guardar', 'descartar'])
  assert.deepEqual(recuperacionGps({haySesion: true, estado: 'iniciando'}).opciones, ['descartar'])
  assert.deepEqual(recuperacionGps({haySesion: false, huerfano: true}).opciones, ['descartar'])
  assert.equal(recuperacionGps({haySesion: false}).hoja, false)
  assert.equal(swDebeEsperar({grabando: true}), true)
  assert.equal(swDebeEsperar({grabando: false}), false)
})

test('M2 UI: Pausar ancho completo, Terminar solo en pausa, resumen y hoja', () => {
  const ui = readFileSync(new URL('../src/features/actividad/MotorGps.jsx', import.meta.url), 'utf8')
  const css = readFileSync(new URL('../src/features/actividad/actividad-instrumento.css', import.meta.url), 'utf8')
  assert.match(css, /\.gps-pausar[^}]*width: 100%/)
  assert.match(ui, /ctl\.terminar/)
  assert.match(ui, /Seguir grabando/)
  assert.match(ui, /Recuperar y seguir/)
  assert.match(ui, /sin medición confiable|Sin medición confiable/)
  assert.doesNotMatch(ui, /latitud|longitud|rumbo/i)
})
