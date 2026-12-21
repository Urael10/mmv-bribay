// Modo simple (Cooper, 2026-12-21): lógica pura. Flag local, intención de
// turno persistida y aviso de reserva. Sin DOM ni almacenamiento acá.
export const CLAVE_MODO_SIMPLE = 'modo_simple'
export const CLAVE_INTENCION = 'intencion_turno'
export const CLAVE_AVISO_RESERVA = 'aviso_reserva'
export const EVENTO_MODO_SIMPLE = 'mmv-modo-simple'
export const MIN_AVISO_RESERVA = 30

export const modoSimpleActivo = valor => valor === '1' || valor === true

const esFecha = f => /^\d{4}-\d{2}-\d{2}$/.test(String(f || ''))
const esHora = h => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(h || ''))
const parse = crudo => {
  if (crudo && typeof crudo === 'object') return crudo
  try { return JSON.parse(crudo) } catch { return null }
}

// Intención pendiente de reserva/cancelación: una activa por dispositivo.
export function validarIntencion(crudo) {
  const o = parse(crudo)
  if (!o || !['reservar', 'cancelar'].includes(o.accion)) return null
  if (!esFecha(o.fecha) || !esHora(o.hora) || !String(o.clase || '').trim()) return null
  if (!String(o.clave || '').trim() || !Number.isFinite(+o.creada)) return null
  return {accion: o.accion, fecha: o.fecha, hora: o.hora, clase: String(o.clase), clave: String(o.clave), creada: +o.creada}
}

export function validarAvisoReserva(crudo) {
  const o = parse(crudo)
  if (!o || !esFecha(o.fecha) || !esHora(o.hora) || !String(o.clase || '').trim()) return null
  return {fecha: o.fecha, hora: o.hora, clase: String(o.clase)}
}

// Instante del aviso (30 min antes) o null si ya no llega a tiempo.
export function cuandoAvisoReserva(reserva, ahoraMs) {
  const r = validarAvisoReserva(reserva)
  if (!r || !Number.isFinite(ahoraMs)) return null
  const [y, m, d] = r.fecha.split('-').map(Number),
    [hh, mm] = r.hora.split(':').map(Number),
    turno = new Date(y, m - 1, d, hh, mm, 0, 0).getTime(),
    cuando = turno - MIN_AVISO_RESERVA * 60000
  return cuando > ahoraMs ? cuando : null
}

export const leerModoSimple = (storage = globalThis.localStorage) => {
  try { return modoSimpleActivo(storage?.getItem('mv_' + CLAVE_MODO_SIMPLE)) } catch { return false }
}
