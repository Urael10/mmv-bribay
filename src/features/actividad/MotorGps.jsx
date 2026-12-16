import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {db, hoy} from '../../data/db'
import {gpsNativo} from '../../platform/gpsNativo'
import {crearMotorGps} from '../../services/motorGps'
import {calcularMotorGps, estadoSenalGps} from '../../domain/motorGps'
import {armarRuta, RUTA_CFG} from '../../domain/rutas'
import {guardarRutaMotor} from '../../data/rutas'

// Motor GPS nativo (APK): caminata/bicicleta con pantalla apagada.
// La fuente es el registro nativo paginado; esta pantalla solo observa la sesión.
export default function MotorGps() {
  const [sesion, setSesion] = useState(null)
  const [puntos, setPuntos] = useState([])
  const [mensaje, setMensaje] = useState('')
  const [huerfano, setHuerfano] = useState(false)
  const [recuperada, setRecuperada] = useState(null)
  const [ocupado, setOcupado] = useState(false)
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
      setSesion(r.sesion)
      setRecuperada(r)
      setPuntos(await motor.puntosDe(r.sesion.id))
    } else {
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
      <section>
        <h3>Caminata / Bicicleta con GPS</h3>
        <p className="mu">
          En la web el GPS solo registra con la pantalla encendida y MMV visible; no apagues la pantalla ni
          cambies de app. El registro con pantalla apagada funciona en la app Android (APK). La web y el APK no
          comparten datos: pasalos por exportar/importar backup.
        </p>
      </section>
    )
  }

  const abierta = sesion && ['activa', 'pausada', 'finalizando', 'iniciando'].includes(sesion.estado)
  return (
    <section>
      <h3>Caminata / Bicicleta con GPS</h3>
      <p className="mu">
        Registra con la pantalla apagada. Quitar MMV de recientes termina el seguimiento; al reabrir se ofrece
        guardar lo recuperado. Para que Android no lo corte, dejá MMV en batería «Sin restricciones».
      </p>
      {mensaje && <p>{mensaje}</p>}
      {huerfano && !abierta && (
        <div className="row">
          <span>Registro GPS anterior sin sesión.</span>
          <button type="button" className="ghost" disabled={ocupado}
            onClick={() => actuar(() => motor.descartarHuerfano(), 'Registro anterior descartado.')}>
            Descartar registro anterior
          </button>
        </div>
      )}
      {!abierta && (
        <div className="row">
          <button type="button" className="pri" disabled={ocupado}
            onClick={() => actuar(() => motor.iniciar('caminata'), 'Registrando caminata. Podés apagar la pantalla.')}>
            🚶 Caminata
          </button>
          <button type="button" className="pri" disabled={ocupado}
            onClick={() => actuar(() => motor.iniciar('bicicleta'), 'Registrando bicicleta. Podés apagar la pantalla.')}>
            🚲 Bicicleta
          </button>
        </div>
      )}
      {abierta && calc && (
        <>
          <p>
            <b>{sesion.tipo === 'bicicleta' ? '🚲 Bicicleta' : '🚶 Caminata'}</b> · {sesion.estado}
            {recuperada?.pausaLarga ? ' · pausa larga: podés seguir en pausa, reanudar o finalizar' : ''}
          </p>
          <p>
            {(calc.distanciaMedidaM / 1000).toFixed(2).replace('.', ',')} km
            {calc.distanciaEstimadaM > 0 &&
              ` (+${Math.round(calc.distanciaEstimadaM)} m estimados en huecos)`}
            {' · '}
            {sesion.tipo === 'bicicleta'
              ? `${(calc.velocidadMediaKmh || 0).toFixed(1).replace('.', ',')} km/h`
              : calc.ritmoSegKm
                ? `${Math.floor(calc.ritmoSegKm / 60)}:${String(Math.round(calc.ritmoSegKm % 60)).padStart(2, '0')} min/km`
                : '— min/km'}
            {' · '}
            {Math.floor(calc.tiempoTotalSeg / 60)} min
          </p>
          <p className="mu">
            {senal.texto}
            {ultimo?.accuracy > 50 ? ' · ubicación aproximada: la distancia no es confiable' : ''}
            {calc.sinSenalConfiable ? ' · sin señal confiable todavía' : ''}
          </p>
          <div className="row">
            {sesion.estado === 'activa' && (
              <button type="button" disabled={ocupado} onClick={() => actuar(() => motor.pausar(), 'En pausa.')}>
                Pausar
              </button>
            )}
            {sesion.estado === 'pausada' && (
              <button type="button" className="pri" disabled={ocupado}
                onClick={() => actuar(() => motor.reanudar(), 'Reanudado.')}>
                Reanudar
              </button>
            )}
            {recuperada?.opciones?.includes('continuar') && !recuperada.servicioVivo && (
              <button type="button" disabled={ocupado}
                onClick={() => actuar(() => motor.continuar({tramoNuevo: true}), 'Continúa como tramo nuevo; el corte quedó marcado.')}>
                Continuar (tramo nuevo)
              </button>
            )}
            <button type="button" className="pri" disabled={ocupado}
              onClick={() => actuar(() => motor.finalizar(), 'Actividad guardada.')}>
              Finalizar y guardar
            </button>
            <button type="button" className="ghost" disabled={ocupado}
              onClick={() => actuar(() => motor.descartar(), 'Salida descartada.')}>
              Descartar
            </button>
          </div>
        </>
      )}
    </section>
  )
}
