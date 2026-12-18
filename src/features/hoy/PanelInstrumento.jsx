import {useState, useEffect} from 'react'
import {liveQuery} from 'dexie'
import {db, hoy, cfg} from '../../data/db'
import {diaInstrumento, siguientePaso, META_LECTURA} from '../../domain/instrumento'
import {
  segmentosLectura, detalleSiguientePaso, cierreDelDia, ordenAccesosHoy, diasDesdeDatos, promedioLectura, textoPuntos
} from '../../domain/propuesta95'
import Interruptor from '../../ui/Interruptor'
import {totales} from '../../domain/alimentos'
import {ultima} from '../../domain/cuerpo'
import {OBJETIVO_SUENO_H, duracionCorta} from '../../domain/sueno'
import {parsearMeta, promedioPasos, metaEfectiva, PROMEDIO_DIAS} from '../../domain/metaPasos'
import {sumaDias} from '../../domain/stats'
import useMeta from './useMeta'
import CanalSegmentado from '../../ui/CanalSegmentado'
import {colorValor, etiquetaValor} from '../../domain/colorValor'
import useTemaClaro from '../../ui/useTemaClaro'
import Icono from '../../ui/Icono'
import './instrumento.css'

// M1 · Panel Instrumento de Hoy. Consume el modelo derivado M0b (una sola fuente).
// Los accesos Caminata/Bicicleta SOLO navegan a la pantalla de actividad actual:
// acá nada inicia ni reinicia una grabación (regla 1; graba solo «Empezar» allá).
// Pase premium: es el primer bloque de Hoy y sus filas son botones con las acciones
// que tenían las viejas teselas (Comida, Agua, Sueño, Actividad, Entreno y Peso).
const FILAS = [
  ['actividad', 'Actividad', 'caminata', c => `${c.valor.toLocaleString('es-AR')} pasos · meta ${(c.meta || 10000).toLocaleString('es-AR')}`, c => [Math.min(Math.max(1, Math.round((c.meta || 10000) / 1000)), Math.floor(c.valor / 1000)), Math.max(1, Math.round((c.meta || 10000) / 1000))], 'Cada segmento es mil pasos'],
  ['comida', 'Comida', 'cubiertos', c => `${c.valor.toLocaleString('es-AR')} kcal · meta ${c.meta.toLocaleString('es-AR')}`, c => [Math.round(c.puntos / 10), 10], 'Cada segmento son 10 puntos'],
  ['agua', 'Agua', 'gota', c => `${c.vasos}/${c.vasosMeta} vasos`, c => [c.vasos, c.vasosMeta], 'Cada segmento es un vaso de 250 ml'],
  ['sueno', 'Sueño', 'luna', c => (c.valor ? `${duracionCorta(c.valor)} · meta ${c.meta} h` : `sin registrar · meta ${c.meta} h`), c => [Math.round(c.valor * 2), Math.round(c.meta * 2)], 'Cada segmento es media hora'],
  ['entreno', 'Entreno', 'entreno', c => `${c.valor}/${c.meta} series`, c => (c.meta > 0 ? [c.valor, c.meta] : [0, 10]), 'Cada segmento es una serie']
]

export default function PanelInstrumento({onActividad, onComidas, onAgua, aguaAbierta, onSueno, onEntreno, onCheckin, enCurso, checkinHecho, sinDato: sinDatoHoy, refresco}) {
  const claro = useTemaClaro()
  const [dia, setDia] = useState(null),
    [error, setError] = useState(''), [sinDato, setSinDato] = useState(false),
    [metaPasos, setMetaPasos] = useState(null), // meta efectiva (configurada o promedio) solo para el festejo
    [pesoInfo, setPesoInfo] = useState(null), [deltaAyer, setDeltaAyer] = useState(null),
    [grabando, setGrabando] = useState(null), // tipo de la sesión GPS abierta (solo lectura)
    [promedio, setPromedio] = useState(null), // lectura promedio de los 28 días previos con dato
    [cierreOn, setCierreOn] = useState(() => cfg('cierre_dia') === '1'),
    [, setTick] = useState(0)
  useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 60000); return () => clearInterval(t) }, [])
  // Grabación en curso reactiva (misma lectura que AvisoGrabacion): al terminar
  // o descartar, los accesos vuelven solos a Caminata/Bicicleta. Antes se leía
  // el checkpoint de localStorage al renderizar y quedaba «Volver a…» pegado.
  useEffect(() => {
    const sub = liveQuery(() =>
      db.sesionesGps
        ? db.sesionesGps.where('estado').anyOf(['activa', 'pausada']).first().then(s => s?.tipo || null)
        : Promise.resolve(null)
    ).subscribe({next: setGrabando, error: () => setGrabando(null)})
    return () => sub.unsubscribe()
  }, [])
  useEffect(() => {
    let vigente = true
    const f = hoy()
    // A los 3 s se marca sin dato sin descartar la lectura: si llega tarde,
    // entra y limpia la marca. Sin día inventado con metas fijas; el rechazo
    // real se muestra como error.
    const tarde = setTimeout(() => { if (vigente) setSinDato(true) }, 3000)
    Promise.all([
      db.habitos.get(f),
      db.comidas.where('fecha').equals(f).toArray(),
      db.actividades.where('fecha').equals(f).toArray(),
      db.sesiones.where('fecha').equals(f).toArray(),
      db.medidas.toArray(),
      db.habitos.where('fecha').aboveOrEqual(sumaDias(f, -PROMEDIO_DIAS)).toArray(),
      db.habitos.get(sumaDias(f, -1)),
      db.comidas.where('fecha').equals(sumaDias(f, -1)).toArray(),
      db.actividades.where('fecha').equals(sumaDias(f, -1)).toArray(),
      db.sesiones.where('fecha').equals(sumaDias(f, -1)).toArray(),
      db.habitos.where('fecha').between(sumaDias(f, -28), sumaDias(f, -1), true, true).toArray(),
      db.comidas.where('fecha').between(sumaDias(f, -28), sumaDias(f, -1), true, true).toArray(),
      db.actividades.where('fecha').between(sumaDias(f, -28), sumaDias(f, -1), true, true).toArray(),
      db.sesiones.where('fecha').between(sumaDias(f, -28), sumaDias(f, -1), true, true).toArray()
      ])
      .then(([h, comidas, actividades, sesiones, medidas, habitos, hAyer, comidasAyer, actividadesAyer, sesionesAyer, habPrev, comPrev, actPrev, sesPrev]) => {
        clearTimeout(tarde)
        if (!vigente) return
        setSinDato(false)
        setError('')
        const t = totales(comidas.flatMap(c => c.items || []))
        const kmBici = actividades
          .filter(a => a.tipo === 'bicicleta')
          .reduce((s, a) => s + (+a.km || 0), 0)
        const series = sesiones.reduce((s, x) => s + (x.series?.length || 0), 0) || sesiones.reduce(
          (s, x) => s + (x.bloques || []).reduce((b, bl) => b + (bl.ejercicios?.length || 0), 0),
          0
        )
        setMetaPasos(
          metaEfectiva({meta: parsearMeta(cfg('metapasos', '')).meta, promedio: promedioPasos(habitos, f)}).valor
        )
        const ultMed = ultima(medidas)
        setPesoInfo({hoy: ultMed?.fecha === f ? ultMed.peso : null, ultimo: ultMed?.peso ?? null})
        const metasDia = {
          pasos: parsearMeta(cfg('metapasos', '')).meta || 10000,
          kcal: +cfg('metakcal', 2200) || 2200,
          aguaMl: +cfg('meta', 2500) || 2500,
          suenoH: OBJETIVO_SUENO_H
        }
        const seriesDe = ss => ss.reduce((x, y) => x + (y.series?.length || 0), 0) ||
          ss.reduce((x, y) => x + (y.bloques || []).reduce((b, bl) => b + (bl.ejercicios?.length || 0), 0), 0)
        const ayer = diaInstrumento({
          fecha: sumaDias(f, -1), pasos: hAyer?.pasos,
          kmBici: actividadesAyer.filter(a => a.tipo === 'bicicleta').reduce((x, a) => x + (+a.km || 0), 0),
          kcal: totales(comidasAyer.flatMap(c => c.items || [])).kcal,
          proteina: totales(comidasAyer.flatMap(c => c.items || [])).p,
          aguaMl: hAyer?.agua, suenoH: hAyer?.sueno,
          seriesHechas: seriesDe(sesionesAyer), seriesTotales: seriesDe(sesionesAyer),
          descanso: !!hAyer?.descansoEntreno, comidas: comidasAyer, metas: metasDia
        })
        const hayAyer = !!(hAyer?.pasos || hAyer?.agua || hAyer?.sueno || hAyer?.descansoEntreno ||
          comidasAyer.length || actividadesAyer.length || sesionesAyer.length)
        setDeltaAyer(hayAyer ? ayer.lectura : null)
        // Ayer y promedio salen de la misma serie recalculada con las metas
        // actuales: el delta no mezcla dos criterios.
        const previos = diasDesdeDatos({
          desde: sumaDias(f, -28), hasta: sumaDias(f, -1),
          habitos: habPrev, comidas: comPrev, actividades: actPrev, sesiones: sesPrev, metas: metasDia
        })
        setPromedio(promedioLectura(previos, f))
        const ayerSerie = previos.find(d => d.fecha === sumaDias(f, -1))
        if (ayerSerie?.hayRegistro && ayerSerie.lectura !== null) setDeltaAyer(ayerSerie.lectura)
        setDia(
          diaInstrumento({
            fecha: f,
            pasos: h?.pasos,
            kmBici,
            kcal: t.kcal,
            proteina: t.p,
            aguaMl: h?.agua,
            suenoH: h?.sueno,
            seriesHechas: series,
            seriesTotales: series,
            descanso: !!h?.descansoEntreno,
            checkinHecho,
            enCurso: typeof enCurso === 'boolean' ? enCurso : undefined,
            hora: new Date().getHours() + new Date().getMinutes() / 60,
            pesoKg: ultima(medidas)?.peso,
            comidas,
            metas: metasDia
          })
        )
      })
      .catch(e => {
        clearTimeout(tarde)
        if (!vigente) return
        setSinDato(true)
        setError('No pude leer tu día: ' + (e?.message || e))
      })
    return () => {
      vigente = false
      clearTimeout(tarde)
    }
  }, [refresco, checkinHecho, enCurso]) // se relee al sumar agua, registrar sueño o abrir/cerrar «Actividad y cuerpo» (pasos y peso al día)
  // Festejo de la meta de pasos (antes vivía en la tesela): cruzarla mientras Hoy está abierto suena una vez.
  const popPasos = useMeta('pasos', dia?.canales?.actividad?.valor ?? null, metaPasos)
  if (error)
    return (
      <section className="inst" role="alert">
        <p className="warn" role="alert">{error}</p>
      </section>
    )
  if (!dia)
    return (
      <section className="inst" aria-busy={!sinDato}>
        <p className="mu">{sinDato ? 'Todavía no pude leer tu día.' : 'Leyendo tu día…'}</p>
      </section>
    )
  const paso = siguientePaso(dia)
  // Vacío = ningún canal con valor (mismo predicado que pintan los canales).
  const sinDatos = Object.values(dia.canales || {}).filter(Boolean).every(c => !c.valor)
  const acciones = {actividad: onActividad, comida: onComidas, agua: onAgua, sueno: onSueno, entreno: onEntreno}
  const ahora = new Date()
  const reloj = ahora.toLocaleDateString('es-AR', {weekday: 'short', day: 'numeric', month: 'short'}) +
    ' · ' + ahora.toLocaleTimeString('es-AR', {hour: '2-digit', minute: '2-digit', hour12: false})
  const sobreMeta = dia.lectura === null ? null : dia.lectura - META_LECTURA
  const tituloPaso = paso.texto.replace(/^Siguiente paso: /, '').replace(/\.$/, '')
    .replace(/^./, c => c.toUpperCase())
  const botonPaso = {actividad: 'Ir a Actividad', comida: 'Registrar comida', agua: 'Sumar agua', sueno: 'Registrar sueño', entreno: 'Ir al entreno'}[paso.canal] || 'Ir ahora'
  const delta = dia.lectura !== null && deltaAyer !== null ? dia.lectura - deltaAyer : null
  const reservando = !sinDato && !sinDatoHoy && (dia.checkinHecho === undefined || dia.enCurso === undefined)
  return (
    <>
    <section className="inst" aria-label="Instrumento de hoy">
      <div className="inst-cab">
        <span className="inst-lbl">Lectura del día</span>
        <span className="inst-reloj mono">{reloj}</span>
      </div>
      <div className="inst-big">
        <span className="inst-lectura mono" style={dia.lectura!==null?{color:colorValor(dia.lectura,claro)}:undefined}>{dia.lectura ?? '—'}</span>
        <span className="inst-de mono">/100</span>
        <span className="inst-meta">Meta del día<b className="mono">{META_LECTURA}</b></span>
      </div>
      <CanalSegmentado total={20} hechos={segmentosLectura(dia.lectura || 0).llenos}
        parcial={segmentosLectura(dia.lectura || 0).parcial} metaEn={17} degrade
        etiqueta={`Lectura ${dia.lectura ?? 0} de 100; cada segmento vale 5 puntos y la meta ${META_LECTURA} está en el borde del segmento 17`} />
      <div className="inst-meta-row">
        <span>{sinDatos ? 'Sin datos de hoy' : `Promedio de tus canales · ${etiquetaValor(dia.lectura)}`}</span>
        <span>{sobreMeta === null ? '' : sobreMeta === 0 ? 'En la meta' : sobreMeta > 0 ? `${textoPuntos(sobreMeta)} sobre la meta` : `${textoPuntos(-sobreMeta)} bajo la meta`}</span>
      </div>
      {delta !== null && (
        <div className="inst-delta">{delta === 0 ? 'Igual que ayer' : `${delta > 0 ? '▲' : '▼'} ${textoPuntos(Math.abs(delta))} ${delta > 0 ? 'arriba' : 'abajo'} de ayer`}</div>
      )}
      {promedio !== null && dia.lectura !== null && (
        <div className="inst-delta">
          {dia.lectura - promedio.valor >= 0 ? '+' : ''}{dia.lectura - promedio.valor} vs tu promedio{' '}
          {promedio.valor} ({promedio.dias} días previos)
        </div>
      )}
      <div className="inst-meta-row">
        <span>Cada segmento = 5 puntos · borde del 17 = meta {META_LECTURA}</span>
        <span>El peso no puntúa</span>
      </div>
    </section>
    <section className="inst-paso-card" aria-label="Siguiente paso">
      <div className="inst-paso-k">Siguiente paso</div>
      {reservando ? (
        <p className="inst-paso inst-paso-reserva" aria-hidden="true" />
      ) : (
        <p className="inst-paso-t">{tituloPaso}</p>
      )}
      {!reservando && detalleSiguientePaso(dia) && paso.canal !== 'checkin' && (
        <p className="p95-paso-cuenta">{detalleSiguientePaso(dia).texto}</p>
      )}
      {!reservando && paso.canal === 'checkin' && onCheckin && (
        <button type="button" className="inst-paso-btn" onClick={onCheckin}>Hacer el check-in</button>
      )}
      {!reservando && paso.canal && paso.canal !== 'checkin' && acciones[paso.canal] && (
        <button type="button" className="inst-paso-btn" onClick={acciones[paso.canal]}>{botonPaso}</button>
      )}
    </section>
    <div className="inst-quickwrap">
      <div className="inst-quicklbl">Salir ahora · primero ves la pantalla, graba solo «Empezar»</div>
      <div className="inst-accesos">
        {ordenAccesosHoy(cfg('orden_hoy')).map((tipo, i) => (
          <button
            key={tipo}
            type="button"
            className={'inst-acceso ' + (i === 0 ? 'main' : 'sec') + (grabando === tipo ? ' rec' : '')}
            onClick={() => onActividad(tipo)}
          >
            <Icono n={tipo} tam={26} />{' '}
            {grabando === tipo
              ? `Volver a la ${tipo}`
              : tipo === 'caminata'
                ? 'Caminata'
                : 'Bicicleta'}
          </button>
        ))}
      </div>
    </div>
    <div className="inst-filas" aria-label="Tus canales de hoy">
      {FILAS.map(([k, nombre, icono, valor, segmentos, nota]) => {
        const c = dia.canales?.[k]
        if (!c)
          return (
            <button type="button" className="inst-fila" key={k} onClick={acciones[k]} aria-label={`${nombre}: descanso`}>
              <span className="inst-fila-top">
                <span className="inst-chip"><Icono n={icono} tam={20} /></span>
                <span className="inst-fila-txt"><span className="inst-fila-n">{nombre}</span>
                <span className="inst-fila-real">descanso</span></span>
                <Icono n="chevron-der" tam={18} className="inst-chev" />
              </span>
            </button>
          )
        const [hechos, total] = segmentos(c)
        return (
          <button
            type="button"
            className={'inst-fila' + (k === 'actividad' && popPasos ? ' pop' : '')}
            key={k}
            onClick={acciones[k]}
            aria-label={`${nombre}: ${valor(c)}, ${textoPuntos(c.puntos)}, ${etiquetaValor(c.puntos)}`}
            {...(k === 'agua' ? {'aria-expanded': !!aguaAbierta, ...(aguaAbierta ? {'aria-controls': 'hoy-agua'} : {})} : {})}
          >
            <span className="inst-fila-top">
              <span className="inst-chip"><Icono n={icono} tam={20} /></span>
              <span className="inst-fila-txt">
                <span className="inst-fila-n">{nombre}</span>
                <span className="inst-fila-real">{valor(c)}</span>
              </span>
              <span className="inst-fila-score mono" style={{color:colorValor(c.puntos,claro)}}>{c.puntos} <small>{etiquetaValor(c.puntos)}</small></span>
              <Icono n="chevron-der" tam={18} className="inst-chev" />
            </span>
            {total > 0 && <CanalSegmentado total={total} hechos={hechos} decorativo degrade />}
            <span className="inst-fila-nota">{nota}</span>
          </button>
        )
      })}
    </div>
    <button type="button" className="inst-peso" onClick={onActividad}
      aria-label={pesoInfo?.hoy
        ? `Peso de hoy: ${String(pesoInfo.hoy).replace('.', ',')} kg. Editar en Actividad y cuerpo`
        : `Peso de hoy: sin registrar${pesoInfo?.ultimo ? `. Último registro: ${String(pesoInfo.ultimo).replace('.', ',')} kg` : ''}. Registrar en Actividad y cuerpo`}>
      <span className="inst-peso-top">
        <span className="inst-chip"><Icono n="balanza" tam={20} /></span>
        <span className="inst-peso-txt">{pesoInfo?.hoy ? `Peso de hoy: ${String(pesoInfo.hoy).replace('.', ',')} kg` : 'Peso de hoy: sin registrar'}</span>
        <span className="inst-peso-ir">{pesoInfo?.hoy ? 'Editar' : 'Registrar'} <Icono n="chevron-der" tam={16} /></span>
      </span>
      <span className="inst-peso-sub">{pesoInfo?.hoy
        ? 'Registrado hoy. No entra en la lectura del día.'
        : `${pesoInfo?.ultimo ? `Último registro: ${String(pesoInfo.ultimo).replace('.', ',')} kg. ` : ''}No entra en la lectura del día.`}</span>
    </button>
    <section className="inst" aria-label="Cierre del día">
      <div className="p95-fila" style={{cursor: 'default'}}>
        <span className="p95-fila-txt">
          <b>Cierre del día <span className="p95-tag">NUEVO</span></b>
          <small>
            {cierreOn
              ? cierreDelDia(dia, {hora: ahora.getHours() + ahora.getMinutes() / 60, activado: true}).visible
                ? cierreDelDia(dia, {hora: ahora.getHours() + ahora.getMinutes() / 60, activado: true}).frase +
                  ' ' +
                  cierreDelDia(dia, {hora: ahora.getHours() + ahora.getMinutes() / 60, activado: true}).pasoManana
                : 'Activado · a las 21:00, tu día en una frase y el paso de mañana.'
              : 'Apagado · a las 21:00, tu día en una frase y el paso de mañana.'}
          </small>
        </span>
        <Interruptor
          activado={cierreOn}
          etiqueta="Cierre del día a las 21:00"
          onCambio={v => {
            setCierreOn(v)
            try { localStorage.setItem('mv_cierre_dia', v ? '1' : '0') } catch {}
          }}
        />
      </div>
      {(() => {
        try {
          const g = JSON.parse(localStorage.getItem('mv_paso_manana') || 'null')
          return g?.fecha === hoy() && g.texto ? (
            <p className="p95-paso-cuenta">Paso de hoy guardado ayer: {g.texto}</p>
          ) : null
        } catch {
          return null
        }
      })()}
    </section>
    </>
  )
}
