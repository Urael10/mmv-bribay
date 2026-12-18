import {useEffect, useRef, useState} from 'react'
import CanalSegmentado from '../../ui/CanalSegmentado'
import RutaVisual from '../../ui/RutaVisual'
import Icono from '../../ui/Icono'

// Barras de señal de GPS (decorativas: el texto al lado dice lo mismo). `barras`: 0 a 4.
export function BarrasSenal({barras = 0, id = ''}) {
  return (
    <span className={'barras' + (id ? ' ' + id : '')} aria-hidden="true">
      {[1, 2, 3, 4].map(i => (
        <i key={i} className={i <= barras ? 'on' : ''} />
      ))}
    </span>
  )
}

// Botón que se activa manteniéndolo presionado `ms`. Con teclado (Enter o espacio) actúa directo.
export function Mantener({ms, onHecho, etiqueta, ayuda, className = ''}) {
  const [ret, setRet] = useState(false),
    t = useRef(null)
  const soltar = () => {
    clearTimeout(t.current)
    setRet(false)
  }
  const apretar = () => {
    setRet(true)
    t.current = setTimeout(() => {
      setRet(false)
      onHecho()
    }, ms)
  }
  useEffect(() => () => clearTimeout(t.current), [])
  return (
    <button
      type="button"
      className={'ghost mant ' + className + (ret ? ' on' : '')}
      style={{'--t': `${ms}ms`}}
      onPointerDown={apretar}
      onPointerUp={soltar}
      onPointerLeave={soltar}
      onPointerCancel={soltar}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onHecho()
        }
      }}
      onContextMenu={e => e.preventDefault()}
    >
      <i />
      <span>{etiqueta}</span>
      <small>{ayuda}</small>
    </button>
  )
}

// Pantalla del modo bolsillo: total del día en número + canal, caminata, km, tiempo y ritmo, estado y señal de GPS.
// Todo llega por props y ya formateado (sin datos del trazo). `pulso` cambia con cada paso detectado
// y dispara una onda fina; en pausa no hay animación.
export function VistaBolsillo({
  pasosHoy,
  meta,
  claseAnillo,
  sesion,
  km,
  tiempo,
  ritmo,
  estado,
  senal,
  pausada,
  pausaTxt,
  pulso,
  etiqueta,
  segsVivo = null,
  ritmoMedioSegKm = null
}) {
  return (
    <div className={'bols' + (pausada ? ' pausada' : '')}>
      <div className="bols-top">
        {estado && (
          <span className={'bols-chip ' + estado.id} role="status">
            <Icono n={estado.icono} tam={16} /> {estado.texto}
          </span>
        )}
        {senal && (
          <span className={'bols-chip gps ' + senal.id}>
            <BarrasSenal barras={senal.barras} id={senal.id} /> {senal.texto}
          </span>
        )}
      </div>
      <div role="img" aria-label={etiqueta} style={{display: 'grid', gap: 10, width: 'min(340px, 86vw)'}}>
        <span className="bols-centro">
          <span className="bols-n mono">{pasosHoy.toLocaleString('es-AR')}</span>
          <small className="mu">
            pasos hoy{meta ? ` · de ${meta.toLocaleString('es-AR')}` : ''}
          </small>
        </span>
        <CanalSegmentado total={Math.max(1, Math.ceil((meta || pasosHoy || 1000) / 1000))}
          hechos={Math.floor(pasosHoy / 1000)} etiqueta={etiqueta} />
      </div>
      {segsVivo && (
        <div className="bols-ruta">
          <RutaVisual segs={segsVivo} enVivo alto={150} ritmoMedioSegKm={ritmoMedioSegKm} etiqueta="Ruta en vivo: el punto lleno es tu posición actual" />
        </div>
      )}
      <p className="bols-cam">
        Esta caminata <b className="mono">+{sesion.toLocaleString('es-AR')}</b> pasos
      </p>
      {pausada && (
        <p className="bols-pausa">
          <Icono n="pausa" tam={16} /> {pausaTxt}
        </p>
      )}
      <div className="bols-datos">
        <div>
          <b className="mono">{km}</b>
          <small>km</small>
        </div>
        <div>
          <b className="mono">{tiempo}</b>
          <small>tiempo</small>
        </div>
        <div>
          <b className="mono">{ritmo}</b>
          <small>min/km · ahora</small>
        </div>
      </div>
    </div>
  )
}
