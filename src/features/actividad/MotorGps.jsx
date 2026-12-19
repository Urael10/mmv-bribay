import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {db, hoy} from '../../data/db'
import {gpsNativo} from '../../platform/gpsNativo'
import {crearMotorGps} from '../../services/motorGps'
import {calcularMotorGps, estadoSenalGps} from '../../domain/motorGps'
import {filaRutaMotor, RUTA_CFG} from '../../domain/rutas'
import {guardarRutaMotor, agregadosComparacionRuta} from '../../data/rutas'
import {flagInstrumentoGps, controlesGps, puedeGuardarGps, senalHonesta, checkpointGps, recuperacionGps} from '../../domain/instrumento'
import {
  metricasEnVivo,
  compararSalida,
  formatoRitmoVivo,
  formatoVelocidadViva,
  HOLD_MS,
  debeTerminarHold,
  progresoHold
} from '../../domain/rutaEnVivo'
import RutaVisual, {HojaKm} from '../../ui/RutaVisual'
import './actividad-instrumento.css'

// I6 · Dato con la unidad en <small>: el número manda y «min/km» no fuerza
// el ancho de la celda a 320 px. Sin dato, «calculando» sin unidad.
function DatoVivo({texto}) {
  if (!texto) return <div className="gps-dato">calculando</div>
  const corte = texto.lastIndexOf(' ')
  return (
    <div className="gps-dato">
      {texto.slice(0, corte)} <small>{texto.slice(corte + 1)}</small>
    </div>
  )
}

// R3 · Terminar manteniendo apretado 1,2 s (maqueta), con relleno de
// progreso. Toque corto no termina y muestra el aviso. Teclado: mantener
// Enter o Espacio (keydown sin repeat / keyup), misma regla.
function BotonTerminarHold({disabled, onTerminar, extraDescribedBy}) {
  const [progreso, setProgreso] = useState(0)
  const [avisoCorto, setAvisoCorto] = useState(false)
  // B2 · Alternativa accesible sin mantener apretado: botón secundario que
  // abre confirmación inline en 2 pasos (Confirmar/Cancelar). El hold no
  // puede ser la única vía (motricidad, lector de pantalla, switch).
  const [confirmando, setConfirmando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  // M1 (agy 8,5) · Foco de la confirmación en 2 pasos: al abrir va a
  // Confirmar y al cancelar vuelve al disparador (que se remonta al cerrar,
  // por eso la vuelta se hace en el efecto y no en el click). Sin
  // aria-controls en el disparador: el panel no está montado mientras el
  // disparador se ve, y apuntar a un id ausente es peor que no apuntar.
  const disparadorRef = useRef(null)
  const confirmarRef = useRef(null)
  const devolverFocoRef = useRef(false)
  const inicioRef = useRef(null)
  const cancelTimerRef = useRef(null)
  const timerRef = useRef(null)
  const hechoRef = useRef(false)
  const montadoRef = useRef(true)
  const limpiar = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = null
    inicioRef.current = null
  }, [])
  useEffect(() => {
    montadoRef.current = true
    return () => {
      montadoRef.current = false
      limpiar()
      if (cancelTimerRef.current) clearTimeout(cancelTimerRef.current)
    }
  }, [limpiar])
  useEffect(() => {
    if (confirmando) confirmarRef.current?.focus()
    else if (devolverFocoRef.current) {
      devolverFocoRef.current = false
      disparadorRef.current?.focus()
    }
  }, [confirmando])
  // Si se deshabilita a mitad del hold (ocupado, distancia que cae a 0), el
  // timer muere ahí: nada termina solo con el botón deshabilitado.
  useEffect(() => {
    if (disabled) {
      limpiar()
      setProgreso(0)
      setConfirmando(false)
    }
  }, [disabled, limpiar])

  const ejecutar = () => {
    hechoRef.current = true
    setEnviando(true)
    // Si terminar falla y la sesión sigue en pausa, el botón se rearma para
    // poder reintentar; si salió bien, este componente se desmonta.
    Promise.resolve(onTerminar())
      .catch(() => {})
      .finally(() => {
        if (montadoRef.current) {
          hechoRef.current = false
          setEnviando(false)
          setProgreso(0)
          setConfirmando(false)
        }
      })
  }
  const empezar = () => {
    if (disabled || inicioRef.current !== null || hechoRef.current) return
    if (cancelTimerRef.current) { clearTimeout(cancelTimerRef.current); cancelTimerRef.current = null }
    setAvisoCorto(false)
    inicioRef.current = Date.now()
    timerRef.current = setInterval(() => {
      const ms = Date.now() - inicioRef.current
      setProgreso(progresoHold(ms))
      if (debeTerminarHold(ms)) {
        limpiar()
        setProgreso(1)
        ejecutar()
      }
    }, 50)
  }
  const soltar = () => {
    if (inicioRef.current === null) return
    const ms = Date.now() - inicioRef.current
    limpiar()
    setProgreso(0)
    if (!debeTerminarHold(ms)) {
      // Cancelación visible 1,8 s; si vuelve a mantener antes, empezar() limpia el timer.
      setAvisoCorto(true)
      if (cancelTimerRef.current) clearTimeout(cancelTimerRef.current)
      cancelTimerRef.current = setTimeout(() => { cancelTimerRef.current = null; setAvisoCorto(false) }, 1800)
    }
  }
  return (
    <>
      <button
        type="button"
        className="pri gps-terminar gps-hold"
        disabled={disabled || enviando}
        aria-describedby={`gps-hold-hint${extraDescribedBy ? ' ' + extraDescribedBy : ''}`}
        onPointerDown={e => {
          if (e.pointerType === 'mouse' && e.button !== 0) return // clic derecho/medio no mantiene
          e.preventDefault()
          try {
            e.currentTarget.setPointerCapture(e.pointerId) // soltar fuera igual llega acá
          } catch {}
          empezar()
        }}
        onPointerUp={soltar}
        onPointerLeave={soltar}
        onPointerCancel={soltar}
        onContextMenu={e => e.preventDefault()}
        onKeyDown={e => {
          if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
            e.preventDefault()
            empezar()
          }
        }}
        onKeyUp={e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            soltar()
          }
        }}
        onBlur={soltar}
      >
        <span className="gps-hold-relleno" style={{width: `${Math.round(progreso * 100)}%`}} aria-hidden="true" />
        <span className="gps-hold-texto">{progreso > 0 ? `Soltá para cancelar · ${Math.round(progreso * 100)}%` : 'Terminar y guardar'}</span>
      </button>
      {/* role=status montado desde el inicio: si aparece recién con el aviso,
          el lector de pantalla puede no anunciar el cambio. */}
      <p id="gps-hold-hint" className="mu gps-nota" role="status">
        {avisoCorto
          ? 'Cancelado · mantené 1,2 s para terminar, o usá «Terminar sin mantener apretado».'
          : 'Mantené 1,2 s para terminar · soltar cancela (o Enter/Espacio).'}
      </p>
      {!confirmando ? (
        <button
          type="button"
          ref={disparadorRef}
          className="ghost gps-terminar-alt"
          disabled={disabled || enviando}
          aria-expanded={confirmando}
          onClick={() => setConfirmando(true)}
        >
          Terminar sin mantener apretado
        </button>
      ) : (
        <div id="gps-confirmar-terminar" className="gps-confirmar" role="group" aria-label="Confirmar terminar y guardar">
          <span>¿Terminar y guardar la salida?</span>
          <div className="gps-confirmar-acciones">
            <button
              type="button"
              ref={confirmarRef}
              className="pri"
              disabled={disabled || enviando}
              onClick={() => {
                if (!hechoRef.current) ejecutar()
              }}
            >
              Confirmar
            </button>
            <button
              type="button"
              className="ghost"
              disabled={enviando}
              onClick={() => {
                devolverFocoRef.current = true
                setConfirmando(false)
              }}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </>
  )
}

// Motor GPS nativo (APK): caminata/bicicleta con pantalla apagada.
// La fuente es el registro nativo paginado; esta pantalla solo observa la sesión.
export default function MotorGps({tipoInicial = null}) {
  const [sesion, setSesion] = useState(null)
  const [puntos, setPuntos] = useState([])
  const [mensaje, setMensaje] = useState('')
  const [huerfano, setHuerfano] = useState(false)
  const [recuperada, setRecuperada] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [resumen, setResumen] = useState(null)
  const [confirmarDescarte, setConfirmarDescarte] = useState(false)
  // Flag M2 obligatorio: se evalúa al montar / antes de grabar, nunca durante.
  const [instrumento, setInstrumento] = useState(() => {
    try { return flagInstrumentoGps(localStorage.getItem('mv_instrumento_gps')) } catch { return true }
  })
  const motorRef = useRef(null)
  // I5/M1 · Calc que realmente se guardó al finalizar (el servicio descarta
  // el retorno de guardarActividad) y si la ruta entró al historial.
  const ultimoGuardadoRef = useRef(null)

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
        // N1: con duración y traza cruda se guarda siempre, aunque la
        // medida sea 0; filaRutaMotor marca sinMedicionConfiable si aplica.
        const fila = filaRutaMotor({id, fecha, tipo, calc, puntos: pts, ocultarM: RUTA_CFG.ocultarM})
        if (fila) await guardarRutaMotor(fila)
        ultimoGuardadoRef.current = {id, calc, rutaGuardada: !!fila}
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

  const actuar = async (fn, okMsg, {mantenerOcupado = false} = {}) => {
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
      // I5 · Terminar mantiene ocupado hasta armar la comparación: si se
      // libera acá, se puede arrancar otra salida y el resumen llega tarde.
      if (!mantenerOcupado) setOcupado(false)
    }
  }

  if (!nativo) {
    // B (0.58): Caminata/Bici de Hoy aterrizan acá con su tipo; en web el
    // mapa/trazo en vivo vive en el conteo de abajo (pantalla encendida).
    return (
      <section className="gps-inst gps-web" id="gps-motor" aria-label="Caminata y bicicleta con GPS">
        <span className="gps-rotulo">
          {tipoInicial === 'bicicleta' ? 'Bicicleta con GPS' : tipoInicial === 'caminata' ? 'Caminata con GPS' : 'Caminata / Bicicleta con GPS'}
        </span>
        <RutaVisual segs={[]} enVivo etiqueta="Ruta en vivo" />
        <p id="gps-web-nota" className="mu gps-nota">
          En la web la ruta se ve en vivo contando abajo, con la pantalla encendida. Con pantalla apagada registra en la app Android (APK).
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
  // R2 · Ritmo Y velocidad, actual y media, ambos tipos (dominio puro).
  const metricas = calc
    ? metricasEnVivo({
        segs: calc.segs,
        distanciaMedidaM: calc.distanciaMedidaM,
        tiempoMovimientoSeg: calc.tiempoMovimientoSeg,
        enPausa: sesion?.estado === 'pausada',
        ahoraMs: Date.now(),
        desfaseMs: sesion?.desfaseMs || 0
      })
    : null
  const tiempo = calc
    ? `${Math.floor(calc.tiempoTotalSeg / 3600)}:${String(Math.floor((calc.tiempoTotalSeg % 3600) / 60)).padStart(2, '0')}:${String(Math.round(calc.tiempoTotalSeg % 60)).padStart(2, '0')}`
    : '0:00:00'
  const terminar = async () => {
    const armarFoto = c => {
      const m = metricasEnVivo({
        segs: c.segs,
        distanciaMedidaM: c.distanciaMedidaM,
        tiempoMovimientoSeg: c.tiempoMovimientoSeg,
        enPausa: true
      })
      return {
        tipo: sesion.tipo,
        id: sesion.id,
        km: (c.distanciaMedidaM / 1000).toFixed(2).replace('.', ','),
        tiempo: `${Math.floor(c.tiempoTotalSeg / 3600)}:${String(Math.floor((c.tiempoTotalSeg % 3600) / 60)).padStart(2, '0')}:${String(Math.round(c.tiempoTotalSeg % 60)).padStart(2, '0')}`,
        segs: c.segs,
        ritmoMedioSegKm: m.ritmoMedioSegKm,
        ritmoMedio: formatoRitmoVivo(m.ritmoMedioSegKm),
        velocidadMedia: formatoVelocidadViva(m.velocidadMediaKmh)
      }
    }
    // R4 · Foto del momento de terminar, antes de refrescar: al refrescar la
    // sesión se limpia y se perderían segs y métricas del resumen.
    const fotoPrevia = sesion && calc ? armarFoto(calc) : null
    try {
      const r = await actuar(() => motor.finalizar(), 'Actividad guardada.', {mantenerOcupado: true})
      if (r && r.ok !== false && fotoPrevia) {
        // I5 · Si el guardado dejó su calc, la foto sale de ese (incluye los
        // puntos que entraron entre el último refresco y el fin); si no, la previa.
        const guardado = ultimoGuardadoRef.current?.id === fotoPrevia.id ? ultimoGuardadoRef.current : null
        const foto = guardado ? armarFoto(guardado.calc) : fotoPrevia
        // M1 · Booleano explícito: sin ruta en el historial no se dice «primera salida».
        // M3 (agy 8,5) · Recuperación tras clear/cierre: si en esta llamada no
        // se guardó (guardado null porque el guardado fue en una sesión
        // anterior de la app), la verdad está en el historial: si la ruta con
        // este id ya está, entró. Se resuelve abajo con los agregados.
        let rutaGuardada = !!guardado?.rutaGuardada
        // Comparación contra el promedio del mismo tipo con agregados sin
        // puntos (data/rutas.js), excluyendo la recién guardada por id. Si la
        // lectura falla, el resumen no se pierde: aviso leve y listo.
        let comparacion = null,
          comparacionError = ''
        try {
          const agregados = await agregadosComparacionRuta(foto.tipo)
          if (!guardado) rutaGuardada = agregados.some(a => a.id === foto.id)
          comparacion = compararSalida({
            tipo: foto.tipo,
            ritmoMedioSegKm: foto.ritmoMedioSegKm,
            rutas: agregados,
            excluirId: foto.id
          })
        } catch {
          comparacionError = 'No se pudo leer el historial para comparar; el resumen quedó igual.'
        }
        setResumen({...foto, rutaGuardada, comparacion, comparacionError})
      }
    } finally {
      setOcupado(false)
    }
  }
  const cambiarFlag = v => {
    if (abierta) return // el flag nunca cambia durante una grabación
    setInstrumento(v)
    try { localStorage.setItem('mv_instrumento_gps', v ? '1' : '0') } catch {}
  }
  return (
    <section className={instrumento ? 'gps-inst' : undefined} id="gps-motor">
      <h3>Caminata / Bicicleta con GPS</h3>
      <p className="mu gps-nota">Pantalla apagada OK. Batería de MMV en «Sin restricciones».</p>
      {mensaje && <p role="status">{mensaje}</p>}
      {hoja.hoja && abierta && (
        <div className="gps-hoja" role="dialog" aria-label={hoja.titulo}>
          <b>{hoja.titulo}</b>
          <span className="mu">Quedó un checkpoint guardado. Nada se perdió todavía: elegí qué hacer.</span>
          {calc && (
            <span>
              {km} km medidos
              {calc.distanciaEstimadaM > 0 ? ` · +${(calc.distanciaEstimadaM / 1000).toFixed(2).replace('.', ',')} km estimados` : ''}
              {calc.sinSenalConfiable ? ' · sin medición confiable' : ''} · {tiempo}
            </span>
          )}
          {hoja.opciones.includes('recuperar') && (
            <button type="button" className="pri" disabled={ocupado}
              onClick={() => actuar(() => motor.continuar({tramoNuevo: true}), 'Recuperada: continúa como tramo nuevo; el corte quedó marcado.')}>
              Recuperar y seguir
            </button>
          )}
          {hoja.opciones.includes('guardar') && (
            <button type="button" disabled={ocupado || !puedeGuardarGps({duracionSeg: calc?.tiempoTotalSeg, puntosCrudos: puntos.length})} onClick={terminar}>
              Guardar lo registrado
            </button>
          )}
          {hoja.opciones.includes('descartar') && !confirmarDescarte && (
            <button type="button" className="ghost" disabled={ocupado} onClick={() => setConfirmarDescarte(true)}>
              Descartar
            </button>
          )}
          {hoja.opciones.includes('descartar') && confirmarDescarte && (
            <span className="gps-confirmar" role="group" aria-label="Confirmar descarte">
              <span>¿Descartar la salida sin guardar? No se puede recuperar.</span>
              <span className="gps-confirmar-acciones">
                <button type="button" className="pri" disabled={ocupado}
                  onClick={() => { setConfirmarDescarte(false); actuar(() => motor.descartar(), 'Salida descartada.') }}>
                  Sí, descartar
                </button>
                <button type="button" className="ghost" disabled={ocupado} onClick={() => setConfirmarDescarte(false)}>
                  Cancelar
                </button>
              </span>
            </span>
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
        <div className="gps-hoja" role="region" aria-label="Resumen de la salida">
          <b role="status">Resumen · {resumen.tipo === 'bicicleta' ? 'Bicicleta' : 'Caminata'}</b>
          <RutaVisual segs={resumen.segs} ritmoMedioSegKm={resumen.ritmoMedioSegKm} etiqueta="Ruta de la salida que acabás de terminar" />
          <HojaKm segs={resumen.segs} />
          <span>
            {resumen.km} km · {resumen.tiempo}
            {resumen.ritmoMedio ? ` · ritmo medio ${resumen.ritmoMedio}` : ''}
            {resumen.velocidadMedia ? ` · velocidad media ${resumen.velocidadMedia}` : ''}
          </span>
          {resumen.comparacion ? (
            <span>{resumen.comparacion.texto}</span>
          ) : resumen.comparacionError ? (
            <span className="mu">{resumen.comparacionError}</span>
          ) : resumen.rutaGuardada && resumen.ritmoMedio ? (
            <span className="mu">Primera salida de este tipo registrada: la próxima se compara contra esta.</span>
          ) : !resumen.rutaGuardada ? (
            <span className="mu">La actividad quedó guardada; esta salida no entró al historial de rutas.</span>
          ) : null}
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
            {(tipoInicial === 'bicicleta' ? ['bicicleta', 'caminata'] : ['caminata', 'bicicleta']).map((t, i) => (
              <button key={t} type="button" className={(i === 0 ? 'pri ' : 'sec ') + 'gps-grande'} disabled={ocupado}
                onClick={() => actuar(() => motor.iniciar(t), t === 'bicicleta' ? 'Registrando bicicleta. Podés apagar la pantalla.' : 'Registrando caminata. Podés apagar la pantalla.')}>
                Empezar {t}
              </button>
            ))}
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
          <RutaVisual segs={calc.segs} enVivo ritmoMedioSegKm={metricas.ritmoMedioSegKm} etiqueta="Ruta en vivo: el punto lleno es tu posición actual" />
          <HojaKm segs={calc.segs} />
          <div className="gps-fila">
            <div className="gps-celda-ancha"><div className="gps-rotulo">Tiempo</div><div className="gps-dato">{tiempo}</div></div>
            <div><div className="gps-rotulo">Ritmo actual</div><DatoVivo texto={formatoRitmoVivo(metricas.ritmoActualSegKm)} /></div>
            <div><div className="gps-rotulo">Ritmo medio</div><DatoVivo texto={formatoRitmoVivo(metricas.ritmoMedioSegKm)} /></div>
          </div>
          <p className="mu gps-vel-sec">
            Velocidad (secundaria): {formatoVelocidadViva(metricas.velocidadActualKmh) || 'calculando'}
            {formatoVelocidadViva(metricas.velocidadMediaKmh) ? ` · media ${formatoVelocidadViva(metricas.velocidadMediaKmh)}` : ''}
          </p>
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
              <BotonTerminarHold
                disabled={ocupado || !puedeGuardarGps({duracionSeg: calc.tiempoTotalSeg, puntosCrudos: puntos.length})}
                extraDescribedBy={!puedeGuardarGps({duracionSeg: calc.tiempoTotalSeg, puntosCrudos: puntos.length}) ? 'gps-cero' : undefined}
                onTerminar={terminar}
              />
              {!puedeGuardarGps({duracionSeg: calc.tiempoTotalSeg, puntosCrudos: puntos.length}) && (
                <p id="gps-cero" className="mu">Todavía no hay traza GPS para guardar. Esperá la primera señal o descartá.</p>
              )}
              {calc.sinSenalConfiable && puntos.length > 0 && (
                <p className="mu">Sin medición confiable todavía: igual podés guardar, queda marcado y la traza se conserva.</p>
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
