// Servicio de sesión GPS + Dexie v12 + backup: fake-indexeddb y GPS falso.
import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import Dexie from 'dexie'
import {crearMotorGps} from '../src/services/motorGps.js'
import {crearGpsNativo, esYaIniciado} from '../src/platform/gpsNativo.js'
import {ESQUEMA_BACKUP, validarContenidoBackup} from '../src/domain/backup.js'

const mem = {}
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: k => mem[k] ?? null,
    setItem: (k, v) => (mem[k] = String(v)),
    removeItem: k => delete mem[k]
  }
})
globalThis.dispatchEvent = () => true

const obtenerDb = async () => (await import('../src/data/db.js')).db
async function limpiar() {
  const db = await obtenerDb()
  await db.open()
  await db.sesionesGps.clear()
  await db.puntosGps.clear()
  return db
}

function gpsFalso() {
  return {
    puntos: [],
    proximoId: 1,
    iniciado: false,
    inicios: 0,
    detenciones: 0,
    borrados: [],
    fallarInicio: null,
    agregar(n, tiempoBase, pasoMs = 1000) {
      for (let i = 0; i < n; i++)
        this.puntos.push({
          id: this.proximoId++,
          time: tiempoBase + i * pasoMs,
          latitude: -34.8,
          longitude: -56.1,
          accuracy: 4
        })
    },
    async iniciar() {
      this.inicios++
      if (this.fallarInicio) throw this.fallarInicio
      if (this.iniciado) throw new Error('Service already started')
      this.iniciado = true
      return {ok: true, yaIniciado: false}
    },
    async detener() {
      this.detenciones++
      this.iniciado = false
    },
    async leerPagina(afterId = 0, limit = 1000) {
      const entradas = this.puntos.filter(p => p.id > afterId).slice(0, limit)
      return {entradas, afterId, ultimoId: entradas.at(-1)?.id ?? afterId, hayMas: entradas.length >= limit}
    },
    async borrarRegistro(upToId) {
      this.borrados.push(upToId)
      this.puntos = upToId == null ? [] : this.puntos.filter(p => p.id > upToId)
    }
  }
}

function motor(db, gps, reloj, extra = {}) {
  let n = 0
  return crearMotorGps({
    db,
    gps,
    ahora: () => reloj.t,
    idNuevo: () => `sesion-${++n}`,
    ...extra
  })
}

test('migración v11 → v12 conserva datos y las tablas nuevas viajan en el backup', async () => {
  const viejo = new Dexie('mv')
  viejo.version(11).stores({habitos: 'fecha', rutas: '++id,fecha,tipo'})
  await viejo.open()
  await viejo.habitos.put({fecha: '2026-12-14', agua: 1000})
  await viejo.rutas.add({fecha: '2026-12-14', tipo: 'caminata', distM: 3000})
  viejo.close()

  const {db, TABLAS} = await import('../src/data/db.js')
  await db.open()
  assert.equal(db.verno, 12)
  assert.equal((await db.habitos.get('2026-12-14')).agua, 1000)
  assert.equal(await db.rutas.count(), 1)
  assert.ok(TABLAS.includes('sesionesGps') && TABLAS.includes('puntosGps'))
  assert.deepEqual(ESQUEMA_BACKUP.sesionesGps, {pk: 'id'})
  assert.deepEqual(ESQUEMA_BACKUP.puntosGps, {autoId: true})
  assert.equal(db.sesionesGps.schema.primKey.name, 'id')
  assert.equal(db.sesionesGps.schema.primKey.auto, false)
  assert.equal(db.puntosGps.schema.primKey.auto, true)

  await db.sesionesGps.put({id: 's1', tipo: 'caminata', estado: 'activa', pausas: [], cortes: []})
  await db.puntosGps.add({sessionId: 's1', pointId: 7, time: 123, latitude: -34.8, longitude: -56.1})
  const {armarBackup, restaurar} = await import('../src/data/backup.js')
  const copia = JSON.parse(JSON.stringify(await armarBackup()))
  assert.equal(copia.sesionesGps.length, 1)
  assert.equal(copia.puntosGps.length, 1)
  assert.equal(validarContenidoBackup(copia).ok, true)
  await db.sesionesGps.clear()
  await db.puntosGps.clear()
  await restaurar(copia)
  assert.equal((await db.sesionesGps.get('s1')).estado, 'activa')
  assert.equal((await db.puntosGps.toArray())[0].pointId, 7)
})

test('gpsNativo: ya iniciado normalizado y leerPagina', async () => {
  assert.equal(esYaIniciado(new Error('Service already started')), true)
  assert.equal(esYaIniciado({code: 'ALREADY_RUNNING'}), true)
  assert.equal(esYaIniciado(new Error('permiso denegado')), false)
  const plugin = {
    start: async () => {
      throw new Error('Service already started')
    },
    getLocationLog: async ({afterId, limit}) => ({
      entries: [{id: afterId + 1, time: 1}].slice(0, limit)
    })
  }
  const gps = crearGpsNativo(plugin, () => true)
  assert.deepEqual(await gps.iniciar(), {ok: true, yaIniciado: true})
  const pagina = await gps.leerPagina(41, 1000)
  assert.equal(pagina.ultimoId, 42)
  assert.equal(pagina.hayMas, false)
})

test('doble inicio concurrente: una sesión y un solo start nativo', async () => {
  const db = await limpiar()
  const gps = gpsFalso()
  const m = motor(db, gps, {t: 1_000_000})
  const [a, b] = await Promise.all([m.iniciar('caminata'), m.iniciar('caminata')])
  assert.equal(a.ok, true)
  assert.equal(b.ok, true)
  assert.equal(b.yaExistia, true)
  assert.equal(a.sesion.id, b.sesion.id)
  assert.equal(a.sesion.estado, 'activa')
  assert.equal(gps.inicios, 1)
  assert.equal(await db.sesionesGps.count(), 1)
  const c = await m.iniciar('bicicleta')
  assert.equal(c.yaExistia, true)
  assert.equal(c.aviso, 'tipo-distinto')
  assert.equal(gps.inicios, 1)
})

test('huérfano: registro no vacío sin sesión bloquea el inicio y no se borra solo', async () => {
  const db = await limpiar()
  const gps = gpsFalso()
  gps.agregar(3, 500_000)
  const m = motor(db, gps, {t: 1_000_000})
  const r = await m.iniciar('caminata')
  assert.equal(r.ok, false)
  assert.equal(r.motivo, 'huerfano')
  assert.equal(r.resumen.cantidadPuntos, 3)
  assert.equal(r.resumen.ultimoId, 3)
  assert.equal(gps.inicios, 0)
  assert.equal(gps.puntos.length, 3)
  assert.equal(await db.sesionesGps.count(), 0)
  const rec = await m.recuperar()
  assert.equal(rec.huerfano, true)
  assert.deepEqual(rec.opciones, ['descartar-huerfano'])
  assert.equal((await m.recuperar('descartar-huerfano')).ok, true)
  assert.equal(gps.puntos.length, 0)
  assert.equal((await m.iniciar('caminata')).ok, true)
})

test('paginación idempotente: upsert por (sessionId, pointId) con avance persistido', async () => {
  const db = await limpiar()
  const gps = gpsFalso()
  const reloj = {t: 1_000_000}
  const m = motor(db, gps, reloj, {limitePagina: 2})
  const {sesion} = await m.iniciar('caminata')
  gps.agregar(5, reloj.t)
  const s1 = await m.sincronizar()
  assert.equal(s1.nuevos, 5)
  assert.equal(s1.sesion.lastProcessedId, 5)
  assert.equal(s1.sesion.totalPuntos, 5)
  assert.equal(await db.puntosGps.count(), 5)
  const s2 = await m.sincronizar()
  assert.equal(s2.nuevos, 0)
  // Corte simulado: el avance se pierde y se reprocesa todo; no duplica.
  await db.sesionesGps.update(sesion.id, {lastProcessedId: 0, totalPuntos: 5})
  const s3 = await m.sincronizar()
  assert.equal(s3.nuevos, 0)
  assert.equal(s3.actualizados, 5)
  assert.equal(await db.puntosGps.count(), 5)
  const puntos = await m.puntosDe(sesion.id)
  assert.deepEqual(puntos.map(p => p.pointId), [1, 2, 3, 4, 5])
  assert.ok(puntos.every(p => p.sessionId === sesion.id && p.latitude === -34.8))
})

test('pausa/reanudar: intervalo con desfaseMs y aviso de pausa larga sin destruir', async () => {
  const db = await limpiar()
  const gps = gpsFalso()
  const reloj = {t: 1_000_000}
  const m = motor(db, gps, reloj)
  await m.iniciar('caminata')
  gps.agregar(2, reloj.t - 90_000) // reloj del punto 90 s atrás
  const p = await m.pausar()
  assert.equal(p.ok, true)
  assert.equal(p.sesion.estado, 'pausada')
  assert.equal(p.sesion.pausas[0].inicioMs, reloj.t)
  assert.equal(p.sesion.pausas[0].desfaseMs, 89_000) // ahora − time del último punto
  assert.equal((await m.pausar()).sinCambios, true)
  reloj.t += 21 * 60_000
  const est = await m.estado()
  assert.equal(est.pausaLarga, true)
  assert.equal(est.sesion.estado, 'pausada')
  const r = await m.reanudar()
  assert.equal(r.sesion.estado, 'activa')
  assert.equal(r.sesion.pausas[0].finMs, reloj.t)
  assert.equal((await m.reanudar()).sinCambios, true)
  assert.equal(gps.detenciones, 0) // pausar no detiene el servicio nativo
})

test('fallo de guardado no borra el registro y el reintento retoma en guardado', async () => {
  const db = await limpiar()
  const gps = gpsFalso()
  const reloj = {t: 1_000_000}
  const actividades = new Map()
  let llamadas = 0
  const guardarActividad = async ({id, puntos}) => {
    llamadas++
    if (llamadas === 1) throw new Error('disco lleno')
    actividades.set(id, {id, nPuntos: puntos.length})
  }
  const m = motor(db, gps, reloj, {guardarActividad})
  const {sesion} = await m.iniciar('bicicleta')
  gps.agregar(4, reloj.t)
  const f1 = await m.finalizar()
  assert.equal(f1.ok, false)
  assert.equal(f1.motivo, 'guardado')
  assert.equal(f1.sesion.estado, 'finalizando')
  assert.equal(f1.sesion.fase, 'guardado')
  assert.equal(gps.puntos.length, 4) // registro intacto
  assert.equal(gps.borrados.length, 0)
  const f2 = await m.finalizar()
  assert.equal(f2.ok, true)
  assert.equal(f2.sesion.estado, 'cerrada')
  assert.equal(f2.actividadId, sesion.id)
  assert.equal(gps.puntos.length, 0)
  assert.equal(actividades.size, 1)
  assert.equal(actividades.get(sesion.id).nPuntos, 4)
})

test('finalizar dos veces (y corte tras guardar) deja una sola actividad', async () => {
  const db = await limpiar()
  const gps = gpsFalso()
  const reloj = {t: 1_000_000}
  const actividades = new Map()
  let llamadas = 0
  const guardarActividad = async ({id}) => {
    llamadas++
    actividades.set(id, {id}) // upsert por id = id de sesión
  }
  const m = motor(db, gps, reloj, {guardarActividad})
  const {sesion} = await m.iniciar('caminata')
  gps.agregar(3, reloj.t)
  assert.equal((await m.finalizar()).ok, true)
  const otra = await m.finalizar()
  assert.equal(otra.ok, true)
  assert.equal(otra.sinCambios, true)
  assert.equal(llamadas, 1)
  // Corte entre guardar y persistir la fase: se reintenta el guardado con el mismo id.
  await db.sesionesGps.update(sesion.id, {estado: 'finalizando', destino: 'cerrada', fase: 'guardado'})
  assert.equal((await m.finalizar()).ok, true)
  assert.equal(llamadas, 2)
  assert.equal(actividades.size, 1)
  assert.equal((await db.sesionesGps.get(sesion.id)).estado, 'cerrada')
})

test('sin guardarActividad queda finalizando en guardado, sin borrar; otra instancia retoma', async () => {
  const db = await limpiar()
  const gps = gpsFalso()
  const reloj = {t: 1_000_000}
  const m = motor(db, gps, reloj)
  await m.iniciar('caminata')
  gps.agregar(2, reloj.t)
  const f = await m.finalizar()
  assert.equal(f.ok, false)
  assert.equal(f.motivo, 'guardarActividad-ausente')
  assert.equal(f.pendiente, 'guardado')
  assert.equal(gps.puntos.length, 2)
  const actividades = new Map()
  const m2 = motor(db, gps, reloj, {guardarActividad: async ({id}) => actividades.set(id, {id})})
  const rec = await m2.recuperar()
  assert.deepEqual(rec.opciones, ['guardar'])
  assert.equal(rec.fase, 'guardado')
  assert.equal((await m2.recuperar('guardar')).ok, true)
  assert.equal(actividades.size, 1)
  assert.equal(gps.puntos.length, 0)
})

test('recuperar: servicio vivo adopta sin start; sin vivo exige tramo nuevo con corte', async () => {
  const db = await limpiar()
  const gps = gpsFalso()
  const reloj = {t: 1_000_000}
  const m = motor(db, gps, reloj)
  await m.iniciar('caminata')
  gps.agregar(3, reloj.t)
  const m2 = motor(db, gps, reloj) // reapertura de la app
  const rec = await m2.recuperar()
  assert.equal(rec.haySesion, true)
  assert.equal(rec.servicioVivo, true)
  assert.equal(rec.puedeContinuar, true)
  assert.deepEqual(rec.opciones, ['continuar', 'guardar', 'descartar'])
  assert.equal((await m2.continuar()).ok, true)
  assert.equal(gps.inicios, 1)
  reloj.t += 10 * 60_000 // sin puntos nuevos: ya no parece vivo
  const rec2 = await m2.recuperar()
  assert.equal(rec2.servicioVivo, false)
  assert.equal(rec2.continuarRequiereTramoNuevo, true)
  const no = await m2.continuar()
  assert.equal(no.ok, false)
  assert.equal(no.motivo, 'servicio-no-vivo')
  const si = await m2.continuar({tramoNuevo: true})
  assert.equal(si.ok, true)
  assert.equal(si.sesion.cortes.length, 1)
  assert.equal(si.sesion.cortes[0].motivo, 'recuperacion-tramo-nuevo')
  assert.equal(si.yaIniciado, true) // el falso seguía iniciado: normalizado, no error crudo
})

test('descartar: stop + clear + descartada, idempotente, y se puede empezar de nuevo', async () => {
  const db = await limpiar()
  const gps = gpsFalso()
  const reloj = {t: 1_000_000}
  const m = motor(db, gps, reloj)
  const {sesion} = await m.iniciar('caminata')
  gps.agregar(3, reloj.t)
  await m.sincronizar()
  const d = await m.descartar()
  assert.equal(d.ok, true)
  assert.equal(d.sesion.estado, 'descartada')
  assert.equal(gps.detenciones, 1)
  assert.equal(gps.puntos.length, 0)
  assert.equal(await db.puntosGps.where('sessionId').equals(sesion.id).count(), 0)
  assert.equal((await m.descartar()).sinCambios, true)
  assert.equal((await m.iniciar('caminata')).ok, true)
})

test('iniciando vencida se descarta sola; iniciando reciente no crea otra', async () => {
  const db = await limpiar()
  const gps = gpsFalso()
  const reloj = {t: 1_000_000}
  await db.sesionesGps.put({
    id: 'fantasma', tipo: 'caminata', estado: 'iniciando', creadaEn: reloj.t - 31_000,
    baseId: 0, lastProcessedId: 0, pausas: [], cortes: []
  })
  const m = motor(db, gps, reloj)
  const r = await m.iniciar('caminata')
  assert.equal(r.ok, true)
  assert.equal((await db.sesionesGps.get('fantasma')).estado, 'descartada')
  await limpiar()
  await db.sesionesGps.put({
    id: 'en-curso', tipo: 'caminata', estado: 'iniciando', creadaEn: reloj.t - 5_000,
    baseId: 0, lastProcessedId: 0, pausas: [], cortes: []
  })
  const r2 = await m.iniciar('caminata')
  assert.equal(r2.ok, true)
  assert.equal(r2.yaExistia, true)
  assert.equal(r2.sesion.id, 'en-curso')
})

test('si el GPS no arranca no queda sesión fantasma y se puede reintentar', async () => {
  const db = await limpiar()
  const gps = gpsFalso()
  gps.fallarInicio = new Error('permiso denegado')
  const m = motor(db, gps, {t: 1_000_000})
  const r = await m.iniciar('caminata')
  assert.equal(r.ok, false)
  assert.equal(r.motivo, 'gps')
  assert.equal(r.sesion.estado, 'descartada')
  gps.fallarInicio = null
  assert.equal((await m.iniciar('caminata')).ok, true)
})
