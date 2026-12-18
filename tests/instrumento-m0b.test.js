import {test} from 'node:test'
import assert from 'node:assert/strict'
import {diaInstrumento, serieInstrumento, macrosDeMeta, VIGENCIA_INSTRUMENTO} from '../src/domain/instrumento.js'

const metas = {pasos: 10000, kcal: 2000, aguaMl: 2000, suenoH: 8}
const base = {
  pasos: 8000, kmBici: 0, kcal: 1600, proteina: 120, aguaMl: 1500, suenoH: 7.2,
  seriesHechas: 9, seriesTotales: 17, descanso: false, pesoKg: 82.4,
  comidas: [{momento: 'almuerzo'}], metas
}

test('M0b: pasado intacto, antes de la vigencia no se recalcula', () => {
  const antes = diaInstrumento({...base, fecha: '2026-12-16'})
  assert.equal(antes.vigente, false)
  assert.equal(antes.lectura, null)
  assert.equal(antes.canales, null)
  assert.equal(VIGENCIA_INSTRUMENTO, '2026-12-17')
  assert.equal(diaInstrumento({...base, fecha: '2026-12-17'}).vigente, true)
})

test('M0b: bici suma pasos equivalentes y peso no puntúa', () => {
  const sinBici = diaInstrumento({...base, fecha: '2026-12-17'})
  const conBici = diaInstrumento({...base, fecha: '2026-12-17', kmBici: 20, pesoKg: 70})
  assert.equal(conBici.canales.actividad.valor, 8000 + 20 * 450)
  assert.equal(conBici.canales.actividad.puntos, 100)
  assert.equal('peso' in conBici.canales, false)
  assert.equal(conBici.pesoKg, 70)
  assert.ok(conBici.lectura > sinBici.lectura)
})

test('M0b: descanso excluye entreno; cena solo si es cena', () => {
  const descanso = diaInstrumento({...base, fecha: '2026-12-17', descanso: true, seriesHechas: 0})
  assert.equal(descanso.canales.entreno, null)
  assert.equal(descanso.cenaHecha, false)
  const cena = diaInstrumento({...base, fecha: '2026-12-17', comidas: [{momento: 'cena'}]})
  assert.equal(cena.cenaHecha, true)
})

test('M0b: macros y promedios derivan de la meta actual', () => {
  assert.deepEqual(macrosDeMeta(2000), {proteina: 150, carbos: 200, grasas: 67})
  assert.deepEqual(macrosDeMeta(1500), {proteina: 113, carbos: 150, grasas: 50})
  const d = diaInstrumento({...base, fecha: '2026-12-17', metas: {...metas, pasos: 12000}})
  assert.equal(d.canales.actividad.puntos, Math.round((8000 / 12000) * 100))
})

test('M0b: semana, ayer y promedio salen de la misma serie', () => {
  const dias = [
    {...base, fecha: '2026-12-16', pasos: 10000}, // pasado: no se recalcula
    {...base, fecha: '2026-12-17'},
    {...base, fecha: '2026-12-18', pasos: 10000, kcal: 2000, aguaMl: 2000, suenoH: 8, seriesHechas: 17}
  ]
  const s = serieInstrumento(dias, '2026-12-18')
  assert.equal(s.hoy.lectura, 100)
  assert.equal(s.ayer.fecha, '2026-12-17')
  assert.equal(s.deltaAyer, 100 - s.ayer.lectura)
  assert.equal(s.semana.length, 7)
  assert.equal(s.semana.find(x => x.fecha === '2026-12-16').lectura, null)
  assert.ok(s.promedio > 0 && s.promedio < 100)
})
