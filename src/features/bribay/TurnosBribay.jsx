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
import {hoy} from '../../data/db'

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

export default function TurnosBribay({onVincular, datosIniciales = null, onDatos}) {
  const vinculado = estadoBribay().vinculado
  const [datos, setDatos] = useState(datosIniciales),
    [fecha, setFecha] = useState(datosIniciales?.fecha || hoy()),
    [cargando, setCargando] = useState(false),
    [ocupado, setOcupado] = useState(''), // clave del turno en curso
    [error, setError] = useState(''),
    [aviso, setAviso] = useState('')
  const claves = useRef({}) // idempotencia por intención: reintentar no duplica

  const cargar = useCallback(
    async f => {
      setCargando(true)
      setError('')
      try {
        const d = await turnosBribay(f)
        setDatos(d)
        onDatos?.(d)
        setFecha(d.fecha || f)
        return true
      } catch (e) {
        setError(e?.message || 'No pude leer los turnos de Bribay.')
        return false
      } finally {
        setCargando(false)
      }
    },
    []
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

  const actuar = async (accion, t) => {
    const id = `${fecha}|${t.hora}|${t.clase}`
    const claveAccion = accion + ':' + id
    const previa = claves.current[claveAccion]
    const turnoMs = new Date(`${fecha}T${t.hora}:00`).getTime()
    if (!previa || Date.now() - previa.creada > 24 * 3600 * 1000 || Date.now() > turnoMs) {
      if (previa) await cargar(fecha) // clave vencida: estado fiel antes de una intención nueva
      claves.current[claveAccion] = {clave: claveIdempotencia(accion, fecha, t.hora, t.clase), creada: Date.now()}
    }
    setOcupado(id)
    setError('')
    setAviso('')
    try {
      const fn =
        accion === 'reservar'
          ? reservarTurnoBribay
          : accion === 'cancelar'
            ? cancelarTurnoBribay
            : accion === 'espera'
              ? anotarEsperaBribay
              : salirEsperaBribay
      const r = await fn({fecha, hora: t.hora, clase: t.clase, clave: claves.current[claveAccion].clave})
      delete claves.current[claveAccion]
      if (r.turnos?.length || r.mias) {
        setDatos(d => ({...(d || {}), ...r, fecha}))
        onDatos?.(r)
      }
      setAviso(
        r.repetido
          ? `Ya estaba confirmado por Bribay: ${t.clase} ${t.hora}. Estado actual mostrado abajo, sin duplicar.`
          : r.estado === 'ya_reservado'
          ? `Ya tenías reservado ${t.clase} ${t.hora}. No se duplicó nada.`
          : accion === 'reservar'
            ? `Reservado: ${t.clase} ${t.hora} (${etiquetaDia(fecha, datos?.hoy || hoy())}). Confirmado por Bribay.`
            : accion === 'cancelar'
              ? `Reserva cancelada: ${t.clase} ${t.hora}.`
              : r.estado === 'ya_en_espera'
              ? 'Ya estabas en la lista de espera de ese turno. No se duplicó nada.'
              : accion === 'espera'
                ? 'Anotado en lista de espera. Si se libera un lugar entrás solo y te avisamos al abrir la app.'
                : 'Saliste de la lista de espera.'
      )
    } catch (e) {
      // Definitiva (incluida INTENCION_CADUCADA, F1): clave descartada; una
      // clave nueva nace solo si el socio toca de nuevo (intención explícita).
      // Indeterminada (red/timeout/no JSON) u OCUPADO/LIMITE/PAUSADO: la
      // clave queda y el reintento no duplica.
      if (DEFINITIVOS.includes(e?.codigo)) delete claves.current[claveAccion]
      const indeterminado = e?.codigo === 'RED' || e?.codigo === 'TIMEOUT'
      const reconsulto = await cargar(fecha) // reconsulta mmvTurnos: estado fiel antes de mostrar el error
      if (reconsulto)
        setError(
          indeterminado
            ? 'No se confirmó: la respuesta se perdió. Verificá el estado abajo; si reintentás, no se duplica.'
            : e?.message || 'No se confirmó. Reintentá: no se duplica.'
        )
    } finally {
      setOcupado('')
    }
  }

  const dias = (datos?.dias?.length ? datos.dias : Array.from({length: 8}, (_, i) => sumaDias(hoy(), i))).slice(0, 8) // 7 días como Bribay (DIAS_RESERVA=7)
  const vencida = datos?.estadoCuota === 'vencida'
  return (
    <section className="turnos" aria-label="Reservar tu turno en Bribay">
      <span className="motivo-k">Tu turno en Bribay</span>
      <h2 className="motivo-t">
        {datos?.mias?.length
          ? `Tenés turno: ${datos.mias[0].clase} ${datos.mias[0].hora}`
          : 'Reservá tu turno'}
      </h2>
      {vencida && (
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
      {!datos && cargando && <p className="mu">Leyendo turnos y cupos de Bribay…</p>}
      {datos && !datos.turnos.length && (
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
                <button type="button" className="ghost" disabled={enCurso} onClick={() => actuar('cancelar', t)}>
                  {enCurso ? 'Cancelando…' : 'Cancelar'}
                </button>
              ) : !t.pasado && t.libres > 0 ? (
                <button
                  type="button"
                  className="pri turno-btn"
                  disabled={enCurso || vencida}
                  onClick={() => actuar('reservar', t)}
                >
                  {enCurso ? 'Reservando…' : 'Reservar'}
                </button>
              ) : !t.pasado && t.puesto > 0 ? (
                <button type="button" className="ghost" disabled={enCurso} onClick={() => actuar('salir', t)}>
                  {enCurso ? '…' : 'Salir de espera'}
                </button>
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
