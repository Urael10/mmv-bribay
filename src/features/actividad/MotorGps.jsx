import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {db, hoy} from '../../data/db'
import {gpsNativo} from '../../platform/gpsNativo'
import {crearMotorGps} from '../../services/motorGps'
import {calcularMotorGps, estadoSenalGps} from '../../domain/motorGps'
import {armarRuta, RUTA_CFG} from '../../domain/rutas'
import {guardarRutaMotor} from '../../data/rutas'
import {flagInstrumentoGps, controlesGps, puedeGuardarGps, senalHonesta, checkpointGps, recuperacionGps} from '../../domain/instrumento'
import './actividad-instrumento.css'

// Motor GPS nativo (APK): caminata/bicicleta con pantalla apagada.
// La fuente es el registro nativo paginado; esta pantalla solo observa la sesión.
export default function MotorGps() {
  const [sesion, setSesion] = useState(null)
  const [puntos, setPuntos] = useState([])
  const [mensaje, setMensaje] = useState('')
  const [huerfano, setHuerfano] = useState(false)
  const [recuperada, setRecuperada] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [resumen, setResumen] = useState(null)
  // Flag M2 obligatorio: se evalúa al montar / antes de grabar, nunca durante.
  const [instrumento, setInstrumento] = useState(() => {
    try { return flagInstrumentoGps(localStorage.getItem('mv_instrumento_gps')) } catch { return true }
  })
  const motorRef = useRef(null)

  if (!motorRef.current) {
    motorRef.current = crearMotorGps({
      db,
      gps: gpsNativo,
      // Contrato del servicio: recibe {id, tipo, sesion, puntos}; no llamar métodos del motor adentro.
      guardarActividad: async ({id, tipo, sesion: ses, puntos: pts}) => {
        const calc = calcularMotorGps(pts, tipo, {
          pausas: ses.pausas || [],
          desfaseMs: ses.desfaseMs || 0,
          inicioMs: ses.inicioEn,
          finMs: ses.finEn || Date.now()
        })
        const fecha = hoy()
        const fila = armarRuta({
          fecha,
          tipo,
          distM: calc.distanciaMedidaM,
          seg: calc.tiempoMovimientoSeg || calc.tiempoTotalSeg,
          segs: calc.segs,
          ocultarM: RUTA_CFG.ocultarM
        })
        if (fila) await guardarRutaMotor({...fila, id, distanciaEstimadaM: Math.round(calc.distanciaEstimadaM)})
        await db.actividades.put({
          id: ses.id,
          fecha,
          tipo,
          minutos: Math.max(1, Math.round((calc.tiempoTotalSeg || 0) / 60)),
          km: Math.round((calc.distanciaMedidaM / 1000) * 100) / 100,
          rutaId: id
        })
        return calc
      }
    })
  }
  const motor = motorRef.current
  const nativo = gpsNativo.disponible()

  const refrescar = useCallback(async () => {
    if (!nativo) return
    const r = await motor.recuperar()
    setHuerfano(!!r.huerfano)
    if (r.haySesion) {
      try {
        const cp = checkpointGps({sesion: r.sesion, puntos: 0, distM: 0})
        if (cp) localStorage.setItem('mv_gps_checkpoint', JSON.stringify(cp))
      } catch {}
      setSesion(r.sesion)
      setRecuperada(r)
      setPuntos(await motor.puntosDe(r.sesion.id))
    } else {
      // Sin sesión abierta el checkpoint es resto de una salida terminada o
      // descartada: se limpia para que no bloquee la actualización ni deje
      // «Volver a…» pegado. Si la lectura falló (ok:false) no se toca.
      if (r.ok !== false) { try { localStorage.removeItem('mv_gps_checkpoint') } catch {} }
      setSesion(null)
      setRecuperada(null)
      setPuntos([])
    }
  }, [motor, nativo])

  useEffect(() => {
    refrescar().catch(e => setMensaje(String(e?.message || e)))
  }, [refrescar])

  useEffect(() => {
    if (!nativo || !sesion || !['activa', 'pausada'].includes(sesion.estado)) return
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') refrescar().catch(() => {})
    }, 5000)
    return () => clearInterval(id)
  }, [nativo, sesion?.estado, refrescar])

  const calc = useMemo(
    () =>
      sesion
        ? calcularMotorGps(puntos, sesion.tipo, {
            pausas: sesion.pausas || [],
            desfaseMs: sesion.desfaseMs || 0,
            inicioMs: sesion.inicioEn,
            finMs: Date.now()
          })
        : null,
    [sesion, puntos]
  )
  useEffect(() => {
    if (!sesion || !calc) return
    try {
      const cp = checkpointGps({sesion, puntos: puntos.length, distM: calc.distanciaMedidaM})
      if (cp) localStorage.setItem('mv_gps_checkpoint', JSON.stringify(cp))
      else localStorage.removeItem('mv_gps_checkpoint')
    } catch {}
  }, [sesion, calc, puntos.length])
  const ultimo = puntos.at(-1)
  const senal = estadoSenalGps({
    precision: ultimo?.accuracy,
    edadSeg: ultimo?.time ? Math.max(0, (Date.now() - ultimo.time) / 1000) : null
  })

  const actuar = async (fn, okMsg) => {
    setOcupado(true)
    try {
      const r = await fn()
      if (r && r.ok === false)
        setMensaje(
          r.motivo === 'huerfano'
            ? 'Hay un registro GPS anterior sin sesión. Descartalo abajo antes de empezar.'
            : `No se pudo: ${r.error || r.motivo || 'error'}. Quedó guardado para reintentar.`
        )
      else if (okMsg) setMensaje(okMsg)
      await refrescar()
      return r
    } catch (e) {
      setMensaje(String(e?.message || e))
    } finally {
      setOcupado(false)
    }
  }

  if (!nativo) {
    return (
      <section className="gps-inst gps-web">
        <span className="gps-rotulo">Caminata / Bicicleta con GPS</span>
        <div className="gps-acciones">
          <button type="button" className="pri gps-grande" disabled aria-describedby="gps-web-nota">Caminata</button>
          <button type="button" className="gps-grande sec" disabled aria-describedby="gps-web-nota">Bicicleta</button>
        </div>
        <p id="gps-web-nota" className="mu gps-nota">
          Con pantalla apagada registra en la app Android (APK). En la web contá pasos abajo, con la pantalla encendida.
        </p>
      </section>
    )
  }

  const abierta = sesion && ['activa', 'pausada', 'finalizando', 'iniciando'].includes(sesion.estado)
  const ctl = controlesGps(sesion?.estado)
  const honesta = calc
    ? senalHonesta({sinSenalConfiable: calc.sinSenalConfiable, estimadaM: calc.distanciaEstimadaM, precisionM: ultimo?.accuracy})
    : null
  const hoja = recuperacionGps({haySesion: !!sesion, servicioVivo: recuperada?.servicioVivo, estado: sesion?.estado, huerfano})
  const km = calc ? (calc.distanciaMedidaM / 1000).toFixed(2).replace('.', ',') : '0,00'
  const ritmo =
    sesion?.tipo === 'bicicleta'
      ? `${(calc?.velocidadMediaKmh || 0).toFixed(1).replace('.', ',')} km/h`
      : calc?.ritmoSegKm
        ? `${Math.floor(calc.ritmoSegKm / 60)}:${String(Math.round(calc.ritmoSegKm % 60)).padStart(2, '0')} min/km`
        : '— min/km'
  const tiempo = calc
    ? `${Math.floor(calc.tiempoTotalSeg / 3600)}:${String(Math.floor((calc.tiempoTotalSeg % 3600) / 60)).padStart(2, '0')}:${String(Math.round(calc.tiempoTotalSeg % 60)).padStart(2, '0')}`
    : '0:00:00'
  const terminar = async () => {
    const r = await actuar(() => motor.finalizar(), 'Actividad guardada.')
    if (r && r.ok !== false) setResumen({tipo: sesion.tipo, km, tiempo, ritmo})
  }
  const cambiarFlag = v => {
    if (abierta) return // el flag nunca cambia durante una grabación
    setInstrumento(v)
    try { localStorage.setItem('mv_instrumento_gps', v ? '1' : '0') } catch {}
  }
  return (
    <section className={instrumento ? 'gps-inst' : undefined}>
      <h3>Caminata / Bicicleta con GPS</h3>
      <p className="mu gps-nota">Pantalla apagada OK. Batería de MMV en «Sin restricciones».</p>
      {mensaje && <p role="status">{mensaje}</p>}
      {hoja.hoja && abierta && (
        <div className="gps-hoja" role="dialog" aria-label={hoja.titulo}>
          <b>{hoja.titulo}</b>
          <span className="mu">Quedó un checkpoint guardado. Nada se perdió todavía: elegí qué hacer.</span>
          {hoja.opciones.includes('recuperar') && (
            <button type="button" className="pri" disabled={ocupado}
              onClick={() => actuar(() => motor.continuar({tramoNuevo: true}), 'Recuperada: continúa como tramo nuevo; el corte quedó marcado.')}>
              Recuperar y seguir
            </button>
          )}
          {hoja.opciones.includes('guardar') && (
            <button type="button" disabled={ocupado || !puedeGuardarGps(calc?.distanciaMedidaM)} onClick={terminar}>
              Guardar lo registrado
            </button>
          )}
          {hoja.opciones.includes('descartar') && (
            <button type="button" className="ghost" disabled={ocupado}
              onClick={() => actuar(() => motor.descartar(), 'Salida descartada.')}>
              Descartar
            </button>
          )}
        </div>
      )}
      {huerfano && !abierta && (
        <div className="row">
          <span>Registro GPS anterior sin sesión.</span>
          <button type="button" className="ghost" disabled={ocupado}
            onClick={() => actuar(() => motor.descartarHuerfano(), 'Registro anterior descartado.')}>
            Descartar registro anterior
          </button>
        </div>
      )}
      {resumen && !abierta && (
        <div className="gps-hoja" role="status">
          <b>Resumen · {resumen.tipo === 'bicicleta' ? 'Bicicleta' : 'Caminata'}</b>
          <span>{resumen.km} km · {resumen.tiempo} · {resumen.ritmo}</span>
          <button type="button" className="pri" disabled={ocupado}
            onClick={() => { setResumen(null); actuar(() => motor.iniciar(resumen.tipo), 'Grabando de nuevo.') }}>
            Seguir grabando
          </button>
          <button type="button" className="ghost" onClick={() => setResumen(null)}>Cerrar</button>
        </div>
      )}
      {!abierta && !resumen && (
        <>
          <div className="gps-acciones">
            <button type="button" className="pri gps-grande" disabled={ocupado}
              onClick={() => actuar(() => motor.iniciar('caminata'), 'Registrando caminata. Podés apagar la pantalla.')}>
              Empezar caminata
            </button>
            <button type="button" className="gps-grande sec" disabled={ocupado}
              onClick={() => actuar(() => motor.iniciar('bicicleta'), 'Registrando bicicleta. Podés apagar la pantalla.')}>
              Empezar bicicleta
            </button>
          </div>
          <label className="mu check">
            <input type="checkbox" checked={instrumento} onChange={e => cambiarFlag(e.target.checked)} />{' '}
            Pantalla Instrumento (se aplica antes de grabar)
          </label>
        </>
      )}
      {abierta && calc && (
        <>
          <div className="gps-tipo">
            <b>{sesion.tipo === 'bicicleta' ? 'Bicicleta' : 'Caminata'}</b>
            <span className="mu">{sesion.estado}{recuperada?.pausaLarga ? ' · pausa larga' : ''}</span>
          </div>
          <div className="gps-dist" aria-label={`Distancia ${km} kilómetros`}>{km} <small>km</small></div>
          <div className="gps-fila">
            <div><div className="gps-rotulo">Tiempo</div><div className="gps-dato">{tiempo}</div></div>
            <div><div className="gps-rotulo">{sesion.tipo === 'bicicleta' ? 'Velocidad' : 'Ritmo'}</div><div className="gps-dato">{ritmo}</div></div>
          </div>
          <p className={honesta.punteado ? 'gps-punteado' : 'mu'} role="status">{honesta.texto} {senal.texto}</p>
          {ctl.pausar && (
            <button type="button" className="gps-pausar" disabled={ocupado}
              onClick={() => actuar(() => motor.pausar(), 'En pausa.')}>
              Pausar
            </button>
          )}
          {ctl.reanudar && (
            <button type="button" className="pri gps-pausar" disabled={ocupado}
              onClick={() => actuar(() => motor.reanudar(), 'Reanudado.')}>
              Reanudar
            </button>
          )}
          {ctl.terminar && (
            <>
              <button type="button" className="pri gps-terminar" disabled={ocupado || !puedeGuardarGps(calc.distanciaMedidaM)}
                aria-describedby={!puedeGuardarGps(calc.distanciaMedidaM) ? 'gps-cero' : undefined} onClick={terminar}>
                Terminar y guardar
              </button>
              {!puedeGuardarGps(calc.distanciaMedidaM) && (
                <p id="gps-cero" className="mu">Todavía marca 0,00 km: no hay distancia para guardar. Seguí un poco o descartá.</p>
              )}
              <button type="button" className="ghost" disabled={ocupado}
                onClick={() => actuar(() => motor.descartar(), 'Salida descartada.')}>
                Descartar
              </button>
            </>
          )}
        </>
      )}
    </section>
  )
}
