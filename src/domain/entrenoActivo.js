// Entreno bloque activo (Gemini 9,2/10, 2026-12-21): orden de comienzo,
// registro peso/reps, comparación con historial. Funciones puras.
// La plantilla Bribay/rutina es inmutable: todo vive en la sesión en curso.
import {claveEjercicio, SIN_CARGAS} from './entreno.js'

const num = x => {
  const n = parseFloat(String(x ?? '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}
export const normNombre = s =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[*?]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

const CORPORAL = /lagartija|flexion|dominada|fondo|plancha|burpee|mountain|escalador|sentadilla al aire|zancada al aire|puente de gluteo|abdominal|crunch|superman|bird dog|remo invertido/
// Carga tipada: no_load (movilidad/warmup/libre), bodyweight (BW ± kg), external_kg.
export function tipoCarga(bloque, nombre, reg) {
  if (reg?.loadType) return reg.loadType
  if (SIN_CARGAS.includes(bloque?.tipo)) return 'no_load'
  if (CORPORAL.test(normNombre(nombre))) return 'bodyweight'
  return 'external_kg'
}
export const PASOS_KG = [0.5, 1, 2.5]
export const pasoKgValido = p => (PASOS_KG.includes(+p) ? +p : 0.5)
// Stepper kg: piso 0 en externa; en corporal permite delta negativo (asistencia).
export function ajustarKg(actual, delta, loadType) {
  const v = +(num(actual) + num(delta)).toFixed(2)
  return loadType === 'bodyweight' ? v : Math.max(0, v)
}
export const ajustarReps = (actual, delta) => Math.max(0, Math.round(num(actual) + num(delta)))

// Orden de comienzo por bloque: override de sesión, nunca la plantilla.
export function registrarOrden(sesion, blockIndex, ejercicios) {
  return {
    ...sesion,
    orderOverrideByBlock: {
      ...(sesion?.orderOverrideByBlock || {}),
      [blockIndex]: (ejercicios || []).map(e => claveEjercicio(e)).filter(Boolean)
    }
  }
}
// EMOM/Tabata: reorden solo antes de iniciar; libre/sin timer también durante.
export const puedeReordenar = (tipo, relojActivo) =>
  !relojActivo || ['libre', 'movilidad', 'warmup'].includes(tipo)

// entryId determinista + setSeq: series repetidas del mismo ejercicio/ronda
// no se sobrescriben; reanudar reusa la misma clave (idempotente).
export const entryId = ({sessionId, blockIndex, roundIndex = 0, exerciseId, setSeq = 0}) =>
  `${sessionId}|${blockIndex}|${roundIndex ?? 0}|${exerciseId}|${setSeq}`
export function upsertEntry(entries, entry) {
  const id = entryId(entry),
    lista = [...(entries || [])],
    i = lista.findIndex(e => entryId(e) === id)
  const nueva = {...entry, entryId: id, roundIndex: entry.roundIndex ?? 0, updatedAt: entry.updatedAt || Date.now()}
  if (i >= 0) lista[i] = {...lista[i], ...nueva}
  else lista.push(nueva)
  return lista
}
export const siguienteSetSeq = (entries, base) =>
  Math.max(-1, ...(entries || []).filter(e => entryId({...e, setSeq: 0}) === entryId({...base, setSeq: 0})).map(e => e.setSeq || 0)) + 1

// Comparación historial: exerciseId (clave) única fuente automática.
// Fallback por nombre: coincidencia exacta normalizada + mismo loadType,
// marcada «Coincidencia por nombre (revisar)» y persistente en la entry.
export function comparacionHistorial(registros, {nombre, loadType, kg, reps}) {
  const clave = claveEjercicio(nombre),
    todos = [...(registros || [])].sort((a, b) =>
      a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : (a.id || 0) - (b.id || 0)
    )
  let lista = todos.filter(r => r.clave === clave && clave),
    porNombre = false
  if (!lista.length) {
    lista = todos.filter(
      r => normNombre(r.nombre) === normNombre(nombre) && (r.loadType || 'external_kg') === loadType
    )
    porNombre = lista.length > 0
  }
  if (!lista.length) return {sinHistorial: true, ultima: null, mejor: null, difKg: null, difReps: null, porNombre: false}
  const ultima = lista[lista.length - 1],
    mejor = [...lista].sort((a, b) => num(b.kg) - num(a.kg) || num(b.reps) - num(a.reps))[0]
  return {
    sinHistorial: false,
    ultima,
    mejor,
    difKg: +((num(kg) - num(ultima.kg))).toFixed(2),
    difReps: Math.round(num(reps) - num(ultima.reps)),
    porNombre,
    aviso: porNombre ? 'Coincidencia por nombre (revisar)' : null
  }
}
export const textoCarga = (kg, reps, loadType) =>
  loadType === 'no_load'
    ? `${Math.round(num(reps))} reps`
    : loadType === 'bodyweight'
      ? `BW${num(kg) ? ` ${num(kg) > 0 ? '+' : ''}${num(kg)} kg` : ''} × ${Math.round(num(reps))}`
      : `${num(kg)} kg × ${Math.round(num(reps))}`
