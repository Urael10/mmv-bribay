import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {modoSimpleActivo, validarIntencion, validarAvisoReserva, cuandoAvisoReserva, estadoVencimiento, cuandoAvisoVencimiento, validarAvisoVencimiento, errorLecturaTurnosSimple} from '../src/domain/modoSimple.js'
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

test('vencimiento: vencida, por vencer ≤7 días, activa lejos no', () => {
  assert.equal(estadoVencimiento({estadoCuota:'vencida', vence:'2026-12-20'}, '2026-12-21').estado, 'vencida')
  assert.equal(estadoVencimiento({estadoCuota:'activa', vence:'2026-12-28'}, '2026-12-21').estado, 'por_vencer')
  assert.equal(estadoVencimiento({estadoCuota:'activa', vence:'2026-12-21'}, '2026-12-21').dias, 0)
  assert.equal(estadoVencimiento({estadoCuota:'activa', vence:'2027-01-20'}, '2026-12-21'), null)
  assert.equal(estadoVencimiento(null, '2026-12-21'), null)
})

test('cuándo avisar vencimiento: vencida mañana 10, por vencer 3 días antes 10', () => {
  const vencida = estadoVencimiento({estadoCuota:'vencida', vence:'2026-12-20'}, '2026-12-21')
  assert.equal(cuandoAvisoVencimiento(vencida, AHORA, '2026-12-21'), new Date(2026,11,22,10).getTime())
  const porVencer = estadoVencimiento({estadoCuota:'activa', vence:'2026-12-28'}, '2026-12-21')
  assert.equal(cuandoAvisoVencimiento(porVencer, AHORA, '2026-12-21'), new Date(2026,11,25,10).getTime())
  const cerca = estadoVencimiento({estadoCuota:'activa', vence:'2026-12-23'}, '2026-12-21')
  assert.equal(cuandoAvisoVencimiento(cerca, new Date(2026,11,21,9).getTime(), '2026-12-21'), new Date(2026,11,21,10).getTime())
  assert.equal(validarAvisoVencimiento('{}'), null)
})

test('plan incluye vencimiento sin pisar reserva; destino hoy', () => {
  const plan = planRecordatorios({config: CONFIG_BASE, ahoraMs: AHORA, hoy: '2026-12-21',
    reserva: {fecha:'2026-12-21', hora:'18:00', clase:'F Cross'},
    vencimiento: {estado:'vencida', vence:'2026-12-20', cuando:new Date(2026,11,22,10).getTime()}})
  assert.deepEqual(plan.map(x=>x.tipo), ['reserva','vencimiento'])
  assert.deepEqual(destinoDeAviso('vencimiento'), {tab:'hoy', accion:null})
})

test('error lectura simple nunca habla de reserva; días compactos y cuadro en código', () => {
  for (const c of ['RED','TIMEOUT','SERVICIO_PAUSADO','NO_AUTORIZADO',undefined])
    assert.ok(!/reserva no se confirmó/i.test(errorLecturaTurnosSimple(c)), String(c))
  assert.match(errorLecturaTurnosSimple('SERVICIO_PAUSADO'), /Reservas aún no disponibles/)
  const turnos = leer('src/features/bribay/TurnosBribay.jsx')
  assert.match(turnos, /simple-vencimiento/)
  assert.match(turnos, /El pago en la app se está preparando/)
  assert.match(turnos, /errorLecturaTurnosSimple\(e\?\.codigo\)/)
  const css = leer('src/redisenio.css')
  assert.match(css, /\.turnos-dias\{display:flex;flex-wrap:nowrap;overflow-x:auto/)
  assert.match(css, /\.simple \.turnos-dias button \{ min-height: 46px; font-size: 16px; \}/)
  // Regresión captura Cooper 2026-12-22: .pri es width:100%; en una fila de
  // turno debe quedar auto o tapa hora/clase/cupos en 360px.
  assert.match(css, /\.turno\{display:grid;grid-template-columns:minmax\(0,1fr\) auto/)
  assert.match(css, /\.turno > button\{width:auto;max-width:42vw/)
  assert.match(css, /\.turnos-dias \.chip\{flex:0 0 auto;width:auto/)
})
