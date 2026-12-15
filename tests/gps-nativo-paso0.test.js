import {test} from 'node:test'
import assert from 'node:assert/strict'
import {resumirRegistroGps} from '../src/domain/gpsNativo.js'
import {crearGpsNativo, OPCIONES_GPS_NATIVO} from '../src/platform/gpsNativo.js'

test('paso 0: opciones del plugin fijadas por la auditoría', () => {
  assert.equal(OPCIONES_GPS_NATIVO.locationLog, true)
  assert.equal(OPCIONES_GPS_NATIVO.stale, false)
  assert.equal(OPCIONES_GPS_NATIVO.networkFallback, false)
  assert.equal(OPCIONES_GPS_NATIVO.distanceFilter, 0)
  assert.ok(OPCIONES_GPS_NATIVO.backgroundMessage.length > 0)
  assert.equal('url' in OPCIONES_GPS_NATIVO, false)
})

test('paso 0: leerRegistro pagina hasta agotar el registro', async () => {
  const paginas = [
    Array.from({length: 1000}, (_, i) => ({id: i + 1, time: i * 1000})),
    [{id: 1001, time: 1000000}, {id: 1002, time: 1001000}]
  ]
  let llamada = 0
  const gps = crearGpsNativo(
    {getLocationLog: async ({afterId}) => ({entries: paginas[llamada++]})},
    () => true
  )
  const entradas = await gps.leerRegistro(0)
  assert.equal(entradas.length, 1002)
  assert.equal(entradas[1001].id, 1002)
})

test('paso 0: resumen con duración y hueco desde el time del punto', () => {
  const r = resumirRegistroGps([
    {id: 3, time: 61000, accuracy: 30},
    {id: 1, time: 1000, accuracy: 10},
    {id: 2, time: 2000, accuracy: 20},
    {id: 4, time: null, accuracy: 5}
  ])
  assert.equal(r.puntos, 3)
  assert.equal(r.duracionSeg, 60)
  assert.equal(r.huecoMaxSeg, 59)
  assert.equal(r.precisionMediaM, 20)
  assert.equal(r.precisionMaxM, 30)
  assert.deepEqual(resumirRegistroGps([]).puntos, 0)
})
