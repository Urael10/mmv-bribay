// Propuesta 9,5 (0.57.0, entrega 56): dominio puro de lo reorganizado y lo nuevo.
// Sin UI ni base: historial de rutinas, origen, cierre del día, descanso EMOM
// adaptable, porción que aprende, semana en una frase, orden de Hoy y las
// visualizaciones de Progreso (tendencia, dumbbell, constancia). Todo sale de
// datos reales ya guardados; lo que no existe se declara, no se inventa.
import {claveEjercicio, seriePesada, llevaVideo} from './entreno.js'
import {diaInstrumento, lecturaDesdeCanales, META_LECTURA} from './instrumento.js'
import {totales, claveAl} from './alimentos.js'
import {sumaDias, lunes} from './stats.js'

const num = x => {
  const n = parseFloat(String(x ?? '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}
const limpio = e => String(e ?? '').replace(/[*?]/g, '').replace(/\s+/g, ' ').trim()
export const esFecha = f => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(f || ''))
  if (!m) return false
  const [a, mes, dia] = [+m[1], +m[2], +m[3]],
    d = new Date(Date.UTC(a, mes - 1, dia))
  return d.getUTCFullYear() === a && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia
}

// ── Origen de la sesión (foto / repetir / manual / plantilla) ──────────────
export const ORIGENES = ['foto', 'repetir', 'manual', 'plantilla', 'bribay']
export const origenValido = o => (ORIGENES.includes(o) ? o : null)
export const etiquetaOrigen = o =>
  ({foto: 'Foto de pizarra', repetir: 'Repetida', manual: 'Manual', plantilla: 'Plantilla', bribay: 'Rutina de Bribay'})[o] || 'Sin origen registrado'
// La entrada recordada de Entreno (mv_entrada) se traduce al origen que se guarda.
export const origenDesdeEntrada = e =>
  ({pizarra: 'foto', foto: 'foto', ultima: 'repetir', repetir: 'repetir', plantilla: 'plantilla', plantillas: 'plantilla', manual: 'manual'})[e] || 'manual'

// ── Historial de rutinas ────────────────────────────────────────────────────
// Duración declarada: suma de minutos de los bloques (no hay duración real
// guardada aparte; si un bloque no tiene minutos, no suma nada inventado).
export const duracionSesion = s =>
  (s?.bloques || []).reduce((a, b) => a + (num(b.minutos) > 0 ? num(b.minutos) : 0), 0)
export function resumenHistorial(s) {
  const bloques = s?.bloques || []
  return {
    id: s?.id,
    fecha: s?.fecha || '',
    rpe: num(s?.rpe) >= 1 && num(s?.rpe) <= 10 ? num(s.rpe) : null,
    minutos: duracionSesion(s),
    nBloques: bloques.length,
    nEjercicios: bloques.reduce((a, b) => a + (b.ejercicios || []).filter(e => limpio(e)).length, 0),
    origen: origenValido(s?.origen)
  }
}
const textoBuscable = s =>
  [
    s?.fecha || '',
    etiquetaOrigen(s?.origen),
    ...(s?.bloques || []).flatMap(b => [b.tipo || '', ...(b.ejercicios || []).map(limpio)])
  ]
    .join(' ')
    .toLowerCase()
// Lista por fecha (nueva primero; a igual fecha, id mayor) y buscador por
// ejercicio, tipo de bloque, fecha u origen. Sin búsqueda, todo el historial.
export function filtrarHistorial(sesiones, q = '') {
  const t = String(q || '').trim().toLowerCase()
  return [...(sesiones || [])]
    .filter(s => s && esFecha(s.fecha))
    .filter(s => !t || textoBuscable(s).includes(t))
    .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : (b.id || 0) - (a.id || 0)))
}
// Registros que nacen de una sesión guardada: la misma regla que usaba
// «Terminar y guardar» (solo ejercicios con carga o serie pesada).
export function registrosDesdeSesion(sesion, sid) {
  const R = []
  for (const b of sesion?.bloques || [])
    (b.ejercicios || []).forEach((e, j) => {
      const x = b.reg?.[j],
        c = claveEjercicio(e),
        sp = seriePesada(x)
      if (!x || !c || !(num(x.kg) || num(x.reps) || num(x.repsL) || num(x.repsR) || sp)) return
      R.push({
        fecha: sesion.fecha,
        sesionId: sid,
        clave: c,
        nombre: e,
        tipo: b.tipo,
        kg: num(x.kg),
        reps: Math.round(num(x.reps)),
        repsL: Math.round(num(x.repsL)),
        repsR: Math.round(num(x.repsR)),
        uni: !!x.uni,
        rondas: num(b.rondas),
        extra: num(b.extra),
        minOk: num(b.minOk),
        tiempo: num(b.tiempo),
        ...(sp ? {pkg: sp.kg, preps: sp.reps} : {}),
        ...(num(b.rpe) >= 1 && num(b.rpe) <= 10 ? {rpeBloque: num(b.rpe)} : {}),
        ...(llevaVideo(e) && b.video ? {video: true} : {})
      })
    })
  return R
}
// Detalle para mostrar: bloques con ejercicios y su carga (del reg del bloque
// o, si falta, del registro guardado de esa sesión). Sin carga = sin dato.
export function detalleSesion(sesion, registros = []) {
  const deSesion = (registros || []).filter(r => r.sesionId === sesion?.id || (r.sesionId == null && r.fecha === sesion?.fecha))
  return (sesion?.bloques || []).map(b => ({
    tipo: b.tipo,
    minutos: num(b.minutos) || 0,
    ejercicios: (b.ejercicios || [])
      .map((e, j) => {
        if (!limpio(e)) return null
        const x = b.reg?.[j],
          r = deSesion.find(y => y.clave === claveEjercicio(e) && y.tipo === b.tipo)
        const kg = num(x?.kg) || num(r?.kg),
          reps = Math.round(num(x?.reps) || num(r?.reps)),
          uni = !!(x?.uni || r?.uni),
          repsL = Math.round(num(x?.repsL) || num(r?.repsL)),
          repsR = Math.round(num(x?.repsR) || num(r?.repsR))
        return {
          pos: j,
          nombre: limpio(e),
          video: llevaVideo(e),
          kg: kg || null,
          reps: uni ? null : reps || null,
          repsL: uni ? repsL || null : null,
          repsR: uni ? repsR || null : null,
          uni
        }
      })
      .filter(Boolean)
  }))
}
// Edición del historial. Forma de `edit`: {fecha, rpe, bloques:[{minutos,
// ejercicios:[{nombre, kg, reps}]}]}. Se conserva todo lo demás de la sesión
// y de cada bloque (rondas, tiempo, video, serie pesada del reg si sigue).
// Estado inicial de edición: puro, sin mutar sesión ni detalle (copias nuevas).
export function estadoInicialEdicion(sesion, detalle) {
  return {
    id: sesion?.id,
    fecha: sesion?.fecha,
    rpe: sesion?.rpe ?? '',
    original: sesion,
    bloques: (sesion?.bloques || []).map((b, i) => ({
      minutos: b.minutos || '',
      ejercicios: (detalle?.[i]?.ejercicios || []).map(e => ({
        pos: e.pos, nombre: e.nombre, kg: e.kg ?? '', reps: e.reps ?? '',
        repsL: e.repsL ?? '', repsR: e.repsR ?? '', uni: e.uni
      }))
    }))
  }
}
// Handlers de edición puros e inmutables: cambian solo lo tocado y conservan
// el resto del estado (fecha, RPE, otros bloques/ejercicios y `original`).
export function cambiarMinutos(edit, i, minutos) {
  return {...edit, bloques: (edit?.bloques || []).map((b, k) => (k === i ? {...b, minutos} : b))}
}
export function cambiarEjercicio(edit, i, j, parche) {
  return {
    ...edit,
    bloques: (edit?.bloques || []).map((b, k) =>
      k === i
        ? {...b, ejercicios: (b.ejercicios || []).map((e, m) => (m === j ? {...e, ...parche} : e))}
        : b
    )
  }
}
export function validarEdicionHistorial(edit) {
  const errores = []
  if (!esFecha(edit?.fecha)) errores.push('La fecha no es válida.')
  const rpeVacio = edit?.rpe === '' || edit?.rpe === null || edit?.rpe === undefined,
    rpe = num(edit?.rpe)
  if (!rpeVacio && !(rpe >= 1 && rpe <= 10)) errores.push('El RPE va de 1 a 10, o dejalo vacío.')
  const bloques = edit?.bloques || []
  if (!bloques.length) errores.push('La rutina quedó sin bloques.')
  bloques.forEach((b, i) => {
    if (num(b.minutos) < 0 || num(b.minutos) > 600) errores.push(`Bloque ${i + 1}: minutos fuera de rango (0–600).`)
    ;(b.ejercicios || []).forEach(e => {
      if (num(e.kg) < 0 || num(e.kg) > 1000) errores.push(`«${limpio(e.nombre) || 'Ejercicio'}»: kg fuera de rango.`)
      if (num(e.reps) < 0 || num(e.reps) > 10000) errores.push(`«${limpio(e.nombre) || 'Ejercicio'}»: reps fuera de rango.`)
    })
  })
  if (!bloques.some(b => (b.ejercicios || []).some(e => limpio(e.nombre))))
    errores.push('La rutina quedó sin ejercicios.')
  return errores
}
export function aplicarEdicionHistorial(original, edit) {
  const bloques = (original?.bloques || []).map((b, i) => {
    const eb = edit?.bloques?.[i] || {}
    const ejercicios = [],
      reg = {}
    ;(eb.ejercicios || []).forEach((e, k) => {
      const crudo = String(e.nombre || '').replace(/\s+/g, ' ').trim()
      if (!limpio(crudo)) return
      const pos = Number.isInteger(e.pos) ? e.pos : k,
        original = b.ejercicios?.[pos] || '',
        nombre = crudo.includes('*') || !llevaVideo(original) ? crudo : crudo + ' *',
        j = ejercicios.length
      ejercicios.push(nombre)
      const previo = b.reg?.[pos] || {}
      const kg = num(e.kg),
        reps = Math.round(num(e.reps))
      if (kg || reps || num(e.repsL) || num(e.repsR) || previo.pkg || previo.uni)
        reg[j] = previo.uni
          ? {...previo, kg: kg || '', repsL: Math.round(num(e.repsL)) || '', repsR: Math.round(num(e.repsR)) || ''}
          : {...previo, kg: kg || '', reps: reps || ''}
    })
    return {...b, minutos: eb.minutos === '' || eb.minutos == null ? b.minutos || 0 : num(eb.minutos), ejercicios, reg}
  })
  const out = {...original, fecha: edit.fecha, bloques: bloques.filter(b => b.ejercicios.length)}
  if (edit.rpe === '' || edit.rpe == null) delete out.rpe
  else out.rpe = Math.round(num(edit.rpe))
  return out
}
// Renombres que la edición introduce (misma posición, clave distinta): la capa
// de datos los pasa por biblioteca.js antes de guardar, para que el historial
// entero siga enlazado con el nombre nuevo.
export function renombresHistorial(original, editada) {
  const out = []
  ;(original?.bloques || []).forEach((b, i) => {
    const editados = editada?.bloques?.[i]?.ejercicios || []
    editados.forEach((nuevoRaw, k) => {
      const pos = Number.isInteger(nuevoRaw?.pos) ? nuevoRaw.pos : k,
        e = b.ejercicios?.[pos],
        nuevo = typeof nuevoRaw === 'string' ? nuevoRaw : nuevoRaw?.nombre
      if (!limpio(e) || !limpio(nuevo)) return
      const vieja = claveEjercicio(e)
      if (vieja && vieja !== claveEjercicio(nuevo) && !out.some(x => x.viejaClave === vieja))
        out.push({viejaClave: vieja, nuevoNombre: limpio(nuevo), viejoNombre: limpio(e)})
    })
  })
  return out
}

// ── Foto de pizarra: dudosa corregible sin tipear ───────────────────────────
// Opciones de la biblioteca parecidas a lo leído (por palabras en común),
// sin repetir lo ya leído. Si no hay parecidas, queda «está bien así»/quitar.
export function opcionesDudosa(texto, nombres = [], n = 3) {
  const base = new Set(claveEjercicio(texto).split(' ').filter(Boolean))
  if (!base.size) return []
  return [...new Set((nombres || []).map(limpio).filter(Boolean))]
    .filter(nombre => limpio(nombre).toLowerCase() !== limpio(texto).toLowerCase())
    .map(nombre => {
      const pal = claveEjercicio(nombre).split(' ').filter(Boolean)
      const comunes = pal.filter(p => base.has(p)).length
      return {nombre, puntaje: comunes / Math.max(base.size, pal.length)}
    })
    .filter(x => x.puntaje > 0)
    .sort((a, b) => b.puntaje - a.puntaje || a.nombre.localeCompare(b.nombre, 'es'))
    .slice(0, n)
    .map(x => x.nombre)
}
// Aplica la corrección elegida con un toque: nombre nuevo (conserva el «*» de
// video), el mismo nombre confirma y saca el «?», null quita el ejercicio.
export function corregirDudosa(bloques, bi, j, eleccion) {
  return (bloques || []).map((b, i) => {
    if (i !== bi) return b
    const ejercicios = [...(b.ejercicios || [])]
    if (eleccion === null) ejercicios.splice(j, 1)
    else if (ejercicios[j] !== undefined)
      ejercicios[j] = limpio(eleccion) + (llevaVideo(ejercicios[j]) ? ' *' : '')
    return {...b, ejercicios}
  })
}

// ── Hoy: héroe, siguiente paso con cuenta, cierre del día, orden ───────────
// Segmentos de 5 puntos con parcial (78 = 15 llenos + 60 % del 16.º).
export function segmentosLectura(lectura) {
  const v = Math.max(0, Math.min(100, num(lectura)))
  const llenos = Math.floor(v / 5)
  return {total: 20, llenos, parcial: Math.round(((v - llenos * 5) / 5) * 100), metaSegmento: META_LECTURA / 5}
}
// Singular/plural honesto: 1 punto, 0 puntos, resto puntos.
export const textoPuntos = n => `${n} ${Math.abs(n) === 1 ? 'punto' : 'puntos'}`
const NOMBRE_CANAL = {actividad: 'Actividad', comida: 'Comida', agua: 'Agua', sueno: 'Sueño', entreno: 'Entreno'}
// La cuenta detrás del siguiente paso: canal más flojo, cuánto falta para la
// meta del canal y cuánto movería la lectura llegar ahí. Sin inventar: si el
// canal ya está en meta o no hay canales, lo dice.
export function detalleSiguientePaso(dia) {
  if (!dia?.canales) return null
  const incluidos = Object.entries(dia.canales).filter(([, c]) => c)
  if (!incluidos.length) return null
  const [canal, c] = [...incluidos].sort((a, b) => a[1].puntos - b[1].puntos)[0]
  if (c.puntos >= META_LECTURA) return {canal: null, texto: 'Todos tus canales están en meta hoy.'}
  const faltan = META_LECTURA - c.puntos,
    // Efecto recalculado con la misma cuenta de la lectura (redondeo real),
    // no faltan/incluidos aproximado.
    efecto =
      lecturaDesdeCanales({...dia.canales, [canal]: {...c, puntos: META_LECTURA}}) -
      lecturaDesdeCanales(dia.canales)
  let extra = ''
  if (canal === 'agua' && c.vasosMeta > 0) {
    const porVaso = 100 / c.vasosMeta,
      vasos = Math.ceil(faltan / porVaso)
    extra = ` Son ${vasos} ${vasos === 1 ? 'vaso' : 'vasos'} más (${c.vasos}/${c.vasosMeta}).`
  }
  return {
    canal,
    faltan,
    efecto,
    texto: `${NOMBRE_CANAL[canal]} va en ${textoPuntos(c.puntos)}: faltan ${faltan} para la meta ${META_LECTURA} del canal y eso ${efecto === 0 ? 'no movería tu lectura redondeada' : efecto === 1 ? 'subiría tu lectura 1 punto' : `subiría tu lectura unos ${textoPuntos(efecto)}`}.${extra}`
  }
}
// Cierre del día (nuevo): a las 21:00, el día en una frase + paso de mañana.
// Antes de las 21:00 o apagado no se muestra la frase (nada de cierre falso).
export function cierreDelDia(dia, {hora = 0, activado = false} = {}) {
  if (!activado) return {visible: false, motivo: 'apagado'}
  if (hora < 21) return {visible: false, motivo: 'antes-de-21', texto: 'A las 21:00, tu día en una frase y el paso de mañana.'}
  const incluidos = Object.entries(dia?.canales || {}).filter(([, c]) => c)
  if (!incluidos.length || dia.lectura === null || incluidos.every(([, c]) => !c.valor))
    return {visible: true, frase: 'Hoy no registraste datos: el cierre no inventa un día.', pasoManana: 'Mañana: empezá con el check-in de 20 segundos.'}
  const mejor = [...incluidos].sort((a, b) => b[1].puntos - a[1].puntos)[0],
    flojo = [...incluidos].sort((a, b) => a[1].puntos - b[1].puntos)[0]
  const frase =
    dia.lectura >= META_LECTURA
      ? `Día en meta: lectura ${dia.lectura}, con ${NOMBRE_CANAL[mejor[0]].toLowerCase()} como lo más fuerte (${mejor[1].puntos}).`
      : `Lectura ${dia.lectura} de ${META_LECTURA}: ${NOMBRE_CANAL[mejor[0]].toLowerCase()} sostuvo el día (${mejor[1].puntos}) y ${NOMBRE_CANAL[flojo[0]].toLowerCase()} quedó flojo (${flojo[1].puntos}).`
  const pasoManana =
    flojo[1].puntos >= META_LECTURA
      ? 'Mañana: repetí lo de hoy, sin agregar nada.'
      : `Mañana: empezá por ${NOMBRE_CANAL[flojo[0]].toLowerCase()}, que hoy quedó en ${textoPuntos(flojo[1].puntos)}.`
  return {visible: true, frase, pasoManana}
}
// Orden de Hoy personalizable (nuevo): qué acceso GPS va primero.
export const ordenAccesosHoy = pref =>
  pref === 'bicicleta' ? ['bicicleta', 'caminata'] : ['caminata', 'bicicleta']

// ── Entreno: descanso EMOM que se adapta (nuevo) ────────────────────────────
// Si el minuto cierra y la serie no se marcó, el reloj espera en el borde del
// segmento siguiente sin perder la serie. Apagado: pasa de serie como siempre.
export function debeEsperarEmom({activado, tipo, iAnterior, iActual, marcadas = [], previoAnterior = false} = {}) {
  if (!activado || tipo !== 'emom' || previoAnterior) return false
  if (!Number.isInteger(iAnterior) || !Number.isInteger(iActual) || iActual <= iAnterior) return false
  return !marcadas.includes(iAnterior)
}
export const inicioSegmentoMs = (segs, i) =>
  (segs || []).slice(0, Math.max(0, i)).reduce((a, s) => a + s.s, 0) * 1000

// ── Comidas: porción que aprende (nuevo) ────────────────────────────────────
// Activada: la porción habitual del historial (mediana, ya calculada en el
// atajo). Apagada: la porción guardada del alimento en tu base.
export function porcionParaAtajo(sugerido, base = [], aprende = true) {
  const al = sugerido?.alimentoId != null ? (base || []).find(a => a.id === sugerido.alimentoId) : null
  if (aprende) return num(sugerido?.g) || num(al?.porcion) || 100
  return num(al?.porcion) || num(sugerido?.g) || 100
}
// Porción al elegir desde búsqueda/Mis: habitual si aprende y hay atajo.
export function porcionDesdeAtajos(atajos, alimento, aprende = true) {
  const a = (atajos || []).find(
    x => x.tipo === 'alimento' && x.origen?.alimentoId != null && x.origen.alimentoId === alimento?.id
  )
  return a ? porcionParaAtajo(a.origen, [alimento], aprende) : num(alimento?.porcion) || 100
}
// Tabs de atajos: recientes (última vez primero), frecuentes (más veces) y
// mis alimentos (comidas guardadas). Mismos atajos, otro orden honesto.
export function atajosPorTab(atajos, tab) {
  const lista = [...(atajos || [])]
  const ult = a => a.ult || a.origen?.ult || a.origen?.comida?.fecha || '',
    veces = a => a.veces || a.origen?.veces || 0
  if (tab === 'recientes') return lista.sort((a, b) => String(ult(b)).localeCompare(String(ult(a))))
  if (tab === 'frecuentes') return lista.sort((a, b) => veces(b) - veces(a))
  return lista
}

// ── Progreso: tendencia, dumbbell, constancia, semana en una frase ─────────
// Único filtro de día válido para Progreso: sin registro no hay lectura ni
// canal que promediar (un día vacío no baja promedios ni dibuja puntos).
export const diaConRegistro = d => !!d?.hayRegistro
// Serie de días Instrumento desde las tablas crudas (misma cuenta que Hoy).
export function diasDesdeDatos({desde, hasta, habitos = [], comidas = [], actividades = [], sesiones = [], metas = {}} = {}) {
  const dias = []
  for (let f = desde; f <= hasta; f = sumaDias(f, 1)) {
    const h = habitos.find(x => x.fecha === f),
      cs = comidas.filter(c => c.fecha === f),
      t = totales(cs.flatMap(c => c.items || [])),
      ss = sesiones.filter(s => s.fecha === f),
      series =
        ss.reduce((s, x) => s + (x.series?.length || 0), 0) ||
        ss.reduce((s, x) => s + (x.bloques || []).reduce((b, bl) => b + (bl.ejercicios?.length || 0), 0), 0)
    dias.push({
      ...diaInstrumento({
        fecha: f,
        pasos: h?.pasos,
        kmBici: actividades.filter(a => a.fecha === f && a.tipo === 'bicicleta').reduce((s, a) => s + num(a.km), 0),
        kcal: t.kcal,
        proteina: t.p,
        aguaMl: h?.agua,
        suenoH: h?.sueno,
        seriesHechas: series,
        seriesTotales: series,
        descanso: !!h?.descansoEntreno,
        comidas: cs,
        metas
      }),
      descanso: !!h?.descansoEntreno,
      hayRegistro: !!(h?.pasos || h?.agua || h?.sueno || h?.descansoEntreno || cs.length || ss.length ||
        actividades.some(a => a.fecha === f))
    })
  }
  return dias
}
const percentil = (vals, p) => {
  if (!vals.length) return null
  const s = [...vals].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))))]
}
// Tendencia 28 días: puntos con lectura, banda habitual (p10–p90 de los días
// previos con lectura) y meta. Con menos de 2 puntos no hay línea que dibujar.
export function tendencia28(dias, fecha) {
  const ventana = (dias || []).filter(d => d.fecha > sumaDias(fecha, -28) && d.fecha <= fecha)
  const puntos = ventana.filter(d => diaConRegistro(d) && d.lectura !== null && d.lectura !== undefined)
  const previos = puntos.filter(d => d.fecha < fecha).map(d => d.lectura)
  return {
    puntos: puntos.map(d => ({fecha: d.fecha, lectura: d.lectura})),
    banda: previos.length >= 3 ? {min: percentil(previos, 10), max: percentil(previos, 90)} : null,
    meta: META_LECTURA,
    hoy: puntos.find(d => d.fecha === fecha)?.lectura ?? null
  }
}
// Promedio de lectura de días previos: con un solo día no es promedio.
export function promedioLectura(dias, fecha) {
  const previos = (dias || []).filter(
    d => d.fecha < fecha && d.fecha > sumaDias(fecha, -28) && d.lectura != null && diaConRegistro(d)
  )
  return previos.length >= 2
    ? {valor: Math.round(previos.reduce((a, d) => a + d.lectura, 0) / previos.length), dias: previos.length}
    : null
}
// Dumbbell hoy vs tu promedio por canal (previos con canal, hasta 28 días).
export function dumbbellCanales(dias, fecha) {
  const hoyDia = (dias || []).find(d => d.fecha === fecha),
    previos = (dias || []).filter(d => d.fecha < fecha && d.fecha > sumaDias(fecha, -28) && d.canales && diaConRegistro(d))
  if (!hoyDia?.canales || !diaConRegistro(hoyDia)) return [] // hoy sin registro: sin dumbbell, no ceros inventados
  return Object.entries(hoyDia.canales)
    .filter(([, c]) => c)
    .map(([canal, c]) => {
      const vals = previos.map(d => d.canales?.[canal]?.puntos).filter(v => Number.isFinite(v))
      return {
        canal,
        nombre: NOMBRE_CANAL[canal],
        hoy: c.puntos,
        promedio: vals.length >= 2 ? Math.round(vals.reduce((a, v) => a + v, 0) / vals.length) : null,
        dias: vals.length,
        meta: META_LECTURA
      }
    })
}
// Constancia 12 semanas: 12 columnas (semanas, lunes a domingo) × 7 filas.
// Estado honesto por celda: futuro / sin-dato / descanso / bajo / medio / meta.
export function constancia12(dias, fecha) {
  const porFecha = new Map((dias || []).map(d => [d.fecha, d]))
  const lunesActual = lunes(fecha),
    inicio = sumaDias(lunesActual, -77)
  const celdas = []
  for (let col = 0; col < 12; col++)
    for (let fila = 0; fila < 7; fila++) {
      const f = sumaDias(inicio, col * 7 + fila),
        d = porFecha.get(f)
      let estado = 'sin-dato'
      if (f > fecha) estado = 'futuro'
      else if (d?.descanso) estado = 'descanso'
      else if (d?.lectura !== null && d?.lectura !== undefined && diaConRegistro(d))
        estado = d.lectura >= META_LECTURA ? 'meta' : d.lectura >= 70 ? 'medio' : 'bajo'
      celdas.push({fecha: f, col, fila, estado, lectura: d?.lectura ?? null, hoy: f === fecha})
    }
  // Racha: días seguidos hasta hoy con registro (descanso cuenta, no castiga;
  // si hoy todavía no hay registro, la racha se cuenta hasta ayer).
  const pasadas = celdas.filter(c => c.fecha <= fecha).sort((a, b) => (a.fecha < b.fecha ? 1 : -1))
  if (pasadas[0]?.estado === 'sin-dato') pasadas.shift()
  let racha = 0
  for (const c of pasadas) {
    if (!['meta', 'medio', 'bajo', 'descanso'].includes(c.estado)) break
    racha++
  }
  return {celdas, racha}
}
// Semana en una frase (nuevo): canal que más subió/bajó contra la semana
// anterior y el paso de mañana. Sin dos semanas con datos, lo declara.
export function semanaEnFrase(dias, fecha) {
  const con = (dias || []).filter(d => d.canales && diaConRegistro(d))
  const esta = con.filter(d => d.fecha > sumaDias(fecha, -7) && d.fecha <= fecha),
    anterior = con.filter(d => d.fecha > sumaDias(fecha, -14) && d.fecha <= sumaDias(fecha, -7))
  if (esta.length < 3)
    return {lista: false, texto: 'Con 3 días registrados esta semana aparece tu frase de la semana.', pasoManana: null}
  const prom = (lista, canal) => {
    const vals = lista.map(d => d.canales?.[canal]?.puntos).filter(v => Number.isFinite(v))
    return vals.length ? vals.reduce((a, v) => a + v, 0) / vals.length : null
  }
  const canales = Object.keys(NOMBRE_CANAL)
    .map(canal => ({canal, ahora: prom(esta, canal), antes: prom(anterior, canal)}))
    .filter(x => x.ahora !== null)
  const flojo = [...canales].sort((a, b) => a.ahora - b.ahora)[0],
    fuerte = [...canales].sort((a, b) => b.ahora - a.ahora)[0]
  const cambios = canales
    .filter(x => x.antes !== null)
    .map(x => ({...x, delta: Math.round(x.ahora - x.antes)}))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
  const cambio = cambios[0] && Math.abs(cambios[0].delta) >= 5 ? cambios[0] : null
  const texto = cambio
    ? `${NOMBRE_CANAL[cambio.canal]} ${cambio.delta > 0 ? 'subió' : 'bajó'} ${Math.abs(cambio.delta)} puntos contra la semana anterior; ${NOMBRE_CANAL[flojo.canal].toLowerCase()} es hoy tu canal más flojo (${Math.round(flojo.ahora)}).`
    : `${NOMBRE_CANAL[fuerte.canal]} sostuvo tu semana (${Math.round(fuerte.ahora)} de promedio) y ${NOMBRE_CANAL[flojo.canal].toLowerCase()} quedó flojo (${Math.round(flojo.ahora)}).`
  return {
    lista: true,
    texto,
    pasoManana: `Mañana: empezá por ${NOMBRE_CANAL[flojo.canal].toLowerCase()}.`
  }
}
export {claveAl}
