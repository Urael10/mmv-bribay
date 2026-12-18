import {useEffect, useState} from 'react'
import {detallePorKm, formatoRitmoVivo, puntajeRitmo} from '../domain/rutaEnVivo'
import {colorValor} from '../domain/colorValor'
import {leerMapaPermitido, guardarMapaPermitido, escucharMapaPermitido} from './consentimientoMapa'
import useTemaClaro from './useTemaClaro'
import MapaOsm from './MapaOsm'
import TrazoSvg from './TrazoSvg'

// B (0.58) · Ruta visible en vivo y en resumen, reutilizable: motor GPS
// nativo, conteo web y modo bolsillo. Mapa OSM solo con consentimiento
// (activable acá mismo, con el aviso de qué se pide); si no, trazo SVG
// honesto sin calles falsas. Sin puntos, estado «esperando señal», nunca
// hueco. Color y grosor = ritmo relativo a la media (leyenda siempre).
export default function RutaVisual({segs, etiqueta, enVivo = false, ritmoMedioSegKm = null, alto = 220}) {
  const [permitido, setPermitido] = useState(leerMapaPermitido)
  // Consentimiento sincronizado: si cambia en Ajustes, en otra RutaVisual o
  // en otra pestaña (storage), esta vista lo refleja sin remontar.
  useEffect(() => escucharMapaPermitido(setPermitido), [])
  const textoPunto = enVivo ? 'El punto lleno es tu posición actual.' : 'El punto lleno es el final de la ruta.'
  const hayPuntos = (segs || []).some(g => g?.length)
  // Leyenda SIEMPRE presente (también sin puntos y sin media): izquierda
  // rápido/lima/grueso → derecha lento/rojo/fino, mismo sentido que el
  // degradé CSS (valor-100 → valor-0) y que puntajeRitmo/grosorRitmo.
  const leyenda = (
    <div
      className="ruta-leyenda"
      aria-label={
        ritmoMedioSegKm > 0
          ? `Color y grosor según ritmo, de rápido a lento, relativo a tu media de ${formatoRitmoVivo(ritmoMedioSegKm)}`
          : 'Color y grosor según ritmo, de rápido a lento. Sin media todavía.'
      }
    >
      <span>Rápido · grueso</span>
      <i aria-hidden="true" />
      <span>Lento · fino</span>
      <small>
        {ritmoMedioSegKm > 0
          ? `Relativo a tu media: ${formatoRitmoVivo(ritmoMedioSegKm)}`
          : 'Sin media todavía: el degradé se activa cuando haya ritmo medio.'}
      </small>
    </div>
  )
  if (!hayPuntos)
    return (
      <div className="gps-ruta">
        <div className="gps-ruta-vacia" role="status">
          Esperando señal GPS… la ruta aparece acá con el primer punto.
        </div>
        {leyenda}
      </div>
    )
  if (permitido)
    return (
      <div className="gps-ruta">
        <MapaOsm segs={segs} ancho={320} alto={alto} etiqueta={etiqueta} ritmoMedioSegKm={ritmoMedioSegKm} />
        {leyenda}
        <small className="mu">{textoPunto}</small>
      </div>
    )
  return (
    <div className="gps-ruta">
      <TrazoSvg
        segs={segs}
        ancho={320}
        alto={alto}
        etiqueta={etiqueta}
        ritmoMedioSegKm={ritmoMedioSegKm}
        className={enVivo ? 'gps-trazo gps-trazo-vivo' : 'gps-trazo'}
      />
      {leyenda}
      <small className="mu">
        Trazo sin mapa: se guarda igual. {textoPunto} Sin conexión el trazo sigue igual.
      </small>
      <button
        type="button"
        className="ghost ruta-activar-mapa"
        onClick={() => guardarMapaPermitido(true)}
      >
        Activar mapa (pide teselas a OpenStreetMap de la zona)
      </button>
    </div>
  )
}

// B · Hoja deslizable de detalle por km: va en el flujo debajo del mapa y
// arriba de Pausar, con scroll interno acotado; al abrir empuja, nunca tapa
// la posición actual ni el botón Pausar.
export function HojaKm({segs}) {
  const [abierta, setAbierta] = useState(false)
  const claro = useTemaClaro()
  const filas = detallePorKm(segs)
  // Guarda mediaKm: solo ritmos válidos (>0, finitos). Si la media da 0 o
  // no hay km completos válidos, mediaKm = null y el color no se inventa
  // (puntajeRitmo/colorValor devuelven null); el ancho tampoco divide por 0.
  const completos = filas.filter(f => !f.parcial && Number.isFinite(f.ritmoSegKm) && f.ritmoSegKm > 0)
  const mediaCruda = completos.length ? completos.reduce((a, f) => a + f.ritmoSegKm, 0) / completos.length : null
  const mediaKm = mediaCruda > 0 ? mediaCruda : null
  const maxRitmo = completos.length ? Math.max(...completos.map(f => f.ritmoSegKm)) : null
  if (!filas.length) return null
  return (
    <div className={'hoja-km' + (abierta ? ' abierta' : '')}>
      <button
        type="button"
        className="hoja-km-tirador"
        aria-expanded={abierta}
        aria-controls="hoja-km-panel"
        onClick={() => setAbierta(a => !a)}
      >
        <i aria-hidden="true" />
        <span>Detalle por km · {filas.filter(f => !f.parcial).length} km completos</span>
        <span aria-hidden="true">{abierta ? '▾' : '▴'}</span>
      </button>
      {abierta && (
        <div
          id="hoja-km-panel"
          className="hoja-km-panel"
          role="region"
          aria-label={
            mediaKm
              ? `Detalle por kilómetro. Ancho de la barra: duración del km. Color: ritmo comparado con tu media de ${formatoRitmoVivo(mediaKm)}, lima más rápido y rojo más lento.`
              : 'Detalle por kilómetro. Ancho de la barra: duración del km. Sin media todavía, el color no compara.'
          }
        >
          <p className="hoja-km-leyenda">
            <b>Ancho = duración</b> del km (más ancho, más tardaste) · <b>Color = ritmo vs tu media</b>
            {mediaKm ? ` (${formatoRitmoVivo(mediaKm)}): lima más rápido, rojo más lento.` : ': sin media todavía.'}
            {' '}Km parcial: ancho = avance.
          </p>
          {filas.map(f => {
            // Rotulación barra (Gemini B): ancho = duración del km
            // (ritmo relativo al km más lento); color = ritmo vs media
            // de los km completos. Parcial: ancho = avance hacia 1.000 m,
            // rayado y etiquetado «parcial», sin ritmo inventado.
            const ancho = f.parcial
              ? Math.min(100, f.metros / 10)
              : maxRitmo > 0 && f.ritmoSegKm > 0
                ? Math.max(8, (f.ritmoSegKm / maxRitmo) * 100)
                : 8
            const color = f.parcial || !mediaKm ? undefined : colorValor(puntajeRitmo(f.ritmoSegKm, mediaKm), claro) || undefined
            const vsMedia = !f.parcial && mediaKm && f.ritmoSegKm > 0
              ? f.ritmoSegKm < mediaKm
                ? ', más rápido que tu media'
                : f.ritmoSegKm > mediaKm
                  ? ', más lento que tu media'
                  : ', igual a tu media'
              : ''
            return (
              <div
                className="hoja-km-fila"
                key={f.km}
                aria-label={f.parcial ? `Km ${f.km} parcial, ${f.metros} de 1000 metros, en curso` : `Km ${f.km}, duración y ritmo ${formatoRitmoVivo(f.ritmoSegKm)}${vsMedia}`}
              >
                <div className="hoja-km-cab">
                  <span>
                    Km {f.km}
                    {f.parcial && <em className="hoja-km-parcial">parcial · en curso</em>}
                  </span>
                  <b className="mono">{f.parcial ? `${f.metros} m / 1.000 m` : formatoRitmoVivo(f.ritmoSegKm)}</b>
                </div>
                <div className="hoja-km-barra" aria-hidden="true">
                  <i className={f.parcial ? 'parcial' : ''} style={{width: ancho + '%', background: color}} />
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
