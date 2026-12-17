import {useState, useEffect} from 'react'
import {hoy} from '../../data/db'
import {EVENTO_RESTAURADO} from '../../data/backup'
import {notificaciones} from '../../platform/notificaciones'
import {INTERVALOS_AGUA, DIAS_SEMANA, estadoAcostarte, hayActivos} from '../../domain/recordatorios'
import {leerConfig, guardarConfig, reprogramar, habitosRecientes} from './servicio'

// Entrega 41 (v0.42.0) · Ajustes › Recordatorios. Avisos del teléfono (solo en la app de Android) para el check-in, la
// hora de acostarte y el agua (Entrega 42: y un backup semanal; tocar un aviso abre la pantalla que corresponde). El permiso de notificaciones se pide acá, al activar el primero; no antes.
const AYUDA_PERMISO =
  'Android no dejó mostrar avisos. Activalos en Ajustes del teléfono › Aplicaciones › Mi Mejor Versión › Notificaciones y volvé a probar.'

export default function Recordatorios() {
  const nativo = notificaciones.disponible(),
    [c, setC] = useState(leerConfig),
    [permiso, setPermiso] = useState(null),
    [msg, setMsg] = useState(''),
    [noche, setNoche] = useState(null)
  useEffect(() => {
    if (!nativo) return
    notificaciones.permiso().then(setPermiso)
    habitosRecientes()
      .then(hs => setNoche(estadoAcostarte(hs, hoy())))
      .catch(() => {})
  }, [nativo])
  // Entrega 50: al restaurar un backup la configuración cambia por fuera de esta pantalla; se vuelve a leer, junto con el permiso.
  useEffect(() => {
    const alRestaurar = () => {
      setC(leerConfig())
      if (nativo) notificaciones.permiso().then(setPermiso)
    }
    window.addEventListener(EVENTO_RESTAURADO, alRestaurar)
    return () => window.removeEventListener(EVENTO_RESTAURADO, alRestaurar)
  }, [nativo])

  if (!nativo)
    return (
      <section>
        <h3>Recordatorios</h3>
        <p>
          Los recordatorios del check-in, de la hora de acostarte, del agua y del backup funcionan en la app de Android. En el
          navegador no se pueden mostrar avisos con la app cerrada.
        </p>
      </section>
    )

  // Guarda y reprograma. Si se activó algo y falta el permiso, se pide recién ahora; sin permiso no queda nada activado.
  const aplicar = async (nueva, activando) => {
    setMsg('')
    if (activando) {
      let p = await notificaciones.permiso()
      if (p !== 'granted') p = await notificaciones.pedirPermiso()
      setPermiso(p)
      if (p !== 'granted') {
        setMsg(AYUDA_PERMISO)
        return
      }
    }
    setC(nueva)
    guardarConfig(nueva)
    const r = await reprogramar()
    if (r.ok)
      setMsg(
        r.n === 1
          ? 'Listo: 1 aviso programado para los próximos 7 días.'
          : r.n
            ? `Listo: ${r.n} avisos programados para los próximos 7 días.`
            : 'Sin avisos programados.'
      )
    else if (r.motivo === 'sin-permiso') {
      setPermiso('denied')
      setMsg(AYUDA_PERMISO)
    } else setMsg('No pude programar los avisos. Probá de nuevo.')
  }
  const cambia = (tipo, cambio, activando = false) => aplicar({...c, [tipo]: {...c[tipo], ...cambio}}, activando)

  return (
    <section>
      <h3>Recordatorios</h3>
      <p>Avisos del teléfono que se recalculan al abrir la app: si ya cumpliste, hoy no insisten.</p>
      <details>
        <summary><small className="mu">Cómo deciden</small></summary>
        <small className="mu">
          Si ya hiciste el check-in o llegaste a la meta de agua, hoy no te insisten (ni con el backup, si ya lo
          hiciste ese día). Si vas por delante con el agua, se saltean los avisos de hoy que todavía no hacían
          falta. Tocar un aviso abre la pantalla que corresponde.
        </small>
      </details>
      {permiso === 'denied' && (c.checkin.on || c.acostarte.on || c.agua.on || c.backup.on) && (
        <small className="warn" role="alert">
          {AYUDA_PERMISO}
        </small>
      )}
      {/* Entrega 50: un backup restaurado trae los avisos activados, pero el permiso es de cada teléfono. Se pide solo al tocar el botón (aplicar(c, true)). */}
      {permiso === 'prompt' && hayActivos(c) && (
        <p>
          <small className="mu" role="status">
            Tus recordatorios están configurados, pero este teléfono todavía no permitió los avisos.
          </small>{' '}
          <button className="ghost" onClick={() => aplicar(c, true)}>
            Permitir avisos
          </button>
        </p>
      )}

      <p>
        <label className="check">
          <input
            type="checkbox"
            checked={c.checkin.on}
            onChange={e => cambia('checkin', {on: e.target.checked}, e.target.checked)}
          />
          <span>Check-in del día</span>
        </label>
      </p>
      {c.checkin.on && (
        <label className="ck-c">
          <span className="mu">Hora del aviso</span>
          <input
            type="time"
            value={c.checkin.hora}
            onChange={e => e.target.value && cambia('checkin', {hora: e.target.value})}
          />
        </label>
      )}

      <p>
        <label className="check">
          <input
            type="checkbox"
            checked={c.acostarte.on}
            onChange={e => cambia('acostarte', {on: e.target.checked}, e.target.checked)}
          />
          <span>Hora de acostarte</span>
        </label>
      </p>
      {c.acostarte.on && noche && (
        <small className="mu">
          {noche.listo
            ? `Te aviso 30 min antes de tu hora habitual (${noche.acosto}, según ${noche.dias} días).`
            : 'Todavía no hay hora habitual: se activa cuando tengas al menos 2 días con la hora de acostarte y de levantarte.'}
        </small>
      )}

      <p>
        <label className="check">
          <input
            type="checkbox"
            checked={c.agua.on}
            onChange={e => cambia('agua', {on: e.target.checked}, e.target.checked)}
          />
          <span>Agua</span>
        </label>
      </p>
      {c.agua.on && (
        <div className="row">
          <label className="ck-c">
            <span className="mu">Desde</span>
            <input type="time" value={c.agua.desde} onChange={e => e.target.value && cambia('agua', {desde: e.target.value})} />
          </label>
          <label className="ck-c">
            <span className="mu">Hasta</span>
            <input type="time" value={c.agua.hasta} onChange={e => e.target.value && cambia('agua', {hasta: e.target.value})} />
          </label>
          <label className="ck-c">
            <span className="mu">Cada</span>
            <select value={c.agua.cada} onChange={e => cambia('agua', {cada: Number(e.target.value)})}>
              {INTERVALOS_AGUA.map(h => (
                <option key={h} value={h}>
                  {h} h
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      <p>
        <label className="check">
          <input
            type="checkbox"
            checked={c.backup.on}
            onChange={e => cambia('backup', {on: e.target.checked}, e.target.checked)}
          />
          <span>Backup semanal</span>
        </label>
      </p>
      {c.backup.on && (
        <div className="row">
          <label className="ck-c">
            <span className="mu">Día</span>
            <select value={c.backup.dia} onChange={e => cambia('backup', {dia: Number(e.target.value)})}>
              {DIAS_SEMANA.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          </label>
          <label className="ck-c">
            <span className="mu">Hora del aviso</span>
            <input
              type="time"
              value={c.backup.hora}
              onChange={e => e.target.value && cambia('backup', {hora: e.target.value})}
            />
          </label>
        </div>
      )}
      {msg && (
        <small className={msg.startsWith('Listo') ? 'ok-msg' : 'mu'} role="status">
          {msg}
        </small>
      )}
    </section>
  )
}
