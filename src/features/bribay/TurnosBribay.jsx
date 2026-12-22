import {useCallback, useEffect, useRef, useState} from 'react'
import Icono from '../../ui/Icono'
import {
  estadoBribay,
  turnosBribay,
  reservarTurnoBribay,
  cancelarTurnoBribay,
  anotarEsperaBribay,
  salirEsperaBribay,
  avisoVistoBribay,
  claveIdempotencia
} from '../../services/bribay'
import {sumaDias} from '../../domain/stats'
import {hoy, cfg, setCfg} from '../../data/db'
import {CLAVE_INTENCION, CLAVE_AVISO_RESERVA, CLAVE_AVISO_VENCIMIENTO, validarIntencion, validarAvisoReserva, cuandoAvisoReserva, estadoVencimiento, cuandoAvisoVencimiento, validarAvisoVencimiento, errorLecturaTurnosSimple} from '../../domain/modoSimple'
import {notificaciones} from '../../platform/notificaciones'
import {reprogramar} from '../recordatorios/servicio'

// Función principal (Cooper, 2026-12-19): reservar el turno desde MMV.
// Primer bloque de Hoy. Reglas: cupo real del servidor, confirmación solo con
// respuesta del servidor (nada optimista), reintento con la misma clave de
// idempotencia sin duplicar, estado fiel (reservado / sin cupo / vencida).
const DIAS_SEMANA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const etiquetaDia = (f, hoyF) =>
  f === hoyF
    ? 'Hoy'
    : f === sumaDias(hoyF, 1)
      ? 'Mañana'
      : `${DIAS_SEMANA[new Date(f + 'T12:00:00').getDay()]} ${f.slice(8, 10)}/${f.slice(5, 7)}`
// Respuestas definitivas del servidor: la clave se descarta (la vigencia
// servidor es 48 h; reusarla tras una respuesta definitiva no aporta nada).
const DEFINITIVOS = ['SIN_CUPO', 'CUOTA_VENCIDA', 'YA_TIENE_TURNO', 'TURNO_PASADO', 'NO_DISPONIBLE', 'ESPERA_LLENA', 'HAY_CUPO', 'PARAMETROS_INVALIDOS', 'CLAVE_REUTILIZADA', 'INTENCION_CADUCADA', 'NO_AUTORIZADO']

export default function TurnosBribay({onVincular, datosIniciales = null, onDatos, simple = false}) {
  const vinculado = estadoBribay().vinculado
  const [datos, setDatos] = useState(datosIniciales),
    [fecha, setFecha] = useState(datosIniciales?.fecha || hoy()),
    [cargando, setCargando] = useState(false),
    [ocupado, setOcupado] = useState(''), // clave del turno en curso
    [error, setError] = useState(''),
    [aviso, setAviso] = useState(''),
    [confirmar, setConfirmar] = useState(null), // simple: {accion, t} esperando Sí/Volver
    [pendiente, setPendiente] = useState(() => (simple ? validarIntencion(cfg(CLAVE_INTENCION)) : null)),
    [revisada, setRevisada] = useState(false),
    [avisoRenovar, setAvisoRenovar] = useState(''),
    [reservaConfirmada, setReservaConfirmada] = useState(null)
  const claves = useRef({}) // idempotencia por intención: reintentar no duplica

  const cargar = useCallback(
    async (f, {silencioso = false} = {}) => {
      setCargando(true)
      if (!silencioso) setError('')
      try {
        const d = await turnosBribay(f)
        setDatos(d)
        onDatos?.(d)
        setFecha(d.fecha || f)
        return true
      } catch (e) {
        // Simple: error de LECTURA fiel, nunca afirma sobre una reserva no intentada.
        if (!silencioso)
          setError(simple ? errorLecturaTurnosSimple(e?.codigo) : e?.message || 'No pude leer los turnos de Bribay.')
        return false
      } finally {
        setCargando(false)
      }
    },
    [simple, onDatos]
  )
  useEffect(() => {
    if (vinculado && !datosIniciales) cargar(hoy())
  }, [vinculado, cargar, datosIniciales])

  if (!vinculado)
    return (
      <section className="turnos" aria-label="Reservar tu turno en Bribay">
        <span className="motivo-k">Tu turno en Bribay</span>
        <h2 className="motivo-t">Reservá tu turno desde acá</h2>
        <p className="motivo-d">
          Vinculá MMV con Bribay una sola vez y después reservás y cancelás con un toque, con el
          cupo real del gimnasio.
        </p>
        <button type="button" className="pri motivo-cta" onClick={onVincular}>
          Vincular con Bribay
        </button>
      </section>
    )

  const borrarIntencion = () => {
    try { localStorage.removeItem('mv_' + CLAVE_INTENCION) } catch { /* sin almacenamiento */ }
    setPendiente(null); setRevisada(false)
  }
  const guardarIntencion = intencion => {
    try {
      setCfg(CLAVE_INTENCION, JSON.stringify(intencion))
      if (cfg(CLAVE_INTENCION) !== JSON.stringify(intencion)) return false
    } catch { return false }
    setPendiente(intencion); setRevisada(false)
    return true
  }
  // Aviso local 30 min antes: solo con reserva confirmada por el servidor.
  const avisoTrasReserva = async (fechaUso, t) => {
    const reserva = {fecha: fechaUso, hora: t.hora, clase: t.clase}
    try { setCfg(CLAVE_AVISO_RESERVA, JSON.stringify(reserva)) } catch { /* tarjeta lo declara abajo */ }
    if (!notificaciones.disponible())
      return ' El aviso 30 minutos antes funciona solo en la app Android.'
    if (!cuandoAvisoReserva(reserva, Date.now()))
      return ' Como falta menos de 30 minutos, no se programa aviso.'
    const permiso = await notificaciones.pedirPermiso()
    if (permiso !== 'granted') return ' Sin permiso de notificaciones no habrá aviso.'
    await reprogramar()
    return ' Te avisamos 30 minutos antes.'
  }
  const avisoTrasCancelacion = async (fechaUso, t) => {
    const r = validarAvisoReserva(cfg(CLAVE_AVISO_RESERVA))
    if (r && r.fecha === fechaUso && r.hora === t.hora && r.clase === t.clase) {
      try { localStorage.removeItem('mv_' + CLAVE_AVISO_RESERVA) } catch { /* idem */ }
      if (notificaciones.disponible()) await reprogramar()
    }
  }

  const actuar = async (accion, t, fechaUso = fecha, intencionPrevia = null) => {
    const fechaTurno = fechaUso
    const id = `${fechaTurno}|${t.hora}|${t.clase}`
    const claveAccion = accion + ':' + id
    let intencion = intencionPrevia
    if (!intencion) {
      const previa = claves.current[claveAccion]
      const turnoMs = new Date(`${fechaTurno}T${t.hora}:00`).getTime()
      if (!previa || Date.now() - previa.creada > 24 * 3600 * 1000 || Date.now() > turnoMs) {
        if (previa) await cargar(fechaTurno)
        claves.current[claveAccion] = {clave: claveIdempotencia(accion, fechaTurno, t.hora, t.clase), creada: Date.now()}
      }
      intencion = {accion, fecha: fechaTurno, hora: t.hora, clase: t.clase,
        clave: claves.current[claveAccion].clave, creada: claves.current[claveAccion].creada}
    }
    if (simple && pendiente && pendiente.clave !== intencion.clave) {
      setError('Primero resolvé el intento sin confirmar de arriba (Revisar, Reintentar o Descartar).')
      return
    }
    // Simple: intención persistida ANTES de enviar; si no se pudo guardar, no se envía.
    if (simple && !guardarIntencion(intencion)) {
      setError('No pude guardar el intento en este teléfono, así que no lo envié. Liberá espacio y probá de nuevo.')
      return
    }
    setOcupado(id); setError(''); setAviso(''); setConfirmar(null)
    try {
      const fn = accion === 'reservar' ? reservarTurnoBribay
        : accion === 'cancelar' ? cancelarTurnoBribay
        : accion === 'espera' ? anotarEsperaBribay : salirEsperaBribay
      const r = await fn({fecha: fechaTurno, hora: t.hora, clase: t.clase, clave: intencion.clave})
      delete claves.current[claveAccion]
      if (simple) borrarIntencion()
      if (r.agendaPendiente) {
        // Estado confirmado sin agenda: recargar fiel, no pisar con vacío.
        await cargar(fechaTurno, {silencioso: true})
      } else if (r.turnos?.length || r.mias) {
        setDatos(d => ({...(d || {}), ...r, fecha: fechaTurno}))
        onDatos?.(r)
      }
      let extra = ''
      if (accion === 'reservar' && ['reservado', 'ya_reservado'].includes(r.estado)) { setReservaConfirmada({fecha: fechaTurno, hora: t.hora, clase: t.clase}); extra = await avisoTrasReserva(fechaTurno, t) }
      if (accion === 'cancelar' && ['cancelado', 'ya_cancelado'].includes(r.estado)) await avisoTrasCancelacion(fechaTurno, t)
      setAviso(
        (r.repetido
          ? `Ya estaba confirmado por Bribay: ${t.clase} ${t.hora}. Estado actual mostrado abajo, sin duplicar.`
          : r.estado === 'ya_reservado'
          ? `Ya tenías reservado ${t.clase} ${t.hora}. No se duplicó nada.`
          : accion === 'reservar'
            ? `Reservado: ${t.clase} ${t.hora} (${etiquetaDia(fechaTurno, datos?.hoy || hoy())}). Confirmado por Bribay.`
            : accion === 'cancelar'
              ? `Reserva cancelada: ${t.clase} ${t.hora}.`
              : r.estado === 'ya_en_espera'
              ? 'Ya estabas en la lista de espera de ese turno. No se duplicó nada.'
              : accion === 'espera'
                ? 'Anotado en lista de espera. Si se libera un lugar entrás solo y te avisamos al abrir la app.'
                : 'Saliste de la lista de espera.') + extra
      )
    } catch (e) {
      if (DEFINITIVOS.includes(e?.codigo)) {
        delete claves.current[claveAccion]
        if (simple) borrarIntencion()
      }
      const indeterminado = e?.codigo === 'RED' || e?.codigo === 'TIMEOUT'
      await cargar(fechaTurno, {silencioso: true}) // estado fiel; el error de la acción manda
      setError(
          indeterminado
            ? 'No se confirmó: la respuesta se perdió. Verificá el estado abajo; si reintentás, no se duplica.'
            : e?.message || 'No se confirmó. Reintentá: no se duplica.'
        )
    } finally {
      setOcupado('')
    }
  }

  // Revisar SOLO reconsulta (nunca reenvía): si la reserva ya figura, la intención se cierra.
  const revisarPendiente = async () => {
    if (!pendiente) return
    const ok = await cargar(pendiente.fecha)
    setFecha(pendiente.fecha)
    if (!ok) return
    setRevisada(true)
  }
  useEffect(() => {
    if (!simple || !pendiente || !revisada || !datos) return
    const mia = (datos.mias || []).some(m => m.fecha === pendiente.fecha && m.hora === pendiente.hora && m.clase === pendiente.clase)
    if (pendiente.accion === 'reservar' && mia) {
      borrarIntencion()
      setAviso('Tu reserva ya estaba confirmada por Bribay. No se duplicó nada.')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, revisada])

  // Recordatorio de vencimiento: se guarda el instante absoluto una vez (no se
  // corre cada apertura) y se programa solo si el permiso ya está concedido.
  const evVenc = simple ? estadoVencimiento(datos, datos?.hoy || hoy()) : null
  useEffect(() => {
    if (!simple || !datos) return
    const hoyF = datos.hoy || hoy()
    const ev = estadoVencimiento(datos, hoyF)
    const previo = validarAvisoVencimiento(cfg(CLAVE_AVISO_VENCIMIENTO))
    if (!ev) {
      if (previo) {
        try { localStorage.removeItem('mv_' + CLAVE_AVISO_VENCIMIENTO) } catch { /* idem */ }
        if (notificaciones.disponible())
          notificaciones.permiso().then(pm => pm === 'granted' && reprogramar())
      }
      return
    }
    if (previo && previo.estado === ev.estado && previo.vence === ev.vence && previo.cuando > Date.now()) return
    const cuando = cuandoAvisoVencimiento(ev, Date.now(), hoyF)
    if (!cuando) return
    try { setCfg(CLAVE_AVISO_VENCIMIENTO, JSON.stringify({estado: ev.estado, vence: ev.vence, cuando})) } catch { return }
    if (notificaciones.disponible())
      notificaciones.permiso().then(pm => pm === 'granted' && reprogramar())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simple, datos?.estadoCuota, datos?.vence])
  const tocarRenovar = async () => {
    let extra = ''
    if (notificaciones.disponible()) {
      const pm = await notificaciones.pedirPermiso()
      if (pm === 'granted') { await reprogramar(); extra = ' Te dejamos un recordatorio en el teléfono.' }
    }
    setAvisoRenovar('El pago en la app se está preparando; renovala en el gimnasio por ahora.' + extra)
  }

  const dias = (datos?.dias?.length ? datos.dias : Array.from({length: 8}, (_, i) => sumaDias(hoy(), i))).slice(0, 8) // 7 días como Bribay (DIAS_RESERVA=7)
  const vencida = datos?.estadoCuota === 'vencida'
  return (
    <section className="turnos" aria-label="Reservar tu turno en Bribay">
      {simple && evVenc && (
        <div className="simple-vencimiento" role="alert">
          <b>{evVenc.estado === 'vencida'
            ? 'Mensualidad vencida'
            : `Tu mensualidad vence el ${evVenc.vence.slice(8, 10)}/${evVenc.vence.slice(5, 7)}`}</b>
          <p>{evVenc.estado === 'vencida'
            ? `Venció${evVenc.vence ? ` el ${evVenc.vence.slice(8, 10)}/${evVenc.vence.slice(5, 7)}` : ''}. Podés ver tu rutina y los videos igual; para reservar turno, renovala.`
            : 'Renovala antes de que venza para no quedarte sin reservar tu turno.'}</p>
          <button type="button" className="pri" onClick={tocarRenovar}>Renovar</button>
          {avisoRenovar && <p role="status">{avisoRenovar}</p>}
        </div>
      )}
      <span className="motivo-k">Tu turno en Bribay</span>
      <h2 className="motivo-t">
        {datos?.mias?.length
          ? `Tenés turno: ${datos.mias[0].clase} ${datos.mias[0].hora}`
          : 'Reservá tu turno'}
      </h2>
      {vencida && !simple && (
        <p className="warn" role="alert">
          Tu mensualidad está vencida{datos.vence ? ` (venció ${datos.vence.slice(8, 10)}/${datos.vence.slice(5, 7)})` : ''}.
          Renovala en el gimnasio para poder reservar.
        </p>
      )}
      <div className="row turnos-dias" role="tablist" aria-label="Día del turno">
        {dias.map(f => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={fecha === f}
            className={'chip' + (fecha === f ? ' on' : '')}
            onClick={() => {
              setFecha(f)
              cargar(f)
            }}
          >
            {etiquetaDia(f, datos?.hoy || hoy())}
          </button>
        ))}
      </div>
      <div className="turnos-actualizar">
        <button type="button" className="ghost mini" disabled={cargando} onClick={() => cargar(fecha)}>
          <Icono n="repetir" tam={16} className="en-texto" /> {cargando ? 'Leyendo…' : 'Actualizar'}
        </button>
      </div>
      {(datos?.avisos || []).map(a => (
        <p key={a.id} role="status" className="turnos-aviso">
          <Icono n="check" tam={16} className="en-texto" /> ¡Conseguiste lugar! Entraste desde la
          lista de espera: {a.clase} {a.hora} ({etiquetaDia(a.fecha, datos?.hoy || hoy())}).{' '}
          <button
            type="button"
            className="ghost mini"
            onClick={async () => {
              setDatos(d => ({...d, avisos: (d.avisos || []).filter(x => x.id !== a.id)}))
              try { await avisoVistoBribay(a.id) } catch { /* reaparece al recargar: honesto */ }
            }}
          >
            Entendido
          </button>
        </p>
      ))}
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
      {aviso && (
        <p role="status" className="turnos-aviso">
          <Icono n="check" tam={16} className="en-texto" /> {aviso}
        </p>
      )}
      {simple && pendiente && !ocupado && (
        <div className="simple-confirmar" role="region" aria-label="Intento sin confirmar">
          <p><b>Quedó un intento sin confirmar:</b> {pendiente.accion === 'reservar' ? 'reservar' : 'cancelar'} {pendiente.clase} {pendiente.hora} ({etiquetaDia(pendiente.fecha, datos?.hoy || hoy())}).</p>
          <p className="mu">Revisar solo consulta a Bribay, no manda nada de nuevo.</p>
          <div className="row">
            <button type="button" className="pri" disabled={cargando} onClick={revisarPendiente}>Revisar mi reserva</button>
            <button type="button" className="ghost" onClick={() => actuar(pendiente.accion, {hora: pendiente.hora, clase: pendiente.clase}, pendiente.fecha, pendiente)}>
              {pendiente.accion === 'reservar' ? 'Reintentar reserva' : 'Reintentar cancelación'}
            </button>
            {revisada && (
              <button type="button" className="ghost" onClick={() => { borrarIntencion(); setAviso('Intento descartado. El estado de arriba es el de Bribay.') }}>
                Descartar intento
              </button>
            )}
          </div>
        </div>
      )}
      {simple && confirmar && (
        <div className="simple-confirmar" role="region" aria-label="Confirmar">
          <p><b>{confirmar.accion === 'reservar'
            ? `¿Reservás ${confirmar.t.clase} ${confirmar.t.hora} (${etiquetaDia(fecha, datos?.hoy || hoy())})?`
            : `¿Cancelás tu turno ${confirmar.t.clase} ${confirmar.t.hora}?`}</b></p>
          <div className="row">
            <button type="button" className="pri" onClick={() => actuar(confirmar.accion, confirmar.t)}>Sí</button>
            <button type="button" className="ghost" onClick={() => setConfirmar(null)}>Volver</button>
          </div>
        </div>
      )}
      {!datos && cargando && <p className="mu">Leyendo turnos y cupos de Bribay…</p>}
      {datos && !datos.turnos.length && !((datos.mias || []).some(m => m.fecha === fecha) || reservaConfirmada?.fecha === fecha) && (
        <p className="mu">No hay clases {etiquetaDia(fecha, datos.hoy).toLowerCase()}. Probá mañana.</p>
      )}
      <ul className="turnos-lista">
        {(datos?.turnos || []).map(t => {
          const id = `${fecha}|${t.hora}|${t.clase}`
          const enCurso = ocupado === id
          return (
            <li key={id} className={'turno' + (t.mia ? ' mia' : '')}>
              <div className="turno-txt">
                <b>
                  {t.hora} · {t.clase}
                </b>
                <span>
                  {t.pasado
                    ? 'Ya empezó'
                    : t.mia
                      ? 'Reservado para vos'
                      : t.libres > 0
                        ? `${t.libres} ${t.libres === 1 ? 'lugar libre' : 'lugares libres'} de ${t.cupo}`
                        : `Sin cupo${t.espera ? ` · ${t.espera} en espera` : ''}`}
                  {t.puesto > 0 ? ` · tu puesto en espera: ${t.puesto}` : ''}
                </span>
              </div>
              {t.mia && !t.pasado ? (
                <button type="button" className="ghost" disabled={enCurso} onClick={() => (simple ? setConfirmar({accion: 'cancelar', t}) : actuar('cancelar', t))}>
                  {enCurso ? 'Cancelando…' : 'Cancelar'}
                </button>
              ) : !t.pasado && t.libres > 0 ? (
                <button
                  type="button"
                  className="pri turno-btn"
                  disabled={enCurso || vencida}
                  onClick={() => (simple ? setConfirmar({accion: 'reservar', t}) : actuar('reservar', t))}
                >
                  {enCurso ? 'Reservando…' : 'Reservar'}
                </button>
              ) : !t.pasado && t.puesto > 0 ? (
                <button type="button" className="ghost" disabled={enCurso} onClick={() => actuar('salir', t)}>
                  {enCurso ? '…' : 'Salir de espera'}
                </button>
              ) : !t.pasado && simple ? (
                <span className="mu">Sin cupo: elegí otro horario.</span>
              ) : !t.pasado ? (
                <button
                  type="button"
                  className="ghost"
                  disabled={enCurso || vencida}
                  onClick={() => actuar('espera', t)}
                >
                  {enCurso ? '…' : 'Lista de espera'}
                </button>
              ) : null}
            </li>
          )
        })}
      </ul>
      <small className="mu">El cupo es el real del gimnasio. La reserva vale cuando Bribay confirma acá.</small>
    </section>
  )
}
