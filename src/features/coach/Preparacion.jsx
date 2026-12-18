import {useState, useEffect, useMemo, useId} from 'react'
import CanalSegmentado from '../../ui/CanalSegmentado'
import {NOMBRES} from '../../domain/preparacion'
import {pedidoPreparacion, checkinHecho as ckDesdeH} from '../../domain/checkin'
import {cargarPrep, calcPrep} from './prep'
import {resumenPrep, faltaSueno} from './resumenPrep'
import Icono from '../../ui/Icono'

// Tarjeta de Hoy. `h` = hábitos de hoy en vivo, así el puntaje se mueve al cargar el sueño.
// `onCheckin` abre el check-in de Hoy (lo usa el estado «sin datos»).
export default function Preparacion(props) {
  const {h, onCheckin, sinDato} = props,
    // Prop no pasado ≠ cargando: sin prop se calcula desde h; Hoy lo pasa
    // explícito (undefined mientras carga) y manda ese valor.
    checkinHecho = 'checkinHecho' in props ? props.checkinHecho : ckDesdeH(h)
  const [d, setD] = useState(null), [lentoPrep, setLentoPrep] = useState(false), [errorPrep, setErrorPrep] = useState(false),
    [abierta, setAbierta] = useState(false), // Limpiar Hoy (v3): plegada con datos; sin datos no se pliega
    id = useId()
  useEffect(() => {
    // 3 s marca sin dato sin descartar la lectura tardía; el rechazo no
    // inventa un historial vacío (eso daría un puntaje falso).
    const tarde = setTimeout(() => setLentoPrep(true), 3000)
    cargarPrep().then(x => { clearTimeout(tarde); setD(x); setLentoPrep(false); setErrorPrep(false) })
      .catch(() => { clearTimeout(tarde); setLentoPrep(false); setErrorPrep(true) })
    return () => clearTimeout(tarde)
  }, [])
  const r = useMemo(() => d && h !== undefined && calcPrep(d, h), [d, h])
  if ((errorPrep && !d) || (sinDato && checkinHecho === undefined))
    return (
      <section className="prep prep-vacia prep-esqueleto" role="alert">
        <span className="prep-t">Preparación para entrenar</span>
        <span className="mu prep-r">No se pudo leer tu día.</span>
      </section>
    )
  if (lentoPrep && !d)
    return (
      <section className="prep prep-vacia prep-esqueleto" aria-busy="true">
        <span className="prep-t">Preparación para entrenar</span>
        <span className="mu prep-r">Leyendo tu día…</span>
      </section>
    )
  // A3: sin h (cargando) o sin datos de preparación, esqueleto de altura fija sin texto.
  if (h === undefined || !r || (checkinHecho === undefined && !sinDato))
    return <div className="prep prep-esqueleto" aria-busy="true" />
  // A3: criterio único con checkinHecho: un check-in parcial no puntúa aunque
  // calcPrep podría (puntajeSubjetivo acepta una sola escala); manda la fila que falta.
  if (!r.ok || checkinHecho === false) {
    const p = pedidoPreparacion(h)
    // A′ v3: texto según el faltante real (códigos de calcPrep/h), tres casos; cargando, neutro.
    const faltaCk = checkinHecho === false,
      sinSueno = faltaSueno(h),
      texto =
        checkinHecho === undefined
          ? 'Se calcula con tus datos de hoy.'
          : faltaCk && sinSueno
            ? 'Se calcula con el check-in y tus horas de sueño: faltan los dos.'
            : faltaCk
              ? 'Se calcula con el check-in de hoy: es lo que falta.'
              : sinSueno
                ? 'Se calcula con tus horas de sueño: es lo que falta.'
                : 'Se calcula con tus datos de los últimos días.'
    const cuerpo = (
      <>
        <span className="prep-t">Preparación para entrenar</span>
        <span className="mu prep-r">{texto}</span>
        <span className="prep-ir">{p.boton}</span>
      </>
    )
    // Sin datos no se pliega: la fila entera es el botón que abre el check-in (un toque).
    return onCheckin ? (
      <button type="button" className="prep prep-vacia prep-fila" onClick={onCheckin} aria-label={`Abrir check-in: ${p.titulo}`}>
        {cuerpo}
      </button>
    ) : (
      <section className="prep prep-vacia">{cuerpo}</section>
    )
  }
  return (
    <div className="pleg">
      <button
        type="button"
        className="pleg-b"
        aria-expanded={abierta}
        aria-controls={id}
        onClick={() => setAbierta(!abierta)}
      >
        <b>Preparación para entrenar</b>
        <span className="mu pleg-r">{resumenPrep(r)}</span>
        <Icono n="chevron-abajo" tam={18} className={'vacio-ch' + (abierta ? ' abierto' : '')} />
      </button>
      <div id={id} className="pleg-c" hidden={!abierta}>
        <section className="prep">
        <div className="prep-cab">
          <div className="prep-num">
            <span className="prep-n">
              <span className={'sc ' + r.etiqueta.c}>{r.puntaje}</span>
              <small>/ 100</small>
            </span>
            <CanalSegmentado total={10} hechos={Math.round(r.puntaje / 10)} etiqueta="Preparación" />
          </div>
          <div className="prep-cuerpo">
            <p className="prep-t">{r.etiqueta.t}</p>
            <p className="mu prep-r">{r.recomendacion.texto}</p>
          </div>
        </div>
        {r.recomendacion.avisos.map(a => (
          <small key={a} className="warn">
            {a}
          </small>
        ))}
        <details className="prep-d">
          <summary className="tag">Detalle y cómo se calcula</summary>
          {r.faltan.length > 0 && (
            <small className="mu" style={{display: 'block', margin: '6px 0'}}>
              Calculado con el {r.confianza}% de los datos. Falta:{' '}
              {r.faltan.join(', ').toLowerCase()}.
            </small>
          )}
          {Object.entries(r.partes).map(([k, v]) => (
            <div key={k} className="lin">
              <span>
                {NOMBRES[k]}
                {v.detalle && <small className="mu"> · {v.detalle}</small>}
              </span>
              <span className="mono">{v.p === null ? '–' : v.p}</span>
            </div>
          ))}
          {r.pasos && (
            <div className="lin">
              <span>
                Pasos de ayer <small className="mu">· no suman al puntaje</small>
              </span>
              <span className="mono">
                {r.pasos.ayer.toLocaleString('es-UY')}
                {r.pasos.habitual !== null &&
                  ` (tu promedio ${r.pasos.habitual.toLocaleString('es-UY')})`}
              </span>
            </div>
          )}
          <small className="mu" style={{display: 'block', marginTop: 6}}>
            Cómo te sentís 40 %, sueño contra tu propio promedio 30 %, carga reciente (entrenos,
            actividades y rutas, sin contar dos veces la misma salida) 20 %, hábitos de ayer (comida
            y agua) 10 %. Los pesos son una propuesta de diseño, no salen de un estudio: es una
            orientación basada en tus propios datos, no una medición médica. Un dolor agudo o en una
            articulación no es dolor muscular: parar y consultar.
          </small>
        </details>
        </section>
      </div>
    </div>
  )
}
