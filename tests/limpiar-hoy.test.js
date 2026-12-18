// Limpiar Hoy (v3, 2026-12-17): Hoy como la maqueta Instrumento, sin perder funciones.
// Auditoría ciega Claude 7,5 → 8,0 (vara 9,0); Cooper aprobó implementar en prueba.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {ctaEntreno} from '../src/features/hoy/ctaEntreno.js'
import {resumenPrep, faltaSueno} from '../src/features/coach/resumenPrep.js'
import {diaInstrumento, siguientePaso} from '../src/domain/instrumento.js'

const leer = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8')
const hoy = leer('src/features/hoy/Hoy.jsx'),
  prep = leer('src/features/coach/Preparacion.jsx'),
  panel = leer('src/features/hoy/PanelInstrumento.jsx')

test('ctaEntreno: tabla de verdad sesión × videos (los videos nunca activan el grande)', () => {
  assert.deepEqual(ctaEntreno({enCurso: true, videosSinMarcar: true}),
    {grande: true, avisoSesion: true, avisoVideos: true, foto: true})
  assert.deepEqual(ctaEntreno({enCurso: true, videosSinMarcar: false}),
    {grande: true, avisoSesion: true, avisoVideos: false, foto: true})
  assert.deepEqual(ctaEntreno({enCurso: false, videosSinMarcar: true}),
    {grande: false, avisoSesion: false, avisoVideos: true, foto: true})
  assert.deepEqual(ctaEntreno({enCurso: false, videosSinMarcar: false}),
    {grande: false, avisoSesion: false, avisoVideos: false, foto: true})
  assert.match(hoy, /ctaEntreno\(\{enCurso: enCursoSlot, videosSinMarcar: videos\.length > 0\}\)/)
  assert.doesNotMatch(hoy, /EMPEZAR ENTRENO/)
  assert.match(hoy, /Foto de la pizarra/)
  assert.match(hoy, /dejarFoto\(f\)\s*\n\s*onEmpezar\(\)/)
})

test('siguientePaso: sin check-in manda el check-in; con check-in, el canal más flojo como antes', () => {
  const base = {fecha: '2026-12-17', metas: {pasos: 10000, kcal: 2200, aguaMl: 2500, suenoH: 8}}
  const sin = siguientePaso(diaInstrumento({...base, checkinHecho: false, enCurso: false}))
  assert.equal(sin.canal, 'checkin')
  assert.match(sin.texto, /check-in/)
  const con = siguientePaso(diaInstrumento({...base, checkinHecho: true, aguaMl: 2500, suenoH: 8, kcal: 2200, pasos: 10000, seriesHechas: 10, seriesTotales: 10}))
  assert.match(con.texto, /Día en meta/)
  // Sin el dato (otros llamadores), el comportamiento anterior queda intacto.
  assert.notEqual(siguientePaso(diaInstrumento(base)).canal, 'checkin')
  assert.match(panel, /checkinHecho,\s*\n\s*enCurso: typeof enCurso === 'boolean' \? enCurso : undefined,\s*\n\s*hora:/)
})

test('siguientePaso A′ v3: 9 casos checkinHecho × enCurso (undefined = cargando) y corte 21:00', () => {
  const base = {fecha: '2026-12-17', metas: {pasos: 10000, kcal: 2200, aguaMl: 2500, suenoH: 8}}
  for (const checkinHecho of [undefined, false, true])
    for (const enCurso of [undefined, false, true]) {
      const paso = siguientePaso(diaInstrumento({...base, checkinHecho, enCurso, hora: 10}))
      const manda = checkinHecho === false && enCurso === false
      assert.equal(paso.canal === 'checkin', manda, `checkinHecho=${checkinHecho} enCurso=${enCurso}`)
    }
  const antes = siguientePaso(diaInstrumento({...base, checkinHecho: false, enCurso: false, hora: 20 + 59 / 60}))
  assert.equal(antes.canal, 'checkin')
  const despues = siguientePaso(diaInstrumento({...base, checkinHecho: false, enCurso: false, hora: 21}))
  assert.notEqual(despues.canal, 'checkin')
  // Sin hora pero enCurso conocido: manda el check-in; sin enCurso, no se supone.
  assert.equal(siguientePaso(diaInstrumento({...base, checkinHecho: false, enCurso: false})).canal, 'checkin')
  assert.notEqual(siguientePaso(diaInstrumento({...base, checkinHecho: false})).canal, 'checkin')
})

test('resumenPrep: puntaje y recomendación sin «/100», avisos contados en texto', () => {
  const r = {ok: true, puntaje: 72, etiqueta: {t: 'Entrená normal y escuchá al cuerpo', c: ''}, recomendacion: {avisos: ['x']}}
  assert.equal(resumenPrep(r), '72 · Entrená normal · 1 aviso')
  assert.equal(resumenPrep({...r, recomendacion: {avisos: ['x', 'y']}}), '72 · Entrená normal · 2 avisos')
  assert.equal(resumenPrep({...r, recomendacion: {avisos: []}}), '72 · Entrená normal')
  // Etiqueta por código, no por texto; aviso severo con texto corto; sin repetir «Preparación».
  assert.equal(resumenPrep({...r, puntaje: 80, etiqueta: {t: 'Listo para entrenar fuerte', c: 'up'}, recomendacion: {avisos: []}}),
    '80 · Listo para entrenar')
  assert.equal(resumenPrep({...r, recomendacion: {avisos: ['Dolor muscular alto: evitá cargar fuerte']}}),
    '72 · Entrená normal · Dolor alto: no cargues fuerte')
  assert.doesNotMatch(resumenPrep(r), /Preparación/)
  assert.equal(resumenPrep({ok: false}), '')
  assert.doesNotMatch(resumenPrep(r), /\/ ?100/)
})

test('Preparación: plegable con datos (hidden, useId, aria), fila botón sin datos, firma intacta', () => {
  assert.match(prep, /useId\(\)/)
  assert.match(prep, /aria-expanded=\{abierta\}/)
  assert.match(prep, /aria-controls=\{id\}/)
  assert.match(prep, /hidden=\{!abierta\}/)
  assert.match(prep, /resumenPrep\(r\)/)
  assert.match(prep, /prep-fila" onClick=\{onCheckin\}/)
  assert.doesNotMatch(prep, /from '.*hoy\/Hoy'/)
  assert.match(hoy, /<Preparacion\s+h=\{h\}\s+onCheckin=/)
})

test('Hoy: check-in cerrado con resumen «Pendiente · 20 s», apertura por pedido con contador', () => {
  assert.match(hoy, /'Pendiente · 20 s'/)
  assert.match(hoy, /const ckHecho = cargado \? checkinHecho\(h\) : undefined/)
  assert.match(hoy, /resumenCk = ckHecho === undefined \? '' :/)
  assert.match(hoy, /className="hoy-slot"/)
  assert.match(hoy, /pedido\.accion === 'checkin'/)
  assert.match(hoy, /setPedir\(p => \(\{id, n: p\.n \+ 1\}\)\)/)
  assert.match(panel, /Sin datos de hoy/)
})

test('el paso check-in está cableado: botón en el panel que abre el check-in de Hoy', () => {
  const panel = leer('src/features/hoy/PanelInstrumento.jsx')
  const hoy = leer('src/features/hoy/Hoy.jsx')
  assert.match(panel, /paso\.canal === 'checkin' && onCheckin/)
  assert.match(panel, /onClick=\{onCheckin\}/)
  assert.match(hoy, /onCheckin=\{\(\) => abrirCk\('hoy-checkin'\)\}/)
  // Con sesión en curso el paso no manda al check-in (firma explícita en dominio).
  assert.match(panel, /enCurso: typeof enCurso === 'boolean'/)
  assert.match(hoy, /enCurso={enCursoSlot}/)
})

test('A′ v3: único checkinHecho, reserva sin texto cargando y texto según faltante', () => {
  assert.match(hoy, /checkinHecho=\{ckHecho\}/)
  assert.equal((hoy.match(/checkinHecho\(h\)/g) || []).length, 1)
  assert.match(panel, /dia\.checkinHecho === undefined \|\| dia\.enCurso === undefined/)
  assert.match(panel, /inst-paso-reserva/)
  assert.match(prep, /faltan los dos/)
  assert.match(prep, /check-in de hoy: es lo que falta/)
  assert.match(prep, /horas de sueño: es lo que falta/)
  assert.match(prep, /checkinHecho === undefined/)
  assert.doesNotMatch(prep, /Pendiente/)
})

import {preparacion} from '../src/domain/preparacion.js'
import {checkinHecho as ckHechoFn} from '../src/domain/checkin.js'

test('A2: slot único tras el panel y antes de Preparación, Foto dentro del slot', () => {
  const iPanel = hoy.indexOf('<PanelInstrumento'), iSlot = hoy.indexOf('className="hoy-slot"'),
    iPrep = hoy.indexOf('<Preparacion')
  assert.ok(iPanel < iSlot && iSlot < iPrep)
  const slot = hoy.slice(iSlot, iPrep)
  assert.match(slot, /CONTINUAR ENTRENO/)
  assert.match(slot, /Foto de la pizarra/)
  assert.ok(slot.indexOf('CONTINUAR ENTRENO') < slot.indexOf('Foto de la pizarra'))
  // enCurso síncrono desde localStorage: sin estado ni esqueleto.
  assert.match(hoy, /enCurso = haySesionEnCurso\(localStorage\.getItem\('mv_sesion'\)\)/)
  assert.doesNotMatch(hoy, /setEnCurso/)
  assert.doesNotMatch(slot, /disabled=/)
})

test('A3: esqueleto sin h y criterio único calcPrep/checkinHecho en fixtures', () => {
  assert.match(prep, /h === undefined \|\| !r/)
  assert.match(prep, /prep-esqueleto/)
  assert.match(prep, /!r\.ok \|\| checkinHecho === false/)
  const F = '2026-12-17', mk = h => preparacion({fecha: F, habitos: [{...h, fecha: F}]})
  const parcial = {energia: 3, sueno: 8}, sinSueno = {energia: 3, animo: 3, dolor: 2},
    completo = {...sinSueno, sueno: 8}, vacio = {}
  // calcPrep puntuaría el parcial; checkinHecho no: por eso manda la fila (arriba).
  assert.equal(mk(parcial).ok, true); assert.equal(ckHechoFn(parcial), false)
  assert.equal(mk(sinSueno).ok, false); assert.equal(ckHechoFn(sinSueno), true)
  assert.equal(mk(completo).ok, true); assert.equal(ckHechoFn(completo), true)
  assert.equal(mk(vacio).ok, false); assert.equal(ckHechoFn(vacio), false)
})

test('A4/B1: 3 s marca sin dato sin descartar la lectura tardía; nunca Pendiente', () => {
  assert.match(hoy, /setTimeout\(\(\) => setLento\(true\), 3000\)/)
  assert.doesNotMatch(hoy, /Promise\.race/)
  assert.match(hoy, /setCargado\(true\)\s*\n\s*setLento\(false\); setFalloHoy\(false\)/)
  assert.match(panel, /setTimeout\(\(\) => \{ if \(vigente\) setSinDato\(true\) \}, 3000\)/)
  assert.doesNotMatch(panel, /Promise\.race/)
  assert.match(panel, /setSinDato\(false\)/)
  assert.match(panel, /setError\('No pude leer tu día: '/)
  assert.doesNotMatch(panel, /metas: \{pasos: 10000, kcal: 2200, aguaMl: 2500, suenoH: OBJETIVO_SUENO_H\}\)/)
  assert.match(prep, /'checkinHecho' in props \? props\.checkinHecho : ckDesdeH\(h\)/)
  assert.match(hoy, /checkinHecho=\{ckHecho\}/)
  const base = {fecha: '2026-12-17', metas: {pasos: 10000, kcal: 2200, aguaMl: 2500, suenoH: 8}}
  assert.notEqual(siguientePaso(diaInstrumento({...base, checkinHecho: undefined, enCurso: false, hora: 10})).canal, 'checkin')
})

test('I3/I4: faltaSueno con coma decimal y resumenPrep con calcPrep real, dolor alto', () => {
  assert.equal(faltaSueno({sueno: '7,5'}), false)
  assert.equal(faltaSueno({sueno: 7.5}), false)
  assert.equal(faltaSueno({sueno: ''}), true)
  assert.equal(faltaSueno({}), true)
  const F = '2026-12-17'
  const r = preparacion({fecha: F, habitos: [{fecha: F, energia: 5, animo: 5, dolor: 5, sueno: 8}]})
  assert.equal(r.ok, true)
  assert.match(resumenPrep(r), /Dolor alto: no cargues fuerte/)
  // Código desconocido: texto real de la etiqueta, no default optimista.
  assert.equal(resumenPrep({ok: true, puntaje: 40, etiqueta: {t: 'Texto real', c: '?'}, recomendacion: {avisos: []}}),
    '40 · Texto real')
})

test('I5: foto pendiente con sesión existente no pisa mv_sesion en Entreno', () => {
  const entreno = leer('src/features/entreno/Entreno.jsx')
  assert.match(entreno, /const f = tomarFoto\(\)\s*\n\s*if \(f && !s\) run\(f\)/)
})

test('Antigravity: cargarPrep 3 s sin descartar tardía, sin puntaje falso; CSS layout', () => {
  const css = leer('src/features/hoy/instrumento.css')
  assert.match(prep, /setTimeout\(\(\) => setLentoPrep\(true\), 3000\)/)
  assert.match(prep, /setD\(x\); setLentoPrep\(false\); setErrorPrep\(false\)/)
  assert.match(prep, /No se pudo leer tu día/)
  assert.doesNotMatch(prep, /setD\(\{habitos: \[\]/)
  assert.match(css, /\.prep-esqueleto \{ grid-column: 1 \/ -1;/)
  assert.match(css, /\.hoy-slot \{ grid-column: 1 \/ -1; grid-row: 2; \}/)
  assert.doesNotMatch(css, /> \.prep[^{]*grid-row: [0-9]/)
  assert.doesNotMatch(css, /> \.nota \{[^}]*grid-row: [0-9]/)
  assert.doesNotMatch(css, /line-clamp/)
  assert.match(css, /\.pleg \.pleg-b \{ flex-wrap: wrap; \}/)
  assert.match(css, /@media \(max-width: 380px\) \{\s*\n\s*\.pleg \.pleg-r \{ order: 3; flex: 1 1 100%; width: 100%;/)
  assert.match(prep, /sinDato && checkinHecho === undefined/)
  assert.match(css, /\.hoy-slot \.hoy-continuar-btn \{ margin-bottom: 0; \}/)
})

test('Claude 8,0: Foto fuera con sesión, Panel sinDato de Hoy, lento neutro, severidad real', () => {
  const css = leer('src/features/hoy/instrumento.css')
  const slot = hoy.slice(hoy.indexOf('className="hoy-slot"'), hoy.indexOf('<Preparacion'))
  assert.match(slot, /\{!cta\.grande && \(/)
  assert.ok(slot.indexOf('{!cta.grande') < slot.indexOf('Foto de la pizarra'))
  assert.match(hoy, /sinDato=\{lento \|\| falloHoy\}/)
  assert.match(hoy, /<Preparacion[\s\S]*?sinDato=\{falloHoy\}/)
  assert.match(hoy, /setTimeout\(\(\) => setLento\(true\), 3000\)/)
  assert.doesNotMatch(hoy, /setTimeout\(\(\) => setFalloHoy/)
  assert.match(css, /\.pleg \.pleg-r \{ order: 3;/)
  assert.match(css, /\.pleg \.pleg-b \.vacio-ch \{ margin-left: auto; \}/)
  assert.match(panel, /sinDato: sinDatoHoy/)
  assert.match(panel, /!sinDato && !sinDatoHoy && \(dia\.checkinHecho === undefined/)
  assert.match(prep, /Leyendo tu día…/)
  assert.match(prep, /setErrorPrep\(true\)/)
  const r = {ok: true, puntaje: 40, etiqueta: {t: 'Priorizá la recuperación', c: 'down'}, recomendacion: {avisos: ['Dolor en una articulación: parar']}}
  assert.equal(resumenPrep(r), '40 · Priorizá la recuperación · Dolor articular: no cargues fuerte')
  assert.equal(resumenPrep({...r, recomendacion: {avisos: []}}), '40 · Priorizá la recuperación')
})
