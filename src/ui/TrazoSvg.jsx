// Trazo de un recorrido en SVG, sin mapa ni conexión (Entrega 26). Solo muestra: la geometría sale de domain/rutas.js.
// Inicio = círculo vacío, fin = círculo lleno (no depende del color). Colores por tokens (clases en styles.css).
// B (0.58): con ritmoMedioSegKm el trazo va por tramos con color degradé
// verde→naranja→rojo relativo a la media Y grosor 4-8 px (rápido = grueso),
// en 3 pasadas halo claro → borde oscuro → color, para daltonismo.
import {useMemo} from 'react'
import {trazoSvg} from '../domain/rutas'
import {puntajeRitmo, grosorRitmo} from '../domain/rutaEnVivo'
import {colorValor} from '../domain/colorValor'
import useTemaClaro from './useTemaClaro'

export default function TrazoSvg({
  segs,
  ancho = 300,
  alto = 180,
  etiqueta = 'Trazo del recorrido',
  extremos = true,
  className = '',
  ritmoMedioSegKm = null
}) {
  const claro = useTemaClaro()
  const t = useMemo(() => trazoSvg(segs, {ancho, alto}), [segs, ancho, alto])
  if (!t) return null
  const a11y = etiqueta ? {role: 'img', 'aria-label': etiqueta} : {'aria-hidden': true}
  const degrade = ritmoMedioSegKm > 0 && t.tramos?.length
  const tramo = (tr, i, capa) => {
    const g = grosorRitmo(tr.ritmoSegKm, ritmoMedioSegKm)
    const comun = {d: tr.d, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round', vectorEffect: 'non-scaling-stroke'}
    if (capa === 'halo') return <path key={'h' + i} {...comun} stroke="var(--trazo-halo)" strokeOpacity=".28" strokeWidth={g + 8} />
    if (capa === 'borde') return <path key={'b' + i} {...comun} stroke="var(--trazo-borde)" strokeWidth={g + 4} />
    return <path key={'c' + i} {...comun} stroke={colorValor(puntajeRitmo(tr.ritmoSegKm, ritmoMedioSegKm), claro) || 'var(--ac)'} strokeWidth={g} />
  }
  return (
    <svg className={('trazo ' + className).trim()} viewBox={t.viewBox} preserveAspectRatio="xMidYMid meet" {...a11y}>
      {degrade ? (
        <>
          {t.tramos.map((tr, i) => tramo(tr, i, 'halo'))}
          {t.tramos.map((tr, i) => tramo(tr, i, 'borde'))}
          {t.tramos.map((tr, i) => tramo(tr, i, 'color'))}
        </>
      ) : (
        t.paths.map((d, i) => <path key={i} className="trazo-linea" d={d} />)
      )}
      {extremos && (
        <>
          <circle className="trazo-ini" cx={t.inicio.x} cy={t.inicio.y} r="5" />
          <circle className="trazo-fin" cx={t.fin.x} cy={t.fin.y} r="5" />
        </>
      )}
    </svg>
  )
}
