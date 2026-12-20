// Rediseño 2026-12-19: motivo diario + seguimiento personalizado con datos reales.
import test from 'node:test'
import assert from 'node:assert/strict'
import {motivoYSeguimiento} from '../src/domain/motivo.js'

const HOY = '2026-12-19' // sábado; lunes de la semana: 2026-12-14
const ses = (...fechas) => fechas.map(fecha => ({fecha}))

test('sin historia: motivo es empezar y seguimiento honesto, sin inventar', () => {
  const r = motivoYSeguimiento({sesiones: [], hoy: HOY})
  assert.equal(r.total, 0)
  assert.match(r.motivo.titulo, /primer entreno/)
  assert.match(r.seguimiento[0].titulo, /sin historia/)
})

test('sesión en curso manda sobre todo', () => {
  const r = motivoYSeguimiento({sesiones: ses('2026-12-18'), hoy: HOY, enCurso: true})
  assert.equal(r.motivo.cta, 'Continuar entreno')
})

test('hoy toca: cuenta la semana contra la anterior', () => {
  const r = motivoYSeguimiento({
    sesiones: ses('2026-12-14', '2026-12-18', '2026-12-07', '2026-12-09', '2026-12-11'),
    hoy: HOY
  })
  assert.equal(r.semana, 2)
  assert.equal(r.semanaAnterior, 3)
  assert.match(r.motivo.detalle, /Llevás 2 entrenos/)
})

test('volver tras 3+ días sin castigo y cuidando la racha', () => {
  const r = motivoYSeguimiento({
    sesiones: ses('2026-12-14', '2026-12-07', '2026-12-09', '2026-11-30', '2026-12-02'),
    hoy: HOY
  })
  assert.match(r.motivo.titulo, /Volvé hoy/)
  assert.equal(r.diasDesdeUltimo, 5)
})

test('racha de semanas con 2+: la semana en curso floja no la corta', () => {
  const r = motivoYSeguimiento({
    sesiones: ses('2026-12-14', '2026-12-07', '2026-12-09', '2026-11-30', '2026-12-02'),
    hoy: HOY
  })
  assert.equal(r.rachaSemanas, 2)
})

test('entreno hecho y check-in pendiente: el motivo es el check-in', () => {
  const r = motivoYSeguimiento({sesiones: ses(HOY), hoy: HOY, checkinHecho: false})
  assert.equal(r.motivo.accion, 'checkin')
})

test('día cumplido cerca del hito lo dice con números reales', () => {
  const muchas = Array.from({length: 24}, (_, i) => ({
    fecha: `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`
  }))
  muchas.push({fecha: HOY})
  const r = motivoYSeguimiento({sesiones: muchas, hoy: HOY, checkinHecho: true})
  assert.equal(r.total, 25)
  assert.equal(r.proximoHito, 50)
  assert.match(r.motivo.titulo, /Día cumplido/)
})

test('próximo hito y faltantes', () => {
  const r = motivoYSeguimiento({sesiones: ses('2026-12-14', '2026-12-16', '2026-12-18'), hoy: HOY})
  assert.equal(r.proximoHito, 5)
  assert.equal(r.faltanParaHito, 2)
})
