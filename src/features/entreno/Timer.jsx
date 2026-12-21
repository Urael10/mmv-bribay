import {useSyncExternalStore, useState, useEffect} from 'react'
import {db} from '../../data/db'
import {claveEjercicio} from '../../domain/entreno'
import {tipoCarga, ajustarKg, ajustarReps, upsertEntry, siguienteSetSeq, comparacionHistorial, textoCarga, PASOS_KG, pasoKgValido} from '../../domain/entrenoActivo'
import './entreno-activo.css'
import {mmss, TIPOS} from '../../domain/temporizador'
import {
  suscribir,
  version,
  estado,
  ahoraPos,
  enMarcha,
  pausarOReanudar,
  sumarRonda,
  marcarSerie,
  terminar
} from '../../services/reloj'
import Icono from '../../ui/Icono'

// Se vuelve a dibujar con cada aviso del reloj (la hora siempre sale de Date.now(), no de ticks contados).
export const useReloj = () => {
  useSyncExternalStore(suscribir, version)
  return {st: estado(), pos: ahoraPos(), on: enMarcha()}
}
const mostrar = pos => (pos.seg.sube ? pos.trans : pos.restante)

export function Timer({onCerrar, onMinimizar, sesion, guardarSesion}) {
  const [sheet, setSheet] = useState(false), [hist, setHist] = useState(null), [setSeq, setSetSeq] = useState(0)
  const {st, pos, on} = useReloj()
  if (!st || !pos) return null
  const b = st.b,
    sube = pos.seg.sube,
    previo = pos.seg.previo
  const contar = b.tipo === 'amrap' || b.tipo === 'forTime'
  // Bloque activo: ejercicio actual, registro peso/reps y comparación en sheet.
  const bloqueSesion = sesion?.bloques?.[st.bi] || b
  const nombreEj = pos.seg.ej || (bloqueSesion.ejercicios || []).find(e => e.trim()) || ''
  const jEj = Math.max(0, (bloqueSesion.ejercicios || []).findIndex(e => claveEjercicio(e) === claveEjercicio(nombreEj)))
  const reg = bloqueSesion.reg?.[jEj] || {}
  const loadType = tipoCarga(bloqueSesion, nombreEj, reg)
  const paso = pasoKgValido(sesion?.pasoKg)
  const comp = hist ? comparacionHistorial(hist, {nombre: nombreEj, loadType, kg: reg.kg, reps: reg.reps}) : null
  useEffect(() => { if (nombreEj) db.registros.toArray().then(setHist).catch(() => setHist([])) }, [nombreEj])
  const registrar = (cambios, otraSerie = false) => {
    if (!sesion || !guardarSesion || !nombreEj) return
    const nuevoReg = {...reg, ...cambios, loadType: cambios.loadType || loadType}
    const base = {sessionId: sesion.sessionId || 'sesion', blockIndex: st.bi, roundIndex: b.tipo === 'libre' ? 0 : pos.i, exerciseId: claveEjercicio(nombreEj)}
    const seq = otraSerie ? siguienteSetSeq(sesion.entries, base) : setSeq
    if (otraSerie) setSetSeq(seq)
    const entry = {...base, setSeq: seq, kg: +nuevoReg.kg || 0, reps: +nuevoReg.reps || 0, loadType: nuevoReg.loadType,
      ...(comp?.porNombre ? {avisoNombre: 'Coincidencia por nombre (revisar)'} : {})}
    guardarSesion({...sesion,
      bloques: sesion.bloques.map((x, k) => k === st.bi ? {...x, reg: {...x.reg, [jEj]: nuevoReg}} : x),
      entries: upsertEntry(sesion.entries, entry)})
  }
  return (
    <div className="timer">
      <small>
        {TIPOS[b.tipo]} · {pos.seg.l}
      </small>
      {pos.seg.ej && <div className="ejahora">{pos.seg.ej}</div>}
      <div className="big">{mmss(mostrar(pos))}</div>
      {pos.seg.sig && (
        <small className="mu">
          {previo ? 'Primero' : 'Sigue'}: {pos.seg.sig}
        </small>
      )}
      {sube && !previo && <small className="mu">tope {mmss(pos.seg.s)}</small>}
      {b.tipo === 'emom' && !previo && !pos.fin && (
        <>
          {st.esperando != null && (
            <p role="status" style={{margin: '8px 0'}}>
              El minuto cerró y te espero: marcá la serie y seguí, sin perderla.
            </p>
          )}
          <button
            className="plus"
            aria-pressed={(st.marcadas || []).includes(st.esperando ?? pos.i)}
            onClick={marcarSerie}
          >
            {(st.marcadas || []).includes(st.esperando ?? pos.i) ? 'Serie marcada' : 'Serie hecha'}
          </button>
        </>
      )}
      {contar && !previo && (
        <button className="plus" onClick={sumarRonda}>
          +1 ronda ({st.r})
        </button>
      )}
      {b.tipo === 'forTime' && st.tiempo > 0 && (
        <div className="tag">Tiempo: {mmss(st.tiempo)}</div>
      )}
      {sesion && nombreEj && !previo && (
        <button type="button" className="ea-pill" aria-haspopup="dialog" onClick={() => setSheet(true)}>
          {textoCarga(reg.kg, reg.reps, loadType)}{comp && !comp.sinHistorial ? ` · ${comp.difKg > 0 ? '+' : ''}${comp.difKg} kg vs última` : ' · registrar'}
        </button>
      )}
      {sheet && sesion && (
        <div className="ea-backdrop" onClick={() => setSheet(false)}>
          <div className="ea-sheet" role="dialog" aria-modal="true" aria-label={`Registrar ${nombreEj}`} onClick={e => e.stopPropagation()}>
            <h3>{nombreEj}</h3>
            {comp?.sinHistorial ? <p className="mu">Sin historial previo</p> : comp && (
              <div className="ea-comp">
                <div><small>HOY</small><b>{textoCarga(reg.kg, reg.reps, loadType)}</b><span className="ea-dif">{comp.difKg > 0 ? '+' : ''}{comp.difKg} kg · {comp.difReps > 0 ? '+' : ''}{comp.difReps} reps vs última</span></div>
                <div><small>ÚLTIMA VEZ</small><b>{textoCarga(comp.ultima.kg, comp.ultima.reps, loadType)}</b><span>Mejor carga: {textoCarga(comp.mejor.kg, comp.mejor.reps, loadType)}</span></div>
              </div>
            )}
            {comp?.aviso && <p role="status">{comp.aviso}</p>}
            {loadType !== 'no_load' && (<>
              <div className="ea-step">
                <button aria-label="Menos peso" onClick={() => registrar({kg: ajustarKg(reg.kg, -paso, loadType)})}>−</button>
                <output aria-label="Peso">{loadType === 'bodyweight' ? `BW ${+reg.kg > 0 ? '+' : ''}${+reg.kg || 0} kg` : `${+reg.kg || 0} kg`}</output>
                <button aria-label="Más peso" onClick={() => registrar({kg: ajustarKg(reg.kg, paso, loadType)})}>+</button>
              </div>
              <div className="ea-pasos" role="group" aria-label="Paso de peso">
                {PASOS_KG.map(p => <button key={p} className={paso === p ? 'on' : ''} aria-pressed={paso === p} onClick={() => guardarSesion({...sesion, pasoKg: p})}>{p} kg</button>)}
              </div>
            </>)}
            <div className="ea-step">
              <button aria-label="Menos repeticiones" onClick={() => registrar({reps: ajustarReps(reg.reps, -1)})}>−</button>
              <output aria-label="Repeticiones">{+reg.reps || 0} reps</output>
              <button aria-label="Más repeticiones" onClick={() => registrar({reps: ajustarReps(reg.reps, 1)})}>+</button>
            </div>
            <div className="ea-pasos" role="group" aria-label="Tipo de carga">
              {[['external_kg','Peso externo'],['bodyweight','Peso corporal'],['no_load','Sin carga']].map(([v,l]) => (
                <button key={v} className={loadType === v ? 'on' : ''} aria-pressed={loadType === v} onClick={() => registrar({loadType: v})}>{l}</button>
              ))}
            </div>
            <button type="button" className="ea-otra" onClick={() => registrar({}, true)}>Otra serie del mismo ejercicio</button>
            <button type="button" className="ea-otra pri" onClick={() => setSheet(false)}>Listo</button>
          </div>
        </div>
      )}
      <div className="row">
        <button onClick={pos.fin ? onCerrar : pausarOReanudar}>
          {pos.fin ? 'Listo' : on ? 'Pausa' : 'Seguir'}
        </button>
        {b.tipo === 'forTime' && !previo && !pos.fin && st.tiempo === 0 && (
          <button onClick={terminar}>Terminé</button>
        )}
        <button className="ghost" onClick={onMinimizar}>
          Ver ejercicios
        </button>
        <button
          className="ghost"
          onClick={() => {
            if (pos.fin || confirm('¿Cerrar el temporizador? Se guardan las rondas y el tiempo.'))
              onCerrar()
          }}
        >
          Cerrar
        </button>
      </div>
    </div>
  )
}

// Barra chica: se ve en cualquier pestaña mientras el reloj está activo.
export function BarraReloj({onAbrir}) {
  const {st, pos, on} = useReloj()
  if (!st || !pos) return null
  return (
    <div className="barrareloj">
      <button
        className="ghost mini"
        aria-label={pos.fin ? 'Terminado' : on ? 'Pausar' : 'Reanudar'}
        onClick={pausarOReanudar}
      >
        <Icono n={pos.fin ? 'check' : on ? 'pausa' : 'play'} tam={18} />
      </button>
      <span className="mono">
        {TIPOS[st.b.tipo]} · {pos.seg.ej || pos.seg.l}
      </span>
      <b className="mono">{mmss(mostrar(pos))}</b>
      <button className="ghost mini" onClick={onAbrir}>
        Abrir
      </button>
    </div>
  )
}
