// Modo simple (Cooper, 2026-12-21): lógica pura. Flag local, intención de
// turno persistida y aviso de reserva. Sin DOM ni almacenamiento acá.
export const CLAVE_MODO_SIMPLE = 'modo_simple'
export const CLAVE_INTENCION = 'intencion_turno'
export const CLAVE_AVISO_RESERVA = 'aviso_reserva'
export const CLAVE_AVISO_VENCIMIENTO = 'aviso_vencimiento'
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

// Cuadro/recordatorio de mensualidad (Cooper 2026-12-21): vencida o vence en
// ≤7 días. Puro: decide estado y cuándo avisar; guardar/programar es de la UI.
const diaMs = f => { const [y,m,d]=f.split('-').map(Number); return new Date(y,m-1,d,12).getTime() }
const aLas10 = f => { const [y,m,d]=f.split('-').map(Number); return new Date(y,m-1,d,10,0,0,0).getTime() }
const suma = (f,n) => { const [y,m,d]=f.split('-').map(Number); const x=new Date(y,m-1,d+n,12);
  return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}` }

export function estadoVencimiento(datos, hoyFecha) {
  if (!datos || !esFecha(hoyFecha)) return null
  const vence = esFecha(datos.vence) ? datos.vence : ''
  const dias = vence ? Math.round((diaMs(vence)-diaMs(hoyFecha))/86400000) : null
  if (datos.estadoCuota === 'vencida' || (dias !== null && dias < 0))
    return {estado:'vencida', vence, dias}
  if (dias !== null && dias <= 7) return {estado:'por_vencer', vence, dias}
  if (datos.estadoCuota === 'por_vencer') return {estado:'por_vencer', vence, dias}
  return null
}

// Instante del recordatorio: vencida → mañana 10:00; por vencer → 3 días
// antes 10:00 (si ya pasó ese momento, hoy 10:00 si falta, si no mañana).
export function cuandoAvisoVencimiento(ev, ahoraMs, hoyFecha) {
  if (!ev || !Number.isFinite(ahoraMs) || !esFecha(hoyFecha)) return null
  if (ev.estado === 'vencida') return aLas10(suma(hoyFecha,1))
  if (!esFecha(ev.vence)) return aLas10(suma(hoyFecha,1))
  const tresAntes = aLas10(suma(ev.vence,-3))
  if (tresAntes > ahoraMs) return tresAntes
  const hoy10 = aLas10(hoyFecha)
  return hoy10 > ahoraMs ? hoy10 : aLas10(suma(hoyFecha,1))
}

export function validarAvisoVencimiento(crudo) {
  const o = parse(crudo)
  if (!o || !['vencida','por_vencer'].includes(o.estado)) return null
  if (!Number.isFinite(+o.cuando) || +o.cuando <= 0) return null
  return {estado:o.estado, vence: esFecha(o.vence) ? o.vence : '', cuando:+o.cuando}
}

// Copy fiel de error al LEER turnos en simple: nunca habla de una reserva.
export function errorLecturaTurnosSimple(codigo) {
  if (['SERVICIO_PAUSADO','NO_DISPONIBLE','NO_AUTORIZADO','SIN_VINCULO'].includes(codigo))
    return 'Reservas aún no disponibles en la app. Podés ver tu rutina igual.'
  return 'No pude conectar con Bribay para leer los turnos. Revisá tu conexión y tocá Actualizar. Podés ver tu rutina igual.'
}
