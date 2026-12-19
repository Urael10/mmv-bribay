// Mapeo rutina de Bribay → sesión de entreno MMV (Módulo B §4.4). Puro.
// Los hechos de Bribay se muestran solo en la tarjeta de Hoy: mv_sesion no
// tiene tildes por ejercicio y no se inventan campos nuevos.
import {estructuraBloque, SINONIMOS} from './entreno.js'

// Modos reales del cliente Bribay que no están en SINONIMOS de la pizarra:
// calent = calentamiento por intervalos, inter = intervalos trabajo/descanso
// (encaja en tabata de MMV), libre = bloque sin timer de MMV (tipo libre).
const MODOS_EXTRA = {calent: 'warmup', inter: 'tabata', libre: 'libre'}

const claveSinonimo = s => String(s ?? '').toLowerCase().replace(/[\s_-]/g, '')

// Tipo MMV desde el modo del bloque; si no hay modo conocido, desde el título
// con la misma tabla SINONIMOS; sin match, amrap (como la lectura de pizarra).
export function tipoDesdeBloqueBribay(b) {
  const modo = claveSinonimo(b?.modo)
  if (SINONIMOS[modo]) return SINONIMOS[modo]
  if (MODOS_EXTRA[modo]) return MODOS_EXTRA[modo]
  const titulo = String(b?.t ?? '').toLowerCase()
  if (/\bfor[\s-]?time\b/.test(titulo)) return 'forTime'
  for (const palabra of titulo.split(/[^a-záéíóúñ]+/)) {
    const k = claveSinonimo(palabra.normalize('NFD').replace(/[̀-ͯ]/g, ''))
    if (SINONIMOS[k]) return SINONIMOS[k]
    if (MODOS_EXTRA[k]) return MODOS_EXTRA[k]
  }
  return 'amrap'
}

// Params: solo claves conocidas y en rango sano; fuera de rango se descarta
// el campo (nunca se inventa un tiempo). Además de las claves MMV del
// informe (minutos/intervalo/trab/desc/rond) se leen las claves reales que
// emite el cliente Bribay (min/capMin/cada/rondas, rdParams_ en su código).
const RANGOS = {minutos: [1, 180], intervalo: [10, 600], trab: [5, 600], desc: [5, 600], rond: [1, 30]}
const CLAVES_PARAMS = {
  minutos: ['minutos', 'min', 'capMin'],
  intervalo: ['intervalo', 'cada'],
  trab: ['trab'],
  desc: ['desc'],
  rond: ['rond', 'rondas']
}
export function paramsSanos(params) {
  const out = {}
  if (!params || typeof params !== 'object' || Array.isArray(params)) return out
  for (const [campo, claves] of Object.entries(CLAVES_PARAMS)) {
    for (const k of claves) {
      const v = params[k]
      if (typeof v !== 'number' || !Number.isFinite(v)) continue
      const n = Math.round(v)
      const [lo, hi] = RANGOS[campo]
      if (n >= lo && n <= hi) out[campo] = n
      break // la primera clave presente manda, aunque quede fuera de rango
    }
  }
  return out
}

// Sesión en curso lista para mv_sesion. Bloques sin ejercicios se conservan
// (Entreno los poda al guardar); rutina null o sin bloques → null.
export function sesionDesdeRutinaBribay(rutina) {
  const bloques = Array.isArray(rutina?.bloques) ? rutina.bloques : []
  if (!bloques.length) return null
  return {
    bloques: bloques.map(b => {
      const tipo = tipoDesdeBloqueBribay(b),
        params = paramsSanos(b?.params)
      if (tipo === 'libre') delete params.minutos // sin timer: ningún tiempo fantasma
      return estructuraBloque({
        tipo,
        nombre: typeof b?.t === 'string' ? b.t.trim().slice(0, 80) || undefined : undefined,
        ejercicios: (Array.isArray(b?.ejercicios) ? b.ejercicios : []).filter(
          e => typeof e === 'string' && e.trim()
        ),
        ...params
      })
    }),
    origen: 'bribay'
  }
}

// ¿Este ejercicio está hecho en Bribay? Igualdad exacta de string: si el
// mismo nombre aparece en dos bloques, el tilde aplica a ambas apariciones.
export const esHechoBribay = (ejercicio, hechos) =>
  Array.isArray(hechos) && hechos.includes(ejercicio)
