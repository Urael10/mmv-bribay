// MMV · motor GPS (dominio puro): distancia, huecos, pausas y señal desde la traza cruda.
// No toca plugin, reloj, navegador ni base: todo sale de los puntos y de las opciones que le pasan.
//
// Reglas (informe del motor GPS, 2026-12-15):
// - La traza cruda nunca se borra por filtro: vuelve en `trazaCruda` y los descartes se cuentan.
// - Distancia MEDIDA: solo tramos con Δt entre puntos aptos consecutivos ≤ TmaxSeg del tipo,
//   avanzando un ancla cuando dist(ancla, p) ≥ max(umbralAnclaM, precisión de p).
// - Distancia ESTIMADA: línea recta entre extremos de un hueco con TmaxSeg < Δt ≤ 120 s,
//   siempre en su propio campo (`distanciaEstimadaM`), nunca mezclada con la medida.
//   Hueco > 120 s o pausa: 0 m y ancla nueva en el primer punto posterior.
// - Un punto que exige más que velMax desde el ancla es un salto: aislado no tiene efecto;
//   si 3 consecutivos son coherentes entre sí (Δt ≤ TmaxSeg y velocidad entre ellos ≤ velMax)
//   se re-ancla en esa traza nueva, sin contar el salto, y queda un hueco 'reancla-salto'.
// - Relojes: `time` de los puntos es una base; `inicioMs`/`finMs`/`pausas` vienen en el reloj
//   de la sesión (Date.now) y `desfaseMs = reloj de sesión − time del punto` los pasa a la
//   base de los puntos para clasificar los bordes de pausa. Sin desfase, todo va en la misma base.
import {distanciaM} from './actividad.js'

// Una sola tabla por tipo: ningún número de caminata se filtra a bicicleta ni al revés.
// velMax y velMinMovimiento en m/s. `pasos`/`calibracion`: en bicicleta nunca.
export const TIPOS_GPS = {
  caminata: {
    tipo: 'caminata',
    velMax: 12, // m/s (43 km/h): más rápido a pie es un salto de señal
    TmaxSeg: 10, // Δt máximo entre puntos para que el tramo sea distancia medida
    umbralAnclaM: 5,
    maxAccuracyM: 25, // peor precisión aceptada para medir (la traza cruda se conserva igual)
    metrica: 'ritmo', // min/km
    pasos: true,
    calibracion: true, // largo de paso: solo caminata
    velMinMovimiento: 0.5, // m/s: por debajo, el tiempo no cuenta como movimiento
    autoPausa: {despuesSeg: 15} // gracia de parada breve dentro de un tramo en movimiento
  },
  bicicleta: {
    tipo: 'bicicleta',
    velMax: 25, // m/s (90 km/h): una bajada a 50 km/h se mide, no da 0
    TmaxSeg: 10, // igual que caminata: a 5 s, cadencia >5 s dejaba medida y estimada en 0 (2026-12-19)
    umbralAnclaM: 8,
    maxAccuracyM: 30,
    metrica: 'velocidad', // km/h
    pasos: false, // 0 siempre: la distancia en bici no se convierte en pasos
    calibracion: false,
    velMinMovimiento: 1,
    autoPausa: {despuesSeg: 10}
  }
}

const ALIAS_TIPO = {walk: 'caminata', bike: 'bicicleta'}
const ESTIMADA_MAX_SEG = 120

function cfgDe(tipo) {
  const clave = ALIAS_TIPO[tipo] ?? tipo
  const cfg = TIPOS_GPS[clave]
  if (!cfg) throw new RangeError(`tipo GPS no válido: ${tipo}`)
  return cfg
}

// ---------- Señal visible ----------
// Umbrales fijos: buena ≤ 10 m, débil ≤ 25 m, buscando > 25 m, sin precisión o con el último
// punto hace más de 15 s. El texto muestra siempre el número real (o «±? m» si no hay).
export function estadoSenalGps({precision = null, accuracy = null, edadSeg = null} = {}) {
  const p = Number.isFinite(precision) ? precision : accuracy
  const edad = Number.isFinite(edadSeg) && edadSeg >= 0 ? edadSeg : null
  const hayPrecision = Number.isFinite(p) && p > 0
  let estado = 'buscando'
  if (hayPrecision && !(edad != null && edad > 15)) {
    estado = p <= 10 ? 'buena' : p <= 25 ? 'debil' : 'buscando'
  }
  const numero = hayPrecision ? `±${Math.round(p)} m` : '±? m'
  const antiguedad = edad != null && edad > 15 ? ` · hace ${Math.round(edad)} s` : ''
  return {
    estado,
    texto: `GPS ${numero} · señal ${estado === 'debil' ? 'débil' : estado}${antiguedad}`,
    precisionM: hayPrecision ? p : null,
    edadSeg: edad
  }
}

// ---------- Cortes y plan B ----------
// salidas: [{cortes: [{provocado?, motivo?, sinRastro?}, …]}, …]. También acepta por salida
// `corte` (objeto), `cortesNoProvocados` (número) o `corteNoProvocado: true`.
// Un corte sin marca se cuenta como no provocado (proceso muerto, permiso revocado, GPS apagado);
// provocado es el que pidió la persona (pausa/fin manual). Plan B solo con ≥ 2 no provocados.
const MOTIVOS_PROVOCADOS = new Set(['manual', 'pausa', 'fin', 'usuario', 'provocado'])

function cortesDeSalida(salida) {
  if (!salida || typeof salida !== 'object') return []
  if (Array.isArray(salida.cortes)) return salida.cortes
  if (salida.corte && typeof salida.corte === 'object') return [salida.corte]
  if (Number.isFinite(salida.cortesNoProvocados))
    return Array.from({length: Math.max(0, Math.floor(salida.cortesNoProvocados))}, () => ({
      provocado: false
    }))
  if (salida.corteNoProvocado === true || salida.corte === true) return [{provocado: false}]
  return []
}

export function clasificarCortes(salidas = []) {
  const lista = Array.isArray(salidas) ? salidas : []
  let provocados = 0,
    noProvocados = 0,
    sinRastro = 0
  for (const salida of lista) {
    for (const corte of cortesDeSalida(salida)) {
      const c = typeof corte === 'string' ? {motivo: corte} : corte ?? {}
      const motivo = String(c.motivo ?? '').toLowerCase()
      const esProvocado =
        c.provocado === true || c.provocada === true || MOTIVOS_PROVOCADOS.has(motivo)
      if (esProvocado) provocados++
      else noProvocados++
      if (c.sinRastro === true || motivo.includes('sin-rastro') || motivo.includes('sin rastro'))
        sinRastro++
    }
  }
  const planB = noProvocados >= 2
  return {
    salidas: lista.length,
    totalCortes: provocados + noProvocados,
    cortesProvocados: provocados,
    cortesNoProvocados: noProvocados,
    cortesSinRastro: sinRastro,
    planB,
    motivo: planB
      ? '2 o más cortes no provocados: activar plan B (plugin propio)'
      : 'Sin umbral de plan B: hacen falta 2 cortes no provocados'
  }
}

// ---------- Estado del motor por etapas ----------
// Filas para mostrar dónde está cada etapa. `estados` permite pisar estado/detalle por id
// (string = estado, objeto = {estado?, detalle?}) sin tocar la tabla base.
export function tablaEstadoMotor(estados = {}) {
  const filas = [
    {
      id: 'paso0',
      etapa: 'Paso 0',
      estado: 'probado',
      detalle: 'Registro nativo con pantalla apagada verificado en el teléfono.'
    },
    {
      id: 'paso0b',
      etapa: 'Paso 0b',
      estado: 'pendiente',
      detalle: 'Reinicio tras stop, clear, lectura en vivo y origen de time por verificar.'
    },
    {
      id: 'motor',
      etapa: 'Motor',
      estado: 'en-curso',
      detalle: 'Dominio puro de distancia, huecos, pausas y señal; sesión y UI después.'
    },
    {
      id: 'campo',
      etapa: 'Campo',
      estado: 'pendiente',
      detalle: 'Salidas reales por tipo contra referencia objetiva, pantalla apagada.'
    }
  ]
  return filas.map(f => {
    const e = estados?.[f.id]
    if (typeof e === 'string') return {...f, estado: e}
    if (e && typeof e === 'object')
      return {...f, ...(e.estado ? {estado: e.estado} : {}), ...(e.detalle ? {detalle: e.detalle} : {})}
    return f
  })
}

// ---------- Cálculo principal ----------
// puntos: [{id?, latitude/longitude o lat/lon, time, accuracy?, altitude?}, …] en cualquier orden.
// opciones: {pausas: [{inicioMs, finMs} | {inicio, fin} | {desdeMs, hastaMs}], desfaseMs,
//            inicioMs, finMs} — pausas/inicio/fin en reloj de sesión (ver cabecera).
// Devuelve distancia medida y estimada por separado, tiempos, métrica del tipo, pasos
// (bicicleta 0; caminata null: el GPS no cuenta pasos, eso es del sensor), `segs` para la ruta
// ([[{lat, lon, t, alt?}, …], …], un segmento por tramo sin hueco/pausa), huecos de diagnóstico
// {inicio, fin, duracionSeg, motivo} en la base de time de los puntos, conteos de descartes,
// precisión media/máxima de la traza y `sinSenalConfiable` (ningún punto apto para medir).
export function calcularMotorGps(puntos = [], tipo = 'caminata', opciones = {}) {
  const cfg = cfgDe(tipo)
  const entrada = Array.isArray(puntos) ? puntos : []
  const desfaseMs = Number.isFinite(opciones?.desfaseMs) ? opciones.desfaseMs : 0

  // Pausas a la base de los puntos, ordenadas y fusionadas. fin ausente = pausa abierta.
  const pausas = []
  for (const p of Array.isArray(opciones?.pausas) ? opciones.pausas : []) {
    const ini = p?.inicioMs ?? p?.inicio ?? p?.desdeMs ?? p?.desde ?? p?.startMs ?? p?.start
    const fin = p?.finMs ?? p?.fin ?? p?.hastaMs ?? p?.hasta ?? p?.endMs ?? p?.end
    if (!Number.isFinite(ini)) continue
    const intervalo = {
      inicio: ini - desfaseMs,
      fin: Number.isFinite(fin) ? fin - desfaseMs : Infinity
    }
    if (intervalo.fin > intervalo.inicio) pausas.push(intervalo)
  }
  pausas.sort((a, b) => a.inicio - b.inicio)
  const pausasFusionadas = []
  for (const p of pausas) {
    const ult = pausasFusionadas[pausasFusionadas.length - 1]
    if (ult && p.inicio <= ult.fin) ult.fin = Math.max(ult.fin, p.fin)
    else pausasFusionadas.push({...p})
  }
  const enPausa = t => pausasFusionadas.some(p => t >= p.inicio && t < p.fin)
  const pausaEntre = (a, b) => pausasFusionadas.some(p => p.inicio < b && p.fin > a)

  // Normalización: se acepta latitude/longitude (plugin) o lat/lon (ruta guardada).
  const validos = []
  let invalidos = 0
  for (const o of entrada) {
    const lat = o?.latitude ?? o?.lat
    const lon = o?.longitude ?? o?.lon
    const time = o?.time ?? o?.t
    const accuracy = o?.accuracy ?? o?.precision
    const alt = o?.altitude ?? o?.alt
    if (
      !Number.isFinite(lat) || Math.abs(lat) > 90 ||
      !Number.isFinite(lon) || Math.abs(lon) > 180 ||
      !Number.isFinite(time)
    ) {
      invalidos++
      continue
    }
    validos.push({
      id: Number.isFinite(o?.id) ? o.id : null,
      lat,
      lon,
      time,
      accuracy: Number.isFinite(accuracy) && accuracy > 0 ? accuracy : null,
      alt: Number.isFinite(alt) ? alt : null
    })
  }
  validos.sort((a, b) => a.time - b.time || (a.id ?? Infinity) - (b.id ?? Infinity))

  const precisiones = validos.map(p => p.accuracy).filter(v => v != null)
  const precisionMediaM = precisiones.length
    ? precisiones.reduce((a, b) => a + b, 0) / precisiones.length
    : null
  const precisionMaxM = precisiones.length ? Math.max(...precisiones) : null

  // Tiempo total: fin − inicio − pausas (recortadas a la sesión o, sin sesión, a la traza).
  const inicioP = Number.isFinite(opciones?.inicioMs)
    ? opciones.inicioMs - desfaseMs
    : validos[0]?.time ?? null
  let finP = Number.isFinite(opciones?.finMs)
    ? opciones.finMs - desfaseMs
    : validos[validos.length - 1]?.time ?? inicioP
  if (inicioP != null && finP != null && finP < inicioP) finP = inicioP
  const huecos = []
  let tiempoPausaSeg = 0
  if (inicioP != null && finP != null) {
    for (const p of pausasFusionadas) {
      const ini = Math.max(p.inicio, inicioP)
      const fin = Math.min(p.fin, finP)
      if (fin > ini) {
        tiempoPausaSeg += (fin - ini) / 1000
        huecos.push({inicio: ini, fin, duracionSeg: (fin - ini) / 1000, motivo: 'pausa'})
      }
    }
  }
  const tiempoTotalSeg =
    inicioP == null || finP == null
      ? 0
      : Math.max(0, (finP - inicioP) / 1000 - tiempoPausaSeg)

  // Recorrido con ancla.
  const descartados = {invalidos, precision: 0, pausa: 0, salto: 0, tiempo: 0}
  let quietos = 0,
    usados = 0
  let distanciaMedidaM = 0,
    distanciaEstimadaM = 0,
    tiempoMovimientoSeg = 0
  const segs = []
  let segActual = null
  let ancla = null
  let ultimoAceptado = null
  let candidato = [] // puntos de un posible salto, aún sin confirmar
  let candidatoPrevio = null // último aceptado antes del candidato
  let necesitaAnclaNueva = false
  let huboImpreciso = false
  let ultimoTiempoApto = -Infinity

  const puntoSeg = p => {
    const o = {lat: p.lat, lon: p.lon, t: p.time}
    if (p.alt != null) o.alt = Math.round(p.alt)
    return o
  }
  const abrirSeg = p => {
    segActual = [puntoSeg(p)]
    segs.push(segActual)
  }
  const fijarAncla = p => {
    ancla = p
    ultimoAceptado = p
    abrirSeg(p)
    usados++
  }
  // Tiempo en movimiento de un avance de ancla: el Δt del tramo, con tope de auto-pausa
  // (distancia a velMinMovimiento + gracia de parada breve) para no contar una parada larga
  // que quedó dentro del tramo.
  const sumarAvance = (desde, p, d) => {
    distanciaMedidaM += d
    const dt = (p.time - desde.time) / 1000
    tiempoMovimientoSeg += Math.min(dt, d / cfg.velMinMovimiento + cfg.autoPausa.despuesSeg)
  }
  const descartarCandidato = () => {
    descartados.salto += candidato.length
    candidato = []
    candidatoPrevio = null
  }
  const confirmarCandidato = () => {
    huecos.push({
      inicio: candidatoPrevio.time,
      fin: candidato[0].time,
      duracionSeg: (candidato[0].time - candidatoPrevio.time) / 1000,
      motivo: 'reancla-salto'
    })
    abrirSeg(candidato[0])
    usados += candidato.length
    let a = candidato[0]
    for (const p of candidato.slice(1)) {
      segActual.push(puntoSeg(p))
      const d = distanciaM(a, p)
      if (d >= Math.max(cfg.umbralAnclaM, p.accuracy)) {
        sumarAvance(a, p, d)
        a = p
      } else quietos++
    }
    ancla = candidato[candidato.length - 1]
    ultimoAceptado = ancla
    candidato = []
    candidatoPrevio = null
  }

  for (const p of validos) {
    if (enPausa(p.time)) {
      descartados.pausa++
      descartarCandidato()
      necesitaAnclaNueva = true
      continue
    }
    if (p.accuracy == null || p.accuracy > cfg.maxAccuracyM) {
      descartados.precision++
      huboImpreciso = true
      continue
    }
    if (p.time <= ultimoTiempoApto) {
      descartados.tiempo++
      continue
    }
    ultimoTiempoApto = p.time

    if (!ancla || necesitaAnclaNueva || pausaEntre(ultimoAceptado.time, p.time)) {
      // Primer punto, o primer punto tras pausa: ancla nueva, el desplazamiento en pausa es 0.
      descartarCandidato()
      fijarAncla(p)
      necesitaAnclaNueva = false
      huboImpreciso = false
      continue
    }

    const dtUltimo = (p.time - ultimoAceptado.time) / 1000
    if (dtUltimo > cfg.TmaxSeg) {
      // Hueco medible: no suma medida; estimada solo si Δt ≤ 120 s y la velocidad implícita
      // es plausible para el tipo. Después, ancla nueva y segmento nuevo para la ruta.
      descartarCandidato()
      const d = distanciaM(ultimoAceptado, p)
      huecos.push({
        inicio: ultimoAceptado.time,
        fin: p.time,
        duracionSeg: dtUltimo,
        motivo: huboImpreciso ? 'precision' : 'sin-senal'
      })
      if (
        dtUltimo <= ESTIMADA_MAX_SEG &&
        d >= Math.max(cfg.umbralAnclaM, p.accuracy) &&
        d / dtUltimo <= cfg.velMax
      )
        distanciaEstimadaM += d
      fijarAncla(p)
      huboImpreciso = false
      continue
    }

    const dAncla = distanciaM(ancla, p)
    const dtAncla = (p.time - ancla.time) / 1000
    if (dAncla < Math.max(cfg.umbralAnclaM, p.accuracy)) {
      // Quieto respecto del ancla: no suma; si había candidato, era un outlier aislado.
      descartarCandidato()
      ultimoAceptado = p
      usados++
      quietos++
      huboImpreciso = false
      continue
    }
    if (dtAncla > 0 && dAncla / dtAncla <= cfg.velMax) {
      descartarCandidato()
      sumarAvance(ancla, p, dAncla)
      ancla = p
      ultimoAceptado = p
      segActual.push(puntoSeg(p))
      usados++
      huboImpreciso = false
      continue
    }

    // Salto respecto del ancla: candidato a re-ancla si los siguientes son coherentes con él.
    if (candidato.length) {
      const ult = candidato[candidato.length - 1]
      const dtC = (p.time - ult.time) / 1000
      const coherente =
        dtC > 0 && dtC <= cfg.TmaxSeg && distanciaM(ult, p) / dtC <= cfg.velMax
      if (coherente) candidato.push(p)
      else {
        descartados.salto += candidato.length
        candidato = [p]
      }
    } else {
      candidato = [p]
      candidatoPrevio = ultimoAceptado
    }
    huboImpreciso = false
    if (candidato.length >= 3) confirmarCandidato()
  }
  descartarCandidato()

  huecos.sort((a, b) => a.inicio - b.inicio)
  tiempoMovimientoSeg = Math.min(tiempoMovimientoSeg, tiempoTotalSeg || tiempoMovimientoSeg)

  const ritmoSegKm =
    cfg.metrica === 'ritmo' && distanciaMedidaM > 0 && tiempoMovimientoSeg > 0
      ? Math.round(tiempoMovimientoSeg / (distanciaMedidaM / 1000))
      : null
  const velocidadMediaKmh =
    cfg.metrica === 'velocidad' && distanciaMedidaM > 0 && tiempoMovimientoSeg > 0
      ? Math.round((distanciaMedidaM / tiempoMovimientoSeg) * 3.6 * 10) / 10
      : null

  return {
    tipo: cfg.tipo,
    distanciaMedidaM,
    distanciaEstimadaM,
    tiempoTotalSeg,
    tiempoMovimientoSeg,
    tiempoPausaSeg,
    ritmoSegKm, // solo caminata, sobre distancia medida y tiempo en movimiento
    velocidadMediaKmh, // solo bicicleta, ídem
    metricaPrincipal: {
      tipo: cfg.metrica,
      valor: cfg.metrica === 'ritmo' ? ritmoSegKm : velocidadMediaKmh,
      unidad: cfg.metrica === 'ritmo' ? 'seg/km' : 'km/h'
    },
    pasos: cfg.pasos ? null : 0,
    segs,
    huecos,
    trazaCruda: [...entrada],
    conteos: {
      totales: entrada.length,
      validos: validos.length,
      usados,
      quietos,
      descartados: {
        ...descartados,
        total:
          descartados.invalidos +
          descartados.precision +
          descartados.pausa +
          descartados.salto +
          descartados.tiempo
      }
    },
    precisionMediaM,
    precisionMaxM,
    sinSenalConfiable: usados === 0
  }
}
