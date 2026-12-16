// MMV · servicio de sesión GPS (motor). Sin UI y sin dominio: el cálculo de
// distancia/ritmo vive en src/domain y el guardado de la actividad se inyecta.
//
// Garantías (informe motor GPS 2026-12-15 §4.1–4.2):
// - Toda operación es idempotente y pasa por una cola serializada; la garantía
//   que sobrevive a la recreación de la WebView es la máquina de estados
//   persistida en Dexie: iniciando → activa ⇄ pausada → finalizando(fase) →
//   cerrada/descartada, con transiciones en transacción.
// - La fuente de verdad es el registro nativo paginado (leerPagina). Los puntos
//   se guardan por upsert (sessionId, pointId) y el avance lastProcessedId va
//   en la misma transacción que la página: reprocesar no duplica ni pierde.
// - Registro nativo no vacío sin sesión abierta = huérfano: no se mezcla con
//   una salida nueva ni se borra solo; se resuelve antes (descartarHuerfano).
// - Finalizar avanza por fases persistidas stop → lectura → guardado → clear →
//   cierre. La actividad se guarda por upsert con id = id de sesión (contrato
//   de guardarActividad); si el guardado falla, el registro nativo NO se borra.
// - Pausar no detiene el servicio nativo; registra el intervalo con su
//   desfaseMs (ahora − time del último punto) para clasificar puntos en el
//   borde de la pausa. Pausa > 20 min solo avisa (pausaLarga), no destruye.
//
// Todas las operaciones devuelven objetos {ok, ...}; los errores del GPS o del
// guardado vuelven como {ok:false, motivo, error} con la fase intacta para
// reintentar, nunca como error crudo del plugin.

export const ESTADOS_ABIERTOS_GPS = ['iniciando', 'activa', 'pausada', 'finalizando']
export const INICIANDO_VENCE_MS = 30_000
export const PAUSA_LARGA_MS = 20 * 60_000
export const UMBRAL_VIVO_MS = 180_000
const DESFASE_FRESCO_MS = 10 * 60_000

const mensaje = e => String(e?.message || e || 'error desconocido')
const esYaIniciado = e =>
  /already[ _-]?(started|running)|service[ _-]?already|ya[ _-]?(iniciado|en marcha)/i.test(
    `${e?.code ?? ''} ${e?.message ?? e ?? ''}`
  )
const esNoIniciado = e =>
  /not[ _-]?(started|running)|already[ _-]?stopped|no[ _-]?iniciado/i.test(
    `${e?.code ?? ''} ${e?.message ?? e ?? ''}`
  )
const idPorDefecto = () =>
  globalThis.crypto?.randomUUID?.() ??
  `gps-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

export function crearMotorGps({
  db,
  gps,
  ahora = () => Date.now(),
  idNuevo = idPorDefecto,
  guardarActividad = null,
  limitePagina = 1000,
  umbralVivoMs = UMBRAL_VIVO_MS
} = {}) {
  if (!db?.sesionesGps || !db?.puntosGps || typeof db.transaction !== 'function')
    throw new TypeError('crearMotorGps: db debe tener sesionesGps, puntosGps y transaction (Dexie v12)')
  if (
    !gps ||
    typeof gps.iniciar !== 'function' ||
    typeof gps.detener !== 'function' ||
    typeof gps.borrarRegistro !== 'function' ||
    (typeof gps.leerPagina !== 'function' && typeof gps.leerRegistro !== 'function')
  )
    throw new TypeError('crearMotorGps: gps debe ofrecer iniciar/detener/borrarRegistro y leerPagina o leerRegistro')
  if (guardarActividad != null && typeof guardarActividad !== 'function')
    throw new TypeError('crearMotorGps: guardarActividad debe ser una función o null')
  const limite = Number.isFinite(limitePagina) && limitePagina > 0 ? Math.floor(limitePagina) : 1000

  // Cola serializada: doble toque = una sola ejecución efectiva por operación.
  let cola = Promise.resolve()
  const encolar = fn => {
    const p = cola.then(fn)
    cola = p.catch(() => {})
    return p
  }

  const sesiones = () => db.sesionesGps
  const porCreacion = (a, b) => (b.creadaEn || 0) - (a.creadaEn || 0)
  async function sesionAbierta() {
    const filas = await sesiones().where('estado').anyOf(ESTADOS_ABIERTOS_GPS).toArray()
    return filas.sort(porCreacion)[0] ?? null
  }
  async function ultimaSesion() {
    const filas = await sesiones().toArray()
    return filas.sort(porCreacion)[0] ?? null
  }
  // Mutación compare-and-set: fn(sesionActual) devuelve los cambios o null (sin tocar).
  async function mutar(id, fn) {
    let resultado = null
    await db.transaction('rw', sesiones(), async () => {
      const actual = await sesiones().get(id)
      if (!actual) return
      const cambios = fn(actual)
      if (!cambios) {
        resultado = actual
        return
      }
      resultado = {...actual, ...cambios, actualizadaEn: ahora()}
      await sesiones().put(resultado)
    })
    return resultado
  }

  function infoPausa(sesion) {
    const abierta = sesion?.pausas?.find(p => p.finMs == null)
    if (sesion?.estado !== 'pausada' || !abierta) return {pausaLarga: false, pausaMs: 0}
    const pausaMs = Math.max(0, ahora() - abierta.inicioMs)
    return {pausaLarga: pausaMs > PAUSA_LARGA_MS, pausaMs}
  }
  const conPausa = (r, sesion) => ({...r, ...infoPausa(sesion)})

  function estimarVivo(sesion) {
    if (!sesion || !Number.isFinite(sesion.ultimoPuntoEn))
      return {servicioVivo: false, antiguedadUltimoPuntoMs: null}
    const antiguedad = ahora() - (sesion.ultimoPuntoEn + (sesion.desfaseMs || 0))
    return {
      servicioVivo: antiguedad <= umbralVivoMs && antiguedad >= -umbralVivoMs,
      antiguedadUltimoPuntoMs: antiguedad
    }
  }

  async function leerPagina(afterId) {
    const r =
      typeof gps.leerPagina === 'function'
        ? await gps.leerPagina(afterId, limite)
        : await gps.leerRegistro(afterId)
    const entradas = Array.isArray(r) ? r : (r?.entradas ?? r?.entries ?? [])
    return {entradas: Array.isArray(entradas) ? entradas : [], hayMas: r?.hayMas}
  }

  // Resumen del registro completo sin guardar nada (detección de huérfano).
  async function resumenRegistro() {
    let desde = 0
    let cantidadPuntos = 0
    let primerId = null
    let ultimoId = null
    let primerPuntoEn = null
    let ultimoPuntoEn = null
    for (;;) {
      const {entradas, hayMas} = await leerPagina(desde)
      const validas = entradas.filter(e => e && Number.isFinite(e.id)).sort((a, b) => a.id - b.id)
      if (!validas.length) break
      const nuevas = validas.filter(e => e.id > desde)
      if (!nuevas.length) break
      cantidadPuntos += nuevas.length
      primerId ??= nuevas[0].id
      if (primerPuntoEn == null && Number.isFinite(nuevas[0].time)) primerPuntoEn = nuevas[0].time
      ultimoId = nuevas.at(-1).id
      if (Number.isFinite(nuevas.at(-1).time)) ultimoPuntoEn = nuevas.at(-1).time
      desde = ultimoId
      if (!(hayMas ?? entradas.length >= limite)) break
    }
    return {
      cantidadPuntos,
      primerId,
      ultimoId,
      primerPuntoEn,
      ultimoPuntoEn,
      duracionSeg:
        primerPuntoEn != null && ultimoPuntoEn != null
          ? Math.max(0, (ultimoPuntoEn - primerPuntoEn) / 1000)
          : 0
    }
  }

  // Sincroniza puntos del registro a Dexie, página a página. Cada página y su
  // avance lastProcessedId se escriben en una sola transacción (upsert por
  // (sessionId, pointId)): reprocesar la misma página da el mismo resultado.
  async function sincronizarInterno(sesion) {
    let actual = sesion
    let nuevos = 0
    let actualizados = 0
    for (;;) {
      const desde = actual.lastProcessedId ?? actual.baseId ?? 0
      const {entradas, hayMas} = await leerPagina(desde)
      const porId = new Map()
      for (const e of entradas)
        if (e && Number.isFinite(e.id) && e.id > desde && e.id > (actual.baseId ?? 0)) porId.set(e.id, e)
      const pagina = [...porId.values()].sort((a, b) => a.id - b.id)
      if (!pagina.length) break
      const maxId = pagina.at(-1).id
      let avanceConcurrente = false
      await db.transaction('rw', sesiones(), db.puntosGps, async () => {
        const enDb = await sesiones().get(actual.id)
        if (!enDb || !ESTADOS_ABIERTOS_GPS.includes(enDb.estado))
          throw Object.assign(new Error('la sesión ya no está abierta'), {codigo: 'sesion-cerrada'})
        if ((enDb.lastProcessedId ?? enDb.baseId ?? 0) !== desde) {
          avanceConcurrente = true // otro proceso avanzó: no pisar, releer
          actual = enDb
          return
        }
        const ids = pagina.map(e => e.id)
        const existentes = await db.puntosGps
          .where('pointId')
          .anyOf(ids)
          .filter(p => p.sessionId === actual.id)
          .toArray()
        const autoIdPorPunto = new Map(existentes.map(p => [p.pointId, p.id]))
        const filas = pagina.map(e => {
          const {id: _pointId, ...resto} = e
          const autoId = autoIdPorPunto.get(e.id)
          return {...resto, ...(autoId != null ? {id: autoId} : {}), sessionId: actual.id, pointId: e.id}
        })
        await db.puntosGps.bulkPut(filas)
        const ultimo = pagina.at(-1)
        const t = ahora()
        const desfaseFresco =
          Number.isFinite(ultimo.time) && Math.abs(t - ultimo.time) <= DESFASE_FRESCO_MS
        actual = {
          ...enDb,
          lastProcessedId: maxId,
          ultimoPointId: maxId,
          ultimoPuntoEn: Number.isFinite(ultimo.time) ? ultimo.time : (enDb.ultimoPuntoEn ?? null),
          totalPuntos: (enDb.totalPuntos || 0) + (filas.length - existentes.length),
          ...(desfaseFresco ? {desfaseMs: t - ultimo.time, desfaseEn: t} : {}),
          actualizadaEn: t
        }
        await sesiones().put(actual)
        nuevos += filas.length - existentes.length
        actualizados += existentes.length
      })
      if (avanceConcurrente) continue
      if (!(hayMas ?? entradas.length >= limite)) break
    }
    return {sesion: actual, nuevos, actualizados}
  }

  const puntosDeInterno = async sessionId =>
    (await db.puntosGps.where('sessionId').equals(sessionId).toArray()).sort(
      (a, b) => a.pointId - b.pointId
    )

  async function arrancarGps() {
    try {
      const r = await gps.iniciar()
      if (r && r.ok === false) return {ok: false, error: mensaje(r.error || 'el GPS no arrancó')}
      return {ok: true, yaIniciado: r?.yaIniciado === true}
    } catch (e) {
      if (esYaIniciado(e)) return {ok: true, yaIniciado: true}
      return {ok: false, error: mensaje(e)}
    }
  }

  const iniciandoVencida = s =>
    s?.estado === 'iniciando' && ahora() - (s.creadaEn || 0) > INICIANDO_VENCE_MS

  async function descartarIniciandoVencida(sesion) {
    return mutar(sesion.id, s =>
      s.estado === 'iniciando'
        ? {estado: 'descartada', fase: null, descartadaEn: ahora(), motivoDescarte: 'iniciando-vencida'}
        : null
    )
  }

  async function iniciarInterno(tipo) {
    if (typeof tipo !== 'string' || !tipo.trim()) return {ok: false, motivo: 'tipo-invalido'}
    let abierta = await sesionAbierta()
    if (abierta && iniciandoVencida(abierta)) {
      await descartarIniciandoVencida(abierta)
      abierta = null // si el servicio llegó a arrancar, el registro lo delata como huérfano abajo
    }
    if (abierta) {
      if (abierta.estado === 'finalizando')
        return conPausa({ok: false, motivo: 'finalizando', sesion: abierta}, abierta)
      return conPausa(
        {
          ok: true,
          yaExistia: true,
          ...(abierta.tipo !== tipo ? {aviso: 'tipo-distinto'} : {}),
          sesion: abierta
        },
        abierta
      )
    }
    let resumen
    try {
      resumen = await resumenRegistro()
    } catch (e) {
      return {ok: false, motivo: 'lectura', error: mensaje(e)}
    }
    if (resumen.cantidadPuntos > 0) return {ok: false, motivo: 'huerfano', resumen}
    const t = ahora()
    const baseId = resumen.ultimoId ?? 0
    let sesion = null
    for (let intento = 0; intento < 3 && !sesion; intento++) {
      const candidata = {
        id: String(idNuevo()),
        tipo,
        estado: 'iniciando',
        fase: null,
        destino: null,
        creadaEn: t,
        inicioEn: t,
        activadaEn: null,
        baseId,
        lastProcessedId: baseId,
        ultimoPointId: null,
        ultimoPuntoEn: null,
        totalPuntos: 0,
        desfaseMs: null,
        pausas: [],
        cortes: [],
        actualizadaEn: t
      }
      try {
        await sesiones().add(candidata)
        sesion = candidata
      } catch (e) {
        if (e?.name !== 'ConstraintError') throw e
      }
    }
    if (!sesion) return {ok: false, motivo: 'id-duplicado'}
    const arranque = await arrancarGps()
    if (!arranque.ok) {
      const descartada = await mutar(sesion.id, s =>
        s.estado === 'iniciando'
          ? {estado: 'descartada', fase: null, descartadaEn: ahora(), motivoDescarte: 'gps-no-arranco', error: arranque.error}
          : null
      )
      return {ok: false, motivo: 'gps', error: arranque.error, sesion: descartada}
    }
    const activa = await mutar(sesion.id, s =>
      s.estado === 'iniciando'
        ? {estado: 'activa', activadaEn: ahora(), servicioAdoptado: arranque.yaIniciado}
        : null
    )
    return {ok: true, yaIniciado: arranque.yaIniciado, sesion: activa}
  }

  async function pausarInterno() {
    const abierta = await sesionAbierta()
    if (!abierta) return {ok: false, motivo: 'sin-sesion'}
    if (abierta.estado === 'pausada')
      return conPausa({ok: true, sinCambios: true, sesion: abierta}, abierta)
    if (abierta.estado !== 'activa')
      return conPausa({ok: false, motivo: abierta.estado, sesion: abierta}, abierta)
    let sesion = abierta
    try {
      sesion = (await sincronizarInterno(abierta)).sesion
    } catch {} // pausar no se bloquea por la lectura: los puntos quedan en el registro
    const t = ahora()
    const conPunto = Number.isFinite(sesion.ultimoPuntoEn)
    const desfaseMs = conPunto ? t - sesion.ultimoPuntoEn : (sesion.desfaseMs ?? 0)
    const pausada = await mutar(sesion.id, s =>
      s.estado === 'activa'
        ? {
            estado: 'pausada',
            desfaseMs,
            pausas: [
              ...(s.pausas || []),
              {inicioMs: t, finMs: null, desfaseMs, desfaseOrigen: conPunto ? 'punto' : sesion.desfaseMs != null ? 'previo' : 'sin-punto'}
            ]
          }
        : null
    )
    return conPausa({ok: true, sesion: pausada}, pausada)
  }

  async function reanudarInterno() {
    const abierta = await sesionAbierta()
    if (!abierta) return {ok: false, motivo: 'sin-sesion'}
    if (abierta.estado === 'activa')
      return conPausa({ok: true, sinCambios: true, sesion: abierta}, abierta)
    if (abierta.estado !== 'pausada')
      return conPausa({ok: false, motivo: abierta.estado, sesion: abierta}, abierta)
    let sesion = abierta
    try {
      sesion = (await sincronizarInterno(abierta)).sesion
    } catch {}
    const t = ahora()
    const desfaseFinMs = Number.isFinite(sesion.ultimoPuntoEn)
      ? t - sesion.ultimoPuntoEn
      : (sesion.desfaseMs ?? 0)
    const activa = await mutar(sesion.id, s => {
      if (s.estado !== 'pausada') return null
      const pausas = [...(s.pausas || [])]
      const i = pausas.findIndex(p => p.finMs == null)
      if (i >= 0) pausas[i] = {...pausas[i], finMs: t, desfaseFinMs}
      return {estado: 'activa', desfaseMs: desfaseFinMs, pausas}
    })
    return conPausa({ok: true, sesion: activa}, activa)
  }

  async function sincronizarPublico() {
    const abierta = await sesionAbierta()
    if (!abierta) return {ok: false, motivo: 'sin-sesion'}
    if (abierta.estado === 'iniciando')
      return conPausa({ok: false, motivo: 'iniciando', sesion: abierta}, abierta)
    try {
      const r = await sincronizarInterno(abierta)
      return conPausa({ok: true, ...r, ...estimarVivo(r.sesion)}, r.sesion)
    } catch (e) {
      return conPausa({ok: false, motivo: 'lectura', error: mensaje(e), sesion: abierta}, abierta)
    }
  }

  // Avanza las fases persistidas de una sesión en finalizando. Reintentar tras
  // un corte retoma en la fase guardada sin duplicar actividad ni registro.
  async function avanzarFases(sesion) {
    let actual = sesion
    for (let paso = 0; paso < 12; paso++) {
      if (actual.estado !== 'finalizando') break
      const fase = actual.fase || 'stop'
      if (fase === 'stop') {
        try {
          await gps.detener()
        } catch (e) {
          if (!esNoIniciado(e))
            return {ok: false, motivo: 'stop', error: mensaje(e), sesion: actual}
        }
        actual = await mutar(actual.id, s =>
          s.estado === 'finalizando' && (s.fase || 'stop') === 'stop'
            ? {fase: s.destino === 'descartada' ? 'clear' : 'lectura'}
            : null
        )
      } else if (fase === 'lectura') {
        try {
          actual = (await sincronizarInterno(actual)).sesion
        } catch (e) {
          return {ok: false, motivo: 'lectura', error: mensaje(e), sesion: actual}
        }
        actual = await mutar(actual.id, s =>
          s.estado === 'finalizando' && s.fase === 'lectura' ? {fase: 'guardado'} : null
        )
      } else if (fase === 'guardado') {
        if (actual.destino === 'descartada') {
          actual = await mutar(actual.id, s => ({fase: 'clear'}))
          continue
        }
        if (!guardarActividad)
          return {
            ok: false,
            motivo: 'guardarActividad-ausente',
            pendiente: 'guardado',
            sesion: actual
          }
        try {
          const puntos = await puntosDeInterno(actual.id)
          const r = await guardarActividad({id: actual.id, tipo: actual.tipo, sesion: actual, puntos})
          if (r && r.ok === false) throw new Error(mensaje(r.error || 'guardado rechazado'))
        } catch (e) {
          return {ok: false, motivo: 'guardado', error: mensaje(e), sesion: actual}
        }
        actual = await mutar(actual.id, s =>
          s.estado === 'finalizando' && s.fase === 'guardado'
            ? {fase: 'clear', actividadGuardadaEn: ahora()}
            : null
        )
      } else if (fase === 'clear') {
        try {
          await gps.borrarRegistro(actual.lastProcessedId > 0 ? actual.lastProcessedId : undefined)
        } catch (e) {
          return {ok: false, motivo: 'clear', error: mensaje(e), sesion: actual}
        }
        actual = await mutar(actual.id, s =>
          s.estado === 'finalizando' && s.fase === 'clear' ? {fase: 'cierre'} : null
        )
      } else if (fase === 'cierre') {
        const destino = actual.destino === 'descartada' ? 'descartada' : 'cerrada'
        await db.transaction('rw', sesiones(), db.puntosGps, async () => {
          const enDb = await sesiones().get(actual.id)
          if (!enDb || enDb.estado !== 'finalizando') {
            actual = enDb ?? actual
            return
          }
          if (destino === 'descartada')
            await db.puntosGps.where('sessionId').equals(actual.id).delete()
          actual = {
            ...enDb,
            estado: destino,
            fase: null,
            ...(destino === 'cerrada' ? {cerradaEn: ahora()} : {descartadaEn: ahora()}),
            actualizadaEn: ahora()
          }
          await sesiones().put(actual)
        })
        return {
          ok: true,
          sesion: actual,
          ...(destino === 'cerrada' ? {actividadId: actual.id} : {descartada: true})
        }
      } else {
        return {ok: false, motivo: 'fase-desconocida', fase, sesion: actual}
      }
    }
    return {ok: false, motivo: 'finalizando', sesion: actual}
  }

  const cerrarPausaAbierta = (s, t) =>
    (s.pausas || []).map(p => (p.finMs == null ? {...p, finMs: t} : p))

  async function finalizarInterno() {
    const abierta = await sesionAbierta()
    if (!abierta) {
      const ultima = await ultimaSesion()
      if (ultima?.estado === 'cerrada')
        return {ok: true, sinCambios: true, sesion: ultima, actividadId: ultima.id}
      return {ok: false, motivo: 'sin-sesion'}
    }
    if (abierta.estado === 'iniciando') {
      if (iniciandoVencida(abierta)) {
        const descartada = await descartarIniciandoVencida(abierta)
        return {ok: false, motivo: 'iniciando-vencida', sesion: descartada}
      }
      return {ok: false, motivo: 'iniciando', sesion: abierta}
    }
    if (abierta.estado === 'finalizando') {
      if (abierta.destino === 'descartada')
        return {ok: false, motivo: 'descartando', sesion: abierta}
      return avanzarFases(abierta)
    }
    const t = ahora()
    const finalizando = await mutar(abierta.id, s =>
      s.estado === 'activa' || s.estado === 'pausada'
        ? {
            estado: 'finalizando',
            destino: 'cerrada',
            fase: 'stop',
            finEn: t,
            finalizandoEn: t,
            pausas: cerrarPausaAbierta(s, t)
          }
        : null
    )
    return avanzarFases(finalizando)
  }

  async function descartarInterno() {
    const abierta = await sesionAbierta()
    if (!abierta) {
      const ultima = await ultimaSesion()
      if (ultima?.estado === 'descartada') return {ok: true, sinCambios: true, sesion: ultima}
      return {ok: false, motivo: 'sin-sesion'}
    }
    if (abierta.estado === 'finalizando') {
      if (abierta.destino === 'descartada') return avanzarFases(abierta)
      if (abierta.fase === 'clear' || abierta.fase === 'cierre')
        return {ok: false, motivo: 'ya-guardada', sesion: abierta}
      const convertida = await mutar(abierta.id, s =>
        s.estado === 'finalizando' && s.destino !== 'descartada'
          ? {
              destino: 'descartada',
              fase: s.fase === 'lectura' || s.fase === 'guardado' ? 'clear' : (s.fase || 'stop'),
              descartandoEn: ahora()
            }
          : null
      )
      return avanzarFases(convertida)
    }
    const t = ahora()
    const finalizando = await mutar(abierta.id, s =>
      ESTADOS_ABIERTOS_GPS.includes(s.estado)
        ? {
            estado: 'finalizando',
            destino: 'descartada',
            fase: 'stop',
            finEn: s.finEn ?? t,
            descartandoEn: t,
            pausas: cerrarPausaAbierta(s, t)
          }
        : null
    )
    return avanzarFases(finalizando)
  }

  async function descartarHuerfanoInterno() {
    const abierta = await sesionAbierta()
    if (abierta) return {ok: false, motivo: 'hay-sesion', sesion: abierta}
    let resumen
    try {
      resumen = await resumenRegistro()
    } catch (e) {
      return {ok: false, motivo: 'lectura', error: mensaje(e)}
    }
    if (!resumen.cantidadPuntos) return {ok: true, sinCambios: true, resumen}
    try {
      await gps.detener()
    } catch (e) {
      if (!esNoIniciado(e)) return {ok: false, motivo: 'stop', error: mensaje(e), resumen}
    }
    try {
      await gps.borrarRegistro(resumen.ultimoId ?? undefined)
    } catch (e) {
      return {ok: false, motivo: 'clear', error: mensaje(e), resumen}
    }
    return {ok: true, huerfanoDescartado: true, resumen}
  }

  async function continuarInterno({tramoNuevo = false} = {}) {
    const abierta = await sesionAbierta()
    if (!abierta) return {ok: false, motivo: 'sin-sesion'}
    if (abierta.estado !== 'activa' && abierta.estado !== 'pausada')
      return conPausa({ok: false, motivo: abierta.estado, sesion: abierta}, abierta)
    let sesion = abierta
    let avisoLectura = null
    try {
      sesion = (await sincronizarInterno(abierta)).sesion
    } catch (e) {
      avisoLectura = mensaje(e)
    }
    const vivo = estimarVivo(sesion)
    if (vivo.servicioVivo) {
      const adoptada = await mutar(sesion.id, s => ({recuperadaEn: ahora()}))
      return conPausa(
        {ok: true, continuada: true, sinCambios: true, ...vivo, sesion: adoptada, ...(avisoLectura ? {avisoLectura} : {})},
        adoptada
      )
    }
    if (!tramoNuevo)
      return conPausa(
        {
          ok: false,
          motivo: 'servicio-no-vivo',
          ...vivo,
          opciones: ['guardar', 'descartar'],
          continuarRequiereTramoNuevo: true,
          sesion,
          ...(avisoLectura ? {avisoLectura} : {})
        },
        sesion
      )
    // Tramo nuevo: el corte queda marcado antes de arrancar; si el arranque
    // falla se revierte el estado y el corte queda con falloInicio.
    const t = ahora()
    const estadoPrevio = sesion.estado
    const preparada = await mutar(sesion.id, s =>
      s.estado === 'activa' || s.estado === 'pausada'
        ? {
            estado: 'activa',
            pausas: cerrarPausaAbierta(s, t),
            cortes: [
              ...(s.cortes || []),
              {en: t, desdeUltimoPuntoEn: s.ultimoPuntoEn ?? null, motivo: 'recuperacion-tramo-nuevo'}
            ]
          }
        : null
    )
    const arranque = await arrancarGps()
    if (!arranque.ok) {
      const revertida = await mutar(sesion.id, s => ({
        estado: estadoPrevio,
        pausas:
          estadoPrevio === 'pausada'
            ? (s.pausas || []).map((p, i, arr) =>
                i === arr.length - 1 && p.finMs === t ? {...p, finMs: null} : p
              )
            : s.pausas,
        cortes: (s.cortes || []).map((c, i, arr) =>
          i === arr.length - 1 && c.en === t ? {...c, falloInicio: arranque.error} : c
        )
      }))
      return conPausa(
        {ok: false, motivo: 'gps', error: arranque.error, ...vivo, sesion: revertida},
        revertida
      )
    }
    const continuada = await mutar(sesion.id, s => ({
      recuperadaEn: ahora(),
      servicioAdoptado: arranque.yaIniciado
    }))
    return conPausa(
      {ok: true, continuada: true, tramoNuevo: true, yaIniciado: arranque.yaIniciado, ...vivo, sesion: continuada},
      continuada
    )
  }

  async function recuperarInterno(accion, opciones) {
    if (accion != null) {
      if (accion === 'continuar') return continuarInterno(opciones)
      if (accion === 'guardar') return finalizarInterno()
      if (accion === 'descartar') return descartarInterno()
      if (accion === 'descartar-huerfano') return descartarHuerfanoInterno()
      return {ok: false, motivo: 'accion-desconocida', opciones: ['continuar', 'guardar', 'descartar']}
    }
    const abierta = await sesionAbierta()
    if (!abierta) {
      let resumen
      try {
        resumen = await resumenRegistro()
      } catch (e) {
        return {ok: false, motivo: 'lectura', error: mensaje(e), haySesion: false}
      }
      return resumen.cantidadPuntos > 0
        ? {ok: true, haySesion: false, huerfano: true, resumen, opciones: ['descartar-huerfano']}
        : {ok: true, haySesion: false, huerfano: false, resumen, opciones: []}
    }
    if (abierta.estado === 'iniciando') {
      const vencida = iniciandoVencida(abierta)
      return conPausa(
        {
          ok: true,
          haySesion: true,
          sesion: abierta,
          servicioVivo: false,
          puedeContinuar: false,
          ...(vencida ? {motivo: 'iniciando-vencida'} : {}),
          opciones: vencida ? ['descartar'] : []
        },
        abierta
      )
    }
    if (abierta.estado === 'finalizando') {
      return conPausa(
        {
          ok: true,
          haySesion: true,
          sesion: abierta,
          servicioVivo: false,
          puedeContinuar: false,
          fase: abierta.fase,
          opciones: abierta.destino === 'descartada' ? ['descartar'] : ['guardar']
        },
        abierta
      )
    }
    let sesion = abierta
    let avisoLectura = null
    try {
      sesion = (await sincronizarInterno(abierta)).sesion
    } catch (e) {
      avisoLectura = mensaje(e)
    }
    const vivo = estimarVivo(sesion)
    return conPausa(
      {
        ok: true,
        haySesion: true,
        sesion,
        ...vivo,
        puedeContinuar: vivo.servicioVivo,
        continuarRequiereTramoNuevo: !vivo.servicioVivo,
        opciones: ['continuar', 'guardar', 'descartar'],
        ...(avisoLectura ? {avisoLectura} : {})
      },
      sesion
    )
  }

  return {
    iniciar: tipo => encolar(() => iniciarInterno(tipo)),
    pausar: () => encolar(pausarInterno),
    reanudar: () => encolar(reanudarInterno),
    sincronizar: () => encolar(sincronizarPublico),
    finalizar: () => encolar(finalizarInterno),
    descartar: () => encolar(descartarInterno),
    descartarHuerfano: () => encolar(descartarHuerfanoInterno),
    continuar: opciones => encolar(() => continuarInterno(opciones)),
    recuperar: (accion, opciones) => encolar(() => recuperarInterno(accion, opciones)),
    estado: () =>
      encolar(async () => {
        const abierta = await sesionAbierta()
        const ultima = abierta ?? (await ultimaSesion())
        return conPausa(
          {ok: true, sesion: abierta, ultima, ...estimarVivo(abierta)},
          abierta
        )
      }),
    puntosDe: sessionId => encolar(() => puntosDeInterno(sessionId))
  }
}
