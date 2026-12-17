import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {ejercicioActual, anotarSerie, quitarSerie, iniciarDescanso, restoDescansoSeg, canalSueno, diaInstrumento} from '../src/domain/instrumento.js'

const sesion = {bloques: [{tipo: 'emom', ejercicios: ['Sentadilla', 'Press banca']}]}

test('M4 ejercicio actual avanza y las series individuales no se pierden al salir y volver', () => {
  assert.equal(ejercicioActual(sesion).nombre, 'Sentadilla')
  let s = anotarSerie(sesion, {nombre: 'Sentadilla', kg: '60,5', reps: 8, ahora: 1000})
  s = anotarSerie(s, {nombre: 'Sentadilla', kg: 62.5, reps: 6, ahora: 2000})
  const releida = JSON.parse(JSON.stringify(s)) // autoguardo y relectura de la sesión
  assert.equal(releida.series.length, 2)
  assert.deepEqual([releida.series[0].nombre, releida.series[0].kg, releida.series[0].reps], ['Sentadilla', 60.5, 8])
  assert.equal(ejercicioActual(releida).nombre, 'Press banca')
  assert.equal(quitarSerie(releida, 1000).series.length, 1)
})

test('M4 descanso por hora de fin: el resto se deriva del reloj, no se congela', () => {
  const s = iniciarDescanso(sesion, 90, 10000)
  assert.equal(s.descansoHasta, 100000)
  assert.equal(restoDescansoSeg(s, 10000), 90)
  assert.equal(restoDescansoSeg(JSON.parse(JSON.stringify(s)), 70000), 30)
  assert.equal(restoDescansoSeg(s, 200000), 0)
})

test('M4 día de descanso marcable y excluido del puntaje', () => {
  const dia = diaInstrumento({fecha: '2026-12-17', descanso: true, seriesHechas: 0, seriesTotales: 10, metas: {pasos: 10000}})
  assert.equal(dia.canales.entreno, null)
  assert.ok(readFileSync(new URL('../src/features/entreno/EntrenoInstrumento.jsx', import.meta.url), 'utf8').includes('descansoEntreno'))
  assert.ok(readFileSync(new URL('../src/features/hoy/PanelInstrumento.jsx', import.meta.url), 'utf8').includes('h?.descansoEntreno'))
})

test('M4 sueño: canal en medias horas, sin mínimo forzado', () => {
  assert.deepEqual([canalSueno(7.5).mediasHechas, canalSueno(7.5).mediasMeta], [15, 16])
  assert.equal(canalSueno(0.5).mediasHechas, 1)
  assert.equal(canalSueno(0).mediasHechas, 0)
  assert.equal(canalSueno(12).mediasHechas, 16)
  const reg = readFileSync(new URL('../src/features/sueno/RegistroSueno.jsx', import.meta.url), 'utf8')
  assert.ok(reg.includes('Sin mínimo') && reg.includes('min="0"'))
})
