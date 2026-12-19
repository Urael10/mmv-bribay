import {useState, useEffect, useRef} from 'react'
import {db, hoy, cfg} from '../../data/db'
import Preparacion from '../coach/Preparacion'
import {TarjetaCuerpo} from '../cuerpo/Cuerpo'
import {CHECKIN, checkinHecho} from '../../domain/checkin'
import {AvisoDescarga} from '../progreso/AvisoDescarga'
import {videosPendientes, haySesionEnCurso} from '../../domain/entreno'
import {sumaDias} from '../../domain/stats'
import {dejarFoto} from '../../services/pendiente'
import ActividadFisica from '../actividad/ActividadFisica'
import ModoSueno from '../sueno/ModoSueno'
import CanalSegmentado from '../../ui/CanalSegmentado'
import RegistroSueno from '../sueno/RegistroSueno'
import {habitualNoche, OBJETIVO_SUENO_H} from '../../domain/sueno'
import Icono from '../../ui/Icono'
import NotaDelDia from './NotaDelDia'
import TarjetaBribay from '../bribay/TarjetaBribay'
import PanelInstrumento from './PanelInstrumento'
import {ctaEntreno} from './ctaEntreno'
import useMeta from './useMeta'
import {sentir, festejadaHoy} from '../../services/feedback'

// Fila plegable de Hoy (Entrega 30). El contenido queda montado aunque esté cerrado (solo se oculta),
// así una ruta o un formulario a medias no se pierden al plegar.
function Pleg({id, titulo, resumen, abierto, onCambio, children}) {
  return (
    <div className="pleg">
      <button
        type="button"
        className="pleg-b"
        aria-expanded={abierto}
        aria-controls={id}
        onClick={() => onCambio(!abierto)}
      >
        <b>{titulo}</b>
        <span className="mu pleg-r">{resumen}</span>
        <Icono n="chevron-abajo" tam={18} className={'vacio-ch' + (abierto ? ' abierto' : '')} />
      </button>
      <div id={id} className="pleg-c" hidden={!abierto}>
        {children}
      </div>
    </div>
  )
}

export default function Hoy({onEmpezar, onComidas, onRutas, pedido}) {
  const [h, setH] = useState({fecha: hoy(), agua: 0, sueno: '', calidad: null}),
    [otro, setOtro] = useState(''),
    [videos, setVideos] = useState([]),
    [entrenoHoy, setEntrenoHoy] = useState(false),
    [ckAb, setCkAb] = useState(false),
    [aguaAb, setAguaAb] = useState(false),
    [suAb, setSuAb] = useState(false),
    [masAb, setMasAb] = useState(false),
    [tipoActividad, setTipoActividad] = useState(null),
    [cargado, setCargado] = useState(false), // la fila de hoy ya se leyó de la base (antes no se festeja nada)
    [reinicio, setReinicio] = useState(null), // lo que había antes de «Reiniciar», para deshacerlo sin preguntar
    [pedir, setPedir] = useState({id: '', n: 0}), // a qué bloque del check-in llevar (sube con cada pedido)
    [habitual, setHabitual] = useState(null), // hora habitual de acostarse y levantarse (últimos días)
    [lento, setLento] = useState(false), // tardó 3 s: el panel deja de reservar, pero Preparación sigue esperando el dato
    [falloHoy, setFalloHoy] = useState(false), // solo el rechazo: recién ahí Preparación muestra sin dato
    meta = +cfg('meta', 2500),
    enCurso = haySesionEnCurso(localStorage.getItem('mv_sesion')), // síncrono: localStorage no carga
    enCursoSlot = enCurso,
    cta = ctaEntreno({enCurso: enCursoSlot, videosSinMarcar: videos.length > 0})
  useEffect(() => {
    // A los 3 s se marca sin dato, pero la lectura NO se descarta: si llega
    // tarde, entra igual y limpia la marca. Solo el rechazo deja sin dato.
    const tarde = setTimeout(() => setLento(true), 3000)
    db.habitos.get(hoy()).then(x => {
      clearTimeout(tarde)
      if (x) setH(x)
      setCargado(true)
      setLento(false); setFalloHoy(false)
    }).catch(() => { clearTimeout(tarde); setFalloHoy(true) })
    db.habitos
      .where('fecha')
      .between(sumaDias(hoy(), -8), hoy(), true, false)
      .toArray()
      .then(hs => setHabitual(habitualNoche(hs, hoy())))
      .catch(() => {})
    db.sesiones
      .where('fecha')
      .aboveOrEqual(sumaDias(hoy(), -13))
      .toArray()
      .then(a => { setVideos(videosPendientes(a, hoy())); setEntrenoHoy(a.some(x => x.fecha === hoy())) })
  }, [])
  // «Preparación» sin datos y la fila de Sueño del panel piden el check-in: se abre, se trae a la vista el bloque pedido
  // (el check-in entero o el registro de sueño) y se enfoca, sin animación con «reducir movimiento».
  const abrirCk = id => {
    setCkAb(true)
    setPedir(p => ({id, n: p.n + 1}))
  }
  useEffect(() => {
    if (!pedir.n) return
    const el = document.getElementById(pedir.id)
    if (!el) return
    const quieto = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    // Bloques grandes (Actividad ~1000px, check-in): al inicio, centrarlos
    // esconde el encabezado y el GPS. Los chicos siguen centrados.
    const grande = pedir.id === 'hoy-mas' || pedir.id === 'hoy-checkin'
    el.scrollIntoView({block: grande ? 'start' : 'center', behavior: quieto ? 'auto' : 'smooth'})
    ;(el.matches('[tabindex]') ? el : el.querySelector('button'))?.focus({preventScroll: true})
  }, [pedir])
  // Entrega 42 · tocar un aviso del teléfono abre acá lo que corresponde: el check-in, el agua o «Dormir con alarma».
  // `pedido.n` sube con cada toque (así el mismo aviso dos veces seguidas vuelve a abrirse). El bloque se abre y se trae
  // a la vista con el mismo mecanismo de `abrirCk`.
  useEffect(() => {
    if (!pedido?.n) return
    if (pedido.accion === 'checkin') abrirCk('hoy-checkin')
    else if (pedido.accion === 'agua') {
      setAguaAb(true)
      setPedir(p => ({id: 'hoy-agua', n: p.n + 1}))
    } else if (pedido.accion === 'sueno') {
      setSuAb(true)
      setPedir(p => ({id: 'hoy-sueno', n: p.n + 1}))
    }
  }, [pedido?.n]) // eslint-disable-line react-hooks/exhaustive-deps
  // Se guarda sobre la fila que hay en la base (no sobre la copia de esta pantalla): los pasos los escribe
  // «Actividad y cuerpo» por su lado y una copia vieja los pisaría. La transacción ordena los toques seguidos.
  const g = p => {
    setH(prev => ({...prev, ...p}))
    const f = h.fecha
    db.transaction('rw', db.habitos, async () => {
      const actual = await db.habitos.get(f)
      await db.habitos.put({...(actual || h), ...p, fecha: f})
    })
  }
  // «Dormir con alarma»: lee y escribe el sueño del día en que te despertás (puede no ser el de esta pantalla si
  // quedó abierta de la noche anterior). Lo que llega a `guardarSueno` ya es el total confirmado (lo previo + la sesión).
  const leerSueno = async f => (await db.habitos.get(f))?.sueno
  // `extra`: {noche: {acosto, desperto}, calidad}. Las horas de la noche se anotan solo si ese día no tenía ya las suyas
  // (una siesta no pisa la hora de acostarse); la calidad solo si la persona la eligió.
  const guardarSueno = async (horas, f, extra = {}) => {
    const dia = f || h.fecha
    const fila = await db.transaction('rw', db.habitos, async () => {
      const actual = await db.habitos.get(dia)
      const nueva = {...(actual || {agua: 0}), sueno: horas, fecha: dia}
      if (extra.noche && !(actual?.acosto && actual?.desperto)) Object.assign(nueva, extra.noche)
      if (+extra.calidad >= 1) nueva.calidad = +extra.calidad
      await db.habitos.put(nueva)
      return nueva
    })
    setH(fila)
  }
  const log = h.aguaLog || []
  const sumar = ml => {
    ml = Math.round(+ml)
    if (!(ml > 0) || ml > 5000) return
    setReinicio(null)
    const cruza = (+h.agua || 0) < meta && (+h.agua || 0) + ml >= meta
    if (!cruza || festejadaHoy('agua')) sentir('toque') // al cruzar la meta suena el festejo, no el toque
    g({agua: (+h.agua || 0) + ml, aguaLog: [...log, ml]})
  }
  const deshacer = () => {
    if (!log.length) return
    const ml = log[log.length - 1]
    g({agua: Math.max(0, (+h.agua || 0) - ml), aguaLog: log.slice(0, -1)})
  }
  const ckHecho = cargado ? checkinHecho(h) : undefined, // único true/false/undefined: undefined = cargando o sin dato, nadie muestra «Pendiente»
  resumenCk = ckHecho === undefined ? '' : ckHecho ? 'Hecho' : 'Pendiente · 20 s'
  // Entrega 49: agua y sueño festejan su meta (sonido/vibración; el festejo de pasos vive en el panel,
  // que es quien lee los pasos al día); el check-in completo da un toque corto de «guardado».
  useMeta('agua', cargado ? +h.agua || 0 : null, meta)
  useMeta('sueno', cargado ? +String(h.sueno ?? '').replace(',', '.') || 0 : null, OBJETIVO_SUENO_H)
  const ckAntes = useRef(null)
  useEffect(() => {
    if (ckHecho === undefined) return
    if (ckAntes.current === false && ckHecho) sentir('guardar')
    ckAntes.current = ckHecho
  }, [ckHecho])
  return (
    <div className="bento hoy">
      {/* Primer bloque de Hoy: el panel Instrumento manda; sus filas hacen lo que hacían las teselas */}
      <PanelInstrumento
        onActividad={tipo => { if (tipo) setTipoActividad(tipo); setMasAb(true); setPedir(p => ({id: 'hoy-mas', n: p.n + 1})) }}
        onComidas={onComidas}
        onAgua={() => {
          setAguaAb(true)
          setPedir(p => ({id: 'hoy-agua', n: p.n + 1}))
        }}
        aguaAbierta={aguaAb}
        onSueno={() => abrirCk('hoy-sueno-reg')}
        onEntreno={onEmpezar}
        onCheckin={() => abrirCk('hoy-checkin')}
        enCurso={enCursoSlot}
        checkinHecho={ckHecho}
        sinDato={lento || falloHoy}
        refresco={`${h.agua}|${h.sueno ?? ''}|${masAb}`}
      />
      {/* A′ v2: slot de entreno único con altura reservada (Continuar o Foto);
          Preparación no salta cuando Dexie resuelve la sesión. Avisos debajo. */}
      <div className="hoy-filas">
      <div className="hoy-slot">
        {cta.grande && (
          <button className="cta hoy-continuar-btn" onClick={onEmpezar}>
            CONTINUAR ENTRENO
          </button>
        )}
        {!cta.grande && (
          <>
        <button
          type="button"
          className="hoy-foto"
          aria-label="Foto de la pizarra: empezar entreno con foto"
          onClick={e => e.currentTarget.nextSibling.click()}
        >
          <Icono n="camara" tam={20} /> Foto de la pizarra
        </button>
        <input
          hidden
          type="file"
          accept="image/*"
          onChange={e => {
            const f = e.target.files[0]
            e.target.value = ''
            if (!f) return
            dejarFoto(f)
            onEmpezar()
          }}
        />
          </>
        )}
      </div>
      {cta.avisoSesion && <small className="mu hoy-nota">Tenés una sesión sin terminar.</small>}
      {cta.avisoVideos && (
        <small className="mu hoy-nota"><Icono n="video" tam={16} className="en-texto" /> Videos sin marcar como grabados (14 días): {videos.length}</small>
      )}
      <TarjetaBribay onEmpezar={onEmpezar} />
      <section aria-label="Pendientes y hechos de hoy">
        <h3>{entrenoHoy || ckHecho ? 'Pendientes y hechos' : 'Pendientes'}</h3>
        <div className="p95-filas">
          <button type="button" className="p95-fila" onClick={onEmpezar}>
            <Icono n="camara" tam={20} />
            <span className="p95-fila-txt">
              <b>Foto de la pizarra</b>
              <small>{entrenoHoy ? 'Hecho · ya guardaste el entreno de hoy' : enCurso ? 'En curso · sesión sin terminar' : 'Pendiente · paso a paso sin tipear, o repetí la última'}</small>
            </span>
            <Icono n="chevron-der" tam={18} />
          </button>
          <button
            type="button"
            className="p95-fila"
            onClick={() => { setSuAb(true); setPedir(p => ({id: 'hoy-sueno', n: p.n + 1})) }}
          >
            <Icono n="reloj" tam={20} />
            <span className="p95-fila-txt">
              <b>Alarma para dormir</b>
              <small>{+h.sueno > 0 ? `Hecho · ${String(h.sueno).replace('.', ',')} h registradas` : 'Pendiente · dormí con alarma y se anota solo'}</small>
            </span>
            <Icono n="chevron-der" tam={18} />
          </button>
          <button type="button" className="p95-fila" onClick={() => abrirCk('hoy-checkin')}>
            <Icono n="check" tam={20} />
            <span className="p95-fila-txt">
              <b>Check-in de hoy</b>
              <small>{ckHecho === undefined ? 'Leyendo…' : ckHecho ? 'Hecho' : 'Pendiente · 20 s'}</small>
            </span>
            <Icono n="chevron-der" tam={18} />
          </button>
        </div>
      </section>
      <Preparacion
        h={h}
        onCheckin={() => abrirCk('hoy-checkin')}
        checkinHecho={ckHecho}
        sinDato={falloHoy}
      />
      <AvisoDescarga />
      <NotaDelDia />
      {aguaAb && (
        <section id="hoy-agua">
          <h3>Hidratación</h3>
          <CanalSegmentado total={Math.max(1, Math.round(meta / 250))}
            hechos={Math.floor((+h.agua || 0) / 250)}
            etiqueta={`Agua: ${h.agua || 0} de ${meta} ml`} />
          <div className="row">
            {[250, 500].map(n => (
              <button key={n} onClick={() => sumar(n)}>
                +{n}
              </button>
            ))}
            <button className="ghost" disabled={!log.length} onClick={deshacer}>
              <Icono n="deshacer" tam={16} className="en-texto" /> Deshacer{log.length ? ` ${log[log.length - 1]}` : ''}
            </button>
          </div>
          <div className="row" style={{marginTop: 8}}>
            <input
              className="fx med"
              type="number"
              inputMode="numeric"
              placeholder="Otra (ml)"
              value={otro}
              onChange={e => setOtro(e.target.value)}
            />
            <button
              className="ghost"
              disabled={!(+otro > 0)}
              onClick={() => {
                sumar(otro)
                setOtro('')
              }}
            >
              + Sumar
            </button>
            {reinicio && !h.agua ? (
              <button
                className="ghost"
                onClick={() => {
                  g(reinicio)
                  setReinicio(null)
                }}
              >
                <Icono n="deshacer" tam={16} className="en-texto" /> Deshacer reinicio
              </button>
            ) : (
              <button
                className="ghost"
                disabled={!h.agua}
                onClick={() => {
                  setReinicio({agua: h.agua, aguaLog: log})
                  g({agua: 0, aguaLog: []})
                }}
              >
                Reiniciar
              </button>
            )}
          </div>
        </section>
      )}
      <Pleg id="hoy-checkin" titulo="Check-in de hoy" resumen={resumenCk} abierto={ckAb} onCambio={setCkAb}>
        <section className="checkin">
          {CHECKIN.map(c => (
            <div className="ck" key={c.k}>
              <b className="ck-n" id={'ck-' + c.k}>
                {c.n}
              </b>
              <div className="ck-esc">
                <div
                  className="escala"
                  role="group"
                  aria-labelledby={'ck-' + c.k}
                  aria-description={`1 ${c.bajo}, 5 ${c.alto}`}
                >
                  {[1, 2, 3, 4, 5].map(n => (
                    <button
                      key={n}
                      className={+h[c.k] === n ? 'on' : ''}
                      aria-pressed={+h[c.k] === n}
                      onClick={() => g({[c.k]: +h[c.k] === n ? null : n})}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                {/* Entrega 42: cada fila dice sus extremos (el lector ya los tiene en `aria-description`) */}
                <div className="ck-ext mu" aria-hidden="true">
                  <span>{c.ext1}</span>
                  <span>{c.ext5}</span>
                </div>
              </div>
            </div>
          ))}
          <RegistroSueno h={h} g={g} habitual={habitual} />
        </section>
      </Pleg>
      <Pleg
        id="hoy-sueno"
        titulo="Dormir con alarma"
        resumen={+h.sueno > 0 ? `${String(h.sueno).replace('.', ',')} h hoy` : 'Alarma y horas'}
        abierto={suAb}
        onCambio={setSuAb}
      >
        <section>
          <ModoSueno previoDe={leerSueno} onGuardar={guardarSueno} />
        </section>
      </Pleg>
      <Pleg id="hoy-mas" titulo="Actividad y cuerpo" resumen="Pasos y rutas" abierto={masAb} onCambio={setMasAb}>
        <ActividadFisica onVerRutas={onRutas} tipoGps={tipoActividad} />
        <TarjetaCuerpo />
      </Pleg>
      </div>
    </div>
  )
}
