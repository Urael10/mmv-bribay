// Vinculación MMV–Bribay (Módulo B): canje de código, token de dispositivo y
// lectura de la rutina del día. Contrato servidor: informe
// informe-modulo-b-vinculacion-2026-12-19.md §2/§4.2/§5/§6.
// El token es una credencial portadora de solo lectura: nunca se loguea, nunca
// entra al backup (lista blanca AJUSTES) y solo vive en mv_bribay_token.
export const BRIBAY_URL =
  'https://script.google.com/macros/s/AKfycbxLUjRQcRqyqKTuEbrHE3grmuHVUrhrEhhgV_d3Rg1npQOWQMsB1n753ZRM70YKWuc/exec'
export const CLAVE_TOKEN = 'mv_bribay_token'
export const CLAVE_META = 'mv_bribay_meta'
export const TIMEOUT_MS = 15000
// Alfabeto del servidor: producción genera 31 símbolos (sin 0/O/1/I/L);
// se acepta también L (alfabeto de 32 de la copia) para no rechazar un
// código válido de ese origen. 0/O/1/I siguen fuera.
export const ALFABETO_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789L'
const EN_ALFABETO = new Set(ALFABETO_CODIGO)
export const PREFIJO_QR = 'BRIBAY-MMV:'

// Normaliza un código tipeado/pegado a XXXXX-XXXXX, o null si no es válido.
// Acepta minúsculas, espacios y guiones en cualquier posición; rechaza
// símbolos fuera del alfabeto y largos distintos de 10.
export function normalizarCodigo(entrada) {
  const limpio = String(entrada ?? '')
    .toUpperCase()
    .replace(/[\s-]/g, '')
  if (limpio.length !== 10) return null
  for (const c of limpio) if (!EN_ALFABETO.has(c)) return null
  return limpio.slice(0, 5) + '-' + limpio.slice(5)
}

// Formato mientras se tipea: mayúsculas, solo símbolos del alfabeto (máx. 10)
// y guion automático tras el quinto. Pegar el código completo también anda.
export function formatearEntradaCodigo(entrada) {
  const limpio = [...String(entrada ?? '').toUpperCase()]
    .filter(c => EN_ALFABETO.has(c))
    .slice(0, 10)
    .join('')
  return limpio.length > 5 ? limpio.slice(0, 5) + '-' + limpio.slice(5) : limpio
}

// Payload QR exacto BRIBAY-MMV:XXXXX-XXXXX. Cualquier otro QR devuelve null
// sin tocar la red (no consume antifuerza ni cuenta como fallo).
export function codigoDesdePayloadQR(texto) {
  const s = String(texto ?? '')
  if (!s.startsWith(PREFIJO_QR)) return null
  return normalizarCodigo(s.slice(PREFIJO_QR.length))
}

const textoCorto = (v, max = 60) =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined
const fechaIso = v =>
  typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : undefined

// Meta de presentación (nombre, vinculado_el, vence_en, etiqueta). Corrupta o
// parcial se descarta por campo: el vínculo funciona igual sin meta.
export function validarMeta(meta) {
  let o = meta
  if (typeof o === 'string') {
    try {
      o = JSON.parse(o)
    } catch {
      return null
    }
  }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null
  const out = {}
  const nombre = textoCorto(o.nombre)
  if (nombre) out.nombre = nombre
  const etiqueta = textoCorto(o.etiqueta)
  if (etiqueta) out.etiqueta = etiqueta
  const vinculado = fechaIso(o.vinculado_el)
  if (vinculado) out.vinculado_el = vinculado
  const vence = fechaIso(o.vence_en)
  if (vence) out.vence_en = vence
  return Object.keys(out).length ? out : null
}

// Rutina tal como la saneó el servidor, revalidada en el cliente antes de
// pintar o mapear: topes y tipos cerrados, sin confiar en la forma recibida.
export function normalizarRutina(rutina, hechos) {
  if (rutina === null || rutina === undefined) return {rutina: null, hechos: []}
  if (typeof rutina !== 'object' || Array.isArray(rutina) || !Array.isArray(rutina.bloques))
    return null
  const bloques = rutina.bloques
    .filter(b => b && typeof b === 'object' && !Array.isArray(b))
    .slice(0, 6)
    .map(b => {
      const o = {
        t: typeof b.t === 'string' ? b.t.slice(0, 80) : '',
        ejercicios: (Array.isArray(b.ejercicios) ? b.ejercicios : [])
          .filter(e => typeof e === 'string' && e.trim())
          .slice(0, 12)
          .map(e => e.slice(0, 120))
      }
      if (typeof b.modo === 'string' && b.modo) o.modo = b.modo.slice(0, 20)
      if (b.params && typeof b.params === 'object' && !Array.isArray(b.params)) {
        const params = {}
        for (const [k, v] of Object.entries(b.params))
          if (typeof v === 'number' && Number.isFinite(v)) params[k] = v
        if (Object.keys(params).length) o.params = params
      }
      return o
    })
  const deHoy = new Set(bloques.flatMap(b => b.ejercicios))
  const hechosOk = []
  for (const h of Array.isArray(hechos) ? hechos : [])
    if (typeof h === 'string' && deHoy.has(h) && !hechosOk.includes(h) && hechosOk.length < 72)
      hechosOk.push(h)
  return {
    rutina: {
      fecha: typeof rutina.fecha === 'string' ? rutina.fecha.slice(0, 10) : '',
      titulo: typeof rutina.titulo === 'string' ? rutina.titulo.slice(0, 120) : '',
      modo: typeof rutina.modo === 'string' ? rutina.modo.slice(0, 20) : '',
      bloques,
      actualizada: typeof rutina.actualizada === 'string' ? rutina.actualizada.slice(0, 40) : ''
    },
    hechos: hechosOk
  }
}

export const MENSAJES = {
  CODIGO_INVALIDO:
    'Código no válido o vencido. Generá uno nuevo en Bribay y probá otra vez. Si falló varias veces seguidas, esperá un minuto.',
  CODIGO_FORMATO: 'El código tiene 10 símbolos (sin 0, O, 1 ni I). Revisalo y probá otra vez.',
  OCUPADO: 'El gimnasio está procesando otra cosa; probá en unos segundos.',
  NO_AUTORIZADO:
    'La vinculación dejó de ser válida (vencida, revocada o cambió tu PIN). Vinculá de nuevo con un código nuevo.',
  SIN_VINCULO: 'Este dispositivo no está vinculado a Bribay.',
  RED_CANJE:
    'No pude conectar con Bribay. Revisá tu conexión y probá de nuevo; si el código venció, generá uno nuevo en Bribay.',
  RED_RUTINA: 'No pude leer la rutina de Bribay. Revisá tu conexión y reintentá.',
  GUARDADO:
    'Bribay aceptó el código pero no pude guardar la vinculación en este dispositivo. Generá un código nuevo y probá otra vez.',
  RED_TURNOS: 'No pude conectar con Bribay. Tu reserva no se confirmó: reintentá, no se duplica.',
  SIN_CUPO: 'Ese turno se completó recién. Probá otro horario o anotate en la lista de espera.',
  CUOTA_VENCIDA: 'Tu mensualidad está vencida. Renovala en el gimnasio para poder reservar.',
  YA_TIENE_TURNO: 'Ya tenés tu turno de ese día. Cancelalo si querés cambiarlo.',
  TURNO_PASADO: 'Ese turno ya empezó.',
  NO_DISPONIBLE: 'Ese turno no está disponible.',
  ESPERA_LLENA: 'La lista de espera de ese turno está completa. Probá otro horario.',
  HAY_CUPO: 'Todavía hay lugar en ese turno: reservalo directamente.',
  PARAMETROS_INVALIDOS: 'Ese turno no es válido. Actualizá la lista y probá de nuevo.',
  CLAVE_REUTILIZADA: 'Ese intento ya se usó para otra cosa. Tocá de nuevo para generar uno nuevo.',
  INTENCION_CADUCADA: 'Ese pedido venció; revisá tu turno y tocá de nuevo si querés',
  ERROR_INTERNO: 'Bribay tuvo un problema interno. Tu reserva no se confirmó: reintentá en unos minutos.',
  LIMITE: 'Demasiados intentos seguidos. Esperá un minuto y probá de nuevo.',
  SERVICIO_PAUSADO: 'La reserva desde MMV está pausada por ahora. Reservá desde la app de Bribay.'
}

// Turnos (reserva desde MMV, función principal 2026-12-19). Contrato servidor:
// informe-modulo-servidor-reservas-mmv-2026-12-19.md. La confirmación vale solo
// con respuesta del servidor; nunca optimista. Cada intento lleva clave de
// idempotencia: reintentar con la misma clave no duplica.
export function normalizarTurnos(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null
  const fechaOk = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
  const turno = t => {
    if (!t || typeof t !== 'object') return null
    const hora = typeof t.hora === 'string' && /^\d{2}:\d{2}$/.test(t.hora) ? t.hora : null
    const clase = textoCorto(t.clase, 60)
    if (!hora || !clase) return null
    const cupo = Math.max(0, Math.min(200, Math.floor(+t.cupo) || 0))
    // Sobrecupo fiel: usados puede superar cupo (carrera/carga manual);
    // no recortar a cupo, libres ya queda en 0. Tope solo anti-absurdo.
    const usados = Math.max(0, Math.min(10000, Math.floor(+t.usados) || 0))
    return {
      hora, clase, cupo, usados,
      libres: Math.max(0, cupo - usados),
      mia: t.mia === true,
      pasado: t.pasado === true,
      espera: Math.max(0, Math.floor(+t.espera) || 0),
      puesto: Math.max(0, Math.floor(+t.puesto) || 0)
    }
  }
  const turnos = (Array.isArray(r.turnos) ? r.turnos : []).map(turno).filter(Boolean).slice(0, 40)
  const mias = (Array.isArray(r.mias) ? r.mias : [])
    .map(m => {
      const f = fechaOk(m?.fecha), t = turno({...m, cupo: 1, usados: 0})
      return f && t ? {fecha: f, hora: t.hora, clase: t.clase} : null
    })
    .filter(Boolean)
    .slice(0, 20)
  return {
    hoy: fechaOk(r.hoy) || '',
    fecha: fechaOk(r.fecha) || fechaOk(r.hoy) || '',
    dias: (Array.isArray(r.dias) ? r.dias : []).map(fechaOk).filter(Boolean).slice(0, 8),
    turnos,
    mias,
    estadoCuota: ['activa', 'por_vencer', 'vencida'].includes(r.estadoCuota) ? r.estadoCuota : 'activa',
    vence: fechaOk(r.vence) || '',
    // Avisos persistentes de promoción desde lista de espera (origen espera):
    // se muestran hasta que el socio los marca vistos o pasa el turno.
    // Solo tokens con alcance reservas reciben avisos (servidor). Aviso
    // derivado cuya reserva ya no está en mias (cancelada después de
    // promover): se descarta en silencio, sin error ni «conseguiste lugar».
    avisos: (Array.isArray(r.avisos) ? r.avisos : [])
      .map(a => {
        const f = fechaOk(a?.fecha), t = turno({...a, cupo: 1, usados: 0})
        return f && t && typeof a.id === 'string' && a.id &&
          mias.some(m => m.fecha === f && m.hora === t.hora && m.clase === t.clase)
          ? {id: a.id.slice(0, 200), fecha: f, hora: t.hora, clase: t.clase, origen: 'espera'}
          : null
      })
      .filter(Boolean)
      .slice(0, 10),
    v: Number.isFinite(+r.v) ? +r.v : 0
  }
}

// Formato que el servidor valida: ^[A-Za-z0-9:_-]{8,128}$ (sin espacios de la
// clase). El azar es de 128 bits cuando el entorno lo da; la clave nace por
// intención y se descarta ante respuesta definitiva (ver TurnosBribay).
export function claveIdempotencia(accion, fecha, hora, clase, azar = Math.random) {
  const limpio = String(clase).replace(/[^A-Za-z0-9]/g, '').slice(0, 24)
  let sufijo
  if (azar === Math.random && globalThis.crypto?.getRandomValues) {
    sufijo = [...globalThis.crypto.getRandomValues(new Uint8Array(16))]
      .map(b => b.toString(16).padStart(2, '0'))
      .join('')
  } else sufijo = Math.floor(azar() * 1e12).toString(36)
  return `${accion}:${fecha}:${hora}:${limpio}:${sufijo}`.slice(0, 128)
}

export class ErrorBribay extends Error {
  constructor(codigo, mensaje) {
    super(mensaje || MENSAJES[codigo] || MENSAJES.RED_RUTINA)
    this.name = 'ErrorBribay'
    this.codigo = codigo
  }
}

// Servicio con dependencias inyectables para probarlo sin red ni navegador.
// Todas las llamadas pasan por un mutex de promesa único; dos lecturas de
// rutina simultáneas comparten la misma llamada en vuelo.
export function crearServicioBribay({
  fetchFn = (...a) => globalThis.fetch(...a),
  storage = globalThis.localStorage,
  ahora = () => new Date(),
  timeoutMs = TIMEOUT_MS,
  url = BRIBAY_URL
} = {}) {
  let cola = Promise.resolve()
  let rutinaEnVuelo = null
  const serializar = fn => {
    const r = cola.then(fn, fn)
    cola = r.then(
      () => {},
      () => {}
    )
    return r
  }
  const leerToken = () => {
    try {
      const t = storage?.getItem(CLAVE_TOKEN)
      return typeof t === 'string' && t.trim() ? t : null
    } catch {
      return null
    }
  }
  const leerMeta = () => {
    try {
      return validarMeta(storage?.getItem(CLAVE_META))
    } catch {
      return null
    }
  }
  const estado = () => ({vinculado: !!leerToken(), meta: leerMeta()})

  async function pedir(accion, p, mensajeRed) {
    const ctrl = new AbortController()
    let vencio = false
    const t = setTimeout(() => {
      vencio = true
      ctrl.abort()
    }, timeoutMs)
    let resp
    try {
      resp = await fetchFn(url, {
        method: 'POST',
        headers: {'Content-Type': 'text/plain;charset=utf-8'},
        body: JSON.stringify({a: accion, p}),
        signal: ctrl.signal
      })
    } catch {
      throw new ErrorBribay(vencio ? 'TIMEOUT' : 'RED', mensajeRed)
    } finally {
      clearTimeout(t)
    }
    let datos
    try {
      datos = await resp.json()
    } catch {
      throw new ErrorBribay('RED', mensajeRed)
    }
    if (!datos || typeof datos !== 'object' || Array.isArray(datos))
      throw new ErrorBribay('RED', mensajeRed)
    return datos
  }

  // Guarda token primero y meta después: si la meta falla, el vínculo igual
  // funciona (la meta es solo presentación).
  function guardarVinculo(token, meta) {
    storage.setItem(CLAVE_TOKEN, token)
    try {
      if (meta) storage.setItem(CLAVE_META, JSON.stringify(meta))
      else storage.removeItem(CLAVE_META)
    } catch {
      /* meta opcional */
    }
  }

  async function canjearInterno(codigoEntrada, etiquetaEntrada) {
    const codigo = normalizarCodigo(codigoEntrada)
    if (!codigo) throw new ErrorBribay('CODIGO_FORMATO')
    const etiqueta = textoCorto(etiquetaEntrada) || 'Mi teléfono'
    const r = await pedir('mmvCodigoCanjear', {codigo, etiqueta}, MENSAJES.RED_CANJE)
    if (!r.ok) {
      if (r.error === 'OCUPADO') throw new ErrorBribay('OCUPADO')
      throw new ErrorBribay('CODIGO_INVALIDO')
    }
    if (typeof r.token !== 'string' || !r.token.trim())
      throw new ErrorBribay('RED', MENSAJES.RED_CANJE)
    const meta = validarMeta({
      nombre: r.socio?.nombre,
      etiqueta,
      vinculado_el: ahora().toISOString(),
      vence_en: r.vence_en
    })
    try {
      guardarVinculo(r.token, meta)
    } catch {
      throw new ErrorBribay('GUARDADO')
    }
    return {meta}
  }

  async function rutinaInterna() {
    const token = leerToken()
    if (!token) throw new ErrorBribay('SIN_VINCULO')
    const r = await pedir('mmvRutinaDia', {token}, MENSAJES.RED_RUTINA)
    if (!r.ok) {
      if (r.error === 'OCUPADO') throw new ErrorBribay('OCUPADO')
      // E3j: pausa del servicio no es vínculo inválido; el vínculo sigue.
      if (r.error === 'SERVICIO_PAUSADO')
        throw new ErrorBribay('SERVICIO_PAUSADO', 'La conexión con Bribay está pausada por ahora. Tu vínculo sigue guardado.')
      throw new ErrorBribay('NO_AUTORIZADO')
    }
    const norm = normalizarRutina(r.rutina, r.hechos)
    if (!norm) throw new ErrorBribay('RED', MENSAJES.RED_RUTINA)
    // Renovación: reemplazo atómico de la única clave antes de pintar. Si la
    // escritura local falla, queda el token viejo (sigue válido) y no se
    // rompe la tarjeta; la próxima lectura reintenta renovar.
    if (typeof r.token === 'string' && r.token.trim() && r.token !== token) {
      try {
        const meta = validarMeta({...(leerMeta() || {}), vence_en: r.vence_en})
        guardarVinculo(r.token, meta)
      } catch {
        /* conserva el token viejo */
      }
    }
    return {...norm, socio: {nombre: textoCorto(r.socio?.nombre) || ''}}
  }

  // Renovación del servidor: campo token + vence_en (contrato vivo de
  // vinculación, no tokenRenovado). Se guarda como en rutinaInterna.
  function guardarTokenRenovado(r, tokenActual) {
    if (typeof r.token !== 'string' || !r.token.trim() || r.token === tokenActual) return
    try {
      const meta = validarMeta({...(leerMeta() || {}), vence_en: r.vence_en})
      guardarVinculo(r.token, meta)
    } catch { /* conserva el token viejo */ }
  }
  const ERRORES_TURNO = ['OCUPADO', 'NO_AUTORIZADO', 'SIN_CUPO', 'CUOTA_VENCIDA', 'YA_TIENE_TURNO', 'TURNO_PASADO', 'NO_DISPONIBLE', 'ESPERA_LLENA', 'HAY_CUPO', 'PARAMETROS_INVALIDOS', 'CLAVE_REUTILIZADA', 'INTENCION_CADUCADA', 'ERROR_INTERNO', 'LIMITE', 'SERVICIO_PAUSADO']
  async function turnosInterno(fecha) {
    const token = leerToken()
    if (!token) throw new ErrorBribay('SIN_VINCULO')
    const r = await pedir('mmvTurnos', {token, v: 1, ...(fecha ? {fecha} : {})}, MENSAJES.RED_TURNOS)
    if (r.v !== 1) throw new ErrorBribay('RED', MENSAJES.RED_TURNOS) // contrato distinto: indeterminado, no confirmar
    if (!r.ok) throw new ErrorBribay(ERRORES_TURNO.includes(r.error) ? r.error : 'NO_AUTORIZADO')
    const norm = normalizarTurnos(r)
    if (!norm) throw new ErrorBribay('RED', MENSAJES.RED_TURNOS)
    guardarTokenRenovado(r, token)
    return norm
  }
  // Reservar/cancelar/espera: un reintento automático ante red/timeout/ocupado
  // con la MISMA clave de idempotencia; el servidor devuelve el resultado ya
  // registrado si el primer intento llegó. Sin respuesta, no hay confirmación.
  async function accionTurnoInterna(accion, {fecha, hora, clase, clave}) {
    const token = leerToken()
    if (!token) throw new ErrorBribay('SIN_VINCULO')
    const idempotencia = clave || claveIdempotencia(accion, fecha, hora, clase)
    let ultimoError
    // Presupuesto D3: OCUPADO admite 2 reintentos automáticos (la respuesta
    // llega tras waitLock 5 s; 3 intentos + jitter entran en la meta de
    // contención p95<10 s con retención p95≤0,4 s); red/timeout, 1 solo
    // (cada intento puede costar el timeout de 15 s).
    for (let intento = 0; intento < 3; intento++) {
      try {
        const r = await pedir(accion, {token, v: 1, fecha, hora, clase, idempotencia}, MENSAJES.RED_TURNOS)
        if (r.v !== 1) throw new ErrorBribay('RED', MENSAJES.RED_TURNOS)
        if (!r.ok) throw ERRORES_TURNO.includes(r.error) ? new ErrorBribay(r.error) : new ErrorBribay('RED', MENSAJES.RED_TURNOS)
        guardarTokenRenovado(r, token)
        const base = {
          estado: typeof r.estado === 'string' ? r.estado : 'confirmado',
          repetido: r.repetido === true
        }
        // R7: la escritura ya no trae agenda (agenda_pendiente); se
        // re-consulta mmvTurnos. Si la re-consulta falla, el estado
        // confirmado manda igual y la UI recarga sin pisar con vacío.
        if (r.agenda_pendiente === true || !Array.isArray(r.turnos)) {
          try {
            const agenda = await turnosInterno(fecha)
            return {...base, ...agenda, agendaPendiente: false}
          } catch {
            return {...base, agendaPendiente: true, turnos: [], mias: [], dias: [], hoy: '', fecha, estadoCuota: 'activa', vence: '', avisos: [], v: 1}
          }
        }
        const norm = normalizarTurnos(r)
        return {
          ...base,
          ...(norm || {turnos: [], mias: [], dias: [], hoy: '', fecha, estadoCuota: 'activa', vence: '', avisos: [], v: 0})
        }
      } catch (e) {
        ultimoError = e
        const tope = e.codigo === 'OCUPADO' ? 2 : 1
        // INTENCION_CADUCADA (F1) y demás errores de negocio: definitivos,
        // sin reintento automático; clave nueva solo si el socio toca de nuevo.
        const reintentable = e.codigo === 'RED' || e.codigo === 'TIMEOUT' || e.codigo === 'OCUPADO'
        if (!reintentable || intento >= tope) throw e
        await new Promise(res => setTimeout(res, 400 + Math.floor(Math.random() * 800))) // jitter: no reintentar todos a la vez
      }
    }
    throw ultimoError
  }

  async function avisoVistoInterno(id) {
    const token = leerToken()
    if (!token) throw new ErrorBribay('SIN_VINCULO')
    const r = await pedir('mmvAvisoVisto', {token, v: 1, aviso: id}, MENSAJES.RED_TURNOS)
    if (r.v !== 1) throw new ErrorBribay('RED', MENSAJES.RED_TURNOS)
    if (!r.ok) throw new ErrorBribay(ERRORES_TURNO.includes(r.error) ? r.error : 'RED', MENSAJES.RED_TURNOS)
    return true
  }

  return {
    estado,
    avisoVisto: id => serializar(() => avisoVistoInterno(id)),
    turnos: fecha => serializar(() => turnosInterno(fecha)),
    reservarTurno: t => serializar(() => accionTurnoInterna('mmvReservar', t)),
    cancelarTurno: t => serializar(() => accionTurnoInterna('mmvCancelarReserva', t)),
    anotarEspera: t => serializar(() => accionTurnoInterna('mmvEspera', t)),
    salirEspera: t => serializar(() => accionTurnoInterna('mmvSalirEspera', t)),
    canjear: (codigo, etiqueta) => serializar(() => canjearInterno(codigo, etiqueta)),
    leerRutinaDia: () => {
      if (!rutinaEnVuelo) {
        rutinaEnVuelo = serializar(rutinaInterna)
        const limpiar = () => {
          rutinaEnVuelo = null
        }
        rutinaEnVuelo.then(limpiar, limpiar)
      }
      return rutinaEnVuelo
    },
    desvincular: () =>
      serializar(async () => {
        try {
          storage?.removeItem(CLAVE_TOKEN)
        } finally {
          try {
            storage?.removeItem(CLAVE_META)
          } catch {
            /* sin meta que borrar */
          }
        }
      })
  }
}

const servicio = crearServicioBribay()
export const estadoBribay = () => servicio.estado()
export const canjearCodigoBribay = (codigo, etiqueta) => servicio.canjear(codigo, etiqueta)
export const leerRutinaBribay = () => servicio.leerRutinaDia()
export const desvincularBribay = () => servicio.desvincular()
export const turnosBribay = fecha => servicio.turnos(fecha)
export const reservarTurnoBribay = t => servicio.reservarTurno(t)
export const cancelarTurnoBribay = t => servicio.cancelarTurno(t)
export const anotarEsperaBribay = t => servicio.anotarEspera(t)
export const salirEsperaBribay = t => servicio.salirEspera(t)
export const avisoVistoBribay = id => servicio.avisoVisto(id)
