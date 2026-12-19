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
// Alfabeto de 31 símbolos del servidor (sin 0/O/1/I/L ambiguos).
export const ALFABETO_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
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
  CODIGO_FORMATO: 'El código tiene 10 símbolos (sin 0, O, 1, I ni L). Revisalo y probá otra vez.',
  OCUPADO: 'El gimnasio está procesando otra cosa; probá en unos segundos.',
  NO_AUTORIZADO:
    'La vinculación dejó de ser válida (vencida, revocada o cambió tu PIN). Vinculá de nuevo con un código nuevo.',
  SIN_VINCULO: 'Este dispositivo no está vinculado a Bribay.',
  RED_CANJE:
    'No pude conectar con Bribay. Revisá tu conexión y probá de nuevo; si el código venció, generá uno nuevo en Bribay.',
  RED_RUTINA: 'No pude leer la rutina de Bribay. Revisá tu conexión y reintentá.',
  GUARDADO:
    'Bribay aceptó el código pero no pude guardar la vinculación en este dispositivo. Generá un código nuevo y probá otra vez.'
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

  return {
    estado,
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
