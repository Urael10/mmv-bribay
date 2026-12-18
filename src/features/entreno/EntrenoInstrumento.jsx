import {useState, useEffect} from 'react'
import {db, hoy} from '../../data/db'
import {
  ejerciciosSesion, ejercicioActual, anotarSerie, quitarSerie, iniciarDescanso, restoDescansoSeg
} from '../../domain/instrumento'
import CanalSegmentado from '../../ui/CanalSegmentado'
import './entreno-instrumento.css'

// M4 · Entreno Instrumento: ejercicio actual, series individuales que se
// autoguardan con la sesión (salir y volver no las pierde), descanso por
// hora de fin y día de descanso marcable (excluido del puntaje en Hoy).
export function DiaDescanso() {
  const [descanso, setDescanso] = useState(null),
    [error, setError] = useState('')
  useEffect(() => {
    db.habitos.get(hoy()).then(h => setDescanso(!!h?.descansoEntreno)).catch(() => setError('No se pudo leer el día.'))
  }, [])
  const alternar = async () => {
    const f = hoy(), nuevo = !descanso
    try {
      const actual = await db.habitos.get(f)
      await db.habitos.put({...(actual || {}), fecha: f, descansoEntreno: nuevo})
      setDescanso(nuevo)
    } catch {
      setError('No se pudo guardar. Intentá de nuevo.')
    }
  }
  return (
    <section className="ei" aria-label="Día de descanso">
      <div className="ei-cab"><span className="eti">Entreno</span></div>
      <button type="button" className="ei-descanso" aria-pressed={!!descanso} onClick={alternar} disabled={descanso === null}>
        {descanso ? 'Hoy es día de descanso · no puntúa' : 'Marcar hoy como día de descanso'}
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}

export default function EntrenoInstrumento({s, save}) {
  const lista = ejerciciosSesion(s),
    actual = ejercicioActual(s),
    series = s.series || [],
    [nombre, setNombre] = useState(''),
    [kg, setKg] = useState(''),
    [reps, setReps] = useState(''),
    [, setTick] = useState(0)
  const elegido = nombre || actual?.nombre || ''
  useEffect(() => {
    if (!s.descansoHasta) return
    const t = setInterval(() => setTick(x => x + 1), 500)
    return () => clearInterval(t)
  }, [s.descansoHasta])
  const resto = restoDescansoSeg(s)
  if (!lista.length)
    return (
      <section className="ei" aria-label="Entreno Instrumento">
        <span className="eti">Ejercicio actual</span>
        <p className="mu">Todavía no hay ejercicios en esta sesión. Agregalos abajo y acá anotás las series.</p>
      </section>
    )
  return (
    <section className="ei" aria-label="Entreno Instrumento">
      <div className="ei-cab">
        <span className="eti">Ejercicio actual</span>
        <b className="mono">{series.length} series</b>
      </div>
      <p className="ei-actual">{actual?.nombre}</p>
      <CanalSegmentado total={Math.max(1, lista.length)} hechos={new Set(series.map(x => x.nombre)).size} etiqueta={`Ejercicios con series: ${new Set(series.map(x => x.nombre)).size} de ${lista.length}`} />
      <div className="ei-fila">
        <label>Ejercicio
          <select value={elegido} onChange={e => setNombre(e.target.value)}>
            {lista.map(x => <option key={x.bi + '-' + x.j} value={x.nombre}>{x.nombre}</option>)}
          </select>
        </label>
        <label>Carga kg
          <input type="number" inputMode="decimal" step="0.5" min="0" value={kg} onChange={e => setKg(e.target.value)} />
        </label>
        <label>Reps
          <input type="number" inputMode="numeric" min="0" value={reps} onChange={e => setReps(e.target.value)} />
        </label>
      </div>
      <button type="button" className="ei-anotar pri" disabled={!elegido || !+reps}
        onClick={() => save(anotarSerie(s, {nombre: elegido, kg, reps}))}>
        Anotar serie
      </button>
      {series.length > 0 && (
        <ul className="ei-series">
          {series.map((x, i) => (
            <li key={x.id + '-' + i}>
              <span className="mono">{i + 1}. {x.nombre} · {x.kg} kg × {x.reps}</span>
              <button type="button" className="ghost mini" aria-label={`Quitar serie ${i + 1} de ${x.nombre}`} onClick={() => save(quitarSerie(s, x.id))}>Quitar</button>
            </li>
          ))}
        </ul>
      )}
      <div className="ei-fila" role="group" aria-label="Descanso entre series">
        {[60, 90, 120].map(seg => (
          <button key={seg} type="button" className="ghost" onClick={() => save(iniciarDescanso(s, seg))}>
            Descanso {seg} s
          </button>
        ))}
        <span className="mono" aria-live="polite">{resto > 0 ? `Quedan ${resto} s` : s.descansoHasta ? 'Descanso terminado' : ''}</span>
      </div>
    </section>
  )
}
