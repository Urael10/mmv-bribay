// Propuesta 9,5 (v0.56.0 · entrega 55): historial, origen, foto sin tipear y
// los cinco nuevos (cierre, EMOM adaptable, porción, semana, orden de Hoy).
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {
  origenValido, origenDesdeEntrada, etiquetaOrigen, duracionSesion, resumenHistorial,
  filtrarHistorial, registrosDesdeSesion, detalleSesion, validarEdicionHistorial,
  aplicarEdicionHistorial, renombresHistorial, opcionesDudosa, corregirDudosa,
  segmentosLectura, detalleSiguientePaso, cierreDelDia, ordenAccesosHoy,
  debeEsperarEmom, inicioSegmentoMs, porcionParaAtajo, atajosPorTab,
  tendencia28, dumbbellCanales, constancia12, semanaEnFrase
} from '../src/domain/propuesta95.js'
import {diaInstrumento} from '../src/domain/instrumento.js'
import {AJUSTES} from '../src/domain/backup.js'

const leer = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8')
const sesion = (id, fecha, extra = {}) => ({
  id, fecha, rpe: 8, origen: 'foto',
  bloques: [
    {tipo: 'movilidad', minutos: 5, ejercicios: ['Cadera']},
    {tipo: 'emom', minutos: 12, ejercicios: ['Swing kb', '10 lagartijas'], reg: {0: {kg: 16, reps: 60}}}
  ],
  ...extra
})

test('origen: solo foto/repetir/manual/plantilla; entrada vieja se traduce', () => {
  assert.equal(origenValido('foto'), 'foto')
  assert.equal(origenValido('inventado'), null)
  assert.equal(origenDesdeEntrada('pizarra'), 'foto')
  assert.equal(origenDesdeEntrada('ultima'), 'repetir')
  assert.equal(origenDesdeEntrada('plantillas'), 'plantilla')
  assert.equal(etiquetaOrigen(null), 'Sin origen registrado')
})

test('historial: lista por fecha, buscador, resumen con duración de bloques', () => {
  const lista = filtrarHistorial([sesion(1, '2026-12-15'), sesion(2, '2026-12-17'), sesion(3, '2026-12-17')], '')
  assert.deepEqual(lista.map(s => s.id), [3, 2, 1])
  assert.deepEqual(filtrarHistorial(lista, 'swing').map(s => s.id), [3, 2, 1])
  assert.equal(filtrarHistorial(lista, 'sentadilla').length, 0)
  assert.equal(duracionSesion(sesion(1, '2026-12-17')), 17)
  const r = resumenHistorial(sesion(1, '2026-12-17'))
  assert.deepEqual([r.minutos, r.rpe, r.nBloques, r.nEjercicios, r.origen], [17, 8, 2, 3, 'foto'])
  assert.equal(resumenHistorial({fecha: '2026-12-17', bloques: []}).origen, null)
})

test('registros desde sesión: solo con carga, con sesionId y fecha de la sesión', () => {
  const R = registrosDesdeSesion(sesion(9, '2026-12-17'), 9)
  assert.equal(R.length, 1)
  assert.deepEqual([R[0].sesionId, R[0].clave, R[0].kg, R[0].reps, R[0].fecha], [9, 'swing kb', 16, 60, '2026-12-17'])
  const d = detalleSesion(sesion(9, '2026-12-17'), R)
  assert.equal(d[1].ejercicios[0].kg, 16)
  assert.equal(d[1].ejercicios[1].kg, null, 'sin carga registrada, no inventada')
})

test('edición: valida, aplica fecha/RPE/minutos/ejercicios y detecta renombres', () => {
  const original = sesion(1, '2026-12-17')
  const edit = {
    fecha: '2026-12-16', rpe: 9,
    bloques: [
      {minutos: 6, ejercicios: [{nombre: 'Cadera', kg: '', reps: ''}]},
      {minutos: 14, ejercicios: [{nombre: 'Swing con kettlebell', kg: 18, reps: 55}, {nombre: '10 lagartijas', kg: '', reps: 40}]}
    ]
  }
  assert.deepEqual(validarEdicionHistorial(edit), [])
  assert.ok(validarEdicionHistorial({...edit, fecha: 'ayer'}).length)
  assert.ok(validarEdicionHistorial({...edit, rpe: 11}).length)
  const editada = aplicarEdicionHistorial(original, edit)
  assert.deepEqual([editada.fecha, editada.rpe, editada.bloques[1].minutos], ['2026-12-16', 9, 14])
  assert.equal(editada.bloques[1].reg[0].kg, 18)
  assert.equal(editada.origen, 'foto', 'el origen se conserva al editar')
  assert.deepEqual(renombresHistorial(original, editada), [
    {viejaClave: 'swing kb', nuevoNombre: 'Swing con kettlebell', viejoNombre: 'Swing kb'}
  ])
})

test('foto: dudosa corregible sin tipear (opciones de biblioteca, confirmar, quitar)', () => {
  const bloques = [{tipo: 'emom', minutos: 12, ejercicios: ['Swing kb', '10 lagartijas? *']}]
  const ops = opcionesDudosa('10 lagartijas', ['Lagartijas', 'Sentadilla goblet', '10 lagartijas'])
  assert.deepEqual(ops, ['Lagartijas'])
  assert.equal(corregirDudosa(bloques, 0, 1, 'Lagartijas')[0].ejercicios[1], 'Lagartijas *', 'conserva video')
  assert.equal(corregirDudosa(bloques, 0, 1, '10 lagartijas')[0].ejercicios[1], '10 lagartijas *')
  assert.deepEqual(corregirDudosa(bloques, 0, 1, null)[0].ejercicios, ['Swing kb'])
})

test('héroe: segmentos con parcial y meta en el borde del 17 (78 = 15 + 60 %)', () => {
  assert.deepEqual(segmentosLectura(78), {total: 20, llenos: 15, parcial: 60, metaSegmento: 17})
  assert.deepEqual(segmentosLectura(85), {total: 20, llenos: 17, parcial: 0, metaSegmento: 17})
  assert.equal(segmentosLectura(0).llenos, 0)
})

const dia = extra =>
  diaInstrumento({
    fecha: '2026-12-17', pasos: 8000, kcal: 1800, proteina: 110, aguaMl: 1500, suenoH: 7.5,
    seriesHechas: 8, seriesTotales: 10,
    metas: {pasos: 10000, kcal: 2200, aguaMl: 2500, suenoH: 8}, ...extra
  })

test('siguiente paso con cuenta: canal flojo, faltante y efecto en la lectura', () => {
  const d = detalleSiguientePaso(dia())
  assert.equal(d.canal, 'agua')
  assert.match(d.texto, /Agua va en 60 puntos: faltan 25 para la meta 85/)
  assert.match(d.texto, /vasos más \(6\/10\)/)
})

test('cierre del día: apagado o antes de 21 no muestra frase; a las 21 sí', () => {
  assert.equal(cierreDelDia(dia(), {hora: 22, activado: false}).visible, false)
  assert.equal(cierreDelDia(dia(), {hora: 20, activado: true}).visible, false)
  const c = cierreDelDia(dia(), {hora: 21, activado: true})
  assert.equal(c.visible, true)
  assert.match(c.frase, /Lectura \d+ de 85/)
  assert.match(c.pasoManana, /Mañana:/)
  const vacio = cierreDelDia(diaInstrumento({fecha: '2026-12-17', metas: {}}), {hora: 22, activado: true})
  assert.match(vacio.frase, /no inventa/)
})

test('EMOM adaptable: espera solo si cerró el minuto sin marcar la serie', () => {
  const base = {activado: true, tipo: 'emom', iAnterior: 2, iActual: 3, marcadas: []}
  assert.equal(debeEsperarEmom(base), true)
  assert.equal(debeEsperarEmom({...base, marcadas: [2]}), false)
  assert.equal(debeEsperarEmom({...base, activado: false}), false)
  assert.equal(debeEsperarEmom({...base, tipo: 'tabata'}), false)
  assert.equal(debeEsperarEmom({...base, previoAnterior: true}), false)
  assert.equal(inicioSegmentoMs([{s: 5}, {s: 60}, {s: 60}], 2), 65000)
})

test('porción que aprende: habitual del historial o porción de la base', () => {
  const sug = {alimentoId: 1, g: 180},
    base = [{id: 1, porcion: 100}]
  assert.equal(porcionParaAtajo(sug, base, true), 180)
  assert.equal(porcionParaAtajo(sug, base, false), 100)
  const atajos = [
    {k: 'a', origen: {ult: '2026-12-16', veces: 2}},
    {k: 'b', origen: {ult: '2026-12-17', veces: 9}}
  ]
  assert.deepEqual(atajosPorTab(atajos, 'recientes').map(a => a.k), ['b', 'a'])
  assert.deepEqual(atajosPorTab(atajos, 'frecuentes').map(a => a.k), ['b', 'a'])
})

test('orden de Hoy personalizable', () => {
  assert.deepEqual(ordenAccesosHoy('caminata'), ['caminata', 'bicicleta'])
  assert.deepEqual(ordenAccesosHoy('bicicleta'), ['bicicleta', 'caminata'])
  assert.deepEqual(ordenAccesosHoy(''), ['caminata', 'bicicleta'])
})

const diaP = (fecha, lectura, canales = null, extra = {}) => ({
  fecha, lectura, hayRegistro: lectura !== null, descanso: false,
  canales: canales || {
    actividad: {puntos: lectura}, comida: {puntos: lectura}, agua: {puntos: lectura - 10},
    sueno: {puntos: lectura}, entreno: {puntos: lectura}
  },
  ...extra
})

test('progreso: tendencia con banda y meta, dumbbell hoy vs promedio', () => {
  const dias = [
    diaP('2026-12-10', 60), diaP('2026-12-12', 70), diaP('2026-12-14', 80), diaP('2026-12-17', 78)
  ]
  const t = tendencia28(dias, '2026-12-17')
  assert.equal(t.puntos.length, 4)
  assert.equal(t.meta, 85)
  assert.ok(t.banda.min <= t.banda.max)
  const db = dumbbellCanales(dias, '2026-12-17')
  const agua = db.find(x => x.canal === 'agua')
  assert.deepEqual([agua.hoy, agua.promedio, agua.meta], [68, 60, 85])
})

test('constancia 12×7: futuro punteado, descanso no es sin-dato, racha', () => {
  // 2026-12-17 es jueves: viernes a domingo de esta semana son futuro.
  const dias = [diaP('2026-12-15', 90), diaP('2026-12-16', null, null, {hayRegistro: true, descanso: true}), diaP('2026-12-17', 78)]
  const c = constancia12(dias, '2026-12-17')
  assert.equal(c.celdas.length, 84)
  assert.equal(c.celdas.filter(x => x.estado === 'futuro').length, 3)
  assert.equal(c.celdas.find(x => x.fecha === '2026-12-16').estado, 'descanso')
  assert.equal(c.celdas.find(x => x.fecha === '2026-12-15').estado, 'meta')
  assert.equal(c.celdas.find(x => x.hoy).estado, 'medio')
  assert.equal(c.racha, 3)
})

test('semana en una frase: sin datos lo declara; con datos, paso de mañana', () => {
  assert.equal(semanaEnFrase([], '2026-12-17').lista, false)
  const dias = [diaP('2026-12-15', 80), diaP('2026-12-16', 82), diaP('2026-12-17', 78)]
  const s = semanaEnFrase(dias, '2026-12-17')
  assert.equal(s.lista, true)
  assert.match(s.pasoManana, /agua/i)
})

test('preferencias nuevas viajan en el backup; la clave de IA sigue fuera', () => {
  for (const k of ['cierre_dia', 'orden_hoy', 'descanso_emom', 'porcion_aprende', 'paso_manana'])
    assert.ok(AJUSTES.includes(k), k)
  assert.ok(!AJUSTES.includes('key'))
})

test('pantallas: historial, switches NUEVO, tabs y Deshacer sin confirm nuevo', () => {
  const entreno = leer('src/features/entreno/Entreno.jsx'),
    historial = leer('src/features/entreno/Historial.jsx'),
    panel = leer('src/features/hoy/PanelInstrumento.jsx'),
    comidas = leer('src/features/comidas/Comidas.jsx'),
    progreso = leer('src/features/progreso/ProgresoInstrumento.jsx'),
    ajustes = leer('src/features/ajustes/Ajustes.jsx')
  assert.match(entreno, /<Historial onRepetir=/)
  assert.match(entreno, /origen: 'foto'/)
  assert.match(entreno, /paso 3 de 5/)
  assert.match(entreno, /paso 4 de 5/)
  assert.match(historial, /Historial de rutinas/)
  assert.match(historial, /Repetir esta rutina/)
  assert.match(historial, /Sí, borrar/)
  assert.doesNotMatch(historial, /confirm\(|alert\(|prompt\(/)
  assert.match(panel, /Cierre del día/)
  assert.match(panel, /ordenAccesosHoy/)
  assert.match(comidas, /Porción que aprende/)
  assert.match(comidas, /'Recientes'/)
  assert.match(comidas, /disabled=\{!deshacer\}/)
  assert.match(progreso, /Constancia · 12 semanas/)
  assert.match(progreso, /Semana en una frase/)
  assert.match(ajustes, /Orden de Hoy a tu manera/)
  const css = leer('src/propuesta95.css')
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, 'sin hex fuera de tokens')
  assert.doesNotMatch(css, /font-size:\s*(?:[0-9]|1[01])px/, 'mínimo 12 px')
  assert.match(css, /prefers-reduced-motion/)
})

test('versión 0.56.0 entrega 55 en package y lock', () => {
  const pkg = JSON.parse(leer('package.json')),
    lock = JSON.parse(leer('package-lock.json'))
  assert.equal(pkg.version, '0.56.0')
  assert.equal(pkg.entrega, '55')
  assert.equal(lock.version, '0.56.0')
  assert.equal(lock.packages[''].version, '0.56.0')
})
