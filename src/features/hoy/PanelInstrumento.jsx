import {useState, useEffect} from 'react'
import {db, hoy, cfg} from '../../data/db'
import {diaInstrumento, siguientePaso, META_LECTURA} from '../../domain/instrumento'
import {totales} from '../../domain/alimentos'
import {ultima} from '../../domain/cuerpo'
import {OBJETIVO_SUENO_H, duracionCorta} from '../../domain/sueno'
import {parsearMeta, promedioPasos, metaEfectiva, PROMEDIO_DIAS} from '../../domain/metaPasos'
import {sumaDias} from '../../domain/stats'
import useMeta from './useMeta'
import CanalSegmentado from '../../ui/CanalSegmentado'
import './instrumento.css'

// M1 · Panel Instrumento de Hoy. Consume el modelo derivado M0b (una sola fuente).
// Los accesos Caminata/Bicicleta SOLO navegan a la pantalla de actividad actual:
// acá nada inicia ni reinicia una grabación (regla 1; graba solo «Empezar» allá).
// Pase premium: es el primer bloque de Hoy y sus filas son botones con las acciones
// que tenían las viejas teselas (Comida, Agua, Sueño, Actividad, Entreno y Peso).
const FILAS = [
  ['actividad', 'Actividad', c => `${c.valor.toLocaleString('es-AR')} pasos`, c => [Math.min(10, Math.floor(c.valor / 1000)), 10]],
  ['comida', 'Comida', c => `${c.valor.toLocaleString('es-AR')} kcal`, c => [Math.round(c.puntos / 10), 10]],
  ['agua', 'Agua', c => `${c.vasos}/${c.vasosMeta} vasos`, c => [c.vasos, c.vasosMeta]],
  ['sueno', 'Sueño', c => (c.valor ? duracionCorta(c.valor) : 'sin registrar'), c => [Math.round(c.valor * 2), Math.round(c.meta * 2)]],
  ['entreno', 'Entreno', c => `${c.valor}/${c.meta} series`, c => [c.valor, c.meta]]
]

export default function PanelInstrumento({onActividad, onComidas, onAgua, aguaAbierta, onSueno, onEntreno, refresco}) {
  const [dia, setDia] = useState(null),
    [error, setError] = useState(''),
    [metaPasos, setMetaPasos] = useState(null) // meta efectiva (configurada o promedio) solo para el festejo
  useEffect(() => {
    let vigente = true
    const f = hoy()
    Promise.all([
      db.habitos.get(f),
      db.comidas.where('fecha').equals(f).toArray(),
      db.actividades.where('fecha').equals(f).toArray(),
      db.sesiones.where('fecha').equals(f).toArray(),
      db.medidas.toArray(),
      db.habitos.where('fecha').aboveOrEqual(sumaDias(f, -PROMEDIO_DIAS)).toArray()
    ])
      .then(([h, comidas, actividades, sesiones, medidas, habitos]) => {
        if (!vigente) return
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
            pesoKg: ultima(medidas)?.peso,
            comidas,
            metas: {
              pasos: parsearMeta(cfg('metapasos', '')).meta || 10000,
              kcal: +cfg('metakcal', 2200) || 2200,
              aguaMl: +cfg('meta', 2500) || 2500,
              suenoH: OBJETIVO_SUENO_H
            }
          })
        )
      })
      .catch(() => vigente && setError('No se pudo leer tu día. Recargá la app e intentá de nuevo.'))
    return () => {
      vigente = false
    }
  }, [refresco]) // se relee al sumar agua, registrar sueño o abrir/cerrar «Actividad y cuerpo» (pasos y peso al día)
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
      <section className="inst" aria-busy="true">
        <p className="mu">Leyendo tu día…</p>
      </section>
    )
  const paso = siguientePaso(dia)
  const acciones = {actividad: onActividad, comida: onComidas, agua: onAgua, sueno: onSueno, entreno: onEntreno}
  return (
    <section className="inst" aria-label="Instrumento de hoy">
      <div className="inst-cab">
        <span className="eti">Lectura del día</span>
        <b className="mono inst-lectura">
          {dia.lectura ?? '—'}
          <small>/100 · meta {META_LECTURA}</small>
        </b>
      </div>
      <p className="inst-paso">{paso.texto}</p>
      <div className="inst-accesos">
        <button type="button" className="inst-acceso sec" onClick={onActividad}>
          Caminata
        </button>
        <button type="button" className="inst-acceso sec" onClick={onActividad}>
          Bicicleta
        </button>
      </div>
      <div className="inst-filas">
        {FILAS.map(([k, nombre, valor, segmentos]) => {
          const c = dia.canales?.[k]
          if (!c)
            return (
              <button type="button" className="inst-fila" key={k} onClick={acciones[k]} aria-label={`${nombre}: descanso`}>
                <span>{nombre}</span>
                <span className="mu" style={{gridColumn: '2 / -1', textAlign: 'right'}}>descanso</span>
              </button>
            )
          const [hechos, total] = segmentos(c)
          return (
            <button
              type="button"
              className={'inst-fila' + (k === 'actividad' && popPasos ? ' pop' : '')}
              key={k}
              onClick={acciones[k]}
              aria-label={`${nombre}: ${valor(c)}`}
              {...(k === 'agua' ? {'aria-expanded': !!aguaAbierta, 'aria-controls': 'hoy-agua'} : {})}
            >
              <span>{nombre}</span>
              <CanalSegmentado total={total} hechos={hechos} etiqueta={`${nombre}: ${valor(c)}`} />
              <b className="mono">{valor(c)}</b>
            </button>
          )
        })}
      </div>
      <button type="button" className="mu inst-peso" onClick={onActividad} aria-label="Peso: abrir Actividad y cuerpo">
        {dia.pesoKg ? `Peso ${String(dia.pesoKg).replace('.', ',')} kg · dato, no puntúa` : 'Peso sin registrar · tocá para cargarlo'}
      </button>
    </section>
  )
}
