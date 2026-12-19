// M0b · Modelo derivado «Instrumento» (dominio puro, sin UI ni base).
// Una sola fuente: lectura del día, canales, semana, ayer y promedios salen de acá.
// Calculado al vuelo, nunca persistido. Vigencia desde 2026-12-17 (decisión del dueño):
// los días anteriores no se recalculan con estas reglas; el pasado queda intacto.
import {sumaDias, lunes} from './stats.js'

export const VIGENCIA_INSTRUMENTO = '2026-12-17'
export const PASOS_POR_KM_BICI = 450 // equivalencia declarada: 1 km en bici ≈ 450 pasos
export const ML_POR_VASO = 250
export const META_LECTURA = 85

const num = x => {
  const n = parseFloat(String(x ?? '').replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : 0
}
const clamp100 = x => Math.max(0, Math.min(100, Math.round(x)))
const puntos = (valor, meta) => (meta > 0 ? clamp100((valor / meta) * 100) : 0)
// Única cuenta de la lectura desde canales: la usan el día y cualquier
// recálculo (efecto del siguiente paso), sin aproximaciones paralelas.
export function lecturaDesdeCanales(canales) {
  const incluidos = Object.values(canales || {}).filter(Boolean)
  return incluidos.length
    ? Math.round(incluidos.reduce((sum, c) => sum + c.puntos, 0) / incluidos.length)
    : null
}

// Macros derivados de la meta calórica (30/40/30): nunca valores fijos en el código de pantalla.
export function macrosDeMeta(kcalMeta) {
  const k = num(kcalMeta)
  return {
    proteina: Math.round((k * 0.3) / 4),
    carbos: Math.round((k * 0.4) / 4),
    grasas: Math.round((k * 0.3) / 9)
  }
}

// Un día → canales y lectura. Entrada:
// {fecha, pasos, kmBici, kcal, proteina, aguaMl, suenoH, seriesHechas, seriesTotales,
//  descanso (bool), pesoKg, comidas: [{momento}], metas: {pasos, kcal, aguaMl, suenoH}}
// El peso se devuelve como dato, jamás como canal ni puntaje.
export function diaInstrumento(d = {}) {
  const fecha = d.fecha || VIGENCIA_INSTRUMENTO
  if (fecha < VIGENCIA_INSTRUMENTO)
    return {fecha, vigente: false, lectura: null, canales: null, cenaHecha: null, pesoKg: num(d.pesoKg) || null}
  const m = d.metas || {}
  const pasosEq = Math.round(num(d.pasos) + num(d.kmBici) * PASOS_POR_KM_BICI)
  const macros = macrosDeMeta(m.kcal)
  const canales = {
    actividad: {valor: pasosEq, meta: num(m.pasos), unidad: 'pasos', puntos: puntos(pasosEq, num(m.pasos))},
    comida: {
      valor: Math.round(num(d.kcal)),
      meta: num(m.kcal),
      unidad: 'kcal',
      proteina: Math.round(num(d.proteina)),
      macros,
      puntos: puntos(num(d.kcal), num(m.kcal))
    },
    agua: {
      valor: Math.round(num(d.aguaMl)),
      meta: num(m.aguaMl),
      unidad: 'ml',
      vasos: Math.floor(num(d.aguaMl) / ML_POR_VASO),
      vasosMeta: m.aguaMl > 0 ? Math.round(num(m.aguaMl) / ML_POR_VASO) : 0,
      puntos: puntos(num(d.aguaMl), num(m.aguaMl))
    },
    sueno: {valor: num(d.suenoH), meta: num(m.suenoH), unidad: 'h', puntos: puntos(num(d.suenoH), num(m.suenoH))},
    entreno: d.descanso
      ? null // día de descanso: el canal no existe y no baja la lectura
      : {
          valor: Math.round(num(d.seriesHechas)),
          meta: Math.round(num(d.seriesTotales)),
          unidad: 'series',
          puntos: puntos(num(d.seriesHechas), num(d.seriesTotales))
        }
  }
  const lectura = lecturaDesdeCanales(canales)
  return {
    fecha,
    vigente: true,
    lectura,
    canales,
    // La cena solo está hecha si algo se registró como cena.
    cenaHecha: (d.comidas || []).some(c => String(c?.momento || '').toLowerCase() === 'cena'),
    // Firma explícita A′ v3: {checkinHecho, enCurso, hora}. undefined en cualquiera = cargando/no sé:
    // siguientePaso no lo supone y mantiene el comportamiento anterior.
    checkinHecho: typeof d.checkinHecho === 'boolean' ? d.checkinHecho : undefined,
    enCurso: typeof d.enCurso === 'boolean' ? d.enCurso : undefined,
    hora: Number.isFinite(d.hora) ? d.hora : undefined,
    pesoKg: num(d.pesoKg) || null
  }
}

// Serie de días → semana (lunes a domingo de `fecha`), ayer y promedios,
// todo derivado de la misma serie y de las metas actuales de cada día.
// Los días previos a la vigencia quedan fuera: no se recalculan.
export function serieInstrumento(dias = [], fecha) {
  const porFecha = new Map(dias.map(d => [d.fecha, diaInstrumento(d)]))
  const desde = lunes(fecha)
  const semana = Array.from({length: 7}, (_, i) => {
    const f = sumaDias(desde, i)
    return porFecha.get(f) || {fecha: f, vigente: f >= VIGENCIA_INSTRUMENTO, lectura: null, canales: null}
  })
  const ayer = porFecha.get(sumaDias(fecha, -1)) || null
  const hoy = porFecha.get(fecha) || diaInstrumento({fecha})
  const conLectura = [...porFecha.values()].filter(x => x.vigente && x.lectura !== null)
  const promedio = conLectura.length
    ? Math.round((conLectura.reduce((s, x) => s + x.lectura, 0) / conLectura.length) * 10) / 10
    : null
  const enMeta = semana.filter(x => x.lectura !== null && x.lectura >= META_LECTURA).length
  const conDato = semana.filter(x => x.lectura !== null).length
  return {
    hoy,
    ayer,
    deltaAyer: hoy.lectura !== null && ayer?.lectura != null ? hoy.lectura - ayer.lectura : null,
    semana,
    diasEnMeta: enMeta,
    diasConDato: conDato,
    promedio
  }
}

// Siguiente paso: el canal incluido más flojo manda, en llano y accionable.
// Sin datos o con todo en meta, lo dice sin inventar urgencia.
export function siguientePaso(dia, ctx = {}) {
  if (!dia?.vigente || !dia.canales) return {canal: null, texto: 'El instrumento rige desde hoy: registrá tu día y acá aparece el siguiente paso.'}
  // Limpiar Hoy (A′ v2): el check-in cerrado por defecto se apoya en este paso;
  // si falta, manda antes que cualquier canal hasta las 21:00 hora local
  // (desde las 21:00, canal más flojo) y nunca con una sesión en curso.
  const checkinHecho = ctx.checkinHecho ?? dia.checkinHecho,
    enCurso = ctx.enCurso ?? dia.enCurso,
    hora = ctx.hora ?? dia.hora
  if (checkinHecho === false && enCurso === false && (hora === undefined || hora < 21))
    return {canal: 'checkin', texto: 'Siguiente paso: hacé el check-in de hoy (20 segundos).'}
  const nombres = {actividad: 'sumar pasos o una salida', comida: 'registrar la comida', agua: 'tomar agua', sueno: 'registrar el sueño', entreno: 'hacer las series de hoy'}
  const flojos = Object.entries(dia.canales).filter(([, c]) => c).sort((a, b) => a[1].puntos - b[1].puntos)
  if (!flojos.length) return {canal: null, texto: 'Sin canales hoy.'}
  const [canal, c] = flojos[0]
  if (c.puntos >= META_LECTURA) return {canal: null, texto: 'Día en meta. Nada urgente: seguí así.'}
  if (canal === 'comida' && !dia.cenaHecha && c.puntos > 0)
    return {canal, texto: 'Siguiente paso: registrar la cena.'}
  return {canal, texto: `Siguiente paso: ${nombres[canal]} (${c.puntos} de 100).`}
}

// Comidas (M3): cabecera derivada del mismo modelo. Macros salen de la meta
// calórica (macrosDeMeta), nunca de valores fijos de pantalla.
export const TOPE_PORCION_G = 2000
export const DESHACER_MS = 12000
export const limitarPorcion = g => {
  if (g === '' || g === null || g === undefined) return g
  const n = parseFloat(String(g).replace(',', '.'))
  if (!Number.isFinite(n)) return g
  return Math.max(0, Math.min(TOPE_PORCION_G, n))
}
export function cabeceraComida({fecha, kcal, proteina, carbos, grasas, metaKcal, comidas} = {}) {
  const dia = diaInstrumento({fecha, kcal, proteina, comidas, metas: {kcal: metaKcal}})
  const canal = dia.canales?.comida || {valor: Math.round(num(kcal)), meta: num(metaKcal), macros: macrosDeMeta(metaKcal), puntos: 0}
  const bloquesMeta = Math.max(1, Math.ceil(canal.meta / 200))
  return {
    kcal: canal.valor,
    metaKcal: canal.meta,
    puntos: canal.puntos,
    bloques: Math.min(bloquesMeta, Math.floor(canal.valor / 200)),
    bloquesMeta,
    macros: [
      {clave: 'p', nombre: 'Proteína', valor: Math.round(num(proteina)), meta: canal.macros.proteina},
      {clave: 'c', nombre: 'Carbos', valor: Math.round(num(carbos)), meta: canal.macros.carbos},
      {clave: 'gr', nombre: 'Grasas', valor: Math.round(num(grasas)), meta: canal.macros.grasas}
    ],
    cenaHecha: dia.cenaHecha === true
  }
}

// Entreno y Sueño (M4): helpers puros del panel Instrumento.
// Series individuales: cada serie anotada es un registro propio dentro de la
// sesión en curso (se autoguarda con ella); salir y volver no las pierde.
// Bloques sin cargas (espejo de SIN_CARGAS en entreno.js): no piden series,
// así que el panel «Ejercicio actual» no los ofrece. Las series ya anotadas
// de esos ejercicios se conservan en s.series; solo dejan de ofrecerse.
const SIN_CARGAS_INST = ['movilidad', 'warmup', 'libre']
export const ejerciciosSesion = s =>
  (s?.bloques || []).flatMap((b, bi) =>
    SIN_CARGAS_INST.includes(b?.tipo)
      ? []
      : (b.ejercicios || []).map((e, j) => ({bi, j, nombre: String(e).replace(/[*?]/g, '').trim()})).filter(x => x.nombre)
  )
// Ejercicio actual: el primero sin series anotadas; si todos tienen, el último trabajado.
export function ejercicioActual(s) {
  const lista = ejerciciosSesion(s)
  if (!lista.length) return null
  const hechas = new Set((s.series || []).map(x => x.nombre))
  return lista.find(x => !hechas.has(x.nombre)) || lista[lista.length - 1]
}
export const anotarSerie = (s, {nombre, kg, reps, ahora = Date.now()} = {}) => ({
  ...s,
  series: [...(s?.series || []), {id: ahora, nombre: String(nombre || '').trim(), kg: num(kg), reps: Math.round(num(reps)), hechaEn: ahora}]
})
export const quitarSerie = (s, id) => ({...s, series: (s?.series || []).filter(x => x.id !== id)})
// Descanso entre series por hora de fin: se guarda el instante en que termina,
// no un contador; al volver, el resto se deriva del reloj y no se congela.
export const iniciarDescanso = (s, segundos, ahora = Date.now()) => ({...s, descansoHasta: ahora + Math.max(0, num(segundos)) * 1000})
export const restoDescansoSeg = (s, ahora = Date.now()) =>
  s?.descansoHasta ? Math.max(0, Math.ceil((s.descansoHasta - ahora) / 1000)) : 0
// Sueño: canal en medias horas, sin mínimo forzado (0,5 h también cuenta).
export function canalSueno(horas, metaH = 8) {
  const h = num(horas), meta = num(metaH) || 8
  return {horas: h, meta, mediasHechas: Math.min(Math.round(meta * 2), Math.floor(h * 2)), mediasMeta: Math.round(meta * 2)}
}

// Progreso y Ajustes (M5): comparación automática contra el promedio derivado
// del mismo modelo. Ayer, semana y promedio salen de la misma serie; el
// promedio excluye hoy (compararse consigo mismo no informa) y los días
// previos a la vigencia no entran: el pasado no se recalcula.
export function comparacionProgreso(dias = [], fecha) {
  const s = serieInstrumento(dias, fecha)
  const previos = dias
    .map(d => diaInstrumento(d))
    .filter(x => x.vigente && x.lectura !== null && x.fecha < fecha)
  const promedio = previos.length
    ? Math.round((previos.reduce((a, x) => a + x.lectura, 0) / previos.length) * 10) / 10
    : null
  const deltaPromedio =
    s.hoy.lectura !== null && promedio !== null ? Math.round((s.hoy.lectura - promedio) * 10) / 10 : null
  const texto =
    s.hoy.lectura === null
      ? 'Todavía no hay lectura de hoy para comparar.'
      : promedio === null
        ? 'Primer día del instrumento: mañana empieza la comparación contra tu promedio.'
        : deltaPromedio > 0
          ? `Vas ${String(deltaPromedio).replace('.', ',')} puntos arriba de tu promedio (${String(promedio).replace('.', ',')}).`
          : deltaPromedio < 0
            ? `Vas ${String(Math.abs(deltaPromedio)).replace('.', ',')} puntos abajo de tu promedio (${String(promedio).replace('.', ',')}).`
            : `Estás justo en tu promedio (${String(promedio).replace('.', ',')}).`
  return {...s, promedio, deltaPromedio, diasPromedio: previos.length, texto}
}

// Gráfico de peso: los rótulos van en HTML (nunca texto dentro del SVG, que se
// recorta); acá solo se derivan los valores que la fila de rótulos muestra.
export function rotulosPeso(medidas = []) {
  const puntos = medidas
    .filter(m => num(m?.peso) > 0 && m?.fecha)
    .sort((a, b) => (a.fecha < b.fecha ? -1 : 1))
    .slice(-40)
    .map(m => ({fecha: m.fecha, peso: num(m.peso)}))
  if (!puntos.length) return {puntos, min: null, max: null, ultimo: null, primero: null, delta: null}
  const pesos = puntos.map(p => p.peso)
  return {
    puntos,
    min: Math.min(...pesos),
    max: Math.max(...pesos),
    ultimo: puntos[puntos.length - 1],
    primero: puntos[0],
    delta: Math.round((puntos[puntos.length - 1].peso - puntos[0].peso) * 10) / 10
  }
}

// Tema Instrumento: oscuro por defecto, claro opcional (clase en <html>).
export const temaValido = t => (t === 'claro' ? 'claro' : 'oscuro')
export const claseTema = t => (temaValido(t) === 'claro' ? 'tema-claro' : '')

// ── M2 Actividad/GPS: solo presentación sobre el motor congelado ──────────
// Flag obligatorio (v2.1 B5): se evalúa antes de grabar, nunca durante; ambas
// rutas llaman la misma API del motor y guardan el mismo formato de datos.
// mv_instrumento_gps y mv_gps_checkpoint NO entran en el backup a propósito:
// son estado transitorio del dispositivo, no datos del usuario.
export const flagInstrumentoGps = valor => valor !== '0'
export const CHECKPOINT_MS = 15000 // pérdida máxima de traza por evento (B4)

// Qué controles muestra la pantalla según el estado de la sesión.
// Terminar solo aparece en pausa (un toque, accesible); Pausar va a todo el ancho.
export function controlesGps(estado) {
  return {
    pausar: estado === 'activa',
    reanudar: estado === 'pausada',
    terminar: estado === 'pausada',
    descartar: estado === 'pausada'
  }
}
// Regla N1 (2026-12-19): se guarda si hubo duración y cualquier traza cruda,
// aunque ningún punto sea apto y la medida sea 0. Sin umbral de metros:
// perder el recorrido es peor que guardarlo marcado sin medición confiable.
export const puedeGuardarGps = ({duracionSeg = 0, puntosCrudos = 0} = {}) =>
  num(duracionSeg) > 0 && num(puntosCrudos) >= 1

// GPS honesto: sin señal se dice, el tramo estimado va punteado y nunca se
// promete completar la ruta ni se muestran coordenadas o rumbo.
export function senalHonesta({sinSenalConfiable = false, estimadaM = 0, precisionM = null} = {}) {
  if (sinSenalConfiable)
    return {texto: 'Sin señal confiable todavía. La distancia empieza cuando el GPS fije posición.', punteado: false}
  if (num(estimadaM) > 0)
    return {
      texto: `Hubo un hueco sin señal: ${Math.round(estimadaM)} m estimados en línea recta (tramo punteado), aparte de lo medido.`,
      punteado: true
    }
  if (num(precisionM) > 50)
    return {texto: 'Ubicación aproximada: la distancia no es confiable.', punteado: false}
  return {texto: 'Señal GPS en vivo.', punteado: false}
}

// Checkpoint de recuperación: foto mínima de la sesión abierta, cada ≤15 s.
export function checkpointGps({sesion, puntos = 0, distM = 0, ahora = Date.now()} = {}) {
  if (!sesion || !['activa', 'pausada'].includes(sesion.estado)) return null
  return {sesionId: sesion.id, tipo: sesion.tipo, estado: sesion.estado, puntos, distM: Math.round(num(distM)), ts: ahora}
}
export const checkpointVencido = (cp, ahora = Date.now()) => !cp || ahora - num(cp.ts) > CHECKPOINT_MS

// Matriz de recuperación (B3/B4): qué ofrece la hoja según cómo se cortó.
// Umbral: pérdida máxima 15 s de traza, 0 duplicados, 0 pérdida de la salida.
export function recuperacionGps({haySesion, servicioVivo, estado, huerfano} = {}) {
  if (huerfano && !haySesion) return {hoja: true, titulo: 'Registro GPS anterior sin sesión', opciones: ['descartar']}
  if (!haySesion) return {hoja: false, opciones: []}
  if (estado === 'finalizando') return {hoja: true, titulo: 'Salida sin guardar', opciones: ['guardar', 'descartar']}
  if (estado === 'iniciando') return {hoja: true, titulo: 'Arranque interrumpido', opciones: ['descartar']}
  if (!servicioVivo)
    return {hoja: true, titulo: 'Salida sin guardar', opciones: ['recuperar', 'guardar', 'descartar']}
  return {hoja: false, opciones: []} // servicio vivo: sigue grabando, sin interrumpir
}

// Service worker en espera durante grabación: nunca recargar ni activar
// versión nueva con una sesión abierta; se aplica al terminar.
export const swDebeEsperar = ({grabando} = {}) => !!grabando
