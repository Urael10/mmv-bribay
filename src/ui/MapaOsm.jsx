// Trazo sobre mapa de OpenStreetMap (Entrega 27, opcional). Solo muestra: la geometría sale de domain/mapa.js.
// Al montarse pide las teselas visibles a OpenStreetMap (eso revela la zona que se mira): el que lo
// monta es responsable de haber pedido el consentimiento (Ajustes + botón «Ver sobre el mapa»).
import {useMemo, useState} from 'react'
import {vistaMapa, ATRIBUCION, MAPA_CFG} from '../domain/mapa'
import {puntajeRitmo, grosorRitmo} from '../domain/rutaEnVivo'
import {colorValor} from '../domain/colorValor'
import useTemaClaro from './useTemaClaro'

export default function MapaOsm({segs, ancho = 320, alto = 220, etiqueta = 'Trazo sobre el mapa', ritmoMedioSegKm = null}) {
  const claro = useTemaClaro()
  const v = useMemo(() => vistaMapa(segs, {ancho, alto}), [segs, ancho, alto])
  // I1 · Fallas por conjunto de teselas: al cambiar el conjunto (la ruta crece
  // y cambia el encuadre) el conteo arranca de cero; las de un conjunto viejo
  // no pueden declarar caído el mapa nuevo. Se cuentan teselas distintas.
  const [fallas, setFallas] = useState({conjunto: '', claves: new Set()})
  if (!v) return null
  const conjunto = v.teselas.map(s => `${s.z}/${s.x}/${s.y}`).join('|')
  const nFallas = fallas.conjunto === conjunto ? fallas.claves.size : 0
  const t = MAPA_CFG.tile
  const pct = (n, base) => `${(n / base) * 100}%`
  return (
    <div className="mapa-caja">
      <div
        className="mapa"
        style={{aspectRatio: `${ancho} / ${alto}`}}
        role="img"
        aria-label={etiqueta}
      >
        {v.teselas.map(s => (
          <img
            key={`${s.z}/${s.x}/${s.y}`} // sin left: al crecer la ruta la tesela se mueve, no se remonta ni se vuelve a pedir
            className="mapa-tesela"
            src={s.url}
            alt=""
            draggable={false}
            decoding="async"
            style={{
              left: pct(s.left, ancho),
              top: pct(s.top, alto),
              width: pct(t, ancho),
              height: pct(t, alto)
            }}
            onError={() =>
              setFallas(f => {
                const claves = f.conjunto === conjunto ? new Set(f.claves) : new Set()
                claves.add(`${s.z}/${s.x}/${s.y}`)
                return {conjunto, claves}
              })
            }
          />
        ))}
        <svg className="mapa-trazo" viewBox={v.viewBox} aria-hidden="true">
          {ritmoMedioSegKm > 0 && v.tramos?.length ? (
            <>
              {v.tramos.map((tr, i) => (
                <path key={'h' + i} d={tr.d} fill="none" stroke="var(--trazo-halo)" strokeOpacity=".35" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" strokeWidth={grosorRitmo(tr.ritmoSegKm, ritmoMedioSegKm) + 8} />
              ))}
              {v.tramos.map((tr, i) => (
                <path key={'b' + i} d={tr.d} fill="none" stroke="var(--trazo-borde)" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" strokeWidth={grosorRitmo(tr.ritmoSegKm, ritmoMedioSegKm) + 4} />
              ))}
              {v.tramos.map((tr, i) => (
                <path key={'c' + i} d={tr.d} fill="none" stroke={colorValor(puntajeRitmo(tr.ritmoSegKm, ritmoMedioSegKm), claro) || 'var(--ac)'} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" strokeWidth={grosorRitmo(tr.ritmoSegKm, ritmoMedioSegKm)} />
              ))}
            </>
          ) : (
            <>
              {v.paths.map((d, i) => (
                <path key={'b' + i} className="mapa-borde" d={d} />
              ))}
              {v.paths.map((d, i) => (
                <path key={'l' + i} className="mapa-linea" d={d} />
              ))}
            </>
          )}
          <circle className="trazo-ini" cx={v.inicio.x} cy={v.inicio.y} r="5" />
          <circle className="trazo-fin" cx={v.fin.x} cy={v.fin.y} r="5" />
        </svg>
      </div>
      <small className="mu">
        <a href={ATRIBUCION.url} target="_blank" rel="noopener noreferrer">
          {ATRIBUCION.texto}
        </a>
        {nFallas >= v.teselas.length && v.teselas.length > 0
          ? ' · No se pudo cargar el mapa (¿sin conexión?). El trazo de arriba no depende de él.'
          : ''}
      </small>
    </div>
  )
}
