import {useState, useEffect, useSyncExternalStore, useRef} from 'react'
import {registrarOrden, puedeReordenar} from '../../domain/entrenoActivo'
import {festejarEntreno} from '../../services/feedback'
import Biblioteca from '../biblioteca/Biblioteca'
import Icono from '../../ui/Icono'
import {agregarEjercicio, resumenBloque} from '../../domain/biblioteca'
import {registrarNombres} from '../../data/biblioteca'
import {db, hoy, cfg} from '../../data/db'
import {chica} from '../../services/img'
import {avisoIA} from '../../domain/avisoIA'
import {fechaDMA, nombreEjercicio} from '../../domain/formato'
import {pedirIA} from '../../services/ia'
import {tomarFoto} from '../../services/pendiente'
import {volumen, repsTot, marcarPorContexto, sg} from '../../domain/stats'
import {TIPOS as T, CON_RELOJ, POR_EJERCICIO, aSegundos, mmss, resumenReloj} from '../../domain/temporizador'
import {
  iniciar as iniciarReloj,
  cerrar as cerrarReloj,
  suscribir,
  version,
  estado
} from '../../services/reloj'
import {Timer, BarraReloj} from './Timer'
import EntrenoInstrumento, {DiaDescanso} from './EntrenoInstrumento'
import Historial from './Historial'
import Interruptor from '../../ui/Interruptor'
import {
  origenDesdeEntrada, origenValido, registrosDesdeSesion,
  opcionesDudosa, corregirDudosa
} from '../../domain/propuesta95'
import {
  ultimaSesion,
  sesionDesdeUltima,
  resumenSesion,
  rutinaDesdeSesion,
  sesionDesdeRutina,
  fusionarRutina,
  rpeSugerido,
  validarSeriePesada,
  bloqueConVideo,
  claveEjercicio,
  pideCargas,
  etiquetaChip,
  lecturaASesion,
  revisionLectura,
  confirmarLectura,
  hayCarga,
  textoUltima,
  valoresDeUltima,
  elegirUltima,
  aplicarUltimas,
  ordenEntrada,
  sesionManual5,
  moverEjercicio,
  podarBloquesVacios
} from '../../domain/entreno'

const P =
  'Sos entrenador. Lee la pizarra de entrenamiento (español rioplatense) y devolve SOLO JSON: {"bloques":[{"tipo":"movilidad|warmup|emom|amrap|tabata|forTime","nombre":"","minutos":0,"ejercicios":[""]}]}. Abreviaturas: ext.=extension, lat.=lateral, rev.=reversa, uni=unilateral, LM=landmine, SQ=sentadilla, iso=isometrico. Si un ejercicio tiene asterisco azul agrega "*" al final. Respeta las cantidades (ej "10 lagartijas"). Si dudas de una lectura, escribila igual y agrega "?".'
const key = claveEjercicio
const sinRevisar = x => {
  const {revisar, ...r} = x
  return r
}
const leerEntrada = () => {
  try {
    return localStorage.getItem('mv_entrada')
  } catch {
    return null
  }
}
const recordarEntrada = o => {
  try {
    localStorage.setItem('mv_entrada', o)
  } catch {}
}
// Último registro de cada ejercicio del bloque (clave → registro), para «igual que la última».
async function ultimasDeBloque(b) {
  const m = {}
  for (const e of b.ejercicios || []) {
    const k = key(e)
    if (!k || !String(e).trim() || m[k]) continue
    const u = elegirUltima(await db.registros.where('clave').equals(k).toArray(), b.tipo)
    if (u) m[k] = u
  }
  return m
}
async function escanear(file, prog) {
  const d = await chica(file)
  const cuerpo = JSON.stringify({
    contents: [{parts: [{text: P}, {inline_data: {mime_type: 'image/jpeg', data: d}}]}],
    generationConfig: {responseMimeType: 'application/json'}
  })
  const r = await pedirIA({
    modelos: [cfg('modelo', 'gemini-3.8-flash'), 'gemini-flash-latest'],
    key: cfg('key'),
    cuerpo,
    prog
  })
  await db.uso.add({fecha: hoy(), fn: 'pizarra'})
  return r
}
function Fila({t, tipo, v, set}) {
  const k = key(t),
    [u, setU] = useState(null),
    x = v || {},
    p = o => set({...x, ...o}),
    n = d => p({kg: Math.max(0, +((+x.kg || 0) + d).toFixed(1))})
  useEffect(() => {
    db.registros
      .where('clave')
      .equals(k)
      .toArray()
      .then(a => setU(elegirUltima(a, tipo)))
  }, [k, tipo])
  const hay = hayCarga(x),
    dl = (() => {
      if (!u || !hay) return null
      const dk = +((+x.kg || 0) - (+u.kg || 0)).toFixed(1),
        A = volumen(x),
        B = volumen(u),
        dr = repsTot(x) - repsTot(u),
        p = []
      if (dk) p.push(sg(dk) + ' kg')
      if (A > 0 && B > 0) {
        const d = Math.round(((A - B) / B) * 100)
        p.push('vol ' + sg(d) + '%')
        return {t: p.join(' · '), c: d > 0 ? 'up' : d < 0 ? 'down' : ''}
      }
      if (dr) p.push(sg(dr) + ' reps')
      return {
        t: p.join(' · ') || 'igual',
        c: dk > 0 || dr > 0 ? 'up' : dk < 0 || dr < 0 ? 'down' : ''
      }
    })()
  const I = (f, ph) => (
    <input
      type="number"
      inputMode="numeric"
      placeholder={ph}
      value={x[f] ?? ''}
      onChange={e => p({[f]: e.target.value})}
    />
  )
  const extra = [x.uni ? 'I/D' : '', x.pkg || x.preps ? `serie pesada ${x.pkg || '?'}×${x.preps || '?'}` : '']
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="fila">
      <div className="row" style={{justifyContent: 'space-between', marginTop: 0}}>
        <b>{t}</b>
        {u && !hay && (
          <button
            className="igual"
            aria-label={`Igual que la última vez: ${textoUltima(u)}`}
            onClick={() => set({...x, ...valoresDeUltima(u)})}
          >
            <Icono n="check" tam={16} className="en-texto" /> Igual · {textoUltima(u)}
          </button>
        )}
      </div>
      <div className="row">
        <button className="ghost mini" onClick={() => n(-0.5)}>
          −
        </button>
        <input
          type="number"
          step=".5"
          inputMode="decimal"
          placeholder="kg"
          value={x.kg ?? ''}
          onChange={e => p({kg: e.target.value})}
        />
        <button className="ghost mini" onClick={() => n(0.5)}>
          +
        </button>
        {x.uni ? (
          <>
            {I('repsL', 'reps I')}
            {I('repsR', 'reps D')}
          </>
        ) : (
          I('reps', 'reps')
        )}
      </div>
      {dl && <small className={'delta ' + dl.c}>vs última: {dl.t}</small>}
      <details>
        <summary className="tag">Más{extra ? ' · ' + extra : ''}</summary>
        <div className="row">
          <button className="ghost mini" onClick={() => p({uni: !x.uni})}>
            {x.uni ? 'Volver a un solo lado' : <><Icono n="izq-der" tam={16} className="en-texto" /> Izquierda / derecha</>}
          </button>
        </div>
        <div className="row">
          <input
            type="number"
            step=".5"
            inputMode="decimal"
            placeholder="kg"
            aria-label="kg de la serie pesada"
            value={x.pkg ?? ''}
            onChange={e => p({pkg: e.target.value})}
          />
          <input
            type="number"
            inputMode="numeric"
            placeholder="reps"
            aria-label="repeticiones de la serie pesada"
            value={x.preps ?? ''}
            onChange={e => p({preps: e.target.value})}
          />
          <small className="tag">Serie pesada (opcional)</small>
        </div>
        <small className="mu">La serie más cargada: mejora el 1RM estimado. El volumen sale del resumen de arriba.</small>
        {u && hay && (
          <small className="tag" style={{display: 'block'}} onClick={() => set({...x, ...valoresDeUltima(u)})}>
            Última: {textoUltima(u)} · tocá para usar
          </small>
        )}
      </details>
    </div>
  )
}
export default function Entreno() {
  const [s, setS] = useState(() => JSON.parse(localStorage.getItem('mv_sesion') || 'null')),
    [msg, setMsg] = useState(''),
    [mini, setMini] = useState(false),
    [rpe, setRpe] = useState(7),
    [fx, setFx] = useState(null),
    [foto, setFoto] = useState(null),
    [zoom, setZoom] = useState(false),
    [corregir, setCorregir] = useState(false),
    [aviso, setAviso] = useState(''),
    [sinReg, setSinReg] = useState(null),
    [ult, setUlt] = useState(null),
    [rutinas, setRutinas] = useState([]),
    [nomRutina, setNomRutina] = useState(''),
    [ultimaEntrada] = useState(leerEntrada),
    [biblio, setBiblio] = useState(null),
    [bq, setBq] = useState(0),
    [verTodo, setVerTodo] = useState(false),
    [nombresBiblio, setNombresBiblio] = useState([]),
    [emomAdaptable, setEmomAdaptable] = useState(() => cfg('descanso_emom') === '1')
  const cargarEntradas = async () => {
    setUlt(ultimaSesion(await db.sesiones.orderBy('fecha').reverse().limit(10).toArray()))
    setRutinas((await db.rutinas.toArray()).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')))
  }
  useEffect(() => {
    if (!s) cargarEntradas()
  }, [s === null])
  useEffect(() => {
    // Nombres de tu biblioteca para corregir una lectura dudosa sin tipear.
    db.ejercicios.toArray().then(a => setNombresBiblio(a.map(e => e.nombre))).catch(() => {})
  }, [s?.revisar])
  useEffect(() => {
    // miniatura de la foto para compararla con lo que leyó la IA (solo en memoria)
    if (!fx) return setFoto(null)
    const u = URL.createObjectURL(fx)
    setFoto(u)
    return () => URL.revokeObjectURL(u)
  }, [fx])
  useSyncExternalStore(suscribir, version) // se redibuja cuando cambia el reloj
  const activo = estado()
  const sesionRef = useRef(null)
  const save = n0 => {
    const n = n0 && !n0.sessionId ? {...n0, sessionId: 's' + Date.now().toString(36)} : n0
    sesionRef.current = n
    setS(n)
    if (!n) {
      setCorregir(false)
      setZoom(false)
      setAviso('')
      setSinReg(null)
    }
    if (n) localStorage.setItem('mv_sesion', JSON.stringify(n))
    else localStorage.removeItem('mv_sesion')
  }
  const up = (i, p) => save({...s, bloques: s.bloques.map((b, j) => (j === i ? {...b, ...p} : b))})
  // Flush inmediato al ocultar/cerrar/pausar: no perder el último ajuste.
  useEffect(() => {
    const flush = () => { try { if (sesionRef.current) localStorage.setItem('mv_sesion', JSON.stringify(sesionRef.current)) } catch {} }
    const vis = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', vis)
    window.addEventListener('pagehide', flush)
    window.addEventListener('blur', flush)
    return () => { document.removeEventListener('visibilitychange', vis); window.removeEventListener('pagehide', flush); window.removeEventListener('blur', flush) }
  }, [])
  const run = async x => {
    if (!cfg('key')) return setMsg('Cargá tu clave de IA en Ajustes')
    setFx(x)
    setMsg('Leyendo pizarra…')
    try {
      const lectura = lecturaASesion(await escanear(x, setMsg))
      save({...lectura, revisar: true, origen: 'foto'})
      recordarEntrada('pizarra')
      setMsg('')
    } catch (err) {
      setMsg('No pude leerla: ' + err.message)
    }
  }
  useEffect(() => {
    // foto elegida con el botón de cámara de «Hoy»
    const f = tomarFoto()
    if (f && !s) run(f)
  }, [])
  const scan = e => {
    const x = e.target.files[0]
    e.target.value = ''
    if (x) run(x)
  }
  const fin = async () => {
    for (const b of s.bloques)
      for (const [j, e] of (b.ejercicios || []).entries()) {
        const err = validarSeriePesada(b.reg?.[j])
        if (err) return setMsg(`${e.replace(/[*?]/g, '').trim() || 'Ejercicio'}: ${err}`)
      }
    const bloques = podarBloquesVacios(s.bloques),
      fecha = hoy(),
      sesionNueva = {fecha, rpe, bloques, series: s.series || [], origen: origenValido(s.origen) || 'manual'}
    const sid = await db.transaction('rw', db.sesiones, db.registros, db.ejercicios, async () => {
      const id = await db.sesiones.add(sesionNueva),
        R = registrosDesdeSesion(sesionNueva, id),
        E = R.map(r => ({clave: r.clave, nombre: r.nombre, uni: r.uni}))
      if (R.length) await db.registros.bulkAdd(R)
      if (E.length) {
        const pv = await db.ejercicios.bulkGet(E.map(e => e.clave))
        await db.ejercicios.bulkPut(E.map((e, i) => ({...pv[i], ...e})))
      }
      return id
    })
    await registrarNombres(bloques) // los ejercicios sin carga (movilidad, warm up…) también entran a la biblioteca
    const todos = await db.registros.toArray(),
      M = marcarPorContexto(todos),
      nuevos = todos.filter(r => r.sesionId === sid && M[r.id]?.flags.length)
    setMsg(
      'Sesión guardada.' +
        (nuevos.length
          ? ' Récords: ' +
            nuevos
              .map(r => `${r.nombre.replace(/[*?]/g, '').trim()} (${M[r.id].flags.join(', ')})`)
              .join(' · ')
          : '')
    )
    save(null)
    festejarEntreno()
  }
  const cerrarTimer = () => {
    const r = cerrarReloj()
    setMini(false)
    if (r && s && s.bloques[r.bi])
      up(r.bi, {
        ...(r.rondas > 0 ? {rondas: r.rondas} : {}),
        ...(r.tiempo > 0 ? {tiempo: r.tiempo} : {})
      })
  }
  const lanzar = (b, i) => {
    if (activo && !confirm('Ya hay un temporizador activo. ¿Reemplazarlo?')) return
    iniciarReloj(b, i, {adaptable: emomAdaptable})
    setMini(false)
  }
  if (activo && !mini) return <Timer onCerrar={cerrarTimer} onMinimizar={() => setMini(true)} sesion={s} guardarSesion={save} />
  const agregarAlBloque = (i, nombre) =>
    save({...s, bloques: s.bloques.map((x, k) => (k === i ? agregarEjercicio(x, nombre) : x))})
  if (biblio)
    return (
      <Biblioteca
        modo={biblio.modo}
        onCerrar={() => setBiblio(null)}
        onElegir={biblio.modo === 'elegir' ? n => agregarAlBloque(biblio.bloque, n) : undefined}
        onCambio={() => {
          try {
            setS(JSON.parse(localStorage.getItem('mv_sesion') || 'null')) // por si se renombró un ejercicio de la sesión en curso
          } catch {}
        }}
      />
    )
  const empezar = (n, origen) => {
    setMsg('')
    setBq(0)
    setVerTodo(false)
    if (origen) recordarEntrada(origen === 'repetir' ? 'ultima' : origen)
    save({...n, origen: origenDesdeEntrada(origen)})
  }
  if (!s) {
    const secciones = {
      ultima: ult && (
        <section key="ultima">
          <h3>Repetir la última</h3>
          <button style={{width: '100%'}} onClick={() => empezar(sesionDesdeUltima(ult), 'ultima')}>
            <span className="btn-l">
              <Icono n="repetir" /> Repetir la última sesión
            </span>
            <small style={{display: 'block', fontWeight: 400}}>
              {fechaDMA(ult.fecha)} · {resumenSesion(ult)}
            </small>
          </button>
          <p className="mu" style={{margin: '8px 0 0'}}>
            Copia los bloques y ejercicios; los pesos y repeticiones los cargás vos.
          </p>
        </section>
      ),
      plantillas: rutinas.length > 0 && (
        <section key="plantillas">
          <h3>Mis plantillas</h3>
          {rutinas.map(r => (
            <div className="fila" key={r.id}>
              <div className="row" style={{justifyContent: 'space-between'}}>
                <div>
                  <b>{r.nombre}</b>
                  <small className="mu" style={{display: 'block'}}>
                    {resumenSesion(r)}
                  </small>
                </div>
                <div className="row">
                  <button onClick={() => empezar(sesionDesdeRutina(r), 'plantilla')}>Usar</button>
                  <button
                    className="ghost mini"
                    aria-label={`Borrar la plantilla ${r.nombre}`}
                    onClick={async () => {
                      if (!confirm(`¿Borrar la plantilla «${r.nombre}»? Tus sesiones y registros no se tocan.`)) return
                      await db.rutinas.delete(r.id)
                      cargarEntradas()
                    }}
                  >
                    <Icono n="cerrar" tam={18} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </section>
      ),
      pizarra: (
        <section key="pizarra">
          <h3>Pizarra → sesión</h3>
          <label>
            <button className="pri" style={{width: '100%'}} onClick={e => e.currentTarget.nextSibling.click()}>
              <span className="btn-l">
                <Icono n="camara" /> Foto de la pizarra
              </span>
            </button>
            <input hidden type="file" accept="image/*" onChange={scan} />
          </label>
          <small className="mu" style={{display: 'block', marginTop: 6}}>
            {avisoIA('pizarra')}
          </small>
          <p>{msg}</p>
          {fx && msg.startsWith('No pude') && (
            <p>
              <button onClick={() => run(fx)}>
                <span className="btn-l">
                  <Icono n="repetir" tam={18} /> Reintentar con la misma foto
                </span>
              </button>
            </p>
          )}
          <details className="mas-opc">
            <summary className="tag">¿Sin foto o sin IA? Armá la sesión a mano</summary>
            <button
              style={{width: '100%'}}
              onClick={() => {
                empezar(sesionManual5(), 'manual')
                setCorregir(true)
              }}
            >
              <span className="btn-l">
                <Icono n="lapiz" /> Sesión manual con mis 5 bloques
              </span>
              <small style={{display: 'block', fontWeight: 400}}>
                Movilidad · Warm up · EMOM 12 min · For time · Tabata. Solo escribís los ejercicios.
              </small>
            </button>
            <button className="ghost" style={{marginTop: 8}} onClick={() => empezar({bloques: []}, 'manual')}>
              Sesión en blanco
            </button>
          </details>
        </section>
      )
    }
    return (
      <>
        <section className="ent-hero">
          <span className="motivo-k">Entreno</span>
          <h2 className="motivo-t">¿Cómo empezás hoy?</h2>
          <p className="motivo-d">Foto de la pizarra, repetir la última o una plantilla. Una sola elección y a entrenar.</p>
        </section>
        <DiaDescanso />
        {msg.startsWith('Leyendo') && (
          <section aria-live="polite">
            <small className="tag">Foto de la pizarra · paso 3 de 5</small>
            <div className="p95-pasos" aria-hidden="true">
              {[1, 2, 3, 4, 5].map(n => <i key={n} className={n <= 3 ? 'on' : ''} />)}
            </div>
            <p style={{margin: 0}}>{msg} Detecto bloques, minutos y ejercicios; después revisás sin tipear.</p>
          </section>
        )}
        {ordenEntrada(ultimaEntrada).map(k => secciones[k])}
        <section aria-label="Descanso EMOM que se adapta">
          <div className="p95-fila" style={{cursor: 'default'}}>
            <span className="p95-fila-txt">
              <b>Descanso EMOM que se adapta <span className="p95-tag">NUEVO</span></b>
              <small>{emomAdaptable ? 'Activado: si se cierra el minuto sin marcar la serie, el reloj te espera sin perderla.' : 'Apagado: el EMOM pasa de serie al cerrar el minuto, como siempre.'}</small>
            </span>
            <Interruptor
              activado={emomAdaptable}
              etiqueta="Descanso EMOM que se adapta"
              onCambio={v => {
                setEmomAdaptable(v)
                try { localStorage.setItem('mv_descanso_emom', v ? '1' : '0') } catch {}
              }}
            />
          </div>
        </section>
        <Historial onRepetir={sesion => empezar(sesionDesdeUltima(sesion), 'repetir')} onCambio={() => { try { setS(JSON.parse(localStorage.getItem('mv_sesion') || 'null')) } catch {} }} />
        <section>
          <button className="enlace" style={{width: '100%'}} onClick={() => setBiblio({modo: 'gestion'})}>
            <span className="btn-l">
              <Icono n="libro" /> Biblioteca de ejercicios
            </span>
            <small style={{display: 'block', fontWeight: 400}}>Agregar ejercicios y cambiar nombres.</small>
          </button>
        </section>
      </>
    )
  }
  if (s.revisar) {
    const R = revisionLectura(s.bloques)
    return (
      <section>
        <small className="tag">Foto de la pizarra · paso 4 de 5 · revisás sin tipear</small>
        <div className="p95-pasos" aria-hidden="true">
          {[1, 2, 3, 4, 5].map(n => <i key={n} className={n <= 4 ? 'on' : ''} />)}
        </div>
        <h3>Revisá lo que leí</h3>
        {foto && (
          <>
            <img
              className={'foto' + (zoom ? ' grande' : '')}
              src={foto}
              alt="Foto de la pizarra"
              onClick={() => setZoom(!zoom)}
            />
            <small className="mu" style={{display: 'block'}}>
              Tocá la foto para {zoom ? 'achicarla' : 'ampliarla'} y compararla.
            </small>
          </>
        )}
        {R.vacia ? (
          <p role="status">No pude leer ejercicios en esa foto. Probá con otra foto o armá la sesión a mano.</p>
        ) : (
          <p className="mu">
            {R.bloques.length} {R.bloques.length === 1 ? 'bloque' : 'bloques'} · {R.nEjercicios}{' '}
            {R.nEjercicios === 1 ? 'ejercicio' : 'ejercicios'}
            {R.nDudas > 0 && ` · ${R.nDudas} con duda`}
            {R.nVideos > 0 && (
              <>
                {' · '}{R.nVideos} con <Icono n="video" tam={16} etiqueta="video" className="en-texto" />
              </>
            )}
          </p>
        )}
        {R.bloques.map((b, i) => (
          <div className="fila" key={i}>
            <b>
              {T[b.tipo] || b.tipo}
              {b.minutos ? ` · ${b.minutos} min` : ''}
            </b>
            {b.ejercicios.length ? (
              <ul className="lect">
                {b.ejercicios.map((e, j) => (
                  <li key={j} className={e.duda ? 'duda' : ''}>
                    {nombreEjercicio(e.texto)}
                    {e.video && <> <Icono n="video" tam={16} etiqueta="con video" className="en-texto" /></>}
                    {e.duda && <span> <Icono n="alerta" tam={16} className="en-texto" /> dudosa</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <small className="mu" style={{display: 'block'}}>
                Sin ejercicios leídos.
              </small>
            )}
            {b.ejercicios.map((e, j) =>
              e.duda ? (
                <div className="p95-duda" key={'duda-' + j}>
                  <p>
                    <Icono n="alerta" tam={16} className="en-texto" /> Lectura dudosa: «{e.texto}». Elegí con un
                    toque, sin tipear:
                  </p>
                  <div className="row">
                    <button type="button" onClick={() => save({...s, bloques: corregirDudosa(s.bloques, i, j, e.texto)})}>
                      Está bien así: {e.texto}
                    </button>
                    {opcionesDudosa(e.texto, nombresBiblio).map(nombre => (
                      <button
                        type="button"
                        className="ghost"
                        key={nombre}
                        onClick={() => save({...s, bloques: corregirDudosa(s.bloques, i, j, nombre)})}
                      >
                        Es «{nombre}»
                      </button>
                    ))}
                    <button type="button" className="ghost" onClick={() => save({...s, bloques: corregirDudosa(s.bloques, i, j, null)})}>
                      Quitar ejercicio
                    </button>
                  </div>
                </div>
              ) : null
            )}
          </div>
        ))}
        {msg && (
          <p role="status" style={{margin: '8px 0'}}>
            {msg}
          </p>
        )}
        {!R.vacia && (
          <button
            className="cta"
            style={{marginTop: 12}}
            onClick={() => {
              setMsg('')
              save({...sinRevisar(s), bloques: confirmarLectura(s.bloques)})
            }}
          >
            <Icono n="check" tam={16} className="en-texto" /> Paso 5: guardar y empezar a entrenar
          </button>
        )}
        <div className="row">
          {!R.vacia && (
            <button
              className="ghost"
              onClick={() => {
                setMsg('')
                setCorregir(true)
                save(sinRevisar(s))
              }}
            >
              Corregir
            </button>
          )}
          {R.vacia && <button onClick={() => save({bloques: []})}>Sesión manual</button>}
          {fx && (
            <button
              className="ghost"
              onClick={() => {
                save(null)
                run(fx)
              }}
            >
              <span className="btn-l">
              <Icono n="repetir" tam={18} /> Leer de nuevo
            </span>
            </button>
          )}
          <button className="ghost" onClick={() => save(null)}>
            Descartar
          </button>
        </div>
      </section>
    )
  }
  const igualBloque = async i => {
    const b = s.bloques[i],
      r = aplicarUltimas(b, await ultimasDeBloque(b))
    setSinReg(r.n ? null : i)
    if (r.n) up(i, {reg: r.reg})
  }
  const igualSesion = async () => {
    let n = 0
    const bs = []
    for (const b of s.bloques) {
      if (!pideCargas(b)) {
        bs.push(b)
        continue
      }
      const r = aplicarUltimas(b, await ultimasDeBloque(b))
      n += r.n
      bs.push(r.n ? {...b, reg: r.reg} : b)
    }
    if (n) save({...s, bloques: bs})
    setAviso(
      n
        ? `Completé ${n} ${n === 1 ? 'ejercicio' : 'ejercicios'} con tu última vez. Ajustá lo que cambió.`
        : 'No encontré registros anteriores de estos ejercicios.'
    )
  }
  const guardarRutina = async () => {
    try {
      const nueva = rutinaDesdeSesion(nomRutina, s.bloques),
        ya = await db.rutinas.where('clave').equals(nueva.clave).first()
      if (ya && !confirm(`Ya hay una plantilla «${ya.nombre}». ¿Reemplazarla con esta sesión?`)) return
      await db.rutinas.put(fusionarRutina(nueva, ya))
      setMsg(ya ? `Plantilla «${nueva.nombre}» actualizada.` : `Plantilla «${nueva.nombre}» guardada.`)
      setNomRutina('')
    } catch (err) {
      setMsg(err.message)
    }
  }
  const rs = rpeSugerido(s.bloques),
    hayCargas = s.bloques.some(b => pideCargas(b) && (b.ejercicios || []).some(x => x.trim()))
  return (
    <>
      {activo && mini && <BarraReloj onAbrir={() => setMini(false)} />}
      <EntrenoInstrumento s={s} save={save} />
      {hayCargas && (
        <section>
          <button style={{width: '100%'}} onClick={igualSesion}>
            <Icono n="check" tam={16} className="en-texto" /> Todo igual que la última vez
            <small style={{display: 'block', fontWeight: 400}}>Completa solo lo que falta; después ajustás lo que cambió.</small>
          </button>
          {aviso && (
            <p role="status" style={{margin: '8px 0 0'}}>
              {aviso}
            </p>
          )}
        </section>
      )}
      <div className="bchips" role="tablist" aria-label="Bloques de la sesión">
        {s.bloques.map((b, i) => (
          <button
            key={i}
            role="tab"
            className={'chip' + (!verTodo && i === Math.min(bq, s.bloques.length - 1) ? ' on' : '')}
            aria-selected={!verTodo && i === Math.min(bq, s.bloques.length - 1)}
            onClick={() => {
              setBq(i)
              setVerTodo(false)
            }}
          >
            {i + 1} · {etiquetaChip(b, T)}
          </button>
        ))}
        {s.bloques.length > 1 && (
          <button className="chip" onClick={() => setVerTodo(!verTodo)}>
            {verTodo ? 'Plegar' : 'Ver todo'}
          </button>
        )}
      </div>
      {s.bloques.map((b, i) => {
        const act = Math.min(bq, s.bloques.length - 1)
        if (!verTodo && i !== act) return null // los chips de arriba ya navegan los bloques
        const filas = (b.ejercicios || []).map(
          (e, j) =>
            e.trim() && <Fila key={j} t={e} tipo={b.tipo} v={b.reg?.[j]} set={r => up(i, {reg: {...b.reg, [j]: r}})} />
        )
        const hayEj = (b.ejercicios || []).some(x => x.trim())
        return (
          <section key={i}>
            <div className="row">
              <select value={b.tipo} onChange={e => up(i, e.target.value === 'libre' ? {tipo: 'libre', minutos: undefined} : {tipo: e.target.value})}>
                {Object.entries(T).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              {b.tipo !== 'libre' && (
                <input
                  type="number"
                  value={b.minutos || ''}
                  placeholder="min"
                  onChange={e => up(i, {minutos: +e.target.value})}
                />
              )}
              {CON_RELOJ.includes(b.tipo) && <button aria-label="Iniciar el reloj de este bloque" onClick={() => lanzar(b, i)}>
                  <Icono n="play" tam={18} />
                </button>}
            </div>
            <details open={corregir}>
              <summary className="tag">Editar ejercicios</summary>
              <textarea
                value={(b.ejercicios || []).join('\n')}
                onChange={e => up(i, {ejercicios: e.target.value.split('\n')})}
              />
            </details>
            <button className="ghost mini" style={{margin: '6px 0'}} onClick={() => setBiblio({modo: 'elegir', bloque: i})}>
              <span className="btn-l">
                <Icono n="libro" tam={18} /> Agregar de la biblioteca
              </span>
            </button>
            {(b.ejercicios || []).filter(x => x.trim()).length > 1 && (
              <details>
                <summary className="tag">Orden de comienzo{b.tipo === 'emom' ? ' (uno por minuto)' : ''}</summary>
                {(b.ejercicios || []).map(
                  (e, j) =>
                    e.trim() && (
                      <div className="lin" key={j}>
                        <span>
                          <b className="mono">{j + 1}</b> · {nombreEjercicio(e)}
                        </span>
                        <span className="row">
                          <button
                            className="ghost mini"
                            aria-label={`Subir ${e.replace(/[*?]/g, '').trim()}`}
                            disabled={j === 0}
                            onClick={() => { if (!puedeReordenar(b.tipo, !!activo)) return; const bs = s.bloques.map((x, k) => (k === i ? moverEjercicio(x, j, -1) : x)); save(registrarOrden({...s, bloques: bs}, i, bs[i].ejercicios)) }}
                          >
                            <Icono n="flecha-arriba" tam={18} />
                          </button>
                          <button
                            className="ghost mini"
                            aria-label={`Bajar ${e.replace(/[*?]/g, '').trim()}`}
                            disabled={j === (b.ejercicios || []).length - 1}
                            onClick={() => { if (!puedeReordenar(b.tipo, !!activo)) return; const bs = s.bloques.map((x, k) => (k === i ? moverEjercicio(x, j, 1) : x)); save(registrarOrden({...s, bloques: bs}, i, bs[i].ejercicios)) }}
                          >
                            <Icono n="flecha-abajo" tam={18} />
                          </button>
                        </span>
                      </div>
                    )
                )}
                <small className="mu">
                  {b.tipo === 'emom'
                    ? 'El reloj los va diciendo uno por minuto, en este orden; al llegar al último vuelve al primero. Cambialo antes de iniciar el reloj.'
                    : 'Lo que ya cargaste viaja con su ejercicio. Cambialo antes de iniciar el reloj.'}
                </small>
              </details>
            )}
            {pideCargas(b) ? (
              filas
            ) : (
              <>
                {b.tipo === 'libre' && (
                  <small className="mu" style={{display: 'block'}}>
                    Sin timer: hacelo a tu ritmo, sin cargas.
                  </small>
                )}
                <ul className="lect">
                  {(b.ejercicios || []).filter(x => x.trim()).map((e, j) => <li key={j}>{nombreEjercicio(e)}</li>)}
                </ul>
                {b.tipo === 'libre' && !hayEj && (
                  <p className="mu">A elección en el gimnasio.</p>
                )}
                {b.tipo === 'libre' && i < s.bloques.length - 1 && (
                  <button className="ghost" style={{width: '100%', marginTop: 8}} onClick={() => { setBq(i + 1); setVerTodo(false) }}>
                    Bloque hecho · seguir
                  </button>
                )}
                {resumenReloj(b) && (
                  <small className="mu" style={{display: 'block'}}>
                    <Icono n="reloj" tam={16} className="en-texto" /> {resumenReloj(b)} · tocá el botón de play para el reloj
                  </small>
                )}
                {hayEj && (
                  <details>
                    <summary className="tag">Anotar cargas (opcional)</summary>
                    {filas}
                  </details>
                )}
              </>
            )}
            {b.tipo === 'emom' && hayEj && (
              <small className="mu" style={{display: 'block'}}>
                <Icono n="reloj" tam={16} className="en-texto" /> {resumenReloj(b)} · los ejercicios rotan; el reloj dice cuál toca
              </small>
            )}
            {b.tipo === 'tabata' && hayEj && (
              <small className="mu" style={{display: 'block'}}>
                <Icono n="reloj" tam={16} className="en-texto" /> {resumenReloj(b)} · los ejercicios se alternan, uno por ronda
              </small>
            )}
            {pideCargas(b) && hayEj && (
              <div className="row">
                <button className="ghost mini" onClick={() => igualBloque(i)}>
                  <Icono n="check" tam={16} className="en-texto" /> Igual que la última
                </button>
                {sinReg === i && <small className="mu">Sin registros anteriores.</small>}
              </div>
            )}
            {['amrap', 'forTime'].includes(b.tipo) && (
              <div className="row">
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="rondas"
                  value={b.rondas ?? ''}
                  onChange={e => up(i, {rondas: e.target.value})}
                />
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="reps extra"
                  value={b.extra ?? ''}
                  onChange={e => up(i, {extra: e.target.value})}
                />
              </div>
            )}
            {b.tipo === 'forTime' && (
              <div className="row">
                <label className="campo">
                  tiempo (mm:ss)
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="mm:ss"
                    key={b.tiempo || 0}
                    defaultValue={b.tiempo ? mmss(b.tiempo) : ''}
                    onBlur={e => up(i, {tiempo: aSegundos(e.target.value)})}
                  />
                </label>
              </div>
            )}
            {b.tipo === 'emom' && (
              <div className="row">
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder="min completados"
                  value={b.minOk ?? ''}
                  onChange={e => up(i, {minOk: e.target.value})}
                />
              </div>
            )}
            {bloqueConVideo(b) && (
              <label className="row" style={{gap: 8}}>
                <input
                  type="checkbox"
                  checked={!!b.video}
                  onChange={e => up(i, {video: e.target.checked})}
                  style={{width: 24, height: 24}}
                />
                <span><Icono n="video" tam={16} className="en-texto" /> Video grabado (los ejercicios con * piden grabar en clase)</span>
              </label>
            )}
            <details>
              <summary className="tag">
                Más del bloque{b.rpe ? ` · RPE ${b.rpe}` : ''}
              </summary>
              <div className="row">
                <label className="campo">
                  RPE del bloque (1–10)
                  <input
                    type="number"
                    min="1"
                    max="10"
                    inputMode="numeric"
                    placeholder="opcional"
                    value={b.rpe ?? ''}
                    onChange={e => up(i, {rpe: e.target.value})}
                  />
                </label>
              </div>
              {b.tipo === 'emom' && (
                <div className="row">
                  <label className="campo">
                    cada (seg)
                    <input
                      type="number"
                      placeholder="60"
                      value={b.intervalo ?? ''}
                      onChange={e => up(i, {intervalo: e.target.value})}
                    />
                  </label>
                </div>
              )}
              {POR_EJERCICIO.includes(b.tipo) && (
                <div className="row">
                  <label className="campo">
                    segundos por ejercicio
                    <input
                      type="number"
                      inputMode="numeric"
                      placeholder="40"
                      value={b.trab ?? ''}
                      onChange={e => up(i, {trab: e.target.value})}
                    />
                  </label>
                  <label className="campo">
                    vueltas
                    <input
                      type="number"
                      inputMode="numeric"
                      placeholder="2"
                      value={b.vueltas ?? ''}
                      onChange={e => up(i, {vueltas: e.target.value})}
                    />
                  </label>
                  <label className="campo">
                    cambio (seg)
                    <input
                      type="number"
                      inputMode="numeric"
                      placeholder="0"
                      value={b.desc ?? ''}
                      onChange={e => up(i, {desc: e.target.value})}
                    />
                  </label>
                </div>
              )}
              {b.tipo === 'tabata' && (
                <div className="row">
                  <label className="campo">
                    trabajo (seg)
                    <input
                      type="number"
                      placeholder="20"
                      value={b.trab ?? ''}
                      onChange={e => up(i, {trab: e.target.value})}
                    />
                  </label>
                  <label className="campo">
                    descanso (seg)
                    <input
                      type="number"
                      placeholder="10"
                      value={b.desc ?? ''}
                      onChange={e => up(i, {desc: e.target.value})}
                    />
                  </label>
                  <label className="campo">
                    rondas
                    <input
                      type="number"
                      placeholder="8"
                      value={b.rond ?? ''}
                      onChange={e => up(i, {rond: e.target.value})}
                    />
                  </label>
                </div>
              )}
            </details>
            {!verTodo && i < s.bloques.length - 1 && (
              <button
                style={{width: '100%', marginTop: 8}}
                onClick={() => {
                  setBq(i + 1)
                  window.scrollTo({top: 0, behavior: 'smooth'})
                }}
              >
                Siguiente bloque ›
              </button>
            )}
          </section>
        )
      })}
      <button
        className="ghost"
        onClick={() => {
          save({...s, bloques: [...s.bloques, {tipo: 'amrap', minutos: 10, ejercicios: []}]})
          setBq(s.bloques.length)
          setVerTodo(false)
        }}
      >
        + Bloque
      </button>
      <section style={{marginTop: 12}}>
        <h3>RPE de la sesión: {rpe}/10</h3>
        <input type="range" min="1" max="10" value={rpe} onChange={e => setRpe(+e.target.value)} />
        {rs !== null && rs !== rpe && (
          <div className="row">
            <small className="mu">Según el RPE de tus bloques: {rs}/10.</small>
            <button className="ghost mini" onClick={() => setRpe(rs)}>
              Usar {rs}
            </button>
          </div>
        )}
        <details>
          <summary className="tag">Guardar como plantilla</summary>
          <div className="row">
            <input
              type="text"
              placeholder="nombre (ej. Lunes fuerza)"
              maxLength={60}
              value={nomRutina}
              onChange={e => setNomRutina(e.target.value)}
              style={{flex: 1, minWidth: 160}}
            />
            <button className="ghost" onClick={guardarRutina}>
              Guardar
            </button>
          </div>
          <small className="mu">Guarda los bloques y ejercicios, sin pesos ni repeticiones.</small>
        </details>
        {msg && (
          <p role="status" style={{margin: '8px 0'}}>
            {msg}
          </p>
        )}
        <div className="row">
          <button className="pri" onClick={fin}>Terminar y guardar</button>
          <button className="ghost" onClick={() => save(null)}>
            Descartar
          </button>
        </div>
      </section>
    </>
  )
}
