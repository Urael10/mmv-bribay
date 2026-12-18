// Correcciones auditoría Claude ciega 6,5 (v0.56): B1, B2 e importantes 1–9.
import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  esFecha, aplicarEdicionHistorial, validarEdicionHistorial, renombresHistorial,
  detalleSesion, promedioLectura, dumbbellCanales, constancia12, porcionDesdeAtajos,
  tendencia28, detalleSiguientePaso, diasDesdeDatos, resumenHistorial, textoPuntos, estadoInicialEdicion, cambiarMinutos, cambiarEjercicio
} from '../src/domain/propuesta95.js'
const resumenRpeVacio = () => resumenHistorial({fecha: '2026-12-17', bloques: []}).rpe
const ses = {
  id: 1, fecha: '2026-12-17', rpe: 8,
  bloques: [{tipo: 'emom', minutos: 12, video: true,
    ejercicios: ['Swing *', 'Remo', 'Sentadilla'],
    reg: {0: {kg: 16, reps: 60, pkg: 20, preps: 10}, 1: {kg: 20, reps: 30}, 2: {kg: 40, reps: 20}}}]
}
test('B1: quitar el primero no desalinea reg de los demás', () => {
  const e = aplicarEdicionHistorial(ses, {fecha: ses.fecha, rpe: 8, bloques: [{minutos: 12, ejercicios: [
    {pos: 0, nombre: '', kg: '', reps: ''},
    {pos: 1, nombre: 'Remo', kg: 20, reps: 30},
    {pos: 2, nombre: 'Sentadilla', kg: 40, reps: 20}]}]})
  assert.deepEqual(e.bloques[0].ejercicios, ['Remo', 'Sentadilla'])
  assert.deepEqual([e.bloques[0].reg[0].kg, e.bloques[0].reg[1].kg], [20, 40])
})
test('I1 video *: editar sin tipear el asterisco lo conserva', () => {
  const e = aplicarEdicionHistorial(ses, {fecha: ses.fecha, rpe: 8, bloques: [{minutos: 12, ejercicios: [
    {pos: 0, nombre: 'Swing', kg: 16, reps: 60}]}]})
  assert.equal(e.bloques[0].ejercicios[0], 'Swing *')
  assert.equal(detalleSesion(ses)[0].ejercicios[0].pos, 0)
})
test('I2 RPE vacío: válido y no inventa 7', () => {
  const edit = {fecha: ses.fecha, rpe: '', bloques: [{minutos: 12, ejercicios: [{pos: 1, nombre: 'Remo', kg: 20, reps: 30}]}]}
  assert.deepEqual(validarEdicionHistorial(edit), [])
  assert.equal(aplicarEdicionHistorial(ses, edit).rpe, undefined)
  assert.equal(resumenRpeVacio(), null) // sin RPE no se inventa número
})
test('I3 promedio único no es promedio; I4 delta misma serie', () => {
  const dia = (fecha, lectura) => ({fecha, lectura, hayRegistro: true})
  assert.equal(promedioLectura([dia('2026-12-16', 70)], '2026-12-17'), null)
  assert.deepEqual(promedioLectura([dia('2026-12-15', 60), dia('2026-12-16', 70)], '2026-12-17'),
    {valor: 65, dias: 2})
  // I4 comportamiento: la serie que alimenta ayer/promedio marca registro
  const serie = diasDesdeDatos({desde: '2026-12-16', hasta: '2026-12-17',
    habitos: [{fecha: '2026-12-16', agua: 1000}], metas: {pasos: 8000, kcal: 2400, aguaMl: 2000, suenoH: 8}})
  assert.deepEqual(serie.map(d => d.hayRegistro), [true, false])
})
test('I5 aviso renombre global con confirmación en línea', () => {
  assert.deepEqual(renombresHistorial(ses, {bloques: [{ejercicios: [{pos: 1, nombre: 'Remo landmine'}]}]}),
    [{viejaClave: 'remo', nuevoNombre: 'Remo landmine', viejoNombre: 'Remo'}])
})
test('I7 esFecha rechaza fechas imposibles', () => {
  assert.equal(esFecha('2026-02-31'), false)
  assert.equal(esFecha('2026-13-01'), false)
  assert.equal(esFecha('2024-02-29'), true)
  assert.equal(esFecha('2026-12-17'), true)
})
test('I8 racha alineada a la grilla de 12 semanas', () => {
  const dias = []
  for (let i = 0; i < 90; i++) {
    const f = new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10)
    dias.push({fecha: f, lectura: 90, hayRegistro: true, descanso: false})
  }
  const c = constancia12(dias, '2026-12-17')
  assert.equal(c.celdas.length, 84)
  assert.ok(c.racha <= 84, 'la racha no supera la grilla mostrada')
  const conHueco = dias.map(d => d.fecha === '2026-12-15' ? {...d, hayRegistro: false, lectura: null} : d)
  assert.equal(constancia12(conHueco, '2026-12-17').racha, 2)
})
test('I9 porción que aprende también al elegir desde búsqueda', () => {
  const atajos = [{tipo: 'alimento', origen: {alimentoId: 5, g: 180}}]
  assert.equal(porcionDesdeAtajos(atajos, {id: 5, porcion: 100}, true), 180)
  assert.equal(porcionDesdeAtajos(atajos, {id: 5, porcion: 100}, false), 100)
})
test('dumbbell: un día previo no da promedio', () => {
  const dias = [
    {fecha: '2026-12-16', hayRegistro: true, canales: {agua: {puntos: 50}}},
    {fecha: '2026-12-17', hayRegistro: true, canales: {agua: {puntos: 68}}}]
  assert.equal(dumbbellCanales(dias, '2026-12-17')[0].promedio, null)
})
// ── Datos: B2 atómico + Deshacer global, I6 registros sin sesionId ──────────
const mem = {}
Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {
  getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v) },
  removeItem: k => { delete mem[k] }}})
const {db} = await import('../src/data/db.js')
const H = await import('../src/data/historial.js')
test('B2+I6: renombre atómico, legado reclamado, Deshacer revierte todo', async () => {
  await db.open()
  const sid = await db.sesiones.add({fecha: '2026-12-10', rpe: 8, origen: 'manual',
    bloques: [{tipo: 'emom', minutos: 12, ejercicios: ['Press'], reg: {0: {kg: 30, reps: 20}}}]})
  const otra = await db.sesiones.add({fecha: '2026-12-09', rpe: 7,
    bloques: [{tipo: 'emom', minutos: 12, ejercicios: ['Press'], reg: {0: {kg: 28, reps: 20}}}]})
  await db.registros.add({fecha: '2026-12-10', clave: 'press', nombre: 'Press', tipo: 'emom', kg: 30, reps: 20})
  await db.ejercicios.put({clave: 'press', nombre: 'Press'})
  mem.mv_sesion = JSON.stringify({bloques: [{tipo: 'emom', ejercicios: ['Press']}]})
  assert.equal((await H.registrosDeSesion(sid)).length, 1, 'legado inequívoco visible')
  const previa = await H.guardarEdicionHistorial(sid, {fecha: '2026-12-10', rpe: '',
    bloques: [{minutos: 12, ejercicios: [{pos: 0, nombre: 'Press militar', kg: 32, reps: 18}]}]})
  assert.equal((await db.sesiones.get(otra)).bloques[0].ejercicios[0], 'Press militar')
  assert.ok(await db.ejercicios.get('press militar'))
  assert.equal((await db.registros.where('clave').equals('press').count()), 0, 'sin legado huérfano')
  assert.match(mem.mv_sesion, /Press militar/)
  await H.restaurarFotoSesion(previa)
  assert.equal((await db.sesiones.get(otra)).bloques[0].ejercicios[0], 'Press', 'Deshacer revierte otra sesión')
  assert.ok(await db.ejercicios.get('press'))
  assert.equal(await db.ejercicios.get('press militar'), undefined)
  assert.match(mem.mv_sesion, /"Press"/)
  const regs = await H.registrosDeSesion(sid)
  assert.deepEqual([regs.length, regs[0].clave, regs[0].sesionId], [1, 'press', undefined])
})
test('B2: renombre inválido no escribe nada', async () => {
  const sid = await db.sesiones.add({fecha: '2026-12-08', rpe: 7,
    bloques: [{tipo: 'emom', minutos: 10, ejercicios: ['Curl'], reg: {0: {kg: 10, reps: 30}}}]})
  await db.ejercicios.put({clave: 'curl', nombre: 'Curl'})
  await db.ejercicios.put({clave: 'press', nombre: 'Press'})
  await assert.rejects(() => H.guardarEdicionHistorial(sid, {fecha: '2026-12-08', rpe: 9,
    bloques: [{minutos: 99, ejercicios: [{pos: 0, nombre: 'Press', kg: 99, reps: 1}]}]}))
  const s = await db.sesiones.get(sid)
  assert.deepEqual([s.rpe, s.bloques[0].minutos, s.bloques[0].ejercicios[0]], [7, 10, 'Curl'])
})

test('V-I3: tendencia y dumbbell ignoran días sin registro (helper único)', () => {
  const dias = [
    {fecha: '2026-12-14', lectura: 10, hayRegistro: false, canales: {agua: {puntos: 0}}},
    {fecha: '2026-12-15', lectura: 60, hayRegistro: true, canales: {agua: {puntos: 40}}},
    {fecha: '2026-12-16', lectura: 70, hayRegistro: true, canales: {agua: {puntos: 60}}},
    {fecha: '2026-12-17', lectura: 78, hayRegistro: true, canales: {agua: {puntos: 68}}}]
  assert.deepEqual(tendencia28(dias, '2026-12-17').puntos.map(p => p.lectura), [60, 70, 78])
  const d = dumbbellCanales(dias, '2026-12-17')[0]
  assert.deepEqual([d.promedio, d.dias], [50, 2], 'el día vacío no baja el promedio')
})
test('V-I4: efecto recalculado, discriminante contra la aproximación', () => {
  // 2 canales: lectura round(77,5)=78; agua en meta → 85; efecto real 7.
  // La aproximación faltan/incluidos daría round(15/2)=8: este caso la descarta.
  const dia = {lectura: 78, canales: {agua: {puntos: 70, vasos: 6, vasosMeta: 8}, sueno: {puntos: 85}}}
  const d = detalleSiguientePaso(dia)
  assert.deepEqual([d.canal, d.faltan, d.efecto], ['agua', 15, 7])
  assert.notEqual(d.efecto, Math.round(d.faltan / 2))
  // Singular: efecto 1 se dice «1 punto», nunca «1 puntos».
  const uno = detalleSiguientePaso({canales: {
    actividad: {puntos: 85}, comida: {puntos: 85}, agua: {puntos: 82, vasos: 6, vasosMeta: 8},
    sueno: {puntos: 85}, entreno: {puntos: 85}}})
  assert.equal(uno.efecto, 1)
  assert.match(uno.texto, /subiría tu lectura 1 punto\./)
  assert.equal(textoPuntos(1), '1 punto')
  assert.equal(textoPuntos(0), '0 puntos')
  assert.equal(textoPuntos(-1), '-1 punto')
})
test('menor 3: dumbbell hoy sin registro devuelve []', () => {
  const dias = [
    {fecha: '2026-12-16', hayRegistro: true, canales: {agua: {puntos: 50}}},
    {fecha: '2026-12-17', hayRegistro: false, canales: {agua: {puntos: 0}}}]
  assert.deepEqual(dumbbellCanales(dias, '2026-12-17'), [])
})
test('estadoInicialEdicion puro: no muta sesión ni detalle', () => {
  const detalle = detalleSesion(ses), copiaSes = structuredClone(ses), copiaDet = structuredClone(detalle)
  const e = estadoInicialEdicion(ses, detalle)
  e.bloques[0].ejercicios[0].nombre = 'Otro'
  e.bloques[0].minutos = 99
  assert.deepEqual(ses, copiaSes)
  assert.deepEqual(detalle, copiaDet)
  assert.deepEqual([e.id, e.fecha, e.rpe, e.bloques[0].ejercicios[1].nombre], [1, ses.fecha, 8, 'Remo'])
})
test('V-N1: Deshacer renombre inverso no pisa la sesión en curso nueva', async () => {
  const sid = await db.sesiones.add({fecha: '2026-12-07', rpe: 8,
    bloques: [{tipo: 'emom', minutos: 12, ejercicios: ['Sentadilla'], reg: {0: {kg: 40, reps: 20}}}]})
  await db.ejercicios.put({clave: 'sentadilla', nombre: 'Sentadilla'})
  mem.mv_sesion = JSON.stringify({bloques: [{tipo: 'emom', ejercicios: ['Sentadilla']}]})
  const previa = await H.guardarEdicionHistorial(sid, {fecha: '2026-12-07', rpe: 8,
    bloques: [{minutos: 12, ejercicios: [{pos: 0, nombre: 'Sentadilla goblet', kg: 40, reps: 20}]}]})
  // Después de editar, Cooper carga otra sesión en curso con datos nuevos.
  mem.mv_sesion = JSON.stringify({marca: 'nueva', bloques: [{tipo: 'tabata', ejercicios: ['Sentadilla goblet', 'Plancha']}]})
  await H.restaurarFotoSesion(previa)
  const s = JSON.parse(mem.mv_sesion)
  assert.equal(s.marca, 'nueva', 'no pisa lo cargado después')
  assert.deepEqual(s.bloques[0].ejercicios, ['Sentadilla', 'Plancha'], 'renombre inverso aplicado')
  assert.equal((await db.sesiones.get(sid)).bloques[0].ejercicios[0], 'Sentadilla')
})

test('B3: handlers puros conservan el resto y no mutan', () => {
  const e0 = estadoInicialEdicion(ses, detalleSesion(ses)), copia = structuredClone(e0)
  const e1 = cambiarMinutos(e0, 0, '15')
  const e2 = cambiarEjercicio(e1, 0, 1, {kg: '22,5'})
  assert.deepEqual(e0, copia)
  assert.deepEqual([e2.bloques[0].minutos, e2.bloques[0].ejercicios[1].kg,
    e2.bloques[0].ejercicios[1].nombre, e2.bloques[0].ejercicios[0].nombre, e2.fecha, e2.rpe],
    ['15', '22,5', 'Remo', 'Swing', ses.fecha, 8])
  assert.equal(e2.original, ses)
})
test('B3: cadena de renombre A→B→C deja un solo renombre A→C', () => {
  let e = estadoInicialEdicion(ses, detalleSesion(ses))
  e = cambiarEjercicio(e, 0, 1, {nombre: 'Remo con barra'})
  assert.deepEqual(renombresHistorial(ses, e).map(r => [r.viejoNombre, r.nuevoNombre]),
    [['Remo', 'Remo con barra']])
  e = cambiarEjercicio(e, 0, 1, {nombre: 'Remo landmine'})
  e = cambiarEjercicio(e, 0, 2, {reps: '25'})
  assert.deepEqual(renombresHistorial(ses, e).map(r => [r.viejoNombre, r.nuevoNombre]),
    [['Remo', 'Remo landmine']], 'sin renombre intermedio fantasma')
  // Volver al nombre original cancela el renombre.
  e = cambiarEjercicio(e, 0, 1, {nombre: 'Remo'})
  assert.deepEqual(renombresHistorial(ses, e), [])
})
test('efecto 0: texto honesto, sin «subiría 0 puntos»', () => {
  // 5 canales, agua 84→85: lectura redondeada no se mueve.
  const d = detalleSiguientePaso({canales: {
    actividad: {puntos: 85}, comida: {puntos: 85}, agua: {puntos: 84, vasos: 7, vasosMeta: 8},
    sueno: {puntos: 85}, entreno: {puntos: 85}}})
  assert.equal(d.efecto, 0)
  assert.match(d.texto, /no movería tu lectura redondeada/)
  assert.doesNotMatch(d.texto, /0 puntos/)
})
