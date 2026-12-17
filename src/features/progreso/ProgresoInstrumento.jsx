import {useState, useEffect} from 'react'
import {db, hoy, cfg} from '../../data/db'
import {comparacionProgreso, rotulosPeso, META_LECTURA} from '../../domain/instrumento'
import {totales} from '../../domain/alimentos'
import {OBJETIVO_SUENO_H} from '../../domain/sueno'
import {parsearMeta} from '../../domain/metaPasos'
import {sumaDias} from '../../domain/stats'
import './progreso-instrumento.css'

// M5 · Progreso Instrumento: comparación automática contra el promedio derivado
// del modelo M0b (ayer y semana de la misma serie) y peso con rótulos en HTML,
// nunca texto dentro del SVG (se recortaba). Hexágonos: no había en la app, no
// se inventan acá. El peso es dato, no puntúa.
const kg = n => String(n).replace('.', ',')
const fCorta = f => f.slice(8, 10) + '/' + f.slice(5, 7)
const signo = n => (n > 0 ? '+' : '') + String(n).replace('.', ',')

function GraficoPeso({r}) {
  const {puntos, min, max} = r
  if (puntos.length < 2)
    return <p className="mu">Registrá tu peso más de una vez y acá aparece la curva.</p>
  const W = 260,
    H = 64
  const pts = puntos
    .map(
      (p, i) =>
        `${((i / (puntos.length - 1)) * W).toFixed(1)},${(H - 6 - (max === min ? 0.5 : (p.peso - min) / (max - min)) * (H - 12)).toFixed(1)}`
    )
    .join(' ')
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img"
        aria-label={`Peso: último ${kg(r.ultimo.peso)} kg, mínimo ${kg(min)}, máximo ${kg(max)}`}>
        <polyline points={pts} fill="none" stroke="var(--ac)" strokeWidth="2" strokeLinejoin="round" />
      </svg>
      <div className="prog-rotulos mono">
        <span>{fCorta(r.primero.fecha)} · {kg(r.primero.peso)} kg</span>
        <span>mín {kg(min)} · máx {kg(max)}</span>
        <span>{fCorta(r.ultimo.fecha)} · {kg(r.ultimo.peso)} kg</span>
      </div>
    </>
  )
}

export default function ProgresoInstrumento() {
  const [d, setD] = useState(null),
    [error, setError] = useState('')
  useEffect(() => {
    let vigente = true
    const f = hoy(),
      desde = sumaDias(f, -20)
    Promise.all([
      db.habitos.toArray(),
      db.comidas.where('fecha').between(desde, f, true, true).toArray(),
      db.actividades.where('fecha').between(desde, f, true, true).toArray(),
      db.sesiones.where('fecha').between(desde, f, true, true).toArray(),
      db.medidas.toArray()
    ])
      .then(([habitos, comidas, actividades, sesiones, medidas]) => {
        if (!vigente) return
        const metas = {
          pasos: parsearMeta(cfg('metapasos', '')).meta || 10000,
          kcal: +cfg('metakcal', 2200) || 2200,
          aguaMl: +cfg('meta', 2500) || 2500,
          suenoH: OBJETIVO_SUENO_H
        }
        const dias = []
        for (let i = 0; i <= 20; i++) {
          const fecha = sumaDias(desde, i)
          const h = habitos.find(x => x.fecha === fecha),
            cs = comidas.filter(c => c.fecha === fecha),
            t = totales(cs.flatMap(c => c.items || [])),
            ss = sesiones.filter(s => s.fecha === fecha),
            series =
              ss.reduce((s, x) => s + (x.series?.length || 0), 0) ||
              ss.reduce((s, x) => s + (x.bloques || []).reduce((b, bl) => b + (bl.ejercicios?.length || 0), 0), 0)
          dias.push({
            fecha,
            pasos: h?.pasos,
            kmBici: actividades.filter(a => a.fecha === fecha && a.tipo === 'bicicleta').reduce((s, a) => s + (+a.km || 0), 0),
            kcal: t.kcal,
            proteina: t.p,
            aguaMl: h?.agua,
            suenoH: h?.sueno,
            seriesHechas: series,
            seriesTotales: series,
            descanso: !!h?.descansoEntreno,
            comidas: cs,
            metas
          })
        }
        setD({cmp: comparacionProgreso(dias, f), peso: rotulosPeso(medidas)})
      })
      .catch(() => vigente && setError('No se pudo leer tu progreso. Recargá la app e intentá de nuevo.'))
    return () => {
      vigente = false
    }
  }, [])
  if (error)
    return (
      <section className="inst" role="alert">
        <p>{error}</p>
      </section>
    )
  if (!d)
    return (
      <section className="inst" aria-busy="true">
        <p className="mu">Leyendo tu progreso…</p>
      </section>
    )
  const {cmp, peso} = d
  return (
    <section className="inst" aria-label="Progreso Instrumento">
      <div className="inst-cab">
        <span className="eti">Contra tu promedio</span>
        <b className="mono inst-lectura">
          {cmp.hoy.lectura ?? '—'}
          <small>/100 · meta {META_LECTURA}</small>
        </b>
      </div>
      <p className="inst-paso">{cmp.texto}</p>
      <div className="prog-deltas mono">
        <span>Ayer {cmp.ayer?.lectura ?? '—'}{cmp.deltaAyer !== null ? ` (${signo(cmp.deltaAyer)})` : ''}</span>
        <span>Promedio {cmp.promedio !== null ? kg(cmp.promedio) : '—'}{cmp.diasPromedio ? ` · ${cmp.diasPromedio} días` : ''}</span>
        <span>Semana {cmp.diasEnMeta}/{cmp.diasConDato} en meta</span>
      </div>
      <div className="prog-semana" role="img"
        aria-label={`Semana: ${cmp.semana.map(x => x.lectura ?? 'sin dato').join(', ')}`}>
        {cmp.semana.map(x => (
          <div key={x.fecha} className="prog-dia">
            <i style={{height: `${Math.max(4, x.lectura ?? 0)}%`}} className={x.lectura >= META_LECTURA ? 'en-meta' : ''} />
            <span className="mono">{x.lectura ?? '—'}</span>
          </div>
        ))}
      </div>
      <div className="inst-cab">
        <span className="eti">Peso · dato, no puntúa</span>
        {peso.ultimo && (
          <b className="mono">{kg(peso.ultimo.peso)} kg{peso.delta !== null && peso.puntos.length > 1 ? ` (${signo(peso.delta)})` : ''}</b>
        )}
      </div>
      <GraficoPeso r={peso} />
    </section>
  )
}
