// Bloque sin timer (tipo libre): informe-bloque-sin-timer-2026-12-19 v3,
// auditoría Claude pieza B 9,1. Lista simple, sin reloj ni cargas.
import test from 'node:test'
import assert from 'node:assert/strict'
import {sesionDesdeRutinaBribay, tipoDesdeBloqueBribay} from '../src/domain/bribay.js'
import {etiquetaChip, lecturaASesion, pideCargas, rpeSugerido} from '../src/domain/entreno.js'
import {TIPOS, CON_RELOJ, armarSegmentos, resumenReloj} from '../src/domain/temporizador.js'
import {ejercicioActual, ejerciciosSesion} from '../src/domain/instrumento.js'

test('mapeo Bribay: modo libre → libre, sin minutos aunque vengan params', () => {
  assert.equal(tipoDesdeBloqueBribay({t: 'Movilidad', modo: 'libre'}), 'libre')
  assert.equal(tipoDesdeBloqueBribay({t: 'Tábata a elección (video)', modo: 'libre'}), 'libre')
  assert.equal(tipoDesdeBloqueBribay({t: 'Movilidad'}), 'movilidad') // sin modo manda el título
  const s = sesionDesdeRutinaBribay({bloques: [
    {t: 'Movilidad', ejercicios: ['Masajeo', '90 90'], modo: 'libre', params: {min: 10}},
    {t: 'Tábata a elección (video)', ejercicios: [], modo: 'libre', params: {}}
  ]})
  assert.deepEqual(s.bloques.map(b => b.tipo), ['libre', 'libre'])
  assert.ok(!('minutos' in s.bloques[0]))
  assert.deepEqual(s.bloques[1].ejercicios, []) // lista vacía honesta, sin inventar
})

test('libre: sin reloj, sin cargas, resumen vacío', () => {
  assert.equal(TIPOS.libre, 'Sin timer')
  assert.ok(!CON_RELOJ.includes('libre'))
  assert.equal(pideCargas({tipo: 'libre'}), false)
  assert.deepEqual(armarSegmentos({tipo: 'libre', minutos: 10, ejercicios: ['Masajeo']}), [])
  assert.equal(resumenReloj({tipo: 'libre', ejercicios: ['Masajeo']}), '')
})

test('lectura de pizarra: libre se conserva y pierde minutos; RPE lo pesa 1', () => {
  const s = lecturaASesion({bloques: [{tipo: 'libre', nombre: 'Movilidad', minutos: 12, ejercicios: ['Gato']}]})
  assert.equal(s.bloques[0].tipo, 'libre')
  assert.ok(!('minutos' in s.bloques[0]))
  assert.equal(rpeSugerido([{tipo: 'libre', rpe: 4}, {tipo: 'emom', minutos: 12, rpe: 8}]), 8) // (4*1+8*12)/13 ≈ 7,7 → 8
})

test('chip determinista: los 4 casos + separadores no alfanuméricos + nombre igual al tipo', () => {
  assert.equal(etiquetaChip({tipo: 'libre', nombre: 'Tábata a elección (video)'}, TIPOS), 'Tábata a elección (video)')
  assert.equal(etiquetaChip({tipo: 'libre', nombre: 'Movilidad'}, TIPOS), 'Movilidad')
  assert.equal(etiquetaChip({tipo: 'libre'}, TIPOS), 'Sin timer')
  assert.equal(etiquetaChip({tipo: 'emom'}, TIPOS), 'EMOM')
  assert.equal(etiquetaChip({tipo: 'emom', nombre: 'EMOM'}, TIPOS), 'EMOM') // nombre igual al tipo
  assert.equal(etiquetaChip({tipo: 'emom', nombre: 'EMOM 12'}, TIPOS), 'EMOM 12')
  assert.equal(etiquetaChip({tipo: 'emom', nombre: 'EMOM: 12'}, TIPOS), 'EMOM: 12')
  assert.equal(etiquetaChip({tipo: 'emom', nombre: 'EMOM – 12'}, TIPOS), 'EMOM – 12')
  assert.equal(etiquetaChip({tipo: 'warmup', nombre: 'Calentamiento'}, TIPOS), 'Warm up · Calentamiento')
  assert.equal(etiquetaChip({tipo: 'amrap', nombre: 'AMRAP 8'}, TIPOS), 'AMRAP 8')
})

test('instrumento: sin-cargas no se ofrecen como ejercicio actual', () => {
  const s = {bloques: [
    {tipo: 'libre', nombre: 'Movilidad', ejercicios: ['Masajeo', '90 90']},
    {tipo: 'warmup', ejercicios: ['Trote']},
    {tipo: 'emom', nombre: 'EMOM 12', ejercicios: ['Swing', 'Remo']}
  ], series: []}
  assert.deepEqual(ejerciciosSesion(s).map(x => x.nombre), ['Swing', 'Remo'])
  assert.equal(ejercicioActual(s).nombre, 'Swing')
  // Sesión en curso con serie ya anotada en un sin-cargas: se conserva, el actual salta.
  const enCurso = {...s, series: [{id: 1, nombre: 'Masajeo', kg: 0, reps: 10}]}
  assert.equal(enCurso.series.length, 1)
  assert.equal(ejercicioActual(enCurso).nombre, 'Swing')
  // Solo libre: lista vacía, sin pedir series.
  const solo = {bloques: [{tipo: 'libre', ejercicios: ['Masajeo']}], series: []}
  assert.deepEqual(ejerciciosSesion(solo), [])
  assert.equal(ejercicioActual(solo), null)
})
