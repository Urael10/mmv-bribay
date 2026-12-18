import {useState, useEffect, Fragment} from 'react'
import {db, hoy, cfg} from '../../data/db'
import {comparacionProgreso, rotulosPeso, META_LECTURA} from '../../domain/instrumento'
import {totales} from '../../domain/alimentos'
import {OBJETIVO_SUENO_H} from '../../domain/sueno'
import {parsearMeta} from '../../domain/metaPasos'
import {sumaDias} from '../../domain/stats'
import {
  diasDesdeDatos, tendencia28, dumbbellCanales, constancia12, semanaEnFrase, diaConRegistro, textoPuntos
} from '../../domain/propuesta95'
import {colorValor, etiquetaValor} from '../../domain/colorValor'
import useTemaClaro from '../../ui/useTemaClaro'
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
  const claro = useTemaClaro()
  const [d, setD] = useState(null),
    [error, setError] = useState(''),
    [pasoGuardado, setPasoGuardado] = useState(() => {
      try {
        const g = JSON.parse(localStorage.getItem('mv_paso_manana') || 'null')
        return g?.fecha > hoy() ? g : null
      } catch {
        return null
      }
    })
  useEffect(() => {
    let vigente = true
    const f = hoy(),
      desde = sumaDias(f, -83)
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
        const dias = diasDesdeDatos({
          desde, hasta: f, habitos, comidas, actividades, sesiones, metas
        })
        const crudos = dias.map(d => ({
          fecha: d.fecha,
          pasos: habitos.find(x => x.fecha === d.fecha)?.pasos,
          kmBici: actividades.filter(a => a.fecha === d.fecha && a.tipo === 'bicicleta').reduce((x, a) => x + (+a.km || 0), 0),
          kcal: totales(comidas.filter(c => c.fecha === d.fecha).flatMap(c => c.items || [])).kcal,
          proteina: totales(comidas.filter(c => c.fecha === d.fecha).flatMap(c => c.items || [])).p,
          aguaMl: habitos.find(x => x.fecha === d.fecha)?.agua,
          suenoH: habitos.find(x => x.fecha === d.fecha)?.sueno,
          seriesHechas: 0, seriesTotales: 0,
          descanso: !!habitos.find(x => x.fecha === d.fecha)?.descansoEntreno,
          comidas: comidas.filter(c => c.fecha === d.fecha),
          metas
        }))
        // comparacionProgreso recalcula desde crudos; series se reponen abajo
        sesiones.forEach(x => {
          const d = crudos.find(y => y.fecha === x.fecha)
          if (!d) return
          const n = x.series?.length || (x.bloques || []).reduce((b, bl) => b + (bl.ejercicios?.length || 0), 0)
          d.seriesHechas += n
          d.seriesTotales += n
        })
        setD({
          cmp: comparacionProgreso(crudos.slice(-21), f),
          peso: rotulosPeso(medidas),
          tendencia: tendencia28(dias, f),
          dumbbell: dumbbellCanales(dias, f),
          constancia: constancia12(dias, f),
          semana: semanaEnFrase(dias, f),
          diasConLectura: dias.filter(d => d.lectura !== null && diaConRegistro(d)).length
        })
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
  const {cmp, peso, tendencia, dumbbell, constancia, semana, diasConLectura} = d
  return (
    <section className="inst" aria-label="Progreso Instrumento">
      <div className="inst-cab">
        <span className="eti">Contra tu promedio</span>
        <b className="mono inst-lectura" style={cmp.hoy.lectura!==null&&cmp.hoy.lectura!==undefined?{color:colorValor(cmp.hoy.lectura,claro)}:undefined}>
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
            <i style={{height: `${Math.max(4, x.lectura ?? 0)}%`, ...(x.lectura!==null&&x.lectura!==undefined?{background:colorValor(x.lectura,claro)}:{})}} className={x.lectura >= META_LECTURA ? 'en-meta' : ''} />
            <span className="mono">{x.lectura ?? '—'}</span>
          </div>
        ))}
      </div>
      <div className="inst-cab">
        <span className="eti">Últimos 28 días</span>
        <b className="mono">{tendencia.hoy ?? '—'} hoy · meta {tendencia.meta}</b>
      </div>
      {tendencia.puntos.length < 2 ? (
        <p className="mu">
          Todavía sin historia para la tendencia: con 7 días registrados aparece tu banda habitual y la
          comparación contra tu promedio. Llevás {diasConLectura} {diasConLectura === 1 ? 'día' : 'días'} con
          lectura (el instrumento rige desde el 17/12/2026; el pasado no se recalcula).
        </p>
      ) : (
        <>
          <svg
            className="p95-tendencia"
            viewBox="0 0 360 150"
            role="img"
            aria-label={`Tendencia de 28 días: hoy ${tendencia.hoy ?? 'sin dato'}, meta ${tendencia.meta}${tendencia.banda ? `, banda habitual ${tendencia.banda.min} a ${tendencia.banda.max}` : ''}`}
          >
            {tendencia.banda && (
              <rect x="24" y={150 - (tendencia.banda.max - 40) * 1.8} width="324"
                height={Math.max(2, (tendencia.banda.max - tendencia.banda.min) * 1.8)}
                fill="var(--sf-2)" />
            )}
            <line x1="24" x2="348" y1={150 - (tendencia.meta - 40) * 1.8} y2={150 - (tendencia.meta - 40) * 1.8}
              stroke="var(--tx-2)" strokeWidth="1.5" strokeDasharray="5 4" />
            <polyline
              points={tendencia.puntos.map((pt, i) =>
                `${24 + (tendencia.puntos.length === 1 ? 324 : (i / (tendencia.puntos.length - 1)) * 324)},${150 - (Math.max(40, Math.min(100, pt.lectura)) - 40) * 1.8}`
              ).join(' ')}
              fill="none" stroke="var(--ac)" strokeWidth="2.5" strokeLinejoin="round" />
            {tendencia.puntos.map((pt, i) => (
              <circle key={pt.fecha} r={i === tendencia.puntos.length - 1 ? 5 : 3}
                cx={24 + (tendencia.puntos.length === 1 ? 324 : (i / (tendencia.puntos.length - 1)) * 324)}
                cy={150 - (Math.max(40, Math.min(100, pt.lectura)) - 40) * 1.8}
                fill={colorValor(pt.lectura,claro)} />
            ))}
          </svg>
          <div className="prog-rotulos mono">
            <span>28 días atrás</span>
            <span>{tendencia.banda ? `banda habitual ${tendencia.banda.min}–${tendencia.banda.max} · ` : ''}meta {tendencia.meta}</span>
            <span>hoy {tendencia.hoy ?? '—'}</span>
          </div>
        </>
      )}
      {dumbbell.length > 0 && (
        <>
          <div className="inst-cab">
            <span className="eti">Hoy vs tu promedio</span>
            <span className="mu">gris = promedio · lima = hoy · marca = meta {META_LECTURA}</span>
          </div>
          <div className="p95-dumbbell">
            {dumbbell.map(x => (
              <div className="p95-dumbbell-fila" key={x.canal}>
                <span className="p95-dumbbell-cab">
                  <b>{x.nombre}</b>
                  <span className="mono">hoy {x.hoy} {etiquetaValor(x.hoy)}{x.promedio !== null ? ` · promedio ${x.promedio} (${x.dias} días)` : ' · sin promedio todavía'}</span>
                </span>
                <span className="p95-pista" role="img"
                  aria-label={`${x.nombre}: hoy ${textoPuntos(x.hoy)}${x.promedio !== null ? `, promedio ${x.promedio}` : ''}, meta ${x.meta}`}>
                  <i className="meta" style={{left: x.meta + '%'}} />
                  {x.promedio !== null && <i className="prom" style={{left: x.promedio + '%'}} />}
                  <i className="hoy" style={{left: x.hoy + '%', background: colorValor(x.hoy, claro)}} />
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      <div className="inst-cab">
        <span className="eti">Constancia · 12 semanas</span>
        <b className="mono">racha {constancia.racha} {constancia.racha === 1 ? 'día' : 'días'}</b>
      </div>
      <div className="p95-heat" role="img"
        aria-label={`Constancia de 12 semanas: racha de ${constancia.racha} días. Descanso no castiga; sin dato no es descanso.`}>
        {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((dia, fila) => (
          <Fragment key={dia}>
            <span className="dia">{dia}</span>
            {constancia.celdas.filter(c => c.fila === fila).map(c => (
              <i key={c.fecha} className={c.estado + (c.hoy ? ' hoy' : '')} title={c.fecha} />
            ))}
          </Fragment>
        ))}
      </div>
      <div className="p95-leyenda" aria-hidden="true">
        <span><i className="descanso" /> descanso</span>
        <span><i className="bajo" /> &lt;70</span>
        <span><i className="medio" /> 70–84</span>
        <span><i className="meta" /> ≥85 meta</span>
        <span>borde = hoy · punteado = futuro</span>
      </div>
      <div className="inst-cab">
        <span className="eti">Semana en una frase <span className="p95-tag">NUEVO</span></span>
      </div>
      <p className="inst-paso">{semana.texto}{semana.pasoManana ? ' ' + semana.pasoManana : ''}</p>
      {semana.lista && (
        pasoGuardado ? (
          <button type="button" className="ghost" style={{minHeight: 44}}
            onClick={() => { try { localStorage.removeItem('mv_paso_manana') } catch {}; setPasoGuardado(null) }}>
            Quitar paso guardado para mañana
          </button>
        ) : (
          <button type="button" style={{minHeight: 44}}
            onClick={() => {
              const g = {fecha: sumaDias(hoy(), 1), texto: semana.pasoManana}
              try { localStorage.setItem('mv_paso_manana', JSON.stringify(g)) } catch {}
              setPasoGuardado(g)
            }}>
            Guardar paso para mañana
          </button>
        )
      )}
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
