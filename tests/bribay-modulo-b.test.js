// Módulo B vinculación MMV–Bribay: tests unitarios §10.1 del informe
// informe-modulo-b-vinculacion-2026-12-19.md (sin red real ni producción).
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {
  ALFABETO_CODIGO,
  BRIBAY_URL,
  CLAVE_META,
  CLAVE_TOKEN,
  crearServicioBribay,
  codigoDesdePayloadQR,
  formatearEntradaCodigo,
  normalizarCodigo,
  normalizarRutina,
  validarMeta
} from '../src/services/bribay.js'
import {crearDetector, leerCuadro, mensajeCamara} from '../src/services/escaner.js'
import {esHechoBribay, paramsSanos, sesionDesdeRutinaBribay, tipoDesdeBloqueBribay} from '../src/domain/bribay.js'
import {AJUSTES, ajustesAplicables, ajustesDe} from '../src/domain/backup.js'
import {haySesionEnCurso} from '../src/domain/entreno.js'
import {etiquetaOrigen, origenValido} from '../src/domain/propuesta95.js'

const CODIGO = 'ABCDE-23456'
const storageFalso = (inicial = {}) => {
  const m = new Map(Object.entries(inicial))
  return {
    m,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k)
  }
}
const respJson = j => ({ok: true, status: 200, json: async () => j})
const servicioCon = (fetchFn, storage = storageFalso()) =>
  crearServicioBribay({fetchFn, storage, ahora: () => new Date('2026-12-19T12:00:00Z')})

test('normalización: minúsculas, sin guion, pegado con espacios y guion corrido', () => {
  assert.equal(ALFABETO_CODIGO.length, 32) // 31 de producción + L de la copia
  for (const ambiguo of '0O1I') assert.ok(!ALFABETO_CODIGO.includes(ambiguo))
  assert.ok(ALFABETO_CODIGO.includes('L'))
  assert.equal(normalizarCodigo('LLLLL-LLLLL'), 'LLLLL-LLLLL')
  assert.equal(normalizarCodigo('abcde-23456'), CODIGO)
  assert.equal(normalizarCodigo('ABCDE23456'), CODIGO)
  assert.equal(normalizarCodigo('  abcde 23456 '), CODIGO)
  assert.equal(normalizarCodigo('ABC-DE23456'), CODIGO)
})

test('normalización: símbolos fuera del alfabeto y largos inválidos → null', () => {
  for (const malo of ['ABCDE-23450', 'ABCDE-2345O', 'ABCDE-23451', 'ABCDE-2345I',
    'ABCDE-2345', 'ABCDE-234567', '', null, undefined, '!!!!!-!!!!!'])
    assert.equal(normalizarCodigo(malo), null, String(malo))
})

test('formateo al tipear: guion tras 5, mayúsculas, filtra ambiguos, tope 10', () => {
  assert.equal(formatearEntradaCodigo('abcde2'), 'ABCDE-2')
  assert.equal(formatearEntradaCodigo('abcde23456'), CODIGO)
  assert.equal(formatearEntradaCodigo('a0o1ibcde23456'), 'ABCDE-23456')
  assert.equal(formatearEntradaCodigo('abcde23456789'), CODIGO)
  assert.equal(formatearEntradaCodigo(''), '')
})

test('payload QR: prefijo exacto y formato válido; QR ajeno → null sin red', () => {
  assert.equal(codigoDesdePayloadQR('BRIBAY-MMV:' + CODIGO), CODIGO)
  assert.equal(codigoDesdePayloadQR('BRIBAY-MMV:abcde23456'), CODIGO)
  for (const ajeno of ['https://ejemplo.com', CODIGO, 'bribay-mmv:' + CODIGO,
    'BRIBAY-MMV:', 'BRIBAY-MMV:ABCDE-23450', 'BRIBAY-MMV:' + CODIGO + 'X', '', null])
    assert.equal(codigoDesdePayloadQR(ajeno), null, String(ajeno))
})

test('escáner QR: crearDetector pide qr_code y sin soporte guía a tipear', async () => {
  let usados
  class D {
    static async getSupportedFormats() { return ['qr_code', 'ean_13'] }
    constructor(o) { usados = o.formats }
  }
  await crearDetector({BarcodeDetector: D}, undefined, {formatos: ['qr_code']})
  assert.deepEqual(usados, ['qr_code'])
  class Sin {
    static async getSupportedFormats() { return ['ean_13'] }
  }
  await assert.rejects(
    crearDetector({BarcodeDetector: Sin}, undefined, {formatos: ['qr_code']}),
    /no lee códigos QR.*Tipeá el código/
  )
  await assert.rejects(
    crearDetector({}, undefined, {formatos: ['qr_code']}),
    /Tipeá el código/
  )
  // Alimentos intacto por defecto.
  await crearDetector({BarcodeDetector: D})
  assert.deepEqual(usados, ['ean_13'])
})

test('escáner QR: leerCuadro con validador propio ignora QR ajenos', async () => {
  const detector = {detect: async () => [{rawValue: 'https://ejemplo.com'}, {rawValue: 'BRIBAY-MMV:' + CODIGO}]}
  assert.equal(await leerCuadro(detector, {}, codigoDesdePayloadQR), CODIGO)
  const ajeno = {detect: async () => [{rawValue: 'WIFI:T:WPA;S:casa;;'}]}
  assert.equal(await leerCuadro(ajeno, {}, codigoDesdePayloadQR), null)
  assert.match(mensajeCamara({name: 'NotAllowedError'}, 'Tipeá el código.'), /permiso.*Tipeá el código/)
  assert.match(mensajeCamara({name: 'NotFoundError'}, 'Tipeá el código.'), /Tipeá el código/)
})

test('canje: POST text/plain {a,p} a la constante /exec, guarda token y meta', async () => {
  const storage = storageFalso()
  let pedido
  const s = servicioCon(async (url, opts) => {
    pedido = {url, opts}
    return respJson({ok: true, token: 'tok-1', vence_en: '2027-01-18T12:00:00.000Z', socio: {id: 7, nombre: 'Cooper'}})
  }, storage)
  const r = await s.canjear('abcde23456', 'Mi teléfono')
  assert.equal(pedido.url, BRIBAY_URL)
  assert.match(BRIBAY_URL, /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/)
  assert.equal(pedido.opts.method, 'POST')
  assert.equal(pedido.opts.headers['Content-Type'], 'text/plain;charset=utf-8')
  assert.deepEqual(JSON.parse(pedido.opts.body), {a: 'mmvCodigoCanjear', p: {codigo: CODIGO, etiqueta: 'Mi teléfono'}})
  assert.ok(pedido.opts.signal instanceof AbortSignal)
  assert.equal(storage.m.get(CLAVE_TOKEN), 'tok-1')
  assert.deepEqual(JSON.parse(storage.m.get(CLAVE_META)), {
    nombre: 'Cooper', etiqueta: 'Mi teléfono',
    vinculado_el: '2026-12-19T12:00:00.000Z', vence_en: '2027-01-18T12:00:00.000Z'
  })
  assert.equal(r.meta.nombre, 'Cooper')
  assert.equal(s.estado().vinculado, true)
})

test('canje: formato inválido no toca la red', async () => {
  let llamadas = 0
  const s = servicioCon(async () => { llamadas++; return respJson({ok: true}) })
  await assert.rejects(s.canjear('ABCDE-23450', 'x'), e => e.codigo === 'CODIGO_FORMATO')
  assert.equal(llamadas, 0)
})

test('errores genéricos: CODIGO_INVALIDO, OCUPADO, red y timeout se distinguen sin filtrar detalle', async () => {
  const invalido = servicioCon(async () => respJson({ok: false, error: 'CODIGO_INVALIDO'}))
  await assert.rejects(invalido.canjear(CODIGO, 'x'),
    e => e.codigo === 'CODIGO_INVALIDO' && /Código no válido o vencido/.test(e.message) && /esperá un minuto/.test(e.message))
  const ocupado = servicioCon(async () => respJson({ok: false, error: 'OCUPADO'}))
  await assert.rejects(ocupado.canjear(CODIGO, 'x'), e => e.codigo === 'OCUPADO')
  const red = servicioCon(async () => { throw new Error('socket secreto') })
  await assert.rejects(red.canjear(CODIGO, 'x'),
    e => e.codigo === 'RED' && !e.message.includes('secreto'))
  const noJson = servicioCon(async () => ({ok: true, json: async () => { throw new Error('html') }}))
  await assert.rejects(noJson.canjear(CODIGO, 'x'), e => e.codigo === 'RED')
  // Timeout: fetch que solo responde al abortar.
  const lento = crearServicioBribay({
    storage: storageFalso(), timeoutMs: 10,
    fetchFn: (url, opts) => new Promise((_, rej) => opts.signal.addEventListener('abort', () => rej(new Error('abort'))))
  })
  await assert.rejects(lento.canjear(CODIGO, 'x'), e => e.codigo === 'TIMEOUT')
})

test('rutina: NO_AUTORIZADO no borra el token; sin vínculo no toca la red', async () => {
  const storage = storageFalso({[CLAVE_TOKEN]: 'tok-viejo'})
  const s = servicioCon(async () => respJson({ok: false, error: 'NO_AUTORIZADO'}), storage)
  await assert.rejects(s.leerRutinaDia(),
    e => e.codigo === 'NO_AUTORIZADO' && /dejó de ser válida/.test(e.message))
  assert.equal(storage.m.get(CLAVE_TOKEN), 'tok-viejo')
  let llamadas = 0
  const sin = servicioCon(async () => { llamadas++; return respJson({ok: true}) })
  await assert.rejects(sin.leerRutinaDia(), e => e.codigo === 'SIN_VINCULO')
  assert.equal(llamadas, 0)
})

test('rutina null y con bloques: normalización, hechos por igualdad exacta', async () => {
  const storage = storageFalso({[CLAVE_TOKEN]: 'tok'})
  const nula = servicioCon(async () => respJson({ok: true, rutina: null, hechos: [], socio: {nombre: 'Cooper'}}), storage)
  assert.deepEqual((await nula.leerRutinaDia()).rutina, null)
  const con = servicioCon(async () => respJson({
    ok: true, socio: {nombre: 'Cooper'},
    rutina: {fecha: '2026-12-19', titulo: 'Cross', modo: '', actualizada: 'x', bloques: [
      {t: 'Movilidad', ejercicios: ['Gato', 'Puente'], modo: 'calent', params: {trab: 40, rondas: 2, basura: 'x'}},
      {t: 'EMOM 12', ejercicios: ['Gato', 'Swing'], modo: 'emom', params: {rondas: 12, cada: 60}}
    ]},
    hechos: ['Gato', 'No existe', 'Gato']
  }), storage)
  const r = await con.leerRutinaDia()
  assert.deepEqual(r.hechos, ['Gato'])
  assert.equal(esHechoBribay('Gato', r.hechos), true) // tilde en ambas apariciones
  assert.equal(esHechoBribay('gato', r.hechos), false) // igualdad exacta
  assert.deepEqual(r.rutina.bloques[0].params, {trab: 40, rondas: 2})
  assert.equal(normalizarRutina('basura', []), null)
  assert.deepEqual(normalizarRutina(null, ['x']), {rutina: null, hechos: []})
})

test('renovación: reemplaza el token antes de devolver y actualiza vence_en', async () => {
  const storage = storageFalso({
    [CLAVE_TOKEN]: 'tok-viejo',
    [CLAVE_META]: JSON.stringify({nombre: 'Cooper', vinculado_el: '2026-12-19T12:00:00.000Z', vence_en: '2026-12-26T12:00:00.000Z'})
  })
  const s = servicioCon(async (url, opts) => {
    assert.equal(JSON.parse(opts.body).p.token, 'tok-viejo')
    return respJson({ok: true, rutina: null, hechos: [], token: 'tok-nuevo', vence_en: '2027-01-25T12:00:00.000Z', socio: {nombre: 'Cooper'}})
  }, storage)
  await s.leerRutinaDia()
  assert.equal(storage.m.get(CLAVE_TOKEN), 'tok-nuevo')
  const meta = JSON.parse(storage.m.get(CLAVE_META))
  assert.equal(meta.vence_en, '2027-01-25T12:00:00.000Z')
  assert.equal(meta.nombre, 'Cooper')
})

test('renovación perdida o escritura fallida: el token viejo sigue sirviendo', async () => {
  // Respuesta perdida en red: no se toca el token guardado.
  const storage = storageFalso({[CLAVE_TOKEN]: 'tok-viejo'})
  const caida = servicioCon(async () => { throw new Error('red') }, storage)
  await assert.rejects(caida.leerRutinaDia(), e => e.codigo === 'RED')
  assert.equal(storage.m.get(CLAVE_TOKEN), 'tok-viejo')
  // Escritura local que falla (cuota): la tarjeta igual recibe la rutina.
  const lleno = storageFalso({[CLAVE_TOKEN]: 'tok-viejo'})
  lleno.setItem = () => { throw new Error('quota') }
  const s = servicioCon(async () => respJson({
    ok: true, rutina: null, hechos: [], token: 'tok-nuevo', vence_en: '2027-01-25T12:00:00.000Z', socio: {nombre: 'Cooper'}
  }), lleno)
  assert.equal((await s.leerRutinaDia()).rutina, null)
  assert.equal(lleno.m.get(CLAVE_TOKEN), 'tok-viejo')
})

test('concurrencia: dos lecturas simultáneas = una llamada; canje y lectura se serializan', async () => {
  const storage = storageFalso({[CLAVE_TOKEN]: 'tok'})
  let llamadas = 0
  const s = servicioCon(async () => {
    llamadas++
    await new Promise(r => setTimeout(r, 20))
    return respJson({ok: true, rutina: null, hechos: [], socio: {nombre: 'Cooper'}})
  }, storage)
  const [a, b] = await Promise.all([s.leerRutinaDia(), s.leerRutinaDia()])
  assert.equal(llamadas, 1)
  assert.equal(a, b)
  await s.leerRutinaDia() // terminada la anterior, una nueva sí llama
  assert.equal(llamadas, 2)

  // Mutex: el canje no arranca hasta que termina la lectura en vuelo.
  const orden = []
  const s2 = servicioCon(async (url, opts) => {
    const accion = JSON.parse(opts.body).a
    orden.push('inicio:' + accion)
    await new Promise(r => setTimeout(r, 15))
    orden.push('fin:' + accion)
    return accion === 'mmvRutinaDia'
      ? respJson({ok: true, rutina: null, hechos: [], socio: {nombre: 'Cooper'}})
      : respJson({ok: true, token: 'tok-2', vence_en: '2027-01-18T12:00:00.000Z', socio: {nombre: 'Cooper'}})
  }, storage)
  await Promise.all([s2.leerRutinaDia(), s2.canjear(CODIGO, 'Mi teléfono')])
  assert.deepEqual(orden, ['inicio:mmvRutinaDia', 'fin:mmvRutinaDia', 'inicio:mmvCodigoCanjear', 'fin:mmvCodigoCanjear'])
  assert.equal(storage.m.get(CLAVE_TOKEN), 'tok-2')
})

test('meta corrupta o parcial se descarta por campo; desvincular borra token y meta', async () => {
  assert.equal(validarMeta('no-json{'), null)
  assert.equal(validarMeta('[1,2]'), null)
  assert.equal(validarMeta(null), null)
  assert.deepEqual(
    validarMeta({nombre: '  Cooper  ', etiqueta: 42, vinculado_el: 'ayer', vence_en: '2027-01-18T12:00:00.000Z'}),
    {nombre: 'Cooper', vence_en: '2027-01-18T12:00:00.000Z'}
  )
  const storage = storageFalso({[CLAVE_TOKEN]: 'tok', [CLAVE_META]: 'corrupta{'})
  const s = servicioCon(async () => respJson({ok: true}), storage)
  assert.deepEqual(s.estado(), {vinculado: true, meta: null})
  await s.desvincular()
  assert.equal(storage.m.has(CLAVE_TOKEN), false)
  assert.equal(storage.m.has(CLAVE_META), false)
  assert.equal(s.estado().vinculado, false)
})

test('backup: token/meta fuera de AJUSTES; export no los contiene e import inyectado no los escribe', () => {
  assert.ok(!AJUSTES.includes('bribay_token'))
  assert.ok(!AJUSTES.includes('bribay_meta'))
  const guardado = {bribay_token: 'SECRETO', bribay_meta: '{"nombre":"Cooper"}', meta: '2500', key: 'IA'}
  const exportado = ajustesDe(k => guardado[k])
  assert.deepEqual(exportado, {meta: '2500'})
  assert.ok(!JSON.stringify(exportado).includes('SECRETO'))
  const aplicables = ajustesAplicables({bribay_token: 'SECRETO', bribay_meta: '{}', mv_bribay_token: 'X', meta: '2600'})
  assert.deepEqual(aplicables, [['meta', '2600']])
})

test('mapeo rutina→sesión: tipos por modo/título, params en rango, estructura limpia', () => {
  const sesion = sesionDesdeRutinaBribay({bloques: [
    {t: 'Movilidad', ejercicios: ['Gato'], modo: 'calent', params: {trab: 40, rondas: 2}},
    {t: 'Calentamiento', ejercicios: ['Trote']},
    {t: 'EMOM 12', ejercicios: ['Swing'], modo: 'emom', params: {rondas: 12, cada: 60}},
    {t: 'AMRAP', ejercicios: ['Burpees'], modo: 'amrap', params: {min: 10}},
    {t: 'For Time', ejercicios: ['Remo'], modo: 'fortime', params: {capMin: 15}},
    {t: 'Tabata a elección (video)', ejercicios: ['Plancha'], modo: 'libre', params: {}}
  ]})
  assert.equal(sesion.origen, 'bribay')
  assert.deepEqual(sesion.bloques.map(b => b.tipo), ['warmup', 'warmup', 'emom', 'amrap', 'forTime', 'libre'])
  assert.deepEqual(sesion.bloques[0], {tipo: 'warmup', nombre: 'Movilidad', ejercicios: ['Gato'], trab: 40, rond: 2})
  assert.deepEqual(sesion.bloques[2], {tipo: 'emom', nombre: 'EMOM 12', ejercicios: ['Swing'], intervalo: 60, rond: 12})
  assert.equal(sesion.bloques[3].minutos, 10)
  assert.equal(sesion.bloques[4].minutos, 15)
  // Sin params no se inventan tiempos; sin tildes ni registros.
  assert.ok(!('minutos' in sesion.bloques[5]) && !('reg' in sesion.bloques[5]))
  // Compatible con mv_sesion/historial/backup: haySesionEnCurso la acepta.
  assert.equal(haySesionEnCurso(JSON.stringify(sesion)), true)
  assert.equal(origenValido('bribay'), 'bribay')
  assert.equal(etiquetaOrigen('bribay'), 'Rutina de Bribay')
})

test('mapeo: params fuera de rango o no numéricos se descartan; claves MMV también', () => {
  assert.deepEqual(paramsSanos({minutos: 0, intervalo: 5, trab: 9999, desc: '20', rond: 31}), {})
  assert.deepEqual(paramsSanos({minutos: 181, intervalo: 601, trab: 4, desc: 601, rond: 0}), {})
  assert.deepEqual(paramsSanos({minutos: 20, intervalo: 60, trab: 20, desc: 10, rond: 8}),
    {minutos: 20, intervalo: 60, trab: 20, desc: 10, rond: 8})
  assert.deepEqual(paramsSanos(null), {})
  assert.deepEqual(paramsSanos({min: '12', capMin: 15}), {minutos: 15})
  assert.equal(tipoDesdeBloqueBribay({t: 'Intervalos', modo: 'inter'}), 'tabata')
  assert.equal(tipoDesdeBloqueBribay({t: 'Bloque raro'}), 'amrap')
  assert.equal(tipoDesdeBloqueBribay({t: 'Tabata'}), 'tabata')
  assert.equal(sesionDesdeRutinaBribay(null), null)
  assert.equal(sesionDesdeRutinaBribay({bloques: []}), null)
})

test('higiene: el servicio no loguea ni usa innerHTML; la UI no muestra el token', () => {
  const servicio = readFileSync(new URL('../src/services/bribay.js', import.meta.url), 'utf8')
  assert.ok(!/console\./.test(servicio))
  for (const ruta of ['../src/features/bribay/SeccionBribay.jsx', '../src/features/bribay/TarjetaBribay.jsx']) {
    const ui = readFileSync(new URL(ruta, import.meta.url), 'utf8')
    assert.ok(!ui.includes('dangerouslySetInnerHTML'), ruta)
    assert.ok(!ui.includes('mv_bribay_token'), ruta + ' no toca la clave del token')
    assert.ok(!/console\./.test(ui), ruta)
  }
})
