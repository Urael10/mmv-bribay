import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {modoSimpleActivo, validarIntencion, validarAvisoReserva, cuandoAvisoReserva} from '../src/domain/modoSimple.js'
import {planRecordatorios, destinoDeAviso, CONFIG_BASE} from '../src/domain/recordatorios.js'

const leer = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8')
const AHORA = new Date(2026, 11, 21, 17, 0).getTime()

test('flag modo simple', () => {
  assert.equal(modoSimpleActivo('1'), true)
  assert.equal(modoSimpleActivo('0'), false)
  assert.equal(modoSimpleActivo(''), false)
})

test('intención persistida valida y rechaza basura', () => {
  const ok = {accion: 'reservar', fecha: '2026-12-21', hora: '18:00', clase: 'F Cross', clave: 'k123', creada: 1}
  assert.deepEqual(validarIntencion(JSON.stringify(ok)), ok)
  assert.equal(validarIntencion('{"accion":"espera"}'), null)
  assert.equal(validarIntencion('no-json'), null)
  assert.equal(validarIntencion({...ok, hora: '25:00'}), null)
})

test('aviso reserva 30 min antes, no si falta menos', () => {
  const r = {fecha: '2026-12-21', hora: '18:00', clase: 'F Cross'}
  assert.equal(cuandoAvisoReserva(r, AHORA), new Date(2026, 11, 21, 17, 30).getTime())
  assert.equal(cuandoAvisoReserva(r, new Date(2026, 11, 21, 17, 45).getTime()), null)
  assert.equal(validarAvisoReserva('{}'), null)
})

test('plan incluye reserva aunque hábitos apagados; destino hoy', () => {
  const plan = planRecordatorios({config: CONFIG_BASE, ahoraMs: AHORA, hoy: '2026-12-21',
    reserva: {fecha: '2026-12-21', hora: '18:00', clase: 'F Cross'}})
  assert.equal(plan.length, 1)
  assert.equal(plan[0].tipo, 'reserva')
  assert.deepEqual(destinoDeAviso('reserva'), {tab: 'hoy', accion: null})
  assert.deepEqual(planRecordatorios({config: CONFIG_BASE, ahoraMs: AHORA, hoy: '2026-12-21'}), [])
})

test('alcance reducido en código: sin espera en simple, revisar no reenvía, switch accesible', () => {
  const turnos = leer('src/features/bribay/TurnosBribay.jsx')
  assert.match(turnos, /Sin cupo: elegí otro horario/)
  assert.match(turnos, /Revisar solo consulta/)
  assert.match(turnos, /guardarIntencion\(intencion\)/)
  const ajustes = leer('src/features/ajustes/Ajustes.jsx')
  assert.match(ajustes, /role="switch" aria-checked=\{on\}/)
  assert.ok(ajustes.indexOf('<SeccionBribay />') < ajustes.indexOf('<ModoSimpleAjuste />'))
  const app = leer('src/App.jsx')
  assert.match(app, /simple && tab !== 'ajustes'/)
  assert.match(app, /\{!simple && \(/)
})
