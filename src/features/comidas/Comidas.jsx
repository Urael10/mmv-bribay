import {useState, useEffect, useMemo, useRef} from 'react'
import FilaComidaItem from './FilaComidaItem'
import SeccionMisAlimentos from './SeccionMisAlimentos'
import {sentir} from '../../services/feedback'
import {db, hoy, cfg, sembrar} from '../../data/db'
import {pedirIA} from '../../services/ia'
import {chica} from '../../services/img'
import {avisoIA} from '../../domain/avisoIA'
import NavFecha from '../../ui/NavFecha'
import CanalSegmentado from '../../ui/CanalSegmentado'
import {cabeceraComida, limitarPorcion, TOPE_PORCION_G, DESHACER_MS} from '../../domain/instrumento'
import './comidas-instrumento.css'
import Icono from '../../ui/Icono'
import Interruptor from '../../ui/Interruptor'
import {porcionParaAtajo, porcionDesdeAtajos, atajosPorTab} from '../../domain/propuesta95'
import {repartoMacros} from '../../domain/variacion'
import {sumaDias} from '../../domain/stats'
import {
  buscarOFF,
  buscarCodigoOFF,
  esCodigo,
  soloDigitos,
  ATRIBUCION,
  FUENTE
} from '../../services/off'
import {crearDetector, iniciarLectura, mensajeCamara, mensajePausa, canonico} from '../../services/escaner'
import {
  MULTIPLOS,
  gramosPorcion,
  multiploActual,
  sugeridos,
  itemDeSugerido,
  conPorcion,
  porcionDe,
  plantillaDesdeItems,
  itemsDePlantilla,
  comidasParecidas,
  itemsDeComida,
  itemRapido,
  atajosRecientes,
  usoDeAlimentos,
  listarAlimentos,
  FILTROS_ALIMENTOS,
  MIN_FRECUENTE
} from '../../domain/registro'
import {
  MOMENTOS,
  momentoPorHora,
  buscar,
  emparejar,
  itemDesde,
  recalcular,
  cerrar,
  totales,
  coherente,
  itemsDesdeEscaneo,
  alimentoDesdeEtiqueta,
  validarAlimento,
  claveAl,
  fmt,
  n0,
  gramos
} from '../../domain/alimentos'

const P_PLATO =
  'Sos nutricionista. Mirá la foto de una comida y devolvé SOLO JSON: {"alimentos":[{"nombre":"","gramos":0,"kcal100":0,"p100":0,"c100":0,"g100":0,"confianza":"alta|media|baja"}],"nota":""}. Un ítem por cada alimento que se ve. Nombres en español rioplatense, simples y genéricos (ej "arroz blanco cocido", "pechuga de pollo grillada", "tomate"). "gramos" = peso estimado de lo que se ve en el plato, ya cocido o preparado (líquidos: 1 ml = 1 g). kcal100, p100, c100 y g100 = calorías, proteínas, carbohidratos y grasas por cada 100 g de ese alimento. NO sumes totales. Si no hay comida en la foto devolvé {"alimentos":[]}. Si dudás del alimento o de la cantidad, poné confianza "baja".'
const P_ETIQ =
  'Leé la tabla de información nutricional de la foto y devolvé SOLO JSON: {"nombre":"","base_g":100,"kcal":0,"p":0,"c":0,"g":0,"porcion_g":0}. "nombre" = nombre del producto (vacío si no se ve). "base_g" = gramos (o ml) a los que se refieren los valores que copiás; si hay una columna "por 100 g" o "por 100 ml" usá esa y base_g=100. kcal = calorías (kcal, no kJ), p = proteínas, c = carbohidratos totales, g = grasas totales, todo en gramos. "porcion_g" = tamaño de la porción en gramos si la etiqueta lo indica, si no 0. Si un valor no se ve, poné 0.'
const horaAhora = () => new Date().toTimeString().slice(0, 5)
const fFecha = f => f.split('-').reverse().join('/').slice(0, 5)

async function leer(file, prompt, prog, fn) {
  const d = await chica(file)
  const cuerpo = JSON.stringify({
    contents: [{parts: [{text: prompt}, {inline_data: {mime_type: 'image/jpeg', data: d}}]}],
    generationConfig: {responseMimeType: 'application/json'}
  })
  const r = await pedirIA({
    modelos: [cfg('modelo', 'gemini-3.8-flash'), 'gemini-flash-latest'],
    key: cfg('key'),
    cuerpo,
    prog,
    alt: 'cargá la comida a mano desde tu base'
  })
  await db.uso.add({fecha: hoy(), fn})
  return r
}
// Macronutrientes con nombre corto que entra en una columna de celular («Carbos», no «Carbohidratos»).
// `compacto` = una línea de texto para filas; si no, columnas con mini-barra (la barra muestra el reparto por
// gramos entre proteína, carbohidratos y grasas). `sinProteina` deja afuera la proteína cuando ya se muestra
// aparte con su meta (así no aparece dos veces en el diario).
const MACROS = [
  ['Proteína', 'Prot.', 'p', '--m-p'],
  ['Carbos', 'Carb.', 'c', '--m-c'],
  ['Grasas', 'Gras.', 'gr', '--m-g']
]
const Macros = ({t, compacto, sinProteina}) => {
  if (compacto)
    return (
      <small className="mu">
        {MACROS.map(([, corto, k]) => `${corto} ${fmt(t[k])} g`).join(' · ')}
      </small>
    )
  const rp = repartoMacros(t),
    lista = sinProteina ? MACROS.filter(m => m[2] !== 'p') : MACROS
  return (
    <div className={'macros' + (lista.length === 2 ? ' dos' : '')} role="group" aria-label="Macronutrientes">
      {lista.map(([largo, , k, col]) => (
        <div className="macro" key={k}>
          <span className="macro-n">{largo}</span>
          <b className="mono macro-v">{fmt(t[k])} g</b>
          <span className="macro-bar" aria-hidden="true">
            <i style={{width: rp[k] + '%', background: `var(${col})`}} />
          </span>
        </div>
      ))}
    </div>
  )
}

function Borrador({b, setB, base, fecha, guardar, cancelar, guardarEnBase, guardarPlantilla}) {
  const set = (i, f) => setB({...b, items: b.items.map((x, j) => (j === i ? f(x) : x))})
  const quitar = i => setB({...b, items: b.items.filter((_, j) => j !== i)})
  const rematch = i => {
    const it = b.items[i]
    if (!(it.origen === 'ia' || (it.libre && !it.b.kcal100))) return
    const m = emparejar(base, it.nombre)
    if (m)
      set(i, x => ({...itemDesde(m, x.g, 'base', {leido: x.leido}), porcion: m.porcion || x.g}))
  }
  const T = totales(b.items.map(cerrar))
  return (
    <section>
      <h3>
        {b.id ? 'Editar comida' : 'Tu comida'} · {fFecha(fecha)}
      </h3>
      {b.nota && (
        <small className="mu" style={{display: 'block', marginBottom: 6}}>
          Nota de la IA: {b.nota}
        </small>
      )}
      {b.fuente === 'plato' && (
        <small className="mu" style={{display: 'block', marginBottom: 6}}>
          La IA estima alimentos y gramos a ojo: revisá cada línea, sobre todo los gramos.
        </small>
      )}
      <div className="row" style={{marginBottom: 6}}>
        <select
          aria-label="Momento"
          value={b.momento}
          onChange={e => setB({...b, momento: e.target.value})}
        >
          {MOMENTOS.map(m => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </div>
      {!b.items.length && <p className="mu">Elegí un alimento de arriba para empezar.</p>}
      {b.items.map((it, i) => {
        const por = porcionDe(it, base),
          act = multiploActual(it.g, por),
          al = it.alimentoId != null ? base.find(a => a.id === it.alimentoId) : null
        return (
          <div className="fila" key={i}>
            <input
              style={{width: '100%'}}
              value={it.nombre}
              placeholder="Nombre del alimento"
              onChange={e => set(i, x => ({...x, nombre: e.target.value}))}
              onBlur={() => rematch(i)}
            />
            {it.leido && it.leido.toLowerCase() !== it.nombre.toLowerCase() && (
              <small className="mu" style={{display: 'block'}}>
                La IA leyó: “{it.leido}”
              </small>
            )}
            <div className="row">
              <input
                type="number"
                inputMode="decimal"
                step="any"
                placeholder="g"
                aria-label="Gramos"
                value={it.g ?? ''}
                max={TOPE_PORCION_G}
                onChange={e => set(i, x => recalcular(x, limitarPorcion(e.target.value)))}
              />
              <span className="mu">g</span>
              <b className="mono">{it.kcal} kcal</b>
              <button className="ghost mini" aria-label="Quitar" onClick={() => quitar(i)}>
                <Icono n="cerrar" tam={18} />
              </button>
            </div>
            <div
              className="row"
              style={{marginTop: 6}}
              role="group"
              aria-label={`Porción de ${it.nombre || 'alimento'}`}
            >
              {MULTIPLOS.map(([m, l]) => (
                <button
                  key={m}
                  className={'chip' + (act === m ? ' on' : '')}
                  aria-pressed={act === m}
                  title={gramosPorcion(por, m) + ' g'}
                  onClick={() => set(i, x => recalcular(x, limitarPorcion(gramosPorcion(por, m))))}
                >
                  {l}
                </button>
              ))}
              <small className="mu">× porción de {fmt(por)} g · tope {TOPE_PORCION_G} g</small>
            </div>
            <Macros t={it} compacto />
            {it.origen === 'base' && (
              <small className="tag" style={{display: 'block'}}>
                <Icono n="check" tam={16} className="en-texto" /> valores de tu base
              </small>
            )}
            {al?.fuente && (
              <small className="warn">
                <Icono n="web" tam={16} className="en-texto" /> {al.fuente}: datos de la comunidad, revisalos si algo no te cierra
              </small>
            )}
            {it.origen === 'ia' && (
              <small className="warn">
                ≈ valores estimados por la IA{it.confianza === 'baja' ? ' (poca confianza)' : ''}:
                revisalos
              </small>
            )}
            {it.origen === 'manual' && (
              <small className="mu" style={{display: 'block'}}>
                <Icono n="lapiz" tam={16} className="en-texto" /> valores cargados por vos
              </small>
            )}
            {!coherente(it.b) && (
              <small className="warn">
                <Icono n="alerta" tam={16} className="en-texto" /> Las calorías no cuadran con los macros (4·P + 4·C + 9·G): revisá los valores.
              </small>
            )}
            <details open={!!it.libre}>
              <summary className="tag">Valores por 100 g</summary>
              <div className="row">
                {[
                  ['kcal100', 'kcal'],
                  ['p100', 'prot'],
                  ['c100', 'carb'],
                  ['g100', 'grasa']
                ].map(([k, l]) => (
                  <input
                    key={k}
                    type="number"
                    inputMode="decimal"
                    step="any"
                    placeholder={l}
                    aria-label={l + ' por 100 g'}
                    value={it.b[k] ?? ''}
                    onChange={e =>
                      set(i, x => ({
                        ...recalcular({...x, b: {...x.b, [k]: e.target.value}}, x.g),
                        origen: 'manual'
                      }))
                    }
                  />
                ))}
              </div>
            </details>
            {it.origen !== 'base' && (
              <button
                className="ghost mini"
                style={{marginTop: 6}}
                onClick={() => guardarEnBase(i)}
              >
                <Icono n="mas" tam={16} className="en-texto" /> Guardar en mi base
              </button>
            )}
          </div>
        )
      })}
      <div className="lin" style={{marginTop: 10}}>
        <b>Total</b>
        <b className="mono">{T.kcal} kcal</b>
      </div>
      <Macros t={T} />
      <div className="row" style={{marginTop: 10}}>
        {b.items.length > 0 && (
          <button className="ghost" onClick={() => guardarPlantilla(b.items, b.momento)}>
            <Icono n="estrella" tam={16} className="en-texto" /> Guardar como habitual
          </button>
        )}
        <button className="ghost" onClick={cancelar}>
          Cancelar
        </button>
      </div>
    </section>
  )
}

// Escáner de códigos de barras: abre la cámara trasera y avisa apenas lee un código válido.
function Escaner({alLeer, cerrar}) {
  const ref = useRef(null),
    [msg, setMsg] = useState('Abriendo la cámara…'),
    [err, setErr] = useState(null)
  useEffect(() => {
    let vivo = true,
      flujo = null,
      parar = null
    // Entrega 43: al salir de la app se libera la cámara y se avisa (ver mensajePausa)
    const alVisibilidad = () => {
      const m = mensajePausa(document.visibilityState)
      if (!m || !vivo) return
      parar?.()
      parar = null
      flujo?.getTracks().forEach(t => t.stop())
      flujo = null
      setErr(m)
    }
    document.addEventListener('visibilitychange', alVisibilidad)
    ;(async () => {
      try {
        const detector = await crearDetector()
        if (!navigator.mediaDevices?.getUserMedia)
          throw new Error(
            'Este navegador no permite usar la cámara. Tipeá el número en el buscador.'
          )
        flujo = await navigator.mediaDevices.getUserMedia({
          video: {facingMode: {ideal: 'environment'}},
          audio: false
        })
        if (!vivo) {
          flujo.getTracks().forEach(t => t.stop())
          return
        }
        const v = ref.current
        v.srcObject = flujo
        await v.play().catch(() => {})
        setMsg('Apuntá al código de barras del envase (con buena luz y sin mover).')
        parar = iniciarLectura({
          detector,
          video: v,
          alLeer: c => {
            if (vivo) alLeer(c)
          }
        })
      } catch (e) {
        if (vivo) setErr(mensajeCamara(e))
      }
    })()
    return () => {
      vivo = false
      document.removeEventListener('visibilitychange', alVisibilidad)
      parar?.()
      flujo?.getTracks().forEach(t => t.stop())
    }
  }, [])
  return (
    <div style={{marginTop: 8}}>
      {err ? (
        <p className="warn">{err}</p>
      ) : (
        <>
          <video
            ref={ref}
            playsInline
            muted
            style={{
              width: '100%',
              maxHeight: 260,
              borderRadius: 12,
              background: 'var(--scrim)',
              objectFit: 'cover'
            }}
          />
          <small className="mu" style={{display: 'block', marginTop: 4}}>
            {msg}
          </small>
        </>
      )}
      <div className="row" style={{marginTop: 6}}>
        <button className="ghost mini" onClick={cerrar}>
          Cerrar cámara
        </button>
      </div>
    </div>
  )
}

// Una sola entrada para agregar: buscador (con código de barras), cámara, recientes, comidas guardadas y respaldo web.
function Agregar({base, atajos, plant, usarComida, agregar, libre, nuevo, usarPlantilla, usarWeb, foto, porcionAprende, onPorcionAprende}) {
  const [rap, setRap] = useState({nombre: '', kcal: '', p: ''}),
    [rapErr, setRapErr] = useState(''),
    [q, setQ] = useState(''),
    [cam, setCam] = useState(false),
    [web, setWeb] = useState(null),
    [esc, setEsc] = useState(false),
    [verMas, setVerMas] = useState(false),
    [tab, setTab] = useState('recientes')
  const cod = esCodigo(q),
    texto = q.trim()
  const res = useMemo(() => {
    if (!texto) return []
    const l = cod ? base.find(a => a.fuenteId === soloDigitos(q)) : null
    return l ? [l] : buscar(base, q, 6)
  }, [q, base])
  const limpiar = () => {
    setQ('')
    setWeb(null)
  }
  const buscarWeb = async codigo => {
    const porCodigo = typeof codigo === 'string' ? codigo : null
    setWeb({estado: 'cargando'})
    try {
      setWeb({
        estado: 'ok',
        ...(porCodigo || cod
          ? {items: [await buscarCodigoOFF(porCodigo || q)], descartados: 0}
          : await buscarOFF(q))
      })
    } catch (e) {
      setWeb({estado: 'error', msg: e.message})
    }
  }
  // Código leído con la cámara: si ya está en tu base se muestra; si no, se consulta la web una vez.
  const alLeerCodigo = c => {
    c = canonico(c)
    setEsc(false)
    setQ(c)
    setWeb(null)
    if (!base.some(a => a.fuenteId === c)) buscarWeb(c)
  }
  const elegir = a => {
    const g = porcionDesdeAtajos(atajos, a, porcionAprende)
    agregar(conPorcion(itemDesde(a, g, 'base'), g))
    limpiar()
  }
  return (
    <section>
      <h3><Icono n="mas" tam={16} className="en-texto" /> Agregar</h3>
      <div className="row">
        <input
          className="fx"
          type="search"
          inputMode="search"
          enterKeyHint="search"
          aria-label="Buscar alimento"
          placeholder="Buscar…"
          value={q}
          onChange={e => {
            setQ(e.target.value)
            setWeb(null)
          }}
          onKeyDown={e => {
            if (e.key === 'Enter' && texto && !res.length) buscarWeb()
          }}
        />
        <button
          className={esc ? 'sel' : ''}
          aria-label="Escanear código de barras con la cámara"
          aria-expanded={esc}
          onClick={() => {
            setEsc(!esc)
            setCam(false)
          }}
        >
          <svg className="ico" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
            <g fill="currentColor">
              <rect x="3" y="5" width="2" height="14" rx=".4" />
              <rect x="6.5" y="5" width="1" height="14" rx=".3" />
              <rect x="9" y="5" width="3" height="14" rx=".4" />
              <rect x="13.5" y="5" width="1" height="14" rx=".3" />
              <rect x="16" y="5" width="1.5" height="14" rx=".3" />
              <rect x="19" y="5" width="2" height="14" rx=".4" />
            </g>
          </svg>
        </button>
        <button
          className={cam ? 'sel' : ''}
          aria-label="Cámara: foto del plato o de una etiqueta"
          aria-expanded={cam}
          onClick={() => {
            setCam(!cam)
            setEsc(false)
          }}
        >
          <Icono n="camara" />
        </button>
      </div>
      {esc && <Escaner alLeer={alLeerCodigo} cerrar={() => setEsc(false)} />}
      {cam && (
        <div style={{marginTop: 8}}>
          <div className="row">
            {foto('plato', <><Icono n="plato" tam={18} className="en-texto" /> Foto del plato</>)}
            {foto('etiqueta', <><Icono n="etiqueta" tam={18} className="en-texto" /> Foto de etiqueta</>, true)}
          </div>
          <small className="mu" style={{display: 'block', marginTop: 6}}>
            {avisoIA('comida')}
          </small>
        </div>
      )}
      {!texto && (
        <>
          <div className="p95-tabs" role="tablist" aria-label="Atajos para agregar">
            {[['recientes', 'Recientes'], ['frecuentes', 'Frecuentes'], ['mis', 'Mis alimentos']].map(([k, n]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k}
                className={'chip' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>
                {n}
              </button>
            ))}
          </div>
          <div className="p95-fila" style={{cursor: 'default'}}>
            <span className="p95-fila-txt">
              <b>Porción que aprende <span className="p95-tag">NUEVO</span></b>
              <small>{porcionAprende ? 'Activada: propone tu porción habitual del historial, editable antes de guardar.' : 'Apagada: propone la porción guardada en tu base.'}</small>
            </span>
            <Interruptor activado={porcionAprende} etiqueta="Porción que aprende del historial" onCambio={onPorcionAprende} />
          </div>
          {tab === 'mis' && plant.length > 0 && (
            <div style={{marginTop: 10}}>
              <small className="tag"><Icono n="estrella" tam={16} className="en-texto" /> Comidas guardadas</small>
              <div className="row" style={{marginTop: 4}}>
                {plant.slice(0, 6).map(p => (
                  <button key={p.id} className="chip" onClick={() => usarPlantilla(p)}>
                    {p.nombre}
                  </button>
                ))}
              </div>
            </div>
          )}
          <details style={{marginTop: 10}}>
            <summary className="tag"><Icono n="rayo" tam={16} className="en-texto" /> Estimar rápido (solo calorías y proteína)</summary>
            <div className="row" style={{marginTop: 6}}>
              <input
                style={{flex: 1, minWidth: 140}}
                type="text"
                maxLength={60}
                aria-label="Nombre (opcional)"
                placeholder="nombre (opcional)"
                value={rap.nombre}
                onChange={e => setRap({...rap, nombre: e.target.value})}
              />
              <input
                type="number"
                inputMode="decimal"
                aria-label="Calorías estimadas"
                placeholder="kcal"
                value={rap.kcal}
                onChange={e => setRap({...rap, kcal: e.target.value})}
              />
              <input
                type="number"
                inputMode="decimal"
                aria-label="Proteína estimada en gramos"
                placeholder="prot. g"
                value={rap.p}
                onChange={e => setRap({...rap, p: e.target.value})}
              />
              <button
                className="ghost"
                onClick={() => {
                  try {
                    agregar(itemRapido(rap))
                    setRap({nombre: '', kcal: '', p: ''})
                    setRapErr('')
                  } catch (e) {
                    setRapErr(e.message)
                  }
                }}
              >
                Agregar
              </button>
            </div>
            {rapErr && <small className="warn">{rapErr}</small>}
            <small className="mu" style={{display: 'block', marginTop: 4}}>
              Es una estimación, no un dato medido: se guarda como «estimado» y no crea ningún alimento en tu base.
            </small>
          </details>
          {tab !== 'mis' && atajos.length > 0 && (
            <div style={{marginTop: 10}}>
              <small className="tag">{tab === 'recientes' ? 'Recientes' : 'Frecuentes'} · 1 toque y se suma</small>
              <div className="atajos">
                {atajosPorTab(atajos, tab).slice(0, verMas ? atajos.length : 3).map(a => (
                  <button
                    key={a.k}
                    className="atajo"
                    onClick={() =>
                      a.tipo === 'comida'
                        ? usarComida(a.origen.comida)
                        : agregar(itemDeSugerido({...a.origen, g: porcionParaAtajo(a.origen, base, porcionAprende)}, base))
                    }
                  >
                    <span className="atajo-n">
                      {a.nombre}
                      {a.tipo === 'comida' && <small className="mu"> · comida de {a.alimentos}</small>}
                    </span>
                    <small className="mono atajo-v">
                      {a.tipo === 'alimento'
                        ? `${porcionParaAtajo(a.origen, base, porcionAprende)} g${porcionAprende ? ' · tu habitual' : ''}`
                        : `${a.kcal} kcal · ${a.g} g`}
                    </small>
                  </button>
                ))}
              </div>
              {atajos.length > 3 && (
                <button className="enlace" aria-expanded={verMas} onClick={() => setVerMas(v => !v)}>
                  {verMas ? 'Ver menos' : `Ver más (${atajos.length - 3})`}
                </button>
              )}
            </div>
          )}
          {tab === 'mis' && !plant.length && (
            <p className="mu" style={{marginBottom: 0}}>
              Todavía no guardaste comidas. Guardá una desde el borrador y aparece acá en 1 toque; tu base
              completa está en «Mis alimentos» arriba.
            </p>
          )}
          {!atajos.length && !plant.length && (
            <p className="mu" style={{marginBottom: 0}}>
              Buscá un alimento, escaneá o escribí un código de barras, o sacá una foto. Lo que más
              cargues va a aparecer acá como atajo.
            </p>
          )}
        </>
      )}
      {texto && (
        <>
          {res.map(a => (
            <button key={a.id} className="ghost sug" onClick={() => elegir(a)}>
              <span>
                {a.fuente ? <><Icono n="web" tam={16} etiqueta="copiado de la web" className="en-texto" /> </> : null}
                {a.nombre}
              </span>
              <small className="mu">
                {a.kcal100} kcal/100 g · {porcionDesdeAtajos(atajos, a, porcionAprende)} g{porcionAprende && porcionDesdeAtajos(atajos, a, true) !== (a.porcion || 100) ? ' · tu habitual' : ''}
              </small>
            </button>
          ))}
          <div className="row" style={{marginTop: 8}}>
            {!(cod && res.length) && (
              <button
                className="ghost mini"
                disabled={web?.estado === 'cargando'}
                onClick={() => buscarWeb()}
              >
                <Icono n="web" tam={16} className="en-texto" /> {cod ? 'Buscar el código en la web' : 'Buscar en la web'}
              </button>
            )}
            <button
              className="ghost mini"
              onClick={() => {
                libre()
                limpiar()
              }}
            >
              <Icono n="mas" tam={16} className="en-texto" /> Libre
            </button>
            <button
              className="ghost mini"
              onClick={() => {
                nuevo(texto)
                limpiar()
              }}
            >
              Crear alimento
            </button>
          </div>
          {!res.length && !web && (
            <small className="mu" style={{display: 'block', marginTop: 6}}>
              No está en tu base. Probá en la web, cargalo libre o creá el alimento.
            </small>
          )}
          {web?.estado === 'cargando' && (
            <small className="mu" style={{display: 'block', marginTop: 6}}>
              Buscando en Open Food Facts…
            </small>
          )}
          {web?.estado === 'error' && (
            <div>
              <p className="warn">No pude buscar en la web. {web.msg} Tu base sigue andando sin conexión.</p>
              <button className="ghost mini" onClick={() => buscarWeb()}>Reintentar</button>
            </div>
          )}
          {web?.estado === 'ok' && (
            <div style={{marginTop: 6}}>
              {!web.items.length && <small className="mu">No encontré resultados en la web.</small>}
              {web.items.map((r, i) => (
                <div key={r.alimento.fuenteId || i}>
                  <button
                    className="ghost sug"
                    onClick={async () => {
                      await usarWeb(r)
                      limpiar()
                    }}
                  >
                    <span><Icono n="web" tam={16} className="en-texto" /> {r.alimento.nombre}</span>{' '}
                    <small className="mu">
                      {r.alimento.kcal100} kcal · Prot. {r.alimento.p100} · Carb. {r.alimento.c100} · Gras.{' '}
                      {r.alimento.g100} /100 g
                    </small>
                  </button>
                  {r.avisos.map((a, j) => (
                    <small key={j} className="warn">
                      <Icono n="alerta" tam={16} className="en-texto" /> {a}
                    </small>
                  ))}
                </div>
              ))}
              {web.descartados > 0 && (
                <small className="mu" style={{display: 'block'}}>
                  {web.descartados} resultado{web.descartados === 1 ? '' : 's'} sin datos
                  nutricionales válidos descartado{web.descartados === 1 ? '' : 's'}.
                </small>
              )}
              {web.items.length > 0 && (
                <small className="mu" style={{display: 'block', marginTop: 4}}>
                  Al elegir uno se copia a tu base (después funciona sin conexión y lo podés
                  corregir). {ATRIBUCION}
                </small>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}

function FormAlimento({f, setF, guardar, borrar, cancelar}) {
  const c = (k, l, t = 'number') => (
    <label className="campo">
      <small className="mu">{l}</small>
      <input
        type={t}
        inputMode={t === 'number' ? 'decimal' : undefined}
        step="any"
        value={f[k] ?? ''}
        onChange={e => setF({...f, [k]: e.target.value})}
      />
    </label>
  )
  return (
    <section>
      <h3>
        {f.id ? 'Editar alimento' : 'Nuevo alimento'}
        {f.origen === 'etiqueta' && !f.id ? ' (leído de la etiqueta: revisalo)' : ''}
      </h3>
      {f.fuente && (
        <small className="warn" style={{display: 'block', marginBottom: 6}}>
          <Icono n="web" tam={16} className="en-texto" /> {f.fuente}
          {f.fuenteId ? (
            <>
              {' '}
              · código{' '}
              <a
                href={'https://world.openfoodfacts.org/product/' + f.fuenteId}
                target="_blank"
                rel="noopener noreferrer"
              >
                {f.fuenteId}
              </a>
            </>
          ) : null}
          . Datos de la comunidad: corregí lo que no cuadre.
        </small>
      )}
      {f.fuenteId && !f.fuente && (
        <small className="mu" style={{display: 'block', marginBottom: 6}}>
          Código {f.fuenteId}: se guarda con el alimento, así la próxima vez que lo escanees sale
          de tu base.
        </small>
      )}
      {c('nombre', 'Nombre', 'text')}
      <div className="row">
        {c('kcal100', 'kcal / 100 g')}
        {c('p100', 'Proteínas g')}
        {c('c100', 'Carbohidratos g')}
        {c('g100', 'Grasas g')}
        {c('porcion', 'Porción habitual g')}
      </div>
      {!coherente(f) && (
        <small className="warn">
          <Icono n="alerta" tam={16} className="en-texto" /> Las calorías no cuadran con los macros: revisá los valores.
        </small>
      )}
      <div className="row" style={{marginTop: 10}}>
        <button className="pri" onClick={guardar}>
          {f.alAgregar && !f.id ? 'Guardar y agregar' : 'Guardar'}
        </button>
        <button className="ghost" onClick={cancelar}>
          Cancelar
        </button>
        {f.id && (
          <button className="ghost" onClick={borrar}>
            Borrar
          </button>
        )}
      </div>
    </section>
  )
}

const nuevoBor = () => ({
  momento: momentoPorHora(new Date().getHours()),
  items: [],
  fuente: 'manual'
})

export default function Comidas() {
  const [vista, setVista] = useState('diario'),
    [fecha, setFecha] = useState(hoy()),
    [cs, setCs] = useState([]),
    [base, setBase] = useState([]),
    [bor, setBor] = useState(null),
    [form, setForm] = useState(null),
    [msg, setMsg] = useState(''),
    [fx, setFx] = useState(null),
    [ocupado, setOcupado] = useState(false),
    [bq, setBq] = useState('')
  const [enLinea, setEnLinea] = useState(() => navigator.onLine !== false),
    [deshacer, setDeshacer] = useState(null),
    [porcionAprende, setPorcionAprende] = useState(() => cfg('porcion_aprende') !== '0')
  const deshacerTimer = useRef(null)
  useEffect(() => {
    const on = () => setEnLinea(true), off = () => setEnLinea(false)
    addEventListener('online', on); addEventListener('offline', off)
    return () => { removeEventListener('online', on); removeEventListener('offline', off); clearTimeout(deshacerTimer.current) }
  }, [])
  const [plant, setPlant] = useState([]),
    [hist, setHist] = useState([])
  const cargarBase = () =>
    db.alimentos
      .toArray()
      .then(a => setBase(a.sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'))))
  const cargarDia = () =>
    db.comidas
      .where('fecha')
      .equals(fecha)
      .toArray()
      .then(a => setCs(a.sort((x, y) => (x.hora || '').localeCompare(y.hora || ''))))
  const cargarPlant = () =>
    db.plantillas
      .toArray()
      .then(a =>
        setPlant(
          a.sort((x, y) => (y.usos || 0) - (x.usos || 0) || x.nombre.localeCompare(y.nombre, 'es'))
        )
      )
  const cargarHist = () =>
    db.comidas.where('fecha').aboveOrEqual(sumaDias(hoy(), -90)).toArray().then(setHist)
  useEffect(() => {
    sembrar()
      .catch(err => {
        console.warn('No se pudo sembrar alimentos iniciales:', err)
        setMsg('No pude cargar los alimentos iniciales. Probá de nuevo.')
      })
      .then(() => cargarBase())
      .catch(err => {
        console.warn('No pude cargar tu base de alimentos:', err)
        setMsg(prev =>
          prev
            ? `${prev} Tampoco pude cargar tu base de alimentos.`
            : 'No pude cargar tu base de alimentos. Probá de nuevo.'
        )
      })
    cargarPlant()
    cargarHist()
  }, [])
  useEffect(() => {
    cargarDia()
  }, [fecha])
  const meta = +cfg('metakcal', 2200) || 2200,
    tot = totales(cs.flatMap(c => c.items || [])),
    esHoy = fecha === hoy()
  const momentoAct = bor?.momento || momentoPorHora(new Date().getHours())
  const atajos = useMemo(
    () =>
      atajosRecientes(
        sugeridos(hist, momentoAct, {hoy: hoy(), n: 8}),
        comidasParecidas(hist, momentoAct, {hoy: hoy(), n: 5}),
        base,
        {n: 8}
      ),
    [hist, momentoAct, base]
  )
  const porcionBase = it => base.find(a => a.id === it.alimentoId)?.porcion || it.g
  const agregar = its =>
    setBor(b => {
      const x = b || nuevoBor()
      return {...x, items: [...x.items, ...[].concat(its)]}
    })

  const run = async (file, m) => {
    if (!cfg('key')) return setMsg('Cargá tu clave de IA en Ajustes')
    setFx({file, m})
    setOcupado(true)
    setMsg(m === 'plato' ? 'Analizando el plato…' : 'Leyendo la etiqueta…')
    try {
      if (m === 'plato') {
        const r = await leer(file, P_PLATO, setMsg, 'comida'),
          items = itemsDesdeEscaneo(r, base).map(it => conPorcion(it, porcionBase(it)))
        if (!items.length) setMsg('No vi alimentos en la foto. Probá con otra o agregalos a mano.')
        else {
          setBor(b => ({
            ...(b || nuevoBor()),
            fuente: b?.items?.length ? b.fuente : 'plato',
            nota: String(r.nota || '').slice(0, 200),
            items: [...(b?.items || []), ...items]
          }))
          setVista('diario')
          setMsg('')
        }
      } else {
        setForm({
          ...alimentoDesdeEtiqueta(await leer(file, P_ETIQ, setMsg, 'etiqueta')),
          alAgregar: true
        })
        setMsg('')
      }
    } catch (e) {
      setMsg('No pude leerla: ' + e.message)
    }
    setOcupado(false)
  }
  const foto = (m, txt, ghost) => (
    <label>
      <button
        className={ghost ? 'ghost' : ''}
        disabled={ocupado}
        onClick={e => e.currentTarget.nextSibling.click()}
      >
        {txt}
      </button>
      <input
        hidden
        type="file"
        accept="image/*"
        onChange={e => {
          const x = e.target.files[0]
          e.target.value = ''
          if (x) run(x, m)
        }}
      />
    </label>
  )

  const guardar = async () => {
    const items = bor.items.map(cerrar).filter(i => i.g > 0 && i.nombre)
    if (!items.length) return setMsg('Agregá al menos un alimento con nombre y gramos.')
    const reg = {
      fecha,
      hora: bor.hora || horaAhora(),
      momento: bor.momento,
      items,
      ...totales(items),
      fuente: bor.fuente || 'manual'
    }
    const previa = bor.id ? await db.comidas.get(bor.id) : null
    const id = bor.id ? (await db.comidas.put({...reg, id: bor.id}), bor.id) : await db.comidas.add(reg)
    setBor(null)
    setFx(null)
    setMsg('')
    clearTimeout(deshacerTimer.current)
    setDeshacer({id, previa: previa || null, texto: previa ? 'Comida actualizada.' : 'Comida guardada.'})
    deshacerTimer.current = setTimeout(() => setDeshacer(null), DESHACER_MS)
    sentir('guardar')
    cargarDia()
    cargarHist()
  }
  const deshacerGuardado = async () => {
    if (!deshacer) return
    clearTimeout(deshacerTimer.current)
    if (deshacer.previa) await db.comidas.put(deshacer.previa)
    else await db.comidas.delete(deshacer.id)
    setDeshacer(null)
    setMsg('Deshecho: quedó como estaba.')
    cargarDia(); cargarHist()
  }
  const guardarEnBase = async i => {
    const it = cerrar(bor.items[i]),
      al = {
        nombre: it.nombre,
        clave: claveAl(it.nombre),
        ...it.b,
        porcion: it.g || 100,
        origen: bor.items[i].origen === 'ia' ? 'ia' : 'propio'
      }
    const err = validarAlimento(al)
    if (err) return setMsg(err)
    if (base.some(a => a.clave === al.clave))
      return setMsg('Ya hay un alimento con ese nombre en tu base.')
    const id = await db.alimentos.add(al)
    await cargarBase()
    setBor(x => ({
      ...x,
      items: x.items.map((y, j) => (j === i ? {...y, alimentoId: id, origen: 'base'} : y))
    }))
    setMsg('Guardado en tu base.')
  }
  const borrarComida = async c => {
    if (confirm('¿Borrar esta comida?')) {
      await db.comidas.delete(c.id)
      cargarDia()
      cargarHist()
    }
  }
  const repetir = async c => {
    const {id, ...r} = c
    await db.comidas.add({...r, fecha: hoy(), hora: horaAhora()})
    setFecha(hoy())
    setMsg('Repetida en hoy.')
    sentir('guardar')
    if (fecha === hoy()) cargarDia()
    cargarHist()
  }
  const editar = c => {
    setBor({
      id: c.id,
      momento: c.momento,
      hora: c.hora,
      fuente: c.fuente,
      items: c.items.map(x => conPorcion({...x}, porcionBase(x)))
    })
    setMsg('')
    setVista('diario')
    scrollTo(0, 0)
  }

  // comidas guardadas
  const guardarPlantilla = async (items, momento, sugerido = '') => {
    const nombre = prompt(
      'Nombre para esta comida guardada (ej.: Mi desayuno de siempre)',
      sugerido
    )
    if (nombre === null) return
    try {
      const pl = plantillaDesdeItems(nombre, momento, items.map(cerrar)),
        ex = plant.find(p => p.clave === pl.clave)
      if (ex) {
        if (!confirm('Ya hay una comida guardada con ese nombre. ¿Reemplazarla?')) return
        await db.plantillas.put({...pl, id: ex.id, usos: ex.usos || 0})
      } else await db.plantillas.add(pl)
      await cargarPlant()
      setMsg('Guardada como «' + pl.nombre + '». La vas a ver en los atajos de Agregar.')
    } catch (e) {
      setMsg('No pude guardarla: ' + e.message)
    }
  }
  const usarComida = c => {
    setBor(b => {
      const x = b || nuevoBor()
      return {
        ...x,
        momento: b?.items?.length ? x.momento : c.momento || x.momento,
        items: [...x.items, ...itemsDeComida(c, base)]
      }
    })
    setVista('diario')
  }
  const usarPlantilla = async pl => {
    setBor(b => {
      const x = b || nuevoBor()
      return {
        ...x,
        momento: b?.items?.length ? x.momento : pl.momento || x.momento,
        items: [...x.items, ...itemsDePlantilla(pl, base)]
      }
    })
    setVista('diario')
    await db.plantillas.update(pl.id, {usos: (pl.usos || 0) + 1})
    cargarPlant()
  }
  const borrarPlantilla = async p => {
    if (
      confirm('¿Borrar la comida guardada «' + p.nombre + '»? Las comidas ya cargadas no cambian.')
    ) {
      await db.plantillas.delete(p.id)
      cargarPlant()
    }
  }

  // resultado de la web: se COPIA a tu base con la fuente anotada y se agrega al borrador
  const usarWeb = async r => {
    try {
      let a = r.alimento,
        ex = a.fuenteId ? base.find(x => x.fuenteId === a.fuenteId) : null
      if (!ex) {
        let nombre = a.nombre
        const libre = n => !base.some(x => x.clave === claveAl(n))
        if (!libre(nombre)) nombre = a.nombre + ' (OFF)'
        if (!libre(nombre)) nombre = a.nombre + ' (OFF ' + (a.fuenteId || '') + ')'
        const nuevo = {...a, nombre, clave: claveAl(nombre)}
        const id = await db.alimentos.add(nuevo)
        ex = {...nuevo, id}
        await cargarBase()
        setMsg('Copiado a tu base desde ' + FUENTE + '. Revisá los valores.')
      } else setMsg('Ese producto ya estaba en tu base.')
      agregar(conPorcion(itemDesde(ex, ex.porcion || 100, 'base'), ex.porcion || 100))
    } catch (e) {
      setMsg('No pude guardarlo en tu base: ' + e.message)
    }
  }

  const guardarForm = async () => {
    const al = {
      ...form,
      nombre: String(form.nombre || '').trim(),
      kcal100: n0(form.kcal100),
      p100: n0(form.p100),
      c100: n0(form.c100),
      g100: n0(form.g100),
      porcion: gramos(form.porcion) || 100,
      origen: form.origen === 'base' ? 'propio' : form.origen || 'propio'
    }
    const alAgregar = al.alAgregar
    delete al.alAgregar
    al.clave = claveAl(al.nombre)
    const err = validarAlimento(al)
    if (err) return setMsg(err)
    const dup = base.find(a => a.clave === al.clave && a.id !== al.id)
    if (dup) return setMsg('Ya existe «' + dup.nombre + '» en tu base.')
    let id = al.id
    if (al.id) await db.alimentos.put(al)
    else {
      delete al.id
      id = await db.alimentos.add(al)
    }
    setForm(null)
    setMsg('Guardado.')
    await cargarBase()
    if (alAgregar && !form.id) {
      agregar(conPorcion(itemDesde({...al, id}, al.porcion, 'base'), al.porcion))
      setVista('diario')
    }
  }
  const borrarAl = async () => {
    if (confirm('¿Borrar «' + form.nombre + '» de tu base? Las comidas ya guardadas no cambian.')) {
      await db.alimentos.delete(form.id)
      setForm(null)
      cargarBase()
    }
  }
  const restaurar = async () => {
    let texto
    let falloSembrar = false
    try {
      const n = await sembrar(true)
      texto = n
        ? `Se repusieron ${n} alimentos iniciales.`
        : 'No faltaba ningún alimento inicial.'
    } catch {
      falloSembrar = true
      texto = 'No pude reponer los alimentos iniciales. Probá de nuevo.'
    }
    try {
      await cargarBase()
    } catch {
      texto = falloSembrar
        ? `${texto} Tampoco pude actualizar la lista.`
        : `No pude actualizar la lista. ${texto}`
    }
    setMsg(texto)
  }
  const [filtro, setFiltro] = useState('todos')
  const uso = useMemo(() => usoDeAlimentos(hist), [hist])
  const lista = useMemo(
    () => listarAlimentos(bq.trim() ? buscar(base, bq, 60) : base, uso, filtro),
    [base, bq, uso, filtro]
  )
  const aviso = () =>
    msg ? <p className={msg.startsWith('No pude') ? 'warn' : 'mu'}>{msg}</p> : null
  const reintento = () =>
    fx && msg.startsWith('No pude') ? (
      <p>
        <button disabled={ocupado} onClick={() => run(fx.file, fx.m)}>
          <span className="btn-l">
            <Icono n="repetir" tam={18} /> Reintentar con la misma foto
          </span>
        </button>
      </p>
    ) : null
  const hayWeb = base.some(a => a.fuente)

  return (
    <>
      <div className="row" style={{marginBottom: 12}}>
        <button
          className={'chip' + (vista === 'diario' ? ' on' : '')}
          onClick={() => {
            setVista('diario')
            setMsg('')
          }}
        >
          Diario
        </button>
        <button
          className={'chip' + (vista === 'base' ? ' on' : '')}
          onClick={() => {
            setVista('base')
            setMsg('')
          }}
        >
          Mis alimentos ({base.length})
        </button>
      </div>

      {form ? (
        <>
          <FormAlimento
            f={form}
            setF={setForm}
            guardar={guardarForm}
            borrar={borrarAl}
            cancelar={() => {
              setForm(null)
              setMsg('')
            }}
          />
          {aviso()}
        </>
      ) : vista === 'diario' ? (
        <>
          <section>
            <NavFecha
              titulo={esHoy ? 'Hoy' : 'Día'}
              sub={fFecha(fecha)}
              anteriorLabel="Día anterior"
              siguienteLabel="Día siguiente"
              sinSiguiente={esHoy}
              onAnterior={() => setFecha(sumaDias(fecha, -1))}
              onSiguiente={() => setFecha(sumaDias(fecha, 1))}
            />
            {(() => { const cab = cabeceraComida({fecha, kcal: tot.kcal, proteina: tot.p, carbos: tot.c, grasas: tot.gr, metaKcal: meta, comidas: cs}); return (
            <div className="com-cab" style={{marginTop: 8}}>
              <div className="mono com-kcal">{cab.kcal}<small>/ {cab.metaKcal} kcal</small></div>
              <CanalSegmentado total={cab.bloquesMeta} hechos={cab.bloques} etiqueta={`Calorías: ${cab.kcal} de ${cab.metaKcal}, cada bloque 200 kcal`} />
              <div className="com-macros">
                {cab.macros.map(m => (
                  <span className="com-macro" key={m.clave}>{m.nombre}<b className="mono">{m.valor} / {m.meta} g</b></span>
                ))}
              </div>
              <p className="com-cena">
                {cab.metaKcal > cab.kcal ? `Quedan ${cab.metaKcal - cab.kcal} kcal para tu meta. ` : 'Meta de calorías alcanzada. '}
                {cab.cenaHecha ? 'Cena registrada.' : 'Cena sin registrar: solo cuenta si la cargás como cena.'}
              </p>
              {!enLinea && <p className="warn">Sin conexión: tu base y el diario siguen andando. La búsqueda web y la foto con IA esperan a que vuelva la red.</p>}
            </div>) })()}
          </section>
          <Agregar
            base={base}
            atajos={atajos}
            plant={plant}
            usarComida={usarComida}
            agregar={agregar}
            libre={() =>
              agregar({
                alimentoId: null,
                nombre: '',
                g: 100,
                porcion: 100,
                b: {kcal100: '', p100: '', c100: '', g100: ''},
                kcal: 0,
                p: 0,
                c: 0,
                gr: 0,
                origen: 'manual',
                libre: true
              })
            }
            nuevo={t =>
              setForm({
                nombre: esCodigo(t) ? '' : t,
                ...(esCodigo(t) ? {fuenteId: canonico(t)} : {}),
                kcal100: '',
                p100: '',
                c100: '',
                g100: '',
                porcion: 100,
                origen: 'propio',
                alAgregar: true
              })
            }
            usarPlantilla={usarPlantilla}
            usarWeb={usarWeb}
            foto={foto}
            porcionAprende={porcionAprende}
            onPorcionAprende={v => {
              setPorcionAprende(v)
              try { localStorage.setItem('mv_porcion_aprende', v ? '1' : '0') } catch {}
            }}
          />
          {bor && (
            <Borrador
              b={bor}
              setB={setBor}
              base={base}
              fecha={fecha}
              guardar={guardar}
              cancelar={() => {
                setBor(null)
                setMsg('')
              }}
              guardarEnBase={guardarEnBase}
              guardarPlantilla={guardarPlantilla}
            />
          )}
          {bor && bor.items.length > 0 && (
            <div className="com-cta">
              <button className="pri" onClick={guardar}>Guardar comida</button>
            </div>
          )}
          <div className="com-deshacer" role="status">
            <span>{deshacer ? deshacer.texto : 'Sin cambios guardados en esta sesión.'}</span>
            <button className="ghost" disabled={!deshacer} onClick={deshacerGuardado}>Deshacer</button>
          </div>
          {aviso()}
          {reintento()}
          {!bor && !cs.length && (
            <p className="mu">
              Sin comidas este día. Agregá un reciente o frecuente en 1 toque, escaneá un código o buscá en
              tu base. Siempre podés deshacer lo guardado.
            </p>
          )}
          {cs.map(c => (
            <FilaComidaItem
              key={c.id}
              comida={c}
              base={base}
              esHoy={esHoy}
              onEditar={editar}
              onRepetir={repetir}
              onGuardarPlantilla={guardarPlantilla}
              onBorrar={borrarComida}
              MacrosComponente={Macros}
            />
          ))}
          {cs.some(c => c.items.some(i => i.origen === 'ia')) && (
            <small className="mu">≈ = valores estimados por la IA, no de tu base.</small>
          )}
          {cs.some(c => c.items.some(i => base.find(a => a.id === i.alimentoId)?.fuente)) && (
            <small className="mu" style={{display: 'block'}}>
              <Icono n="web" tam={16} className="en-texto" /> = alimento copiado de {FUENTE}.
            </small>
          )}
        </>
      ) : (
        <SeccionMisAlimentos
          onNuevo={() => {
            setForm({
              nombre: '',
              kcal100: '',
              p100: '',
              c100: '',
              g100: '',
              porcion: 100,
              origen: 'propio'
            })
            setMsg('')
          }}
          busqueda={bq}
          onCambioBusqueda={setBq}
          filtro={filtro}
          onCambioFiltro={setFiltro}
          plantillas={plant}
          base={base}
          onUsarPlantilla={usarPlantilla}
          onBorrarPlantilla={borrarPlantilla}
          alimentosLista={lista}
          onSeleccionarAlimento={a => {
            setForm({...a})
            setMsg('')
          }}
          hayWeb={hayWeb}
          onRestaurarIniciales={restaurar}
          avisoNode={aviso()}
          reintentoNode={reintento()}
        />
      )}
    </>
  )
}
