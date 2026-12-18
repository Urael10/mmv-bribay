// Ruta en vivo (0.55.0, entrega 54): dominio puro sobre los segmentos que ya
// calcula el motor GPS congelado (solo lectura). Ritmo Y velocidad, actual y
// media, para caminata y bicicleta; comparación del resumen contra salidas
// anteriores del mismo tipo; y la regla de «terminar manteniendo apretado».
// Sin coordenadas fuera del dispositivo: acá solo entran agregados y trazos
// locales que nunca salen de la pantalla.
import {distanciaM} from './actividad.js'
import {parciales, distanciaRutaM} from './rutas.js'

export const VENTANA_ACTUAL_MS = 30000 // ventana corta del valor actual
export const MIN_DT_ACTUAL_SEG = 10 // menos que esto: «calculando»
export const MIN_DIST_ACTUAL_M = 10
export const MIN_DIST_MEDIA_M = 50 // M4 (agy 8,5): media con <50 m es ruido del GPS
export const HOLD_MS = 1200 // terminar manteniendo apretado (maqueta Instrumento)

const r1 = n => Math.round(n * 10) / 10
const valido = p => p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Number.isFinite(p.t)

// Ritmo (seg/km) y velocidad (km/h) desde una distancia y un tiempo.
// Ambos siempre: la maqueta muestra las dos celdas, no una según el tipo.
const desdeDistTiempo = (distM, seg) =>
  distM > 0 && seg > 0
    ? {ritmoSegKm: Math.round(seg / (distM / 1000)), velocidadKmh: r1((distM / seg) * 3.6)}
    : {ritmoSegKm: null, velocidadKmh: null}

// Métricas en vivo. Actual: últimos ~30 s de puntos del último segmento
// (t en ms, reloj del punto); la distancia haversine acumulada sobre la
// ventana / dt es el suavizado simple (un punto suelto no manda). Sin
// ventana suficiente (<10 s o <10 m) el actual es null = «calculando». En
// pausa no hay actual: el último tramo ya no es «ahora». Media: distancia
// medida / tiempo en movimiento, como el motor, con piso de 50 m (M4): con
// menos, el error de posición manda y la media sale disparatada; null =
// «calculando» hasta juntar distancia de verdad.
// B1 · Reloj: `ahoraMs` viene en reloj de sesión y `desfaseMs` = sesión −
// punto (mismo contrato que el motor), así que ahora en base del punto es
// ahoraMs − desfaseMs. Si el último punto tiene más de 30 s, el actual es
// null (no se congela el último valor como si fuera ahora); dentro de los
// 30 s, dt llega hasta ahora, así que el valor decae con el reloj aunque no
// entren puntos nuevos. Sin ahoraMs se ancla al último punto (compat).
export function metricasEnVivo({
  segs = [],
  distanciaMedidaM = 0,
  tiempoMovimientoSeg = 0,
  enPausa = false,
  ahoraMs = null,
  desfaseMs = 0
} = {}) {
  const distMediaM = +distanciaMedidaM || 0
  const media =
    distMediaM >= MIN_DIST_MEDIA_M
      ? desdeDistTiempo(distMediaM, +tiempoMovimientoSeg || 0)
      : {ritmoSegKm: null, velocidadKmh: null}
  let actual = {ritmoSegKm: null, velocidadKmh: null}
  const ultimoSeg = [...(segs || [])].reverse().find(g => Array.isArray(g) && g.some(valido))
  if (!enPausa && ultimoSeg) {
    const pts = ultimoSeg.filter(valido)
    const tFin = pts[pts.length - 1].t
    const ahoraPunto = Number.isFinite(ahoraMs)
      ? ahoraMs - (Number.isFinite(desfaseMs) ? desfaseMs : 0)
      : tFin
    // Desfase viejo puede dejar «ahora» antes del último punto: edad 0, nunca negativa.
    const ahora = Math.max(ahoraPunto, tFin)
    if (ahora - tFin <= VENTANA_ACTUAL_MS) {
      const ventana = pts.filter(p => p.t >= tFin - VENTANA_ACTUAL_MS) // ventana del tramo; dt sí llega hasta ahora (decae)
      if (ventana.length >= 2) {
        const dt = (ahora - ventana[0].t) / 1000
        let dist = 0
        for (let i = 1; i < ventana.length; i++) dist += distanciaM(ventana[i - 1], ventana[i])
        if (dt >= MIN_DT_ACTUAL_SEG && dist >= MIN_DIST_ACTUAL_M) actual = desdeDistTiempo(dist, dt)
      }
    }
  }
  return {
    ritmoActualSegKm: actual.ritmoSegKm,
    velocidadActualKmh: actual.velocidadKmh,
    ritmoMedioSegKm: media.ritmoSegKm,
    velocidadMediaKmh: media.velocidadKmh
  }
}

// Formato llano con coma decimal: «5:30 min/km», «10,9 km/h». Sin dato, null
// para que la pantalla diga «calculando» en vez de inventar un cero.
export function formatoRitmoVivo(segKm) {
  if (!Number.isFinite(segKm) || segKm <= 0) return null
  const m = Math.floor(segKm / 60),
    s = Math.round(segKm % 60)
  return `${s === 60 ? m + 1 : m}:${String(s === 60 ? 0 : s).padStart(2, '0')} min/km`
}
export const formatoVelocidadViva = kmh =>
  Number.isFinite(kmh) && kmh > 0 ? `${r1(kmh).toFixed(1).replace('.', ',')} km/h` : null

// Comparación del resumen: promedio de ritmo de las últimas 5 rutas guardadas
// del mismo tipo (fila rutas: tipo, distM, seg, ritmo?), excluyendo la recién
// guardada si se la puede identificar por id. Sin historial devuelve null y
// la pantalla lo dice en llano; nunca compara contra otro tipo.
export function compararSalida({tipo, ritmoMedioSegKm, rutas = [], excluirId = null} = {}) {
  if (!tipo || !Number.isFinite(ritmoMedioSegKm) || ritmoMedioSegKm <= 0) return null
  const ritmoDe = r =>
    Number.isFinite(r?.ritmo) && r.ritmo > 0
      ? r.ritmo
      : r?.distM > 0 && r?.seg > 0
        ? Math.round(r.seg / (r.distM / 1000))
        : null
  const previas = (rutas || [])
    .filter(r => r && r.tipo === tipo && (excluirId == null || r.id !== excluirId) && ritmoDe(r))
    .sort(
      (a, b) =>
        (b.inicio || 0) - (a.inicio || 0) ||
        // Desempate estable con ids UUID (string): restar strings daba NaN.
        String(b.id ?? '').localeCompare(String(a.id ?? ''))
    )
    .slice(0, 5)
  if (!previas.length) return null
  const promedioSegKm = Math.floor(previas.reduce((s, r) => s + ritmoDe(r), 0) / previas.length) // piso: la media no se infla al redondear
  const n = previas.length
  const nombre =
    tipo === 'bicicleta'
      ? n === 1
        ? '1 salida en bicicleta'
        : `${n} salidas en bicicleta`
      : n === 1
        ? '1 caminata'
        : `${n} caminatas`
  return {
    n,
    promedioSegKm,
    texto: `Tu promedio (${nombre}): ${formatoRitmoVivo(promedioSegKm)} · hoy ${formatoRitmoVivo(ritmoMedioSegKm).replace(' min/km', '')}`
  }
}

// Terminar manteniendo apretado: regla pura para poder probarla sin DOM.
// Un toque corto nunca termina; el progreso rellena el botón.
export const debeTerminarHold = ms => Number.isFinite(ms) && ms >= HOLD_MS
export const progresoHold = ms => Math.max(0, Math.min(1, (Number.isFinite(ms) ? ms : 0) / HOLD_MS))

// B (0.58) · Hoja deslizable: detalle por km. Kilómetros completos con su
// ritmo y el km en curso como parcial (metros recorridos, sin ritmo
// inventado). Sin km completo todavía, solo el parcial si hay ≥50 m.
export function detallePorKm(segs = []) {
  const completos = parciales(segs || [])
  const filas = completos.map((seg, i) => ({km: i + 1, seg, ritmoSegKm: seg, parcial: false}))
  const resto = Math.round(distanciaRutaM(segs || []) - completos.length * 1000)
  if (resto >= 50) filas.push({km: completos.length + 1, metros: resto, ritmoSegKm: null, parcial: true})
  return filas
}

// Ritmo relativo a la media de la salida: puntaje 0-100 para la escala
// rojo→lima (más rápido que la media = puntaje alto) y grosor 4-8 px en el
// mismo sentido, para que el ritmo se lea sin depender del color.
export function puntajeRitmo(ritmoSegKm, medioSegKm) {
  if (!(ritmoSegKm > 0) || !(medioSegKm > 0)) return null
  return Math.max(0, Math.min(100, Math.round(50 + ((medioSegKm - ritmoSegKm) / medioSegKm) * 150)))
}
export function grosorRitmo(ritmoSegKm, medioSegKm) {
  const p = puntajeRitmo(ritmoSegKm, medioSegKm)
  return p == null ? 5 : Math.round((4 + (p / 100) * 4) * 10) / 10
}
